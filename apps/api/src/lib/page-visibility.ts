import type { PageVisibilityRule } from "@clubroster/shared";
import { and, eq, gt } from "drizzle-orm";
import type { Database } from "../db/index.js";
import type { AppConfig } from "../config.js";
import { memberships, sessions, users } from "../db/schema.js";
import { sha256 } from "./crypto.js";
import { SESSION_COOKIE_NAME } from "./auth-context.js";
import { getClubSettings } from "./settings.js";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normalizePath(p: string): string {
  const cleaned = p.split("?")[0].trim();
  if (cleaned.length > 1 && cleaned.endsWith("/")) return cleaned.slice(0, -1);
  return cleaned || "/";
}

export function matchPageVisibilityRule(
  pathname: string,
  rules: PageVisibilityRule[],
): PageVisibilityRule | null {
  const norm = normalizePath(pathname);
  const normNoHtml = norm.endsWith(".html") ? norm.slice(0, -5) || "/" : norm;

  for (const rule of rules) {
    const pattern = normalizePath(rule.path);
    if (pattern.endsWith("/*")) {
      const prefix = pattern.slice(0, -2);
      if (norm === prefix || norm.startsWith(`${prefix}/`)) return rule;
    } else {
      const patNoHtml = pattern.endsWith(".html") ? pattern.slice(0, -5) || "/" : pattern;
      if (norm === pattern || normNoHtml === patNoHtml) return rule;
    }
  }
  return null;
}

function readCookieFromHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function renderPageVisibilityGateHtml(params: {
  clubName: string;
  reason: "signed_in" | "active_member";
  membershipStatus?: string;
}): string {
  const title =
    params.reason === "active_member" && params.membershipStatus
      ? "Active Membership Required"
      : "Members-Only Page";
  const body =
    params.reason === "active_member" && params.membershipStatus
      ? `Your membership status is currently <strong>${escapeHtml(params.membershipStatus)}</strong>. Renew your membership to view this page.`
      : `Sign in with your ${escapeHtml(params.clubName)} account to view this members-only page.`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — ${escapeHtml(params.clubName)}</title>
  <script src="/sdk/clubroster.js" defer></script>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px 16px; }
    .gate { max-width: 460px; width: 100%; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; box-shadow: 0 12px 32px rgba(15,23,42,0.06); display: grid; gap: 16px; }
    .club { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #0284c7; }
    h1 { margin: 0; font-size: 22px; }
    p { margin: 0; color: #475569; line-height: 1.6; font-size: 15px; }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    a.link { color: #475569; font-size: 14px; text-decoration: none; }
    a.link:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <div class="gate">
    <div class="club">${escapeHtml(params.clubName)}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${body}</p>
    <div class="actions">
      ${
        params.reason === "active_member" && params.membershipStatus
          ? `<a href="/join.html" class="cr-btn">Renew Membership</a>`
          : `<button type="button" class="cr-btn" id="gate-signin">Member Sign In</button>`
      }
      <a href="/" class="link">&larr; Back to Home</a>
    </div>
  </div>
  <script>
    window.addEventListener("DOMContentLoaded", () => {
      const sdk = window.ClubRosterSDK;
      const btn = document.getElementById("gate-signin");
      if (btn && sdk) {
        btn.addEventListener("click", () => {
          sdk.openLoginModal(() => window.location.reload());
        });
      }
      if (sdk) {
        sdk.defaultClient.onAuthChange(() => window.location.reload());
      }
    });
  </script>
</body>
</html>`;
}

/**
 * Evaluates board-configured Page Visibility Rules for static HTML pages.
 * Returns a gated HTML Response if access is denied, or `null` if the page may be served.
 */
export async function checkPageVisibility(
  request: Request,
  db: Database,
  config: AppConfig,
): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  const pathname = new URL(request.url).pathname;
  // Never gate API, SDK, console, or static asset files (CSS/JS/images/fonts)
  if (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/sdk/") ||
    pathname.startsWith("/console/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/coach" ||
    pathname.startsWith("/coach/") ||
    pathname === "/dev-inbox" ||
    /\.(css|js|mjs|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|json|xml|txt|map)$/i.test(pathname)
  ) {
    return null;
  }

  const settings = await getClubSettings(db, {
    cacheKey: config.NODE_ENV === "production" ? config.CLUB_DOMAIN : undefined,
    ttlMs: config.NODE_ENV === "production" ? 30_000 : 0,
  });
  if (!settings.pageVisibilityRules || settings.pageVisibilityRules.length === 0) {
    return null;
  }

  const matched = matchPageVisibilityRule(pathname, settings.pageVisibilityRules);
  if (!matched || matched.access === "public") return null;

  const rawSession = readCookieFromHeader(request.headers.get("cookie"), SESSION_COOKIE_NAME);
  let user: { role: string; membershipStatus: string } | null = null;

  if (rawSession) {
    const tokenHash = await sha256(rawSession);
    const [row] = await db
      .select({
        role: users.role,
        membershipStatus: memberships.status,
        expiresAt: memberships.expiresAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .leftJoin(memberships, eq(memberships.userId, users.id))
      .where(and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, new Date())))
      .limit(1);
    if (row) {
      let resolvedStatus = row.membershipStatus ?? "pending";
      if (resolvedStatus === "active" && row.expiresAt && row.expiresAt.getTime() < Date.now()) {
        resolvedStatus = "expired";
      }
      user = {
        role: row.role,
        membershipStatus: resolvedStatus,
      };
    }
  }

  if (!user) {
    return new Response(
      renderPageVisibilityGateHtml({
        clubName: config.CLUB_NAME,
        reason: matched.access,
      }),
      {
        status: 401,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  if (
    matched.access === "active_member" &&
    user.membershipStatus !== "active" &&
    user.role === "member"
  ) {
    return new Response(
      renderPageVisibilityGateHtml({
        clubName: config.CLUB_NAME,
        reason: "active_member",
        membershipStatus: user.membershipStatus,
      }),
      {
        status: 403,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
  }

  return null;
}
