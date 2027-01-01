import type { Hono } from "hono";
import { eq, isNull } from "drizzle-orm";
import type { Database } from "../db/index.js";
import {
  eventRegistrations,
  events,
  memberships,
  memberTypes,
  transactions,
  users,
} from "../db/schema.js";
import { requireRole, type AppEnv } from "../lib/auth-context.js";
import { resolveMembershipStatus } from "./members/service.js";

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function toMonthKey(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(monthKey: string, includeYear: boolean): string {
  const [yStr, mStr] = monthKey.split("-");
  const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
  return includeYear ? `${MONTH_SHORT[mIdx]} '${yStr.slice(-2)}` : MONTH_SHORT[mIdx];
}

function buildMonthRange(count: number, endDate: Date): string[] {
  const out: string[] = [];
  const endY = endDate.getUTCFullYear();
  const endM = endDate.getUTCMonth();
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(endY, endM - i, 1));
    out.push(toMonthKey(d));
  }
  return out;
}

function buildFutureMonthRange(count: number, startDate: Date): string[] {
  const out: string[] = [];
  const startY = startDate.getUTCFullYear();
  const startM = startDate.getUTCMonth();
  for (let i = 0; i < count; i += 1) {
    const d = new Date(Date.UTC(startY, startM + i, 1));
    out.push(toMonthKey(d));
  }
  return out;
}

function monthBoundsUtc(monthKey: string, clampEndMs?: number): { startMs: number; endMs: number } {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const startMs = Date.UTC(y, m, 1, 0, 0, 0, 0);
  const rawEndMs = Date.UTC(y, m + 1, 0, 23, 59, 59, 999);
  const endMs = clampEndMs != null ? Math.min(rawEndMs, clampEndMs) : rawEndMs;
  return { startMs, endMs };
}

function genderBucket(raw: string | null | undefined): { key: string; label: string } {
  if (raw === "female") return { key: "female", label: "Female" };
  if (raw === "male") return { key: "male", label: "Male" };
  if (raw === "non_binary") return { key: "non_binary", label: "Non-Binary" };
  if (raw === "prefer_not_to_say") return { key: "prefer_not_to_say", label: "Prefer not to say" };
  return { key: "unspecified", label: "Unspecified" };
}

