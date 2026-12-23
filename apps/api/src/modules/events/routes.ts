import type { Hono } from "hono";
import { and, asc, desc, eq, gte, inArray, isNull, lt, lte, ne, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  AddEventGuestsSchema,
  CancelEventSchema,
  CoachWalkupSchema,
  CreateEventSchema,
  DeleteEventSchema,
  GuestEventRegistrationSchema,
  MemberGuestInputSchema,
  PostEventToSlackSchema,
  UpdateEventSchema,
} from "@clubroster/shared";
import { z } from "zod";
import type { Database } from "../../db/index.js";
import type { AppConfig } from "../../config.js";
import { renderBrandedEmailShell, type EmailSender } from "../../lib/email.js";
import type { BillingProvider } from "../../lib/stripe.js";
import { randomToken } from "../../lib/crypto.js";
import {
  buildEventCanceledSlackPayload,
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

function stripWaiverBlob<
  T extends {
    id: string;
    priceCents: number;
    guestPriceCents?: number | null;
    guestWaiverFileData?: string | null;
    guestWaiverFileName?: string | null;
    guestWaiverText?: string | null;
    membershipRequired: boolean;
  },
>(ev: T) {
  const { guestWaiverFileData, ...rest } = ev;
  const hasFile = Boolean(guestWaiverFileData && guestWaiverFileData.length > 0);
  return {
    ...rest,
    effectiveGuestPriceCents: ev.guestPriceCents ?? ev.priceCents,
    guestsAllowed: !ev.membershipRequired,
    hasCustomWaiver: Boolean(ev.guestWaiverText?.trim() || hasFile),
    guestWaiverFileUrl: hasFile ? `/api/v1/events/${ev.id}/waiver` : null,
  };
}

function escapeHtmlText(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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
    const onlyPast = c.req.query("onlyPast");
    const fromParam = c.req.query("from");
    const toParam = c.req.query("to");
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

    const hideCanceled = c.req.query("hideCanceled") === "true";
    const conditions = [];
    if (hideCanceled) {
      conditions.push(isNull(events.canceledAt));
    }
    if (category) {
      conditions.push(eq(events.category, category));
    }
    const fromDate = fromParam ? new Date(fromParam) : null;
    const toDate = toParam ? new Date(toParam) : null;
    const hasCustomRange =
      Boolean(fromDate && !Number.isNaN(fromDate.getTime())) ||
      Boolean(toDate && !Number.isNaN(toDate.getTime()));

    if (todayOnly === "true") {
      conditions.push(gte(events.endsAt, startOfToday));
      conditions.push(lte(events.startsAt, endOfToday));
    } else if (onlyPast === "true") {
      conditions.push(lt(events.endsAt, startOfToday));
    } else if (hasCustomRange) {
      if (fromDate && !Number.isNaN(fromDate.getTime())) {
        conditions.push(gte(events.endsAt, fromDate));
      }
      if (toDate && !Number.isNaN(toDate.getTime())) {
        conditions.push(lte(events.startsAt, toDate));
      }
    } else if (includePast !== "true") {
      conditions.push(gte(events.endsAt, startOfToday));
    }

    const rowLimit = includePast === "true" || onlyPast === "true" || hasCustomRange ? 300 : 100;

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
        guestPriceCents: events.guestPriceCents,
        allowMemberGuests: events.allowMemberGuests,
        maxGuestsPerMember: events.maxGuestsPerMember,
        activities: events.activities,
        allowMultipleActivities: events.allowMultipleActivities,
        membershipRequired: events.membershipRequired,
        requireEventWaiver: events.requireEventWaiver,
        guestWaiverText: events.guestWaiverText,
        guestWaiverFileName: events.guestWaiverFileName,
        hasGuestWaiverFile: sql<number>`case when ${events.guestWaiverFileData} is not null and length(${events.guestWaiverFileData}) > 0 then 1 else 0 end`,
        coachId: events.coachId,
        seriesId: events.seriesId,
        slackPostedAt: events.slackPostedAt,
        slackAutoPostHoursBefore: events.slackAutoPostHoursBefore,
        canceledAt: events.canceledAt,
        cancelReason: events.cancelReason,
        coachFirstName: users.firstName,
        coachLastName: users.lastName,
      })
      .from(events)
      .leftJoin(users, eq(users.id, events.coachId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(onlyPast === "true" ? desc(events.startsAt) : asc(events.startsAt))
      .limit(rowLimit);

    if (eventRows.length === 0) {
      return c.json({ events: [] });
    }

    const regs = await db
      .select({
        id: eventRegistrations.id,
        eventId: eventRegistrations.eventId,
        userId: eventRegistrations.userId,
        invitedByUserId: eventRegistrations.invitedByUserId,
        guestName: eventRegistrations.guestName,
        guestEmail: eventRegistrations.guestEmail,
        activityId: eventRegistrations.activityId,
        activityName: eventRegistrations.activityName,
        guestWaiverSigned: eventRegistrations.guestWaiverSigned,
        status: eventRegistrations.status,
        paymentStatus: eventRegistrations.paymentStatus,
        checkedInAt: eventRegistrations.checkedInAt,
      })
      .from(eventRegistrations)
      .where(ne(eventRegistrations.status, "canceled"));

    const countsByEvent = new Map<string, { confirmed: number; waitlisted: number; checkedIn: number }>();
    const countsByEventActivity = new Map<string, { confirmed: number; waitlisted: number }>();
    const myRegsByEvent = new Map<
      string,
      Array<{
        id: string;
        status: string;
        paymentStatus: string;
        activityId: string | null;
        activityName: string | null;
      }>
    >();
    const myGuestsByEvent = new Map<
      string,
      Array<{
        id: string;
        guestName: string;
        guestEmail: string | null;
        activityId: string | null;
        activityName: string | null;
        status: string;
        paymentStatus: string;
        guestWaiverSigned: boolean;
      }>
    >();

    for (const r of regs) {
      const entry = countsByEvent.get(r.eventId) ?? { confirmed: 0, waitlisted: 0, checkedIn: 0 };
      if (r.status === "confirmed") entry.confirmed += 1;
      if (r.status === "waitlisted") entry.waitlisted += 1;
      if (r.checkedInAt) entry.checkedIn += 1;
      countsByEvent.set(r.eventId, entry);

      if (r.activityId) {
        const actKey = `${r.eventId}:${r.activityId}`;
        const actEntry = countsByEventActivity.get(actKey) ?? { confirmed: 0, waitlisted: 0 };
        if (r.status === "confirmed") actEntry.confirmed += 1;
        if (r.status === "waitlisted") actEntry.waitlisted += 1;
        countsByEventActivity.set(actKey, actEntry);
      }

      if (actor && r.userId === actor.userId) {
        const list = myRegsByEvent.get(r.eventId) ?? [];
        list.push({
          id: r.id,
          status: r.status,
          paymentStatus: r.paymentStatus,
          activityId: r.activityId ?? null,
          activityName: r.activityName ?? null,
        });
        myRegsByEvent.set(r.eventId, list);
      }
      if (actor && !r.userId && r.invitedByUserId === actor.userId) {
        const list = myGuestsByEvent.get(r.eventId) ?? [];
        list.push({
          id: r.id,
          guestName: r.guestName ?? "Guest",
          guestEmail: r.guestEmail ?? null,
          activityId: r.activityId ?? null,
          activityName: r.activityName ?? null,
          status: r.status,
          paymentStatus: r.paymentStatus,
          guestWaiverSigned: Boolean(r.guestWaiverSigned),
        });
        myGuestsByEvent.set(r.eventId, list);
      }
    }

    const enriched = eventRows.map((ev) => {
      const counts = countsByEvent.get(ev.id) ?? { confirmed: 0, waitlisted: 0, checkedIn: 0 };
      const spotsRemaining =
        ev.capacity == null ? null : Math.max(0, ev.capacity - counts.confirmed);
      const guestsAllowed = !ev.membershipRequired;
      const effectiveGuestPriceCents = ev.guestPriceCents ?? ev.priceCents;
      const hasWaiverFile = Number(ev.hasGuestWaiverFile) > 0;
      const guestWaiverFileUrl = hasWaiverFile ? `/api/v1/events/${ev.id}/waiver` : null;
      const hasCustomWaiver = Boolean(ev.guestWaiverText?.trim() || hasWaiverFile);
      const rawActivities = Array.isArray(ev.activities) ? ev.activities : [];
      const myRegs = myRegsByEvent.get(ev.id) ?? [];
      const enrichedActivities = rawActivities.map((a) => {
        const ac = countsByEventActivity.get(`${ev.id}:${a.id}`) ?? { confirmed: 0, waitlisted: 0 };
        const actSpots = a.capacity == null ? null : Math.max(0, a.capacity - ac.confirmed);
        return {
          ...a,
          effectiveGuestPriceCents: a.guestPriceCents ?? a.priceCents,
          confirmedCount: ac.confirmed,
          waitlistedCount: ac.waitlisted,
          spotsRemaining: actSpots,
        };
      });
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
          guestPriceCents: ev.guestPriceCents ?? null,
          effectiveGuestPriceCents,
          allowMemberGuests: Boolean(ev.allowMemberGuests),
          maxGuestsPerMember: ev.maxGuestsPerMember ?? null,
          activities: enrichedActivities.map((a) => ({
            ...a,
            confirmedCount: showRoster ? a.confirmedCount : null,
            waitlistedCount: showRoster ? a.waitlistedCount : null,
            spotsRemaining: showRoster ? a.spotsRemaining : null,
          })),
          allowMultipleActivities: Boolean(ev.allowMultipleActivities),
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
          canceledAt: ev.canceledAt ?? null,
          cancelReason: ev.cancelReason ?? null,
          coachName: null,
          confirmedCount: showRoster ? counts.confirmed : null,
          waitlistedCount: showRoster ? counts.waitlisted : null,
          checkedInCount: null,
          spotsRemaining: showRoster ? spotsRemaining : null,
          detailsHidden: !showTime || !showLoc || !showRoster,
          myRegistration: null,
          myRegistrations: [],
          myGuests: [],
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
        guestPriceCents: ev.guestPriceCents ?? null,
        effectiveGuestPriceCents,
        allowMemberGuests: Boolean(ev.allowMemberGuests),
        maxGuestsPerMember: ev.maxGuestsPerMember ?? null,
        activities: enrichedActivities,
        allowMultipleActivities: Boolean(ev.allowMultipleActivities),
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
        canceledAt: ev.canceledAt ?? null,
        cancelReason: ev.cancelReason ?? null,
        coachName: isLoggedIn && ev.coachFirstName ? `${ev.coachFirstName} ${ev.coachLastName}` : null,
        confirmedCount: counts.confirmed,
        waitlistedCount: counts.waitlisted,
        checkedInCount: isLoggedIn ? counts.checkedIn : null,
        spotsRemaining,
        detailsHidden: false,
        myRegistration: myRegs[0] ?? null,
        myRegistrations: myRegs,
        myGuests: myGuestsByEvent.get(ev.id) ?? [],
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
      .where(gte(events.endsAt, now))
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
      const isCanceled = Boolean(ev.canceledAt);
      const icsDescParts: string[] = [];
      if (isCanceled) {
        icsDescParts.push(ev.cancelReason ? `CANCELED: ${ev.cancelReason}` : "CANCELED");
      }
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
        `SUMMARY:${escapeIcsText(isCanceled ? `[CANCELED] ${ev.title}` : ev.title)}`,
        ...(isCanceled ? ["STATUS:CANCELLED"] : []),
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
        guestPriceCents: data.guestPriceCents ?? null,
        allowMemberGuests: data.allowMemberGuests,
        maxGuestsPerMember: data.maxGuestsPerMember ?? null,
        activities: data.activities,
        allowMultipleActivities: data.allowMultipleActivities,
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
      "guestPriceCents",
      "allowMemberGuests",
      "maxGuestsPerMember",
      "activities",
      "allowMultipleActivities",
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
    if (data.guestPriceCents !== undefined) patch.guestPriceCents = data.guestPriceCents;
    if (data.allowMemberGuests !== undefined) patch.allowMemberGuests = data.allowMemberGuests;
    if (data.maxGuestsPerMember !== undefined) patch.maxGuestsPerMember = data.maxGuestsPerMember;
    if (data.activities !== undefined) patch.activities = data.activities;
    if (data.allowMultipleActivities !== undefined) {
      patch.allowMultipleActivities = data.allowMultipleActivities;
    }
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

  async function notifyAndRefundEvents(params: {
    targetEvents: Array<typeof events.$inferSelect>;
    actor: { userId: string; firstName: string; lastName: string };
    mode: "cancel" | "delete";
    reason?: string;
    notifyEmail: boolean;
    notifySlack: boolean;
    slackTargetId?: string;
    refundPaid: boolean;
  }): Promise<{
    emailedCount: number;
    refundedCount: number;
    refundErrors: string[];
    slack?: { posted: boolean; channels: string[]; error?: string };
  }> {
    const { targetEvents, actor, mode, reason, notifyEmail, notifySlack, slackTargetId, refundPaid } =
      params;
    const targetIds = targetEvents.map((e) => e.id);
    if (targetIds.length === 0) {
      return { emailedCount: 0, refundedCount: 0, refundErrors: [] };
    }

    const refundedSessionIds = new Set<string>();
    const refundedUserIds = new Set<string>();
    const refundErrors: string[] = [];
    let refundedCount = 0;

    if (refundPaid) {
      const paidTxs = await db
        .select()
        .from(transactions)
        .where(
          and(
            inArray(transactions.eventId, targetIds),
            eq(transactions.type, "event"),
            eq(transactions.status, "succeeded"),
          ),
        );

      for (const tx of paidTxs) {
        try {
          await billing.createRefund({
            paymentIntentId: tx.stripePaymentIntentId,
            checkoutSessionId: tx.stripeSessionId,
          });
          await db
            .update(transactions)
            .set({ status: "refunded" })
            .where(eq(transactions.id, tx.id));
          if (tx.stripeSessionId) {
            refundedSessionIds.add(tx.stripeSessionId);
            await db
              .update(eventRegistrations)
              .set({ paymentStatus: "refunded", updatedAt: new Date() })
              .where(eq(eventRegistrations.stripeCheckoutSessionId, tx.stripeSessionId));
          }
          if (tx.userId) refundedUserIds.add(tx.userId);
          refundedCount += 1;
        } catch (err) {
          refundErrors.push(
            `Transaction ${tx.id}: ${err instanceof Error ? err.message : "Refund failed"}`,
          );
        }
      }
    }

    let emailedCount = 0;
    if (notifyEmail) {
      const clubSettings = await getClubSettings(db);
      const regRows = await db
        .select({
          eventId: eventRegistrations.eventId,
          userId: eventRegistrations.userId,
          userEmail: users.email,
          userFirstName: users.firstName,
          userBounced: users.emailBounced,
          guestName: eventRegistrations.guestName,
          guestEmail: eventRegistrations.guestEmail,
          status: eventRegistrations.status,
          paymentStatus: eventRegistrations.paymentStatus,
          stripeCheckoutSessionId: eventRegistrations.stripeCheckoutSessionId,
        })
        .from(eventRegistrations)
        .leftJoin(users, eq(users.id, eventRegistrations.userId))
        .where(
          and(
            inArray(eventRegistrations.eventId, targetIds),
            inArray(eventRegistrations.status, ["confirmed", "waitlisted"]),
          ),
        );

      const eventById = new Map(targetEvents.map((e) => [e.id, e]));
      const sentKeys = new Set<string>();
      const cleanReason = reason?.trim() || "";

      for (const r of regRows) {
        const ev = eventById.get(r.eventId);
        if (!ev) continue;
        const email = r.userId ? (r.userBounced ? null : r.userEmail) : r.guestEmail;
        if (!email) continue;
        const dedupeKey = `${ev.id}:${email.toLowerCase()}`;
        if (sentKeys.has(dedupeKey)) continue;
        sentKeys.add(dedupeKey);

        const name = r.userFirstName ?? r.guestName ?? "Member";
        const wasRefunded =
          r.paymentStatus === "refunded" ||
          (r.stripeCheckoutSessionId ? refundedSessionIds.has(r.stripeCheckoutSessionId) : false) ||
          (r.userId ? refundedUserIds.has(r.userId) : false);
        const subject = `Canceled: ${ev.title}`;
        const dateStr = ev.startsAt.toUTCString();
        const reasonHtml = cleanReason
          ? `<p style="margin:12px 0;padding:12px 14px;background:#fef2f2;border-left:3px solid #dc2626;border-radius:6px;color:#7f1d1d;"><strong>Reason:</strong> ${escapeHtmlText(cleanReason)}</p>`
          : "";
        const refundHtml = wasRefunded
          ? `<p style="margin:12px 0;color:#065f46;font-weight:600;">Your registration payment has been automatically refunded to your original payment method.</p>`
          : "";
        const bodyHtml = `
          <p style="margin:0 0 12px;color:#334155;">Hi ${escapeHtmlText(name)},</p>
          <p style="margin:0 0 12px;color:#334155;"><strong>${escapeHtmlText(ev.title)}</strong> scheduled for ${escapeHtmlText(dateStr)} at ${escapeHtmlText(ev.location)} has been <strong>${mode === "delete" ? "canceled and removed from the calendar" : "canceled"}</strong>.</p>
          ${reasonHtml}
          ${refundHtml}
          <p style="margin:16px 0 0;"><a href="${escapeHtmlText(config.APP_URL)}/calendar.html" style="color:#0284c7;">View upcoming sessions</a></p>
        `;
        const html = renderBrandedEmailShell({
          clubName: config.CLUB_NAME,
          heading: subject,
          bodyHtml,
          theme: clubSettings.emailTheme,
        });
        const textParts = [
          `Hi ${name},`,
          "",
          `${ev.title} scheduled for ${dateStr} at ${ev.location} has been ${mode === "delete" ? "canceled and removed from the calendar" : "canceled"}.`,
          ...(cleanReason ? ["", `Reason: ${cleanReason}`] : []),
          ...(wasRefunded
            ? ["", "Your registration payment has been automatically refunded to your original payment method."]
            : []),
          "",
          `View upcoming sessions: ${config.APP_URL}/calendar.html`,
        ];

        try {
          await emailSender.send({
            to: email,
            subject,
            html,
            text: textParts.join("\n"),
          });
          emailedCount += 1;
        } catch (err) {
          console.error("[ClubRoster] Failed to send event cancellation email:", err);
        }
      }
    }

    let slackResult: { posted: boolean; channels: string[]; error?: string } | undefined;
    if (notifySlack && targetEvents.length > 0) {
      const lead = targetEvents[0];
      const settings = await getClubSettings(db);
      const targets = resolveSlackTargetsForCategory(
        settings,
        config,
        lead.category,
        slackTargetId,
      );
      if (targets.length === 0) {
        slackResult = {
          posted: false,
          channels: [],
          error: "No Slack webhook configured for this category. Add one in Admin → Settings.",
        };
      } else {
        const seriesSuffix =
          targetEvents.length > 1
            ? ` (${targetEvents.length} upcoming sessions in this series)`
            : "";
        const payload = buildEventCanceledSlackPayload({
          clubName: config.CLUB_NAME,
          appUrl: config.APP_URL,
          event: lead,
          reason: reason?.trim() ? `${reason.trim()}${seriesSuffix}` : seriesSuffix.trim() || null,
          canceledByName: `${actor.firstName} ${actor.lastName}`,
          deleted: mode === "delete",
        });
        const postedChannels: string[] = [];
        const errors: string[] = [];
        for (const t of targets) {
          const r = await slackSender.send(t.webhookUrl, payload);
          if (r.ok) postedChannels.push(t.label);
          else errors.push(`${t.label}: ${r.error ?? "Delivery failed"}`);
        }
        slackResult = {
          posted: postedChannels.length > 0,
          channels: postedChannels,
          ...(errors.length > 0 ? { error: errors.join("; ") } : {}),
        };
      }
    }

    return {
      emailedCount,
      refundedCount,
      refundErrors,
      ...(slackResult ? { slack: slackResult } : {}),
    };
  }

  // Cancel Event (keeps event visible on calendar with CANCELED badge, optional email/Slack/refunds)
  app.post("/api/v1/events/:id/cancel", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const body = await readJsonBody(c);
    const parsed = CancelEventSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return c.json({ error: "Invalid cancel event payload", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    if (data.refundPaid && actor.role !== "admin") {
      return c.json({ error: "Only admins can issue Stripe refunds." }, 403);
    }

    const [target] = await db.select().from(events).where(eq(events.id, id)).limit(1);
    if (!target) return c.json({ error: "Event not found" }, 404);

    const targetEvents =
      data.scope === "series" && target.seriesId
        ? await db
            .select()
            .from(events)
            .where(
              and(
                eq(events.seriesId, target.seriesId),
                gte(events.startsAt, target.startsAt),
                isNull(events.canceledAt),
              ),
            )
            .orderBy(asc(events.startsAt))
        : [target];

    const targetIds = targetEvents.map((e) => e.id);
    const now = new Date();
    const cancelReason = data.reason?.trim() || null;

    if (targetIds.length > 0) {
      await db
        .update(events)
        .set({ canceledAt: now, cancelReason })
        .where(inArray(events.id, targetIds));
    }

    const sideEffects = await notifyAndRefundEvents({
      targetEvents,
      actor,
      mode: "cancel",
      reason: cancelReason ?? undefined,
      notifyEmail: data.notifyEmail,
      notifySlack: data.notifySlack,
      slackTargetId: data.slackTargetId,
      refundPaid: data.refundPaid,
    });

    await logAudit(db, {
      actorUserId: actor.userId,
      action: data.scope === "series" ? "event.series_canceled" : "event.canceled",
      targetType: "event",
      targetId: id,
      metadata: {
        canceledCount: targetIds.length,
        seriesId: target.seriesId,
        reason: cancelReason,
        emailedCount: sideEffects.emailedCount,
        refundedCount: sideEffects.refundedCount,
        slackPosted: Boolean(sideEffects.slack?.posted),
      },
    });

    return c.json({
      ok: true,
      canceledCount: targetIds.length,
      ...sideEffects,
    });
  });

  // Restore a canceled event back to active on the calendar
  app.post("/api/v1/events/:id/restore", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");
    const body = await readJsonBody<{ scope?: "single" | "series" }>(c);
    const scope = body?.scope ?? (c.req.query("scope") === "series" ? "series" : "single");

    const [target] = await db.select().from(events).where(eq(events.id, id)).limit(1);
    if (!target) return c.json({ error: "Event not found" }, 404);

    let restoredCount = 1;
    if (scope === "series" && target.seriesId) {
      const rows = await db
        .update(events)
        .set({ canceledAt: null, cancelReason: null })
        .where(
          and(
            eq(events.seriesId, target.seriesId),
            gte(events.startsAt, target.startsAt),
          ),
        )
        .returning();
      restoredCount = rows.length;
    } else {
      await db
        .update(events)
        .set({ canceledAt: null, cancelReason: null })
        .where(eq(events.id, id));
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "event.restored",
      targetType: "event",
      targetId: id,
      metadata: { restoredCount, seriesId: target.seriesId },
    });

    return c.json({ ok: true, restoredCount });
  });

  // Permanently Delete Event (removes from calendar; optional email, Slack, and Stripe refund)
  app.delete("/api/v1/events/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const rawBody = await readJsonBody(c);
    const queryScope = c.req.query("scope") === "series" ? "series" : undefined;
    const parsed = DeleteEventSchema.safeParse({
      ...(rawBody && typeof rawBody === "object" ? rawBody : {}),
      ...(queryScope ? { scope: queryScope } : {}),
    });
    if (!parsed.success) {
      return c.json({ error: "Invalid delete event payload", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;

    const [target] = await db.select().from(events).where(eq(events.id, id)).limit(1);
    if (!target) return c.json({ error: "Event not found" }, 404);

    const targetEvents =
      data.scope === "series" && target.seriesId
        ? await db
            .select()
            .from(events)
            .where(
              and(
                eq(events.seriesId, target.seriesId),
                gte(events.startsAt, target.startsAt),
              ),
            )
            .orderBy(asc(events.startsAt))
        : [target];

    const targetIds = targetEvents.map((e) => e.id);
    const sideEffects = await notifyAndRefundEvents({
      targetEvents,
      actor,
      mode: "delete",
      reason: data.reason,
      notifyEmail: data.notifyEmail,
      notifySlack: data.notifySlack,
      slackTargetId: data.slackTargetId,
      refundPaid: data.refundPaid,
    });

    if (targetIds.length > 0) {
      await db.delete(events).where(inArray(events.id, targetIds));
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: data.scope === "series" ? "event.series_deleted" : "event.deleted",
      targetType: "event",
      targetId: id,
      metadata: {
        deletedCount: targetIds.length,
        title: target.title,
        seriesId: target.seriesId,
        emailedCount: sideEffects.emailedCount,
        refundedCount: sideEffects.refundedCount,
      },
    });

    return c.json({
      ok: true,
      deletedCount: targetIds.length,
      canceledCount: targetIds.length,
      ...sideEffects,
    });
  });

  // Session Registration (Free or Paid via Stripe Checkout / Mock Checkout — with optional +1 Guests)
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

    if (!ev) return c.json({ error: "Event not found or has been canceled." }, 404);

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
      activityId?: string;
      activityIds?: string[];
      guests?: unknown;
    }>(c);

    let guests: Array<z.infer<typeof MemberGuestInputSchema>> = [];
    if (body.guests !== undefined) {
      const parsedGuests = z.array(MemberGuestInputSchema).max(20).safeParse(body.guests);
      if (!parsedGuests.success) {
        return c.json({ error: "Invalid guest details", details: parsedGuests.error.flatten() }, 400);
      }
      guests = parsedGuests.data;
    }

    if (guests.length > 0 && !ev.allowMemberGuests) {
      return c.json({ error: "Bringing guests is not enabled for this event." }, 403);
    }

    if (ev.requireEventWaiver && body.waiverAccepted !== true) {
      return c.json(
        {
          error: "You must read and accept this event's waiver before registering.",
          code: "EVENT_WAIVER_REQUIRED",
        },
        400,
      );
    }

    const evActivities = Array.isArray(ev.activities) ? ev.activities : [];
    const hasActivities = evActivities.length > 0;
    const activityById = new Map(evActivities.map((a) => [a.id, a]));

    type SelectedActivity = {
      id: string | null;
      name: string | null;
      priceCents: number;
      guestPriceCents: number;
      capacity: number | null;
    };

    let selectedMemberActivities: SelectedActivity[] = [];
    if (hasActivities) {
      const rawIds =
        Array.isArray(body.activityIds) && body.activityIds.length > 0
          ? body.activityIds
          : body.activityId
            ? [body.activityId]
            : [];
      const uniqueIds = Array.from(new Set(rawIds.map((x) => String(x).trim().toLowerCase()).filter(Boolean)));
      if (uniqueIds.length === 0) {
        return c.json(
          { error: "Please select an activity for this event.", code: "ACTIVITY_REQUIRED" },
          400,
        );
      }
      if (!ev.allowMultipleActivities && uniqueIds.length > 1) {
        return c.json({ error: "Only one activity may be selected for this event." }, 400);
      }
      for (const aid of uniqueIds) {
        const found = activityById.get(aid);
        if (!found) {
          return c.json({ error: `Unknown event activity: ${aid}` }, 400);
        }
        selectedMemberActivities.push({
          id: found.id,
          name: found.name,
          priceCents: found.priceCents,
          guestPriceCents: found.guestPriceCents ?? found.priceCents,
          capacity: found.capacity ?? null,
        });
      }
    } else {
      selectedMemberActivities = [
        {
          id: null,
          name: null,
          priceCents: ev.priceCents,
          guestPriceCents: ev.guestPriceCents ?? ev.priceCents,
          capacity: null,
        },
      ];
    }

    const existingRegs = await db
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, eventId),
          eq(eventRegistrations.userId, actor.userId),
          ne(eventRegistrations.status, "canceled"),
        ),
      );

    const activeExistingRegs = existingRegs.filter(
      (r) => r.status === "confirmed" || r.status === "waitlisted",
    );

    if (!ev.allowMultipleActivities || !hasActivities) {
      if (activeExistingRegs.length > 0) {
        return c.json({ ok: true, alreadyRegistered: true, registration: activeExistingRegs[0] });
      }
    } else {
      const alreadyActIds = new Set(
        activeExistingRegs.map((r) => r.activityId).filter((x): x is string => Boolean(x)),
      );
      selectedMemberActivities = selectedMemberActivities.filter((a) => !alreadyActIds.has(a.id!));
      if (selectedMemberActivities.length === 0) {
        return c.json({
          ok: true,
          alreadyRegistered: true,
          registration: activeExistingRegs[0],
        });
      }
    }

    // Resolve each guest's activity (defaulting to member's first selected activity if omitted)
    const resolvedGuests: Array<{
      guest: z.infer<typeof MemberGuestInputSchema>;
      activity: SelectedActivity;
    }> = [];
    for (const g of guests) {
      if (hasActivities) {
        const gActId = g.activityId?.trim().toLowerCase() || selectedMemberActivities[0]?.id;
        const found = gActId ? activityById.get(gActId) : undefined;
        if (!found) {
          return c.json({ error: `Invalid activity selected for guest ${g.firstName}.` }, 400);
        }
        resolvedGuests.push({
          guest: g,
          activity: {
            id: found.id,
            name: found.name,
            priceCents: found.priceCents,
            guestPriceCents: found.guestPriceCents ?? found.priceCents,
            capacity: found.capacity ?? null,
          },
        });
      } else {
        resolvedGuests.push({
          guest: g,
          activity: selectedMemberActivities[0],
        });
      }
    }

    if (guests.length > 0 && ev.maxGuestsPerMember != null) {
      const [existingGuestCountRow] = await db
        .select({ count: sql<number>`cast(count(*) as integer)` })
        .from(eventRegistrations)
        .where(
          and(
            eq(eventRegistrations.eventId, eventId),
            eq(eventRegistrations.invitedByUserId, actor.userId),
            ne(eventRegistrations.status, "canceled"),
            ne(eventRegistrations.status, "pending_payment"),
          ),
        );
      const currentGuests = Number(existingGuestCountRow?.count ?? 0);
      if (currentGuests + guests.length > ev.maxGuestsPerMember) {
        return c.json(
          { error: `Each member can bring up to ${ev.maxGuestsPerMember} guest(s) for this event.` },
          400,
        );
      }
    }

    const confirmedRows = await db
      .select({ activityId: eventRegistrations.activityId })
      .from(eventRegistrations)
      .where(
        and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.status, "confirmed")),
      );
    const confirmedCount = confirmedRows.length;
    const confirmedByActivity = new Map<string, number>();
    for (const cr of confirmedRows) {
      if (cr.activityId) {
        confirmedByActivity.set(cr.activityId, (confirmedByActivity.get(cr.activityId) ?? 0) + 1);
      }
    }

    const spotsNeeded = selectedMemberActivities.length + resolvedGuests.length;
    const overallFull = ev.capacity != null && confirmedCount + spotsNeeded > ev.capacity;

    const neededByActivity = new Map<string, number>();
    for (const a of selectedMemberActivities) {
      if (a.id) neededByActivity.set(a.id, (neededByActivity.get(a.id) ?? 0) + 1);
    }
    for (const rg of resolvedGuests) {
      if (rg.activity.id) {
        neededByActivity.set(rg.activity.id, (neededByActivity.get(rg.activity.id) ?? 0) + 1);
      }
    }
    const fullActivityNames: string[] = [];
    for (const [aid, needed] of neededByActivity.entries()) {
      const act = activityById.get(aid);
      if (act?.capacity != null && (confirmedByActivity.get(aid) ?? 0) + needed > act.capacity) {
        fullActivityNames.push(act.name);
      }
    }
    const isFull = overallFull || fullActivityNames.length > 0;

    const now = new Date();
    const waiverFields = ev.requireEventWaiver
      ? {
          guestWaiverSigned: true,
          guestWaiverAcceptedAt: now,
          guestWaiverIp: getClientIp(c),
        }
      : {};

    const memberTotalCents = selectedMemberActivities.reduce((sum, a) => sum + a.priceCents, 0);
    const guestsTotalCents = resolvedGuests.reduce(
      (sum, rg) => sum + rg.activity.guestPriceCents,
      0,
    );
    const totalCents = memberTotalCents + guestsTotalCents;

    if (totalCents > 0) {
      if (isFull) {
        return c.json(
          {
            error:
              fullActivityNames.length > 0
                ? `Not enough remaining spots in ${fullActivityNames.join(", ")}.`
                : spotsNeeded > 1
                  ? "Not enough remaining spots for you and your guest(s)."
                  : "This paid session is currently full.",
          },
          409,
        );
      }

      const [userRow] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      const successUrl = body.successUrl ?? `${config.APP_URL}/calendar.html?registered=${ev.id}`;
      const cancelUrl = body.cancelUrl ?? `${config.APP_URL}/calendar.html`;

      // Build grouped line items
      const lineItemMap = new Map<string, { name: string; unitAmountCents: number; quantity: number }>();
      const pushLine = (name: string, unitAmountCents: number) => {
        if (unitAmountCents <= 0) return;
        const key = `${name}::${unitAmountCents}`;
        const existingItem = lineItemMap.get(key);
        if (existingItem) existingItem.quantity += 1;
        else lineItemMap.set(key, { name, unitAmountCents, quantity: 1 });
      };
      for (const a of selectedMemberActivities) {
        pushLine(a.name ? `${ev.title} — ${a.name} (Member)` : `${ev.title} (Member)`, a.priceCents);
      }
      for (const rg of resolvedGuests) {
        pushLine(
          rg.activity.name ? `${ev.title} — ${rg.activity.name} (Guest)` : `${ev.title} (Guest)`,
          rg.activity.guestPriceCents,
        );
      }
      const lineItems = Array.from(lineItemMap.values());

      // Reuse a pending registration for single-activity if present, else insert fresh
      const pendingByAct = new Map(
        existingRegs
          .filter((r) => r.status === "pending_payment")
          .map((r) => [r.activityId ?? "__single__", r]),
      );

      const memberRegs = [];
      for (const a of selectedMemberActivities) {
        const reuse = pendingByAct.get(a.id ?? "__single__");
        if (reuse) {
          memberRegs.push(reuse);
        } else {
          const [created] = await db
            .insert(eventRegistrations)
            .values({
              eventId,
              userId: actor.userId,
              activityId: a.id,
              activityName: a.name,
              status: "pending_payment",
              paymentStatus: a.priceCents > 0 ? "pending" : "free",
              ...waiverFields,
            })
            .returning();
          memberRegs.push(created);
        }
      }

      const checkout = await billing.createEventCheckout({
        email: actor.email,
        eventTitle: ev.title,
        priceCents: totalCents,
        lineItems,
        stripeCustomerId: userRow?.stripeCustomerId,
        metadata: {
          kind: "event_registration",
          registrationId: memberRegs[0].id,
          eventId: ev.id,
          userId: actor.userId,
          guestCount: String(resolvedGuests.length),
        },
        successUrl,
        cancelUrl,
      });

      for (const mr of memberRegs) {
        await db
          .update(eventRegistrations)
          .set({
            stripeCheckoutSessionId: checkout.sessionId,
            ...waiverFields,
            updatedAt: now,
          })
          .where(eq(eventRegistrations.id, mr.id));
      }

      const guestRegs = [];
      for (const rg of resolvedGuests) {
        const g = rg.guest;
        const guestName = `${g.firstName} ${g.lastName}`.trim();
        const waiverToken = ev.requireEventWaiver ? randomToken(24) : null;
        const [gr] = await db
          .insert(eventRegistrations)
          .values({
            eventId,
            userId: null,
            invitedByUserId: actor.userId,
            guestName,
            guestEmail: g.email ?? null,
            activityId: rg.activity.id,
            activityName: rg.activity.name,
            status: "pending_payment",
            paymentStatus: rg.activity.guestPriceCents > 0 ? "pending" : "free",
            guestWaiverSigned: false,
            guestWaiverToken: waiverToken,
            stripeCheckoutSessionId: checkout.sessionId,
            notes: g.notes?.trim() || `Guest of ${actor.firstName} ${actor.lastName}`,
          })
          .returning();
        guestRegs.push(gr);
      }

      const actLabel = selectedMemberActivities
        .map((a) => a.name)
        .filter(Boolean)
        .join(", ");
      const desc =
        resolvedGuests.length > 0
          ? `Event registration${actLabel ? ` (${actLabel})` : ""} (+${resolvedGuests.length} guest${resolvedGuests.length === 1 ? "" : "s"}): ${ev.title}`
          : `Session registration${actLabel ? ` (${actLabel})` : ""}: ${ev.title}`;

      await db.insert(transactions).values({
        userId: actor.userId,
        eventId: ev.id,
        type: "event",
        amountCents: totalCents,
        status: "pending",
        stripeSessionId: checkout.sessionId,
        description: desc,
      });

      return c.json(
        {
          ok: true,
          requiresPayment: true,
          checkoutUrl: checkout.checkoutUrl,
          checkoutMode: checkout.mode,
          registration: { ...memberRegs[0], ...waiverFields, stripeCheckoutSessionId: checkout.sessionId },
          registrations: memberRegs,
          guestRegistrations: guestRegs,
        },
        202,
      );
    }

    const nextStatus = isFull ? "waitlisted" : "confirmed";
    const memberRegs = [];
    for (const a of selectedMemberActivities) {
      const [mr] = await db
        .insert(eventRegistrations)
        .values({
          eventId,
          userId: actor.userId,
          activityId: a.id,
          activityName: a.name,
          status: nextStatus,
          paymentStatus: "free",
          ...waiverFields,
        })
        .returning();
      memberRegs.push(mr);
    }
    const reg = memberRegs[0];

    const guestRegs = [];
    for (const rg of resolvedGuests) {
      const g = rg.guest;
      const guestName = `${g.firstName} ${g.lastName}`.trim();
      const waiverToken = ev.requireEventWaiver ? randomToken(24) : null;
      const [gr] = await db
        .insert(eventRegistrations)
        .values({
          eventId,
          userId: null,
          invitedByUserId: actor.userId,
          guestName,
          guestEmail: g.email ?? null,
          activityId: rg.activity.id,
          activityName: rg.activity.name,
          status: nextStatus,
          paymentStatus: "free",
          guestWaiverSigned: false,
          guestWaiverToken: waiverToken,
          notes: g.notes?.trim() || `Guest of ${actor.firstName} ${actor.lastName}`,
        })
        .returning();
      guestRegs.push(gr);

      if (g.email) {
        const waiverUrl = waiverToken
          ? `${config.APP_URL}/api/v1/events/guest-waiver/${encodeURIComponent(waiverToken)}`
          : null;
        const actNote = rg.activity.name ? ` (${rg.activity.name})` : "";
        await emailSender.send({
          to: g.email,
          subject: waiverUrl
            ? `Action Required — Sign Waiver for ${ev.title}`
            : `You're registered for ${ev.title}`,
          html: `<p>Hi ${escapeHtmlText(guestName)},</p><p>${escapeHtmlText(actor.firstName)} ${escapeHtmlText(actor.lastName)} registered you as a guest for <strong>${escapeHtmlText(ev.title)}${escapeHtmlText(actNote)}</strong> (${escapeHtmlText(ev.location)}) on ${escapeHtmlText(ev.startsAt.toUTCString())}.</p>${
            waiverUrl
              ? `<p>Please sign the event waiver before attending: <a href="${waiverUrl}">Review &amp; Sign Waiver</a></p>`
              : ""
          }`,
          text: `Hi ${guestName},\n\n${actor.firstName} ${actor.lastName} registered you as a guest for ${ev.title}${actNote} (${ev.location}) on ${ev.startsAt.toUTCString()}.${
            waiverUrl ? `\n\nPlease sign the event waiver before attending: ${waiverUrl}` : ""
          }`,
        });
      }
    }

    const actNames = selectedMemberActivities.map((a) => a.name).filter(Boolean);
    const actHtml =
      actNames.length > 0
        ? `<p>Selected ${actNames.length === 1 ? "activity" : "activities"}: <strong>${actNames.map((n) => escapeHtmlText(n!)).join(", ")}</strong>.</p>`
        : "";
    const actText =
      actNames.length > 0
        ? `\nSelected ${actNames.length === 1 ? "activity" : "activities"}: ${actNames.join(", ")}.`
        : "";
    const guestSummaryHtml =
      guestRegs.length > 0
        ? `<p>Registered guest${guestRegs.length === 1 ? "" : "s"}: <strong>${guestRegs.map((g) => escapeHtmlText(g.guestName ?? "Guest")).join(", ")}</strong>.</p>`
        : "";
    const guestSummaryText =
      guestRegs.length > 0
        ? `\nRegistered guest${guestRegs.length === 1 ? "" : "s"}: ${guestRegs.map((g) => g.guestName ?? "Guest").join(", ")}.`
        : "";

    await emailSender.send({
      to: actor.email,
      subject:
        nextStatus === "confirmed" ? `Confirmed: ${ev.title}` : `Waitlisted: ${ev.title}`,
      html: `<p>Hi ${escapeHtmlText(actor.firstName)},</p><p>Your registration for <strong>${escapeHtmlText(ev.title)}</strong> (${escapeHtmlText(ev.location)}) is <strong>${nextStatus}</strong>.</p>${actHtml}${guestSummaryHtml}<p>Start time: ${escapeHtmlText(ev.startsAt.toUTCString())}</p>`,
      text: `Hi ${actor.firstName},\n\nYour registration for ${ev.title} (${ev.location}) is ${nextStatus}.${actText}${guestSummaryText}\nStart time: ${ev.startsAt.toUTCString()}`,
    });

    return c.json(
      { ok: true, requiresPayment: false, registration: reg, registrations: memberRegs, guestRegistrations: guestRegs },
      201,
    );
  });

  // Add Guest(s) for an already-registered signed-in member
  app.post("/api/v1/events/:id/guests", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const eventId = c.req.param("id");
    const [ev] = await db
      .select()
      .from(events)
      .where(and(eq(events.id, eventId), isNull(events.canceledAt)))
      .limit(1);
    if (!ev) return c.json({ error: "Event not found or has been canceled." }, 404);
    if (!ev.allowMemberGuests) {
      return c.json({ error: "Bringing guests is not enabled for this event." }, 403);
    }
    if (ev.membershipRequired && actor.membershipStatus !== "active" && actor.role === "member") {
      return c.json({ error: "An active club membership is required to bring guests." }, 403);
    }

    const body = await readJsonBody(c);
    const parsed = AddEventGuestsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid guest details", details: parsed.error.flatten() }, 400);
    }
    const { guests } = parsed.data;

    const evActivities = Array.isArray(ev.activities) ? ev.activities : [];
    const hasActivities = evActivities.length > 0;
    const activityById = new Map(evActivities.map((a) => [a.id, a]));

    const resolvedGuests: Array<{
      guest: z.infer<typeof MemberGuestInputSchema>;
      activityId: string | null;
      activityName: string | null;
      priceCents: number;
    }> = [];
    for (const g of guests) {
      if (hasActivities) {
        const aid = g.activityId?.trim().toLowerCase() || (evActivities.length === 1 ? evActivities[0].id : "");
        const found = aid ? activityById.get(aid) : undefined;
        if (!found) {
          return c.json({ error: `Please select a valid activity for guest ${g.firstName}.` }, 400);
        }
        resolvedGuests.push({
          guest: g,
          activityId: found.id,
          activityName: found.name,
          priceCents: found.guestPriceCents ?? found.priceCents,
        });
      } else {
        resolvedGuests.push({
          guest: g,
          activityId: null,
          activityName: null,
          priceCents: ev.guestPriceCents ?? ev.priceCents,
        });
      }
    }

    if (ev.maxGuestsPerMember != null) {
      const [existingGuestCountRow] = await db
        .select({ count: sql<number>`cast(count(*) as integer)` })
        .from(eventRegistrations)
        .where(
          and(
            eq(eventRegistrations.eventId, eventId),
            eq(eventRegistrations.invitedByUserId, actor.userId),
            ne(eventRegistrations.status, "canceled"),
            ne(eventRegistrations.status, "pending_payment"),
          ),
        );
      const currentGuests = Number(existingGuestCountRow?.count ?? 0);
      if (currentGuests + guests.length > ev.maxGuestsPerMember) {
        return c.json(
          {
            error: `You can bring at most ${ev.maxGuestsPerMember} guest(s) to this event (${currentGuests} already added).`,
          },
          400,
        );
      }
    }

    const confirmedRows = await db
      .select({ activityId: eventRegistrations.activityId })
      .from(eventRegistrations)
      .where(
        and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.status, "confirmed")),
      );
    const confirmedCount = confirmedRows.length;
    const confirmedByAct = new Map<string, number>();
    for (const r of confirmedRows) {
      if (r.activityId) confirmedByAct.set(r.activityId, (confirmedByAct.get(r.activityId) ?? 0) + 1);
    }
    const neededByAct = new Map<string, number>();
    for (const rg of resolvedGuests) {
      if (rg.activityId) neededByAct.set(rg.activityId, (neededByAct.get(rg.activityId) ?? 0) + 1);
    }
    const fullActNames: string[] = [];
    for (const [aid, needed] of neededByAct.entries()) {
      const act = activityById.get(aid);
      if (act?.capacity != null && (confirmedByAct.get(aid) ?? 0) + needed > act.capacity) {
        fullActNames.push(act.name);
      }
    }
    const isFull =
      (ev.capacity != null && confirmedCount + guests.length > ev.capacity) ||
      fullActNames.length > 0;
    const totalCents = resolvedGuests.reduce((sum, rg) => sum + rg.priceCents, 0);

    if (totalCents > 0) {
      if (isFull) {
        return c.json(
          {
            error:
              fullActNames.length > 0
                ? `Not enough remaining spots in ${fullActNames.join(", ")}.`
                : "Not enough remaining spots for your guest(s).",
          },
          409,
        );
      }

      const [userRow] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      const successUrl =
        parsed.data.successUrl ?? `${config.APP_URL}/calendar.html?registered=${ev.id}`;
      const cancelUrl = parsed.data.cancelUrl ?? `${config.APP_URL}/calendar.html`;

      const lineMap = new Map<string, { name: string; unitAmountCents: number; quantity: number }>();
      for (const rg of resolvedGuests) {
        if (rg.priceCents <= 0) continue;
        const name = rg.activityName
          ? `${ev.title} — ${rg.activityName} (Guest)`
          : `${ev.title} (Guest)`;
        const key = `${name}::${rg.priceCents}`;
        const prev = lineMap.get(key);
        if (prev) prev.quantity += 1;
        else lineMap.set(key, { name, unitAmountCents: rg.priceCents, quantity: 1 });
      }

      const checkout = await billing.createEventCheckout({
        email: actor.email,
        eventTitle: `${ev.title} (Guest)`,
        priceCents: totalCents,
        lineItems: Array.from(lineMap.values()),
        stripeCustomerId: userRow?.stripeCustomerId,
        metadata: {
          kind: "event_registration",
          eventId: ev.id,
          userId: actor.userId,
          guestCount: String(guests.length),
        },
        successUrl,
        cancelUrl,
      });

      const guestRegs = [];
      for (const rg of resolvedGuests) {
        const g = rg.guest;
        const guestName = `${g.firstName} ${g.lastName}`.trim();
        const waiverToken = ev.requireEventWaiver ? randomToken(24) : null;
        const [gr] = await db
          .insert(eventRegistrations)
          .values({
            eventId,
            userId: null,
            invitedByUserId: actor.userId,
            guestName,
            guestEmail: g.email ?? null,
            activityId: rg.activityId,
            activityName: rg.activityName,
            status: "pending_payment",
            paymentStatus: rg.priceCents > 0 ? "pending" : "free",
            guestWaiverSigned: false,
            guestWaiverToken: waiverToken,
            stripeCheckoutSessionId: checkout.sessionId,
            notes: g.notes?.trim() || `Guest of ${actor.firstName} ${actor.lastName}`,
          })
          .returning();
        guestRegs.push(gr);
      }

      await db.insert(transactions).values({
        userId: actor.userId,
        eventId: ev.id,
        type: "event",
        amountCents: totalCents,
        status: "pending",
        stripeSessionId: checkout.sessionId,
        description: `Guest ticket${guests.length === 1 ? "" : "s"} (${guests.map((g) => `${g.firstName} ${g.lastName}`).join(", ")}): ${ev.title}`,
      });

      return c.json(
        {
          ok: true,
          requiresPayment: true,
          checkoutUrl: checkout.checkoutUrl,
          checkoutMode: checkout.mode,
          guestRegistrations: guestRegs,
        },
        202,
      );
    }

    const nextStatus = isFull ? "waitlisted" : "confirmed";
    const guestRegs = [];
    for (const rg of resolvedGuests) {
      const g = rg.guest;
      const guestName = `${g.firstName} ${g.lastName}`.trim();
      const waiverToken = ev.requireEventWaiver ? randomToken(24) : null;
      const [gr] = await db
        .insert(eventRegistrations)
        .values({
          eventId,
          userId: null,
          invitedByUserId: actor.userId,
          guestName,
          guestEmail: g.email ?? null,
          activityId: rg.activityId,
          activityName: rg.activityName,
          status: nextStatus,
          paymentStatus: "free",
          guestWaiverSigned: false,
          guestWaiverToken: waiverToken,
          notes: g.notes?.trim() || `Guest of ${actor.firstName} ${actor.lastName}`,
        })
        .returning();
      guestRegs.push(gr);

      if (g.email) {
        const waiverUrl = waiverToken
          ? `${config.APP_URL}/api/v1/events/guest-waiver/${encodeURIComponent(waiverToken)}`
          : null;
        const actNote = rg.activityName ? ` (${rg.activityName})` : "";
        await emailSender.send({
          to: g.email,
          subject: waiverUrl
            ? `Action Required — Sign Waiver for ${ev.title}`
            : `You're registered for ${ev.title}`,
          html: `<p>Hi ${escapeHtmlText(guestName)},</p><p>${escapeHtmlText(actor.firstName)} ${escapeHtmlText(actor.lastName)} registered you as a guest for <strong>${escapeHtmlText(ev.title)}${escapeHtmlText(actNote)}</strong> (${escapeHtmlText(ev.location)}) on ${escapeHtmlText(ev.startsAt.toUTCString())}.</p>${
            waiverUrl
              ? `<p>Please sign the event waiver before attending: <a href="${waiverUrl}">Review &amp; Sign Waiver</a></p>`
              : ""
          }`,
          text: `Hi ${guestName},\n\n${actor.firstName} ${actor.lastName} registered you as a guest for ${ev.title}${actNote} (${ev.location}) on ${ev.startsAt.toUTCString()}.${
            waiverUrl ? `\n\nPlease sign the event waiver before attending: ${waiverUrl}` : ""
          }`,
        });
      }
    }

    return c.json({ ok: true, requiresPayment: false, guestRegistrations: guestRegs }, 201);
  });

  // Remove a free/unpaid guest added by the signed-in member
  app.delete("/api/v1/events/:id/guests/:regId", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const eventId = c.req.param("id");
    const regId = c.req.param("regId");

    const [existing] = await db
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.id, regId),
          eq(eventRegistrations.eventId, eventId),
          eq(eventRegistrations.invitedByUserId, actor.userId),
          ne(eventRegistrations.status, "canceled"),
        ),
      )
      .limit(1);

    if (!existing) return c.json({ error: "Guest registration not found." }, 404);
    if (existing.paymentStatus === "paid") {
      return c.json(
        { error: "This guest ticket is paid. Please contact the club board to request a cancellation/refund." },
        400,
      );
    }

    await db
      .update(eventRegistrations)
      .set({ status: "canceled", updatedAt: new Date() })
      .where(eq(eventRegistrations.id, existing.id));

    return c.json({ ok: true });
  });

  // 1-click online waiver signing page for member-invited guests
  app.get("/api/v1/events/guest-waiver/:token", async (c) => {
    const token = c.req.param("token");
    const [row] = await db
      .select({
        regId: eventRegistrations.id,
        guestName: eventRegistrations.guestName,
        guestWaiverSigned: eventRegistrations.guestWaiverSigned,
        eventId: events.id,
        eventTitle: events.title,
        eventLocation: events.location,
        eventStartsAt: events.startsAt,
        guestWaiverText: events.guestWaiverText,
        hasPdf: sql<number>`case when ${events.guestWaiverFileData} is not null and length(${events.guestWaiverFileData}) > 0 then 1 else 0 end`,
      })
      .from(eventRegistrations)
      .innerJoin(events, eq(events.id, eventRegistrations.eventId))
      .where(eq(eventRegistrations.guestWaiverToken, token))
      .limit(1);

    if (!row) return c.html("<h1>Waiver link not found</h1>", 404);
    const clubName = escapeHtmlText(config.CLUB_NAME);
    const settings = await getClubSettings(db);
    const waiverText = row.guestWaiverText?.trim() || settings.waiverText;

    if (row.guestWaiverSigned) {
      return c.html(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Waiver Signed — ${clubName}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:560px;margin:48px auto;padding:0 20px;color:#0f172a;line-height:1.6;">
  <h1>Waiver already signed</h1>
  <p>Thanks, <strong>${escapeHtmlText(row.guestName ?? "Guest")}</strong>! Your waiver for <strong>${escapeHtmlText(row.eventTitle)}</strong> is on file.</p>
  <p><a href="/calendar.html" style="color:#0284c7;">View ${clubName} Calendar</a></p>
</body>
</html>`);
    }

    const pdfLink =
      Number(row.hasPdf) > 0
        ? `<p><a href="/api/v1/events/${encodeURIComponent(row.eventId)}/waiver" target="_blank" rel="noopener noreferrer" style="color:#0284c7;font-weight:600;">Open full PDF waiver ↗</a></p>`
        : "";

    return c.html(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Sign Event Waiver — ${clubName}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:40px auto;padding:0 20px;color:#0f172a;line-height:1.6;">
  <h1 style="margin-bottom:4px;">Event Waiver</h1>
  <p style="color:#475569;margin-top:0;">${escapeHtmlText(row.eventTitle)} &middot; ${escapeHtmlText(row.eventLocation)}</p>
  <p>Signing for: <strong>${escapeHtmlText(row.guestName ?? "Guest")}</strong></p>
  ${pdfLink}
  <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;white-space:pre-wrap;max-height:280px;overflow-y:auto;font-size:14px;color:#334155;">${escapeHtmlText(waiverText)}</div>
  <form method="post" action="/api/v1/events/guest-waiver/${encodeURIComponent(token)}" style="margin-top:20px;">
    <button type="submit" style="background:#0f172a;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-size:15px;font-weight:600;cursor:pointer;">I Have Read &amp; Sign This Waiver</button>
  </form>
</body>
</html>`);
  });

  app.post("/api/v1/events/guest-waiver/:token", async (c) => {
    const token = c.req.param("token");
    const [row] = await db
      .select({
        regId: eventRegistrations.id,
        guestName: eventRegistrations.guestName,
        eventTitle: events.title,
      })
      .from(eventRegistrations)
      .innerJoin(events, eq(events.id, eventRegistrations.eventId))
      .where(eq(eventRegistrations.guestWaiverToken, token))
      .limit(1);

    if (!row) return c.html("<h1>Waiver link not found</h1>", 404);
    const now = new Date();
    await db
      .update(eventRegistrations)
      .set({
        guestWaiverSigned: true,
        guestWaiverAcceptedAt: now,
        guestWaiverIp: getClientIp(c),
        updatedAt: now,
      })
      .where(eq(eventRegistrations.id, row.regId));

    const clubName = escapeHtmlText(config.CLUB_NAME);
    return c.html(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Waiver Signed — ${clubName}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:560px;margin:48px auto;padding:0 20px;color:#0f172a;line-height:1.6;">
  <h1>You're all set!</h1>
  <p>Thanks, <strong>${escapeHtmlText(row.guestName ?? "Guest")}</strong>! Your signed waiver for <strong>${escapeHtmlText(row.eventTitle)}</strong> has been recorded.</p>
  <p><a href="/calendar.html" style="color:#0284c7;">Return to ${clubName}</a></p>
</body>
</html>`);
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

    const evActivities = Array.isArray(ev.activities) ? ev.activities : [];
    let selectedActivity: {
      id: string;
      name: string;
      priceCents: number;
      guestPriceCents?: number | null;
      capacity?: number | null;
    } | null = null;
    if (evActivities.length > 0) {
      const aid = data.activityId?.trim().toLowerCase() || (evActivities.length === 1 ? evActivities[0].id : "");
      selectedActivity = evActivities.find((a) => a.id === aid) ?? null;
      if (!selectedActivity) {
        return c.json({ error: "Please select an activity for this event." }, 400);
      }
    }

    // Check duplicate guest registration for this event by email
    const [existing] = await db
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, eventId),
          sql`lower(${eventRegistrations.guestEmail}) = ${data.email}`,
          ...(selectedActivity ? [eq(eventRegistrations.activityId, selectedActivity.id)] : []),
          ne(eventRegistrations.status, "canceled"),
        ),
      )
      .limit(1);

    if (existing && (existing.status === "confirmed" || existing.status === "waitlisted")) {
      return c.json({ ok: true, alreadyRegistered: true, registration: existing });
    }

    const confirmedRows = await db
      .select({ activityId: eventRegistrations.activityId })
      .from(eventRegistrations)
      .where(
        and(eq(eventRegistrations.eventId, eventId), eq(eventRegistrations.status, "confirmed")),
      );
    const confirmedCount = confirmedRows.length;
    const actConfirmed = selectedActivity
      ? confirmedRows.filter((r) => r.activityId === selectedActivity!.id).length
      : 0;
    const isFull =
      (ev.capacity != null && confirmedCount >= ev.capacity) ||
      (selectedActivity?.capacity != null && actConfirmed >= selectedActivity.capacity);

    const noteParts = ["Guest self-registered"];
    if (data.phone) noteParts.push(`Phone: ${data.phone}`);
    if (data.notes) noteParts.push(data.notes);
    const combinedNotes = noteParts.join(" · ");

    const effectiveGuestPriceCents = selectedActivity
      ? (selectedActivity.guestPriceCents ?? selectedActivity.priceCents)
      : (ev.guestPriceCents ?? ev.priceCents);

    if (effectiveGuestPriceCents > 0) {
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
              activityId: selectedActivity?.id ?? null,
              activityName: selectedActivity?.name ?? null,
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
        eventTitle: selectedActivity
          ? `${ev.title} — ${selectedActivity.name} (Guest)`
          : `${ev.title} (Guest)`,
        priceCents: effectiveGuestPriceCents,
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
          activityId: selectedActivity?.id ?? null,
          activityName: selectedActivity?.name ?? null,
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
        amountCents: effectiveGuestPriceCents,
        status: "pending",
        stripeSessionId: checkout.sessionId,
        description: `Guest registration (${guestName}${selectedActivity ? ` · ${selectedActivity.name}` : ""}): ${ev.title}`,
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
        activityId: selectedActivity?.id ?? null,
        activityName: selectedActivity?.name ?? null,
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
      html: `<p>Hi ${data.firstName},</p><p>Your guest registration for <strong>${ev.title}${selectedActivity ? ` (${selectedActivity.name})` : ""}</strong> (${ev.location}) is <strong>${nextStatus}</strong> and your waiver has been recorded.</p><p>Start time: ${ev.startsAt.toUTCString()}</p>`,
      text: `Hi ${data.firstName},\n\nYour guest registration for ${ev.title}${selectedActivity ? ` (${selectedActivity.name})` : ""} (${ev.location}) is ${nextStatus} and your waiver has been recorded.\nStart time: ${ev.startsAt.toUTCString()}`,
    });

    return c.json({ ok: true, requiresPayment: false, registration: reg }, 201);
  });

  // Unregister (with optional ?registrationId or ?activityId, plus automatic waitlist promotion)
  app.delete("/api/v1/events/:id/register", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const eventId = c.req.param("id");
    const regIdParam = c.req.query("registrationId");
    const activityIdParam = c.req.query("activityId");

    const matched = await db
      .select()
      .from(eventRegistrations)
      .where(
        and(
          eq(eventRegistrations.eventId, eventId),
          eq(eventRegistrations.userId, actor.userId),
          ...(regIdParam ? [eq(eventRegistrations.id, regIdParam)] : []),
          ...(activityIdParam ? [eq(eventRegistrations.activityId, activityIdParam)] : []),
          ne(eventRegistrations.status, "canceled"),
        ),
      );

    if (matched.length === 0) {
      return c.json({ error: "No active registration found" }, 404);
    }

    const canceledIds = matched.map((m) => m.id);
    await db
      .update(eventRegistrations)
      .set({ status: "canceled", updatedAt: new Date() })
      .where(inArray(eventRegistrations.id, canceledIds));

    let promotedRegistrationId: string | null = null;
    const confirmedCanceled = matched.filter((m) => m.status === "confirmed");
    if (confirmedCanceled.length > 0) {
      const [ev] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
      if (ev) {
        const evActivities = Array.isArray(ev.activities) ? ev.activities : [];
        for (const cc of confirmedCanceled) {
          const act = cc.activityId ? evActivities.find((a) => a.id === cc.activityId) : null;
          const slotPrice = act ? act.priceCents : ev.priceCents;
          if (slotPrice > 0) continue;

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
                ...(cc.activityId ? [eq(eventRegistrations.activityId, cc.activityId)] : []),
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
                html: `<p>Hi ${notifyName},</p><p>A spot opened up and you've been promoted from the waitlist to <strong>confirmed</strong> for <strong>${ev.title}${act ? ` (${act.name})` : ""}</strong>.</p>`,
                text: `A spot opened up and you've been promoted from the waitlist to confirmed for ${ev.title}${act ? ` (${act.name})` : ""}.`,
              });
            }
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
        invitedByUserId: eventRegistrations.invitedByUserId,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        guestName: eventRegistrations.guestName,
        guestEmail: eventRegistrations.guestEmail,
        activityId: eventRegistrations.activityId,
        activityName: eventRegistrations.activityName,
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

    const hostIds = Array.from(
      new Set(rows.map((r) => r.invitedByUserId).filter((id): id is string => Boolean(id))),
    );
    const hostNameById = new Map<string, string>();
    if (hostIds.length > 0) {
      const hostRows = await db
        .select({ id: users.id, firstName: users.firstName, lastName: users.lastName })
        .from(users)
        .where(inArray(users.id, hostIds));
      for (const h of hostRows) {
        hostNameById.set(h.id, `${h.firstName} ${h.lastName}`.trim());
      }
    }

    const nowMs = Date.now();
    const roster = rows.map((r) => {
      const isGuest = !r.userId;
      return {
        registrationId: r.registrationId,
        userId: r.userId,
        invitedByUserId: r.invitedByUserId ?? null,
        invitedByName: r.invitedByUserId ? (hostNameById.get(r.invitedByUserId) ?? null) : null,
        name: isGuest ? (r.guestName ?? "Walk-up Guest") : `${r.firstName} ${r.lastName}`,
        email: isGuest ? r.guestEmail : r.email,
        isGuest,
        activityId: r.activityId ?? null,
        activityName: r.activityName ?? null,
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
