import type { Hono } from "hono";
import { and, asc, desc, eq, gte, isNull, lt, lte, or } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  BounceWebhookSchema,
  ContactFormSchema,
  CreateAnnouncementSchema,
  CreateMailingListSchema,
  TestAnnouncementEmailSchema,
  UpdateAnnouncementSchema,
  UpdateMailingListSchema,
} from "@clubroster/shared";
import { getClubSettings } from "../../lib/settings.js";
import type { Database } from "../../db/index.js";
import type { AppConfig } from "../../config.js";
import type { EmailSender } from "../../lib/email.js";
import { renderAnnouncementEmail, renderMarkdownToHtml } from "../../lib/email.js";
import {
  announcements,
  clubRoleAssignments,
  clubRoles,
  emailDeliveries,
  eventRegistrations,
  mailingLists,
  mailingListSubscriptions,
  memberships,
  memberTypes,
  users,
} from "../../db/schema.js";
import { readJsonBody, requireAuth, requireRole, type AppEnv } from "../../lib/auth-context.js";
import { randomToken } from "../../lib/crypto.js";
import { logAudit } from "../../lib/audit.js";
import {
  getEmailRoutingSetupStatus,
  sendCloudflareDestinationVerification,
} from "../../lib/inbound-email.js";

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

  type Recipient = { email: string; unsubscribeToken?: string; unsubscribeLabel?: string };
  const recipientMap = new Map<string, Recipient>();
  const pendingTokenBackfills = new Map<string, string>();
  const now = new Date();
  const includeUnsubscribed = Boolean(ann.includeUnsubscribed);

  const registerUserRecipient = (row: {
    id: string;
    email: string;
    emailUnsubscribeToken: string | null;
  }) => {
    let token = row.emailUnsubscribeToken ?? pendingTokenBackfills.get(row.id);
    if (!token) {
      token = randomToken(24);
      pendingTokenBackfills.set(row.id, token);
    }
    recipientMap.set(row.email, {
      email: row.email,
      unsubscribeToken: token,
      unsubscribeLabel: "Unsubscribe from club emails",
    });
  };

  if (ann.audienceType === "all_active") {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        emailUnsubscribeToken: users.emailUnsubscribeToken,
      })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(
        and(
          eq(memberships.status, "active"),
          or(isNull(memberships.expiresAt), gte(memberships.expiresAt, now)),
          eq(users.emailBounced, false),
          ...(includeUnsubscribed ? [] : [eq(users.emailUnsubscribed, false)]),
          isNull(users.deletedAt),
        ),
      );
    for (const r of rows) registerUserRecipient(r);
  } else if (ann.audienceType === "expired") {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        emailUnsubscribeToken: users.emailUnsubscribeToken,
      })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(
        and(
          or(
            eq(memberships.status, "expired"),
            and(eq(memberships.status, "active"), lt(memberships.expiresAt, now)),
          ),
          eq(users.emailBounced, false),
          ...(includeUnsubscribed ? [] : [eq(users.emailUnsubscribed, false)]),
          isNull(users.deletedAt),
        ),
      );
    for (const r of rows) registerUserRecipient(r);
  } else if (ann.audienceType === "expiring_soon") {
    const days = Math.max(1, Math.min(365, ann.expiringWithinDays ?? 30));
    const cutoff = new Date(now.getTime() + days * 86_400_000);
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        emailUnsubscribeToken: users.emailUnsubscribeToken,
      })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(
        and(
          eq(memberships.status, "active"),
          gte(memberships.expiresAt, now),
          lte(memberships.expiresAt, cutoff),
          eq(users.emailBounced, false),
          ...(includeUnsubscribed ? [] : [eq(users.emailUnsubscribed, false)]),
          isNull(users.deletedAt),
        ),
      );
    for (const r of rows) registerUserRecipient(r);
  } else if (ann.audienceType === "member_tier" && ann.memberTypeSlug) {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        emailUnsubscribeToken: users.emailUnsubscribeToken,
      })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .innerJoin(memberTypes, eq(memberTypes.id, memberships.memberTypeId))
      .where(
        and(
          eq(memberTypes.slug, ann.memberTypeSlug),
          eq(memberships.status, "active"),
          or(isNull(memberships.expiresAt), gte(memberships.expiresAt, now)),
          eq(users.emailBounced, false),
          ...(includeUnsubscribed ? [] : [eq(users.emailUnsubscribed, false)]),
          isNull(users.deletedAt),
        ),
      );
    for (const r of rows) registerUserRecipient(r);
  } else if (ann.audienceType === "club_role" && ann.clubRoleSlug) {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        emailUnsubscribeToken: users.emailUnsubscribeToken,
      })
      .from(users)
      .innerJoin(clubRoleAssignments, eq(clubRoleAssignments.userId, users.id))
      .innerJoin(clubRoles, eq(clubRoles.id, clubRoleAssignments.roleId))
      .where(
        and(
          eq(clubRoles.slug, ann.clubRoleSlug),
          eq(users.emailBounced, false),
          ...(includeUnsubscribed ? [] : [eq(users.emailUnsubscribed, false)]),
          isNull(users.deletedAt),
        ),
      );
    for (const r of rows) registerUserRecipient(r);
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
          ...(includeUnsubscribed
            ? []
            : [eq(mailingListSubscriptions.subscribed, true), eq(users.emailUnsubscribed, false)]),
          eq(users.emailBounced, false),
          isNull(users.deletedAt),
        ),
      );
    for (const r of rows) {
      recipientMap.set(r.email, {
        email: r.email,
        unsubscribeToken: r.unsubscribeToken,
        unsubscribeLabel: "Unsubscribe from this list",
      });
    }
  } else if (ann.audienceType === "event_attendees" && ann.eventId) {
    const rows = await db
      .select({
        userEmail: users.email,
        userBounced: users.emailBounced,
        userDeletedAt: users.deletedAt,
        guestEmail: eventRegistrations.guestEmail,
      })
      .from(eventRegistrations)
      .leftJoin(users, eq(users.id, eventRegistrations.userId))
      .where(
        and(
          eq(eventRegistrations.eventId, ann.eventId),
          eq(eventRegistrations.status, "confirmed"),
          ...(ann.eventActivityId
            ? [eq(eventRegistrations.activityId, ann.eventActivityId)]
            : []),
        ),
      );
    for (const r of rows) {
      if (r.userEmail && !r.userBounced && !r.userDeletedAt) {
        recipientMap.set(r.userEmail, { email: r.userEmail });
      } else if (r.guestEmail) {
        recipientMap.set(r.guestEmail, { email: r.guestEmail });
      }
    }
  }

  // Persist any lazily generated global unsubscribe tokens in batches before sending
  if (pendingTokenBackfills.size > 0) {
    const entries = Array.from(pendingTokenBackfills.entries());
    for (let i = 0; i < entries.length; i += 50) {
      const stmts: BatchItem<"sqlite">[] = entries.slice(i, i + 50).map(([userId, token]) =>
        db
          .update(users)
          .set({ emailUnsubscribeToken: token })
          .where(eq(users.id, userId)),
      );
      if (stmts.length > 0) {
        await db.batch(stmts as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
      }
    }
  }

  let sent = 0;
  let failed = 0;
  const webArchiveUrl = ann.isPublicArchive ? `${config.APP_URL}/#announcements` : undefined;
  const clubSettings = await getClubSettings(db);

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
      unsubscribeLabel: recipient.unsubscribeLabel,
      webArchiveUrl,
      theme: clubSettings.emailTheme,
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
    .set({ status: "sent", recipientCount: sent, sentAt: new Date() })
    .where(eq(announcements.id, ann.id));

  return { sent, failed };
}

