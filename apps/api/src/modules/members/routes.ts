import type { Hono } from "hono";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  AcceptWaiverSchema,
  AdminBulkUpsertMembersSchema,
  AdminRestoreMembersSchema,
  AdminSoftDeleteMembersSchema,
  AdminUpsertMemberSchema,
  CreateClubRoleSchema,
  CreateMemberTypeSchema,
  UpdateClubRoleSchema,
  UpdateMemberTypeSchema,
  UpdateProfileSchema,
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
import {
  getClientIp,
  readJsonBody,
  requireAuth,
  requireRole,
  type AppEnv,
} from "../../lib/auth-context.js";
import { randomToken } from "../../lib/crypto.js";
import { logAudit } from "../../lib/audit.js";

function csvEscape(value: unknown): string {
  const str = value == null ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function ensureDefaultMailingSubscriptions(
  db: Database,
  userId: string,
): Promise<void> {
  const defaultLists = await db
    .select()
    .from(mailingLists)
    .where(eq(mailingLists.defaultSubscribed, true));

  for (const list of defaultLists) {
    await db
      .insert(mailingListSubscriptions)
      .values({
        mailingListId: list.id,
        userId,
        subscribed: true,
        unsubscribeToken: randomToken(24),
      })
      .onConflictDoNothing();
  }
}

export function registerMemberRoutes(app: Hono<AppEnv>, deps: { db: Database }) {
  const { db } = deps;

  app.get("/api/v1/members/types", async (c) => {
    const now = new Date();
    const rows = await db
      .select()
      .from(memberTypes)
      .where(eq(memberTypes.active, true))
      .orderBy(asc(memberTypes.priceCents));

    const types = rows.filter((t) => {
      if (t.availableFrom && t.availableFrom.getTime() > now.getTime()) return false;
      if (t.availableUntil && t.availableUntil.getTime() < now.getTime()) return false;
      return true;
    });

    return c.json({ memberTypes: types });
  });

  app.get("/api/v1/members/me/calendar-token", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const [row] = await db
      .select({ calendarToken: users.calendarToken })
      .from(users)
      .where(eq(users.id, actor.userId))
      .limit(1);

    let token = row?.calendarToken;
    if (!token) {
      token = randomToken(24);
      await db
        .update(users)
        .set({ calendarToken: token, updatedAt: new Date() })
        .where(eq(users.id, actor.userId));
    }

    const origin = new URL(c.req.url).origin;
    return c.json({
      token,
      allEventsUrl: `${origin}/api/v1/events/calendar.ics?token=${encodeURIComponent(token)}&scope=all`,
      myEventsUrl: `${origin}/api/v1/events/calendar.ics?token=${encodeURIComponent(token)}&scope=registered`,
    });
  });

  app.post("/api/v1/members/me/calendar-token/rotate", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const token = randomToken(24);
    await db
      .update(users)
      .set({ calendarToken: token, updatedAt: new Date() })
      .where(eq(users.id, actor.userId));

    const origin = new URL(c.req.url).origin;
    return c.json({
      token,
      allEventsUrl: `${origin}/api/v1/events/calendar.ics?token=${encodeURIComponent(token)}&scope=all`,
      myEventsUrl: `${origin}/api/v1/events/calendar.ics?token=${encodeURIComponent(token)}&scope=registered`,
    });
  });

  app.patch("/api/v1/members/me", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid profile data", details: parsed.error.flatten() }, 400);
    }

    const [existing] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
    if (!existing) return c.json({ error: "User not found" }, 404);

    const nextCustomFields = parsed.data.customFields
      ? { ...existing.customFields, ...parsed.data.customFields }
      : existing.customFields;

    const [updated] = await db
      .update(users)
      .set({
        firstName: parsed.data.firstName ?? existing.firstName,
        lastName: parsed.data.lastName ?? existing.lastName,
        phone: parsed.data.phone !== undefined ? parsed.data.phone : existing.phone,
        directoryOptIn: parsed.data.directoryOptIn ?? existing.directoryOptIn,
        customFields: nextCustomFields,
        updatedAt: new Date(),
      })
      .where(eq(users.id, actor.userId))
      .returning();

    return c.json({ user: updated });
  });

  app.post("/api/v1/members/me/waiver", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = AcceptWaiverSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid waiver payload" }, 400);
    }

    const [waiver] = await db
      .insert(waiverAcceptances)
      .values({
        userId: actor.userId,
        waiverVersion: parsed.data.waiverVersion,
        ipAddress: getClientIp(c),
      })
      .returning();

    return c.json({ waiver }, 201);
  });

  app.get("/api/v1/members/directory", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    if (actor.membershipStatus !== "active" && actor.role === "member") {
      return c.json({ error: "Active membership required to view the member directory" }, 403);
    }

    const q = (c.req.query("q") ?? "").trim().toLowerCase();
    const pattern = `%${q}%`;
    const rows = await db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        role: users.role,
        customFields: users.customFields,
      })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(
        and(
          isNull(users.deletedAt),
          eq(memberships.status, "active"),
          eq(users.directoryOptIn, true),
          q
            ? or(
                sql`lower(${users.firstName}) like ${pattern}`,
                sql`lower(${users.lastName}) like ${pattern}`,
                sql`lower(${users.email}) like ${pattern}`,
              )
            : undefined,
        ),
      )
      .orderBy(asc(users.lastName), asc(users.firstName))
      .limit(200);

    return c.json({ members: rows });
  });

  app.get("/api/v1/members/search", async (c) => {
    const auth = requireRole(c, ["coach", "admin"]);
    if ("error" in auth) return auth.error;

    const q = (c.req.query("q") ?? "").trim().toLowerCase();
    const pattern = `%${q}%`;
    const rows = await db
      .select({
        id: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        role: users.role,
        membershipStatus: memberships.status,
        expiresAt: memberships.expiresAt,
        waiverCount: sql<number>`(select cast(count(*) as integer) from waiver_acceptances w where w.user_id = ${users.id})`,
      })
      .from(users)
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .where(
        and(
          isNull(users.deletedAt),
          q
            ? or(
                sql`lower(${users.firstName}) like ${pattern}`,
                sql`lower(${users.lastName}) like ${pattern}`,
                sql`lower(${users.email}) like ${pattern}`,
                sql`lower(${users.firstName} || ' ' || ${users.lastName}) like ${pattern}`,
              )
            : undefined,
        ),
      )
      .orderBy(asc(users.lastName), asc(users.firstName))
      .limit(25);

    return c.json({
      members: rows.map((r) => ({
        ...r,
        membershipStatus: r.membershipStatus ?? "pending",
        hasWaiver: Number(r.waiverCount) > 0,
      })),
    });
  });

  app.get("/api/v1/admin/members", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const statusParam = c.req.query("status")?.trim().toLowerCase();
    const roleParam = c.req.query("role")?.trim().toLowerCase();
    const includeDeleted = c.req.query("includeDeleted") === "true";
    const q = (c.req.query("q") ?? "").trim().toLowerCase();
    const pattern = `%${q}%`;

    const rawLimit = Number(c.req.query("limit") ?? "200");
    const limit = Number.isFinite(rawLimit) ? Math.min(500, Math.max(1, Math.floor(rawLimit))) : 200;
    const rawOffset = Number(c.req.query("offset") ?? "0");
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

    const deletionCondition =
      statusParam === "deleted"
        ? isNotNull(users.deletedAt)
        : includeDeleted
          ? undefined
          : isNull(users.deletedAt);

    const statusCondition =
      statusParam && statusParam !== "deleted" ? eq(memberships.status, statusParam) : undefined;
    const roleCondition = roleParam ? eq(users.role, roleParam) : undefined;
    const searchCondition = q
      ? or(
          sql`lower(${users.firstName}) like ${pattern}`,
          sql`lower(${users.lastName}) like ${pattern}`,
          sql`lower(${users.email}) like ${pattern}`,
        )
      : undefined;

    const whereClause = and(deletionCondition, statusCondition, roleCondition, searchCondition);

    const [totalRow] = await db
      .select({ total: sql<number>`cast(count(*) as integer)` })
      .from(users)
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .where(whereClause);
    const total = Number(totalRow?.total ?? 0);

    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        phone: users.phone,
        role: users.role,
        directoryOptIn: users.directoryOptIn,
        emailBounced: users.emailBounced,
        emailBounceReason: users.emailBounceReason,
        customFields: users.customFields,
        deletedAt: users.deletedAt,
        createdAt: users.createdAt,
        membershipStatus: memberships.status,
        startsAt: memberships.startsAt,
        expiresAt: memberships.expiresAt,
        memberTypeName: memberTypes.name,
        memberTypeSlug: memberTypes.slug,
      })
      .from(users)
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .leftJoin(memberTypes, eq(memberTypes.id, memberships.memberTypeId))
      .where(whereClause)
      .orderBy(desc(users.createdAt))
      .limit(limit)
      .offset(offset);

    const [countsRows, deletedCountRow, roleRows] = await Promise.all([
      db
        .select({
          status: memberships.status,
          count: sql<number>`cast(count(*) as integer)`,
        })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(isNull(users.deletedAt))
        .groupBy(memberships.status),
      db
        .select({ count: sql<number>`cast(count(*) as integer)` })
        .from(users)
        .where(isNotNull(users.deletedAt)),
      db
        .select({
          userId: clubRoleAssignments.userId,
          roleId: clubRoles.id,
          slug: clubRoles.slug,
          title: clubRoles.title,
        })
        .from(clubRoleAssignments)
        .innerJoin(clubRoles, eq(clubRoles.id, clubRoleAssignments.roleId))
        .orderBy(asc(clubRoles.sortOrder), asc(clubRoles.title)),
    ]);

    const rolesByUser = new Map<string, Array<{ id: string; slug: string; title: string }>>();
    for (const rr of roleRows) {
      const list = rolesByUser.get(rr.userId) ?? [];
      list.push({ id: rr.roleId, slug: rr.slug, title: rr.title });
      rolesByUser.set(rr.userId, list);
    }

    const counts: Record<string, number> = {
      active: 0,
      pending: 0,
      expired: 0,
      canceled: 0,
      deleted: Number(deletedCountRow[0]?.count ?? 0),
    };
    for (const row of countsRows) {
      counts[row.status] = Number(row.count);
    }

    return c.json({
      counts,
      total,
      limit,
      offset,
      hasMore: offset + rows.length < total,
      members: rows.map((r) => {
        const resolvedStatus = r.membershipStatus ?? "pending";
        return {
          ...r,
          status: resolvedStatus,
          membershipStatus: resolvedStatus,
          clubRoles: rolesByUser.get(r.id) ?? [],
        };
      }),
    });
  });

  type ParsedAdminUpsertMember = z.infer<typeof AdminUpsertMemberSchema>;

  async function upsertAdminMemberRecord(
    data: ParsedAdminUpsertMember,
    opts?: {
      memberTypesBySlug?: Map<string, string>;
      defaultMemberTypeId?: string | null;
      clubRolesBySlug?: Map<string, string>;
      restoreDeleted?: boolean;
    },
  ): Promise<{ created: boolean; restored: boolean; userId: string; email: string; status: string }> {
    const memberTypesBySlug = opts?.memberTypesBySlug;
    const defaultMemberTypeId = opts?.defaultMemberTypeId;
    const restoreDeleted = opts?.restoreDeleted ?? true;

    let memberTypeId: string | null = null;
    if (memberTypesBySlug) {
      memberTypeId = data.memberTypeSlug
        ? (memberTypesBySlug.get(data.memberTypeSlug) ?? null)
        : (defaultMemberTypeId ?? null);
    } else if (data.memberTypeSlug) {
      const [mt] = await db
        .select()
        .from(memberTypes)
        .where(eq(memberTypes.slug, data.memberTypeSlug))
        .limit(1);
      memberTypeId = mt?.id ?? null;
    } else {
      const [defaultMt] = await db
        .select()
        .from(memberTypes)
        .orderBy(asc(memberTypes.priceCents))
        .limit(1);
      memberTypeId = defaultMt?.id ?? null;
    }

    const [existing] = await db.select().from(users).where(eq(users.email, data.email)).limit(1);
    let userId: string;
    let created = false;
    let restored = false;

    if (existing) {
      if (existing.deletedAt && !restoreDeleted) {
        throw new Error(
          "Member is soft-deleted. Pass restoreDeleted: true or use restore_members to bring them back.",
        );
      }
      if (existing.deletedAt) {
        restored = true;
      }
      userId = existing.id;
      await db
        .update(users)
        .set({
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone !== undefined ? data.phone : existing.phone,
          role: data.role,
          directoryOptIn: data.directoryOptIn ?? existing.directoryOptIn,
          emailBounced: data.emailBounced ?? existing.emailBounced,
          customFields: data.customFields
            ? { ...existing.customFields, ...data.customFields }
            : existing.customFields,
          deletedAt: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id));
    } else {
      created = true;
      const [inserted] = await db
        .insert(users)
        .values({
          email: data.email,
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone ?? null,
          role: data.role,
          directoryOptIn: data.directoryOptIn ?? true,
          emailBounced: data.emailBounced ?? false,
          customFields: data.customFields ?? {},
        })
        .returning();
      userId = inserted.id;
    }

    const now = new Date();
    const defaultExpiry = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 365);
    const startsAt =
      data.startsAt === undefined ? now : data.startsAt ? new Date(data.startsAt) : null;
    const expiresAt =
      data.expiresAt === undefined
        ? data.status === "active"
          ? defaultExpiry
          : null
        : data.expiresAt
          ? new Date(data.expiresAt)
          : null;

    await db
      .insert(memberships)
      .values({
        userId,
        memberTypeId,
        status: data.status,
        startsAt,
        expiresAt,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: memberships.userId,
        set: {
          memberTypeId,
          status: data.status,
          ...(data.startsAt !== undefined ? { startsAt } : {}),
          expiresAt,
          updatedAt: now,
        },
      });

    if (data.clubRoles !== undefined) {
      let rolesMap = opts?.clubRolesBySlug;
      if (!rolesMap) {
        const allRoles = await db.select({ id: clubRoles.id, slug: clubRoles.slug }).from(clubRoles);
        rolesMap = new Map(allRoles.map((r) => [r.slug, r.id]));
      }
      await db.delete(clubRoleAssignments).where(eq(clubRoleAssignments.userId, userId));
      const matchedRoleIds = Array.from(
        new Set(data.clubRoles.map((slug) => rolesMap!.get(slug)).filter((id): id is string => Boolean(id))),
      );
      if (matchedRoleIds.length > 0) {
        await db.insert(clubRoleAssignments).values(
          matchedRoleIds.map((roleId) => ({ roleId, userId })),
        );
      }
    }

    if (data.waiverAcceptedAt) {
      await db.insert(waiverAcceptances).values({
        userId,
        waiverVersion: data.waiverVersion ?? "migrated",
        acceptedAt: new Date(data.waiverAcceptedAt),
      });
    }

    await ensureDefaultMailingSubscriptions(db, userId);

    return { created, restored, userId, email: data.email, status: data.status };
  }

  app.post("/api/v1/admin/members", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = AdminUpsertMemberSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid member payload", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    const result = await upsertAdminMemberRecord(data);

    await logAudit(db, {
      actorUserId: actor.userId,
      action: result.created ? "member.created" : result.restored ? "member.restored" : "member.updated",
      targetType: "user",
      targetId: result.userId,
      metadata: { email: data.email, status: data.status, role: data.role, restored: result.restored },
    });

    return c.json(
      {
        ok: true,
        created: result.created,
        restored: result.restored,
        userId: result.userId,
        email: result.email,
        status: result.status,
      },
      result.created ? 201 : 200,
    );
  });

  app.post("/api/v1/admin/members/bulk", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody<unknown>(c);
    const parsedOuter = AdminBulkUpsertMembersSchema.safeParse(body);
    if (!parsedOuter.success) {
      return c.json(
        {
          error: "Provide { members: [...] } or an array of 1 to 500 member objects",
          details: parsedOuter.error.flatten(),
        },
        400,
      );
    }

    const [allTypes, allRoles] = await Promise.all([
      db
        .select({ id: memberTypes.id, slug: memberTypes.slug, priceCents: memberTypes.priceCents })
        .from(memberTypes)
        .orderBy(asc(memberTypes.priceCents)),
      db.select({ id: clubRoles.id, slug: clubRoles.slug }).from(clubRoles),
    ]);
    const memberTypesBySlug = new Map(allTypes.map((mt) => [mt.slug, mt.id]));
    const defaultMemberTypeId = allTypes[0]?.id ?? null;
    const clubRolesBySlug = new Map(allRoles.map((r) => [r.slug, r.id]));

    const rawItems = parsedOuter.data.members;
    const restoreDeleted = parsedOuter.data.restoreDeleted;
    let created = 0;
    let updated = 0;
    let restored = 0;
    const errors: Array<{ index: number; email?: string; error: string }> = [];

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
        errors.push({
          index: i,
          ...(rawEmail ? { email: rawEmail } : {}),
          error: fieldMsg || flat.formErrors.join("; ") || "Invalid member row",
        });
        continue;
      }

      try {
        const res = await upsertAdminMemberRecord(parsedItem.data, {
          memberTypesBySlug,
          defaultMemberTypeId,
          clubRolesBySlug,
          restoreDeleted,
        });
        if (res.created) created += 1;
        else updated += 1;
        if (res.restored) restored += 1;
      } catch (err) {
        errors.push({
          index: i,
          email: parsedItem.data.email,
          error: err instanceof Error ? err.message : "Failed to upsert member",
        });
      }
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "members.bulk_upserted",
      targetType: "user",
      targetId: null,
      metadata: {
        total: rawItems.length,
        created,
        updated,
        restored,
        failed: errors.length,
      },
    });

    return c.json({
      ok: errors.length === 0,
      total: rawItems.length,
      created,
      updated,
      restored,
      failed: errors.length,
      errors,
    });
  });

  // Soft-delete member(s) into the Deleted section (no permanent delete exposed)
  app.post("/api/v1/admin/members/delete", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = AdminSoftDeleteMembersSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid soft-delete payload", details: parsed.error.flatten() }, 400);
    }

    const reqIds = Array.from(new Set(parsed.data.userIds ?? []));
    const reqEmails = Array.from(new Set(parsed.data.emails ?? []));

    const targetConditions = [];
    if (reqIds.length > 0) targetConditions.push(inArray(users.id, reqIds));
    if (reqEmails.length > 0) targetConditions.push(inArray(users.email, reqEmails));

    const matchedUsers = await db
      .select({
        id: users.id,
        email: users.email,
        role: users.role,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(targetConditions.length === 1 ? targetConditions[0] : or(...targetConditions));

    const byId = new Map(matchedUsers.map((u) => [u.id, u]));
    const byEmail = new Map(matchedUsers.map((u) => [u.email.toLowerCase(), u]));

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

    const [{ count: activeAdminCount }] = await db
      .select({ count: sql<number>`cast(count(*) as integer)` })
      .from(users)
      .where(and(eq(users.role, "admin"), isNull(users.deletedAt)));
    let remainingAdmins = Number(activeAdminCount ?? 0);

    const eligibleIds: string[] = [];
    const eligibleEmails: string[] = [];

    for (const cand of candidates) {
      if (cand.id === actor.userId) {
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
      await db
        .update(users)
        .set({ deletedAt: now, updatedAt: now })
        .where(inArray(users.id, eligibleIds));

      // Immediately revoke browser sessions & OAuth refresh tokens for soft-deleted members
      await db.delete(sessions).where(inArray(sessions.userId, eligibleIds));
      await db
        .update(oauthRefreshTokens)
        .set({ revokedAt: now })
        .where(and(inArray(oauthRefreshTokens.userId, eligibleIds), isNull(oauthRefreshTokens.revokedAt)));

      await logAudit(db, {
        actorUserId: actor.userId,
        action: "members.soft_deleted",
        targetType: "user",
        targetId: eligibleIds.length === 1 ? eligibleIds[0] : null,
        metadata: { count: eligibleIds.length, emails: eligibleEmails.slice(0, 50) },
      });
    }

    if (eligibleIds.length === 0 && errors.length > 0) {
      return c.json(
        {
          ok: false,
          error: errors[0].error,
          deleted: 0,
          failed: errors.length,
          deletedUserIds: [],
          errors,
        },
        400,
      );
    }

    return c.json({
      ok: errors.length === 0,
      deleted: eligibleIds.length,
      failed: errors.length,
      deletedUserIds: eligibleIds,
      errors,
    });
  });

  // Restore soft-deleted member(s) back to the active roster
  app.post("/api/v1/admin/members/restore", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = AdminRestoreMembersSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid restore payload", details: parsed.error.flatten() }, 400);
    }

    const reqIds = Array.from(new Set(parsed.data.userIds ?? []));
    const reqEmails = Array.from(new Set(parsed.data.emails ?? []));

    const targetConditions = [];
    if (reqIds.length > 0) targetConditions.push(inArray(users.id, reqIds));
    if (reqEmails.length > 0) targetConditions.push(inArray(users.email, reqEmails));

    const matchedUsers = await db
      .select({ id: users.id, email: users.email, deletedAt: users.deletedAt })
      .from(users)
      .where(targetConditions.length === 1 ? targetConditions[0] : or(...targetConditions));

    const byId = new Map(matchedUsers.map((u) => [u.id, u]));
    const byEmail = new Map(matchedUsers.map((u) => [u.email.toLowerCase(), u]));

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
      await db
        .update(users)
        .set({ deletedAt: null, updatedAt: now })
        .where(inArray(users.id, toRestoreIds));

      await logAudit(db, {
        actorUserId: actor.userId,
        action: "members.restored",
        targetType: "user",
        targetId: toRestoreIds.length === 1 ? toRestoreIds[0] : null,
        metadata: { count: toRestoreIds.length, emails: toRestoreEmails.slice(0, 50) },
      });
    }

    return c.json({
      ok: errors.length === 0,
      restored: toRestoreIds.length,
      failed: errors.length,
      restoredUserIds: toRestoreIds,
      errors,
    });
  });

  app.patch("/api/v1/admin/members/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const id = c.req.param("id");
    const body = await readJsonBody<{
      role?: "member" | "coach" | "admin";
      status?: "active" | "pending" | "expired" | "canceled";
      expiresAt?: string | null;
      emailBounced?: boolean;
    }>(c);

    const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!existing) return c.json({ error: "Member not found" }, 404);

    if (body.role && existing.role === "admin" && body.role !== "admin") {
      const [{ count: adminCount }] = await db
        .select({ count: sql<number>`cast(count(*) as integer)` })
        .from(users)
        .where(and(eq(users.role, "admin"), isNull(users.deletedAt)));
      if (adminCount <= 1) {
        return c.json(
          { error: "Cannot remove the last remaining admin. Promote another member to admin first." },
          400,
        );
      }
    }

    if (body.role || body.emailBounced !== undefined) {
      await db
        .update(users)
        .set({
          role: body.role ?? existing.role,
          emailBounced: body.emailBounced ?? existing.emailBounced,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id));
    }

    if (body.status || body.expiresAt !== undefined) {
      await db
        .insert(memberships)
        .values({
          userId: id,
          status: body.status ?? "active",
          startsAt: new Date(),
          expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        })
        .onConflictDoUpdate({
          target: memberships.userId,
          set: {
            ...(body.status ? { status: body.status } : {}),
            ...(body.expiresAt !== undefined
              ? { expiresAt: body.expiresAt ? new Date(body.expiresAt) : null }
              : {}),
            updatedAt: new Date(),
          },
        });
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "member.patched",
      targetType: "user",
      targetId: id,
      metadata: body as Record<string, unknown>,
    });

    return c.json({ ok: true });
  });

  app.get("/api/v1/admin/export/members", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const format = c.req.query("format") === "csv" ? "csv" : "json";
    const includeDeleted = c.req.query("includeDeleted") === "true";

    const [rows, roleRows] = await Promise.all([
      db
        .select({
          id: users.id,
          email: users.email,
          firstName: users.firstName,
          lastName: users.lastName,
          phone: users.phone,
          role: users.role,
          membershipStatus: memberships.status,
          memberTypeSlug: memberTypes.slug,
          startsAt: memberships.startsAt,
          expiresAt: memberships.expiresAt,
          directoryOptIn: users.directoryOptIn,
          emailBounced: users.emailBounced,
          customFields: users.customFields,
          deletedAt: users.deletedAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .leftJoin(memberships, eq(memberships.userId, users.id))
        .leftJoin(memberTypes, eq(memberTypes.id, memberships.memberTypeId))
        .where(includeDeleted ? undefined : isNull(users.deletedAt))
        .orderBy(asc(users.lastName), asc(users.firstName)),
      db
        .select({
          userId: clubRoleAssignments.userId,
          slug: clubRoles.slug,
        })
        .from(clubRoleAssignments)
        .innerJoin(clubRoles, eq(clubRoles.id, clubRoleAssignments.roleId))
        .orderBy(asc(clubRoles.sortOrder), asc(clubRoles.slug)),
    ]);

    const roleSlugsByUser = new Map<string, string[]>();
    for (const rr of roleRows) {
      const list = roleSlugsByUser.get(rr.userId) ?? [];
      list.push(rr.slug);
      roleSlugsByUser.set(rr.userId, list);
    }

    const enrichedRows = rows.map((r) => {
      const resolvedStatus = r.membershipStatus ?? "pending";
      return {
        ...r,
        status: resolvedStatus,
        membershipStatus: resolvedStatus,
        clubRoles: roleSlugsByUser.get(r.id) ?? [],
      };
    });

    if (format === "csv") {
      const headers = [
        "id",
        "email",
        "first_name",
        "last_name",
        "phone",
        "role",
        "membership_status",
        "member_type_slug",
        "starts_at",
        "expires_at",
        "directory_opt_in",
        "email_bounced",
        "club_roles",
        "custom_fields_json",
      ];
      const lines = [
        headers.join(","),
        ...enrichedRows.map((r) =>
          [
            r.id,
            r.email,
            r.firstName,
            r.lastName,
            r.phone,
            r.role,
            r.status,
            r.memberTypeSlug ?? "",
            r.startsAt?.toISOString() ?? "",
            r.expiresAt?.toISOString() ?? "",
            r.directoryOptIn,
            r.emailBounced,
            r.clubRoles.join(","),
            JSON.stringify(r.customFields ?? {}),
          ]
            .map(csvEscape)
            .join(","),
        ),
      ];
      return new Response(lines.join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="clubroster-members.csv"',
        },
      });
    }

    return c.json({
      exportedAt: new Date().toISOString(),
      count: enrichedRows.length,
      members: enrichedRows,
    });
  });

  app.get("/api/v1/admin/member-types", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const rows = await db
      .select()
      .from(memberTypes)
      .orderBy(asc(memberTypes.priceCents), asc(memberTypes.name));

    return c.json({ memberTypes: rows });
  });

  app.post("/api/v1/admin/member-types", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = CreateMemberTypeSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid membership tier", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    const [existing] = await db
      .select({ id: memberTypes.id })
      .from(memberTypes)
      .where(eq(memberTypes.slug, data.slug))
      .limit(1);
    if (existing) {
      return c.json({ error: `A membership tier with slug "${data.slug}" already exists.` }, 409);
    }

    const [created] = await db
      .insert(memberTypes)
      .values({
        slug: data.slug,
        name: data.name,
        description: data.description,
        priceCents: data.priceCents,
        billingInterval: data.billingInterval,
        fixedExpiresAt: data.fixedExpiresAt ? new Date(data.fixedExpiresAt) : null,
        availableFrom: data.availableFrom ? new Date(data.availableFrom) : null,
        availableUntil: data.availableUntil ? new Date(data.availableUntil) : null,
        stripePriceId: data.stripePriceId ?? null,
        active: data.active,
      })
      .returning();

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "member_type.created",
      targetType: "member_type",
      targetId: created.id,
      metadata: { slug: created.slug, priceCents: created.priceCents },
    });

    return c.json({ memberType: created }, 201);
  });

  app.patch("/api/v1/admin/member-types/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const body = await readJsonBody(c);
    const parsed = UpdateMemberTypeSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid membership tier update", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;

    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = data.name;
    if (data.description !== undefined) patch.description = data.description;
    if (data.priceCents !== undefined) patch.priceCents = data.priceCents;
    if (data.billingInterval !== undefined) patch.billingInterval = data.billingInterval;
    if (data.fixedExpiresAt !== undefined) {
      patch.fixedExpiresAt = data.fixedExpiresAt ? new Date(data.fixedExpiresAt) : null;
    }
    if (data.availableFrom !== undefined) {
      patch.availableFrom = data.availableFrom ? new Date(data.availableFrom) : null;
    }
    if (data.availableUntil !== undefined) {
      patch.availableUntil = data.availableUntil ? new Date(data.availableUntil) : null;
    }
    if (data.stripePriceId !== undefined) patch.stripePriceId = data.stripePriceId;
    if (data.active !== undefined) patch.active = data.active;

    const [updated] = await db
      .update(memberTypes)
      .set(patch)
      .where(eq(memberTypes.id, id))
      .returning();

    if (!updated) return c.json({ error: "Membership tier not found" }, 404);

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "member_type.updated",
      targetType: "member_type",
      targetId: id,
      metadata: patch,
    });

    return c.json({ memberType: updated });
  });

  app.delete("/api/v1/admin/member-types/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [deleted] = await db.delete(memberTypes).where(eq(memberTypes.id, id)).returning();
    if (!deleted) return c.json({ error: "Membership tier not found" }, 404);

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "member_type.deleted",
      targetType: "member_type",
      targetId: id,
      metadata: { slug: deleted.slug },
    });

    return c.json({ ok: true });
  });

  // ---- Custom Club Roles / Board Positions ----

  const slugifyRole = (title: string) =>
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || `role-${Date.now()}`;

  const loadRolesWithMembers = async (publicOnly: boolean) => {
    const rolesList = await db
      .select()
      .from(clubRoles)
      .where(publicOnly ? eq(clubRoles.isPublic, true) : undefined)
      .orderBy(asc(clubRoles.sortOrder), asc(clubRoles.title));

    if (rolesList.length === 0) return [];

    const assignments = await db
      .select({
        roleId: clubRoleAssignments.roleId,
        userId: users.id,
        firstName: users.firstName,
        lastName: users.lastName,
        email: users.email,
        systemRole: users.role,
        membershipStatus: memberships.status,
      })
      .from(clubRoleAssignments)
      .innerJoin(users, eq(users.id, clubRoleAssignments.userId))
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .where(isNull(users.deletedAt))
      .orderBy(asc(users.lastName), asc(users.firstName));

    const membersByRole = new Map<
      string,
      Array<{
        id: string;
        firstName: string;
        lastName: string;
        email?: string;
        role?: string;
        membershipStatus?: string | null;
      }>
    >();

    for (const a of assignments) {
      const list = membersByRole.get(a.roleId) ?? [];
      list.push(
        publicOnly
          ? { id: a.userId, firstName: a.firstName, lastName: a.lastName }
          : {
              id: a.userId,
              firstName: a.firstName,
              lastName: a.lastName,
              email: a.email,
              role: a.systemRole,
              membershipStatus: a.membershipStatus ?? "pending",
            },
      );
      membersByRole.set(a.roleId, list);
    }

    return rolesList.map((r) => ({
      ...r,
      members: membersByRole.get(r.id) ?? [],
    }));
  };

  app.get("/api/v1/roles", async (c) => {
    const roles = await loadRolesWithMembers(true);
    return c.json({ roles });
  });

  app.get("/api/v1/admin/roles", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const roles = await loadRolesWithMembers(false);
    return c.json({ roles });
  });

  app.post("/api/v1/admin/roles", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = CreateClubRoleSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid club role", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    const slug = data.slug ?? slugifyRole(data.title);

    const [existing] = await db
      .select({ id: clubRoles.id })
      .from(clubRoles)
      .where(eq(clubRoles.slug, slug))
      .limit(1);
    if (existing) {
      return c.json({ error: `A club role with slug "${slug}" already exists.` }, 409);
    }

    const uniqueUserIds = Array.from(new Set(data.userIds ?? []));
    if (uniqueUserIds.length > 0) {
      const validUsers = await db
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.id, uniqueUserIds));
      if (validUsers.length !== uniqueUserIds.length) {
        return c.json({ error: "One or more assigned members were not found." }, 400);
      }
    }

    const [created] = await db
      .insert(clubRoles)
      .values({
        slug,
        title: data.title,
        description: data.description,
        sortOrder: data.sortOrder,
        isPublic: data.isPublic,
        showInContact: data.showInContact,
      })
      .returning();

    if (uniqueUserIds.length > 0) {
      await db.insert(clubRoleAssignments).values(
        uniqueUserIds.map((userId) => ({
          roleId: created.id,
          userId,
        })),
      );
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "club_role.created",
      targetType: "club_role",
      targetId: created.id,
      metadata: { slug, title: created.title, assignedCount: uniqueUserIds.length },
    });

    const all = await loadRolesWithMembers(false);
    const roleWithMembers = all.find((r) => r.id === created.id) ?? { ...created, members: [] };
    return c.json({ role: roleWithMembers }, 201);
  });

  app.patch("/api/v1/admin/roles/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const body = await readJsonBody(c);
    const parsed = UpdateClubRoleSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid club role update", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;

    const [existing] = await db.select().from(clubRoles).where(eq(clubRoles.id, id)).limit(1);
    if (!existing) return c.json({ error: "Club role not found" }, 404);

    if (data.userIds !== undefined) {
      const uniqueUserIds = Array.from(new Set(data.userIds));
      if (uniqueUserIds.length > 0) {
        const validUsers = await db
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.id, uniqueUserIds));
        if (validUsers.length !== uniqueUserIds.length) {
          return c.json({ error: "One or more assigned members were not found." }, 400);
        }
      }
      await db.delete(clubRoleAssignments).where(eq(clubRoleAssignments.roleId, id));
      if (uniqueUserIds.length > 0) {
        await db.insert(clubRoleAssignments).values(
          uniqueUserIds.map((userId) => ({
            roleId: id,
            userId,
          })),
        );
      }
    }

    const patch: Record<string, unknown> = {};
    if (data.title !== undefined) patch.title = data.title;
    if (data.description !== undefined) patch.description = data.description;
    if (data.sortOrder !== undefined) patch.sortOrder = data.sortOrder;
    if (data.isPublic !== undefined) patch.isPublic = data.isPublic;
    if (data.showInContact !== undefined) patch.showInContact = data.showInContact;

    if (Object.keys(patch).length > 0) {
      await db.update(clubRoles).set(patch).where(eq(clubRoles.id, id));
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "club_role.updated",
      targetType: "club_role",
      targetId: id,
      metadata: { ...patch, ...(data.userIds !== undefined ? { userIds: data.userIds } : {}) },
    });

    const all = await loadRolesWithMembers(false);
    const updated = all.find((r) => r.id === id);
    return c.json({ role: updated });
  });

  app.delete("/api/v1/admin/roles/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [deleted] = await db.delete(clubRoles).where(eq(clubRoles.id, id)).returning();
    if (!deleted) return c.json({ error: "Club role not found" }, 404);

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "club_role.deleted",
      targetType: "club_role",
      targetId: id,
      metadata: { slug: deleted.slug, title: deleted.title },
    });

    return c.json({ ok: true });
  });

  app.get("/api/v1/admin/audit-logs", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const logs = await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(100);

    return c.json({ logs });
  });
}
