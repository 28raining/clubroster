import { and, eq, isNull } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import { clubRoleAssignments, clubRoles, users } from "../db/schema.js";

export interface InboundEmailMessage {
  readonly from: string;
  readonly to: string;
  forward(rcptTo: string): Promise<unknown>;
  setReject(reason: string): void;
}

export interface InboundEmailResult {
  action: "forwarded" | "rejected";
  alias: string | null;
  forwardedTo: string[];
  failed: Array<{ email: string; error: string }>;
  reason?: string;
}

export interface EmailRoutingSetupStatus {
  clubDomain: string;
  outbound: {
    provider: string;
    emailFrom: string;
    resendConfigured: boolean;
    resendDomainStatus?: "verified" | "pending" | "not_found" | "error";
    resendDomainName?: string | null;
    error?: string;
  };
  cloudflare: {
    configured: boolean;
    zoneId?: string | null;
    zoneName?: string | null;
    routingEnabled?: boolean | null;
    routingStatus?: string | null;
    catchAllEnabled?: boolean | null;
    catchAllAction?: string | null;
    catchAllWorker?: string | null;
    destinationsChecked: boolean;
    destinations: Record<string, "verified" | "pending" | "unverified">;
    error?: string;
  };
}

export function normalizeClubDomain(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
  return cleaned || "yourclub.org";
}

export function extractEmailAddress(raw: string): string | null {
  const angleMatch = raw.match(/<([^<>]+)>/);
  const addr = (angleMatch ? angleMatch[1] : raw).trim().toLowerCase();
  if (!addr.includes("@")) return null;
  return addr;
}

export function extractAliasLocalPart(toHeader: string): string | null {
  const addr = extractEmailAddress(toHeader);
  if (!addr) return null;
  const atIdx = addr.indexOf("@");
  if (atIdx <= 0) return null;
  const local = addr.slice(0, atIdx).trim().toLowerCase();
  const plusIdx = local.indexOf("+");
  const base = (plusIdx >= 0 ? local.slice(0, plusIdx) : local).trim();
  return base || null;
}

function extractEmailDomain(email: string): string | null {
  const addr = extractEmailAddress(email);
  if (!addr) return null;
  const atIdx = addr.lastIndexOf("@");
  return atIdx > 0 ? addr.slice(atIdx + 1).toLowerCase() : null;
}

/**
 * Cloudflare Email Worker handler backed directly by ClubRoster's D1 database.
 * ClubRoster is the single source of truth for custom-domain aliases (e.g. president@svtriclub.org).
 * Unmatched or vacant addresses are rejected by default with SMTP 550.
 */
export async function handleInboundEmail(deps: {
  db: Database;
  config: AppConfig;
  message: InboundEmailMessage;
}): Promise<InboundEmailResult> {
  const { db, config, message } = deps;
  const alias = extractAliasLocalPart(message.to);
  if (!alias) {
    message.setReject("Address not found");
    return { action: "rejected", alias: null, forwardedTo: [], failed: [], reason: "invalid_recipient" };
  }

  const clubDomain = normalizeClubDomain(config.CLUB_DOMAIN);
  const recipientDomain = extractEmailDomain(message.to);

  const rows = await db
    .select({
      email: users.email,
    })
    .from(clubRoles)
    .innerJoin(clubRoleAssignments, eq(clubRoleAssignments.roleId, clubRoles.id))
    .innerJoin(users, eq(users.id, clubRoleAssignments.userId))
    .where(and(eq(clubRoles.slug, alias), isNull(users.deletedAt)));

  const destinations = Array.from(
    new Set(
      rows
        .map((r) => r.email.trim().toLowerCase())
        .filter((email) => {
          if (!email || !email.includes("@")) return false;
          const domain = extractEmailDomain(email);
          // Prevent infinite forwarding loops back to the club's own routing domain
          if (domain && (domain === clubDomain || (recipientDomain && domain === recipientDomain))) {
            return false;
          }
          return true;
        }),
    ),
  );

  if (destinations.length === 0) {
    message.setReject("Address not found");
    return { action: "rejected", alias, forwardedTo: [], failed: [], reason: "no_recipients" };
  }

  const forwardedTo: string[] = [];
  const failed: Array<{ email: string; error: string }> = [];

  for (const dest of destinations) {
    try {
      await message.forward(dest);
      forwardedTo.push(dest);
    } catch (err) {
      failed.push({
        email: dest,
        error: err instanceof Error ? err.message : "Forward failed",
      });
    }
  }

  if (forwardedTo.length === 0) {
    message.setReject("Unable to deliver to assigned recipients");
    return {
      action: "rejected",
      alias,
      forwardedTo,
      failed,
      reason: "all_forwards_failed",
    };
  }

  return {
    action: "forwarded",
    alias,
    forwardedTo,
    failed,
  };
}

