import type { Hono } from "hono";
import { getCookie } from "hono/cookie";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import {
  readJsonBody,
  requireRole,
  SESSION_COOKIE_NAME,
  type AppContext,
  type AppEnv,
} from "../lib/auth-context.js";
import { logAudit } from "../lib/audit.js";
import { sha256 } from "../lib/crypto.js";
import {
  buildBackupStorageKey,
  createAndStoreBackup,
  decodeBackupBytes,
  encodeBackupGzip,
  exportClubBackup,
  gunzipBytes,
  isGzippedBytes,
  restoreClubBackup,
  type ClubRosterBackupV1,
} from "../lib/backup.js";
import { isValidBackupKey, type BackupKind, type BackupStorage } from "../lib/backup-storage.js";
import {
  verifyGitHubBackupOidcToken,
  type GitHubOidcJwk,
  type VerifiedGitHubOidcClaims,
} from "../lib/github-oidc.js";

async function authorizeAdminOrGitHubOidc(
  c: AppContext,
  config: AppConfig,
  jwksOverride?: GitHubOidcJwk[],
): Promise<
  | { ok: true; source: "admin"; actorUserId: string }
  | { ok: true; source: "github_oidc"; claims: VerifiedGitHubOidcClaims }
  | { ok: false; error: Response }
> {
  const actor = c.get("actor");
  if (actor) {
    if (actor.role !== "admin") {
      return { ok: false, error: c.json({ error: "Requires role: admin" }, 403) };
    }
    return { ok: true, source: "admin", actorUserId: actor.userId };
  }

  const authHeader = c.req.header("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    const claims = await verifyGitHubBackupOidcToken(token, config, { jwksOverride });
    if (claims) {
      return { ok: true, source: "github_oidc", claims };
    }
  }

  return { ok: false, error: c.json({ error: "Authentication required" }, 401) };
}

