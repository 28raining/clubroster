import type { Hono } from "hono";
import { cors } from "hono/cors";
import { and, desc, eq, isNull } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import { oauthAuthCodes, oauthClients, oauthRefreshTokens, users } from "../db/schema.js";
import { requireRole, resolveAuthActor, type AppContext, type AppEnv } from "../lib/auth-context.js";
import { logAudit } from "../lib/audit.js";
import { randomToken, sha256, sha256Base64Url, signBearerToken } from "../lib/crypto.js";

const ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour
const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const DEFAULT_SCOPE = "mcp:tools";

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isAllowedRedirectUri(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol === "https:") return true;
    if (
      u.protocol === "http:" &&
      (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]")
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function readFormOrJson(c: AppContext): Promise<Record<string, string>> {
  const ct = (c.req.header("content-type") ?? "").toLowerCase();
  if (ct.includes("application/json")) {
    try {
      const obj = (await c.req.json()) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj ?? {})) {
        if (typeof v === "string") out[k] = v;
        else if (typeof v === "number" || typeof v === "boolean") out[k] = String(v);
      }
      return out;
    } catch {
      return {};
    }
  }
  try {
    const raw = await c.req.text();
    const params = new URLSearchParams(raw);
    const out: Record<string, string> = {};
    params.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  } catch {
    return {};
  }
}

