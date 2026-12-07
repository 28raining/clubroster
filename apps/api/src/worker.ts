import type { D1Database, ExecutionContext, ScheduledController } from "@cloudflare/workers-types";
import { loadConfig } from "./config.js";
import { createD1Db } from "./db/d1.js";
import { runMigrationsOnDb } from "./db/migrate.js";
import { ensureDemoSeeded, resetDemoClubOnDb } from "./seed.js";
import { createClubRosterApp } from "./app.js";
import type { CloudflareSendEmailBinding } from "./lib/email.js";
import { checkPageVisibility } from "./lib/page-visibility.js";

export interface AssetsBinding {
  fetch(input: Request | string): Promise<Response>;
}

export interface WorkerEnv {
  DB: D1Database;
  ASSETS?: AssetsBinding;
  SEND_EMAIL?: CloudflareSendEmailBinding;
  [key: string]: unknown;
}

let bootPromise: Promise<void> | null = null;

async function ensureBootstrapped(env: WorkerEnv, isDemo: boolean): Promise<void> {
  if (!bootPromise) {
    const db = createD1Db(env.DB);
    bootPromise = (isDemo ? ensureDemoSeeded(db) : runMigrationsOnDb(db)).catch((err) => {
      bootPromise = null;
      throw err;
    });
  }
  await bootPromise;
}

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
    const reqOrigin = new URL(request.url).origin;
    const config = loadConfig({
      NODE_ENV: "production",
      APP_URL: reqOrigin,
      ...env,
    });

    await ensureBootstrapped(env, config.DEMO_MODE || config.AUTO_SEED);

    const db = createD1Db(env.DB);
    const { app } = createClubRosterApp({
      db,
      config,
      cfEmailBinding: env.SEND_EMAIL,
    });

    const pathname = new URL(request.url).pathname;

    if (env.ASSETS) {
      if (pathname === "/admin" || pathname.startsWith("/admin/")) {
        return serveConsoleAsset(env.ASSETS, request.url, "admin");
      }
      if (pathname === "/coach" || pathname.startsWith("/coach/")) {
        return serveConsoleAsset(env.ASSETS, request.url, "coach");
      }
    }

    // Handle API routes, OpenAPI docs, and /dev-inbox via Hono
    if (
      pathname.startsWith("/api/") ||
      pathname === "/dev-inbox"
    ) {
      return app.fetch(request);
    }

    // Enforce board-configured page-level visibility rules before serving static HTML pages
    const gateResponse = await checkPageVisibility(request, db, config);
    if (gateResponse) {
      return gateResponse;
    }

    // Serve static club site, /sdk/clubroster.js, and /console/* directly from Workers Static Assets
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return app.fetch(request);
  },

  async scheduled(_controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext) {
    const config = loadConfig({ NODE_ENV: "production", ...env });
    if (config.DEMO_MODE) {
      const db = createD1Db(env.DB);
      ctx.waitUntil(resetDemoClubOnDb(db));
    }
  },
};