export function registerBackupRoutes(
  app: Hono<AppEnv>,
  deps: {
    db: Database;
    config: AppConfig;
    appVersion: string;
    storage: BackupStorage;
    githubOidcJwks?: GitHubOidcJwk[];
  },
) {
  const { db, config, appVersion, storage, githubOidcJwks } = deps;

  async function ensureDemoBackupsSeeded(): Promise<void> {
    if (!config.DEMO_MODE || storage.provider !== "memory") return;
    const existing = await storage.list();
    if (existing.length > 0) return;

    const live = await exportClubBackup(db, config, appVersion);
    const now = Date.now();
    const dayMs = 86_400_000;

    // Seed 3 realistic historical daily backups (-1d, -2d, -3d) so visitors can
    // test the date dropdown, inspect/download differences, and test safe restore.
    const removableUserIds = live.tables.users
      .filter((u) => u.role === "member")
      .slice(-2)
      .map((u) => String(u.id));

    for (const daysAgo of [1, 2, 3]) {
      const snapDate = new Date(now - daysAgo * dayMs);
      snapDate.setUTCHours(8, 0, 0, 0);
      const dropIds = new Set(
        daysAgo === 1 ? [] : daysAgo === 2 ? removableUserIds.slice(0, 1) : removableUserIds,
      );
      const usersSlice =
        dropIds.size > 0
          ? live.tables.users.filter((u) => !dropIds.has(String(u.id)))
          : live.tables.users;
      const keepUserIds = new Set(usersSlice.map((u) => String(u.id)));
      const filterByUser = (rows: Array<Record<string, unknown>>, col = "userId") =>
        dropIds.size > 0
          ? rows.filter((r) => r[col] == null || keepUserIds.has(String(r[col])))
          : rows;

      const tables = {
        ...live.tables,
        users: usersSlice,
        memberships: filterByUser(live.tables.memberships),
        waiverAcceptances: filterByUser(live.tables.waiverAcceptances),
        passkeyCredentials: filterByUser(live.tables.passkeyCredentials),
        clubRoleAssignments: filterByUser(live.tables.clubRoleAssignments),
        mailingListSubscriptions: filterByUser(live.tables.mailingListSubscriptions),
        eventRegistrations: filterByUser(live.tables.eventRegistrations),
        emailDeliveries: filterByUser(live.tables.emailDeliveries),
        transactions: filterByUser(live.tables.transactions),
        renewalReminderLogs: filterByUser(live.tables.renewalReminderLogs),
      };
      const counts = { ...live.counts };
      for (const k of Object.keys(tables) as Array<keyof typeof tables>) {
        counts[k] = tables[k].length;
      }

      const snap: ClubRosterBackupV1 = {
        ...live,
        createdAt: snapDate.toISOString(),
        counts,
        tables,
      };
      const gz = await encodeBackupGzip(snap);
      const key = buildBackupStorageKey("daily", snapDate);
      await storage.put(key, gz, "application/gzip");
    }
  }

  // List stored backups (newest first) + storage configuration status
  app.get("/api/v1/admin/backups", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    try {
      await ensureDemoBackupsSeeded();
      const backups = storage.configured ? await storage.list() : [];
      return c.json({
        storageProvider: storage.provider,
        configured: storage.configured,
        retentionDays: config.BACKUP_RETENTION_DAYS,
        githubBackupRepo: config.GITHUB_BACKUP_REPO ?? null,
        backups,
      });
    } catch (err) {
      return c.json(
        {
          storageProvider: storage.provider,
          configured: storage.configured,
          retentionDays: config.BACKUP_RETENTION_DAYS,
          githubBackupRepo: config.GITHUB_BACKUP_REPO ?? null,
          backups: [],
          error: (err as Error).message,
        },
        502,
      );
    }
  });

  // Download a live portable snapshot of the current database (admin OR GitHub Actions OIDC)
  app.get("/api/v1/admin/backup", async (c) => {
    const auth = await authorizeAdminOrGitHubOidc(c, config, githubOidcJwks);
    if (!auth.ok) return auth.error;

    const format = c.req.query("format") === "gz" ? "gz" : "json";
    const backup = await exportClubBackup(db, config, appVersion);
    const day = backup.createdAt.slice(0, 10);

    await logAudit(db, {
      actorUserId: auth.source === "admin" ? auth.actorUserId : null,
      action: "backup.downloaded",
      targetType: "backup",
      targetId: `live-${day}`,
      metadata: {
        source: auth.source,
        format,
        counts: backup.counts,
        ...(auth.source === "github_oidc" ? { repository: auth.claims.repository } : {}),
      },
    });

    if (format === "gz") {
      const gz = await encodeBackupGzip(backup);
      const copy = new Uint8Array(gz.byteLength);
      copy.set(gz);
      return new Response(copy.buffer, {
        status: 200,
        headers: {
          "Content-Type": "application/gzip",
          "Content-Disposition": `attachment; filename="clubroster-backup-${day}.json.gz"`,
          "Cache-Control": "no-store",
        },
      });
    }

    return new Response(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="clubroster-backup-${day}.json"`,
        "Cache-Control": "no-store",
      },
    });
  });

  // Create and store a fresh backup snapshot right now (admin OR GitHub Actions OIDC)
  app.post("/api/v1/admin/backups", async (c) => {
    const auth = await authorizeAdminOrGitHubOidc(c, config, githubOidcJwks);
    if (!auth.ok) return auth.error;

    if (!storage.configured) {
      return c.json(
        {
          error:
            "No backup storage configured. Bind a Cloudflare R2 bucket (BACKUPS_BUCKET), configure BACKUP_S3_BUCKET, or download a live backup via GET /api/v1/admin/backup.",
        },
        400,
      );
    }

    const body = await readJsonBody<{ kind?: string }>(c);
    const kind: BackupKind = body.kind === "daily" ? "daily" : "manual";

    try {
      const result = await createAndStoreBackup({
        db,
        config,
        appVersion,
        storage,
        kind,
      });

      await logAudit(db, {
        actorUserId: auth.source === "admin" ? auth.actorUserId : null,
        action: "backup.created",
        targetType: "backup",
        targetId: result.meta.key,
        metadata: {
          source: auth.source,
          provider: storage.provider,
          kind,
          sizeBytes: result.meta.sizeBytes,
          counts: result.counts,
          pruned: result.pruned,
        },
      });

      return c.json(
        {
          ok: true,
          storageProvider: storage.provider,
          backup: result.meta,
          counts: result.counts,
          pruned: result.pruned,
        },
        201,
      );
    } catch (err) {
      return c.json({ error: `Failed to store backup: ${(err as Error).message}` }, 502);
    }
  });

  // Inspect a specific stored backup's metadata & table counts before restoring
  app.get("/api/v1/admin/backups/inspect", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const key = (c.req.query("key") ?? "").trim();
    if (!isValidBackupKey(key)) {
      return c.json({ error: "Invalid backup key" }, 400);
    }
    if (!storage.configured) {
      return c.json({ error: "Backup storage is not configured." }, 400);
    }
    await ensureDemoBackupsSeeded();

    const bytes = await storage.get(key);
    if (!bytes) {
      return c.json({ error: "Backup not found" }, 404);
    }

    try {
      const parsed = await decodeBackupBytes(bytes);
      return c.json({
        ok: true,
        key,
        sizeBytes: bytes.byteLength,
        createdAt: parsed.createdAt,
        clubName: parsed.clubName,
        clubDomain: parsed.clubDomain,
        appVersion: parsed.appVersion,
        counts: parsed.counts,
      });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 422);
    }
  });

  // Download a specific stored backup by key so admins can inspect it before restoring
  app.get("/api/v1/admin/backups/download", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const key = (c.req.query("key") ?? "").trim();
    if (!isValidBackupKey(key)) {
      return c.json({ error: "Invalid backup key" }, 400);
    }
    if (!storage.configured) {
      return c.json({ error: "Backup storage is not configured." }, 400);
    }
    await ensureDemoBackupsSeeded();

    const bytes = await storage.get(key);
    if (!bytes) {
      return c.json({ error: "Backup not found" }, 404);
    }

    const wantJson = c.req.query("format") === "json" || c.req.query("decompress") === "true";
    const baseName = key.split("/").pop() || "clubroster-backup.json.gz";

    if (wantJson) {
      const jsonBytes = isGzippedBytes(bytes) ? await gunzipBytes(bytes) : bytes;
      const jsonFilename = baseName.replace(/\.gz$/i, "");
      const copy = new Uint8Array(jsonBytes.byteLength);
      copy.set(jsonBytes);
      return new Response(copy.buffer, {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${jsonFilename}"`,
          "Cache-Control": "no-store",
        },
      });
    }

    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Response(copy.buffer, {
      status: 200,
      headers: {
        "Content-Type": isGzippedBytes(bytes)
          ? "application/gzip"
          : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${baseName}"`,
        "Cache-Control": "no-store",
      },
    });
  });

  // Restore a backup (either by stored key or uploaded JSON payload) — ALWAYS saves current state first!
  app.post("/api/v1/admin/restore", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody<{
      key?: string;
      backup?: unknown;
      confirm?: boolean;
    }>(c);

    if (body.confirm !== true) {
      return c.json(
        {
          error:
            "Restore requires explicit confirmation ({ confirm: true }). ClubRoster automatically saves a pre-restore snapshot of your current data before restoring.",
        },
        400,
      );
    }

    let backupToRestore: ClubRosterBackupV1;
    let sourceLabel = "uploaded-file";

    if (typeof body.key === "string" && body.key.trim()) {
      const key = body.key.trim();
      if (!isValidBackupKey(key)) {
        return c.json({ error: "Invalid backup key" }, 400);
      }
      if (!storage.configured) {
        return c.json({ error: "Backup storage is not configured." }, 400);
      }
      await ensureDemoBackupsSeeded();
      const bytes = await storage.get(key);
      if (!bytes) {
        return c.json({ error: `Backup not found: ${key}` }, 404);
      }
      try {
        backupToRestore = await decodeBackupBytes(bytes);
        sourceLabel = key;
      } catch (err) {
        return c.json({ error: (err as Error).message }, 422);
      }
    } else if (body.backup && typeof body.backup === "object") {
      try {
        const rawBytes = new TextEncoder().encode(JSON.stringify(body.backup));
        backupToRestore = await decodeBackupBytes(rawBytes);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    } else {
      return c.json({ error: "Provide either a stored backup 'key' or a 'backup' JSON object." }, 400);
    }

    const rawSessionCookie = getCookie(c, SESSION_COOKIE_NAME);
    const preserveSessionTokenHash = rawSessionCookie ? await sha256(rawSessionCookie) : null;

    const result = await restoreClubBackup({
      db,
      config,
      appVersion,
      storage,
      backup: backupToRestore,
      preserveSessionTokenHash,
    });

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "backup.restored",
      targetType: "backup",
      targetId: sourceLabel,
      metadata: {
        source: sourceLabel,
        restoredCreatedAt: backupToRestore.createdAt,
        preRestoreBackupKey: result.preRestoreBackupKey,
        restoredCounts: result.restoredCounts,
      },
    });

    return c.json({
      ok: true,
      restoredFrom: sourceLabel,
      restoredCreatedAt: backupToRestore.createdAt,
      restoredCounts: result.restoredCounts,
      preRestoreBackupKey: result.preRestoreBackupKey,
      preRestoreBackup: result.preRestoreBackupMeta,
    });
  });
}
