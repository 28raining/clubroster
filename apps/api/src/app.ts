import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { ClubSettingsSchema } from "@clubroster/shared";
import type { AppConfig } from "./config.js";
import type { Database } from "./db/index.js";
import { clubRoleAssignments, clubRoles } from "./db/schema.js";
import {
  readJsonBody,
  requireRole,
  resolveAuthActor,
  type AppEnv,
} from "./lib/auth-context.js";
import { getClubSettings, toPublicClubSettings, updateClubSettings } from "./lib/settings.js";

export const CLUBROSTER_VERSION = "0.5.0";
import { logAudit } from "./lib/audit.js";
import {
  createEmailSender,
  type CloudflareSendEmailBinding,
  type EmailSender,
  type SmtpSendFn,
} from "./lib/email.js";
import { createBillingProvider, type BillingProvider } from "./lib/stripe.js";
import {
  buildTestSlackPayload,
  createSlackSender,
  resolveSlackTargetsForCategory,
  type SlackSender,
} from "./lib/slack.js";
import { createQueueRuntime, type QueueRuntime } from "./lib/queue.js";
import { runScheduledAutomations } from "./lib/cron.js";
import { normalizeClubDomain } from "./lib/inbound-email.js";
import { buildOpenApiDocsHtml, buildOpenApiSpec } from "./lib/openapi.js";
import { buildLlmsTxt } from "./lib/llms.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerMemberRoutes } from "./modules/members/routes.js";
import { registerEventRoutes } from "./modules/events/routes.js";
import { registerBillingRoutes } from "./modules/billing/routes.js";
import { registerCommsRoutes } from "./modules/comms/routes.js";
import { registerDevInboxRoutes } from "./modules/dev-inbox.js";
import { registerUsageRoutes } from "./modules/usage.js";
import { registerMcpRoutes } from "./modules/mcp.js";
import { registerOAuthRoutes } from "./modules/oauth.js";
import { registerBackupRoutes } from "./modules/backups.js";
import { registerAnalyticsRoutes } from "./modules/analytics.js";
import { registerMediaRoutes } from "./modules/media.js";
import {
  createBackupStorage,
  type BackupStorage,
  type R2BucketLike,
} from "./lib/backup-storage.js";
import { createMediaStorage, type MediaStorage } from "./lib/media-storage.js";
import type { GitHubOidcJwk } from "./lib/github-oidc.js";

export interface BuiltApp {
  app: Hono<AppEnv>;
  emailSender: EmailSender;
  backupStorage: BackupStorage;
  mediaStorage: MediaStorage;
  queue: QueueRuntime;
  close: () => Promise<void>;
}

