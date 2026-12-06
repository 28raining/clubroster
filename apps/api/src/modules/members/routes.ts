import type { Hono } from "hono";
import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import {
  AcceptWaiverSchema,
  AdminUpsertMemberSchema,
  CreateMemberTypeSchema,
  UpdateMemberTypeSchema,
  UpdateProfileSchema,
} from "@clubroster/shared";
import type { Database } from "../../db/index.js";
import {
  auditLogs,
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
    const types = await db
      .select()
      .from(memberTypes)
      .where(eq(memberTypes.active, true))
      .orderBy(asc(memberTypes.priceCents));

    return c.json({ memberTypes: types });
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
        q
          ? or(
              sql`lower(${users.firstName}) like ${pattern}`,
              sql`lower(${users.lastName}) like ${pattern}`,
              sql`lower(${users.email}) like ${pattern}`,
              sql`lower(${users.firstName} || ' ' || ${users.lastName}) like ${pattern}`,
            )
          : undefined,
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

    const status = c.req.query("status");
    const q = (c.req.query("q") ?? "").trim().toLowerCase();
    const pattern = `%${q}%`;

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
      .where(
        and(
          status ? eq(memberships.status, status) : undefined,
          q
            ? or(
                sql`lower(${users.firstName}) like ${pattern}`,
                sql`lower(${users.lastName}) like ${pattern}`,
                sql`lower(${users.email}) like ${pattern}`,
              )
            : undefined,
        ),
      )
      .orderBy(desc(users.createdAt))
      .limit(500);

    const countsRows = await db
      .select({
        status: memberships.status,
        count: sql<number>`cast(count(*) as integer)`,
      })
      .from(memberships)
      .groupBy(memberships.status);

    const counts: Record<string, number> = { active: 0, pending: 0, expired: 0, canceled: 0 };
    for (const row of countsRows) {
      counts[row.status] = Number(row.count);
    }

    return c.json({ counts, members: rows });
  });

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

    let memberTypeId: string | null = null;
    if (data.memberTypeSlug) {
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

    if (existing) {
      userId = existing.id;
      await db
        .update(users)
        .set({
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone !== undefined ? data.phone : existing.phone,
          role: data.role,
          directoryOptIn: data.directoryOptIn ?? existing.directoryOptIn,
          customFields: data.customFields
            ? { ...existing.customFields, ...data.customFields }
            : existing.customFields,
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
          customFields: data.customFields ?? {},
        })
        .returning();
      userId = inserted.id;
    }

    const now = new Date();
    const defaultExpiry = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 365);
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
        startsAt: now,
        expiresAt,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: memberships.userId,
        set: {
          memberTypeId,
          status: data.status,
          expiresAt,
          updatedAt: now,
        },
      });

    if (data.waiverAcceptedAt) {
      await db.insert(waiverAcceptances).values({
        userId,
        waiverVersion: data.waiverVersion ?? "migrated",
        acceptedAt: new Date(data.waiverAcceptedAt),
      });
    }

    await ensureDefaultMailingSubscriptions(db, userId);

    await logAudit(db, {
      actorUserId: actor.viaApiKey ? null : actor.userId,
      action: created ? "member.created" : "member.updated",
      targetType: "user",
      targetId: userId,
      metadata: { email: data.email, status: data.status, role: data.role },
    });

    return c.json(
      {
        ok: true,
        created,
        userId,
        email: data.email,
        status: data.status,
      },
      created ? 201 : 200,
    );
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
      actorUserId: actor.viaApiKey ? null : actor.userId,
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
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        phone: users.phone,
        role: users.role,
        membershipStatus: memberships.status,
        expiresAt: memberships.expiresAt,
        directoryOptIn: users.directoryOptIn,
        emailBounced: users.emailBounced,
        customFields: users.customFields,
        createdAt: users.createdAt,
      })
      .from(users)
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .orderBy(asc(users.lastName), asc(users.firstName));

    if (format === "csv") {
      const headers = [
        "id",
        "email",
        "first_name",
        "last_name",
        "phone",
        "role",
        "membership_status",
        "expires_at",
        "directory_opt_in",
        "email_bounced",
        "custom_fields_json",
      ];
      const lines = [
        headers.join(","),
        ...rows.map((r) =>
          [
            r.id,
            r.email,
            r.firstName,
            r.lastName,
            r.phone,
            r.role,
            r.membershipStatus ?? "pending",
            r.expiresAt?.toISOString() ?? "",
            r.directoryOptIn,
            r.emailBounced,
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

    return c.json({ exportedAt: new Date().toISOString(), count: rows.length, members: rows });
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
        stripePriceId: data.stripePriceId ?? null,
        active: data.active,
      })
      .returning();

    await logAudit(db, {
      actorUserId: actor.viaApiKey ? null : actor.userId,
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
    if (data.stripePriceId !== undefined) patch.stripePriceId = data.stripePriceId;
    if (data.active !== undefined) patch.active = data.active;

    const [updated] = await db
      .update(memberTypes)
      .set(patch)
      .where(eq(memberTypes.id, id))
      .returning();

    if (!updated) return c.json({ error: "Membership tier not found" }, 404);

    await logAudit(db, {
      actorUserId: actor.viaApiKey ? null : actor.userId,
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
      actorUserId: actor.viaApiKey ? null : actor.userId,
      action: "member_type.deleted",
      targetType: "member_type",
      targetId: id,
      metadata: { slug: deleted.slug },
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
