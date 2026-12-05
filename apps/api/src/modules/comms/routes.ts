import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq } from "drizzle-orm";
import { BounceWebhookSchema, ContactFormSchema, CreateAnnouncementSchema } from "@clubroster/shared";
import type { Database } from "../../db/index.js";
import type { AppConfig } from "../../config.js";
import type { EmailSender } from "../../lib/email.js";
import { renderAnnouncementEmail, renderMarkdownToHtml } from "../../lib/email.js";
import {
  announcements,
  emailDeliveries,
  eventRegistrations,
  mailingLists,
  mailingListSubscriptions,
  memberships,
  users,
} from "../../db/schema.js";
import { requireAuth, requireRole } from "../../lib/auth-context.js";
import { randomToken } from "../../lib/crypto.js";
import { logAudit } from "../../lib/audit.js";

export interface AnnouncementJobQueue {
  enqueueAnnouncement(announcementId: string): Promise<void>;
}

export async function dispatchAnnouncement(
  deps: { db: Database; config: AppConfig; emailSender: EmailSender },
  announcementId: string,
): Promise<{ sent: number; failed: number }> {
  const { db, config, emailSender } = deps;

  const [ann] = await db
    .select()
    .from(announcements)
    .where(eq(announcements.id, announcementId))
    .limit(1);

  if (!ann) return { sent: 0, failed: 0 };

  type Recipient = { email: string; unsubscribeToken?: string };
  const recipientMap = new Map<string, Recipient>();

  if (ann.audienceType === "all_active") {
    const rows = await db
      .select({ email: users.email })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(and(eq(memberships.status, "active"), eq(users.emailBounced, false)));
    for (const r of rows) recipientMap.set(r.email, { email: r.email });
  } else if (ann.audienceType === "expired") {
    const rows = await db
      .select({ email: users.email })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(and(eq(memberships.status, "expired"), eq(users.emailBounced, false)));
    for (const r of rows) recipientMap.set(r.email, { email: r.email });
  } else if (ann.audienceType === "mailing_list" && ann.mailingListId) {
    const rows = await db
      .select({
        email: users.email,
        unsubscribeToken: mailingListSubscriptions.unsubscribeToken,
      })
      .from(mailingListSubscriptions)
      .innerJoin(users, eq(users.id, mailingListSubscriptions.userId))
      .where(
        and(
          eq(mailingListSubscriptions.mailingListId, ann.mailingListId),
          eq(mailingListSubscriptions.subscribed, true),
          eq(users.emailBounced, false),
        ),
      );
    for (const r of rows) {
      recipientMap.set(r.email, { email: r.email, unsubscribeToken: r.unsubscribeToken });
    }
  } else if (ann.audienceType === "event_attendees" && ann.eventId) {
    const rows = await db
      .select({
        userEmail: users.email,
        userBounced: users.emailBounced,
        guestEmail: eventRegistrations.guestEmail,
      })
      .from(eventRegistrations)
      .leftJoin(users, eq(users.id, eventRegistrations.userId))
      .where(
        and(
          eq(eventRegistrations.eventId, ann.eventId),
          eq(eventRegistrations.status, "confirmed"),
        ),
      );
    for (const r of rows) {
      if (r.userEmail && !r.userBounced) {
        recipientMap.set(r.userEmail, { email: r.userEmail });
      } else if (r.guestEmail) {
        recipientMap.set(r.guestEmail, { email: r.guestEmail });
      }
    }
  }

  let sent = 0;
  let failed = 0;
  const webArchiveUrl = ann.isPublicArchive ? `${config.APP_URL}/#announcements` : undefined;

  for (const recipient of recipientMap.values()) {
    const unsubscribeUrl = recipient.unsubscribeToken
      ? `${config.APP_URL}/api/v1/comms/unsubscribe/${recipient.unsubscribeToken}`
      : undefined;

    const rendered = renderAnnouncementEmail({
      clubName: config.CLUB_NAME,
      subject: ann.subject,
      bodyHtml: ann.bodyHtml,
      bodyMarkdown: ann.bodyMarkdown,
      unsubscribeUrl,
      webArchiveUrl,
    });

    try {
      const result = await emailSender.send({
        to: recipient.email,
        subject: ann.subject,
        html: rendered.html,
        text: rendered.text,
        headers: unsubscribeUrl
          ? {
              "List-Unsubscribe": `<${unsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            }
          : undefined,
      });

      await db.insert(emailDeliveries).values({
        announcementId: ann.id,
        recipientEmail: recipient.email,
        subject: ann.subject,
        status: "sent",
        providerMessageId: result.messageId,
      });
      sent += 1;
    } catch (err) {
      await db.insert(emailDeliveries).values({
        announcementId: ann.id,
        recipientEmail: recipient.email,
        subject: ann.subject,
        status: "failed",
        error: (err as Error).message,
      });
      failed += 1;
    }
  }

  await db
    .update(announcements)
    .set({ recipientCount: sent, sentAt: new Date() })
    .where(eq(announcements.id, ann.id));

  return { sent, failed };
}

export function registerCommsRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    config: AppConfig;
    emailSender: EmailSender;
    queue: AnnouncementJobQueue;
  },
) {
  const { db, config, queue } = deps;

  app.get(
    "/api/v1/comms/lists",
    {
      schema: {
        tags: ["comms"],
        summary: "List club mailing lists (with current member's subscription status when signed in)",
      },
    },
    async (req, reply) => {
      const lists = await db.select().from(mailingLists).orderBy(asc(mailingLists.name));
      if (!req.actor) {
        return reply.send({ lists: lists.map((l) => ({ ...l, subscribed: null })) });
      }

      const subs = await db
        .select()
        .from(mailingListSubscriptions)
        .where(eq(mailingListSubscriptions.userId, req.actor.userId));
      const subMap = new Map(subs.map((s) => [s.mailingListId, s.subscribed]));

      return reply.send({
        lists: lists.map((l) => ({
          ...l,
          subscribed: subMap.get(l.id) ?? false,
        })),
      });
    },
  );

  app.patch(
    "/api/v1/comms/lists/:slug",
    {
      schema: {
        tags: ["comms"],
        summary: "Subscribe or unsubscribe the signed-in member from a mailing list",
      },
    },
    async (req, reply) => {
      const actor = requireAuth(req, reply);
      if (!actor) return;

      const { slug } = req.params as { slug: string };
      const { subscribed } = (req.body ?? {}) as { subscribed?: boolean };
      if (typeof subscribed !== "boolean") {
        return reply.code(400).send({ error: "Boolean subscribed field is required" });
      }

      const [list] = await db.select().from(mailingLists).where(eq(mailingLists.slug, slug)).limit(1);
      if (!list) return reply.code(404).send({ error: "Mailing list not found" });

      await db
        .insert(mailingListSubscriptions)
        .values({
          mailingListId: list.id,
          userId: actor.userId,
          subscribed,
          unsubscribeToken: randomToken(24),
        })
        .onConflictDoUpdate({
          target: [mailingListSubscriptions.mailingListId, mailingListSubscriptions.userId],
          set: { subscribed, updatedAt: new Date() },
        });

      return reply.send({ ok: true, slug, subscribed });
    },
  );

  // 1-Click Unsubscribe link included in every mailing list email
  app.get(
    "/api/v1/comms/unsubscribe/:token",
    {
      schema: {
        tags: ["comms"],
        summary: "1-click unsubscribe from a mailing list category (no sign-in required)",
      },
    },
    async (req, reply) => {
      const { token } = req.params as { token: string };
      const [sub] = await db
        .select({
          id: mailingListSubscriptions.id,
          listName: mailingLists.name,
        })
        .from(mailingListSubscriptions)
        .innerJoin(mailingLists, eq(mailingLists.id, mailingListSubscriptions.mailingListId))
        .where(eq(mailingListSubscriptions.unsubscribeToken, token))
        .limit(1);

      if (!sub) {
        reply.type("text/html");
        return reply.code(404).send("<h1>Unsubscribe link not found</h1>");
      }

      await db
        .update(mailingListSubscriptions)
        .set({ subscribed: false, updatedAt: new Date() })
        .where(eq(mailingListSubscriptions.id, sub.id));

      reply.type("text/html");
      return reply.send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Unsubscribed — ${config.CLUB_NAME}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:64px auto;padding:0 20px;color:#0f172a;">
  <h1>You're unsubscribed</h1>
  <p>You have been removed from the <strong>${sub.listName}</strong> mailing list for ${config.CLUB_NAME}.</p>
  <p><a href="/">Return to ${config.CLUB_NAME}</a></p>
</body>
</html>`);
    },
  );

  app.get(
    "/api/v1/comms/announcements",
    {
      schema: {
        tags: ["comms"],
        summary: "List club announcements archive (body hidden until signed in)",
      },
    },
    async (req, reply) => {
      const isLoggedIn = Boolean(req.actor);
      const rows = await db
        .select({
          id: announcements.id,
          subject: announcements.subject,
          bodyMarkdown: announcements.bodyMarkdown,
          bodyHtml: announcements.bodyHtml,
          audienceType: announcements.audienceType,
          isPublicArchive: announcements.isPublicArchive,
          recipientCount: announcements.recipientCount,
          sentAt: announcements.sentAt,
          createdAt: announcements.createdAt,
        })
        .from(announcements)
        .where(isLoggedIn ? undefined : eq(announcements.isPublicArchive, true))
        .orderBy(desc(announcements.createdAt))
        .limit(50);

      return reply.send({
        announcements: rows.map((a) =>
          isLoggedIn
            ? { ...a, bodyHidden: false }
            : {
                ...a,
                bodyMarkdown: null,
                bodyHtml: null,
                bodyHidden: true,
              },
        ),
      });
    },
  );

  app.post(
    "/api/v1/comms/contact",
    {
      schema: {
        tags: ["comms"],
        summary: "Send a Contact Us message from the club website to the club board email",
      },
    },
    async (req, reply) => {
      const parsed = ContactFormSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Please complete all fields with a valid email.", details: parsed.error.flatten() });
      }
      const { name, email, subject, message } = parsed.data;
      const recipient = config.EMAIL_REPLY_TO ?? config.EMAIL_FROM;
      const escape = (s: string) =>
        s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

      await deps.emailSender.send({
        to: recipient,
        replyTo: email,
        subject: `[Contact Us] ${subject}`,
        html: `
          <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:20px;">
            <h2 style="margin:0 0 12px;color:#0f172a;">New Contact Us Message — ${escape(config.CLUB_NAME)}</h2>
            <p style="margin:0 0 6px;color:#475569;"><strong>From:</strong> ${escape(name)} (&lt;${escape(email)}&gt;)</p>
            <p style="margin:0 0 16px;color:#475569;"><strong>Subject:</strong> ${escape(subject)}</p>
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px;white-space:pre-wrap;line-height:1.6;color:#1e293b;">${escape(message)}</div>
          </div>
        `,
        text: `Contact Us message for ${config.CLUB_NAME}\nFrom: ${name} <${email}>\nSubject: ${subject}\n\n${message}`,
      });

      return reply.code(201).send({
        ok: true,
        message: "Message sent! A board member will reply to your email soon.",
      });
    },
  );

  app.post(
    "/api/v1/comms/announcements",
    {
      schema: {
        tags: ["comms"],
        summary: "Create and send a full-body announcement email to a member segment (admin/coach)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["coach", "admin"]);
      if (!actor) return;

      const parsed = CreateAnnouncementSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid announcement", details: parsed.error.flatten() });
      }
      const data = parsed.data;

      let mailingListId: string | null = null;
      if (data.audienceType === "mailing_list") {
        if (!data.mailingListSlug) {
          return reply.code(400).send({ error: "mailingListSlug is required for mailing_list audience" });
        }
        const [list] = await db
          .select()
          .from(mailingLists)
          .where(eq(mailingLists.slug, data.mailingListSlug))
          .limit(1);
        if (!list) return reply.code(404).send({ error: "Mailing list not found" });
        mailingListId = list.id;
      }

      if (data.audienceType === "event_attendees" && !data.eventId) {
        return reply.code(400).send({ error: "eventId is required for event_attendees audience" });
      }

      const bodyHtml = renderMarkdownToHtml(data.bodyMarkdown);
      const [created] = await db
        .insert(announcements)
        .values({
          subject: data.subject,
          bodyMarkdown: data.bodyMarkdown,
          bodyHtml,
          audienceType: data.audienceType,
          mailingListId,
          eventId: data.eventId ?? null,
          isPublicArchive: data.isPublicArchive,
          sentBy: actor.viaApiKey ? null : actor.userId,
        })
        .returning();

      if (data.sendNow) {
        await queue.enqueueAnnouncement(created.id);
      }

      await logAudit(db, {
        actorUserId: actor.viaApiKey ? null : actor.userId,
        action: "announcement.created",
        targetType: "announcement",
        targetId: created.id,
        metadata: { subject: created.subject, audienceType: created.audienceType },
      });

      const [refreshed] = await db
        .select()
        .from(announcements)
        .where(eq(announcements.id, created.id))
        .limit(1);

      return reply.code(201).send({ announcement: refreshed ?? created });
    },
  );

  // Email bounce webhook (flags undeliverable member emails automatically)
  app.post(
    "/api/v1/comms/webhooks/bounce",
    {
      schema: {
        tags: ["comms"],
        summary: "Mark an email address as bounced so future announcements skip it",
      },
    },
    async (req, reply) => {
      if (config.EMAIL_WEBHOOK_SECRET) {
        const provided = req.headers["x-webhook-secret"];
        if (provided !== config.EMAIL_WEBHOOK_SECRET) {
          return reply.code(401).send({ error: "Invalid webhook secret" });
        }
      }

      const parsed = BounceWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid bounce payload" });
      }

      const [updated] = await db
        .update(users)
        .set({
          emailBounced: true,
          emailBounceReason: parsed.data.reason,
          updatedAt: new Date(),
        })
        .where(eq(users.email, parsed.data.email))
        .returning();

      await db.insert(emailDeliveries).values({
        recipientEmail: parsed.data.email,
        subject: "Bounce notification",
        status: "bounced",
        error: parsed.data.reason,
      });

      return reply.send({ ok: true, matchedUser: Boolean(updated) });
    },
  );
}
