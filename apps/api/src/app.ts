import { Hono } from "hono";
import { cors } from "hono/cors";
import { ClubSettingsSchema } from "@clubroster/shared";
import type { AppConfig } from "./config.js";
import type { Database } from "./db/index.js";
import {
  readJsonBody,
  requireRole,
  resolveAuthActor,
  type AppEnv,
} from "./lib/auth-context.js";
import { getClubSettings, toPublicClubSettings, updateClubSettings } from "./lib/settings.js";

export const CLUBROSTER_VERSION = "0.3.0";
import { logAudit } from "./lib/audit.js";
import {
  createEmailSender,
  type CloudflareSendEmailBinding,
  type EmailSender,
  type SmtpSendFn,
} from "./lib/email.js";
import { createBillingProvider, type BillingProvider } from "./lib/stripe.js";
import { createQueueRuntime, type QueueRuntime } from "./lib/queue.js";
import { buildOpenApiSpec, OPENAPI_DOCS_HTML } from "./lib/openapi.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerMemberRoutes } from "./modules/members/routes.js";
import { registerEventRoutes } from "./modules/events/routes.js";
import { registerBillingRoutes } from "./modules/billing/routes.js";
import { registerCommsRoutes } from "./modules/comms/routes.js";
import { registerDevInboxRoutes } from "./modules/dev-inbox.js";

export interface BuiltApp {
  app: Hono<AppEnv>;
  emailSender: EmailSender;
  queue: QueueRuntime;
  close: () => Promise<void>;
}

export function createClubRosterApp(deps: {
  db: Database;
  config: AppConfig;
  emailSender?: EmailSender;
  billing?: BillingProvider;
  cfEmailBinding?: CloudflareSendEmailBinding;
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
      billingMode: billing.isLiveStripe() ? "stripe" : "mock",
      emailProvider: config.EMAIL_PROVIDER,
      demoMode: config.DEMO_MODE,
    }),
  );

  app.get("/api/v1/settings", async (c) => {
    const settings = await getClubSettings(db);
    return c.json({ settings: toPublicClubSettings(settings) });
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
      actorUserId: actor.viaApiKey ? null : actor.userId,
      action: "settings.updated",
      targetType: "settings",
      targetId: "site",
      metadata: settings as unknown as Record<string, unknown>,
    });

    return c.json({ ok: true, settings });
  });

  app.get("/api/openapi.json", (c) => c.json(buildOpenApiSpec(config)));
  app.get("/api/docs", (c) => c.html(OPENAPI_DOCS_HTML));

  registerAuthRoutes(app, { db, config, emailSender });
  registerMemberRoutes(app, { db });
  registerEventRoutes(app, { db, config, emailSender, billing });
  registerBillingRoutes(app, { db, config, billing, emailSender });
  registerCommsRoutes(app, { db, config, emailSender, queue });
  registerDevInboxRoutes(app, { db, config, emailSender });

  return {
    app,
    emailSender,
    queue,
    async close() {
      await queue.stop();
      await deps.onClose?.();
    },
  };
}
