import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import {
  CreateApiKeySchema,
  MagicLinkRequestSchema,
  VerifyCodeRequestSchema,
} from "@clubroster/shared";
import type { Database } from "../../db/index.js";
import type { AppConfig } from "../../config.js";
import type { EmailSender } from "../../lib/email.js";
import { parseEmailAddress } from "../../lib/email.js";
import { apiKeys, authTokens, memberships, sessions, users, waiverAcceptances } from "../../db/schema.js";
import { randomSixDigitCode, randomToken, sha256, signBearerToken } from "../../lib/crypto.js";
import {
  isSecureCookie,
  readJsonBody,
  requireRole,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  type AppEnv,
} from "../../lib/auth-context.js";
import { logAudit } from "../../lib/audit.js";
import { registerPasskeyRoutes } from "./passkeys.js";

function sanitizeRedirect(redirectTo?: string | null): string {
  if (!redirectTo) return "/";
  if (redirectTo.startsWith("/") && !redirectTo.startsWith("//")) {
    return redirectTo;
  }
  return "/";
}

export async function createSessionForUser(
  db: Database,
  config: AppConfig,
  userId: string,
  role: string,
  issueBearerToken = false,
) {
  const rawSession = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.insert(sessions).values({
    userId,
    tokenHash: await sha256(rawSession),
    expiresAt,
  });

  const bearerToken = issueBearerToken
    ? await signBearerToken({ sub: userId, role }, config.JWT_SECRET)
    : undefined;

  return { rawSession, expiresAt, bearerToken };
}

export async function buildAuthUserPayload(
  db: Database,
  user: typeof users.$inferSelect,
  roleOverride?: string,
  membershipStatusOverride?: string,
) {
  const [[membership], [latestWaiver]] = await Promise.all([
    db.select().from(memberships).where(eq(memberships.userId, user.id)).limit(1),
    db
      .select()
      .from(waiverAcceptances)
      .where(eq(waiverAcceptances.userId, user.id))
      .orderBy(desc(waiverAcceptances.acceptedAt))
      .limit(1),
  ]);

  let effectiveStatus = membershipStatusOverride ?? membership?.status ?? "pending";
  if (
    !membershipStatusOverride &&
    effectiveStatus === "active" &&
    membership?.expiresAt &&
    membership.expiresAt.getTime() < Date.now()
  ) {
    effectiveStatus = "expired";
  }

  return {
    id: user.id,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    role: roleOverride ?? user.role,
    directoryOptIn: user.directoryOptIn,
    customFields: user.customFields,
    membershipStatus: effectiveStatus,
    membershipExpiresAt: membership?.expiresAt ?? null,
    waiverAcceptedAt: latestWaiver?.acceptedAt ?? null,
    waiverVersion: latestWaiver?.waiverVersion ?? null,
  };
}