function renderOAuthShell(title: string, clubName: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — ${escapeHtml(clubName)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: #f1f5f9;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #fff;
      border: 1px solid #e2e8f0;
      border-radius: 14px;
      padding: 26px;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
    }
    h1 { margin: 0 0 6px; font-size: 21px; }
    .muted { color: #64748b; font-size: 14px; line-height: 1.5; }
    .badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 3px 9px;
      border-radius: 999px;
      background: #dbeafe;
      color: #1d4ed8;
    }
    .box {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px 14px;
      margin: 14px 0;
      font-size: 13px;
    }
    .input {
      width: 100%;
      padding: 10px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font-size: 14px;
      margin-bottom: 10px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      padding: 10px 16px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: #0284c7;
      color: #fff;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn:hover { opacity: 0.92; }
    .btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .btn-dark { background: #0f172a; }
    .btn-outline { background: #fff; color: #0f172a; border-color: #cbd5e1; }
    .row { display: flex; gap: 10px; }
    .alert { padding: 10px 12px; border-radius: 8px; font-size: 13px; margin-top: 10px; }
    .alert-err { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
    .alert-ok { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
    ul { margin: 6px 0 0; padding-left: 18px; line-height: 1.6; color: #334155; }
  </style>
</head>
<body>
  <div class="card">
    <div style="font-size:12px;font-weight:700;color:#0284c7;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;">
      ${escapeHtml(clubName)} &middot; OAuth 2.1
    </div>
    ${bodyHtml}
  </div>
</body>
</html>`;
}

function renderSignInHtml(clubName: string, clientName: string): string {
  return renderOAuthShell(
    `Sign in to connect ${clientName}`,
    clubName,
    `
      <h1>Sign in to connect ${escapeHtml(clientName)}</h1>
      <p class="muted" style="margin-top:0;">
        Sign in with your <strong>Coach</strong> or <strong>Admin</strong> club account to review and approve access.
      </p>
      <div id="passkey-wrap" style="display:none;margin-bottom:12px;">
        <button type="button" id="passkey-btn" class="btn btn-dark">Sign in with Passkey (Face ID / Touch ID)</button>
        <div class="muted" style="text-align:center;font-size:12px;margin:10px 0 2px;">— or sign in with a 6-digit email code —</div>
      </div>
      <form id="email-form">
        <input class="input" id="email-input" type="email" placeholder="coach@yourclub.org" required autocomplete="email" />
        <button type="submit" id="send-btn" class="btn">Email 6-Digit Sign-In Code</button>
      </form>
      <form id="code-form" style="display:none;margin-top:10px;">
        <input class="input" id="code-input" type="text" inputmode="numeric" pattern="\\d{6}" maxlength="6" placeholder="Enter 6-digit code" required />
        <button type="submit" id="verify-btn" class="btn">Verify &amp; Continue</button>
      </form>
      <div id="msg"></div>
      <script>
        (function () {
          var emailForm = document.getElementById("email-form");
          var codeForm = document.getElementById("code-form");
          var emailInput = document.getElementById("email-input");
          var codeInput = document.getElementById("code-input");
          var sendBtn = document.getElementById("send-btn");
          var verifyBtn = document.getElementById("verify-btn");
          var msg = document.getElementById("msg");
          var currentEmail = "";

          function setMsg(text, ok) {
            msg.innerHTML = text ? '<div class="alert ' + (ok ? 'alert-ok' : 'alert-err') + '">' + text + '</div>' : '';
          }

          function b64uToBuf(s) {
            var pad = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
            var bin = atob(pad);
            var out = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
            return out.buffer;
          }
          function bufToB64u(buf) {
            var bytes = new Uint8Array(buf);
            var bin = "";
            for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
            return btoa(bin).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/g, "");
          }

          if (window.PublicKeyCredential && navigator.credentials) {
            var pw = document.getElementById("passkey-wrap");
            var pb = document.getElementById("passkey-btn");
            pw.style.display = "block";
            pb.addEventListener("click", async function () {
              pb.disabled = true;
              pb.textContent = "Waiting for passkey...";
              setMsg("", true);
              try {
                var optRes = await fetch("/api/v1/auth/passkeys/login/options", {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({})
                });
                var optData = await optRes.json();
                if (!optRes.ok) throw new Error(optData.error || "Could not start passkey sign-in");
                var opts = optData.options;
                var pk = {
                  challenge: b64uToBuf(opts.challenge),
                  rpId: opts.rpId,
                  timeout: opts.timeout,
                  userVerification: opts.userVerification,
                  allowCredentials: (opts.allowCredentials || []).map(function (c) {
                    return { id: b64uToBuf(c.id), type: c.type, transports: c.transports };
                  })
                };
                var cred = await navigator.credentials.get({ publicKey: pk });
                var assertion = {
                  id: cred.id,
                  rawId: bufToB64u(cred.rawId),
                  type: cred.type,
                  response: {
                    clientDataJSON: bufToB64u(cred.response.clientDataJSON),
                    authenticatorData: bufToB64u(cred.response.authenticatorData),
                    signature: bufToB64u(cred.response.signature),
                    userHandle: cred.response.userHandle ? bufToB64u(cred.response.userHandle) : null
                  }
                };
                var verRes = await fetch("/api/v1/auth/passkeys/login/verify", {
                  method: "POST",
                  credentials: "include",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ response: assertion })
                });
                var verData = await verRes.json();
                if (!verRes.ok) throw new Error(verData.error || "Passkey verification failed");
                window.location.reload();
              } catch (err) {
                setMsg(err && err.message ? err.message : "Passkey sign-in canceled", false);
                pb.disabled = false;
                pb.textContent = "Sign in with Passkey (Face ID / Touch ID)";
              }
            });
          }

          emailForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            currentEmail = emailInput.value.trim();
            if (!currentEmail) return;
            sendBtn.disabled = true;
            sendBtn.textContent = "Sending code...";
            setMsg("", true);
            try {
              var res = await fetch("/api/v1/auth/magic-link", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: currentEmail, redirectTo: window.location.pathname + window.location.search })
              });
              var data = await res.json();
              if (!res.ok) throw new Error(data.error || "Failed to send code");
              codeForm.style.display = "block";
              codeInput.focus();
              setMsg(data.message || "Check your email for your 6-digit code.", true);
            } catch (err) {
              setMsg(err && err.message ? err.message : "Failed to send sign-in code", false);
            } finally {
              sendBtn.disabled = false;
              sendBtn.textContent = "Resend 6-Digit Code";
            }
          });

          codeForm.addEventListener("submit", async function (e) {
            e.preventDefault();
            verifyBtn.disabled = true;
            verifyBtn.textContent = "Verifying...";
            setMsg("", true);
            try {
              var res = await fetch("/api/v1/auth/verify-code", {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: currentEmail, code: codeInput.value.trim() })
              });
              var data = await res.json();
              if (!res.ok) throw new Error(data.error || "Invalid code");
              window.location.reload();
            } catch (err) {
              setMsg(err && err.message ? err.message : "Verification failed", false);
              verifyBtn.disabled = false;
              verifyBtn.textContent = "Verify & Continue";
            }
          });
        })();
      </script>
    `,
  );
}

export function registerOAuthRoutes(
  app: Hono<AppEnv>,
  deps: { db: Database; config: AppConfig },
) {
  const { db, config } = deps;
  const baseUrl = config.APP_URL.replace(/\/$/, "");
  const resourceUrl = `${baseUrl}/mcp`;

  app.use(
    "/.well-known/*",
    cors({
      origin: "*",
      allowMethods: ["GET", "OPTIONS"],
    }),
  );

  app.use(
    "/oauth/*",
    cors({
      origin: (origin) => origin || "*",
      allowMethods: ["GET", "POST", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization"],
      credentials: true,
    }),
  );

  // 1. Protected Resource Metadata (RFC 9728) — root and resource-scoped path
  const protectedResourceDoc = {
    resource: resourceUrl,
    authorization_servers: [baseUrl],
    scopes_supported: [DEFAULT_SCOPE],
    bearer_methods_supported: ["header"],
  };
  app.get("/.well-known/oauth-protected-resource", (c) => c.json(protectedResourceDoc));
  app.get("/.well-known/oauth-protected-resource/mcp", (c) => c.json(protectedResourceDoc));

  // 2. Authorization Server Metadata (RFC 8414)
  app.get("/.well-known/oauth-authorization-server", (c) =>
    c.json({
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/oauth/authorize`,
      token_endpoint: `${baseUrl}/oauth/token`,
      registration_endpoint: `${baseUrl}/oauth/register`,
      revocation_endpoint: `${baseUrl}/oauth/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: [DEFAULT_SCOPE],
    }),
  );

  // 3. Dynamic Client Registration (RFC 7591)
  app.post("/oauth/register", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = (await c.req.json()) as Record<string, unknown>;
    } catch {
      return c.json(
        { error: "invalid_client_metadata", error_description: "Expected JSON body" },
        400,
      );
    }

    const rawRedirectUris = body.redirect_uris;
    if (!Array.isArray(rawRedirectUris) || rawRedirectUris.length === 0 || rawRedirectUris.length > 10) {
      return c.json(
        {
          error: "invalid_redirect_uri",
          error_description: "redirect_uris must be an array of 1 to 10 valid callback URIs",
        },
        400,
      );
    }

    const redirectUris: string[] = [];
    for (const item of rawRedirectUris) {
      if (typeof item !== "string" || !isAllowedRedirectUri(item.trim())) {
        return c.json(
          {
            error: "invalid_redirect_uri",
            error_description: `Invalid redirect_uri: ${String(item)}. Must use https:// (or http://localhost / 127.0.0.1).`,
          },
          400,
        );
      }
      redirectUris.push(item.trim());
    }

    const clientName =
      typeof body.client_name === "string" && body.client_name.trim()
        ? body.client_name.trim().slice(0, 100)
        : "MCP Client";
    const scope =
      typeof body.scope === "string" && body.scope.trim() ? body.scope.trim().slice(0, 120) : DEFAULT_SCOPE;
    const clientId = `cr_client_${randomToken(18)}`;
    const now = new Date();

    await db.insert(oauthClients).values({
      clientId,
      clientName,
      redirectUris,
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      tokenEndpointAuthMethod: "none",
      scope,
      createdAt: now,
    });

    return c.json(
      {
        client_id: clientId,
        client_id_issued_at: Math.floor(now.getTime() / 1000),
        client_name: clientName,
        redirect_uris: redirectUris,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope,
      },
      201,
    );
  });

  async function validateAuthorizeParams(params: {
    responseType: string;
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    codeChallengeMethod: string;
    scope: string;
    resource: string;
  }) {
    if (params.responseType !== "code") {
      return { error: "Only response_type=code is supported." };
    }
    if (!params.clientId) {
      return { error: "Missing client_id." };
    }
    const [client] = await db
      .select()
      .from(oauthClients)
      .where(eq(oauthClients.clientId, params.clientId))
      .limit(1);
    if (!client) {
      return { error: "Unknown client_id. Register via POST /oauth/register first." };
    }
    if (!params.redirectUri || !client.redirectUris.includes(params.redirectUri)) {
      return { error: "redirect_uri does not match this client's registered callback URIs." };
    }
    if (!params.codeChallenge || params.codeChallenge.length < 32) {
      return { error: "Missing or invalid PKCE code_challenge." };
    }
    if (params.codeChallengeMethod !== "S256") {
      return { error: "OAuth 2.1 requires code_challenge_method=S256." };
    }
    if (
      params.resource &&
      params.resource !== resourceUrl &&
      params.resource !== baseUrl &&
      !params.resource.startsWith(`${baseUrl}/`)
    ) {
      return { error: "Invalid resource indicator for this server." };
    }
    return { client };
  }

  // 4a. Authorization Consent Screen (GET /oauth/authorize)
  app.get("/oauth/authorize", async (c) => {
    const responseType = c.req.query("response_type") ?? "";
    const clientId = c.req.query("client_id") ?? "";
    const redirectUri = c.req.query("redirect_uri") ?? "";
    const state = c.req.query("state") ?? "";
    const scope = c.req.query("scope")?.trim() || DEFAULT_SCOPE;
    const resource = c.req.query("resource")?.trim() || resourceUrl;
    const codeChallenge = c.req.query("code_challenge") ?? "";
    const codeChallengeMethod = c.req.query("code_challenge_method") ?? "";

    const check = await validateAuthorizeParams({
      responseType,
      clientId,
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      scope,
      resource,
    });

    if ("error" in check) {
      return c.html(
        renderOAuthShell(
          "Authorization Error",
          config.CLUB_NAME,
          `<h1>Invalid Authorization Request</h1><p class="muted">${escapeHtml(check.error ?? "Invalid request")}</p>`,
        ),
        400,
      );
    }

    const { client } = check;
    const actor = await resolveAuthActor(c, db, config);

    if (!actor) {
      return c.html(renderSignInHtml(config.CLUB_NAME, client.clientName), 200);
    }

    if (actor.role !== "admin" && actor.role !== "coach") {
      return c.html(
        renderOAuthShell(
          "Coach or Admin Required",
          config.CLUB_NAME,
          `
            <h1>Coach or Admin Account Required</h1>
            <p class="muted">
              You are signed in as <strong>${escapeHtml(actor.firstName)} ${escapeHtml(actor.lastName)}</strong> (${escapeHtml(actor.email)}), which has the <strong>member</strong> role.
              Connecting AI assistants via MCP requires a <strong>Coach</strong> or <strong>Admin</strong> account.
            </p>
            <button type="button" id="logout-btn" class="btn btn-outline">Sign Out &amp; Switch Account</button>
            <script>
              document.getElementById("logout-btn").addEventListener("click", async function () {
                await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
                window.location.reload();
              });
            </script>
          `,
        ),
        403,
      );
    }

    const permissions =
      actor.role === "admin"
        ? [
            "View and bulk-update club member records",
            "Create sessions, update workout notes, and post workouts to Slack",
            "Send club email announcements",
            "View monthly email quotas and club usage metrics",
          ]
        : [
            "View upcoming club sessions and rosters",
            "Create sessions, update workout notes, and post workouts to Slack",
            "Send club email announcements",
          ];

    const hiddenInputs = [
      ["response_type", responseType],
      ["client_id", clientId],
      ["redirect_uri", redirectUri],
      ["state", state],
      ["scope", scope],
      ["resource", resource],
      ["code_challenge", codeChallenge],
      ["code_challenge_method", codeChallengeMethod],
    ]
      .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}" />`)
      .join("\n");

    return c.html(
      renderOAuthShell(
        `Authorize ${client.clientName}`,
        config.CLUB_NAME,
        `
          <h1>Authorize ${escapeHtml(client.clientName)}</h1>
          <p class="muted" style="margin-top:0;">
            Signed in as <strong>${escapeHtml(actor.firstName)} ${escapeHtml(actor.lastName)}</strong> (${escapeHtml(actor.email)})
            <span class="badge" style="margin-left:6px;">${escapeHtml(actor.role)}</span>
          </p>
          <div class="box">
            <strong>This AI assistant will be able to act with your ${escapeHtml(actor.role)} permissions:</strong>
            <ul>
              ${permissions.map((p) => `<li>${escapeHtml(p)}</li>`).join("")}
            </ul>
          </div>
          <p class="muted" style="font-size:12px;margin-top:0;">
            You can revoke this connection anytime from <code>/admin &rarr; Settings &rarr; AI &amp; MCP</code>.
          </p>
          <form method="POST" action="/oauth/authorize">
            ${hiddenInputs}
            <div class="row">
              <button type="submit" name="decision" value="deny" class="btn btn-outline">Deny</button>
              <button type="submit" name="decision" value="approve" class="btn">Approve Access</button>
            </div>
          </form>
        `,
      ),
      200,
    );
  });

  // 4b. Authorization Approval Handler (POST /oauth/authorize)
  app.post("/oauth/authorize", async (c) => {
    const actor = await resolveAuthActor(c, db, config);
    if (!actor) {
      return c.json({ error: "Authentication required" }, 401);
    }
    if (actor.role !== "admin" && actor.role !== "coach") {
      return c.json({ error: "Requires coach or admin role" }, 403);
    }

    const body = await readFormOrJson(c);
    const responseType = body.response_type ?? "";
    const clientId = body.client_id ?? "";
    const redirectUri = body.redirect_uri ?? "";
    const state = body.state ?? "";
    const scope = (body.scope ?? "").trim() || DEFAULT_SCOPE;
    const resource = (body.resource ?? "").trim() || resourceUrl;
    const codeChallenge = body.code_challenge ?? "";
    const codeChallengeMethod = body.code_challenge_method ?? "";
    const decision = body.decision ?? "deny";

    const check = await validateAuthorizeParams({
      responseType,
      clientId,
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      scope,
      resource,
    });
    if ("error" in check) {
      return c.json({ error: "invalid_request", error_description: check.error }, 400);
    }

    const cb = new URL(redirectUri);
    if (decision !== "approve") {
      cb.searchParams.set("error", "access_denied");
      cb.searchParams.set("error_description", "The user denied the authorization request.");
      if (state) cb.searchParams.set("state", state);
      return c.redirect(cb.toString(), 302);
    }

    const rawCode = randomToken(32);
    const codeHash = await sha256(rawCode);
    const now = new Date();

    await db.insert(oauthAuthCodes).values({
      codeHash,
      clientId,
      userId: actor.userId,
      redirectUri,
      scope,
      resource,
      codeChallenge,
      codeChallengeMethod,
      expiresAt: new Date(now.getTime() + AUTH_CODE_TTL_MS),
      createdAt: now,
    });

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "oauth.authorized",
      targetType: "oauth_client",
      targetId: clientId,
      metadata: { clientName: check.client.clientName, scope },
    });

    cb.searchParams.set("code", rawCode);
    if (state) cb.searchParams.set("state", state);
    return c.redirect(cb.toString(), 302);
  });

  // 5. Token Exchange & Rotating Refresh Tokens (POST /oauth/token)
  app.post("/oauth/token", async (c) => {
    const body = await readFormOrJson(c);
    const grantType = body.grant_type ?? "";
    c.header("Cache-Control", "no-store");
    c.header("Pragma", "no-cache");

    if (grantType === "authorization_code") {
      const code = body.code ?? "";
      const redirectUri = body.redirect_uri ?? "";
      const clientId = body.client_id ?? "";
      const codeVerifier = body.code_verifier ?? "";

      if (!code || !redirectUri || !clientId || !codeVerifier) {
        return c.json(
          {
            error: "invalid_request",
            error_description: "code, redirect_uri, client_id, and code_verifier are required",
          },
          400,
        );
      }

      const codeHash = await sha256(code);
      const [codeRow] = await db
        .select()
        .from(oauthAuthCodes)
        .where(eq(oauthAuthCodes.codeHash, codeHash))
        .limit(1);

      const now = new Date();
      if (
        !codeRow ||
        codeRow.consumedAt ||
        codeRow.expiresAt.getTime() <= now.getTime() ||
        codeRow.clientId !== clientId ||
        codeRow.redirectUri !== redirectUri
      ) {
        return c.json(
          { error: "invalid_grant", error_description: "Authorization code is invalid or expired" },
          400,
        );
      }

      // Single-use code: mark consumed before verifying PKCE so brute-force replay fails
      await db
        .update(oauthAuthCodes)
        .set({ consumedAt: now })
        .where(eq(oauthAuthCodes.codeHash, codeHash));

      const computedChallenge = await sha256Base64Url(codeVerifier);
      if (computedChallenge !== codeRow.codeChallenge) {
        return c.json(
          { error: "invalid_grant", error_description: "PKCE code_verifier mismatch" },
          400,
        );
      }

      const [user] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, codeRow.userId), isNull(users.deletedAt)))
        .limit(1);
      if (!user || (user.role !== "admin" && user.role !== "coach")) {
        return c.json(
          { error: "invalid_grant", error_description: "User no longer has coach or admin access" },
          400,
        );
      }

      const aud = codeRow.resource || resourceUrl;
      const accessToken = await signBearerToken(
        {
          sub: user.id,
          role: user.role,
          aud,
          scope: codeRow.scope,
          client_id: codeRow.clientId,
        },
        config.JWT_SECRET,
        ACCESS_TOKEN_TTL_SECONDS,
      );

      const rawRefresh = `cr_rt_${randomToken(32)}`;
      await db.insert(oauthRefreshTokens).values({
        tokenHash: await sha256(rawRefresh),
        clientId: codeRow.clientId,
        userId: user.id,
        scope: codeRow.scope,
        resource: aud,
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
        lastUsedAt: now,
        createdAt: now,
      });

      return c.json({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: rawRefresh,
        scope: codeRow.scope,
      });
    }

    if (grantType === "refresh_token") {
      const refreshToken = body.refresh_token ?? "";
      const clientId = body.client_id ?? "";
      if (!refreshToken || !clientId) {
        return c.json(
          { error: "invalid_request", error_description: "refresh_token and client_id are required" },
          400,
        );
      }

      const tokenHash = await sha256(refreshToken);
      const [rtRow] = await db
        .select()
        .from(oauthRefreshTokens)
        .where(eq(oauthRefreshTokens.tokenHash, tokenHash))
        .limit(1);

      const now = new Date();
      if (
        !rtRow ||
        rtRow.revokedAt ||
        rtRow.expiresAt.getTime() <= now.getTime() ||
        rtRow.clientId !== clientId
      ) {
        return c.json(
          { error: "invalid_grant", error_description: "Refresh token is invalid, revoked, or expired" },
          400,
        );
      }

      // Rotate refresh token (revoke old token, issue new one)
      await db
        .update(oauthRefreshTokens)
        .set({ revokedAt: now, lastUsedAt: now })
        .where(eq(oauthRefreshTokens.id, rtRow.id));

      const [user] = await db
        .select()
        .from(users)
        .where(and(eq(users.id, rtRow.userId), isNull(users.deletedAt)))
        .limit(1);
      if (!user || (user.role !== "admin" && user.role !== "coach")) {
        return c.json(
          { error: "invalid_grant", error_description: "User no longer has coach or admin access" },
          400,
        );
      }

      const aud = rtRow.resource || resourceUrl;
      const accessToken = await signBearerToken(
        {
          sub: user.id,
          role: user.role,
          aud,
          scope: rtRow.scope,
          client_id: rtRow.clientId,
        },
        config.JWT_SECRET,
        ACCESS_TOKEN_TTL_SECONDS,
      );

      const nextRawRefresh = `cr_rt_${randomToken(32)}`;
      await db.insert(oauthRefreshTokens).values({
        tokenHash: await sha256(nextRawRefresh),
        clientId: rtRow.clientId,
        userId: user.id,
        scope: rtRow.scope,
        resource: aud,
        expiresAt: new Date(now.getTime() + REFRESH_TOKEN_TTL_MS),
        lastUsedAt: now,
        createdAt: now,
      });

      return c.json({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: nextRawRefresh,
        scope: rtRow.scope,
      });
    }

    return c.json(
      {
        error: "unsupported_grant_type",
        error_description: "Supported grant_types: authorization_code, refresh_token",
      },
      400,
    );
  });

  // 6. Token Revocation (RFC 7009)
  app.post("/oauth/revoke", async (c) => {
    const body = await readFormOrJson(c);
    const token = (body.token ?? "").trim();
    if (token) {
      const tokenHash = await sha256(token);
      await db
        .update(oauthRefreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(oauthRefreshTokens.tokenHash, tokenHash), isNull(oauthRefreshTokens.revokedAt)));
    }
    return c.json({ ok: true });
  });

  // 7. Admin Connected OAuth Apps Management (for /admin -> AI & MCP tab)
  app.get("/api/v1/admin/oauth/connections", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const rows = await db
      .select({
        id: oauthRefreshTokens.id,
        clientId: oauthRefreshTokens.clientId,
        clientName: oauthClients.clientName,
        userId: oauthRefreshTokens.userId,
        userEmail: users.email,
        userFirstName: users.firstName,
        userLastName: users.lastName,
        userRole: users.role,
        scope: oauthRefreshTokens.scope,
        lastUsedAt: oauthRefreshTokens.lastUsedAt,
        revokedAt: oauthRefreshTokens.revokedAt,
        expiresAt: oauthRefreshTokens.expiresAt,
        createdAt: oauthRefreshTokens.createdAt,
      })
      .from(oauthRefreshTokens)
      .innerJoin(oauthClients, eq(oauthClients.clientId, oauthRefreshTokens.clientId))
      .innerJoin(users, eq(users.id, oauthRefreshTokens.userId))
      .orderBy(desc(oauthRefreshTokens.createdAt))
      .limit(100);

    return c.json({
      connections: rows.map((r) => ({
        id: r.id,
        clientId: r.clientId,
        clientName: r.clientName,
        userEmail: r.userEmail,
        userName: `${r.userFirstName} ${r.userLastName}`,
        userRole: r.userRole,
        scope: r.scope,
        lastUsedAt: r.lastUsedAt,
        revokedAt: r.revokedAt,
        expiresAt: r.expiresAt,
        createdAt: r.createdAt,
      })),
    });
  });

  app.delete("/api/v1/admin/oauth/connections/:id", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;
    const { actor } = auth;
    const id = c.req.param("id");

    const [updated] = await db
      .update(oauthRefreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(oauthRefreshTokens.id, id))
      .returning();

    if (!updated) {
      return c.json({ error: "OAuth connection not found" }, 404);
    }

    await logAudit(db, {
      actorUserId: actor.userId,
      action: "oauth.revoked",
      targetType: "oauth_refresh_token",
      targetId: id,
      metadata: { clientId: updated.clientId, userId: updated.userId },
    });

    return c.json({ ok: true });
  });
}
