import type { Hono } from "hono";
import { and, count, eq, gte, isNull, or } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import {
  announcements,
  authTokens,
  emailDeliveries,
  eventRegistrations,
  events,
  memberships,
  transactions,
  users,
} from "../db/schema.js";
import { requireRole, type AppEnv } from "../lib/auth-context.js";
import { getEmailHealthStatus } from "../lib/email.js";
import { getClubSettings } from "../lib/settings.js";

export interface CloudflareUsageStats {
  configured: boolean;
  periodStart?: string;
  workersRequestsThisMonth?: number | null;
  d1ReadQueriesThisMonth?: number | null;
  d1WriteQueriesThisMonth?: number | null;
  d1RowsReadThisMonth?: number | null;
  d1RowsWrittenThisMonth?: number | null;
  error?: string;
}

async function fetchCloudflareUsageStats(
  config: AppConfig,
  monthStart: Date,
): Promise<CloudflareUsageStats> {
  if (!config.CF_ACCOUNT_ID || !config.CF_API_TOKEN) {
    return { configured: false };
  }

  const now = new Date();
  const startDate = monthStart.toISOString().slice(0, 10);
  const endDate = now.toISOString().slice(0, 10);

  const query = `
    query ClubRosterUsage($accountTag: string!, $startIso: Time!, $endIso: Time!, $startDate: Date!, $endDate: Date!) {
      viewer {
        accounts(filter: { accountTag: $accountTag }) {
          workersInvocationsAdaptive(limit: 1000, filter: { datetime_geq: $startIso, datetime_leq: $endIso }) {
            sum {
              requests
            }
          }
          d1AnalyticsAdaptiveGroups(limit: 1000, filter: { date_geq: $startDate, date_leq: $endDate }) {
            sum {
              readQueries
              writeQueries
              rowsRead
              rowsWritten
            }
          }
        }
      }
    }
  `;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const res = await fetch("https://api.cloudflare.com/client/v4/graphql", {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${config.CF_API_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query,
        variables: {
          accountTag: config.CF_ACCOUNT_ID,
          startIso: monthStart.toISOString(),
          endIso: now.toISOString(),
          startDate,
          endDate,
        },
      }),
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        configured: true,
        periodStart: monthStart.toISOString(),
        error: `Cloudflare Analytics API returned HTTP ${res.status}. Ensure CF_API_TOKEN has Account Analytics:Read permission.`,
      };
    }

    const payload = (await res.json()) as {
      errors?: Array<{ message?: string }>;
      data?: {
        viewer?: {
          accounts?: Array<{
            workersInvocationsAdaptive?: Array<{ sum?: { requests?: number } }>;
            d1AnalyticsAdaptiveGroups?: Array<{
              sum?: {
                readQueries?: number;
                writeQueries?: number;
                rowsRead?: number;
                rowsWritten?: number;
              };
            }>;
          }>;
        };
      };
    };

    if (payload.errors && payload.errors.length > 0 && !payload.data?.viewer?.accounts?.length) {
      return {
        configured: true,
        periodStart: monthStart.toISOString(),
        error: payload.errors[0]?.message ?? "Cloudflare GraphQL query error",
      };
    }

    const acct = payload.data?.viewer?.accounts?.[0];
    const workersRequests = (acct?.workersInvocationsAdaptive ?? []).reduce(
      (acc, row) => acc + Number(row.sum?.requests ?? 0),
      0,
    );
    const d1Groups = acct?.d1AnalyticsAdaptiveGroups ?? [];
    const d1ReadQueries = d1Groups.reduce((acc, row) => acc + Number(row.sum?.readQueries ?? 0), 0);
    const d1WriteQueries = d1Groups.reduce(
      (acc, row) => acc + Number(row.sum?.writeQueries ?? 0),
      0,
    );
    const d1RowsRead = d1Groups.reduce((acc, row) => acc + Number(row.sum?.rowsRead ?? 0), 0);
    const d1RowsWritten = d1Groups.reduce((acc, row) => acc + Number(row.sum?.rowsWritten ?? 0), 0);

    return {
      configured: true,
      periodStart: monthStart.toISOString(),
      workersRequestsThisMonth: workersRequests,
      d1ReadQueriesThisMonth: d1ReadQueries,
      d1WriteQueriesThisMonth: d1WriteQueries,
      d1RowsReadThisMonth: d1RowsRead,
      d1RowsWrittenThisMonth: d1RowsWritten,
    };
  } catch (err) {
    return {
      configured: true,
      periodStart: monthStart.toISOString(),
      error:
        err instanceof Error
          ? `Could not fetch Cloudflare usage: ${err.message}`
          : "Could not fetch Cloudflare usage",
    };
  }
}

export function registerUsageRoutes(
  app: Hono<AppEnv>,
  deps: { db: Database; config: AppConfig },
) {
  const { db, config } = deps;

  app.get("/api/v1/admin/usage", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
    const billingMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

    const [
      settings,
      emailHealth,
      [annEmailRow],
      [authEmailRow],
      [memberCountRow],
      [activeMemberRow],
      [eventCountRow],
      [annCountRow],
      [txCountRow],
      [regCountRow],
    ] = await Promise.all([
      getClubSettings(db),
      getEmailHealthStatus(db, config),
      db
        .select({ value: count() })
        .from(emailDeliveries)
        .where(and(eq(emailDeliveries.status, "sent"), gte(emailDeliveries.createdAt, monthStart))),
      db
        .select({ value: count() })
        .from(authTokens)
        .where(gte(authTokens.createdAt, monthStart)),
      db.select({ value: count() }).from(users).where(isNull(users.deletedAt)),
      db
        .select({ value: count() })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(
          and(
            eq(memberships.status, "active"),
            or(isNull(memberships.expiresAt), gte(memberships.expiresAt, now)),
            isNull(users.deletedAt),
          ),
        ),
      db.select({ value: count() }).from(events),
      db.select({ value: count() }).from(announcements),
      db.select({ value: count() }).from(transactions),
      db.select({ value: count() }).from(eventRegistrations),
    ]);

    const announcementEmailsThisMonth = Number(annEmailRow?.value ?? 0);
    const authEmailsThisMonth = Number(authEmailRow?.value ?? 0);
    const sentThisMonth = announcementEmailsThisMonth + authEmailsThisMonth;
    const monthlyLimit = settings.monthlyEmailLimit || 3000;
    const percentUsed = Math.round((sentThisMonth / monthlyLimit) * 1000) / 10;

    const cloudflare = await fetchCloudflareUsageStats(config, monthStart);

    return c.json({
      billingMonth,
      periodStart: monthStart.toISOString(),
      email: {
        sentThisMonth,
        announcementEmailsThisMonth,
        authEmailsThisMonth,
        monthlyLimit,
        percentUsed,
        warning: percentUsed >= 80,
      },
      emailHealth,
      database: {
        members: Number(memberCountRow?.value ?? 0),
        activeMembers: Number(activeMemberRow?.value ?? 0),
        events: Number(eventCountRow?.value ?? 0),
        announcements: Number(annCountRow?.value ?? 0),
        transactions: Number(txCountRow?.value ?? 0),
        registrations: Number(regCountRow?.value ?? 0),
      },
      cloudflare,
    });
  });
}
