import type {
  D1Database,
  ExecutionContext,
  ForwardableEmailMessage,
  ScheduledController,
} from "@cloudflare/workers-types";
import { loadConfig } from "./config.js";
import { createD1Db } from "./db/d1.js";
import { runMigrationsOnDb } from "./db/migrate.js";
import { ensureDemoSeeded, resetDemoClubOnDb } from "./seed.js";
import { CLUBROSTER_VERSION, createClubRosterApp } from "./app.js";
import { createEmailSender, type CloudflareSendEmailBinding } from "./lib/email.js";
import { createSlackSender } from "./lib/slack.js";
import { createBackupStorage, type R2BucketLike } from "./lib/backup-storage.js";
import { runScheduledAutomations } from "./lib/cron.js";
import { handleInboundEmail } from "./lib/inbound-email.js";
import { buildLlmsTxt } from "./lib/llms.js";
import { checkPageVisibility } from "./lib/page-visibility.js";

export interface AssetsBinding {
  fetch(input: Request | string): Promise<Response>;
}

export interface WorkerEnv {
  DB: D1Database;
  ASSETS?: AssetsBinding;
  SEND_EMAIL?: CloudflareSendEmailBinding;
  BACKUPS_BUCKET?: R2BucketLike;
  MEDIA_BUCKET?: R2BucketLike;
  [key: string]: unknown;
}

let bootPromise: Promise<void> | null = null;

/**
 * Fast 1-round-trip D1 schema/seed probe so cold Worker isolates skip the
 * 40-statement DDL migration loop whenever D1 is already migrated (and seeded in demo mode).
 */
async function probeSchemaReady(d1: D1Database, requireSeededUser: boolean): Promise<boolean> {
  try {
    const [uRes] = await d1.batch([
      d1.prepare("SELECT calendar_token, deleted_at FROM users LIMIT 1"),
      d1.prepare("SELECT available_from FROM member_types LIMIT 1"),
      d1.prepare("SELECT id FROM club_roles LIMIT 1"),
      d1.prepare("SELECT client_id FROM oauth_clients LIMIT 1"),
      d1.prepare("SELECT guest_waiver_file_name, require_event_waiver, slack_auto_post_hours_before, visibility, max_waitlist, images FROM events LIMIT 1"),
      d1.prepare("SELECT guest_waiver_accepted_at, waitlist_offer_token FROM event_registrations LIMIT 1"),
      d1.prepare("SELECT status, scheduled_for, member_type_slug FROM announcements LIMIT 1"),
      d1.prepare("SELECT id FROM renewal_reminder_logs LIMIT 1"),
      d1.prepare("SELECT id FROM media_assets LIMIT 1"),
    ]);
    if (requireSeededUser) {
      return Array.isArray(uRes?.results) && uRes.results.length > 0;
    }
    return true;
  } catch {
    return false;
  }
}

async function ensureBootstrapped(env: WorkerEnv, isDemo: boolean): Promise<void> {
  if (!bootPromise) {
    bootPromise = (async () => {
      const ready = await probeSchemaReady(env.DB, isDemo);
      if (ready) return;
      const db = createD1Db(env.DB);
      await (isDemo ? ensureDemoSeeded(db) : runMigrationsOnDb(db));
    })().catch((err) => {
      bootPromise = null;
      throw err;
    });
  }
  await bootPromise;
}

const STATIC_ASSET_EXT_RE =
  /\.(css|js|mjs|map|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf|json|xml|txt|pdf)$/i;

