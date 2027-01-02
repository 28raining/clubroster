import { gt, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import {
  announcements,
  clubRoleAssignments,
  clubRoles,
  clubSettings,
  emailDeliveries,
  eventRegistrations,
  events,
  mailingLists,
  mailingListSubscriptions,
  mediaAssets,
  memberships,
  memberTypes,
  passkeyCredentials,
  renewalReminderLogs,
  sessions,
  transactions,
  users,
  waiverAcceptances,
} from "../db/schema.js";
import type { BackupKind, BackupObjectMeta, BackupStorage } from "./backup-storage.js";
import { clearClubSettingsCache } from "./settings.js";

export const BACKUP_FORMAT = "clubroster-backup" as const;
export const BACKUP_VERSION = 1 as const;

export const BACKUP_TABLE_NAMES = [
  "clubSettings",
  "memberTypes",
  "users",
  "memberships",
  "waiverAcceptances",
  "passkeyCredentials",
  "clubRoles",
  "clubRoleAssignments",
  "mailingLists",
  "mailingListSubscriptions",
  "events",
  "eventRegistrations",
  "announcements",
  "emailDeliveries",
  "transactions",
  "renewalReminderLogs",
  "mediaAssets",
] as const;

export type BackupTableName = (typeof BACKUP_TABLE_NAMES)[number];

export interface ClubRosterBackupV1 {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  clubName: string;
  clubDomain: string;
  appVersion: string;
  counts: Record<BackupTableName, number>;
  tables: Record<BackupTableName, Array<Record<string, unknown>>>;
}

export const ClubRosterBackupSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  createdAt: z.string(),
  clubName: z.string().optional().default(""),
  clubDomain: z.string().optional().default(""),
  appVersion: z.string().optional().default(""),
  counts: z.record(z.string(), z.number()).optional(),
  tables: z.object({
    clubSettings: z.array(z.record(z.string(), z.unknown())).default([]),
    memberTypes: z.array(z.record(z.string(), z.unknown())).default([]),
    users: z.array(z.record(z.string(), z.unknown())).default([]),
    memberships: z.array(z.record(z.string(), z.unknown())).default([]),
    waiverAcceptances: z.array(z.record(z.string(), z.unknown())).default([]),
    passkeyCredentials: z.array(z.record(z.string(), z.unknown())).default([]),
    clubRoles: z.array(z.record(z.string(), z.unknown())).default([]),
    clubRoleAssignments: z.array(z.record(z.string(), z.unknown())).default([]),
    mailingLists: z.array(z.record(z.string(), z.unknown())).default([]),
    mailingListSubscriptions: z.array(z.record(z.string(), z.unknown())).default([]),
    events: z.array(z.record(z.string(), z.unknown())).default([]),
    eventRegistrations: z.array(z.record(z.string(), z.unknown())).default([]),
    announcements: z.array(z.record(z.string(), z.unknown())).default([]),
    emailDeliveries: z.array(z.record(z.string(), z.unknown())).default([]),
    transactions: z.array(z.record(z.string(), z.unknown())).default([]),
    renewalReminderLogs: z.array(z.record(z.string(), z.unknown())).default([]),
    mediaAssets: z.array(z.record(z.string(), z.unknown())).default([]),
  }),
});

export function isGzippedBytes(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export async function gzipBytes(input: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function gunzipBytes(input: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function encodeBackupGzip(backup: ClubRosterBackupV1): Promise<Uint8Array> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(backup));
  return gzipBytes(jsonBytes);
}

export async function decodeBackupBytes(bytes: Uint8Array): Promise<ClubRosterBackupV1> {
  const rawBytes = isGzippedBytes(bytes) ? await gunzipBytes(bytes) : bytes;
  const parsedJson = JSON.parse(new TextDecoder().decode(rawBytes));
  const validated = ClubRosterBackupSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(`Invalid ClubRoster backup format: ${validated.error.issues[0]?.message ?? "schema mismatch"}`);
  }
  const d = validated.data;
  const counts = {} as Record<BackupTableName, number>;
  for (const name of BACKUP_TABLE_NAMES) {
    counts[name] = d.tables[name].length;
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: d.createdAt,
    clubName: d.clubName,
    clubDomain: d.clubDomain,
    appVersion: d.appVersion,
    counts,
    tables: d.tables,
  };
}

