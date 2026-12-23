import { and, asc, eq, gt, isNotNull, isNull, lte, or } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import { eventRegistrations, events, users } from "../db/schema.js";
import { randomToken } from "./crypto.js";
import { renderBrandedEmailShell, type EmailSender } from "./email.js";
import { getClubSettings } from "./settings.js";

export const WAITLIST_OFFER_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function formatPriceUsd(cents: number): string {
  if (cents <= 0) return "Free";
  return `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
}

export interface WaitlistDeps {
  db: Database;
  config: AppConfig;
  emailSender: EmailSender;
  now?: Date;
}

/**
 * Offers open spots to the oldest waitlisted registrations (FIFO) for an event
 * (and optional activity), giving each offered person 24 hours to claim or decline.
 */
export async function offerAvailableWaitlistSpots(
  deps: WaitlistDeps,
  params: { eventId: string; activityId?: string | null },
): Promise<{ offeredIds: string[] }> {
  const { db, config, emailSender } = deps;
  const now = deps.now ?? new Date();
  const offeredIds: string[] = [];

  const [ev] = await db
    .select()
    .from(events)
    .where(and(eq(events.id, params.eventId), isNull(events.canceledAt)))
    .limit(1);

  if (!ev || ev.endsAt.getTime() <= now.getTime()) {
    return { offeredIds };
  }

  const evActivities = Array.isArray(ev.activities) ? ev.activities : [];
  const targetActivity =
    params.activityId ? (evActivities.find((a) => a.id === params.activityId) ?? null) : null;

  // Count currently occupied spots (confirmed + non-expired waitlist_offered)
  const activeRows = await db
    .select({
      id: eventRegistrations.id,
      activityId: eventRegistrations.activityId,
      status: eventRegistrations.status,
      waitlistOfferExpiresAt: eventRegistrations.waitlistOfferExpiresAt,
    })
    .from(eventRegistrations)
    .where(
      and(
        eq(eventRegistrations.eventId, ev.id),
        or(
          eq(eventRegistrations.status, "confirmed"),
          and(
            eq(eventRegistrations.status, "waitlist_offered"),
            gt(eventRegistrations.waitlistOfferExpiresAt, now),
          ),
        ),
      ),
    );

  let overallOccupied = activeRows.length;
  let actOccupied = targetActivity
    ? activeRows.filter((r) => r.activityId === targetActivity.id).length
    : 0;

  // Determine how many spots are free to offer
  const overallCap = ev.capacity;
  const actCap = targetActivity?.capacity ?? null;

  const hasFreeSpot = () => {
    if (overallCap != null && overallOccupied >= overallCap) return false;
    if (actCap != null && actOccupied >= actCap) return false;
    return true;
  };

  if (!hasFreeSpot()) {
    return { offeredIds };
  }

  const waitlistedRows = await db
    .select({
      id: eventRegistrations.id,
      userId: eventRegistrations.userId,
      activityId: eventRegistrations.activityId,
      activityName: eventRegistrations.activityName,
      guestName: eventRegistrations.guestName,
      guestEmail: eventRegistrations.guestEmail,
      userEmail: users.email,
      userFirstName: users.firstName,
    })
    .from(eventRegistrations)
    .leftJoin(users, eq(users.id, eventRegistrations.userId))
    .where(
      and(
        eq(eventRegistrations.eventId, ev.id),
        eq(eventRegistrations.status, "waitlisted"),
        ...(params.activityId ? [eq(eventRegistrations.activityId, params.activityId)] : []),
      ),
    )
    .orderBy(asc(eventRegistrations.createdAt));

  if (waitlistedRows.length === 0) {
    return { offeredIds };
  }

  const settings = await getClubSettings(db);

  for (const candidate of waitlistedRows) {
    // Re-check per-activity capacity when promoting across general event spots
    const candAct = candidate.activityId
      ? (evActivities.find((a) => a.id === candidate.activityId) ?? null)
      : null;
    if (overallCap != null && overallOccupied >= overallCap) break;
    if (candAct && candAct.capacity != null) {
      const currentCandActCount = targetActivity && candAct.id === targetActivity.id
        ? actOccupied
        : activeRows.filter((r) => r.activityId === candAct.id).length;
      if (currentCandActCount >= candAct.capacity) continue;
    }

    const offerToken = randomToken(24);
    const expiresAt = new Date(now.getTime() + WAITLIST_OFFER_TTL_MS);

    await db
      .update(eventRegistrations)
      .set({
        status: "waitlist_offered",
        waitlistOfferToken: offerToken,
        waitlistOfferedAt: now,
        waitlistOfferExpiresAt: expiresAt,
        updatedAt: now,
      })
      .where(eq(eventRegistrations.id, candidate.id));

    overallOccupied += 1;
    if (targetActivity && candidate.activityId === targetActivity.id) {
      actOccupied += 1;
    }
    offeredIds.push(candidate.id);

    const recipientEmail = candidate.userId ? candidate.userEmail : candidate.guestEmail;
    const recipientName = candidate.userFirstName ?? candidate.guestName ?? "Athlete";
    if (!recipientEmail) continue;

    const isGuest = !candidate.userId;
    const ticketPriceCents = candAct
      ? isGuest
        ? (candAct.guestPriceCents ?? candAct.priceCents)
        : candAct.priceCents
      : isGuest
        ? (ev.guestPriceCents ?? ev.priceCents)
        : ev.priceCents;

    const offerUrl = `${config.APP_URL.replace(/\/$/, "")}/api/v1/events/waitlist-offer/${encodeURIComponent(offerToken)}`;
    const declineUrl = `${offerUrl}?action=decline`;
    const actSuffix = candidate.activityName ? ` (${candidate.activityName})` : "";
    const deadlineStr = expiresAt.toUTCString();
    const subject = `Spot available! Claim within 24h: ${ev.title}`;

    const bodyHtml = `
      <p style="margin:0 0 12px;color:#334155;">Hi ${escapeHtml(recipientName)},</p>
      <p style="margin:0 0 12px;color:#334155;">Good news! A spot has opened up for <strong>${escapeHtml(ev.title)}${escapeHtml(actSuffix)}</strong> on ${escapeHtml(ev.startsAt.toUTCString())} at ${escapeHtml(ev.location)}.</p>
      <p style="margin:0 0 16px;padding:12px 14px;background:#fffbeb;border-left:3px solid #d97706;border-radius:6px;color:#92400e;">
        <strong>You have 24 hours to respond</strong> (by ${escapeHtml(deadlineStr)}). If you don&rsquo;t claim your spot in time, it will automatically pass to the next person on the waitlist.
      </p>
      ${ticketPriceCents > 0 ? `<p style="margin:0 0 16px;color:#334155;">Ticket price: <strong>${escapeHtml(formatPriceUsd(ticketPriceCents))}</strong> (payable when you claim your spot).</p>` : ""}
      <p style="margin:20px 0;">
        <a href="${escapeHtml(offerUrl)}" style="display:inline-block;background:${settings.emailTheme.accentColor};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px;">
          ${ticketPriceCents > 0 ? `Claim &amp; Pay (${escapeHtml(formatPriceUsd(ticketPriceCents))})` : "Claim My Spot"}
        </a>
      </p>
      <p style="margin:12px 0 0;font-size:13px;color:#64748b;">
        Can&rsquo;t make it? <a href="${escapeHtml(declineUrl)}" style="color:#64748b;">Decline this spot</a> so it goes to the next person right away.
      </p>
    `;

    const html = renderBrandedEmailShell({
      clubName: config.CLUB_NAME,
      heading: "A Spot Opened Up!",
      bodyHtml,
      theme: settings.emailTheme,
    });

    const text = [
      `Hi ${recipientName},`,
      "",
      `Good news! A spot has opened up for ${ev.title}${actSuffix} on ${ev.startsAt.toUTCString()} at ${ev.location}.`,
      "",
      `You have 24 hours to respond (by ${deadlineStr}). If you don't claim your spot in time, it will automatically pass to the next person on the waitlist.`,
      ...(ticketPriceCents > 0 ? ["", `Ticket price: ${formatPriceUsd(ticketPriceCents)}`] : []),
      "",
      `Claim your spot: ${offerUrl}`,
      `Can't make it? Decline here: ${declineUrl}`,
    ].join("\n");

    try {
      await emailSender.send({
        to: recipientEmail,
        subject,
        html,
        text,
      });
    } catch (err) {
      console.error("[ClubRoster] Failed to send waitlist offer email:", err);
    }
  }

  return { offeredIds };
}

