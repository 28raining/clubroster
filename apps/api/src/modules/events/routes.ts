import type { Hono } from "hono";
import { and, asc, eq, gte, isNull, lte, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  CoachWalkupSchema,
  CreateEventSchema,
  GuestEventRegistrationSchema,
  PostEventToSlackSchema,
  UpdateEventSchema,
} from "@clubroster/shared";
import type { Database } from "../../db/index.js";
import type { AppConfig } from "../../config.js";
import type { EmailSender } from "../../lib/email.js";
import type { BillingProvider } from "../../lib/stripe.js";
import {
  buildEventSlackPayload,
  listPublicSlackTargets,
  resolveSlackTargetsForCategory,
  type SlackSender,
} from "../../lib/slack.js";
import {
  eventRegistrations,
  events,
  memberships,
  transactions,
  users,
} from "../../db/schema.js";
import {
  getClientIp,
  readJsonBody,
  requireAuth,
  requireRole,
  type AppEnv,
} from "../../lib/auth-context.js";
import { logAudit } from "../../lib/audit.js";
import { getClubSettings } from "../../lib/settings.js";
import { resolveMembershipStatus } from "../members/service.js";

const MAX_WAIVER_PDF_BYTES = 1_572_864; // 1.5 MB binary PDF cap (fits comfortably in D1 row)

function normalizeWaiverPdfBase64(raw: string | null | undefined): { ok: true; data: string | null } | { ok: false; error: string } {
  if (raw == null || raw.trim() === "") return { ok: true, data: null };
  let b64 = raw.trim();
  const dataUriPrefix = b64.match(/^data:([^;]+);base64,/i);
  if (dataUriPrefix) {
    const mime = dataUriPrefix[1].toLowerCase();
    if (mime !== "application/pdf" && mime !== "application/octet-stream") {
      return { ok: false, error: "Uploaded waiver file must be a PDF (.pdf) or plain text (.txt/.md)." };
    }
    b64 = b64.slice(dataUriPrefix[0].length);
  }
  b64 = b64.replace(/\s+/g, "");
  let binary: string;
  try {
    binary = atob(b64);
  } catch {
    return { ok: false, error: "Invalid base64 PDF data for event waiver." };
  }
  if (binary.length > MAX_WAIVER_PDF_BYTES) {
    return { ok: false, error: "Waiver PDF must be 1.5 MB or smaller." };
  }
  if (!binary.startsWith("%PDF-")) {
    return { ok: false, error: "Uploaded binary waiver must be a valid PDF file." };
  }
  return { ok: true, data: b64 };
}

function stripWaiverBlob<T extends { id: string; guestWaiverFileData?: string | null; guestWaiverFileName?: string | null; guestWaiverText?: string | null; membershipRequired: boolean }>(
  ev: T,
) {
  const { guestWaiverFileData, ...rest } = ev;
  const hasFile = Boolean(guestWaiverFileData && guestWaiverFileData.length > 0);
  return {
    ...rest,
    guestsAllowed: !ev.membershipRequired,
    hasCustomWaiver: Boolean(ev.guestWaiverText?.trim() || hasFile),
    guestWaiverFileUrl: hasFile ? `/api/v1/events/${ev.id}/waiver` : null,
  };
}

function formatIcsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