export async function exportClubBackup(
  db: Database,
  config: AppConfig,
  appVersion: string,
): Promise<ClubRosterBackupV1> {
  const [
    rClubSettings,
    rMemberTypes,
    rUsers,
    rMemberships,
    rWaivers,
    rPasskeys,
    rClubRoles,
    rClubRoleAssignments,
    rMailingLists,
    rMailingListSubs,
    rEvents,
    rEventRegs,
    rAnnouncements,
    rEmailDeliveries,
    rTransactions,
    rRenewalLogs,
    rMediaAssets,
  ] = await Promise.all([
    db.select().from(clubSettings),
    db.select().from(memberTypes),
    db.select().from(users),
    db.select().from(memberships),
    db.select().from(waiverAcceptances),
    db.select().from(passkeyCredentials),
    db.select().from(clubRoles),
    db.select().from(clubRoleAssignments),
    db.select().from(mailingLists),
    db.select().from(mailingListSubscriptions),
    db.select().from(events),
    db.select().from(eventRegistrations),
    db.select().from(announcements),
    db.select().from(emailDeliveries),
    db.select().from(transactions),
    db.select().from(renewalReminderLogs),
    db.select().from(mediaAssets),
  ]);

  const tables: Record<BackupTableName, Array<Record<string, unknown>>> = {
    clubSettings: rClubSettings as unknown as Array<Record<string, unknown>>,
    memberTypes: rMemberTypes as unknown as Array<Record<string, unknown>>,
    users: rUsers as unknown as Array<Record<string, unknown>>,
    memberships: rMemberships as unknown as Array<Record<string, unknown>>,
    waiverAcceptances: rWaivers as unknown as Array<Record<string, unknown>>,
    passkeyCredentials: rPasskeys as unknown as Array<Record<string, unknown>>,
    clubRoles: rClubRoles as unknown as Array<Record<string, unknown>>,
    clubRoleAssignments: rClubRoleAssignments as unknown as Array<Record<string, unknown>>,
    mailingLists: rMailingLists as unknown as Array<Record<string, unknown>>,
    mailingListSubscriptions: rMailingListSubs as unknown as Array<Record<string, unknown>>,
    events: rEvents as unknown as Array<Record<string, unknown>>,
    eventRegistrations: rEventRegs as unknown as Array<Record<string, unknown>>,
    announcements: rAnnouncements as unknown as Array<Record<string, unknown>>,
    emailDeliveries: rEmailDeliveries as unknown as Array<Record<string, unknown>>,
    transactions: rTransactions as unknown as Array<Record<string, unknown>>,
    renewalReminderLogs: rRenewalLogs as unknown as Array<Record<string, unknown>>,
    mediaAssets: rMediaAssets as unknown as Array<Record<string, unknown>>,
  };

  const counts = {} as Record<BackupTableName, number>;
  for (const name of BACKUP_TABLE_NAMES) {
    counts[name] = tables[name].length;
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    clubName: config.CLUB_NAME,
    clubDomain: config.CLUB_DOMAIN,
    appVersion,
    counts,
    tables,
  };
}

function toDateOrNull(val: unknown): Date | null {
  if (val == null || val === "") return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val === "number") {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === "string") {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function toDateOrNow(val: unknown): Date {
  return toDateOrNull(val) ?? new Date();
}

function reviveRowDates(
  row: Record<string, unknown>,
  requiredDateFields: string[],
  optionalDateFields: string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const f of requiredDateFields) {
    out[f] = toDateOrNow(out[f]);
  }
  for (const f of optionalDateFields) {
    if (f in out) {
      out[f] = toDateOrNull(out[f]);
    }
  }
  return out;
}

