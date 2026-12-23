import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  AdminBulkUpsertMembersSchema,
  AdminRestoreMembersSchema,
  AdminSoftDeleteMembersSchema,
  AdminUpsertMemberSchema,
} from "@clubroster/shared";
import type { z } from "zod";
import type { Database } from "../../db/index.js";
import {
  auditLogs,
  clubRoleAssignments,
  clubRoles,
  mailingLists,
  mailingListSubscriptions,
  memberships,
  memberTypes,
  oauthRefreshTokens,
  sessions,
  users,
  waiverAcceptances,
} from "../../db/schema.js";
import { randomToken } from "../../lib/crypto.js";

// Cloudflare D1 enforces a maximum of 100 bound parameters per SQL statement.
// Keep every chunked IN(...) and multi-row INSERT strictly <= 80 bound parameters.
const MAX_IN_PARAMS = 80;
const USERS_INSERT_CHUNK = 4; // 4 * 16 cols = 64 params
const MEMBERSHIPS_INSERT_CHUNK = 10; // 10 * 7 cols = 70 params
const MAILING_SUBS_INSERT_CHUNK = 12; // 12 * 6 cols = 72 params
const ROLE_ASSIGN_INSERT_CHUNK = 18; // 18 * 4 cols = 72 params
const WAIVERS_INSERT_CHUNK = 18; // 18 * 4 cols = 72 params

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length <= size) return items.length > 0 ? [items] : [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function toIsoOrNull(val: unknown): string | null {
  if (val == null) return null;
  if (typeof val === "number") return new Date(val).toISOString();
  if (typeof val === "bigint") return new Date(Number(val)).toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === "string") {
    const num = Number(val);
    return Number.isFinite(num) ? new Date(num).toISOString() : val;
  }
  return null;
}

function toDateOrNull(val: unknown): Date | null {
  if (val == null) return null;
  if (val instanceof Date) return val;
  if (typeof val === "number") return new Date(val);
  if (typeof val === "bigint") return new Date(Number(val));
  if (typeof val === "string") {
    const num = Number(val);
    return Number.isFinite(num) ? new Date(num) : new Date(val);
  }
  return null;
}

function parseCustomFields(raw: unknown): Record<string, string | number | boolean | null> {
  if (raw == null || raw === "" || raw === "{}") return {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, string | number | boolean | null>;
      }
    } catch {
      return {};
    }
    return {};
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, string | number | boolean | null>;
  }
  return {};
}

export interface ListAdminMembersParams {
  q?: string;
  status?: string;
  role?: string;
  memberTypeSlug?: string;
  includeDeleted?: boolean;
  limit?: number;
  offset?: number;
}

export interface TierCountSummary {
  slug: string | null;
  name: string;
  active: number;
  pending: number;
  expired: number;
  canceled: number;
  total: number;
}

export interface AdminMemberListItem {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  gender: string | null;
  role: string;
  directoryOptIn: boolean;
  emailBounced: boolean;
  emailBounceReason: string | null;
  emailUnsubscribed: boolean;
  lastLoginAt: string | null;
  customFields: Record<string, string | number | boolean | null>;
  deletedAt: string | null;
  createdAt: string | null;
  status: string;
  membershipStatus: string;
  startsAt: string | null;
  expiresAt: string | null;
  memberTypeName: string | null;
  memberTypeSlug: string | null;
  clubRoles: Array<{ id: string; slug: string; title: string }>;
}

export interface ListAdminMembersResult {
  counts: Record<string, number>;
  tierCounts: TierCountSummary[];
  total: number;
  limit: number | null;
  offset: number;
  hasMore: boolean;
  nextOffset?: number;
  members: AdminMemberListItem[];
}

interface RawAdminMemberRow {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  gender: string | null;
  role: string;
  directory_opt_in: number | boolean;
  email_bounced: number | boolean;
  email_bounce_reason: string | null;
  email_unsubscribed: number | boolean;
  last_login_at: unknown;
  custom_fields: unknown;
  deleted_at: unknown;
  created_at: unknown;
  membership_status: string | null;
  starts_at: unknown;
  expires_at: unknown;
  member_type_name: string | null;
  member_type_slug: string | null;
}

interface RawCountRow {
  status: string;
  count: number;
}

interface RawTierCountRow {
  slug: string | null;
  name: string | null;
  status: string;
  count: number;
}

interface RawRoleRow {
  user_id: string;
  role_id: string;
  slug: string;
  title: string;
}

export function resolveMembershipStatus(
  status: string | null | undefined,
  expiresAt: unknown,
  nowMs = Date.now(),
): "active" | "pending" | "expired" | "canceled" {
  const base = (status ?? "pending") as "active" | "pending" | "expired" | "canceled";
  if (base === "active") {
    const exp = toDateOrNull(expiresAt);
    if (exp && exp.getTime() < nowMs) {
      return "expired";
    }
  }
  return base;
}