export function createClubRosterApp(deps: {
  db: Database;
  config: AppConfig;
  emailSender?: EmailSender;
  billing?: BillingProvider;
  slackSender?: SlackSender;
  cfEmailBinding?: CloudflareSendEmailBinding;
  r2BackupBucket?: R2BucketLike;
  r2MediaBucket?: R2BucketLike;
  backupStorage?: BackupStorage;
  mediaStorage?: MediaStorage;
  githubOidcJwks?: GitHubOidcJwk[];
  smtpSend?: SmtpSendFn;
  onClose?: () => Promise<void> | void;
}): BuiltApp {
  const { db, config } = deps;
  const emailSender =
    deps.emailSender ??
    createEmailSender(config, {
      db,
      cfEmailBinding: deps.cfEmailBinding,
      smtpSend: deps.smtpSend,
    });
  const billing = deps.billing ?? createBillingProvider(config);
  const slackSender = deps.slackSender ?? createSlackSender();
  const backupStorage =
    deps.backupStorage ?? createBackupStorage(config, { r2Bucket: deps.r2BackupBucket });
  const mediaStorage =
    deps.mediaStorage ??
    createMediaStorage(config, {
      r2MediaBucket: deps.r2MediaBucket,
      r2FallbackBucket: deps.r2BackupBucket,
    });
  const queue = createQueueRuntime({ db, config, emailSender });

  const app = new Hono<AppEnv>();

  app.use(
    "/api/*",
    cors({
      origin: (origin) => origin || "*",
      credentials: true,
    }),
  );

  // Resolve authenticated actor on every API request
  app.use("/api/*", async (c, next) => {
    const actor = await resolveAuthActor(c, db, config);
    c.set("actor", actor);
    await next();
  });

  app.get("/api/v1/health", (c) =>
    c.json({
      ok: true,
      service: "clubroster-api",
      version: CLUBROSTER_VERSION,
      clubName: config.CLUB_NAME,
      clubDomain: normalizeClubDomain(config.CLUB_DOMAIN),
      billingMode: billing.isLiveStripe() ? "stripe" : "mock",
      emailProvider: config.EMAIL_PROVIDER,
      demoMode: config.DEMO_MODE,
    }),
  );

  app.get("/api/v1/settings", async (c) => {
    const actor = c.get("actor");
    const includeMemberCommunityLinks = Boolean(
      actor &&
        (actor.role === "admin" ||
          actor.role === "coach" ||
          actor.membershipStatus === "active"),
    );
    const settings = await getClubSettings(db, {
      cacheKey: config.NODE_ENV === "production" ? config.CLUB_DOMAIN : undefined,
      ttlMs: config.NODE_ENV === "production" ? 30_000 : 0,
    });
    const publicSettings = toPublicClubSettings(settings, { includeMemberCommunityLinks });

    // Automatically include assigned Club Roles marked showInContact=true in <cr-contact> dropdown
    const contactRoles = await db
      .select({
        slug: clubRoles.slug,
        title: clubRoles.title,
      })
      .from(clubRoles)
      .innerJoin(clubRoleAssignments, eq(clubRoleAssignments.roleId, clubRoles.id))
      .where(eq(clubRoles.showInContact, true))
      .orderBy(asc(clubRoles.sortOrder), asc(clubRoles.title));

    const seen = new Set(publicSettings.contactRecipients.map((r) => r.id));
    for (const cr of contactRoles) {
      const id = `role:${cr.slug}`;
      if (!seen.has(id)) {
        seen.add(id);
        publicSettings.contactRecipients.push({ id, label: cr.title });
      }
    }

    return c.json({ settings: publicSettings });
  });

  app.get("/api/v1/admin/settings", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const settings = await getClubSettings(db);
    return c.json({ settings });
  });

  app.patch("/api/v1/admin/settings", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = ClubSettingsSchema.partial().safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid settings payload", details: parsed.error.flatten() }, 400);
    }

    const settings = await updateClubSettings(db, parsed.data);
    await logAudit(db, {
      actorUserId: actor.userId,
      action: "settings.updated",
      targetType: "settings",
      targetId: "site",
      metadata: {
        ...settings,
        slackWebhooks: settings.slackWebhooks.map(({ id, label, categories }) => ({
          id,
          label,
          categories,
        })),
        memberCommunityLinks: {
          slackEnabled: settings.memberCommunityLinks.slackEnabled,
          hasSlackInviteUrl: Boolean(settings.memberCommunityLinks.slackInviteUrl),
          stravaEnabled: settings.memberCommunityLinks.stravaEnabled,
          stravaClubUrl: settings.memberCommunityLinks.stravaClubUrl,
        },
      },
    });

    return c.json({ ok: true, settings });
  });

  app.post("/api/v1/admin/slack/test", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const body = await readJsonBody<{ slackTargetId?: string }>(c);
    const settings = await getClubSettings(db);
    const targets = resolveSlackTargetsForCategory(
      settings,
      config,
      "",
      body.slackTargetId?.trim() || undefined,
    );

    if (targets.length === 0) {
      return c.json(
        { error: "No Slack webhook configured. Add one in Site Settings first." },
        400,
      );
    }

    const target = targets[0];
    const result = await slackSender.send(
      target.webhookUrl,
      buildTestSlackPayload(config.CLUB_NAME, config.APP_URL, target.label),
    );
    if (!result.ok) {
      return c.json({ error: result.error ?? "Failed to post test message to Slack" }, 502);
    }

    return c.json({ ok: true, channelLabel: target.label });
  });

  app.post("/api/v1/admin/cron/run", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const result = await runScheduledAutomations({
      db,
      config,
      emailSender,
      slackSender,
      backupStorage,
      appVersion: CLUBROSTER_VERSION,
    });

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "cron.manual_run",
      targetType: "system",
      targetId: "cron",
      metadata: {
        slackPosted: result.slackPosted,
        announcementsSent: result.announcementsSent,
        renewalRemindersSent: result.renewalRemindersSent,
        backupCreated: result.backupCreated,
        backupsPruned: result.backupsPruned,
        errorCount: result.errors.length,
      },
    });

    return c.json({ ok: true, ...result });
  });

  app.get("/llms.txt", (c) =>
    c.text(buildLlmsTxt(config, CLUBROSTER_VERSION), 200, {
      "Content-Type": "text/plain; charset=utf-8",
    }),
  );
  app.get("/api/openapi.json", (c) => c.json(buildOpenApiSpec(config, CLUBROSTER_VERSION)));
  app.get("/api/docs", (c) => c.html(buildOpenApiDocsHtml(config)));

  registerAuthRoutes(app, { db, config, emailSender });
  registerMemberRoutes(app, { db });
  registerEventRoutes(app, { db, config, emailSender, billing, slackSender });
  registerBillingRoutes(app, { db, config, billing, emailSender });
  registerCommsRoutes(app, { db, config, emailSender, queue });
  registerDevInboxRoutes(app, { db, config, emailSender });
  registerUsageRoutes(app, { db, config });
  registerAnalyticsRoutes(app, { db });
  registerMediaRoutes(app, { db, config, storage: mediaStorage });
  registerBackupRoutes(app, {
    db,
    config,
    appVersion: CLUBROSTER_VERSION,
    storage: backupStorage,
    githubOidcJwks: deps.githubOidcJwks,
  });
  registerOAuthRoutes(app, { db, config });
  registerMcpRoutes(app, { db, config, version: CLUBROSTER_VERSION });

  return {
    app,
    emailSender,
    backupStorage,
    mediaStorage,
    queue,
    async close() {
      await queue.stop();
      await deps.onClose?.();
    },
  };
}
