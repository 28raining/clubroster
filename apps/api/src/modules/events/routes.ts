import type { FastifyInstance } from "fastify";
import { and, asc, eq, gte, isNull, ne, sql } from "drizzle-orm";
import { CoachWalkupSchema, CreateEventSchema } from "@clubroster/shared";
import type { Database } from "../../db/index.js";
import type { AppConfig } from "../../config.js";
import type { EmailSender } from "../../lib/email.js";
import type { BillingProvider } from "../../lib/stripe.js";
import {
  eventRegistrations,
  events,
  memberships,
  transactions,
  users,
} from "../../db/schema.js";
import { requireAuth, requireRole } from "../../lib/auth-context.js";
import { logAudit } from "../../lib/audit.js";
import { getClubSettings } from "../../lib/settings.js";

function formatIcsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
}

export function registerEventRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    config: AppConfig;
    emailSender: EmailSender;
    billing: BillingProvider;
  },
) {
  const { db, config, emailSender, billing } = deps;

  app.get(
    "/api/v1/events",
    {
      schema: {
        tags: ["events"],
        summary: "List upcoming club sessions & events with live spot counts and current user's registration state",
      },
    },
    async (req, reply) => {
      const query = req.query as {
        category?: string;
        includePast?: string;
        todayOnly?: string;
      };

      const now = new Date();
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);
      const endOfToday = new Date(now);
      endOfToday.setHours(23, 59, 59, 999);

      const conditions = [isNull(events.canceledAt)];
      if (query.category) {
        conditions.push(eq(events.category, query.category));
      }
      if (query.todayOnly === "true") {
        conditions.push(gte(events.endsAt, startOfToday));
        conditions.push(sql`${events.startsAt} <= ${endOfToday}`);
      } else if (query.includePast !== "true") {
        // Show events ending after start of today so ongoing/today's workouts remain visible
        conditions.push(gte(events.endsAt, startOfToday));
      }

      const eventRows = await db
        .select({
          id: events.id,
          title: events.title,
          description: events.description,
          category: events.category,
          location: events.location,
          startsAt: events.startsAt,
          endsAt: events.endsAt,
          capacity: events.capacity,
          priceCents: events.priceCents,
          membershipRequired: events.membershipRequired,
          coachId: events.coachId,
          coachFirstName: users.firstName,
          coachLastName: users.lastName,
        })
        .from(events)
        .leftJoin(users, eq(users.id, events.coachId))
        .where(and(...conditions))
        .orderBy(asc(events.startsAt))
        .limit(100);

      if (eventRows.length === 0) {
        return reply.send({ events: [] });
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

        if (req.actor && r.userId === req.actor.userId) {
          myRegByEvent.set(r.eventId, {
            id: r.id,
            status: r.status,
            paymentStatus: r.paymentStatus,
          });
        }
      }

      const isLoggedIn = Boolean(req.actor);
      const enriched = eventRows.map((ev) => {
        const counts = countsByEvent.get(ev.id) ?? { confirmed: 0, waitlisted: 0, checkedIn: 0 };
        const spotsRemaining =
          ev.capacity == null ? null : Math.max(0, ev.capacity - counts.confirmed);
        if (!isLoggedIn) {
          return {
            id: ev.id,
            title: ev.title,
            description: ev.description,
            category: ev.category,
            location: null,
            startsAt: null,
            endsAt: null,
            capacity: null,
            priceCents: ev.priceCents,
            membershipRequired: ev.membershipRequired,
            coachName: null,
            confirmedCount: null,
            waitlistedCount: null,
            checkedInCount: null,
            spotsRemaining: null,
            detailsHidden: true,
            myRegistration: null,
          };
        }
        return {
          id: ev.id,
          title: ev.title,
          description: ev.description,
          category: ev.category,
          location: ev.location,
          startsAt: ev.startsAt,
          endsAt: ev.endsAt,
          capacity: ev.capacity,
          priceCents: ev.priceCents,
          membershipRequired: ev.membershipRequired,
          coachName: ev.coachFirstName ? `${ev.coachFirstName} ${ev.coachLastName}` : null,
          confirmedCount: counts.confirmed,
          waitlistedCount: counts.waitlisted,
          checkedInCount: counts.checkedIn,
          spotsRemaining,
          detailsHidden: false,
          myRegistration: myRegByEvent.get(ev.id) ?? null,
        };
      });

      return reply.send({ events: enriched });
    },
  );

  app.get(
    "/api/v1/events/calendar.ics",
    {
      schema: {
        tags: ["events"],
        summary: "Subscribeable iCalendar (.ics) feed of upcoming club sessions",
      },
    },
    async (_req, reply) => {
      const now = new Date();
      const rows = await db
        .select()
        .from(events)
        .where(and(isNull(events.canceledAt), gte(events.endsAt, now)))
        .orderBy(asc(events.startsAt))
        .limit(200);

      const lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        `PRODID:-//${config.CLUB_SHORT_NAME}//ClubRoster//EN`,
        `X-WR-CALNAME:${escapeIcsText(config.CLUB_NAME)} Calendar`,
      ];

      for (const ev of rows) {
        lines.push(
          "BEGIN:VEVENT",
          `UID:${ev.id}@${config.CLUB_DOMAIN}`,
          `DTSTAMP:${formatIcsDate(new Date())}`,
          `DTSTART:${formatIcsDate(ev.startsAt)}`,
          `DTEND:${formatIcsDate(ev.endsAt)}`,
          `SUMMARY:${escapeIcsText(ev.title)}`,
          `LOCATION:${escapeIcsText(ev.location)}`,
          `DESCRIPTION:${escapeIcsText(ev.description || `Register in 1 click at ${config.APP_URL}/calendar.html`)}`,
          "END:VEVENT",
        );
      }

      lines.push("END:VCALENDAR");
      reply.header("Content-Type", "text/calendar; charset=utf-8");
      reply.header("Content-Disposition", 'inline; filename="club-calendar.ics"');
      return reply.send(lines.join("\r\n"));
    },
  );

  app.post(
    "/api/v1/events",
    {
      schema: {
        tags: ["events"],
        summary: "Create a new club session/event (coach or admin)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["coach", "admin"]);
      if (!actor) return;

      const parsed = CreateEventSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid event payload", details: parsed.error.flatten() });
      }
      const data = parsed.data;
      const startsAt = new Date(data.startsAt);
      const endsAt = new Date(data.endsAt);
      if (endsAt <= startsAt) {
        return reply.code(400).send({ error: "endsAt must be after startsAt" });
      }

      const [created] = await db
        .insert(events)
        .values({
          title: data.title,
          description: data.description,
          category: data.category,
          location: data.location,
          startsAt,
          endsAt,
          capacity: data.capacity ?? null,
          priceCents: data.priceCents,
          membershipRequired: data.membershipRequired,
          coachId: data.coachId ?? (actor.viaApiKey ? null : actor.userId),
        })
        .returning();

      await logAudit(db, {
        actorUserId: actor.viaApiKey ? null : actor.userId,
        action: "event.created",
        targetType: "event",
        targetId: created.id,
        metadata: { title: created.title, priceCents: created.priceCents },
      });

      return reply.code(201).send({ event: created });
    },
  );

  app.delete(
    "/api/v1/events/:id",
    {
      schema: {
        tags: ["events"],
        summary: "Cancel an event (admin only)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["admin"]);
      if (!actor) return;
      const { id } = req.params as { id: string };

      const [updated] = await db
        .update(events)
        .set({ canceledAt: new Date() })
        .where(eq(events.id, id))
        .returning();

      if (!updated) return reply.code(404).send({ error: "Event not found" });

      await logAudit(db, {
        actorUserId: actor.viaApiKey ? null : actor.userId,
        action: "event.canceled",
        targetType: "event",
        targetId: id,
      });

      return reply.send({ ok: true });
    },
  );

  // 1-Click Session Registration (Free or Paid via Stripe Checkout)
  app.post(
    "/api/v1/events/:id/register",
    {
      schema: {
        tags: ["events"],
        summary: "1-click registration for a club session (instant for free sessions, returns checkoutUrl for paid sessions)",
      },
    },
    async (req, reply) => {
      const actor = requireAuth(req, reply);
      if (!actor) return;

      const { id: eventId } = req.params as { id: string };
      const [ev] = await db
        .select()
        .from(events)
        .where(and(eq(events.id, eventId), isNull(events.canceledAt)))
        .limit(1);

      if (!ev) return reply.code(404).send({ error: "Event not found" });

      // Membership gating (all sessions are membership-gated by default)
      if (ev.membershipRequired && actor.membershipStatus !== "active" && actor.role === "member") {
        return reply.code(403).send({
          error: "An active club membership is required to register for sessions.",
          code: "MEMBERSHIP_REQUIRED",
        });
      }

      // Check existing non-canceled registration (idempotent 1-click)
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
        return reply.send({ ok: true, alreadyRegistered: true, registration: existing });
      }

      // Count confirmed seats
      const [{ count: confirmedCount }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(eventRegistrations)
        .where(
          and(
            eq(eventRegistrations.eventId, eventId),
            eq(eventRegistrations.status, "confirmed"),
          ),
        );

      const isFull = ev.capacity != null && confirmedCount >= ev.capacity;

      // Paid session branch
      if (ev.priceCents > 0) {
        if (isFull) {
          return reply.code(409).send({ error: "This paid session is currently full." });
        }

        const [userRow] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
        const body = (req.body ?? {}) as { successUrl?: string; cancelUrl?: string };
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
          .set({ stripeCheckoutSessionId: checkout.sessionId, updatedAt: new Date() })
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

        return reply.code(202).send({
          ok: true,
          requiresPayment: true,
          checkoutUrl: checkout.checkoutUrl,
          checkoutMode: checkout.mode,
          registration: { ...reg, stripeCheckoutSessionId: checkout.sessionId },
        });
      }

      // Free session — instant 1-click confirmation or waitlist
      const nextStatus = isFull ? "waitlisted" : "confirmed";
      const [reg] = await db
        .insert(eventRegistrations)
        .values({
          eventId,
          userId: actor.userId,
          status: nextStatus,
          paymentStatus: "free",
        })
        .returning();

      await emailSender.send({
        to: actor.email,
        subject:
          nextStatus === "confirmed"
            ? `You're in: ${ev.title}`
            : `Waitlisted: ${ev.title}`,
        html: `<p>Hi ${actor.firstName},</p><p>Your registration for <strong>${ev.title}</strong> (${ev.location}) is <strong>${nextStatus}</strong>.</p><p>Start time: ${ev.startsAt.toUTCString()}</p>`,
        text: `Hi ${actor.firstName},\n\nYour registration for ${ev.title} (${ev.location}) is ${nextStatus}.\nStart time: ${ev.startsAt.toUTCString()}`,
      });

      return reply.code(201).send({ ok: true, requiresPayment: false, registration: reg });
    },
  );

  // 1-Click Cancel Registration (with automatic waitlist promotion)
  app.delete(
    "/api/v1/events/:id/register",
    {
      schema: {
        tags: ["events"],
        summary: "Cancel the signed-in member's registration and promote next waitlisted athlete",
      },
    },
    async (req, reply) => {
      const actor = requireAuth(req, reply);
      if (!actor) return;

      const { id: eventId } = req.params as { id: string };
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
        return reply.code(404).send({ error: "No active registration found" });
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

            if (nextWaitlisted.email) {
              await emailSender.send({
                to: nextWaitlisted.email,
                subject: `Spot opened! You're in for ${ev.title}`,
                html: `<p>Hi ${nextWaitlisted.firstName ?? "Athlete"},</p><p>A spot opened up and you've been promoted from the waitlist to <strong>confirmed</strong> for <strong>${ev.title}</strong>.</p>`,
                text: `A spot opened up and you've been promoted from the waitlist to confirmed for ${ev.title}.`,
              });
            }
          }
        }
      }

      return reply.send({ ok: true, promotedRegistrationId });
    },
  );

  // Poolside Coach Roster View
  app.get(
    "/api/v1/events/:id/roster",
    {
      schema: {
        tags: ["coach"],
        summary: "Get live poolside session roster with membership, waiver, payment, and check-in status (coach/admin)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["coach", "admin"]);
      if (!actor) return;

      const { id: eventId } = req.params as { id: string };
      const [ev] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
      if (!ev) return reply.code(404).send({ error: "Event not found" });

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
          waiverCount: sql<number>`case when ${eventRegistrations.userId} is null then 0 else (select count(*)::int from waiver_acceptances w where w.user_id = ${eventRegistrations.userId}) end`,
          createdAt: eventRegistrations.createdAt,
        })
        .from(eventRegistrations)
        .leftJoin(users, eq(users.id, eventRegistrations.userId))
        .leftJoin(memberships, eq(memberships.userId, users.id))
        .where(
          and(
            eq(eventRegistrations.eventId, eventId),
            ne(eventRegistrations.status, "canceled"),
          ),
        )
        .orderBy(asc(eventRegistrations.createdAt));

      const roster = rows.map((r) => {
        const isGuest = !r.userId;
        return {
          registrationId: r.registrationId,
          userId: r.userId,
          name: isGuest ? (r.guestName ?? "Walk-up Guest") : `${r.firstName} ${r.lastName}`,
          email: isGuest ? r.guestEmail : r.email,
          isGuest,
          membershipStatus: isGuest ? "guest" : (r.membershipStatus ?? "pending"),
          hasWaiver: isGuest ? r.guestWaiverSigned : r.waiverCount > 0,
          status: r.status,
          paymentStatus: r.paymentStatus,
          checkedIn: Boolean(r.checkedInAt),
          checkedInAt: r.checkedInAt,
          addedByCoach: Boolean(r.addedByCoachId),
          notes: r.notes,
        };
      });

      return reply.send({ event: ev, roster });
    },
  );

  // Poolside 1-Tap Check-In Toggle
  app.patch(
    "/api/v1/events/:id/roster/:regId/checkin",
    {
      schema: {
        tags: ["coach"],
        summary: "Toggle athlete check-in status at a session (coach/admin)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["coach", "admin"]);
      if (!actor) return;

      const settings = await getClubSettings(db);
      if (!settings.enableCoachCheckin) {
        return reply.code(403).send({ error: "Coach check-in is disabled in site settings." });
      }

      const { id: eventId, regId } = req.params as { id: string; regId: string };
      const body = (req.body ?? {}) as { checkedIn?: boolean };

      const [existing] = await db
        .select()
        .from(eventRegistrations)
        .where(and(eq(eventRegistrations.id, regId), eq(eventRegistrations.eventId, eventId)))
        .limit(1);

      if (!existing) return reply.code(404).send({ error: "Registration not found" });

      const nextCheckedIn = body.checkedIn !== undefined ? body.checkedIn : !existing.checkedInAt;
      const [updated] = await db
        .update(eventRegistrations)
        .set({
          checkedInAt: nextCheckedIn ? new Date() : null,
          checkedInBy: nextCheckedIn && !actor.viaApiKey ? actor.userId : null,
          updatedAt: new Date(),
        })
        .where(eq(eventRegistrations.id, regId))
        .returning();

      return reply.send({
        ok: true,
        registrationId: updated.id,
        checkedIn: Boolean(updated.checkedInAt),
        checkedInAt: updated.checkedInAt,
      });
    },
  );

  // Poolside Coach Walk-Up Add (mid-session)
  app.post(
    "/api/v1/events/:id/roster/walkup",
    {
      schema: {
        tags: ["coach"],
        summary: "Add an existing member or walk-up guest to a session mid-workout",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["coach", "admin"]);
      if (!actor) return;

      const { id: eventId } = req.params as { id: string };
      const [ev] = await db.select().from(events).where(eq(events.id, eventId)).limit(1);
      if (!ev) return reply.code(404).send({ error: "Event not found" });

      const parsed = CoachWalkupSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid walk-up payload", details: parsed.error.flatten() });
      }
      const data = parsed.data;
      const settings = await getClubSettings(db);
      const now = new Date();
      const autoCheckinAt = settings.enableCoachCheckin ? now : null;
      const autoCheckinBy = settings.enableCoachCheckin && !actor.viaApiKey ? actor.userId : null;
      const paymentStatus = ev.priceCents > 0 ? (data.compPayment ? "comped" : "pending") : "free";

      if (data.userId) {
        const [member] = await db.select().from(users).where(eq(users.id, data.userId)).limit(1);
        if (!member) return reply.code(404).send({ error: "Member not found" });

        // If already registered (even waitlisted), promote & optionally check in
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
          return reply.send({ ok: true, registration: updated });
        }

        const [created] = await db
          .insert(eventRegistrations)
          .values({
            eventId,
            userId: data.userId,
            status: "confirmed",
            checkedInAt: autoCheckinAt,
            checkedInBy: autoCheckinBy,
            addedByCoachId: actor.viaApiKey ? null : actor.userId,
            paymentStatus,
            notes: data.notes ?? "Added poolside by coach",
          })
          .returning();

        await logAudit(db, {
          actorUserId: actor.viaApiKey ? null : actor.userId,
          action: "roster.coach_walkup_member",
          targetType: "event",
          targetId: eventId,
          metadata: { userId: data.userId, email: member.email },
        });

        return reply.code(201).send({ ok: true, registration: created });
      }

      // Walk-up guest not yet in club roster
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
          addedByCoachId: actor.viaApiKey ? null : actor.userId,
          guestWaiverSigned: data.guestWaiverSigned,
          paymentStatus,
          notes: data.notes ?? "Walk-up guest added poolside",
        })
        .returning();

      await logAudit(db, {
        actorUserId: actor.viaApiKey ? null : actor.userId,
        action: "roster.coach_walkup_guest",
        targetType: "event",
        targetId: eventId,
        metadata: { guestEmail: data.email ?? null, guestName: created.guestName },
      });

      return reply.code(201).send({ ok: true, registration: created });
    },
  );
}