export async function listAdminMembers(
  db: Database,
  params: ListAdminMembersParams = {},
): Promise<ListAdminMembersResult> {
  const nowMs = Date.now();
  const effectiveStatusSql = sql`CASE WHEN m.status IS NULL THEN 'pending' WHEN m.status = 'active' AND m.expires_at IS NOT NULL AND m.expires_at < ${nowMs} THEN 'expired' ELSE m.status END`;
  const statusParam = params.status?.trim().toLowerCase() || undefined;
  const roleParam = params.role?.trim().toLowerCase() || undefined;
  const memberTypeSlugParam = params.memberTypeSlug?.trim().toLowerCase() || undefined;
  const includeDeleted = Boolean(params.includeDeleted);
  const q = (params.q ?? "").trim().toLowerCase();
  const pattern = `%${q}%`;

  const limit =
    params.limit !== undefined && Number.isFinite(params.limit)
      ? Math.max(1, Math.floor(params.limit))
      : null;
  const offset =
    params.offset !== undefined && Number.isFinite(params.offset)
      ? Math.max(0, Math.floor(params.offset))
      : 0;

  const conditions = [];
  if (statusParam === "deleted") {
    conditions.push(sql`u.deleted_at IS NOT NULL`);
  } else if (!includeDeleted) {
    conditions.push(sql`u.deleted_at IS NULL`);
  }

  if (statusParam && statusParam !== "deleted") {
    if (statusParam === "pending") {
      conditions.push(sql`(m.status = 'pending' OR m.status IS NULL)`);
    } else if (statusParam === "active") {
      conditions.push(sql`(m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at >= ${nowMs}))`);
    } else if (statusParam === "expired") {
      conditions.push(
        sql`(m.status = 'expired' OR (m.status = 'active' AND m.expires_at IS NOT NULL AND m.expires_at < ${nowMs}))`,
      );
    } else {
      conditions.push(sql`m.status = ${statusParam}`);
    }
  }
  if (roleParam) {
    conditions.push(sql`u.role = ${roleParam}`);
  }
  if (memberTypeSlugParam) {
    if (memberTypeSlugParam === "none") {
      conditions.push(sql`m.member_type_id IS NULL`);
    } else {
      conditions.push(sql`lower(mt.slug) = ${memberTypeSlugParam}`);
    }
  }
  if (q) {
    conditions.push(
      sql`(lower(u.first_name) LIKE ${pattern} OR lower(u.last_name) LIKE ${pattern} OR lower(u.email) LIKE ${pattern})`,
    );
  }

  const whereSql =
    conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
  const limitSql =
    limit !== null
      ? sql`LIMIT ${limit} OFFSET ${offset}`
      : offset > 0
        ? sql`LIMIT -1 OFFSET ${offset}`
        : sql``;

  const needsSeparateTotal = Boolean(q || roleParam || memberTypeSlugParam);

  const [rows, countsRows, tierCountRows, roleRows, totalRows] = await Promise.all([
    db.all<RawAdminMemberRow>(sql`
      SELECT
        u.id,
        u.email,
        u.first_name,
        u.last_name,
        u.phone,
        u.gender,
        u.role,
        u.directory_opt_in,
        u.email_bounced,
        u.email_bounce_reason,
        u.email_unsubscribed,
        u.last_login_at,
        u.custom_fields,
        u.deleted_at,
        u.created_at,
        m.status AS membership_status,
        m.starts_at,
        m.expires_at,
        mt.name AS member_type_name,
        mt.slug AS member_type_slug
      FROM users u
      LEFT JOIN memberships m ON m.user_id = u.id
      LEFT JOIN member_types mt ON mt.id = m.member_type_id
      ${whereSql}
      ORDER BY u.created_at DESC
      ${limitSql}
    `),
    db.all<RawCountRow>(sql`
      SELECT
        CASE WHEN u.deleted_at IS NOT NULL THEN 'deleted' ELSE ${effectiveStatusSql} END AS status,
        CAST(COUNT(*) AS INTEGER) AS count
      FROM users u
      LEFT JOIN memberships m ON m.user_id = u.id
      GROUP BY 1
    `),
    db.all<RawTierCountRow>(sql`
      SELECT
        mt.slug AS slug,
        mt.name AS name,
        ${effectiveStatusSql} AS status,
        CAST(COUNT(*) AS INTEGER) AS count
      FROM users u
      LEFT JOIN memberships m ON m.user_id = u.id
      LEFT JOIN member_types mt ON mt.id = m.member_type_id
      WHERE u.deleted_at IS NULL
      GROUP BY mt.slug, mt.name, 3
      ORDER BY CASE WHEN mt.slug IS NULL THEN 1 ELSE 0 END ASC, mt.name ASC
    `),
    db.all<RawRoleRow>(sql`
      SELECT
        cra.user_id,
        cr.id AS role_id,
        cr.slug,
        cr.title
      FROM club_role_assignments cra
      INNER JOIN club_roles cr ON cr.id = cra.role_id
      ORDER BY cr.sort_order ASC, cr.title ASC
    `),
    needsSeparateTotal
      ? db.all<{ total: number }>(sql`
          SELECT CAST(COUNT(*) AS INTEGER) AS total
          FROM users u
          LEFT JOIN memberships m ON m.user_id = u.id
          LEFT JOIN member_types mt ON mt.id = m.member_type_id
          ${whereSql}
        `)
      : Promise.resolve(null),
  ]);

  const tierMap = new Map<string, TierCountSummary>();
  for (let i = 0; i < tierCountRows.length; i += 1) {
    const tr = tierCountRows[i];
    const key = tr.slug ?? "__none__";
    let entry = tierMap.get(key);
    if (!entry) {
      entry = {
        slug: tr.slug ?? null,
        name: tr.name ?? "No Tier",
        active: 0,
        pending: 0,
        expired: 0,
        canceled: 0,
        total: 0,
      };
      tierMap.set(key, entry);
    }
    const n = Number(tr.count ?? 0);
    if (tr.status === "active") entry.active += n;
    else if (tr.status === "pending") entry.pending += n;
    else if (tr.status === "expired") entry.expired += n;
    else if (tr.status === "canceled") entry.canceled += n;
    entry.total += n;
  }
  const tierCounts = Array.from(tierMap.values());

  const counts: Record<string, number> = {
    active: 0,
    pending: 0,
    expired: 0,
    canceled: 0,
    deleted: 0,
  };
  let allCount = 0;
  for (let i = 0; i < countsRows.length; i += 1) {
    const row = countsRows[i];
    const n = Number(row.count ?? 0);
    counts[row.status] = (counts[row.status] ?? 0) + n;
    allCount += n;
  }

  let total: number;
  if (needsSeparateTotal) {
    total = Number(totalRows?.[0]?.total ?? 0);
  } else if (statusParam === "deleted") {
    total = counts.deleted;
  } else if (statusParam) {
    total = counts[statusParam] ?? 0;
  } else if (includeDeleted) {
    total = allCount;
  } else {
    total = allCount - counts.deleted;
  }

  const rolesByUser = new Map<string, Array<{ id: string; slug: string; title: string }>>();
  for (let i = 0; i < roleRows.length; i += 1) {
    const rr = roleRows[i];
    let list = rolesByUser.get(rr.user_id);
    if (!list) {
      list = [];
      rolesByUser.set(rr.user_id, list);
    }
    list.push({ id: rr.role_id, slug: rr.slug, title: rr.title });
  }

  const members: AdminMemberListItem[] = new Array(rows.length);
  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const resolvedStatus = resolveMembershipStatus(r.membership_status, r.expires_at, nowMs);
    members[i] = {
      id: r.id,
      email: r.email,
      firstName: r.first_name,
      lastName: r.last_name,
      phone: r.phone ?? null,
      gender: r.gender ?? null,
      role: r.role,
      directoryOptIn: Boolean(r.directory_opt_in),
      emailBounced: Boolean(r.email_bounced),
      emailBounceReason: r.email_bounce_reason ?? null,
      emailUnsubscribed: Boolean(r.email_unsubscribed),
      lastLoginAt: toIsoOrNull(r.last_login_at),
      customFields: parseCustomFields(r.custom_fields),
      deletedAt: toIsoOrNull(r.deleted_at),
      createdAt: toIsoOrNull(r.created_at),
      status: resolvedStatus,
      membershipStatus: resolvedStatus,
      startsAt: toIsoOrNull(r.starts_at),
      expiresAt: toIsoOrNull(r.expires_at),
      memberTypeName: r.member_type_name ?? null,
      memberTypeSlug: r.member_type_slug ?? null,
      clubRoles: rolesByUser.get(r.id) ?? [],
    };
  }

  const hasMore = offset + members.length < total;
  return {
    counts,
    tierCounts,
    total,
    limit,
    offset,
    hasMore,
    ...(hasMore ? { nextOffset: offset + members.length } : {}),
    members,
  };
}

