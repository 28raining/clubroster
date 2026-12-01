import fs from "node:fs";
import path from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import fastifyStatic from "@fastify/static";
import fastifySwagger from "@fastify/swagger";
import fastifySwaggerUi from "@fastify/swagger-ui";
import type { AppConfig } from "./config.js";
import { createDb } from "./db/index.js";
import { resolveAuthActor } from "./lib/auth-context.js";
import { createEmailSender, type EmailSender } from "./lib/email.js";
import { createBillingProvider, type BillingProvider } from "./lib/stripe.js";
import { createQueueRuntime, type QueueRuntime } from "./lib/queue.js";
import { registerAuthRoutes } from "./modules/auth/routes.js";
import { registerMemberRoutes } from "./modules/members/routes.js";
import { registerEventRoutes } from "./modules/events/routes.js";
import { registerBillingRoutes } from "./modules/billing/routes.js";
import { registerCommsRoutes } from "./modules/comms/routes.js";
import { registerDevInboxRoutes } from "./modules/dev-inbox.js";

export interface BuiltApp {
  app: FastifyInstance;
  emailSender: EmailSender;
  queue: QueueRuntime;
  close: () => Promise<void>;
}

export async function buildApp(
  config: AppConfig,
  overrides?: {
    emailSender?: EmailSender;
    billing?: BillingProvider;
  },
): Promise<BuiltApp> {
  const { pool, db } = createDb(config.DATABASE_URL);
  const emailSender = overrides?.emailSender ?? createEmailSender(config);
  const billing = overrides?.billing ?? createBillingProvider(config);
  const queue = createQueueRuntime({ db, config, emailSender });

  const app = Fastify({
    logger: config.NODE_ENV === "development",
  });

  // Preserve raw Buffer for Stripe webhook signature verification
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    (req as unknown as { rawBody?: Buffer }).rawBody = body as Buffer;
    if (!body || body.length === 0) {
      return done(null, {});
    }
    try {
      done(null, JSON.parse(body.toString("utf8")));
    } catch (err) {
      done(err as Error, undefined);
    }
  });

  await app.register(fastifyCookie, { secret: config.SESSION_SECRET });
  await app.register(fastifyCors, {
    origin: true,
    credentials: true,
  });

  await app.register(fastifySwagger, {
    openapi: {
      openapi: "3.1.0",
      info: {
        title: "ClubRoster API",
        description:
          "Open-source, self-hosted club management API for custom HTML sites, AI agents, and native mobile apps.",
        version: "0.1.0",
      },
      servers: [{ url: config.APP_URL }],
      components: {
        securitySchemes: {
          cookieAuth: { type: "apiKey", in: "cookie", name: "cr_session" },
          bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
          apiKeyAuth: { type: "apiKey", in: "header", name: "X-API-Key" },
        },
      },
    },
  });

  await app.register(fastifySwaggerUi, {
    routePrefix: "/api/docs",
  });

  app.decorateRequest("actor", null);
  app.addHook("preHandler", async (req, reply) => {
    if (req.url.startsWith("/api/v1/")) {
      req.actor = await resolveAuthActor(req, reply, db, config);
    }
  });

  // Public health & club info endpoints
  app.get(
    "/api/v1/health",
    { schema: { tags: ["system"], summary: "Health check" } },
    async () => ({
      ok: true,
      service: "clubroster-api",
      clubName: config.CLUB_NAME,
      stripeMode: billing.isLiveStripe() ? "live" : "mock",
    }),
  );

  app.get(
    "/api/v1/club",
    { schema: { tags: ["system"], summary: "Public club metadata" } },
    async () => ({
      name: config.CLUB_NAME,
      shortName: config.CLUB_SHORT_NAME,
      domain: config.CLUB_DOMAIN,
      appUrl: config.APP_URL,
      calendarIcsUrl: `${config.APP_URL}/api/v1/events/calendar.ics`,
    }),
  );

  app.get("/api/openapi.json", async () => app.swagger());

  // Register modular domain services
  registerAuthRoutes(app, { db, config, emailSender });
  registerMemberRoutes(app, { db });
  registerEventRoutes(app, { db, config, emailSender, billing });
  registerBillingRoutes(app, { db, config, billing, emailSender });
  registerCommsRoutes(app, { db, config, emailSender, queue });
  registerDevInboxRoutes(app, { config, emailSender });

  // Serve browser SDK (/sdk/clubroster.js) if present
  const sdkDir = config.SDK_DIST_DIR
    ? path.resolve(process.cwd(), config.SDK_DIST_DIR)
    : path.resolve(process.cwd(), "../../packages/sdk/dist");
  if (fs.existsSync(sdkDir)) {
    await app.register(fastifyStatic, {
      root: sdkDir,
      prefix: "/sdk/",
      decorateReply: false,
    });
  }

  // Serve Admin & Coach Console SPA (/console, /admin, /coach) if built
  const consoleDir = config.CONSOLE_DIST_DIR
    ? path.resolve(process.cwd(), config.CONSOLE_DIST_DIR)
    : path.resolve(process.cwd(), "../console/dist");
  if (fs.existsSync(consoleDir)) {
    await app.register(fastifyStatic, {
      root: consoleDir,
      prefix: "/console/",
      decorateReply: false,
    });

    const consoleIndex = path.join(consoleDir, "index.html");
    const serveConsoleHtml = (_req: unknown, reply: { type: (t: string) => void; send: (b: Buffer) => void }) => {
      reply.type("text/html; charset=utf-8");
      return reply.send(fs.readFileSync(consoleIndex));
    };
    app.get("/admin", serveConsoleHtml);
    app.get("/admin/*", serveConsoleHtml);
    app.get("/coach", serveConsoleHtml);
    app.get("/coach/*", serveConsoleHtml);
  }

  // Optionally serve club static HTML site (The Demo Club in local dev)
  if (config.SERVE_DEMO_SITE) {
    const siteDir = config.STATIC_SITE_DIR
      ? path.resolve(process.cwd(), config.STATIC_SITE_DIR)
      : path.resolve(process.cwd(), "../../examples/demo-club");
    if (fs.existsSync(siteDir)) {
      await app.register(fastifyStatic, {
        root: siteDir,
        prefix: "/",
        decorateReply: false,
      });
    }
  }

  return {
    app,
    emailSender,
    queue,
    async close() {
      await queue.stop();
      await app.close();
      await pool.end();
    },
  };
}