/**
 * Expires any waitlist offers past their 24h deadline and immediately cascades
 * the open spot(s) to the next waitlisted person(s) in line.
 */
export async function expireStaleWaitlistOffers(
  deps: WaitlistDeps,
  eventId?: string,
): Promise<{ expiredCount: number; offeredCount: number; offeredIds: string[] }> {
  const { db } = deps;
  const now = deps.now ?? new Date();

  const expiredRows = await db
    .select({
      id: eventRegistrations.id,
      eventId: eventRegistrations.eventId,
      activityId: eventRegistrations.activityId,
    })
    .from(eventRegistrations)
    .where(
      and(
        eq(eventRegistrations.status, "waitlist_offered"),
        isNotNull(eventRegistrations.waitlistOfferExpiresAt),
        lte(eventRegistrations.waitlistOfferExpiresAt, now),
        ...(eventId ? [eq(eventRegistrations.eventId, eventId)] : []),
      ),
    );

  if (expiredRows.length === 0) {
    return { expiredCount: 0, offeredCount: 0, offeredIds: [] };
  }

  for (const row of expiredRows) {
    await db
      .update(eventRegistrations)
      .set({
        status: "expired",
        waitlistOfferToken: null,
        updatedAt: now,
      })
      .where(eq(eventRegistrations.id, row.id));
  }

  // Cascade offers for every distinct (eventId, activityId) that just freed up
  const seenKeys = new Set<string>();
  const allOfferedIds: string[] = [];
  for (const row of expiredRows) {
    const key = `${row.eventId}::${row.activityId ?? ""}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    const res = await offerAvailableWaitlistSpots(deps, {
      eventId: row.eventId,
      activityId: row.activityId ?? null,
    });
    allOfferedIds.push(...res.offeredIds);
  }

  return {
    expiredCount: expiredRows.length,
    offeredCount: allOfferedIds.length,
    offeredIds: allOfferedIds,
  };
}