async function fetchJsonWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs = 4500,
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function getEmailRoutingSetupStatus(params: {
  config: AppConfig;
  assignedEmails: string[];
  fetchImpl?: typeof fetch;
}): Promise<EmailRoutingSetupStatus> {
  const { config, assignedEmails } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  const clubDomain = normalizeClubDomain(config.CLUB_DOMAIN);
  const fromDomain = extractEmailDomain(config.EMAIL_FROM) ?? clubDomain;

  const uniqueEmails = Array.from(
    new Set(assignedEmails.map((e) => e.trim().toLowerCase()).filter(Boolean)),
  );

  // 1. Outbound sending status (Resend domain verification check when EMAIL_PROVIDER=resend)
  const outboundPromise = (async (): Promise<EmailRoutingSetupStatus["outbound"]> => {
    const base: EmailRoutingSetupStatus["outbound"] = {
      provider: config.EMAIL_PROVIDER,
      emailFrom: config.EMAIL_FROM,
      resendConfigured: Boolean(config.RESEND_API_KEY),
    };
    if (config.EMAIL_PROVIDER !== "resend" || !config.RESEND_API_KEY) {
      return base;
    }
    try {
      const res = await fetchJsonWithTimeout(fetchImpl, "https://api.resend.com/domains", {
        method: "GET",
        headers: { Authorization: `Bearer ${config.RESEND_API_KEY}` },
      });
      if (!res.ok) {
        return {
          ...base,
          resendDomainStatus: "error",
          error: `Resend API returned HTTP ${res.status}.`,
        };
      }
      const list = (res.data.data as Array<{ name?: string; status?: string }> | undefined) ?? [];
      const matched = list.find((d) => {
        const name = (d.name ?? "").toLowerCase();
        return name === fromDomain || name === clubDomain;
      });
      if (!matched) {
        return {
          ...base,
          resendDomainStatus: "not_found",
          resendDomainName: fromDomain,
        };
      }
      const statusLower = (matched.status ?? "").toLowerCase();
      return {
        ...base,
        resendDomainStatus: statusLower === "verified" ? "verified" : "pending",
        resendDomainName: matched.name ?? fromDomain,
      };
    } catch (err) {
      return {
        ...base,
        resendDomainStatus: "error",
        error: err instanceof Error ? err.message : "Could not check Resend domain status",
      };
    }
  })();

  // 2. Cloudflare Email Routing live status + per-member destination address verification
  const cfPromise = (async (): Promise<EmailRoutingSetupStatus["cloudflare"]> => {
    if (!config.CF_ACCOUNT_ID || !config.CF_API_TOKEN) {
      return {
        configured: false,
        destinationsChecked: false,
        destinations: {},
      };
    }

    const cfHeaders = {
      Authorization: `Bearer ${config.CF_API_TOKEN}`,
      "Content-Type": "application/json",
    };

    try {
      const zoneRes = await fetchJsonWithTimeout(
        fetchImpl,
        `https://api.cloudflare.com/client/v4/zones?name=${encodeURIComponent(clubDomain)}`,
        { method: "GET", headers: cfHeaders },
      );

      if (!zoneRes.ok) {
        return {
          configured: true,
          destinationsChecked: false,
          destinations: {},
          error:
            zoneRes.status === 403
              ? "CF_API_TOKEN needs Zone → Zone:Read, Zone → Zone Settings:Read, Zone → Email Routing Rules:Read, and Account → Email Routing Addresses:Edit."
              : `Cloudflare Zones API returned HTTP ${zoneRes.status}.`,
        };
      }

      const zones = (zoneRes.data.result as Array<{ id?: string; name?: string }> | undefined) ?? [];
      const zone = zones[0];
      const zoneId = zone?.id ?? null;

      // Always check account-level destination addresses even if zone isn't found
      const destPromise = fetchJsonWithTimeout(
        fetchImpl,
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.CF_ACCOUNT_ID)}/email/routing/addresses?per_page=100`,
        { method: "GET", headers: cfHeaders },
      );

      const routingPromise = zoneId
        ? fetchJsonWithTimeout(
            fetchImpl,
            `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/email/routing`,
            { method: "GET", headers: cfHeaders },
          )
        : Promise.resolve(null);

      const catchAllPromise = zoneId
        ? fetchJsonWithTimeout(
            fetchImpl,
            `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}/email/routing/rules/catch_all`,
            { method: "GET", headers: cfHeaders },
          )
        : Promise.resolve(null);

      const [destRes, routingRes, catchAllRes] = await Promise.all([
        destPromise,
        routingPromise,
        catchAllPromise,
      ]);

      const errors: string[] = [];

      let routingEnabled: boolean | null = null;
      let routingStatus: string | null = null;
      if (routingRes) {
        if (routingRes.ok) {
          const r = (routingRes.data.result as { enabled?: boolean; status?: string } | undefined) ?? {};
          routingEnabled = Boolean(r.enabled);
          routingStatus = r.status ?? null;
        } else {
          errors.push(
            routingRes.status === 403
              ? "Email Routing status check returned HTTP 403 — add Zone → Zone Settings:Read permission to CF_API_TOKEN."
              : `Email Routing status check returned HTTP ${routingRes.status}`,
          );
        }
      } else {
        errors.push(`Cloudflare zone "${clubDomain}" not found under this account.`);
      }

      let catchAllEnabled: boolean | null = null;
      let catchAllAction: string | null = null;
      let catchAllWorker: string | null = null;
      if (catchAllRes) {
        if (catchAllRes.ok) {
          const ca =
            (catchAllRes.data.result as {
              enabled?: boolean;
              actions?: Array<{ type?: string; value?: string[] }>;
            } | undefined) ?? {};
          catchAllEnabled = Boolean(ca.enabled);
          const firstAction = ca.actions?.[0];
          catchAllAction = firstAction?.type ?? null;
          catchAllWorker =
            firstAction?.type === "worker" && Array.isArray(firstAction.value)
              ? (firstAction.value[0] ?? null)
              : null;
        } else {
          errors.push(
            catchAllRes.status === 403
              ? "Catch-all rule check returned HTTP 403 — add Zone → Email Routing Rules:Read permission to CF_API_TOKEN."
              : `Catch-all rule check returned HTTP ${catchAllRes.status}`,
          );
        }
      }

      const destinations: Record<string, "verified" | "pending" | "unverified"> = {};
      let destinationsChecked = false;
      if (destRes.ok) {
        destinationsChecked = true;
        const addrList =
          (destRes.data.result as Array<{ email?: string; verified?: string | null }> | undefined) ?? [];
        const statusByEmail = new Map<string, "verified" | "pending">();
        for (const item of addrList) {
          if (!item.email) continue;
          statusByEmail.set(item.email.toLowerCase(), item.verified ? "verified" : "pending");
        }
        for (const email of uniqueEmails) {
          destinations[email] = statusByEmail.get(email) ?? "unverified";
        }
      } else {
        errors.push(
          destRes.status === 403
            ? "Add Account → Email Routing Addresses:Read (or Edit) permission to CF_API_TOKEN to check member verification."
            : `Destination addresses check returned HTTP ${destRes.status}`,
        );
      }

      return {
        configured: true,
        zoneId,
        zoneName: zone?.name ?? clubDomain,
        routingEnabled,
        routingStatus,
        catchAllEnabled,
        catchAllAction,
        catchAllWorker,
        destinationsChecked,
        destinations,
        ...(errors.length > 0 ? { error: errors.join(" · ") } : {}),
      };
    } catch (err) {
      return {
        configured: true,
        destinationsChecked: false,
        destinations: {},
        error:
          err instanceof Error
            ? `Could not fetch Cloudflare Email Routing status: ${err.message}`
            : "Could not fetch Cloudflare Email Routing status",
      };
    }
  })();

  const [outbound, cloudflare] = await Promise.all([outboundPromise, cfPromise]);
  return { clubDomain, outbound, cloudflare };
}

export async function sendCloudflareDestinationVerification(params: {
  config: AppConfig;
  email: string;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: true; status: "verified" | "pending" } | { ok: false; error: string }> {
  const { config } = params;
  const email = params.email.trim().toLowerCase();
  const fetchImpl = params.fetchImpl ?? fetch;

  if (!config.CF_ACCOUNT_ID || !config.CF_API_TOKEN) {
    return {
      ok: false,
      error: "Set CF_ACCOUNT_ID and CF_API_TOKEN in your Worker secrets to send verification links from ClubRoster.",
    };
  }

  try {
    const res = await fetchJsonWithTimeout(
      fetchImpl,
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.CF_ACCOUNT_ID)}/email/routing/addresses`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.CF_API_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email }),
      },
    );

    if (!res.ok) {
      const cfErr = (res.data.errors as Array<{ message?: string }> | undefined)?.[0]?.message;
      if (res.status === 403) {
        return {
          ok: false,
          error:
            "CF_API_TOKEN needs Account → Email Routing Addresses:Edit permission to send verification emails (or add the address manually in Cloudflare Dashboard).",
        };
      }
      return { ok: false, error: cfErr ?? `Cloudflare API returned HTTP ${res.status}.` };
    }

    const result = (res.data.result as { verified?: string | null } | undefined) ?? {};
    return { ok: true, status: result.verified ? "verified" : "pending" };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to reach Cloudflare API",
    };
  }
}
