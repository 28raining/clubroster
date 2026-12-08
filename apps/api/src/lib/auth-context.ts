import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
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

export type AppEnv = {
  Variables: {
    actor: AuthActor | null;
  };
};

export type AppContext = Context<AppEnv>;

export function isSecureCookie(config: AppConfig): boolean {
  return config.APP_URL.startsWith("https://");
}

export function getClientIp(c: AppContext): string | null {
  return (
    c.req.header("cf-connecting-ip") ??
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
    null
  );
}

export async function readJsonBody<T = Record<string, unknown>>(c: AppContext): Promise<T> {
  try {
    const text = await c.req.text();
    if (!text.trim()) return {} as T;
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

async function loadActorByUserId(
  db: Database,
  userId: string,
  viaApiKey = false,
): Promise<AuthActor | null> {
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
  c: AppContext,
  db: Database,
  config: AppConfig,
): Promise<AuthActor | null> {
  const authHeader = c.req.header("authorization");

  // 1. Admin API key (X-API-Key, Authorization: ApiKey ..., or Authorization: Bearer cr_live_...)
  const bearerValue = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : null;
  const rawApiKey =
    c.req.header("x-api-key")?.trim() ??
    (authHeader?.startsWith("ApiKey ") ? authHeader.slice("ApiKey ".length).trim() : null) ??
    (bearerValue?.startsWith("cr_live_") ? bearerValue : null);

  if (rawApiKey) {
    const keyHash = await sha256(rawApiKey);
    const [keyRow] = await db
      .select()
      .from(apiKeys)
      .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
      .limit(1);

    if (keyRow) {
      await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, keyRow.id));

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
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    const payload = await verifyBearerToken(token, config.JWT_SECRET);
    if (payload) {
      return loadActorByUserId(db, payload.sub);
    }
    return null;
  }

  // 3. Long-lived sliding HTTP-only session cookie (single JOIN query to minimize D1 round-trips)
  const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
  if (cookieToken) {
    const tokenHash = await sha256(cookieToken);
    const now = new Date();
    const [row] = await db
      .select({
        sessionId: sessions.id,
        lastSeenAt: sessions.lastSeenAt,
        userId: users.id,
        email: users.email,
        firstName: users.firstName,
        lastName: users.lastName,
        role: users.role,
        membershipStatus: memberships.status,
        expiresAt: memberships.expiresAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now)))
      .limit(1);

    if (row) {
      if (now.getTime() - row.lastSeenAt.getTime() > 1000 * 60 * 60 * 24) {
        const nextExpiry = new Date(now.getTime() + SESSION_TTL_MS);
        await db
          .update(sessions)
          .set({ lastSeenAt: now, expiresAt: nextExpiry })
          .where(eq(sessions.id, row.sessionId));
        setCookie(c, SESSION_COOKIE_NAME, cookieToken, {
          httpOnly: true,
          sameSite: "Lax",
          secure: isSecureCookie(config),
          path: "/",
          expires: nextExpiry,
        });
      }
      let status = (row.membershipStatus ?? "pending") as AuthActor["membershipStatus"];
      if (status === "active" && row.expiresAt && row.expiresAt.getTime() < Date.now()) {
        status = "expired";
      }
      return {
        userId: row.userId,
        email: row.email,
        firstName: row.firstName,
        lastName: row.lastName,
        role: row.role as AuthActor["role"],
        membershipStatus: status,
      };
    }
  }

  return null;
}

export function requireAuth(c: AppContext): { actor: AuthActor } | { error: Response } {
  const actor = c.get("actor");
  if (!actor) {
    return { error: c.json({ error: "Authentication required" }, 401) };
  }
  return { actor };
}

export function requireRole(
  c: AppContext,
  allowed: Array<AuthActor["role"]>,
): { actor: AuthActor } | { error: Response } {
  const auth = requireAuth(c);
  if ("error" in auth) return auth;
  if (!allowed.includes(auth.actor.role)) {
    return { error: c.json({ error: `Requires role: ${allowed.join(" or ")}` }, 403) };
  }
  return auth;
}