type ParsedAdminUpsertMember = z.infer<typeof AdminUpsertMemberSchema>;

interface RawExistingUserRow {
  id: string;
  email: string;
  phone: string | null;
  gender: string | null;
  directory_opt_in: number | boolean;
  email_bounced: number | boolean;
  email_unsubscribed: number | boolean;
  last_login_at: unknown;
  custom_fields: unknown;
  deleted_at: unknown;
  membership_starts_at: unknown;
}

interface ExistingUserState {
  id: string;
  email: string;
  phone: string | null;
  gender: string | null;
  directoryOptIn: boolean;
  emailBounced: boolean;
  emailUnsubscribed: boolean;
  lastLoginAt: Date | null;
  customFields: Record<string, string | number | boolean | null>;
  deletedAt: Date | null;
  membershipStartsAt: Date | null;
}

export interface AtomicUpsertExecutionResult {
  created: number;
  updated: number;
  restored: number;
  items: Array<{ created: boolean; restored: boolean; userId: string; email: string; status: string }>;
  errors: Array<{ index: number; email?: string; error: string }>;
}

async function executeAtomicMemberUpserts(
  db: Database,
  validItems: Array<{ index: number; data: ParsedAdminUpsertMember }>,
  opts: {
    restoreDeleted: boolean;
    audit?: {
      actorUserId: string;
      action?: string;
      targetId?: string | null;
      metadata?: Record<string, unknown>;
      totalCount?: number;
      priorErrorCount?: number;
    };
  },
): Promise<AtomicUpsertExecutionResult> {
  if (validItems.length === 0) {
    return { created: 0, updated: 0, restored: 0, items: [], errors: [] };
  }

  const uniqueEmails = Array.from(new Set(validItems.map((item) => item.data.email)));
  const emailChunks = chunkArray(uniqueEmails, MAX_IN_PARAMS);

  const [allTypes, allRoles, defaultLists, ...existingChunks] = await Promise.all([
    db
      .select({ id: memberTypes.id, slug: memberTypes.slug, priceCents: memberTypes.priceCents })
      .from(memberTypes)
      .orderBy(asc(memberTypes.priceCents)),
    db.select({ id: clubRoles.id, slug: clubRoles.slug }).from(clubRoles),
    db
      .select({ id: mailingLists.id })
      .from(mailingLists)
      .where(eq(mailingLists.defaultSubscribed, true)),
    ...emailChunks.map((chunk) =>
      db.all<RawExistingUserRow>(sql`
        SELECT
          u.id,
          u.email,
          u.phone,
          u.gender,
          u.directory_opt_in,
          u.email_bounced,
          u.email_unsubscribed,
          u.last_login_at,
          u.custom_fields,
          u.deleted_at,
          m.starts_at AS membership_starts_at
        FROM users u
        LEFT JOIN memberships m ON m.user_id = u.id
        WHERE u.email IN (${sql.join(
          chunk.map((e) => sql`${e}`),
          sql`, `,
        )})
      `),
    ),
  ]);

  const memberTypesBySlug = new Map(allTypes.map((mt) => [mt.slug, mt.id]));
  const defaultMemberTypeId = allTypes[0]?.id ?? null;
  const clubRolesBySlug = new Map(allRoles.map((r) => [r.slug, r.id]));

  const stateByEmail = new Map<string, ExistingUserState>();
  for (const chunkRows of existingChunks) {
    for (const row of chunkRows) {
      stateByEmail.set(row.email.toLowerCase(), {
        id: row.id,
        email: row.email.toLowerCase(),
        phone: row.phone ?? null,
        gender: row.gender ?? null,
        directoryOptIn: Boolean(row.directory_opt_in),
        emailBounced: Boolean(row.email_bounced),
        emailUnsubscribed: Boolean(row.email_unsubscribed),
        lastLoginAt: toDateOrNull(row.last_login_at),
        customFields: parseCustomFields(row.custom_fields),
        deletedAt: toDateOrNull(row.deleted_at),
        membershipStartsAt: toDateOrNull(row.membership_starts_at),
      });
    }
  }

  const now = new Date();
  const defaultExpiry = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 365);

  const finalUserByEmail = new Map<
    string,
    {
      id: string;
      email: string;
      firstName: string;
      lastName: string;
      phone: string | null;
      gender: string | null;
      role: string;
      directoryOptIn: boolean;
      emailBounced: boolean;
      emailUnsubscribed: boolean;
      emailUnsubscribeToken: string;
      lastLoginAt: Date | null;
      customFields: Record<string, string | number | boolean | null>;
      deletedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }
  >();
  const finalMembershipByUserId = new Map<
    string,
    {
      id: string;
      userId: string;
      memberTypeId: string | null;
      status: string;
      startsAt: Date | null;
      expiresAt: Date | null;
      updatedAt: Date;
    }
  >();
  const clubRolesByUserId = new Map<string, string[]>();
  const waiversToInsert: Array<{
    id: string;
    userId: string;
    waiverVersion: string;
    acceptedAt: Date;
  }> = [];

  let created = 0;
  let updated = 0;
  let restored = 0;
  const items: AtomicUpsertExecutionResult["items"] = [];
  const errors: AtomicUpsertExecutionResult["errors"] = [];

  for (const { index, data } of validItems) {
    const existing = stateByEmail.get(data.email);
    if (existing?.deletedAt && !opts.restoreDeleted) {
      errors.push({
        index,
        email: data.email,
        error:
          "Member is soft-deleted. Pass restoreDeleted: true or use restore_members to bring them back.",
      });
      continue;
    }

    const memberTypeId = data.memberTypeSlug
      ? (memberTypesBySlug.get(data.memberTypeSlug) ?? null)
      : defaultMemberTypeId;

    let userId: string;
    let isCreated = false;
    let isRestored = false;
    let phone: string | null;
    let gender: string | null;
    let directoryOptIn: boolean;
    let emailBounced: boolean;
    let emailUnsubscribed: boolean;
    let lastLoginAt: Date | null;
    let customFields: Record<string, string | number | boolean | null>;
    let startsAt: Date | null;

    if (existing) {
      userId = existing.id;
      updated += 1;
      if (existing.deletedAt) {
        isRestored = true;
        restored += 1;
      }
      phone = data.phone !== undefined ? data.phone : existing.phone;
      gender = data.gender !== undefined ? data.gender : existing.gender;
      directoryOptIn = data.directoryOptIn ?? existing.directoryOptIn;
      emailBounced = data.emailBounced ?? existing.emailBounced;
      emailUnsubscribed = data.emailUnsubscribed ?? existing.emailUnsubscribed;
      lastLoginAt =
        data.lastLoginAt === undefined
          ? existing.lastLoginAt
          : data.lastLoginAt
            ? new Date(data.lastLoginAt)
            : null;
      customFields = data.customFields
        ? { ...existing.customFields, ...data.customFields }
        : existing.customFields;
      startsAt =
        data.startsAt === undefined
          ? (existing.membershipStartsAt ?? now)
          : data.startsAt
            ? new Date(data.startsAt)
            : null;
    } else {
      isCreated = true;
      created += 1;
      userId = crypto.randomUUID();
      phone = data.phone ?? null;
      gender = data.gender ?? null;
      directoryOptIn = data.directoryOptIn ?? true;
      emailBounced = data.emailBounced ?? false;
      emailUnsubscribed = data.emailUnsubscribed ?? false;
      lastLoginAt = data.lastLoginAt ? new Date(data.lastLoginAt) : null;
      customFields = data.customFields ?? {};
      startsAt = data.startsAt === undefined ? now : data.startsAt ? new Date(data.startsAt) : null;
    }

    const expiresAt =
      data.expiresAt === undefined
        ? data.status === "active"
          ? defaultExpiry
          : null
        : data.expiresAt
          ? new Date(data.expiresAt)
          : null;

    stateByEmail.set(data.email, {
      id: userId,
      email: data.email,
      phone,
      gender,
      directoryOptIn,
      emailBounced,
      emailUnsubscribed,
      lastLoginAt,
      customFields,
      deletedAt: null,
      membershipStartsAt: startsAt,
    });

    finalUserByEmail.set(data.email, {
      id: userId,
      email: data.email,
      firstName: data.firstName,
      lastName: data.lastName,
      phone,
      gender,
      role: data.role,
      directoryOptIn,
      emailBounced,
      emailUnsubscribed,
      emailUnsubscribeToken: randomToken(24),
      lastLoginAt,
      customFields,
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    finalMembershipByUserId.set(userId, {
      id: crypto.randomUUID(),
      userId,
      memberTypeId,
      status: data.status,
      startsAt,
      expiresAt,
      updatedAt: now,
    });

    if (data.clubRoles !== undefined) {
      const matchedRoleIds = Array.from(
        new Set(
          data.clubRoles
            .map((slug) => clubRolesBySlug.get(slug))
            .filter((id): id is string => Boolean(id)),
        ),
      );
      clubRolesByUserId.set(userId, matchedRoleIds);
    }

    if (data.waiverAcceptedAt) {
      waiversToInsert.push({
        id: crypto.randomUUID(),
        userId,
        waiverVersion: data.waiverVersion ?? "migrated",
        acceptedAt: new Date(data.waiverAcceptedAt),
      });
    }

    items.push({
      created: isCreated,
      restored: isRestored,
      userId,
      email: data.email,
      status: data.status,
    });
  }

  const statements: BatchItem<"sqlite">[] = [];
  const userRows = Array.from(finalUserByEmail.values());
  const membershipRows = Array.from(finalMembershipByUserId.values());

  for (const chunk of chunkArray(userRows, USERS_INSERT_CHUNK)) {
    statements.push(
      db
        .insert(users)
        .values(chunk)
        .onConflictDoUpdate({
          target: users.email,
          set: {
            firstName: sql`excluded.first_name`,
            lastName: sql`excluded.last_name`,
            phone: sql`excluded.phone`,
            gender: sql`excluded.gender`,
            role: sql`excluded.role`,
            directoryOptIn: sql`excluded.directory_opt_in`,
            emailBounced: sql`excluded.email_bounced`,
            emailUnsubscribed: sql`excluded.email_unsubscribed`,
            lastLoginAt: sql`excluded.last_login_at`,
            customFields: sql`excluded.custom_fields`,
            deletedAt: sql`NULL`,
            updatedAt: sql`excluded.updated_at`,
          },
        }),
    );
  }

  for (const chunk of chunkArray(membershipRows, MEMBERSHIPS_INSERT_CHUNK)) {
    statements.push(
      db
        .insert(memberships)
        .values(chunk)
        .onConflictDoUpdate({
          target: memberships.userId,
          set: {
            memberTypeId: sql`excluded.member_type_id`,
            status: sql`excluded.status`,
            startsAt: sql`excluded.starts_at`,
            expiresAt: sql`excluded.expires_at`,
            updatedAt: sql`excluded.updated_at`,
          },
        }),
    );
  }

  if (clubRolesByUserId.size > 0) {
    const affectedUserIds = Array.from(clubRolesByUserId.keys());
    for (const idChunk of chunkArray(affectedUserIds, MAX_IN_PARAMS)) {
      statements.push(
        db.delete(clubRoleAssignments).where(inArray(clubRoleAssignments.userId, idChunk)),
      );
    }
    const roleInsertRows: Array<{ id: string; roleId: string; userId: string; createdAt: Date }> = [];
    for (const [userId, roleIds] of clubRolesByUserId.entries()) {
      for (const roleId of roleIds) {
        roleInsertRows.push({
          id: crypto.randomUUID(),
          roleId,
          userId,
          createdAt: now,
        });
      }
    }
    for (const chunk of chunkArray(roleInsertRows, ROLE_ASSIGN_INSERT_CHUNK)) {
      statements.push(db.insert(clubRoleAssignments).values(chunk).onConflictDoNothing());
    }
  }

  if (waiversToInsert.length > 0) {
    for (const chunk of chunkArray(waiversToInsert, WAIVERS_INSERT_CHUNK)) {
      statements.push(db.insert(waiverAcceptances).values(chunk));
    }
  }

  if (defaultLists.length > 0 && userRows.length > 0) {
    const subRows: Array<{
      id: string;
      mailingListId: string;
      userId: string;
      subscribed: boolean;
      unsubscribeToken: string;
      updatedAt: Date;
    }> = [];
    for (const u of userRows) {
      for (const list of defaultLists) {
        subRows.push({
          id: crypto.randomUUID(),
          mailingListId: list.id,
          userId: u.id,
          subscribed: true,
          unsubscribeToken: randomToken(24),
          updatedAt: now,
        });
      }
    }
    for (const chunk of chunkArray(subRows, MAILING_SUBS_INSERT_CHUNK)) {
      statements.push(db.insert(mailingListSubscriptions).values(chunk).onConflictDoNothing());
    }
  }

  if (opts.audit) {
    const singleItem = items.length === 1 ? items[0] : null;
    const action =
      opts.audit.action ??
      (singleItem
        ? singleItem.created
          ? "member.created"
          : singleItem.restored
            ? "member.restored"
            : "member.updated"
        : "members.bulk_upserted");
    const metadata = opts.audit.metadata ?? {
      total: opts.audit.totalCount ?? validItems.length,
      created,
      updated,
      restored,
      failed: (opts.audit.priorErrorCount ?? 0) + errors.length,
    };
    statements.push(
      db.insert(auditLogs).values({
        actorUserId: opts.audit.actorUserId,
        action,
        targetType: "user",
        targetId: opts.audit.targetId !== undefined ? opts.audit.targetId : (singleItem?.userId ?? null),
        metadata,
      }),
    );
  }

  if (statements.length > 0) {
    await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }

  return { created, updated, restored, items, errors };
}

export async function upsertSingleAdminMember(
  db: Database,
  actorUserId: string,
  rawBody: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = AdminUpsertMemberSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid member payload", details: parsed.error.flatten() },
    };
  }
  const data = parsed.data;
  const exec = await executeAtomicMemberUpserts(db, [{ index: 0, data }], {
    restoreDeleted: true,
    audit: {
      actorUserId,
      metadata: { email: data.email, status: data.status, role: data.role },
    },
  });

  if (exec.errors.length > 0 || exec.items.length === 0) {
    return {
      status: 400,
      body: { error: exec.errors[0]?.error ?? "Failed to upsert member" },
    };
  }

  const item = exec.items[0];
  return {
    status: item.created ? 201 : 200,
    body: {
      ok: true,
      created: item.created,
      restored: item.restored,
      userId: item.userId,
      email: item.email,
      status: item.status,
    },
  };
}

