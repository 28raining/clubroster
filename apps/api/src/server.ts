import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Hono } from "hono";
import { loadConfig, type AppConfig } from "./config.js";
import { createNodeDb } from "./db/node.js";
import { runMigrationsOnDb } from "./db/migrate.js";
import { ensureDemoSeeded } from "./seed.js";
import { createClubRosterApp } from "./app.js";
import { createNodeSmtpSender } from "./lib/email-smtp.js";
import { createBackupStorage } from "./lib/backup-storage.js";
import { createNodeLocalBackupStorage } from "./lib/backup-storage-node.js";
import { createMediaStorage } from "./lib/media-storage.js";
import { createNodeLocalMediaStorage } from "./lib/media-storage-node.js";
import type { AppEnv } from "./lib/auth-context.js";
import type { Database } from "./db/index.js";
import { checkPageVisibility } from "./lib/page-visibility.js";

function toRelativeRoot(absDir: string): string {
  const rel = path.relative(process.cwd(), absDir);
  return rel || ".";
}

export function mountNodeStaticRoutes(app: Hono<AppEnv>, config: AppConfig, db?: Database): void {
  const sdkDir = config.SDK_DIST_DIR
    ? path.resolve(process.cwd(), config.SDK_DIST_DIR)
    : path.resolve(process.cwd(), "../../packages/sdk/dist");
  if (fs.existsSync(sdkDir)) {
    app.use(
      "/sdk/*",
      serveStatic({
        root: toRelativeRoot(sdkDir),
        rewriteRequestPath: (p) => p.replace(/^\/sdk/, ""),
      }),
    );
  }

  const consoleDir = config.CONSOLE_DIST_DIR
    ? path.resolve(process.cwd(), config.CONSOLE_DIST_DIR)
    : path.resolve(process.cwd(), "../console/dist");
  if (fs.existsSync(consoleDir)) {
    app.use(
      "/console/*",
      serveStatic({
        root: toRelativeRoot(consoleDir),
        rewriteRequestPath: (p) => p.replace(/^\/console/, ""),
      }),
    );

    const consoleIndex = path.join(consoleDir, "index.html");
    const serveConsoleHtml = (initialRoute: "admin" | "coach") => () => {
      const html = fs
        .readFileSync(consoleIndex, "utf8")
        .replace("</head>", `<script>window.__CR_INITIAL_ROUTE__="${initialRoute}";</script></head>`);
      return new Response(html, {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    };

    app.get("/admin", serveConsoleHtml("admin"));
    app.get("/admin/*", serveConsoleHtml("admin"));
    app.get("/coach", serveConsoleHtml("coach"));
    app.get("/coach/*", serveConsoleHtml("coach"));
  }

  if (config.SERVE_DEMO_SITE) {
    const siteDir = config.STATIC_SITE_DIR
      ? path.resolve(process.cwd(), config.STATIC_SITE_DIR)
      : path.resolve(process.cwd(), "../../examples/demo-club");
    if (fs.existsSync(siteDir)) {
      if (db) {
        app.use("/*", async (c, next) => {
          const gate = await checkPageVisibility(c.req.raw, db, config);
          if (gate) return gate;
          await next();
        });
      }
      app.use(
        "/*",
        serveStatic({
          root: toRelativeRoot(siteDir),
        }),
      );
    }
  }
}

async function main() {
  const config = loadConfig();
  const { client, db } = createNodeDb(config.DATABASE_URL);
  await runMigrationsOnDb(db);
  if (config.AUTO_SEED || config.DEMO_MODE) {
    await ensureDemoSeeded(db);
  }

  const smtpSend = createNodeSmtpSender(config);
  const localBackupStorage = createNodeLocalBackupStorage(config.BACKUP_LOCAL_DIR || "./backups");
  const backupStorage = createBackupStorage(config, { localStorage: localBackupStorage });
  const localMediaStorage = createNodeLocalMediaStorage(config.MEDIA_LOCAL_DIR || "./media");
  const mediaStorage = createMediaStorage(config, { localStorage: localMediaStorage });
  const built = createClubRosterApp({
    db,
    config,
    smtpSend,
    backupStorage,
    mediaStorage,
    onClose: () => {
      client.close();
    },
  });

  mountNodeStaticRoutes(built.app, config, db);
  await built.queue.start();

  const server = serve(
    {
      fetch: built.app.fetch,
      hostname: config.HOST,
      port: config.PORT,
    },
    (info) => {
      console.log(`ClubRoster API listening on http://${info.address}:${info.port}`);
      console.log(`OpenAPI docs available at ${config.APP_URL}/api/docs`);
    },
  );

  const shutdown = async () => {
    console.log("Shutting down ClubRoster API...");
    server.close();
    await built.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