export function registerAnalyticsRoutes(app: Hono<AppEnv>, deps: { db: Database }) {
  const { db } = deps;

  app.get("/api/v1/admin/analytics", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const rangeParam = (c.req.query("range") ?? "12m").toLowerCase();
    const range: "6m" | "12m" | "all" =
      rangeParam === "6m" ? "6m" : rangeParam === "all" ? "all" : "12m";

    const now = new Date();
    const nowMs = now.getTime();
    const currentMonthKey = toMonthKey(now);

    const [memberRows, eventRows, regRows, txRows] = await Promise.all([
      db
        .select({
          userId: users.id,
          role: users.role,
          gender: users.gender,
          emailBounced: users.emailBounced,
          emailUnsubscribed: users.emailUnsubscribed,
          lastLoginAt: users.lastLoginAt,
          userCreatedAt: users.createdAt,
          status: memberships.status,
          startsAt: memberships.startsAt,
          expiresAt: memberships.expiresAt,
          tierSlug: memberTypes.slug,
          tierName: memberTypes.name,
        })
        .from(users)
        .leftJoin(memberships, eq(memberships.userId, users.id))
        .leftJoin(memberTypes, eq(memberTypes.id, memberships.memberTypeId))
        .where(isNull(users.deletedAt)),
      db
        .select({
          id: events.id,
          category: events.category,
          startsAt: events.startsAt,
          capacity: events.capacity,
        })
        .from(events)
        .where(isNull(events.canceledAt)),
      db
        .select({
          eventId: eventRegistrations.eventId,
          status: eventRegistrations.status,
          checkedInAt: eventRegistrations.checkedInAt,
        })
        .from(eventRegistrations)
        .where(eq(eventRegistrations.status, "confirmed")),
      db
        .select({
          type: transactions.type,
          amountCents: transactions.amountCents,
          createdAt: transactions.createdAt,
        })
        .from(transactions)
        .where(eq(transactions.status, "succeeded")),
    ]);

    // Determine month list
    let monthCount = range === "6m" ? 6 : 12;
    if (range === "all") {
      let earliestMs = nowMs;
      for (const m of memberRows) {
        const t = (m.startsAt ?? m.userCreatedAt)?.getTime();
        if (t && t < earliestMs) earliestMs = t;
      }
      for (const tx of txRows) {
        const t = tx.createdAt?.getTime();
        if (t && t < earliestMs) earliestMs = t;
      }
      for (const ev of eventRows) {
        const t = ev.startsAt?.getTime();
        if (t && t < earliestMs && t <= nowMs) earliestMs = t;
      }
      const earliestDate = new Date(earliestMs);
      const diffMonths =
        (now.getUTCFullYear() - earliestDate.getUTCFullYear()) * 12 +
        (now.getUTCMonth() - earliestDate.getUTCMonth()) +
        1;
      monthCount = Math.max(6, Math.min(36, diffMonths));
    }

    const months = buildMonthRange(monthCount, now);
    const includeYearInLabel = monthCount > 12 || months[0].slice(0, 4) !== months[months.length - 1].slice(0, 4);
    const monthSet = new Set(months);

    // 1. Active Membership Over Time & New Joins
    const membershipHistory = months.map((monthKey) => {
      const { startMs, endMs } = monthBoundsUtc(
        monthKey,
        monthKey === currentMonthKey ? nowMs : undefined,
      );
      let activeCount = 0;
      let newJoins = 0;

      for (const m of memberRows) {
        const effStartMs = (m.startsAt ?? m.userCreatedAt).getTime();
        if (effStartMs >= startMs && effStartMs <= endMs) {
          newJoins += 1;
        }
        if (effStartMs > endMs) continue;
        const rawStatus = m.status ?? "pending";
        if (rawStatus === "pending" || rawStatus === "canceled") continue;
        const expMs = m.expiresAt ? m.expiresAt.getTime() : null;
        if (expMs == null) {
          if (rawStatus === "active") activeCount += 1;
        } else if (expMs >= endMs) {
          activeCount += 1;
        }
      }

      return {
        month: monthKey,
        label: formatMonthLabel(monthKey, includeYearInLabel),
        activeCount,
        newJoins,
      };
    });

    // 2. Upcoming Renewal Forecast (next 6 months) + Roster Breakdown
    const futureMonths = buildFutureMonthRange(6, now);
    const renewalByMonth = new Map<string, number>(futureMonths.map((mk) => [mk, 0]));
    const in30DaysMs = nowMs + 30 * 86_400_000;
    const ago30dMs = nowMs - 30 * 86_400_000;
    const ago90dMs = nowMs - 90 * 86_400_000;

    let activeCount = 0;
    let expiringNext30Days = 0;
    let expiredCount = 0;
    let pendingCount = 0;
    let canceledCount = 0;
    let signedIn30d = 0;
    let signedIn90d = 0;
    let neverSignedIn = 0;
    let emailOptInCount = 0;
    let emailUnsubscribedCount = 0;
    let emailBouncedCount = 0;

    const tierMap = new Map<string, { slug: string; name: string; activeCount: number; totalCount: number }>();
    const genderMap = new Map<string, { key: string; label: string; activeCount: number; totalCount: number }>();

    for (const m of memberRows) {
      const resolved = resolveMembershipStatus(m.status, m.expiresAt, nowMs);
      const isActive = resolved === "active";
      if (isActive) {
        activeCount += 1;
        if (m.expiresAt) {
          const expMs = m.expiresAt.getTime();
          if (expMs >= nowMs && expMs <= in30DaysMs) {
            expiringNext30Days += 1;
          }
          if (expMs >= nowMs) {
            const mk = toMonthKey(m.expiresAt);
            if (renewalByMonth.has(mk)) {
              renewalByMonth.set(mk, (renewalByMonth.get(mk) ?? 0) + 1);
            }
          }
        }
      } else if (resolved === "expired") {
        expiredCount += 1;
      } else if (resolved === "pending") {
        pendingCount += 1;
      } else if (resolved === "canceled") {
        canceledCount += 1;
      }

      const tSlug = m.tierSlug ?? "none";
      const tName = m.tierName ?? "Unassigned";
      const tEntry = tierMap.get(tSlug) ?? { slug: tSlug, name: tName, activeCount: 0, totalCount: 0 };
      tEntry.totalCount += 1;
      if (isActive) tEntry.activeCount += 1;
      tierMap.set(tSlug, tEntry);

      const gb = genderBucket(m.gender);
      const gEntry = genderMap.get(gb.key) ?? { key: gb.key, label: gb.label, activeCount: 0, totalCount: 0 };
      gEntry.totalCount += 1;
      if (isActive) gEntry.activeCount += 1;
      genderMap.set(gb.key, gEntry);

      if (!m.lastLoginAt) {
        neverSignedIn += 1;
      } else {
        const lm = m.lastLoginAt.getTime();
        if (lm >= ago30dMs) signedIn30d += 1;
        if (lm >= ago90dMs) signedIn90d += 1;
      }

      if (m.emailBounced) {
        emailBouncedCount += 1;
      } else if (m.emailUnsubscribed) {
        emailUnsubscribedCount += 1;
      } else {
        emailOptInCount += 1;
      }
    }

    const renewalForecast = futureMonths.map((mk) => ({
      month: mk,
      label: formatMonthLabel(mk, true),
      expiringCount: renewalByMonth.get(mk) ?? 0,
    }));

    // 3. Revenue Over Time (Stacked: Memberships, Events, Donations)
    const revByMonth = new Map<
      string,
      { membershipCents: number; eventCents: number; donationCents: number; totalCents: number }
    >(
      months.map((mk) => [
        mk,
        { membershipCents: 0, eventCents: 0, donationCents: 0, totalCents: 0 },
      ]),
    );
    const revenueTotals = {
      membershipCents: 0,
      eventCents: 0,
      donationCents: 0,
      totalCents: 0,
    };

    for (const tx of txRows) {
      const mk = toMonthKey(tx.createdAt);
      const bucket = revByMonth.get(mk);
      if (!bucket) continue;
      if (tx.type === "membership") {
        bucket.membershipCents += tx.amountCents;
        revenueTotals.membershipCents += tx.amountCents;
      } else if (tx.type === "event") {
        bucket.eventCents += tx.amountCents;
        revenueTotals.eventCents += tx.amountCents;
      } else if (tx.type === "donation") {
        bucket.donationCents += tx.amountCents;
        revenueTotals.donationCents += tx.amountCents;
      }
      bucket.totalCents += tx.amountCents;
      revenueTotals.totalCents += tx.amountCents;
    }

    const revenueHistory = months.map((mk) => {
      const b = revByMonth.get(mk)!;
      return {
        month: mk,
        label: formatMonthLabel(mk, includeYearInLabel),
        ...b,
      };
    });

    // 4. Session Attendance by Month & Sport Category
    const regCountsByEvent = new Map<string, { confirmed: number; checkedIn: number }>();
    for (const r of regRows) {
      const e = regCountsByEvent.get(r.eventId) ?? { confirmed: 0, checkedIn: 0 };
      e.confirmed += 1;
      if (r.checkedInAt) e.checkedIn += 1;
      regCountsByEvent.set(r.eventId, e);
    }

    const attByMonth = new Map<
      string,
      { eventsCount: number; registrationsCount: number; checkedInCount: number }
    >(months.map((mk) => [mk, { eventsCount: 0, registrationsCount: 0, checkedInCount: 0 }]));

    const attByCategoryMap = new Map<
      string,
      { category: string; eventsCount: number; registrationsCount: number; checkedInCount: number }
    >();

    const rangeStartMs = monthBoundsUtc(months[0]).startMs;
    let totalEventsInRange = 0;
    let totalRegistrationsInRange = 0;
    let totalCheckedInInRange = 0;

    for (const ev of eventRows) {
      const mk = toMonthKey(ev.startsAt);
      const rc = regCountsByEvent.get(ev.id) ?? { confirmed: 0, checkedIn: 0 };

      if (monthSet.has(mk)) {
        const mb = attByMonth.get(mk)!;
        mb.eventsCount += 1;
        mb.registrationsCount += rc.confirmed;
        mb.checkedInCount += rc.checkedIn;
      }

      if (ev.startsAt.getTime() >= rangeStartMs) {
        totalEventsInRange += 1;
        totalRegistrationsInRange += rc.confirmed;
        totalCheckedInInRange += rc.checkedIn;
        const cat = ev.category || "other";
        const cb = attByCategoryMap.get(cat) ?? {
          category: cat,
          eventsCount: 0,
          registrationsCount: 0,
          checkedInCount: 0,
        };
        cb.eventsCount += 1;
        cb.registrationsCount += rc.confirmed;
        cb.checkedInCount += rc.checkedIn;
        attByCategoryMap.set(cat, cb);
      }
    }

    const attendanceHistory = months.map((mk) => {
      const b = attByMonth.get(mk)!;
      return {
        month: mk,
        label: formatMonthLabel(mk, includeYearInLabel),
        ...b,
      };
    });

    const attendanceByCategory = Array.from(attByCategoryMap.values())
      .map((c) => ({
        ...c,
        avgPerEvent: c.eventsCount > 0 ? Math.round((c.registrationsCount / c.eventsCount) * 10) / 10 : 0,
      }))
      .sort((a, b) => b.registrationsCount - a.registrationsCount || b.eventsCount - a.eventsCount);

    const byTier = Array.from(tierMap.values()).sort(
      (a, b) => b.activeCount - a.activeCount || b.totalCount - a.totalCount,
    );
    const byGender = Array.from(genderMap.values()).sort(
      (a, b) => b.activeCount - a.activeCount || b.totalCount - a.totalCount,
    );

    return c.json({
      range,
      generatedAt: now.toISOString(),
      membershipHistory,
      renewalForecast,
      revenueHistory,
      revenueTotals,
      attendanceHistory,
      attendanceByCategory,
      attendanceSummary: {
        eventsCount: totalEventsInRange,
        registrationsCount: totalRegistrationsInRange,
        checkedInCount: totalCheckedInInRange,
      },
      rosterBreakdown: {
        totalMembers: memberRows.length,
        activeCount,
        expiringNext30Days,
        expiredCount,
        pendingCount,
        canceledCount,
        byTier,
        byGender,
        engagement: {
          signedIn30d,
          signedIn90d,
          neverSignedIn,
          emailOptInCount,
          emailUnsubscribedCount,
          emailBouncedCount,
        },
      },
    });
  });
}