export async function postEventToSlackChannels(
  deps: {
    db: Database;
    config: AppConfig;
    slackSender: SlackSender;
  },
  params: {
    ev: {
      id: string;
      title: string;
      description: string;
      workoutNotes: string;
      category: string;
      location: string;
      startsAt: Date;
      endsAt: Date;
      coachId: string | null;
    };
    actor?: { userId: string; firstName: string; lastName: string } | null;
    slackTargetId?: string;
    automated?: boolean;
  },
): Promise<{ posted: boolean; channels: string[]; error?: string }> {
  const { db, config, slackSender } = deps;
  const settings = await getClubSettings(db);
  const targets = resolveSlackTargetsForCategory(
    settings,
    config,
    params.ev.category,
    params.slackTargetId,
  );
  if (targets.length === 0) {
    return {
      posted: false,
      channels: [],
      error: "No Slack webhook configured for this category. Add one in Admin → Settings.",
    };
  }

  let coachName: string | null = null;
  if (params.ev.coachId) {
    const [coach] = await db
      .select({ firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(eq(users.id, params.ev.coachId))
      .limit(1);
    if (coach) coachName = `${coach.firstName} ${coach.lastName}`;
  }

  const payload = buildEventSlackPayload({
    clubName: config.CLUB_NAME,
    appUrl: config.APP_URL,
    event: params.ev,
    coachName,
    postedByName: params.actor
      ? `${params.actor.firstName} ${params.actor.lastName}`
      : params.automated
        ? "Automated Schedule"
        : undefined,
  });

  const postedChannels: string[] = [];
  const errors: string[] = [];

  for (const target of targets) {
    const result = await slackSender.send(target.webhookUrl, payload);
    if (result.ok) {
      postedChannels.push(target.label);
    } else {
      errors.push(`${target.label}: ${result.error ?? "Delivery failed"}`);
    }
  }

  if (postedChannels.length > 0) {
    await db
      .update(events)
      .set({ slackPostedAt: new Date() })
      .where(eq(events.id, params.ev.id));

    await logAudit(db, {
      actorUserId: params.actor?.userId ?? null,
      action: params.automated ? "event.slack_auto_posted" : "event.slack_posted",
      targetType: "event",
      targetId: params.ev.id,
      metadata: { channels: postedChannels, title: params.ev.title, automated: Boolean(params.automated) },
    });
  }

  return {
    posted: postedChannels.length > 0,
    channels: postedChannels,
    ...(errors.length > 0 ? { error: errors.join("; ") } : {}),
  };
}

export function registerEventRoutes(
  app: Hono<AppEnv>,
  deps: {
    db: Database;
    config: AppConfig;
    emailSender: EmailSender;
    billing: BillingProvider;
    slackSender: SlackSender;
  },
) {
  const { db, config, emailSender, billing, slackSender } = deps;

  app.get("/api/v1/events", async (c) => {
    const actor = c.get("actor");
    const category = c.req.query("category");
    const includePast = c.req.query("includePast");
    const todayOnly = c.req.query("todayOnly");
    const isLoggedIn = Boolean(actor);
    const settings = isLoggedIn ? null : await getClubSettings(db);
    const privacy = settings?.privacy;

    if (!isLoggedIn && privacy && !privacy.publicShowEventsList) {
      return c.json({ events: [], eventsHidden: true });
    }

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);

    const conditions = [isNull(events.canceledAt)];
    if (category) {
      conditions.push(eq(events.category, category));
    }
    if (todayOnly === "true") {
      conditions.push(gte(events.endsAt, startOfToday));
      conditions.push(lte(events.startsAt, endOfToday));
    } else if (includePast !== "true") {
      conditions.push(gte(events.endsAt, startOfToday));
    }

    const eventRows = await db
      .select({
        id: events.id,
        title: events.title,
        description: events.description,
        workoutNotes: events.workoutNotes,
        category: events.category,
        location: events.location,
        startsAt: events.startsAt,
        endsAt: events.endsAt,
        capacity: events.capacity,
        priceCents: events.priceCents,
        membershipRequired: events.membershipRequired,
        requireEventWaiver: events.requireEventWaiver,
        guestWaiverText: events.guestWaiverText,
        guestWaiverFileName: events.guestWaiverFileName,
        hasGuestWaiverFile: sql<number>`case when ${events.guestWaiverFileData} is not null and length(${events.guestWaiverFileData}) > 0 then 1 else 0 end`,
        coachId: events.coachId,
        seriesId: events.seriesId,
        slackPostedAt: events.slackPostedAt,
        slackAutoPostHoursBefore: events.slackAutoPostHoursBefore,
        coachFirstName: users.firstName,
        coachLastName: users.lastName,
      })
      .from(events)
      .leftJoin(users, eq(users.id, events.coachId))
      .where(and(...conditions))
      .orderBy(asc(events.startsAt))
      .limit(100);

    if (eventRows.length === 0) {
      return c.json({ events: [] });
    }

    const regs = await db
      .select({
        id: eventRegistrations.id,
        eventId: eventRegistrations.eventId,
        userId: eventRegistrations.userId,
        status: eventRegistrations.status,
        paymentStatus: eventRegistrations.paymentStatus,
        checkedInAt: eventRegistrations.checkedInAt,
      })
      .from(eventRegistrations)
      .where(ne(eventRegistrations.status, "canceled"));

    const countsByEvent = new Map<string, { confirmed: number; waitlisted: number; checkedIn: number }>();
    const myRegByEvent = new Map<string, { id: string; status: string; paymentStatus: string }>();

    for (const r of regs) {
      const entry = countsByEvent.get(r.eventId) ?? { confirmed: 0, waitlisted: 0, checkedIn: 0 };
      if (r.status === "confirmed") entry.confirmed += 1;
      if (r.status === "waitlisted") entry.waitlisted += 1;
      if (r.checkedInAt) entry.checkedIn += 1;
      countsByEvent.set(r.eventId, entry);

      if (actor && r.userId === actor.userId) {
        myRegByEvent.set(r.eventId, {
          id: r.id,
          status: r.status,
          paymentStatus: r.paymentStatus,
        });
      }
    }

    const enriched = eventRows.map((ev) => {
      const counts = countsByEvent.get(ev.id) ?? { confirmed: 0, waitlisted: 0, checkedIn: 0 };
      const spotsRemaining =
        ev.capacity == null ? null : Math.max(0, ev.capacity - counts.confirmed);
      const guestsAllowed = !ev.membershipRequired;
      const hasWaiverFile = Number(ev.hasGuestWaiverFile) > 0;
      const guestWaiverFileUrl = hasWaiverFile ? `/api/v1/events/${ev.id}/waiver` : null;
      const hasCustomWaiver = Boolean(ev.guestWaiverText?.trim() || hasWaiverFile);
      if (!isLoggedIn && !guestsAllowed) {
        const showTime = Boolean(privacy?.publicShowEventTime);
        const showLoc = Boolean(privacy?.publicShowEventLocation);
        const showDesc = privacy ? privacy.publicShowEventDescription : true;
        const showRoster = Boolean(privacy?.publicShowEventRoster);
        return {
          id: ev.id,
          title: ev.title,
          description: showDesc ? ev.description : "",
          descriptionHidden: !showDesc,
          workoutNotes: null,
          category: ev.category,
          location: showLoc ? ev.location : null,
          startsAt: showTime ? ev.startsAt : null,
          endsAt: showTime ? ev.endsAt : null,
          capacity: showRoster ? ev.capacity : null,
          priceCents: ev.priceCents,
          membershipRequired: ev.membershipRequired,
          requireEventWaiver: Boolean(ev.requireEventWaiver),
          guestsAllowed,
          hasCustomWaiver,
          guestWaiverText: null,
          guestWaiverFileName: null,
          guestWaiverFileUrl: null,
          seriesId: ev.seriesId,
          slackPostedAt: null,
          slackAutoPostHoursBefore: null,
          coachName: null,
          confirmedCount: showRoster ? counts.confirmed : null,
          waitlistedCount: showRoster ? counts.waitlisted : null,
          checkedInCount: null,
          spotsRemaining: showRoster ? spotsRemaining : null,
          detailsHidden: !showTime || !showLoc || !showRoster,
          myRegistration: null,
        };
      }
      return {
        id: ev.id,
        title: ev.title,
        description: ev.description,
        descriptionHidden: false,
        workoutNotes: isLoggedIn ? ev.workoutNotes : null,
        category: ev.category,
        location: ev.location,
        startsAt: ev.startsAt,
        endsAt: ev.endsAt,
        capacity: ev.capacity,
        priceCents: ev.priceCents,
        membershipRequired: ev.membershipRequired,
        requireEventWaiver: Boolean(ev.requireEventWaiver),
        guestsAllowed,
        hasCustomWaiver,
        guestWaiverText: ev.guestWaiverText ?? null,
        guestWaiverFileName: ev.guestWaiverFileName ?? null,
        guestWaiverFileUrl,
        seriesId: ev.seriesId,
        slackPostedAt: isLoggedIn ? ev.slackPostedAt : null,
        slackAutoPostHoursBefore: isLoggedIn ? ev.slackAutoPostHoursBefore : null,
        coachName: isLoggedIn && ev.coachFirstName ? `${ev.coachFirstName} ${ev.coachLastName}` : null,
        confirmedCount: counts.confirmed,
        waitlistedCount: counts.waitlisted,
        checkedInCount: isLoggedIn ? counts.checkedIn : null,
        spotsRemaining,
        detailsHidden: false,
        myRegistration: myRegByEvent.get(ev.id) ?? null,
      };
    });

    return c.json({ events: enriched, eventsHidden: false });
  });

  // Public Event Waiver download/view (returns uploaded PDF or event/club waiver text)
  app.get("/api/v1/events/:id/waiver", async (c) => {
    const id = c.req.param("id");
    const [ev] = await db
      .select({
        title: events.title,
        guestWaiverText: events.guestWaiverText,
        guestWaiverFileName: events.guestWaiverFileName,
        guestWaiverFileData: events.guestWaiverFileData,
      })
      .from(events)
      .where(and(eq(events.id, id), isNull(events.canceledAt)))
      .limit(1);

    if (!ev) return c.json({ error: "Event not found" }, 404);

    if (ev.guestWaiverFileData) {
      const bin = atob(ev.guestWaiverFileData);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) {
        bytes[i] = bin.charCodeAt(i);
      }
      const safeName = (ev.guestWaiverFileName || "event-waiver.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
      return new Response(bytes, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${safeName}"`,
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    const settings = await getClubSettings(db);
    const text = ev.guestWaiverText?.trim() || settings.waiverText;
    return c.text(text, 200, {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    });
  });

  app.get("/api/v1/events/calendar.ics", async (c) => {
    const actor = c.get("actor");
    const token = (c.req.query("token") ?? "").trim();
    const scope = c.req.query("scope") === "registered" ? "registered" : "all";

    let feedUserId: string | null = actor?.userId ?? null;
    if (!feedUserId && token) {
      const [tokenUser] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.calendarToken, token))
        .limit(1);
      if (!tokenUser) {
        return c.json({ error: "Invalid calendar subscription token." }, 401);
      }
      feedUserId = tokenUser.id;
    }

    const isAuthedFeed = Boolean(feedUserId);
    const settings = await getClubSettings(db);
    const privacy = settings.privacy;

    if (!isAuthedFeed && (!privacy.publicShowEventsList || !privacy.publicShowEventTime)) {
      return c.json(
        {
          error:
            "This club's calendar feed is members-only. Sign in on the club calendar to copy your personal subscription link.",
        },
        401,
      );
    }

    if (scope === "registered" && !feedUserId) {
      return c.json({ error: "A personal member calendar token is required for registered events." }, 401);
    }

    const now = new Date();
    let rows = await db
      .select()
      .from(events)
      .where(and(isNull(events.canceledAt), gte(events.endsAt, now)))
      .orderBy(asc(events.startsAt))
      .limit(200);

    if (scope === "registered" && feedUserId) {
      const myRegs = await db
        .select({ eventId: eventRegistrations.eventId })
        .from(eventRegistrations)
        .where(
          and(
            eq(eventRegistrations.userId, feedUserId),
            ne(eventRegistrations.status, "canceled"),
          ),
        );
      const myEventIds = new Set(myRegs.map((r) => r.eventId));
      rows = rows.filter((ev) => myEventIds.has(ev.id));
    }

    const calTitle =
      scope === "registered"
        ? `${config.CLUB_NAME} — My Registered Sessions`
        : `${config.CLUB_NAME} Calendar`;

    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      `PRODID:-//${config.CLUB_SHORT_NAME}//ClubRoster//EN`,
      `X-WR-CALNAME:${escapeIcsText(calTitle)}`,
    ];

    for (const ev of rows) {
      const showLoc = isAuthedFeed || privacy.publicShowEventLocation;
      const showDesc = isAuthedFeed || privacy.publicShowEventDescription;
      const icsDescParts: string[] = [];
      if (showDesc && ev.description.trim()) {
        icsDescParts.push(ev.description.trim());
      }
      if (isAuthedFeed && ev.workoutNotes.trim()) {
        icsDescParts.push(`Workout:\n${ev.workoutNotes.trim()}`);
      }
      const icsDesc =
        icsDescParts.filter(Boolean).join("\n\n") || `Register at ${config.APP_URL}/calendar.html`;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${ev.id}@${config.CLUB_DOMAIN}`,
        `DTSTAMP:${formatIcsDate(new Date())}`,
        `DTSTART:${formatIcsDate(ev.startsAt)}`,
        `DTEND:${formatIcsDate(ev.endsAt)}`,
        `SUMMARY:${escapeIcsText(ev.title)}`,
        ...(showLoc ? [`LOCATION:${escapeIcsText(ev.location)}`] : []),
        `DESCRIPTION:${escapeIcsText(icsDesc)}`,
        "END:VEVENT",
      );
    }

    lines.push("END:VCALENDAR");
    return new Response(lines.join("\r\n"), {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="club-calendar.ics"',
        "Cache-Control": isAuthedFeed ? "private, max-age=300" : "public, max-age=300",
      },
    });
  });

  app.post("/api/v1/events", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = CreateEventSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid event payload", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    const startsAt = new Date(data.startsAt);
    const endsAt = new Date(data.endsAt);
    if (endsAt <= startsAt) {
      return c.json({ error: "endsAt must be after startsAt" }, 400);
    }

    const pdfCheck = normalizeWaiverPdfBase64(data.guestWaiverFileData);
    if (!pdfCheck.ok) {
      return c.json({ error: pdfCheck.error }, 400);
    }
    const guestWaiverText = data.guestWaiverText?.trim() || null;
    const guestWaiverFileData = pdfCheck.data;
    const guestWaiverFileName = guestWaiverFileData
      ? (data.guestWaiverFileName?.trim() || "event-waiver.pdf")
      : null;

    const durationMs = endsAt.getTime() - startsAt.getTime();
    const totalCount = data.recurrence ? data.recurrence.count : 1;
    const seriesId = data.recurrence ? crypto.randomUUID() : null;
    const coachId = data.coachId ?? actor.userId;

    const rowsToInsert = [];
    for (let i = 0; i < totalCount; i += 1) {
      const occStart = new Date(startsAt.getTime());
      if (data.recurrence?.frequency === "weekly") {
        occStart.setDate(occStart.getDate() + i * 7);
      } else if (data.recurrence?.frequency === "biweekly") {
        occStart.setDate(occStart.getDate() + i * 14);
      } else if (data.recurrence?.frequency === "monthly") {
        occStart.setMonth(occStart.getMonth() + i);
      }
      const occEnd = new Date(occStart.getTime() + durationMs);
      rowsToInsert.push({
        title: data.title,
        description: data.description,
        workoutNotes: data.workoutNotes,
        category: data.category,
        location: data.location,
        startsAt: occStart,
        endsAt: occEnd,
        capacity: data.capacity ?? null,
        priceCents: data.priceCents,
        membershipRequired: data.membershipRequired,
        requireEventWaiver: data.requireEventWaiver,
        guestWaiverText,
        guestWaiverFileName,
        guestWaiverFileData,
        slackAutoPostHoursBefore: data.slackAutoPostHoursBefore ?? null,
        coachId,
        seriesId,
      });
    }

    const createdRows = await db.insert(events).values(rowsToInsert).returning();
    let created = createdRows[0];

    await logAudit(db, {
      actorUserId: actor.userId,
      action: data.recurrence ? "event.series_created" : "event.created",
      targetType: "event",
      targetId: created.id,
      metadata: {
        title: created.title,
        priceCents: created.priceCents,
        membershipRequired: created.membershipRequired,
        requireEventWaiver: created.requireEventWaiver,
        hasCustomWaiver: Boolean(guestWaiverText || guestWaiverFileData),
        count: createdRows.length,
        seriesId,
      },
    });

    let slackResult: { posted: boolean; channels: string[]; error?: string } | undefined;
    if (data.postToSlack) {
      slackResult = await postEventToSlackChannels(
        { db, config, slackSender },
        {
          ev: created,
          actor,
          slackTargetId: data.slackTargetId,
        },
      );
      if (slackResult.posted) {
        const [refreshed] = await db.select().from(events).where(eq(events.id, created.id)).limit(1);
        if (refreshed) created = refreshed;
      }
    }

    return c.json(
      {
        event: stripWaiverBlob(created),
        ...(createdRows.length > 1 ? { events: createdRows.map(stripWaiverBlob), seriesId } : {}),
        ...(slackResult ? { slack: slackResult } : {}),
      },
      201,
    );
  });

  // Update event details / coach workout notes (and optionally post to Slack)
  app.patch("/api/v1/events/:id", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const id = c.req.param("id");
    const [existing] = await db
      .select()
      .from(events)
      .where(and(eq(events.id, id), isNull(events.canceledAt)))
      .limit(1);
    if (!existing) return c.json({ error: "Event not found" }, 404);

    const body = await readJsonBody(c);
    const parsed = UpdateEventSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid event update payload", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;

    // Coaches may update workoutNotes and description; other fields require admin role
    const adminOnlyFields = [
      "title",
      "category",
      "location",
      "startsAt",
      "endsAt",
      "capacity",
      "priceCents",
      "membershipRequired",
      "requireEventWaiver",
      "guestWaiverText",
      "guestWaiverFileName",
      "guestWaiverFileData",
      "slackAutoPostHoursBefore",
      "coachId",
    ] as const;
    if (actor.role !== "admin") {
      const attemptedAdminField = adminOnlyFields.find((f) => data[f] !== undefined);
      if (attemptedAdminField) {
        return c.json(
          { error: `Only admins can modify '${attemptedAdminField}'. Coaches can update workoutNotes and description.` },
          403,
        );
      }
    }

    const nextStartsAt = data.startsAt ? new Date(data.startsAt) : existing.startsAt;
    const nextEndsAt = data.endsAt ? new Date(data.endsAt) : existing.endsAt;
    if (nextEndsAt <= nextStartsAt) {
      return c.json({ error: "endsAt must be after startsAt" }, 400);
    }

    const patch: Partial<typeof events.$inferInsert> = {};
    if (data.title !== undefined) patch.title = data.title;
    if (data.description !== undefined) patch.description = data.description;
    if (data.workoutNotes !== undefined) patch.workoutNotes = data.workoutNotes;
    if (data.category !== undefined) patch.category = data.category;
    if (data.location !== undefined) patch.location = data.location;
    if (data.startsAt !== undefined) patch.startsAt = nextStartsAt;
    if (data.endsAt !== undefined) patch.endsAt = nextEndsAt;
    if (data.capacity !== undefined) patch.capacity = data.capacity;
    if (data.priceCents !== undefined) patch.priceCents = data.priceCents;
    if (data.membershipRequired !== undefined) patch.membershipRequired = data.membershipRequired;
    if (data.requireEventWaiver !== undefined) patch.requireEventWaiver = data.requireEventWaiver;
    if (data.guestWaiverText !== undefined) {
      patch.guestWaiverText = data.guestWaiverText?.trim() || null;
    }
    if (data.guestWaiverFileData !== undefined) {
      const pdfCheck = normalizeWaiverPdfBase64(data.guestWaiverFileData);
      if (!pdfCheck.ok) {
        return c.json({ error: pdfCheck.error }, 400);
      }
      patch.guestWaiverFileData = pdfCheck.data;
      patch.guestWaiverFileName = pdfCheck.data
        ? (data.guestWaiverFileName?.trim() || existing.guestWaiverFileName || "event-waiver.pdf")
        : null;
    } else if (data.guestWaiverFileName !== undefined) {
      patch.guestWaiverFileName = data.guestWaiverFileName?.trim() || null;
    }
    if (data.slackAutoPostHoursBefore !== undefined) {
      patch.slackAutoPostHoursBefore = data.slackAutoPostHoursBefore;
    }
    if (data.coachId !== undefined) patch.coachId = data.coachId;

    const editScope = data.scope ?? (c.req.query("scope") === "series" ? "series" : "single");
    let updated = existing;
    let updatedCount = 0;

    if (Object.keys(patch).length > 0) {
      if (editScope === "series" && existing.seriesId) {
        const seriesRows = await db
          .select()
          .from(events)
          .where(
            and(
              eq(events.seriesId, existing.seriesId),
              gte(events.startsAt, existing.startsAt),
              isNull(events.canceledAt),
            ),
          )
          .orderBy(asc(events.startsAt));

        const timeChanged = data.startsAt !== undefined || data.endsAt !== undefined;
        const startDeltaMs = nextStartsAt.getTime() - existing.startsAt.getTime();
        const newDurationMs = nextEndsAt.getTime() - nextStartsAt.getTime();

        const batchStatements: BatchItem<"sqlite">[] = [];
        for (const occ of seriesRows) {
          const occPatch: Partial<typeof events.$inferInsert> = { ...patch };
          if (timeChanged) {
            const shiftedStart = new Date(occ.startsAt.getTime() + startDeltaMs);
            occPatch.startsAt = shiftedStart;
            occPatch.endsAt = new Date(shiftedStart.getTime() + newDurationMs);
          }
          batchStatements.push(db.update(events).set(occPatch).where(eq(events.id, occ.id)));
        }
        if (batchStatements.length > 0) {
          await db.batch(batchStatements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
        }
        updatedCount = seriesRows.length;
        const [refreshed] = await db.select().from(events).where(eq(events.id, id)).limit(1);
        if (refreshed) updated = refreshed;

        await logAudit(db, {
          actorUserId: actor.userId,
          action: "event.series_updated",
          targetType: "event",
          targetId: id,
          metadata: {
            fields: Object.keys(patch),
            title: updated.title,
            seriesId: existing.seriesId,
            updatedCount,
          },
        });
      } else {
        const [row] = await db
          .update(events)
          .set(patch)
          .where(eq(events.id, id))
          .returning();
        updated = row;
        updatedCount = 1;

        await logAudit(db, {
          actorUserId: actor.userId,
          action:
            Object.keys(patch).every((k) => k === "workoutNotes" || k === "description")
              ? "event.workout_updated"
              : "event.updated",
          targetType: "event",
          targetId: id,
          metadata: { fields: Object.keys(patch), title: updated.title },
        });
      }
    }

    let slackResult: { posted: boolean; channels: string[]; error?: string } | undefined;
    if (data.postToSlack) {
      slackResult = await postEventToSlackChannels(
        { db, config, slackSender },
        {
          ev: updated,
          actor,
          slackTargetId: data.slackTargetId,
        },
      );
      if (slackResult.posted) {
        const [refreshed] = await db.select().from(events).where(eq(events.id, id)).limit(1);
        if (refreshed) updated = refreshed;
      }
    }

    return c.json({
      ok: true,
      event: stripWaiverBlob(updated),
      updatedCount,
      ...(slackResult ? { slack: slackResult } : {}),
    });
  });

  // Post (or re-post) an event & workout to Slack
  app.post("/api/v1/events/:id/slack", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const id = c.req.param("id");
    const [ev] = await db
      .select()
      .from(events)
      .where(and(eq(events.id, id), isNull(events.canceledAt)))
      .limit(1);
    if (!ev) return c.json({ error: "Event not found" }, 404);

    const body = await readJsonBody(c);
    const parsed = PostEventToSlackSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid Slack post payload", details: parsed.error.flatten() }, 400);
    }

    const slackResult = await postEventToSlackChannels(
      { db, config, slackSender },
      {
        ev,
        actor,
        slackTargetId: parsed.data.slackTargetId,
      },
    );
    if (!slackResult.posted) {
      return c.json(
        { error: slackResult.error ?? "Failed to post to Slack", slack: slackResult },
        slackResult.error?.includes("No Slack webhook") ? 400 : 502,
      );
    }

    const [refreshed] = await db.select().from(events).where(eq(events.id, id)).limit(1);
    return c.json({
      ok: true,
      event: stripWaiverBlob(refreshed ?? ev),
      slack: slackResult,
    });
  });

  app.delete("/api/v1/events/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");
    const scope = c.req.query("scope");

    const [target] = await db.select().from(events).where(eq(events.id, id)).limit(1);
    if (!target) return c.json({ error: "Event not found" }, 404);

    const now = new Date();
    let canceledCount = 1;
    if (scope === "series" && target.seriesId) {
      const canceledRows = await db
        .update(events)
        .set({ canceledAt: now })
        .where(
          and(
            eq(events.seriesId, target.seriesId),
            gte(events.startsAt, target.startsAt),
            isNull(events.canceledAt),
          ),
        )
        .returning();
      canceledCount = canceledRows.length;
    } else {
      await db.update(events).set({ canceledAt: now }).where(eq(events.id, id));
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: scope === "series" ? "event.series_canceled" : "event.canceled",
      targetType: "event",
      targetId: id,
      metadata: { canceledCount, seriesId: target.seriesId },
    });

    return c.json({ ok: true, canceledCount });
  });

  // Session Registration (Free or Paid via Stripe Checkout / Mock Checkout)
  app.post("/api/v1/events/:id/register", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const eventId = c.req.param("id");
    const [ev] = await db
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), isNull(events.canceledAt)))
      .limit(1);

    if (!ev) return c.json({ error: "Event not found" }, 404);

    if (ev.membershipRequired && actor.membershipStatus !== "active" && actor.role === "member") {
      return c.json(
        {
          error: "An active club membership is required to register for sessions.",
          code: "MEMBERSHIP_REQUIRED",
        },
        403,
      );
    }

    const body = await readJsonBody<{
      successUrl?: string;
      cancelUrl?: string;
      waiverAccepted?: boolean;
    }>(c);

    if (ev.requireEventWaiver && body.waiverAccepted !== true) {
      return c.json(
        {
          error: "You must read and accept this event's waiver before registering.",
          code: "EVENT_WAIVER_REQUIRED",
        },
        400,
      );
    }

    const [existing] = await db
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, eventId),
          eq(eventRegistrations.userId, actor.userId),
          ne(eventRegistrations.status, "canceled"),
        ),
      )
      .limit(1);

    if (existing && (existing.status === "confirmed" || existing.status === "waitlisted")) {
      return c.json({ ok: true, alreadyRegistered: true, registration: existing });
    }

    const [countRow] = await db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(eventRegistrations)
      .where(
        and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.status, "confirmed")),
      );
    const confirmedCount = Number(countRow?.count ?? 0);
    const isFull = ev.capacity != null && confirmedCount >= ev.capacity;
    const now = new Date();
    const waiverFields = ev.requireEventWaiver
      ? {
          guestWaiverSigned: true,
          guestWaiverAcceptedAt: now,
          guestWaiverIp: getClientIp(c),
        }
      : {};

    if (ev.priceCents > 0) {
      if (isFull) {
        return c.json({ error: "This paid session is currently full." }, 409);
      }

      const [userRow] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      const successUrl = body.successUrl ?? `${config.APP_URL}/calendar.html?registered=${ev.id}`;
      const cancelUrl = body.cancelUrl ?? `${config.APP_URL}/calendar.html`;

      const reg =
        existing ??
        (
          await db
            .insert(eventRegistrations)
            .values({
              eventId,
              userId: actor.userId,
              status: "pending_payment",
              paymentStatus: "pending",
              ...waiverFields,
            })
            .returning()
        )[0];

      const checkout = await billing.createEventCheckout({
        email: actor.email,
        eventTitle: ev.title,
        priceCents: ev.priceCents,
        stripeCustomerId: userRow?.stripeCustomerId,
        metadata: {
          kind: "event_registration",
          registrationId: reg.id,
          eventId: ev.id,
          userId: actor.userId,
        },
        successUrl,
        cancelUrl,
      });

      await db
        .update(eventRegistrations)
        .set({
          stripeCheckoutSessionId: checkout.sessionId,
          ...waiverFields,
          updatedAt: now,
        })
        .where(eq(eventRegistrations.id, reg.id));

      await db.insert(transactions).values({
        userId: actor.userId,
        eventId: ev.id,
        type: "event",
        amountCents: ev.priceCents,
        status: "pending",
        stripeSessionId: checkout.sessionId,
        description: `Session registration: ${ev.title}`,
      });

      return c.json(
        {
          ok: true,
          requiresPayment: true,
          checkoutUrl: checkout.checkoutUrl,
          checkoutMode: checkout.mode,
          registration: { ...reg, ...waiverFields, stripeCheckoutSessionId: checkout.sessionId },
        },
        202,
      );
    }

    const nextStatus = isFull ? "waitlisted" : "confirmed";
    const [reg] = await db
      .insert(eventRegistrations)
      .values({
        eventId,
        userId: actor.userId,
        status: nextStatus,
        paymentStatus: "free",
        ...waiverFields,
      })
      .returning();

    await emailSender.send({
      to: actor.email,
      subject:
        nextStatus === "confirmed" ? `Confirmed: ${ev.title}` : `Waitlisted: ${ev.title}`,
      html: `<p>Hi ${actor.firstName},</p><p>Your registration for <strong>${ev.title}</strong> (${ev.location}) is <strong>${nextStatus}</strong>.</p><p>Start time: ${ev.startsAt.toUTCString()}</p>`,
      text: `Hi ${actor.firstName},\n\nYour registration for ${ev.title} (${ev.location}) is ${nextStatus}.\nStart time: ${ev.startsAt.toUTCString()}`,
    });

    return c.json({ ok: true, requiresPayment: false, registration: reg }, 201);
  });

  // Public Non-Member Guest Registration with Waiver Acceptance (Free or Paid)
  app.post("/api/v1/events/:id/register-guest", async (c) => {
    const eventId = c.req.param("id");
    const [ev] = await db
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), isNull(events.canceledAt)))
      .limit(1);

    if (!ev) return c.json({ error: "Event not found" }, 404);

    if (ev.membershipRequired) {
      return c.json(
        {
          error: "This event is for active club members only.",
          code: "MEMBERSHIP_REQUIRED",
        },
        403,
      );
    }

    const body = await readJsonBody(c);
    const parsed = GuestEventRegistrationSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid guest registration", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    const guestName = `${data.firstName} ${data.lastName}`.trim();
    const now = new Date();
    const ipAddress = getClientIp(c);

    // Check duplicate guest registration for this event by email
    const [existing] = await db
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, eventId),
          sql`lower(${eventRegistrations.guestEmail}) = ${data.email}`,
          ne(eventRegistrations.status, "canceled"),
        ),
      )
      .limit(1);

    if (existing && (existing.status === "confirmed" || existing.status === "waitlisted")) {
      return c.json({ ok: true, alreadyRegistered: true, registration: existing });
    }

    const [countRow] = await db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(eventRegistrations)
      .where(
        and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.status, "confirmed")),
      );
    const confirmedCount = Number(countRow?.count ?? 0);
    const isFull = ev.capacity != null && confirmedCount >= ev.capacity;

    const noteParts = ["Guest self-registered"];
    if (data.phone) noteParts.push(`Phone: ${data.phone}`);
    if (data.notes) noteParts.push(data.notes);
    const combinedNotes = noteParts.join(" · ");

    if (ev.priceCents > 0) {
      if (isFull) {
        return c.json({ error: "This paid event is currently full." }, 409);
      }

      const successUrl = data.successUrl ?? `${config.APP_URL}/calendar.html?registered=${ev.id}`;
      const cancelUrl = data.cancelUrl ?? `${config.APP_URL}/calendar.html`;

      const reg =
        existing ??
        (
          await db
            .insert(eventRegistrations)
            .values({
              eventId,
              userId: null,
              guestName,
              guestEmail: data.email,
              status: "pending_payment",
              paymentStatus: "pending",
              guestWaiverSigned: true,
              guestWaiverAcceptedAt: now,
              guestWaiverIp: ipAddress,
              notes: combinedNotes,
            })
            .returning()
        )[0];

      const checkout = await billing.createEventCheckout({
        email: data.email,
        eventTitle: ev.title,
        priceCents: ev.priceCents,
        metadata: {
          kind: "event_registration",
          registrationId: reg.id,
          eventId: ev.id,
          guestEmail: data.email,
        },
        successUrl,
        cancelUrl,
      });

      await db
        .update(eventRegistrations)
        .set({
          guestName,
          guestWaiverSigned: true,
          guestWaiverAcceptedAt: now,
          guestWaiverIp: ipAddress,
          notes: combinedNotes,
          stripeCheckoutSessionId: checkout.sessionId,
          updatedAt: now,
        })
        .where(eq(eventRegistrations.id, reg.id));

      await db.insert(transactions).values({
        userId: null,
        eventId: ev.id,
        type: "event",
        amountCents: ev.priceCents,
        status: "pending",
        stripeSessionId: checkout.sessionId,
        description: `Guest registration (${guestName}): ${ev.title}`,
      });

      return c.json(
        {
          ok: true,
          requiresPayment: true,
          checkoutUrl: checkout.checkoutUrl,
          checkoutMode: checkout.mode,
          registration: { ...reg, stripeCheckoutSessionId: checkout.sessionId },
        },
        202,
      );
    }

    const nextStatus = isFull ? "waitlisted" : "confirmed";
    const [reg] = await db
      .insert(eventRegistrations)
      .values({
        eventId,
        userId: null,
        guestName,
        guestEmail: data.email,
        status: nextStatus,
        paymentStatus: "free",
        guestWaiverSigned: true,
        guestWaiverAcceptedAt: now,
        guestWaiverIp: ipAddress,
        notes: combinedNotes,
      })
      .returning();

    await emailSender.send({
      to: data.email,
      subject:
        nextStatus === "confirmed" ? `Confirmed: ${ev.title}` : `Waitlisted: ${ev.title}`,
      html: `<p>Hi ${data.firstName},</p><p>Your guest registration for <strong>${ev.title}</strong> (${ev.location}) is <strong>${nextStatus}</strong> and your waiver has been recorded.</p><p>Start time: ${ev.startsAt.toUTCString()}</p>`,
      text: `Hi ${data.firstName},\n\nYour guest registration for ${ev.title} (${ev.location}) is ${nextStatus} and your waiver has been recorded.\nStart time: ${ev.startsAt.toUTCString()}`,
    });

    return c.json({ ok: true, requiresPayment: false, registration: reg }, 201);
  });

  // Unregister (with automatic waitlist promotion)
  app.delete("/api/v1/events/:id/register", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const eventId = c.req.param("id");
    const [existing] = await db
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, eventId),
          eq(eventRegistrations.userId, actor.userId),
          ne(eventRegistrations.status, "canceled"),
        ),
      )
      .limit(1);

    if (!existing) {
      return c.json({ error: "No active registration found" }, 404);
    }

    const wasConfirmed = existing.status === "confirmed";
    await db
      .update(eventRegistrations)
      .set({ status: "canceled", updatedAt: new Date() })
      .where(eq(eventRegistrations.id, existing.id));

    let promotedRegistrationId: string | null = null;
    if (wasConfirmed) {
      const [ev] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
      if (ev && ev.priceCents === 0) {
        const [nextWaitlisted] = await db
          .select({
            id: eventRegistrations.id,
            userId: eventRegistrations.userId,
            email: users.email,
            firstName: users.firstName,
            guestEmail: eventRegistrations.guestEmail,
            guestName: eventRegistrations.guestName,
          })
          .from(eventRegistrations)
          .leftJoin(users, eq(users.id, eventRegistrations.userId))
          .where(
            and(
              eq(eventRegistrations.eventId, eventId),
              eq(eventRegistrations.status, "waitlisted"),
            ),
          )
          .orderBy(asc(eventRegistrations.createdAt))
          .limit(1);

        if (nextWaitlisted) {
          await db
            .update(eventRegistrations)
            .set({ status: "confirmed", updatedAt: new Date() })
            .where(eq(eventRegistrations.id, nextWaitlisted.id));
          promotedRegistrationId = nextWaitlisted.id;

          const notifyEmail = nextWaitlisted.email ?? nextWaitlisted.guestEmail;
          const notifyName = nextWaitlisted.firstName ?? nextWaitlisted.guestName ?? "Athlete";
          if (notifyEmail) {
            await emailSender.send({
              to: notifyEmail,
              subject: `Spot opened! You're in for ${ev.title}`,
              html: `<p>Hi ${notifyName},</p><p>A spot opened up and you've been promoted from the waitlist to <strong>confirmed</strong> for <strong>${ev.title}</strong>.</p>`,
              text: `A spot opened up and you've been promoted from the waitlist to confirmed for ${ev.title}.`,
            });
          }
        }
      }
    }

    return c.json({ ok: true, promotedRegistrationId });
  });

  // Poolside Coach Roster View
  app.get("/api/v1/events/:id/roster", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;

    const eventId = c.req.param("id");
    const [ev] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
    if (!ev) return c.json({ error: "Event not found" }, 404);

    const rows = await db
      .select({
        registrationId: eventRegistrations.id,
        userId: eventRegistrations.userId,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        guestName: eventRegistrations.guestName,
        guestEmail: eventRegistrations.guestEmail,
        status: eventRegistrations.status,
        paymentStatus: eventRegistrations.paymentStatus,
        checkedInAt: eventRegistrations.checkedInAt,
        addedByCoachId: eventRegistrations.addedByCoachId,
        guestWaiverSigned: eventRegistrations.guestWaiverSigned,
        notes: eventRegistrations.notes,
        membershipStatus: memberships.status,
        membershipExpiresAt: memberships.expiresAt,
        waiverCount: sql<number>`case when ${eventRegistrations.userId} is null then 0 else (select cast(count(*) as integer) from waiver_acceptances w where w.user_id = ${eventRegistrations.userId}) end`,
        createdAt: eventRegistrations.createdAt,
      })
      .from(eventRegistrations)
      .leftJoin(users, eq(users.id, eventRegistrations.userId))
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .where(
        and(eq(eventRegistrations.eventId, eventId), ne(eventRegistrations.status, "canceled")),
      )
      .orderBy(asc(eventRegistrations.createdAt));

    const nowMs = Date.now();
    const roster = rows.map((r) => {
      const isGuest = !r.userId;
      return {
        registrationId: r.registrationId,
        userId: r.userId,
        name: isGuest ? (r.guestName ?? "Walk-up Guest") : `${r.firstName} ${r.lastName}`,
        email: isGuest ? r.guestEmail : r.email,
        isGuest,
        membershipStatus: isGuest
          ? "guest"
          : resolveMembershipStatus(r.membershipStatus, r.membershipExpiresAt, nowMs),
        hasWaiver: isGuest || ev.requireEventWaiver ? r.guestWaiverSigned : Number(r.waiverCount) > 0,
        status: r.status,
        paymentStatus: r.paymentStatus,
        checkedIn: Boolean(r.checkedInAt),
        checkedInAt: r.checkedInAt,
        addedByCoach: Boolean(r.addedByCoachId),
        notes: r.notes,
      };
    });

    const settings = await getClubSettings(db);
    const slackTargets = listPublicSlackTargets(settings, config);

    return c.json({ event: stripWaiverBlob(ev), roster, slackTargets });
  });

  // Poolside Check-In Toggle
  app.patch("/api/v1/events/:id/roster/:regId/checkin", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const settings = await getClubSettings(db);
    if (!settings.enableCoachCheckin) {
      return c.json({ error: "Coach check-in is disabled in site settings." }, 403);
    }

    const eventId = c.req.param("id");
    const regId = c.req.param("regId");
    const body = await readJsonBody<{ checkedIn?: boolean }>(c);

    const [existing] = await db
      .select()
      .from(eventRegistrations)
      .where(and(eq(eventRegistrations.id, regId), eq(eventRegistrations.eventId, eventId)))
      .limit(1);

    if (!existing) return c.json({ error: "Registration not found" }, 404);

    const nextCheckedIn = body.checkedIn !== undefined ? body.checkedIn : !existing.checkedInAt;
    const [updated] = await db
      .update(eventRegistrations)
      .set({
        checkedInAt: nextCheckedIn ? new Date() : null,
        checkedInBy: nextCheckedIn ? actor.userId : null,
        updatedAt: new Date(),
      })
      .where(eq(eventRegistrations.id, regId))
      .returning();

    return c.json({
      ok: true,
      registrationId: updated.id,
      checkedIn: Boolean(updated.checkedInAt),
      checkedInAt: updated.checkedInAt,
    });
  });

  // Poolside Coach Walk-Up Add
  app.post("/api/v1/events/:id/roster/walkup", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const eventId = c.req.param("id");
    const [ev] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
    if (!ev) return c.json({ error: "Event not found" }, 404);

    const body = await readJsonBody(c);
    const parsed = CoachWalkupSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid walk-up payload", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    const settings = await getClubSettings(db);
    const now = new Date();
    const autoCheckinAt = settings.enableCoachCheckin ? now : null;
    const autoCheckinBy = settings.enableCoachCheckin ? actor.userId : null;
    const paymentStatus = ev.priceCents > 0 ? (data.compPayment ? "comped" : "pending") : "free";

    if (data.userId) {
      const [member] = await db.select().from(users).where(eq(users.id, data.userId)).limit(1);
      if (!member) return c.json({ error: "Member not found" }, 404);

      const [existing] = await db
        .select()
        .from(eventRegistrations)
        .where(
          and(
            eq(eventRegistrations.eventId, eventId),
            eq(eventRegistrations.userId, data.userId),
            ne(eventRegistrations.status, "canceled"),
          ),
        )
        .limit(1);

      if (existing) {
        const [updated] = await db
          .update(eventRegistrations)
          .set({
            status: "confirmed",
            checkedInAt: autoCheckinAt ?? existing.checkedInAt,
            checkedInBy: autoCheckinBy ?? existing.checkedInBy,
            notes: data.notes ?? existing.notes,
            updatedAt: now,
          })
          .where(eq(eventRegistrations.id, existing.id))
          .returning();
        return c.json({ ok: true, registration: updated });
      }

      const [created] = await db
        .insert(eventRegistrations)
        .values({
          eventId,
          userId: data.userId,
          status: "confirmed",
          checkedInAt: autoCheckinAt,
          checkedInBy: autoCheckinBy,
          addedByCoachId: actor.userId,
          paymentStatus,
          notes: data.notes ?? "Added poolside by coach",
        })
        .returning();

      await logAudit(db, {
        actorUserId: actor.userId,
        action: "roster.coach_walkup_member",
        targetType: "event",
        targetId: eventId,
        metadata: { userId: data.userId, email: member.email },
      });

      return c.json({ ok: true, registration: created }, 201);
    }

    const [created] = await db
      .insert(eventRegistrations)
      .values({
        eventId,
        userId: null,
        guestName: `${data.firstName} ${data.lastName}`,
        guestEmail: data.email ?? null,
        status: "confirmed",
        checkedInAt: autoCheckinAt,
        checkedInBy: autoCheckinBy,
        addedByCoachId: actor.userId,
        guestWaiverSigned: data.guestWaiverSigned,
        paymentStatus,
        notes: data.notes ?? "Walk-up guest added poolside",
      })
      .returning();

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "roster.coach_walkup_guest",
      targetType: "event",
      targetId: eventId,
      metadata: { guestEmail: data.email ?? null, guestName: created.guestName },
    });

    return c.json({ ok: true, registration: created }, 201);
  });
}
