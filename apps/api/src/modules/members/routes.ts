import type { Hono } from "hono";
import { and, asc, desc, eq, gte, inArray, isNull, or, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  AcceptWaiverSchema,
  AdminPatchMemberSchema,
  CreateClubRoleSchema,
  CreateMemberTypeSchema,
  UpdateClubRoleSchema,
  UpdateMemberTypeSchema,
  UpdateProfileSchema,
} from "@clubroster/shared";
import type { Database } from "../../db/index.js";
import {
  auditLogs,
  clubRoleAssignments,
  clubRoles,
  mailingLists,
  mailingListSubscriptions,
  memberships,
  memberTypes,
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
import {
  bulkUpsertAdminMembers,
  listAdminMembers,
  resolveMembershipStatus,
  restoreAdminMembers,
  softDeleteAdminMembers,
  upsertSingleAdminMember,
} from "./service.js";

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
        gender: parsed.data.gender !== undefined ? parsed.data.gender : existing.gender,
        directoryOptIn: parsed.data.directoryOptIn ?? existing.directoryOptIn,
        emailUnsubscribed: parsed.data.emailUnsubscribed ?? existing.emailUnsubscribed,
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
    const now = new Date();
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
          or(isNull(memberships.expiresAt), gte(memberships.expiresAt, now)),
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

    const nowMs = Date.now();
    return c.json({
      members: rows.map((r) => ({
        ...r,
        membershipStatus: resolveMembershipStatus(r.membershipStatus, r.expiresAt, nowMs),
        hasWaiver: Number(r.waiverCount) > 0,
      })),
    });
  });

  app.get("/api/v1/admin/members", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const limitQuery = c.req.query("limit");
    const offsetQuery = c.req.query("offset");
    const result = await listAdminMembers(db, {
      status: c.req.query("status"),
      role: c.req.query("role"),
      memberTypeSlug: c.req.query("memberTypeSlug") ?? c.req.query("tier"),
      includeDeleted: c.req.query("includeDeleted") === "true",
      q: c.req.query("q"),
      limit: limitQuery !== undefined && limitQuery.trim() !== "" ? Number(limitQuery) : undefined,
      offset:
        offsetQuery !== undefined && offsetQuery.trim() !== "" ? Number(offsetQuery) : undefined,
    });

    return c.json(result);
  });

  app.post("/api/v1/admin/members", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const res = await upsertSingleAdminMember(db, actor.userId, body);
    return c.json(res.body, res.status as 200 | 201 | 400);
  });

  app.post("/api/v1/admin/members/bulk", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody<unknown>(c);
    const res = await bulkUpsertAdminMembers(db, actor.userId, body);
    return c.json(res.body, res.status as 200 | 400);
  });

  // Soft-delete member(s) into the Deleted section (no permanent delete exposed)
  app.post("/api/v1/admin/members/delete", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const res = await softDeleteAdminMembers(db, actor.userId, body);
    return c.json(res.body, res.status as 200 | 400);
  });

  // Restore soft-deleted member(s) back to the active roster
  app.post("/api/v1/admin/members/restore", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const res = await restoreAdminMembers(db, actor.userId, body);
    return c.json(res.body, res.status as 200 | 400);
  });

  app.patch("/api/v1/admin/members/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const id = c.req.param("id");
    const rawBody = await readJsonBody(c);
    const parsed = AdminPatchMemberSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: "Invalid member update payload", details: parsed.error.flatten() }, 400);
    }
    const body = parsed.data;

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

    if (body.email && body.email !== existing.email.toLowerCase()) {
      const [conflict] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, body.email))
        .limit(1);
      if (conflict && conflict.id !== id) {
        return c.json({ error: "Another member already uses that email address." }, 409);
      }
    }

    let resolvedMemberTypeId: string | null | undefined = undefined;
    if (body.memberTypeSlug !== undefined) {
      if (body.memberTypeSlug === null) {
        resolvedMemberTypeId = null;
      } else {
        const [mt] = await db
          .select({ id: memberTypes.id })
          .from(memberTypes)
          .where(eq(memberTypes.slug, body.memberTypeSlug))
          .limit(1);
        resolvedMemberTypeId = mt?.id ?? null;
      }
    }

    let matchedClubRoleIds: string[] | undefined = undefined;
    if (body.clubRoles !== undefined) {
      const allRoles = await db.select({ id: clubRoles.id, slug: clubRoles.slug }).from(clubRoles);
      const rolesBySlug = new Map(allRoles.map((r) => [r.slug, r.id]));
      matchedClubRoleIds = Array.from(
        new Set(
          body.clubRoles
            .map((slug) => rolesBySlug.get(slug))
            .filter((roleId): roleId is string => Boolean(roleId)),
        ),
      );
    }

    const now = new Date();
    const statements: BatchItem<"sqlite">[] = [];

    const hasUserUpdate =
      body.email !== undefined ||
      body.firstName !== undefined ||
      body.lastName !== undefined ||
      body.phone !== undefined ||
      body.gender !== undefined ||
      body.role !== undefined ||
      body.directoryOptIn !== undefined ||
      body.emailBounced !== undefined ||
      body.emailUnsubscribed !== undefined ||
      body.customFields !== undefined;

    if (hasUserUpdate) {
      statements.push(
        db
          .update(users)
          .set({
            ...(body.email !== undefined ? { email: body.email } : {}),
            ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
            ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
            ...(body.phone !== undefined ? { phone: body.phone } : {}),
            ...(body.gender !== undefined ? { gender: body.gender } : {}),
            ...(body.role !== undefined ? { role: body.role } : {}),
            ...(body.directoryOptIn !== undefined ? { directoryOptIn: body.directoryOptIn } : {}),
            ...(body.emailBounced !== undefined
              ? {
                  emailBounced: body.emailBounced,
                  ...(body.emailBounced === false ? { emailBounceReason: null } : {}),
                }
              : {}),
            ...(body.emailUnsubscribed !== undefined
              ? { emailUnsubscribed: body.emailUnsubscribed }
              : {}),
            ...(body.customFields !== undefined
              ? { customFields: { ...existing.customFields, ...body.customFields } }
              : {}),
            updatedAt: now,
          })
          .where(eq(users.id, id)),
      );
    }

    const hasMembershipUpdate =
      body.status !== undefined ||
      body.memberTypeSlug !== undefined ||
      body.startsAt !== undefined ||
      body.expiresAt !== undefined;

    if (hasMembershipUpdate) {
      const nextStartsAt =
        body.startsAt !== undefined ? (body.startsAt ? new Date(body.startsAt) : null) : now;
      const nextExpiresAt =
        body.expiresAt !== undefined ? (body.expiresAt ? new Date(body.expiresAt) : null) : null;

      statements.push(
        db
          .insert(memberships)
          .values({
            userId: id,
            memberTypeId: resolvedMemberTypeId ?? null,
            status: body.status ?? "active",
            startsAt: nextStartsAt,
            expiresAt: nextExpiresAt,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: memberships.userId,
            set: {
              ...(body.status !== undefined ? { status: body.status } : {}),
              ...(resolvedMemberTypeId !== undefined ? { memberTypeId: resolvedMemberTypeId } : {}),
              ...(body.startsAt !== undefined ? { startsAt: nextStartsAt } : {}),
              ...(body.expiresAt !== undefined ? { expiresAt: nextExpiresAt } : {}),
              updatedAt: now,
            },
          }),
      );
    }

    if (matchedClubRoleIds !== undefined) {
      statements.push(db.delete(clubRoleAssignments).where(eq(clubRoleAssignments.userId, id)));
      if (matchedClubRoleIds.length > 0) {
        statements.push(
          db
            .insert(clubRoleAssignments)
            .values(matchedClubRoleIds.map((roleId) => ({ roleId, userId: id })))
            .onConflictDoNothing(),
        );
      }
    }

    statements.push(
      db.insert(auditLogs).values({
        actorUserId: actor.userId,
        action: "member.patched",
        targetType: "user",
        targetId: id,
        metadata: body as Record<string, unknown>,
      }),
    );

    await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);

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
          gender: users.gender,
          role: users.role,
          membershipStatus: memberships.status,
          memberTypeSlug: memberTypes.slug,
          startsAt: memberships.startsAt,
          expiresAt: memberships.expiresAt,
          directoryOptIn: users.directoryOptIn,
          emailBounced: users.emailBounced,
          emailUnsubscribed: users.emailUnsubscribed,
          lastLoginAt: users.lastLoginAt,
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

    const nowMs = Date.now();
    const enrichedRows = rows.map((r) => {
      const resolvedStatus = resolveMembershipStatus(r.membershipStatus, r.expiresAt, nowMs);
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
        "gender",
        "role",
        "membership_status",
        "member_type_slug",
        "starts_at",
        "expires_at",
        "directory_opt_in",
        "email_bounced",
        "email_unsubscribed",
        "last_login_at",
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
            r.gender ?? "",
            r.role,
            r.status,
            r.memberTypeSlug ?? "",
            r.startsAt?.toISOString() ?? "",
            r.expiresAt?.toISOString() ?? "",
            r.directoryOptIn,
            r.emailBounced,
            r.emailUnsubscribed,
            r.lastLoginAt?.toISOString() ?? "",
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