export function registerAuthRoutes(
  app: Hono<AppEnv>,
  deps: { db: Database; config: AppConfig; emailSender: EmailSender },
) {
  const { db, config, emailSender } = deps;

  app.post("/api/v1/auth/magic-link", async (c) => {
    const body = await readJsonBody(c);
    const parsed = MagicLinkRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
    }
    const { email, redirectTo } = parsed.data;
    const safeRedirect = sanitizeRedirect(redirectTo);

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) {
      return c.json({
        ok: true,
        message: "If an account exists for that email, a sign-in link and 6-digit code have been sent.",
      });
    }

    const rawToken = randomToken(32);
    const code = randomSixDigitCode();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 15);

    await db.insert(authTokens).values({
      email,
      tokenHash: await sha256(rawToken),
      codeHash: await sha256(`${email}:${code}`),
      redirectTo: safeRedirect,
      expiresAt,
    });

    const verifyUrl = `${config.APP_URL}/api/v1/auth/verify?token=${encodeURIComponent(rawToken)}`;

    let sendResult;
    try {
      sendResult = await emailSender.send({
        to: email,
        subject: `Sign in to ${config.CLUB_NAME} (Code: ${code})`,
        html: `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:520px;margin:0 auto;padding:24px;">
          <h2 style="margin:0 0 12px;color:#0f172a;">Sign in to ${config.CLUB_NAME}</h2>
          <p style="color:#334155;line-height:1.6;">Tap the button below to sign in instantly (you'll stay signed in for 90 days):</p>
          <p style="margin:24px 0;">
            <a href="${verifyUrl}" style="display:inline-block;background:#0284c7;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:8px;">Sign in to ${config.CLUB_NAME}</a>
          </p>
          <p style="color:#334155;line-height:1.6;">Or enter this 6-digit code in the browser/app where you started:</p>
          <div style="font-size:32px;font-weight:700;letter-spacing:0.2em;color:#0f172a;background:#f1f5f9;padding:14px 20px;border-radius:8px;display:inline-block;">${code}</div>
          <p style="margin-top:20px;font-size:13px;color:#64748b;">This link and code expire in 15 minutes.</p>
        </div>
      `,
        text: `Sign in to ${config.CLUB_NAME}\n\nMagic link: ${verifyUrl}\n6-digit code: ${code}\n\nExpires in 15 minutes.`,
      });
    } catch (err) {
      console.error("[ClubRoster Auth] Failed to send magic link email:", err);
      return c.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Could not deliver sign-in email. Check your club's email provider settings.",
        },
        502,
      );
    }

    const devInboxEnabled =
      config.NODE_ENV !== "production" || config.DEMO_MODE || config.ENABLE_DEV_INBOX;

    if (sendResult.fallbackUsed && devInboxEnabled) {
      const fromEmail = parseEmailAddress(config.EMAIL_FROM).email;
      const domain = fromEmail.includes("@") ? fromEmail.split("@")[1] : config.CLUB_DOMAIN;
      return c.json({
        ok: true,
        message: `Email sending isn't active for ${domain} yet — open /dev-inbox to get your sign-in link or 6-digit code.`,
        fallbackToDevInbox: true,
        devInboxUrl: "/dev-inbox",
        fallbackReason: sendResult.fallbackReason,
      });
    }

    const usingLocalInbox =
      devInboxEnabled && (config.EMAIL_PROVIDER === "memory" || config.EMAIL_PROVIDER === "console");

    return c.json({
      ok: true,
      message: "If an account exists for that email, a sign-in link and 6-digit code have been sent.",
      ...(usingLocalInbox ? { devInboxAvailable: true, devInboxUrl: "/dev-inbox" } : {}),
    });
  });

  app.get("/api/v1/auth/verify", async (c) => {
    const token = c.req.query("token");
    if (!token) {
      return c.json({ error: "Missing token" }, 400);
    }

    const tokenHash = await sha256(token);
    const now = new Date();
    const [record] = await db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.tokenHash, tokenHash),
          isNull(authTokens.consumedAt),
          gt(authTokens.expiresAt, now),
        ),
      )
      .limit(1);

    if (!record) {
      return c.json({ error: "Magic link is invalid or expired. Please request a new one." }, 400);
    }

    const [user] = await db.select().from(users).where(eq(users.email, record.email)).limit(1);
    if (!user) {
      return c.json({ error: "Account not found" }, 400);
    }

    await db.update(authTokens).set({ consumedAt: now }).where(eq(authTokens.id, record.id));
    const { rawSession, expiresAt } = await createSessionForUser(db, config, user.id, user.role);

    setCookie(c, SESSION_COOKIE_NAME, rawSession, {
      httpOnly: true,
      sameSite: "Lax",
      secure: isSecureCookie(config),
      path: "/",
      expires: expiresAt,
    });
    setCookie(c, "cr_just_signed_in", "1", {
      httpOnly: false,
      sameSite: "Lax",
      secure: isSecureCookie(config),
      path: "/",
      maxAge: 120,
    });

    return c.redirect(sanitizeRedirect(record.redirectTo), 302);
  });

  app.post("/api/v1/auth/verify-code", async (c) => {
    const body = await readJsonBody(c);
    const parsed = VerifyCodeRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
    }

    const { email, code, issueBearerToken } = parsed.data;
    const codeHash = await sha256(`${email}:${code}`);
    const now = new Date();

    const [record] = await db
      .select()
      .from(authTokens)
      .where(
        and(
          eq(authTokens.email, email),
          eq(authTokens.codeHash, codeHash),
          isNull(authTokens.consumedAt),
          gt(authTokens.expiresAt, now),
        ),
      )
      .orderBy(desc(authTokens.createdAt))
      .limit(1);

    if (!record) {
      return c.json({ error: "Code is invalid or expired." }, 401);
    }

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!user) {
      return c.json({ error: "Account not found." }, 401);
    }

    await db.update(authTokens).set({ consumedAt: now }).where(eq(authTokens.id, record.id));
    const { rawSession, expiresAt, bearerToken } = await createSessionForUser(
      db,
      config,
      user.id,
      user.role,
      Boolean(issueBearerToken),
    );

    setCookie(c, SESSION_COOKIE_NAME, rawSession, {
      httpOnly: true,
      sameSite: "Lax",
      secure: isSecureCookie(config),
      path: "/",
      expires: expiresAt,
    });

    const authUser = await buildAuthUserPayload(db, user);

    return c.json({
      ok: true,
      user: authUser,
      ...(bearerToken ? { bearerToken } : {}),
    });
  });

  app.get("/api/v1/auth/me", async (c) => {
    c.header("Cache-Control", "no-store");
    const actor = c.get("actor");
    if (!actor) {
      return c.json({ authenticated: false, user: null });
    }

    const [user] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
    if (!user) {
      return c.json({ authenticated: false, user: null });
    }

    const authUser = await buildAuthUserPayload(db, user, actor.role, actor.membershipStatus);

    return c.json({
      authenticated: true,
      user: authUser,
    });
  });

  app.post("/api/v1/auth/logout", async (c) => {
    const cookieToken = getCookie(c, SESSION_COOKIE_NAME);
    if (cookieToken) {
      await db.delete(sessions).where(eq(sessions.tokenHash, await sha256(cookieToken)));
    }
    deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
    return c.json({ ok: true });
  });

  // Admin API Keys
  app.get("/api/v1/auth/api-keys", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const keys = await db
      .select({
        id: apiKeys.id,
        name: apiKeys.name,
        keyPrefix: apiKeys.keyPrefix,
        lastUsedAt: apiKeys.lastUsedAt,
        revokedAt: apiKeys.revokedAt,
        createdAt: apiKeys.createdAt,
      })
      .from(apiKeys)
      .orderBy(desc(apiKeys.createdAt));

    return c.json({ apiKeys: keys });
  });

  app.post("/api/v1/auth/api-keys", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody(c);
    const parsed = CreateApiKeySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid request", details: parsed.error.flatten() }, 400);
    }

    const rawKey = `cr_live_${randomToken(24)}`;
    const keyPrefix = rawKey.slice(0, 14);
    const [created] = await db
      .insert(apiKeys)
      .values({
        name: parsed.data.name,
        keyPrefix,
        keyHash: await sha256(rawKey),
        createdBy: actor.viaApiKey ? null : actor.userId,
      })
      .returning();

    await logAudit(db, {
      actorUserId: actor.viaApiKey ? null : actor.userId,
      action: "api_key.created",
      targetType: "api_key",
      targetId: created.id,
      metadata: { name: created.name },
    });

    return c.json(
      {
        id: created.id,
        name: created.name,
        keyPrefix: created.keyPrefix,
        apiKey: rawKey,
      },
      201,
    );
  });

  app.delete("/api/v1/auth/api-keys/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [updated] = await db
      .update(apiKeys)
      .set({ revokedAt: new Date() })
      .where(eq(apiKeys.id, id))
      .returning();

    if (!updated) {
      return c.json({ error: "API key not found" }, 404);
    }

    await logAudit(db, {
      actorUserId: actor.viaApiKey ? null : actor.userId,
      action: "api_key.revoked",
      targetType: "api_key",
      targetId: id,
    });

    return c.json({ ok: true });
  });

  registerPasskeyRoutes(app, { db, config, createSessionForUser, buildAuthUserPayload });
}