export async function bulkUpsertAdminMembers(
  db: Database,
  actorUserId: string,
  rawBody: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsedOuter = AdminBulkUpsertMembersSchema.safeParse(rawBody);
  if (!parsedOuter.success) {
    return {
      status: 400,
      body: {
        error: "Provide { members: [...] } or an array of 1 to 500 member objects",
        details: parsedOuter.error.flatten(),
      },
    };
  }

  const rawItems = parsedOuter.data.members;
  const restoreDeleted = parsedOuter.data.restoreDeleted;
  const validItems: Array<{ index: number; data: ParsedAdminUpsertMember }> = [];
  const validationErrors: Array<{ index: number; email?: string; error: string }> = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const rawItem = rawItems[i];
    const parsedItem = AdminUpsertMemberSchema.safeParse(rawItem);
    if (!parsedItem.success) {
      const rawEmail =
        rawItem && typeof rawItem === "object" && "email" in rawItem
          ? String((rawItem as { email?: unknown }).email ?? "")
          : undefined;
      const flat = parsedItem.error.flatten();
      const fieldMsg = Object.entries(flat.fieldErrors)
        .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : String(v ?? "")}`)
        .join("; ");
      validationErrors.push({
        index: i,
        ...(rawEmail ? { email: rawEmail } : {}),
        error: fieldMsg || flat.formErrors.join("; ") || "Invalid member row",
      });
      continue;
    }
    validItems.push({ index: i, data: parsedItem.data });
  }

  const exec = await executeAtomicMemberUpserts(db, validItems, {
    restoreDeleted,
    audit: {
      actorUserId,
      action: "members.bulk_upserted",
      targetId: null,
      totalCount: rawItems.length,
      priorErrorCount: validationErrors.length,
    },
  });

  if (validItems.length === 0) {
    await db.insert(auditLogs).values({
      actorUserId,
      action: "members.bulk_upserted",
      targetType: "user",
      targetId: null,
      metadata: {
        total: rawItems.length,
        created: 0,
        updated: 0,
        restored: 0,
        failed: validationErrors.length,
      },
    });
  }

  const allErrors = [...validationErrors, ...exec.errors].sort((a, b) => a.index - b.index);

  return {
    status: 200,
    body: {
      ok: allErrors.length === 0,
      total: rawItems.length,
      created: exec.created,
      updated: exec.updated,
      restored: exec.restored,
      failed: allErrors.length,
      errors: allErrors,
    },
  };
}

export async function softDeleteAdminMembers(
  db: Database,
  actorUserId: string,
  rawBody: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = AdminSoftDeleteMembersSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid soft-delete payload", details: parsed.error.flatten() },
    };
  }

  const reqIds = Array.from(new Set(parsed.data.userIds ?? []));
  const reqEmails = Array.from(new Set(parsed.data.emails ?? []));

  const idChunks = chunkArray(reqIds, MAX_IN_PARAMS);
  const emailChunks = chunkArray(reqEmails, MAX_IN_PARAMS);

  const [adminCountRows, ...matchedChunks] = await Promise.all([
    db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(users)
      .where(and(eq(users.role, "admin"), isNull(users.deletedAt))),
    ...idChunks.map((chunk) =>
      db
        .select({
          id: users.id,
          email: users.email,
          role: users.role,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(inArray(users.id, chunk)),
    ),
    ...emailChunks.map((chunk) =>
      db
        .select({
          id: users.id,
          email: users.email,
          role: users.role,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(inArray(users.email, chunk)),
    ),
  ]);

  const byId = new Map<
    string,
    { id: string; email: string; role: string; deletedAt: Date | null }
  >();
  const byEmail = new Map<
    string,
    { id: string; email: string; role: string; deletedAt: Date | null }
  >();
  for (const chunk of matchedChunks) {
    for (const u of chunk) {
      byId.set(u.id, u);
      byEmail.set(u.email.toLowerCase(), u);
    }
  }

  const errors: Array<{ target: string; error: string }> = [];
  const seenIds = new Set<string>();
  const candidates: Array<{ id: string; email: string; role: string }> = [];

  for (const id of reqIds) {
    const u = byId.get(id);
    if (!u) {
      errors.push({ target: id, error: "Member not found" });
    } else if (u.deletedAt) {
      errors.push({ target: u.email, error: "Member is already deleted" });
    } else if (!seenIds.has(u.id)) {
      seenIds.add(u.id);
      candidates.push({ id: u.id, email: u.email, role: u.role });
    }
  }
  for (const email of reqEmails) {
    const u = byEmail.get(email.toLowerCase());
    if (!u) {
      errors.push({ target: email, error: "Member not found" });
    } else if (u.deletedAt) {
      errors.push({ target: u.email, error: "Member is already deleted" });
    } else if (!seenIds.has(u.id)) {
      seenIds.add(u.id);
      candidates.push({ id: u.id, email: u.email, role: u.role });
    }
  }

  let remainingAdmins = Number(adminCountRows[0]?.count ?? 0);
  const eligibleIds: string[] = [];
  const eligibleEmails: string[] = [];

  for (const cand of candidates) {
    if (cand.id === actorUserId) {
      errors.push({
        target: cand.email,
        error: "Cannot delete the currently authenticated admin.",
      });
      continue;
    }
    if (cand.role === "admin") {
      if (remainingAdmins <= 1) {
        errors.push({
          target: cand.email,
          error: "Cannot delete the last remaining admin.",
        });
        continue;
      }
      remainingAdmins -= 1;
    }
    eligibleIds.push(cand.id);
    eligibleEmails.push(cand.email);
  }

  if (eligibleIds.length > 0) {
    const now = new Date();
    const statements: BatchItem<"sqlite">[] = [];
    for (const idChunk of chunkArray(eligibleIds, MAX_IN_PARAMS)) {
      statements.push(
        db
          .update(users)
          .set({ deletedAt: now, updatedAt: now })
          .where(inArray(users.id, idChunk)),
      );
      statements.push(db.delete(sessions).where(inArray(sessions.userId, idChunk)));
      statements.push(
        db
          .update(oauthRefreshTokens)
          .set({ revokedAt: now })
          .where(and(inArray(oauthRefreshTokens.userId, idChunk), isNull(oauthRefreshTokens.revokedAt))),
      );
    }
    statements.push(
      db.insert(auditLogs).values({
        actorUserId,
        action: "members.soft_deleted",
        targetType: "user",
        targetId: eligibleIds.length === 1 ? eligibleIds[0] : null,
        metadata: { count: eligibleIds.length, emails: eligibleEmails.slice(0, 50) },
      }),
    );
    await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }

  if (eligibleIds.length === 0 && errors.length > 0) {
    return {
      status: 400,
      body: {
        ok: false,
        error: errors[0].error,
        deleted: 0,
        failed: errors.length,
        deletedUserIds: [],
        errors,
      },
    };
  }

  return {
    status: 200,
    body: {
      ok: errors.length === 0,
      deleted: eligibleIds.length,
      failed: errors.length,
      deletedUserIds: eligibleIds,
      errors,
    },
  };
}

export async function restoreAdminMembers(
  db: Database,
  actorUserId: string,
  rawBody: unknown,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const parsed = AdminRestoreMembersSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: { error: "Invalid restore payload", details: parsed.error.flatten() },
    };
  }

  const reqIds = Array.from(new Set(parsed.data.userIds ?? []));
  const reqEmails = Array.from(new Set(parsed.data.emails ?? []));

  const idChunks = chunkArray(reqIds, MAX_IN_PARAMS);
  const emailChunks = chunkArray(reqEmails, MAX_IN_PARAMS);

  const matchedChunks = await Promise.all([
    ...idChunks.map((chunk) =>
      db
        .select({ id: users.id, email: users.email, deletedAt: users.deletedAt })
        .from(users)
        .where(inArray(users.id, chunk)),
    ),
    ...emailChunks.map((chunk) =>
      db
        .select({ id: users.id, email: users.email, deletedAt: users.deletedAt })
        .from(users)
        .where(inArray(users.email, chunk)),
    ),
  ]);

  const byId = new Map<string, { id: string; email: string; deletedAt: Date | null }>();
  const byEmail = new Map<string, { id: string; email: string; deletedAt: Date | null }>();
  for (const chunk of matchedChunks) {
    for (const u of chunk) {
      byId.set(u.id, u);
      byEmail.set(u.email.toLowerCase(), u);
    }
  }

  const errors: Array<{ target: string; error: string }> = [];
  const seenIds = new Set<string>();
  const toRestoreIds: string[] = [];
  const toRestoreEmails: string[] = [];

  for (const id of reqIds) {
    const u = byId.get(id);
    if (!u) errors.push({ target: id, error: "Member not found" });
    else if (!u.deletedAt) errors.push({ target: u.email, error: "Member is not deleted" });
    else if (!seenIds.has(u.id)) {
      seenIds.add(u.id);
      toRestoreIds.push(u.id);
      toRestoreEmails.push(u.email);
    }
  }
  for (const email of reqEmails) {
    const u = byEmail.get(email.toLowerCase());
    if (!u) errors.push({ target: email, error: "Member not found" });
    else if (!u.deletedAt) errors.push({ target: u.email, error: "Member is not deleted" });
    else if (!seenIds.has(u.id)) {
      seenIds.add(u.id);
      toRestoreIds.push(u.id);
      toRestoreEmails.push(u.email);
    }
  }

  if (toRestoreIds.length > 0) {
    const now = new Date();
    const statements: BatchItem<"sqlite">[] = [];
    for (const idChunk of chunkArray(toRestoreIds, MAX_IN_PARAMS)) {
      statements.push(
        db
          .update(users)
          .set({ deletedAt: null, updatedAt: now })
          .where(inArray(users.id, idChunk)),
      );
    }
    statements.push(
      db.insert(auditLogs).values({
        actorUserId,
        action: "members.restored",
        targetType: "user",
        targetId: toRestoreIds.length === 1 ? toRestoreIds[0] : null,
        metadata: { count: toRestoreIds.length, emails: toRestoreEmails.slice(0, 50) },
      }),
    );
    await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }

  return {
    status: 200,
    body: {
      ok: errors.length === 0,
      restored: toRestoreIds.length,
      failed: errors.length,
      restoredUserIds: toRestoreIds,
      errors,
    },
  };
}
