import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import {
  AcceptWaiverSchema,
  AdminUpsertMemberSchema,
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
import { requireAuth, requireRole } from "../../lib/auth-context.js";
import { randomToken } from "../../lib/crypto.js";
import { logAudit } from "../../lib/audit.js";

function csvEscape(value: unknown): string {
  const str = value == null ? "" : String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export async function ensureDefaultMailingSubscriptions(db: Database, userId: string): Promise<void> {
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

export function registerMemberRoutes(app: FastifyInstance, deps: { db: Database }) {
  const { db } = deps;

  app.get(
    "/api/v1/members/types",
    {
      schema: {
        tags: ["members"],
        summary: "List active membership types (public)",
      },
    },
    async (_req, reply) => {
      const types = await db
        .select()
        .from(memberTypes)
        .where(eq(memberTypes.active, true))
        .orderBy(asc(memberTypes.priceCents));

      return reply.send({ memberTypes: types });
    },
  );

  app.patch(
    "/api/v1/members/me",
    {
      schema: {
        tags: ["members"],
        summary: "Update the signed-in member's profile and custom fields",
      },
    },
    async (req, reply) => {
      const actor = requireAuth(req, reply);
      if (!actor) return;

      const parsed = UpdateProfileSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid profile data", details: parsed.error.flatten() });
      }

      const [existing] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!existing) return reply.code(404).send({ error: "User not found" });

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

      return reply.send({ user: updated });
    },
  );

  app.post(
    "/api/v1/members/me/waiver",
    {
      schema: {
        tags: ["members"],
        summary: "Record signed club waiver / joining agreement for current member",
      },
    },
    async (req, reply) => {
      const actor = requireAuth(req, reply);
      if (!actor) return;

      const parsed = AcceptWaiverSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid waiver payload" });
      }

      const [waiver] = await db
        .insert(waiverAcceptances)
        .values({
          userId: actor.userId,
          waiverVersion: parsed.data.waiverVersion,
          ipAddress: req.ip,
        })
        .returning();

      return reply.code(201).send({ waiver });
    },
  );

  app.get(
    "/api/v1/members/directory",
    {
      schema: {
        tags: ["members"],
        summary: "Members-only opt-in directory",
      },
    },
    async (req, reply) => {
      const actor = requireAuth(req, reply);
      if (!actor) return;
      if (actor.membershipStatus !== "active" && actor.role === "member") {
        return reply.code(403).send({ error: "Active membership required to view the member directory" });
      }

      const q = ((req.query as { q?: string }).q ?? "").trim();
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
                  ilike(users.firstName, `%${q}%`),
                  ilike(users.lastName, `%${q}%`),
                  ilike(users.email, `%${q}%`),
                )
              : undefined,
          ),
        )
        .orderBy(asc(users.lastName), asc(users.firstName))
        .limit(200);

      return reply.send({ members: rows });
    },
  );

  app.get(
    "/api/v1/members/search",
    {
      schema: {
        tags: ["members"],
        summary: "Fast typeahead search across all club members (coach & admin only)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["coach", "admin"]);
      if (!actor) return;

      const q = ((req.query as { q?: string }).q ?? "").trim();
      const rows = await db
        .select({
          id: users.id,
          firstName: users.firstName,
          lastName: users.lastName,
          email: users.email,
          role: users.role,
          membershipStatus: memberships.status,
          expiresAt: memberships.expiresAt,
          waiverCount: sql<number>`(select count(*)::int from waiver_acceptances w where w.user_id = ${users.id})`,
        })
        .from(users)
        .leftJoin(memberships, eq(memberships.userId, users.id))
        .where(
          q
            ? or(
                ilike(users.firstName, `%${q}%`),
                ilike(users.lastName, `%${q}%`),
                ilike(users.email, `%${q}%`),
                sql`(${users.firstName} || ' ' || ${users.lastName}) ILIKE ${`%${q}%`}`,
              )
            : undefined,
        )
        .orderBy(asc(users.lastName), asc(users.firstName))
        .limit(25);

      return reply.send({
        members: rows.map((r) => ({
          ...r,
          membershipStatus: r.membershipStatus ?? "pending",
          hasWaiver: r.waiverCount > 0,
        })),
      });
    },
  );

  app.get(
    "/api/v1/admin/members",
    {
      schema: {
        tags: ["admin"],
        summary: "List members and summary counts (admin only)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["admin"]);
      if (!actor) return;

      const { status, q } = req.query as { status?: string; q?: string };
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
            q?.trim()
              ? or(
                  ilike(users.firstName, `%${q.trim()}%`),
                  ilike(users.lastName, `%${q.trim()}%`),
                  ilike(users.email, `%${q.trim()}%`),
                )
              : undefined,
          ),
        )
        .orderBy(desc(users.createdAt))
        .limit(500);

      const countsRows = await db
        .select({
          status: memberships.status,
          count: sql<number>`count(*)::int`,
        })
        .from(memberships)
        .groupBy(memberships.status);

      const counts: Record<string, number> = { active: 0, pending: 0, expired: 0, canceled: 0 };
      for (const c of countsRows) {
        counts[c.status] = c.count;
      }

      return reply.send({ counts, members: rows });
    },
  );

  app.post(
    "/api/v1/admin/members",
    {
      schema: {
        tags: ["admin"],
        summary: "Idempotently create or update a member by email (great for Admin UI & LLM-driven migrations)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["admin"]);
      if (!actor) return;

      const parsed = AdminUpsertMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid member payload", details: parsed.error.flatten() });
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
        const [defaultMt] = await db.select().from(memberTypes).orderBy(asc(memberTypes.priceCents)).limit(1);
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

      return reply.code(created ? 201 : 200).send({
        ok: true,
        created,
        userId,
        email: data.email,
        status: data.status,
      });
    },
  );

  app.patch(
    "/api/v1/admin/members/:id",
    {
      schema: {
        tags: ["admin"],
        summary: "Update a member's role, membership status, or expiry (admin only)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["admin"]);
      if (!actor) return;

      const { id } = req.params as { id: string };
      const body = req.body as {
        role?: "member" | "coach" | "admin";
        status?: "active" | "pending" | "expired" | "canceled";
        expiresAt?: string | null;
        emailBounced?: boolean;
      };

      const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
      if (!existing) return reply.code(404).send({ error: "Member not found" });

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

      return reply.send({ ok: true });
    },
  );

  app.get(
    "/api/v1/admin/export/members",
    {
      schema: {
        tags: ["admin"],
        summary: "Export full member roster as JSON or CSV (admin only)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["admin"]);
      if (!actor) return;

      const format = (req.query as { format?: string }).format === "csv" ? "csv" : "json";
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
        reply.header("Content-Type", "text/csv; charset=utf-8");
        reply.header("Content-Disposition", 'attachment; filename="clubroster-members.csv"');
        return reply.send(lines.join("\n"));
      }

      return reply.send({ exportedAt: new Date().toISOString(), count: rows.length, members: rows });
    },
  );

  app.get(
    "/api/v1/admin/audit-logs",
    {
      schema: {
        tags: ["admin"],
        summary: "List recent audit logs (admin only)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["admin"]);
      if (!actor) return;

      const logs = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(100);

      return reply.send({ logs });
    },
  );
}
