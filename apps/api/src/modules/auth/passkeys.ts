import type { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { and, desc, eq, gt, lt } from "drizzle-orm";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Database } from "../../db/index.js";
import type { AppConfig } from "../../config.js";
import { passkeyCredentials, users, webauthnChallenges } from "../../db/schema.js";
import { base64UrlToBytes, bytesToBase64Url } from "../../lib/crypto.js";
import {
  isSecureCookie,
  readJsonBody,
  requireAuth,
  SESSION_COOKIE_NAME,
  type AppEnv,
} from "../../lib/auth-context.js";
import { logAudit } from "../../lib/audit.js";

const CHALLENGE_TTL_MS = 1000 * 60 * 5; // 5 minutes
const encoder = new TextEncoder();

export interface CreateSessionFn {
  (
    db: Database,
    config: AppConfig,
    userId: string,
    role: string,
    issueBearerToken?: boolean,
  ): Promise<{ rawSession: string; expiresAt: Date; bearerToken?: string }>;
}

function getRpConfig(config: AppConfig): { rpName: string; rpID: string; expectedOrigin: string } {
  const url = new URL(config.APP_URL);
  return {
    rpName: config.CLUB_NAME,
    rpID: url.hostname,
    expectedOrigin: url.origin,
  };
}

function inferDeviceName(userAgent: string | undefined, explicitName?: string): string {
  const cleaned = explicitName?.trim();
  if (cleaned) return cleaned.slice(0, 80);
  const ua = userAgent ?? "";
  if (/iPhone/i.test(ua)) return "iPhone Passkey";
  if (/iPad/i.test(ua)) return "iPad Passkey";
  if (/Macintosh|Mac OS/i.test(ua)) return "Mac Passkey";
  if (/Android/i.test(ua)) return "Android Passkey";
  if (/Windows/i.test(ua)) return "Windows Hello Passkey";
  if (/Linux/i.test(ua)) return "Linux Passkey";
  return "Passkey";
}

async function consumeChallenge(
  db: Database,
  challengeId: string,
  expectedType: "registration" | "authentication",
  expectedUserId?: string,
) {
  const now = new Date();
  await db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, now));

  const conditions = [
    eq(webauthnChallenges.id, challengeId),
    eq(webauthnChallenges.type, expectedType),
    gt(webauthnChallenges.expiresAt, now),
  ];
  if (expectedUserId) {
    conditions.push(eq(webauthnChallenges.userId, expectedUserId));
  }

  const [row] = await db
    .select()
    .from(webauthnChallenges)
    .where(and(...conditions))
    .limit(1);

  if (!row) return null;

  // Single-use challenge: delete immediately before verification
  await db.delete(webauthnChallenges).where(eq(webauthnChallenges.id, row.id));
  return row;
}