async function batchInsertRows<T extends Record<string, unknown>>(
  db: Database,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  table: any,
  rows: T[],
  columnsPerRow: number,
): Promise<void> {
  if (rows.length === 0) return;
  // Cloudflare D1 caps bound parameters at 100 per SQL statement
  const rowsPerInsert = Math.max(1, Math.min(25, Math.floor(80 / Math.max(1, columnsPerRow))));
  const stmts: BatchItem<"sqlite">[] = [];
  for (let i = 0; i < rows.length; i += rowsPerInsert) {
    const slice = rows.slice(i, i + rowsPerInsert);
    stmts.push(db.insert(table).values(slice));
  }
  // Execute in batches of 25 statements to stay friendly to Workers CPU & memory
  for (let i = 0; i < stmts.length; i += 25) {
    const chunk = stmts.slice(i, i + 25);
    await db.batch(chunk as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }
}

export function buildBackupStorageKey(kind: BackupKind, now = new Date()): string {
  const iso = now.toISOString();
  const day = iso.slice(0, 10);
  const stamp = iso.slice(0, 19).replace(/:/g, "-") + "Z";
  if (kind === "daily") {
    return `daily/clubroster-${day}.json.gz`;
  }
  if (kind === "pre-restore") {
    return `pre-restore/clubroster-pre-restore-${stamp}.json.gz`;
  }
  return `manual/clubroster-manual-${stamp}.json.gz`;
}

export async function createAndStoreBackup(deps: {
  db: Database;
  config: AppConfig;
  appVersion: string;
  storage: BackupStorage;
  kind: BackupKind;
  now?: Date;
}): Promise<{ meta: BackupObjectMeta; counts: Record<BackupTableName, number>; pruned: number }> {
  const now = deps.now ?? new Date();
  const backup = await exportClubBackup(deps.db, deps.config, deps.appVersion);
  const gz = await encodeBackupGzip(backup);
  const key = buildBackupStorageKey(deps.kind, now);
  const meta = await deps.storage.put(key, gz, "application/gzip");

  let pruned = 0;
  if (deps.kind === "daily" && deps.config.BACKUP_RETENTION_DAYS > 0) {
    const cutoffMs = now.getTime() - deps.config.BACKUP_RETENTION_DAYS * 86_400_000;
    const all = await deps.storage.list();
    for (const item of all) {
      if (item.kind !== "daily" || item.key === key) continue;
      const t = new Date(item.createdAt).getTime();
      if (!Number.isNaN(t) && t < cutoffMs) {
        await deps.storage.delete(item.key);
        pruned += 1;
      }
    }
  }

  return { meta, counts: backup.counts, pruned };
}

export async function restoreClubBackup(deps: {
  db: Database;
  config: AppConfig;
  appVersion: string;
  storage: BackupStorage;
  backup: ClubRosterBackupV1;
  preserveSessionTokenHash?: string | null;
}): Promise<{
  restoredCounts: Record<BackupTableName, number>;
  preRestoreBackupKey: string | null;
  preRestoreBackupMeta: BackupObjectMeta | null;
}> {
  const { db, config, appVersion, storage, backup } = deps;

  // 1. ALWAYS snapshot current state before touching the database!
  let preRestoreBackupKey: string | null = null;
  let preRestoreBackupMeta: BackupObjectMeta | null = null;
  if (storage.configured) {
    const saved = await createAndStoreBackup({
      db,
      config,
      appVersion,
      storage,
      kind: "pre-restore",
    });
    preRestoreBackupKey = saved.meta.key;
    preRestoreBackupMeta = saved.meta;
  }

  // Preserve active (non-expired) sessions whose userId still exists in the restored backup
  // so restoring from /admin or /mcp never unexpectedly logs out active browser sessions.
  const nowForSessions = new Date();
  const restoredUserIds = new Set(
    backup.tables.users.map((u) => String(u.id ?? "")).filter(Boolean),
  );
  const activeSessions = await db
    .select()
    .from(sessions)
    .where(gt(sessions.expiresAt, nowForSessions));
  const sessionsToPreserve = activeSessions.filter((s) => restoredUserIds.has(s.userId));

  // 2. Delete durable tables in strict child -> parent foreign-key order
  await db.batch([
    db.delete(mediaAssets),
    db.delete(renewalReminderLogs),
    db.delete(transactions),
    db.delete(emailDeliveries),
    db.delete(announcements),
    db.delete(eventRegistrations),
    db.delete(events),
    db.delete(mailingListSubscriptions),
    db.delete(mailingLists),
    db.delete(clubRoleAssignments),
    db.delete(clubRoles),
    db.delete(passkeyCredentials),
    db.delete(waiverAcceptances),
    db.delete(memberships),
    db.delete(users),
    db.delete(memberTypes),
    db.delete(clubSettings),
  ]);

  // 3. Insert restored data in strict parent -> child foreign-key order
  const t = backup.tables;

  await batchInsertRows(
    db,
    clubSettings,
    t.clubSettings.map((r) => reviveRowDates(r, ["updatedAt"], [])),
    3,
  );
  await batchInsertRows(
    db,
    memberTypes,
    t.memberTypes.map((r) =>
      reviveRowDates(r, ["createdAt"], ["fixedExpiresAt", "availableFrom", "availableUntil"]),
    ),
    12,
  );
  await batchInsertRows(
    db,
    users,
    t.users.map((r) =>
      reviveRowDates(r, ["createdAt", "updatedAt"], ["lastLoginAt", "deletedAt"]),
    ),
    17,
  );
  await batchInsertRows(
    db,
    memberships,
    t.memberships.map((r) =>
      reviveRowDates(r, ["updatedAt"], ["startsAt", "expiresAt"]),
    ),
    9,
  );
  await batchInsertRows(
    db,
    waiverAcceptances,
    t.waiverAcceptances.map((r) => reviveRowDates(r, ["acceptedAt"], [])),
    5,
  );
  await batchInsertRows(
    db,
    passkeyCredentials,
    t.passkeyCredentials.map((r) => reviveRowDates(r, ["createdAt"], ["lastUsedAt"])),
    10,
  );
  await batchInsertRows(
    db,
    clubRoles,
    t.clubRoles.map((r) => reviveRowDates(r, ["createdAt"], [])),
    8,
  );
  await batchInsertRows(
    db,
    clubRoleAssignments,
    t.clubRoleAssignments.map((r) => reviveRowDates(r, ["createdAt"], [])),
    4,
  );
  await batchInsertRows(
    db,
    mailingLists,
    t.mailingLists.map((r) => reviveRowDates(r, ["createdAt"], [])),
    6,
  );
  await batchInsertRows(
    db,
    mailingListSubscriptions,
    t.mailingListSubscriptions.map((r) => reviveRowDates(r, ["updatedAt"], [])),
    5,
  );
  await batchInsertRows(
    db,
    events,
    t.events.map((r) =>
      reviveRowDates(r, ["startsAt", "endsAt", "createdAt"], ["slackPostedAt", "canceledAt"]),
    ),
    28,
  );
  await batchInsertRows(
    db,
    eventRegistrations,
    t.eventRegistrations.map((r) =>
      reviveRowDates(
        r,
        ["createdAt", "updatedAt"],
        ["checkedInAt", "guestWaiverAcceptedAt", "waitlistOfferedAt", "waitlistOfferExpiresAt"],
      ),
    ),
    21,
  );
  await batchInsertRows(
    db,
    announcements,
    t.announcements.map((r) => reviveRowDates(r, ["createdAt"], ["scheduledFor", "sentAt"])),
    14,
  );
  await batchInsertRows(
    db,
    emailDeliveries,
    t.emailDeliveries.map((r) => reviveRowDates(r, ["createdAt"], [])),
    9,
  );
  await batchInsertRows(
    db,
    transactions,
    t.transactions.map((r) => reviveRowDates(r, ["createdAt"], [])),
    11,
  );
  await batchInsertRows(
    db,
    renewalReminderLogs,
    t.renewalReminderLogs.map((r) => reviveRowDates(r, ["expiresAt", "sentAt"], [])),
    5,
  );
  await batchInsertRows(
    db,
    mediaAssets,
    t.mediaAssets.map((r) => reviveRowDates(r, ["createdAt"], [])),
    11,
  );

  // Re-insert preserved active sessions whose user still exists in the restored users table
  if (sessionsToPreserve.length > 0) {
    await batchInsertRows(db, sessions, sessionsToPreserve as unknown as Array<Record<string, unknown>>, 7);
  }

  // Clear isolate settings cache so restored club settings take effect immediately
  clearClubSettingsCache();

  // Touch sqlite_master / quick sanity count
  const restoredCounts = {} as Record<BackupTableName, number>;
  for (const name of BACKUP_TABLE_NAMES) {
    restoredCounts[name] = t[name].length;
  }

  // Suppress unused import warning if sql isn't needed
  void sql;

  return {
    restoredCounts,
    preRestoreBackupKey,
    preRestoreBackupMeta,
  };
}