async function serveConsoleAsset(
  assets: AssetsBinding,
  reqUrl: string,
  initialRoute: "admin" | "coach",
): Promise<Response> {
  const indexUrl = new URL("/console/index.html", reqUrl);
  const res = await assets.fetch(indexUrl.toString());
  if (!res.ok) return res;
  const html = (await res.text()).replace(
    "</head>",
    `<script>window.__CR_INITIAL_ROUTE__="${initialRoute}";</script></head>`,
  );
  return new Response(html, {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: WorkerEnv, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;

    // 0. Serve /llms.txt immediately with ZERO D1 calls (before static *.txt asset shortcut)
    if (request.method === "GET" && pathname === "/llms.txt") {
      const config = loadConfig({
        NODE_ENV: "production",
        APP_URL: url.origin,
        ...env,
      });
      return new Response(buildLlmsTxt(config, CLUBROSTER_VERSION), {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "public, max-age=300",
        },
      });
    }

    // 1. Serve Console shells & non-HTML static assets immediately with ZERO D1 calls
    if (env.ASSETS) {
      if (pathname === "/admin" || pathname.startsWith("/admin/")) {
        return serveConsoleAsset(env.ASSETS, request.url, "admin");
      }
      if (pathname === "/coach" || pathname.startsWith("/coach/")) {
        return serveConsoleAsset(env.ASSETS, request.url, "coach");
      }
      if (
        !pathname.startsWith("/api/") &&
        !pathname.startsWith("/oauth/") &&
        !pathname.startsWith("/.well-known/") &&
        pathname !== "/dev-inbox" &&
        pathname !== "/mcp" &&
        pathname !== "/llms.txt" &&
        (pathname.startsWith("/sdk/") ||
          pathname.startsWith("/console/") ||
          STATIC_ASSET_EXT_RE.test(pathname))
      ) {
        return env.ASSETS.fetch(request);
      }
    }

    const reqOrigin = url.origin;
    const config = loadConfig({
      NODE_ENV: "production",
      APP_URL: reqOrigin,
      ...env,
    });

    // 2. Signed-out GET /api/v1/auth/me needs ZERO D1 queries — skip bootstrap completely
    const isUnauthMeCheck =
      request.method === "GET" &&
      pathname === "/api/v1/auth/me" &&
      !request.headers.get("cookie")?.includes("cr_session=") &&
      !request.headers.get("authorization");

    if (!isUnauthMeCheck) {
      await ensureBootstrapped(env, config.DEMO_MODE || config.AUTO_SEED);
    }

    const db = createD1Db(env.DB);

    // 3. Handle API routes, OpenAPI docs, OAuth 2.1, /mcp, and /dev-inbox via Hono
    if (
      pathname.startsWith("/api/") ||
      pathname.startsWith("/oauth/") ||
      pathname.startsWith("/.well-known/oauth-") ||
      pathname === "/dev-inbox" ||
      pathname === "/mcp"
    ) {
      const { app } = createClubRosterApp({
        db,
        config,
        cfEmailBinding: env.SEND_EMAIL,
        r2BackupBucket: env.BACKUPS_BUCKET,
        r2MediaBucket: env.MEDIA_BUCKET,
      });
      return app.fetch(request);
    }

    // 4. Enforce board-configured page-level visibility rules (30s isolate RAM cached)
    const gateResponse = await checkPageVisibility(request, db, config);
    if (gateResponse) {
      return gateResponse;
    }

    // 5. Serve static club HTML directly from Workers Static Assets
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    const { app } = createClubRosterApp({
      db,
      config,
      cfEmailBinding: env.SEND_EMAIL,
      r2BackupBucket: env.BACKUPS_BUCKET,
      r2MediaBucket: env.MEDIA_BUCKET,
    });
    return app.fetch(request);
  },

  async scheduled(controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext) {
    const config = loadConfig({ NODE_ENV: "production", ...env });
    ctx.waitUntil(
      (async () => {
        await ensureBootstrapped(env, config.DEMO_MODE || config.AUTO_SEED);
        const db = createD1Db(env.DB);
        if (config.DEMO_MODE && controller.cron === "0 8 * * *") {
          await resetDemoClubOnDb(db);
          return;
        }
        const emailSender = createEmailSender(config, {
          db,
          cfEmailBinding: env.SEND_EMAIL,
        });
        const slackSender = createSlackSender();
        const backupStorage = createBackupStorage(config, {
          r2Bucket: env.BACKUPS_BUCKET,
        });
        await runScheduledAutomations({
          db,
          config,
          emailSender,
          slackSender,
          backupStorage,
          appVersion: CLUBROSTER_VERSION,
        });
      })(),
    );
  },

  async email(message: ForwardableEmailMessage, env: WorkerEnv, _ctx: ExecutionContext) {
    const config = loadConfig({ NODE_ENV: "production", ...env });
    await ensureBootstrapped(env, config.DEMO_MODE || config.AUTO_SEED);
    const db = createD1Db(env.DB);
    await handleInboundEmail({ db, config, message });
  },
};