export function registerPasskeyRoutes(
  app: Hono<AppEnv>,
  deps: {
    db: Database;
    config: AppConfig;
    createSessionForUser: CreateSessionFn;
    buildAuthUserPayload?: (
      db: Database,
      user: typeof users.$inferSelect,
    ) => Promise<Record<string, unknown>>;
  },
) {
  const { db, config, createSessionForUser, buildAuthUserPayload } = deps;

  // List registered passkeys for the signed-in member
  app.get("/api/v1/auth/passkeys", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const rows = await db
      .select({
        id: passkeyCredentials.id,
        deviceName: passkeyCredentials.deviceName,
        deviceType: passkeyCredentials.deviceType,
        backedUp: passkeyCredentials.backedUp,
        lastUsedAt: passkeyCredentials.lastUsedAt,
        createdAt: passkeyCredentials.createdAt,
      })
      .from(passkeyCredentials)
      .where(eq(passkeyCredentials.userId, actor.userId))
      .orderBy(desc(passkeyCredentials.createdAt));

    return c.json({ passkeys: rows });
  });

  // Delete a passkey belonging to the signed-in member
  app.delete("/api/v1/auth/passkeys/:id", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [deleted] = await db
      .delete(passkeyCredentials)
      .where(and(eq(passkeyCredentials.id, id), eq(passkeyCredentials.userId, actor.userId)))
      .returning();

    if (!deleted) {
      return c.json({ error: "Passkey not found" }, 404);
    }

    await logAudit(db, {
      actorUserId: actor.viaApiKey ? null : actor.userId,
      action: "passkey.deleted",
      targetType: "passkey",
      targetId: id,
      metadata: { deviceName: deleted.deviceName },
    });

    return c.json({ ok: true });
  });

  // Begin passkey registration (authenticated member)
  app.post("/api/v1/auth/passkeys/register/options", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const { rpName, rpID } = getRpConfig(config);
    const existing = await db
      .select({
        credentialId: passkeyCredentials.credentialId,
        transports: passkeyCredentials.transports,
      })
      .from(passkeyCredentials)
      .where(eq(passkeyCredentials.userId, actor.userId));

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: actor.email,
      userDisplayName: `${actor.firstName} ${actor.lastName}`.trim() || actor.email,
      userID: encoder.encode(actor.userId),
      attestationType: "none",
      excludeCredentials: existing.map((cred) => ({
        id: cred.credentialId,
        transports: cred.transports as AuthenticatorTransport[],
      })),
      authenticatorSelection: {
        residentKey: "required",
        userVerification: "preferred",
      },
    });

    const [challengeRow] = await db
      .insert(webauthnChallenges)
      .values({
        challenge: options.challenge,
        userId: actor.userId,
        type: "registration",
        expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
      })
      .returning();

    return c.json({ challengeId: challengeRow.id, options });
  });

  // Complete passkey registration (authenticated member)
  app.post("/api/v1/auth/passkeys/register/verify", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const body = await readJsonBody<{
      challengeId?: string;
      response?: RegistrationResponseJSON;
      deviceName?: string;
    }>(c);

    if (!body.challengeId || !body.response) {
      return c.json({ error: "Missing challengeId or registration response" }, 400);
    }

    const challengeRow = await consumeChallenge(db, body.challengeId, "registration", actor.userId);
    if (!challengeRow) {
      return c.json({ error: "Registration challenge expired or invalid. Please try again." }, 400);
    }

    const { rpID, expectedOrigin } = getRpConfig(config);
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: body.response,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin,
        expectedRPID: rpID,
        requireUserVerification: false,
      });
    } catch (err) {
      return c.json(
        { error: `Passkey verification failed: ${(err as Error).message}` },
        400,
      );
    }

    if (!verification.verified || !verification.registrationInfo) {
      return c.json({ error: "Passkey registration could not be verified." }, 400);
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
    const deviceName = inferDeviceName(c.req.header("user-agent"), body.deviceName);
    const transports = credential.transports ?? body.response.response.transports ?? [];

    const [saved] = await db
      .insert(passkeyCredentials)
      .values({
        userId: actor.userId,
        credentialId: credential.id,
        publicKey: bytesToBase64Url(credential.publicKey),
        counter: credential.counter,
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        transports: transports as string[],
        deviceName,
      })
      .returning();

    await logAudit(db, {
      actorUserId: actor.viaApiKey ? null : actor.userId,
      action: "passkey.registered",
      targetType: "passkey",
      targetId: saved.id,
      metadata: { deviceName, deviceType: credentialDeviceType, backedUp: credentialBackedUp },
    });

    return c.json(
      {
        ok: true,
        passkey: {
          id: saved.id,
          deviceName: saved.deviceName,
          deviceType: saved.deviceType,
          backedUp: saved.backedUp,
          createdAt: saved.createdAt,
        },
      },
      201,
    );
  });

  // Begin passkey login (public — supports discoverable / usernameless passkeys and optional email)
  app.post("/api/v1/auth/passkeys/login/options", async (c) => {
    const body = await readJsonBody<{ email?: string }>(c);
    const { rpID } = getRpConfig(config);

    let allowCredentials:
      | Array<{ id: string; transports?: AuthenticatorTransport[] }>
      | undefined;

    const normalizedEmail = body.email?.trim().toLowerCase();
    if (normalizedEmail) {
      const [user] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);
      if (user) {
        const creds = await db
          .select({
            credentialId: passkeyCredentials.credentialId,
            transports: passkeyCredentials.transports,
          })
          .from(passkeyCredentials)
          .where(eq(passkeyCredentials.userId, user.id));
        if (creds.length > 0) {
          allowCredentials = creds.map((cred) => ({
            id: cred.credentialId,
            transports: cred.transports as AuthenticatorTransport[],
          }));
        }
      }
    }

    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: "preferred",
      allowCredentials,
    });

    const [challengeRow] = await db
      .insert(webauthnChallenges)
      .values({
        challenge: options.challenge,
        userId: null,
        type: "authentication",
        expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
      })
      .returning();

    return c.json({ challengeId: challengeRow.id, options });
  });

  // Complete passkey login (public — issues 90-day session cookie and optional Bearer JWT)
  app.post("/api/v1/auth/passkeys/login/verify", async (c) => {
    const body = await readJsonBody<{
      challengeId?: string;
      response?: AuthenticationResponseJSON;
      issueBearerToken?: boolean;
    }>(c);

    if (!body.challengeId || !body.response?.id) {
      return c.json({ error: "Missing challengeId or passkey assertion response" }, 400);
    }

    const challengeRow = await consumeChallenge(db, body.challengeId, "authentication");
    if (!challengeRow) {
      return c.json({ error: "Sign-in challenge expired or invalid. Please try again." }, 401);
    }

    const [cred] = await db
      .select()
      .from(passkeyCredentials)
      .where(eq(passkeyCredentials.credentialId, body.response.id))
      .limit(1);

    if (!cred) {
      return c.json({ error: "No matching passkey found. Try signing in with your email link." }, 401);
    }

    const [user] = await db.select().from(users).where(eq(users.id, cred.userId)).limit(1);
    if (!user) {
      return c.json({ error: "Account not found." }, 401);
    }

    const { rpID, expectedOrigin } = getRpConfig(config);
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: body.response,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin,
        expectedRPID: rpID,
        requireUserVerification: false,
        credential: {
          id: cred.credentialId,
          publicKey: base64UrlToBytes(cred.publicKey),
          counter: cred.counter,
          transports: cred.transports as AuthenticatorTransport[],
        },
      });
    } catch (err) {
      return c.json(
        { error: `Passkey sign-in failed: ${(err as Error).message}` },
        401,
      );
    }

    if (!verification.verified) {
      return c.json({ error: "Passkey signature could not be verified." }, 401);
    }

    await db
      .update(passkeyCredentials)
      .set({
        counter: verification.authenticationInfo.newCounter,
        backedUp: verification.authenticationInfo.credentialBackedUp,
        lastUsedAt: new Date(),
      })
      .where(eq(passkeyCredentials.id, cred.id));

    const { rawSession, expiresAt, bearerToken } = await createSessionForUser(
      db,
      config,
      user.id,
      user.role,
      Boolean(body.issueBearerToken),
    );

    setCookie(c, SESSION_COOKIE_NAME, rawSession, {
      httpOnly: true,
      sameSite: "Lax",
      secure: isSecureCookie(config),
      path: "/",
      expires: expiresAt,
    });

    const authUser = buildAuthUserPayload
      ? await buildAuthUserPayload(db, user)
      : {
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
        };

    return c.json({
      ok: true,
      user: authUser,
      ...(bearerToken ? { bearerToken } : {}),
    });
  });
}
