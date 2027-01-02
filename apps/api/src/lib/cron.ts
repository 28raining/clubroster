import { and, eq, gt, gte, inArray, isNotNull, isNull, lt, lte, or } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import {
  announcements,
  events,
  memberships,
  renewalReminderLogs,
  users,
} from "../db/schema.js";
import { renderAnnouncementEmail, renderMarkdownToHtml, type EmailSender } from "./email.js";
import { getClubSettings } from "./settings.js";
import type { SlackSender } from "./slack.js";
import { dispatchAnnouncement } from "../modules/comms/routes.js";
import { postEventToSlackChannels } from "../modules/events/routes.js";
import { expireStaleWaitlistOffers } from "./waitlist.js";
import { buildBackupStorageKey, createAndStoreBackup } from "./backup.js";
import type { BackupStorage } from "./backup-storage.js";

export interface ScheduledAutomationsResult {
  slackPosted: number;
  announcementsSent: number;
  renewalRemindersSent: number;
  waitlistOffersExpired: number;
  waitlistOffersSent: number;
  backupCreated: boolean;
  backupsPruned: number;
  errors: string[];
}

export async function runScheduledAutomations(deps: {
  db: Database;
  config: AppConfig;
  emailSender: EmailSender;
  slackSender: SlackSender;
  backupStorage?: BackupStorage;
  appVersion?: string;
  now?: Date;
}): Promise<ScheduledAutomationsResult> {
  const { db, config, emailSender, slackSender } = deps;
  const now = deps.now ?? new Date();
  const nowMs = now.getTime();
  let slackPosted = 0;
  let announcementsSent = 0;
  let renewalRemindersSent = 0;
  let waitlistOffersExpired = 0;
  let waitlistOffersSent = 0;
  let backupCreated = false;
  let backupsPruned = 0;
  const errors: string[] = [];

  // 1. Automated Event Slack Auto-Posting (X hours before start)
  try {
    const upcomingEvents = await db
      .select()
      .from(events)
      .where(
        and(
          isNull(events.canceledAt),
          isNotNull(events.slackAutoPostHoursBefore),
          isNull(events.slackPostedAt),
          gt(events.startsAt, now),
        ),
      );

    for (const ev of upcomingEvents) {
      const hoursBefore = ev.slackAutoPostHoursBefore;
      if (hoursBefore == null || hoursBefore <= 0) continue;
      const triggerAtMs = ev.startsAt.getTime() - hoursBefore * 3_600_000;
      if (triggerAtMs <= nowMs) {
        const res = await postEventToSlackChannels(
          { db, config, slackSender },
          { ev, automated: true },
        );
        if (res.posted) {
          slackPosted += 1;
        } else if (res.error) {
          errors.push(`Slack auto-post (${ev.title}): ${res.error}`);
        }
      }
    }
  } catch (err) {
    errors.push(`Slack auto-post failed: ${(err as Error).message}`);
  }

  // 2. Scheduled Club Emails
  try {
    const dueAnnouncements = await db
      .select({ id: announcements.id, subject: announcements.subject })
      .from(announcements)
      .where(and(eq(announcements.status, "scheduled"), lte(announcements.scheduledFor, now)));

    for (const ann of dueAnnouncements) {
      try {
        await dispatchAnnouncement({ db, config, emailSender }, ann.id);
        announcementsSent += 1;
      } catch (err) {
        errors.push(`Scheduled email (${ann.subject}): ${(err as Error).message}`);
      }
    }
  } catch (err) {
    errors.push(`Scheduled emails failed: ${(err as Error).message}`);
  }

  // 3. Automated Membership Renewal Reminders
  try {
    const settings = await getClubSettings(db);
    const rr = settings.renewalReminders;
    if (rr.enabled) {
      const sortedDays = Array.from(new Set(rr.daysBefore))
        .filter((d) => Number.isFinite(d) && d >= 1 && d <= 180)
        .sort((a, b) => a - b); // ascending: most urgent milestone first

      const maxDays = sortedDays.length > 0 ? sortedDays[sortedDays.length - 1] : 0;
      const maxWindowEnd = new Date(nowMs + maxDays * 86_400_000);
      const postExpiryLookback = new Date(nowMs - 14 * 86_400_000);

      const candidateRows = await db
        .select({
          userId: users.id,
          email: users.email,
          firstName: users.firstName,
          status: memberships.status,
          expiresAt: memberships.expiresAt,
        })
        .from(users)
        .innerJoin(memberships, eq(memberships.userId, users.id))
        .where(
          and(
            isNull(users.deletedAt),
            eq(users.emailBounced, false),
            isNotNull(memberships.expiresAt),
            or(
              and(
                eq(memberships.status, "active"),
                gt(memberships.expiresAt, now),
                lte(memberships.expiresAt, maxWindowEnd),
              ),
              rr.sendPostExpiry
                ? and(
                    or(eq(memberships.status, "active"), eq(memberships.status, "expired")),
                    lt(memberships.expiresAt, now),
                    gte(memberships.expiresAt, postExpiryLookback),
                  )
                : eq(memberships.status, "__never__"),
            ),
          ),
        );

      if (candidateRows.length > 0) {
        const candidateIds = candidateRows.map((c) => c.userId);
        const existingLogs: Array<{ userId: string; expiresAt: Date; milestone: string }> = [];
        for (let i = 0; i < candidateIds.length; i += 80) {
          const chunk = candidateIds.slice(i, i + 80);
          const rows = await db
            .select({
              userId: renewalReminderLogs.userId,
              expiresAt: renewalReminderLogs.expiresAt,
              milestone: renewalReminderLogs.milestone,
            })
            .from(renewalReminderLogs)
            .where(inArray(renewalReminderLogs.userId, chunk));
          existingLogs.push(...rows);
        }

        const sentKeySet = new Set(
          existingLogs.map((l) => `${l.userId}:${l.expiresAt.getTime()}:${l.milestone}`),
        );
        const joinUrl = `${config.APP_URL.replace(/\/$/, "")}/join.html`;

        for (const member of candidateRows) {
          if (!member.expiresAt) continue;
          const expMs = member.expiresAt.getTime();
          const expDateStr = member.expiresAt.toLocaleDateString("en-US", {
            month: "long",
            day: "numeric",
            year: "numeric",
          });

          let chosenMilestone: string | null = null;
          let subject = "";
          let bodyMarkdown = "";

          if (expMs < nowMs) {
            if (rr.sendPostExpiry) {
              const key = `${member.userId}:${expMs}:after_1d`;
              if (!sentKeySet.has(key)) {
                chosenMilestone = "after_1d";
                subject = `Your ${config.CLUB_NAME} membership has expired`;
                bodyMarkdown = `Hi ${member.firstName},\n\nYour **${config.CLUB_NAME}** membership expired on **${expDateStr}**.\n\nRenew online anytime to keep your access to club sessions, member directory, and club perks:\n\n[Renew Your Membership](${joinUrl})\n\nWe hope to see you back soon!`;
              }
            }
          } else {
            const daysRemaining = Math.max(1, Math.ceil((expMs - nowMs) / 86_400_000));
            for (const days of sortedDays) {
              if (daysRemaining <= days) {
                const milestone = `before_${days}d`;
                const key = `${member.userId}:${expMs}:${milestone}`;
                if (!sentKeySet.has(key)) {
                  chosenMilestone = milestone;
                  subject =
                    daysRemaining <= 7
                      ? `Reminder: Your ${config.CLUB_NAME} membership expires in ${daysRemaining} day${daysRemaining === 1 ? "" : "s"}`
                      : `Time to renew your ${config.CLUB_NAME} membership`;
                  bodyMarkdown = `Hi ${member.firstName},\n\nYour **${config.CLUB_NAME}** membership is set to expire on **${expDateStr}** (${daysRemaining} day${daysRemaining === 1 ? "" : "s"} remaining).\n\nRenew in under a minute to avoid any interruption in access to club sessions and member perks:\n\n[Renew Your Membership](${joinUrl})`;
                }
                break; // only evaluate the most urgent matching milestone on this run
              }
            }
          }

          if (!chosenMilestone) continue;

          const bodyHtml = renderMarkdownToHtml(bodyMarkdown);
          const rendered = renderAnnouncementEmail({
            clubName: config.CLUB_NAME,
            subject,
            bodyHtml,
            bodyMarkdown,
            theme: settings.emailTheme,
          });

          try {
            await emailSender.send({
              to: member.email,
              subject,
              html: rendered.html,
              text: rendered.text,
            });
            await db
              .insert(renewalReminderLogs)
              .values({
                userId: member.userId,
                expiresAt: member.expiresAt,
                milestone: chosenMilestone,
                sentAt: now,
              })
              .onConflictDoNothing();
            sentKeySet.add(`${member.userId}:${expMs}:${chosenMilestone}`);
            renewalRemindersSent += 1;
          } catch (err) {
            errors.push(`Renewal reminder (${member.email}): ${(err as Error).message}`);
          }
        }
      }
    }
  } catch (err) {
    errors.push(`Renewal reminders failed: ${(err as Error).message}`);
  }

  // 4. Expire 24-hour waitlist offers & cascade spots to the next person in line
  try {
    const wl = await expireStaleWaitlistOffers({ db, config, emailSender, now });
    waitlistOffersExpired = wl.expiredCount;
    waitlistOffersSent = wl.offeredCount;
  } catch (err) {
    errors.push(`Waitlist offer expiration failed: ${(err as Error).message}`);
  }

  // 5. Daily automated portable backup (once per UTC day when R2 / S3 / local storage is configured)
  if (deps.backupStorage?.configured) {
    try {
      const todayKey = buildBackupStorageKey("daily", now);
      const existingToday = await deps.backupStorage.get(todayKey);
      if (!existingToday) {
        const res = await createAndStoreBackup({
          db,
          config,
          appVersion: deps.appVersion ?? "0.6.0",
          storage: deps.backupStorage,
          kind: "daily",
          now,
        });
        backupCreated = true;
        backupsPruned = res.pruned;
      }
    } catch (err) {
      errors.push(`Daily backup failed: ${(err as Error).message}`);
    }
  }

  return {
    slackPosted,
    announcementsSent,
    renewalRemindersSent,
    waitlistOffersExpired,
    waitlistOffersSent,
    backupCreated,
    backupsPruned,
    errors,
  };
}
