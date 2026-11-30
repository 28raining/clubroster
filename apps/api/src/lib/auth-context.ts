import type { FastifyRequest, FastifyReply } from "fastify";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Database } from "../db/index.js";
import { apiKeys, memberships, sessions, users } from "../db/schema.js";
import { sha256, verifyBearerToken } from "./crypto.js";
import type { AppConfig } from "../config.js";

export const SESSION_COOKIE_NAME = "cr_session";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 90; // 90-day sliding session

export interface AuthActor {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: "member" | "coach" | "admin";
  membershipStatus: "active" | "pending" | "expired" | "canceled";
  viaApiKey?: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    actor: AuthActor | null;
  }
}

async function loadActorByUserId(db: Database, userId: string, viaApiKey = false): Promise<AuthActor | null> {
  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
      role: users.role,
      membershipStatus: memberships.status,
      expiresAt: memberships.expiresAt,
    })
    .from(users)
    .leftJoin(memberships, eq(memberships.userId, users.id))
    .where(eq(users.id, userId))
    .limit(1);

  if (!row) return null;

  let status = (row.membershipStatus ?? "pending") as AuthActor["membershipStatus"];
  if (status === "active" && row.expiresAt && row.expiresAt.getTime() < Date.now()) {
    status = "expired";
  }

  return {
    userId: row.id,
    email: row.email,
    firstName: row.firstName,
    lastName: row.lastName,
    role: row.role as AuthActor["role"],
    membershipStatus: status,
    viaApiKey,
  };
}

export async function resolveAuthActor(
  req: FastifyRequest,
  reply: FastifyReply,
  db: Database,
  config: AppConfig,
): Promise<AuthActor | null> {
  // 1. Admin API key (X-API-Key or Authorization: ApiKey ...)
  const rawApiKey =
    (typeof req.headers["x-api-key"] === "string" ? req.headers["x-api-key"].trim() : null) ??
    (req.headers.authorization?.startsWith("ApiKey ")
      ? req.headers.authorization.slice("ApiKey ".length).trim()
      : null);

  if (rawApiKey) {
    const keyHash = sha256(rawApiKey);
    const [keyRow] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
      .limit(1);

    if (keyRow) {
      await db
        .update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeys.id, keyRow.id));

      if (keyRow.createdBy) {
        const actor = await loadActorByUserId(db, keyRow.createdBy, true);
        if (actor) return { ...actor, role: "admin", viaApiKey: true };
      }
      return {
        userId: keyRow.id,
        email: `apikey+${keyRow.keyPrefix}@clubroster.local`,
        firstName: "API",
        lastName: keyRow.name,
        role: "admin",
        membershipStatus: "active",
        viaApiKey: true,
      };
    }
    return null;
  }

  // 2. Bearer token (for future iOS/Android apps and programmatic clients)
  if (req.headers.authorization?.startsWith("Bearer ")) {
    const token = req.headers.authorization.slice("Bearer ".length).trim();
    const payload = verifyBearerToken(token, config.JWT_SECRET);
    if (payload) {
      return loadActorByUserId(db, payload.sub);
    }
    return null;
  }

  // 3. Long-lived sliding HTTP-only session cookie
  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const tokenHash = sha256(cookieToken);
    const now = new Date();
    const [session] = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);

    if (session) {
      // Sliding refresh if older than 24h since last_seen_at
      if (now.getTime() - session.lastSeenAt.getTime() > 1000 * 60 * 60 * 24) {
        const nextExpiry = new Date(now.getTime() + SESSION_TTL_MS);
        await db
          .update(sessions)
          .set({ lastSeenAt: now, expiresAt: nextExpiry })
          .where(eq(sessions.id, session.id));
        reply.setCookie(SESSION_COOKIE_NAME, cookieToken, {
          httpOnly: true,
          sameSite: "lax",
          secure: config.NODE_ENV === "production",
          path: "/",
          expires: nextExpiry,
        });
      }
      return loadActorByUserId(db, session.userId);
    }
  }

  return null;
}

export function requireAuth(req: FastifyRequest, reply: FastifyReply): AuthActor | null {
  if (!req.actor) {
    reply.code(401).send({ error: "Authentication required" });
    return null;
  }
  return req.actor;
}

export function requireRole(
  req: FastifyRequest,
  reply: FastifyReply,
  allowed: Array<AuthActor["role"]>,
): AuthActor | null {
  const actor = requireAuth(req, reply);
  if (!actor) return null;
  if (!allowed.includes(actor.role)) {
    reply.code(403).send({ error: `Requires role: ${allowed.join(" or ")}` });
    return null;
  }
  return actor;
}