export function registerCommsRoutes(
  app: Hono<AppEnv>,
  deps: {
    db: Database;
    config: AppConfig;
    emailSender: EmailSender;
    queue: AnnouncementJobQueue;
  },
) {
  const { db, config, queue } = deps;

  app.get("/api/v1/comms/lists", async (c) => {
    const actor = c.get("actor");
    const lists = await db.select().from(mailingLists).orderBy(asc(mailingLists.name));
    if (!actor) {
      return c.json({ lists: lists.map((l) => ({ ...l, subscribed: null })) });
    }

    const subs = await db
      .select()
      .from(mailingListSubscriptions)
      .where(eq(mailingListSubscriptions.userId, actor.userId));
    const subMap = new Map(subs.map((s) => [s.mailingListId, s.subscribed]));

    return c.json({
      lists: lists.map((l) => ({
        ...l,
        subscribed: subMap.get(l.id) ?? false,
      })),
    });
  });

  app.patch("/api/v1/comms/lists/:slug", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const slug = c.req.param("slug");
    const { subscribed } = await readJsonBody<{ subscribed?: boolean }>(c);
    if (typeof subscribed !== "boolean") {
      return c.json({ error: "Boolean subscribed field is required" }, 400);
    }

    const [list] = await db.select().from(mailingLists).where(eq(mailingLists.slug, slug)).limit(1);
    if (!list) return c.json({ error: "Mailing list not found" }, 404);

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

    return c.json({ ok: true, slug, subscribed });
  });

  const escapeHtmlInline = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const processUnsubscribeToken = async (
    token: string,
  ): Promise<{ kind: "mailing_list"; listName: string } | { kind: "global" } | null> => {
    const [sub] = await db
      .select({
        id: mailingListSubscriptions.id,
        listName: mailingLists.name,
      })
      .from(mailingListSubscriptions)
      .innerJoin(mailingLists, eq(mailingLists.id, mailingListSubscriptions.mailingListId))
      .where(eq(mailingListSubscriptions.unsubscribeToken, token))
      .limit(1);

    if (sub) {
      await db
        .update(mailingListSubscriptions)
        .set({ subscribed: false, updatedAt: new Date() })
        .where(eq(mailingListSubscriptions.id, sub.id));
      return { kind: "mailing_list", listName: sub.listName };
    }

    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.emailUnsubscribeToken, token))
      .limit(1);

    if (user) {
      await db
        .update(users)
        .set({ emailUnsubscribed: true, updatedAt: new Date() })
        .where(eq(users.id, user.id));
      return { kind: "global" };
    }

    return null;
  };

  app.get("/api/v1/comms/unsubscribe/:token", async (c) => {
    const token = c.req.param("token");
    const result = await processUnsubscribeToken(token);

    if (!result) {
      return c.html("<h1>Unsubscribe link not found</h1>", 404);
    }

    const clubName = escapeHtmlInline(config.CLUB_NAME);
    const bodyText =
      result.kind === "mailing_list"
        ? `You have been removed from the <strong>${escapeHtmlInline(result.listName)}</strong> mailing list for ${clubName}.`
        : `You have been unsubscribed from club announcement emails from ${clubName}. You will still receive essential account emails (such as sign-in codes, payment receipts, and updates for sessions you register for).`;

    return c.html(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Unsubscribed — ${clubName}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:64px auto;padding:0 20px;color:#0f172a;line-height:1.6;">
  <h1>You're unsubscribed</h1>
  <p>${bodyText}</p>
  <form method="post" action="/api/v1/comms/resubscribe/${encodeURIComponent(token)}" style="margin:24px 0;">
    <button type="submit" style="background:#0f172a;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-size:14px;font-weight:600;cursor:pointer;">Changed your mind? Re-subscribe</button>
  </form>
  <p><a href="/" style="color:#0284c7;">Return to ${clubName}</a></p>
</body>
</html>`);
  });

  // RFC 8058 One-Click Unsubscribe (Gmail, Yahoo, Apple Mail)
  app.post("/api/v1/comms/unsubscribe/:token", async (c) => {
    const token = c.req.param("token");
    const result = await processUnsubscribeToken(token);
    if (!result) {
      return c.text("Unsubscribe link not found", 404);
    }
    return c.text("Unsubscribed", 200);
  });

  app.post("/api/v1/comms/resubscribe/:token", async (c) => {
    const token = c.req.param("token");
    const clubName = escapeHtmlInline(config.CLUB_NAME);

    const [sub] = await db
      .select({
        id: mailingListSubscriptions.id,
        listName: mailingLists.name,
      })
      .from(mailingListSubscriptions)
      .innerJoin(mailingLists, eq(mailingLists.id, mailingListSubscriptions.mailingListId))
      .where(eq(mailingListSubscriptions.unsubscribeToken, token))
      .limit(1);

    if (sub) {
      await db
        .update(mailingListSubscriptions)
        .set({ subscribed: true, updatedAt: new Date() })
        .where(eq(mailingListSubscriptions.id, sub.id));
      return c.html(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Re-subscribed — ${clubName}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:64px auto;padding:0 20px;color:#0f172a;line-height:1.6;">
  <h1>You're re-subscribed</h1>
  <p>You have been re-added to the <strong>${escapeHtmlInline(sub.listName)}</strong> mailing list for ${clubName}.</p>
  <p><a href="/" style="color:#0284c7;">Return to ${clubName}</a></p>
</body>
</html>`);
    }

    const [user] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.emailUnsubscribeToken, token))
      .limit(1);

    if (user) {
      await db
        .update(users)
        .set({ emailUnsubscribed: false, updatedAt: new Date() })
        .where(eq(users.id, user.id));
      return c.html(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>Re-subscribed — ${clubName}</title></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:64px auto;padding:0 20px;color:#0f172a;line-height:1.6;">
  <h1>You're re-subscribed</h1>
  <p>You will receive club announcement emails from ${clubName} again.</p>
  <p><a href="/" style="color:#0284c7;">Return to ${clubName}</a></p>
</body>
</html>`);
    }

    return c.html("<h1>Link not found</h1>", 404);
  });

function sanitizeRichEmailHtml(rawHtml: string): string {
  return rawHtml
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

  app.get("/api/v1/comms/announcements", async (c) => {
    const actor = c.get("actor");
    const isLoggedIn = Boolean(actor);
    const includeDrafts =
      c.req.query("includeDrafts") === "true" &&
      Boolean(actor && (actor.role === "admin" || actor.role === "coach"));
    const settings = isLoggedIn ? null : await getClubSettings(db);
    const privacy = settings?.privacy;

    if (!isLoggedIn && privacy && !privacy.publicShowAnnouncementTitles) {
      return c.json({ announcements: [], announcementsHidden: true });
    }

    const whereConditions = [];
    if (!includeDrafts) {
      whereConditions.push(eq(announcements.status, "sent"));
    }
    if (!isLoggedIn) {
      whereConditions.push(eq(announcements.isPublicArchive, true));
    }

    const rows = await db
      .select({
        id: announcements.id,
        subject: announcements.subject,
        bodyMarkdown: announcements.bodyMarkdown,
        bodyHtml: announcements.bodyHtml,
        audienceType: announcements.audienceType,
        mailingListId: announcements.mailingListId,
        eventId: announcements.eventId,
        eventActivityId: announcements.eventActivityId,
        memberTypeSlug: announcements.memberTypeSlug,
        clubRoleSlug: announcements.clubRoleSlug,
        expiringWithinDays: announcements.expiringWithinDays,
        status: announcements.status,
        scheduledFor: announcements.scheduledFor,
        isPublicArchive: announcements.isPublicArchive,
        includeUnsubscribed: announcements.includeUnsubscribed,
        recipientCount: announcements.recipientCount,
        sentAt: announcements.sentAt,
        createdAt: announcements.createdAt,
      })
      .from(announcements)
      .where(whereConditions.length > 0 ? and(...whereConditions) : undefined)
      .orderBy(desc(announcements.createdAt))
      .limit(100);

    const showBodies = isLoggedIn || Boolean(privacy?.publicShowAnnouncementBodies);

    return c.json({
      announcementsHidden: false,
      announcements: rows.map((a) =>
        showBodies
          ? { ...a, bodyHidden: false }
          : {
              ...a,
              bodyMarkdown: null,
              bodyHtml: null,
              bodyHidden: true,
            },
      ),
    });
  });

  app.post("/api/v1/comms/contact", async (c) => {
    const body = await readJsonBody(c);
    const parsed = ContactFormSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: "Please complete all fields with a valid email.", details: parsed.error.flatten() },
        400,
      );
    }
    const { name, email, subject, message, recipientId } = parsed.data;
    const recipients: string[] = [];
    let recipientLabel: string | null = null;
    if (recipientId?.startsWith("role:")) {
      const roleSlug = recipientId.slice("role:".length);
      const roleHolders = await db
        .select({
          title: clubRoles.title,
          email: users.email,
        })
        .from(clubRoles)
        .innerJoin(clubRoleAssignments, eq(clubRoleAssignments.roleId, clubRoles.id))
        .innerJoin(users, eq(users.id, clubRoleAssignments.userId))
        .where(and(eq(clubRoles.slug, roleSlug), eq(clubRoles.showInContact, true)));
      for (const h of roleHolders) {
        recipientLabel = h.title;
        if (!recipients.includes(h.email)) recipients.push(h.email);
      }
    } else if (recipientId) {
      const settings = await getClubSettings(db);
      const matched = settings.contactRecipients.find((r) => r.id === recipientId);
      if (matched) {
        recipients.push(matched.email);
        recipientLabel = matched.label;
      }
    }
    if (recipients.length === 0) {
      recipients.push(config.EMAIL_REPLY_TO ?? config.EMAIL_FROM);
    }
    const escape = (s: string) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

    for (const toAddress of recipients) {
      await deps.emailSender.send({
        to: toAddress,
        replyTo: email,
        subject: recipientLabel ? `[Contact Us — ${recipientLabel}] ${subject}` : `[Contact Us] ${subject}`,
        html: `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:600px;margin:0 auto;padding:20px;">
          <h2 style="margin:0 0 12px;color:#0f172a;">New Contact Us Message — ${escape(config.CLUB_NAME)}</h2>
          ${recipientLabel ? `<p style="margin:0 0 6px;color:#475569;"><strong>Department:</strong> ${escape(recipientLabel)}</p>` : ""}
          <p style="margin:0 0 6px;color:#475569;"><strong>From:</strong> ${escape(name)} (&lt;${escape(email)}&gt;)</p>
          <p style="margin:0 0 16px;color:#475569;"><strong>Subject:</strong> ${escape(subject)}</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px;white-space:pre-wrap;line-height:1.6;color:#1e293b;">${escape(message)}</div>
        </div>
      `,
        text: `Contact Us message for ${config.CLUB_NAME}${recipientLabel ? ` (${recipientLabel})` : ""}\nFrom: ${name} <${email}>\nSubject: ${subject}\n\n${message}`,
      });
    }

    return c.json(
      {
        ok: true,
        message: "Message sent! A board member will reply to your email soon.",
      },
      201,
    );
  });

  app.post("/api/v1/comms/announcements/test", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = TestAnnouncementEmailSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid test email payload", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    const bodyHtml = data.bodyHtml?.trim()
      ? sanitizeRichEmailHtml(data.bodyHtml.trim())
      : renderMarkdownToHtml(data.bodyMarkdown);

    const clubSettings = await getClubSettings(db);
    const rendered = renderAnnouncementEmail({
      clubName: config.CLUB_NAME,
      subject: `[Test] ${data.subject}`,
      bodyHtml,
      bodyMarkdown: data.bodyMarkdown,
      webArchiveUrl: `${config.APP_URL}/#announcements`,
      theme: clubSettings.emailTheme,
    });

    await deps.emailSender.send({
      to: actor.email,
      subject: `[Test] ${data.subject}`,
      html: rendered.html,
      text: rendered.text,
    });

    return c.json({ ok: true, sentTo: actor.email });
  });

  app.post("/api/v1/comms/announcements", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = CreateAnnouncementSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid announcement", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;

    let mailingListId: string | null = null;
    if (data.audienceType === "mailing_list") {
      if (!data.mailingListSlug) {
        return c.json({ error: "mailingListSlug is required for mailing_list audience" }, 400);
      }
      const [list] = await db
        .select()
        .from(mailingLists)
        .where(eq(mailingLists.slug, data.mailingListSlug))
        .limit(1);
      if (!list) return c.json({ error: "Mailing list not found" }, 404);
      mailingListId = list.id;
    }

    if (data.audienceType === "event_attendees" && !data.eventId) {
      return c.json({ error: "eventId is required for event_attendees audience" }, 400);
    }
    if (data.audienceType === "member_tier" && !data.memberTypeSlug) {
      return c.json({ error: "memberTypeSlug is required for member_tier audience" }, 400);
    }
    if (data.audienceType === "club_role" && !data.clubRoleSlug) {
      return c.json({ error: "clubRoleSlug is required for club_role audience" }, 400);
    }

    let scheduledDate: Date | null = null;
    if (data.scheduledFor) {
      scheduledDate = new Date(data.scheduledFor);
      if (Number.isNaN(scheduledDate.getTime())) {
        return c.json({ error: "Invalid scheduledFor datetime" }, 400);
      }
    }

    const initialStatus = scheduledDate ? "scheduled" : data.sendNow ? "sent" : "draft";
    const bodyHtml = data.bodyHtml?.trim()
      ? sanitizeRichEmailHtml(data.bodyHtml.trim())
      : renderMarkdownToHtml(data.bodyMarkdown);
    const [created] = await db
      .insert(announcements)
      .values({
        subject: data.subject,
        bodyMarkdown: data.bodyMarkdown,
        bodyHtml,
        audienceType: data.audienceType,
        mailingListId,
        eventId: data.eventId ?? null,
        eventActivityId: data.audienceType === "event_attendees" ? (data.eventActivityId ?? null) : null,
        memberTypeSlug: data.memberTypeSlug ?? null,
        clubRoleSlug: data.clubRoleSlug ?? null,
        expiringWithinDays:
          data.audienceType === "expiring_soon" ? (data.expiringWithinDays ?? 30) : null,
        status: initialStatus,
        scheduledFor: scheduledDate,
        isPublicArchive: data.isPublicArchive,
        includeUnsubscribed: data.includeUnsubscribed,
        sentBy: actor.userId,
      })
      .returning();

    if (initialStatus === "sent") {
      await queue.enqueueAnnouncement(created.id);
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action:
        initialStatus === "draft"
          ? "announcement.draft_saved"
          : initialStatus === "scheduled"
            ? "announcement.scheduled"
            : "announcement.created",
      targetType: "announcement",
      targetId: created.id,
      metadata: {
        subject: created.subject,
        audienceType: created.audienceType,
        includeUnsubscribed: created.includeUnsubscribed,
        status: initialStatus,
        ...(scheduledDate ? { scheduledFor: scheduledDate.toISOString() } : {}),
      },
    });

    const [refreshed] = await db
      .select()
      .from(announcements)
      .where(eq(announcements.id, created.id))
      .limit(1);

    return c.json({ announcement: refreshed ?? created }, 201);
  });

  app.patch("/api/v1/comms/announcements/:id", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [existing] = await db
      .select()
      .from(announcements)
      .where(eq(announcements.id, id))
      .limit(1);
    if (!existing) return c.json({ error: "Announcement not found" }, 404);
    if (existing.status === "sent") {
      return c.json({ error: "Sent announcements cannot be edited." }, 400);
    }

    const body = await readJsonBody(c);
    const parsed = UpdateAnnouncementSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid announcement update", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;

    const nextAudience = data.audienceType ?? existing.audienceType;
    let mailingListId = existing.mailingListId;
    if (data.mailingListSlug !== undefined) {
      if (!data.mailingListSlug) {
        mailingListId = null;
      } else {
        const [list] = await db
          .select()
          .from(mailingLists)
          .where(eq(mailingLists.slug, data.mailingListSlug))
          .limit(1);
        if (!list) return c.json({ error: "Mailing list not found" }, 404);
        mailingListId = list.id;
      }
    }

    const patch: Partial<typeof announcements.$inferInsert> = {};
    if (data.subject !== undefined) patch.subject = data.subject;
    if (data.bodyMarkdown !== undefined) patch.bodyMarkdown = data.bodyMarkdown;
    if (data.bodyHtml !== undefined) {
      patch.bodyHtml = data.bodyHtml?.trim()
        ? sanitizeRichEmailHtml(data.bodyHtml.trim())
        : renderMarkdownToHtml(data.bodyMarkdown ?? existing.bodyMarkdown);
    } else if (data.bodyMarkdown !== undefined) {
      patch.bodyHtml = renderMarkdownToHtml(data.bodyMarkdown);
    }
    if (data.audienceType !== undefined) patch.audienceType = data.audienceType;
    if (data.mailingListSlug !== undefined) patch.mailingListId = mailingListId;
    if (data.eventId !== undefined) patch.eventId = data.eventId;
    if (data.eventActivityId !== undefined) patch.eventActivityId = data.eventActivityId;
    if (data.memberTypeSlug !== undefined) patch.memberTypeSlug = data.memberTypeSlug;
    if (data.clubRoleSlug !== undefined) patch.clubRoleSlug = data.clubRoleSlug;
    if (data.expiringWithinDays !== undefined) patch.expiringWithinDays = data.expiringWithinDays;
    if (data.isPublicArchive !== undefined) patch.isPublicArchive = data.isPublicArchive;
    if (data.includeUnsubscribed !== undefined) patch.includeUnsubscribed = data.includeUnsubscribed;
    if (data.scheduledFor !== undefined) {
      if (data.scheduledFor === null) {
        patch.scheduledFor = null;
        patch.status = "draft";
      } else {
        const dt = new Date(data.scheduledFor);
        if (Number.isNaN(dt.getTime())) {
          return c.json({ error: "Invalid scheduledFor datetime" }, 400);
        }
        patch.scheduledFor = dt;
        patch.status = "scheduled";
      }
    }

    if (nextAudience === "event_attendees" && !(patch.eventId ?? existing.eventId)) {
      return c.json({ error: "eventId is required for event_attendees audience" }, 400);
    }
    if (nextAudience === "member_tier" && !(patch.memberTypeSlug ?? existing.memberTypeSlug)) {
      return c.json({ error: "memberTypeSlug is required for member_tier audience" }, 400);
    }
    if (nextAudience === "club_role" && !(patch.clubRoleSlug ?? existing.clubRoleSlug)) {
      return c.json({ error: "clubRoleSlug is required for club_role audience" }, 400);
    }

    const [updated] = await db
      .update(announcements)
      .set(patch)
      .where(eq(announcements.id, id))
      .returning();

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "announcement.updated",
      targetType: "announcement",
      targetId: id,
      metadata: { fields: Object.keys(patch), status: updated.status },
    });

    return c.json({ announcement: updated });
  });

  app.delete("/api/v1/comms/announcements/:id", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [existing] = await db
      .select()
      .from(announcements)
      .where(eq(announcements.id, id))
      .limit(1);
    if (!existing) return c.json({ error: "Announcement not found" }, 404);
    if (existing.status === "sent") {
      return c.json({ error: "Sent announcements cannot be deleted." }, 400);
    }

    await db.delete(announcements).where(eq(announcements.id, id));
    await logAudit(db, {
      actorUserId: actor.userId,
      action: "announcement.deleted",
      targetType: "announcement",
      targetId: id,
      metadata: { subject: existing.subject, previousStatus: existing.status },
    });

    return c.json({ ok: true });
  });

  app.post("/api/v1/comms/announcements/:id/send", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [existing] = await db
      .select()
      .from(announcements)
      .where(eq(announcements.id, id))
      .limit(1);
    if (!existing) return c.json({ error: "Announcement not found" }, 404);
    if (existing.status === "sent") {
      return c.json({ error: "This announcement has already been sent." }, 400);
    }

    await db
      .update(announcements)
      .set({ scheduledFor: null, status: "sent" })
      .where(eq(announcements.id, id));

    await queue.enqueueAnnouncement(id);

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "announcement.sent_from_draft",
      targetType: "announcement",
      targetId: id,
      metadata: { subject: existing.subject, previousStatus: existing.status },
    });

    const [refreshed] = await db
      .select()
      .from(announcements)
      .where(eq(announcements.id, id))
      .limit(1);

    return c.json({ ok: true, announcement: refreshed ?? existing });
  });

  app.post("/api/v1/admin/mailing-lists", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = CreateMailingListSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid mailing list", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;

    const [existing] = await db
      .select({ id: mailingLists.id })
      .from(mailingLists)
      .where(eq(mailingLists.slug, data.slug))
      .limit(1);
    if (existing) {
      return c.json({ error: `A mailing list with slug "${data.slug}" already exists.` }, 409);
    }

    const [created] = await db
      .insert(mailingLists)
      .values({
        slug: data.slug,
        name: data.name,
        description: data.description,
        defaultSubscribed: data.defaultSubscribed,
      })
      .returning();

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "mailing_list.created",
      targetType: "mailing_list",
      targetId: created.id,
      metadata: { slug: created.slug },
    });

    return c.json({ list: created }, 201);
  });

  app.patch("/api/v1/admin/mailing-lists/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const body = await readJsonBody(c);
    const parsed = UpdateMailingListSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid mailing list update", details: parsed.error.flatten() }, 400);
    }

    const patch: Record<string, unknown> = {};
    if (parsed.data.name !== undefined) patch.name = parsed.data.name;
    if (parsed.data.description !== undefined) patch.description = parsed.data.description;
    if (parsed.data.defaultSubscribed !== undefined) {
      patch.defaultSubscribed = parsed.data.defaultSubscribed;
    }

    const [updated] = await db
      .update(mailingLists)
      .set(patch)
      .where(eq(mailingLists.id, id))
      .returning();
    if (!updated) return c.json({ error: "Mailing list not found" }, 404);

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "mailing_list.updated",
      targetType: "mailing_list",
      targetId: id,
      metadata: patch,
    });

    return c.json({ list: updated });
  });

  app.delete("/api/v1/admin/mailing-lists/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [deleted] = await db.delete(mailingLists).where(eq(mailingLists.id, id)).returning();
    if (!deleted) return c.json({ error: "Mailing list not found" }, 404);

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "mailing_list.deleted",
      targetType: "mailing_list",
      targetId: id,
      metadata: { slug: deleted.slug },
    });

    return c.json({ ok: true });
  });

  // Live setup status for Cloudflare Email Routing & outbound Resend domain verification
  app.get("/api/v1/admin/email-routing/status", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const assignedRows = await db
      .select({ email: users.email })
      .from(clubRoleAssignments)
      .innerJoin(users, eq(users.id, clubRoleAssignments.userId))
      .where(isNull(users.deletedAt));

    const status = await getEmailRoutingSetupStatus({
      config,
      assignedEmails: assignedRows.map((r) => r.email),
    });

    return c.json(status);
  });

  // Trigger Cloudflare's one-time destination email verification link for a member
  app.post("/api/v1/admin/email-routing/verify-destination", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody<{ email?: string }>(c);
    const email = (body.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) {
      return c.json({ error: "A valid member email address is required." }, 400);
    }

    const res = await sendCloudflareDestinationVerification({ config, email });
    if (!res.ok) {
      return c.json({ error: res.error }, 400);
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "email_routing.verification_sent",
      targetType: "email_destination",
      targetId: email,
      metadata: { status: res.status },
    });

    return c.json({ ok: true, email, status: res.status });
  });

  // Email bounce webhook (flags undeliverable member emails automatically)
  app.post("/api/v1/comms/webhooks/bounce", async (c) => {
    if (config.EMAIL_WEBHOOK_SECRET) {
      const provided = c.req.header("x-webhook-secret");
      if (provided !== config.EMAIL_WEBHOOK_SECRET) {
        return c.json({ error: "Invalid webhook secret" }, 401);
      }
    }

    const body = await readJsonBody(c);
    const parsed = BounceWebhookSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid bounce payload" }, 400);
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

    return c.json({ ok: true, matchedUser: Boolean(updated) });
  });
}
