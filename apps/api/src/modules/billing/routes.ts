import type { Hono } from "hono";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { DonateCheckoutSchema, JoinCheckoutSchema } from "@clubroster/shared";
import type { Database } from "../../db/index.js";
import type { AppConfig } from "../../config.js";
import type { BillingProvider } from "../../lib/stripe.js";
import type { EmailSender } from "../../lib/email.js";
import {
  eventRegistrations,
  events,
  memberships,
  memberTypes,
  transactions,
  users,
  waiverAcceptances,
} from "../../db/schema.js";
import {
  getClientIp,
  readJsonBody,
  requireAuth,
  requireRole,
  type AppEnv,
} from "../../lib/auth-context.js";
import { ensureDefaultMailingSubscriptions } from "../members/routes.js";
import { logAudit } from "../../lib/audit.js";

export function computeMembershipExpiry(
  now: Date,
  memberType?: { billingInterval?: string | null; fixedExpiresAt?: Date | null } | null,
): Date {
  if (memberType?.fixedExpiresAt && memberType.fixedExpiresAt.getTime() > now.getTime()) {
    return new Date(memberType.fixedExpiresAt.getTime());
  }
  const expiresAt = new Date(now.getTime());
  if (memberType?.billingInterval === "month") {
    expiresAt.setMonth(expiresAt.getMonth() + 1);
  } else {
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
  }
  return expiresAt;
}

async function fulfillCheckoutSession(
  deps: { db: Database; config: AppConfig; emailSender: EmailSender },
  params: {
    stripeSessionId: string;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    stripePaymentIntentId?: string | null;
  },
) {
  const { db, config, emailSender } = deps;

  const [tx] = await db
    .select()
    .from(transactions)
    .where(eq(transactions.stripeSessionId, params.stripeSessionId))
    .limit(1);

  if (!tx) return null;
  if (tx.status === "succeeded") return tx;

  await db
    .update(transactions)
    .set({
      status: "succeeded",
      stripePaymentIntentId: params.stripePaymentIntentId ?? tx.stripePaymentIntentId,
    })
    .where(eq(transactions.id, tx.id));

  if (tx.userId && params.stripeCustomerId) {
    await db
      .update(users)
      .set({ stripeCustomerId: params.stripeCustomerId, updatedAt: new Date() })
      .where(eq(users.id, tx.userId));
  }

  if (tx.type === "membership" && tx.userId) {
    const now = new Date();
    const [memRow] = await db
      .select({ memberTypeId: memberships.memberTypeId })
      .from(memberships)
      .where(eq(memberships.userId, tx.userId))
      .limit(1);
    const [mt] = memRow?.memberTypeId
      ? await db
          .select({
            billingInterval: memberTypes.billingInterval,
            fixedExpiresAt: memberTypes.fixedExpiresAt,
          })
          .from(memberTypes)
          .where(eq(memberTypes.id, memRow.memberTypeId))
          .limit(1)
      : [];
    const expiresAt = computeMembershipExpiry(now, mt);
    await db
      .update(memberships)
      .set({
        status: "active",
        startsAt: now,
        expiresAt,
        stripeSubscriptionId: params.stripeSubscriptionId ?? undefined,
        updatedAt: now,
      })
      .where(eq(memberships.userId, tx.userId));

    await ensureDefaultMailingSubscriptions(db, tx.userId);

    const [user] = await db.select().from(users).where(eq(users.id, tx.userId)).limit(1);
    if (user) {
      await emailSender.send({
        to: user.email,
        subject: `Welcome to ${config.CLUB_NAME}!`,
        html: `<p>Hi ${user.firstName},</p><p>Your membership in <strong>${config.CLUB_NAME}</strong> is now <strong>active</strong>! You can register for workouts anytime at <a href="${config.APP_URL}/calendar.html">${config.APP_URL}/calendar.html</a>.</p>`,
        text: `Hi ${user.firstName},\n\nYour membership in ${config.CLUB_NAME} is now active! Register for workouts at ${config.APP_URL}/calendar.html`,
      });
    }
  } else if (tx.type === "event") {
    const matchedRegs = await db
      .select()
      .from(eventRegistrations)
      .where(eq(eventRegistrations.stripeCheckoutSessionId, params.stripeSessionId));

    if (matchedRegs.length > 0) {
      await db
        .update(eventRegistrations)
        .set({ status: "confirmed", paymentStatus: "paid", waitlistOfferToken: null, updatedAt: new Date() })
        .where(eq(eventRegistrations.stripeCheckoutSessionId, params.stripeSessionId));

      const [ev] = await db.select().from(events).where(eq(events.id, matchedRegs[0].eventId)).limit(1);
      const memberReg = matchedRegs.find((r) => Boolean(r.userId));
      const invitedGuests = matchedRegs.filter((r) => !r.userId && Boolean(r.invitedByUserId));
      const hostUserId = memberReg?.userId ?? invitedGuests[0]?.invitedByUserId ?? null;

      if (hostUserId && ev) {
        const [user] = await db.select().from(users).where(eq(users.id, hostUserId)).limit(1);
        if (user) {
          const guestNames = invitedGuests
            .map((g) => g.guestName)
            .filter((n): n is string => Boolean(n));
          const guestHtml =
            guestNames.length > 0
              ? `<p>Registered guest${guestNames.length === 1 ? "" : "s"}: <strong>${guestNames.join(", ")}</strong>.</p>`
              : "";
          const guestText =
            guestNames.length > 0
              ? `\nRegistered guest${guestNames.length === 1 ? "" : "s"}: ${guestNames.join(", ")}.`
              : "";
          const summaryLine = memberReg
            ? `Payment received! You are confirmed for <strong>${ev.title}</strong> (${ev.location}).`
            : `Payment received! Your guest registration for <strong>${ev.title}</strong> (${ev.location}) is confirmed.`;
          const summaryText = memberReg
            ? `Payment received! You are confirmed for ${ev.title} (${ev.location}).`
            : `Payment received! Your guest registration for ${ev.title} (${ev.location}) is confirmed.`;
          await emailSender.send({
            to: user.email,
            subject: `Paid & Confirmed: ${ev.title}`,
            html: `<p>Hi ${user.firstName},</p><p>${summaryLine}</p>${guestHtml}`,
            text: `Hi ${user.firstName},\n\n${summaryText}${guestText}`,
          });
        }
      }

      if (ev) {
        for (const g of invitedGuests) {
          if (!g.guestEmail) continue;
          const guestName = g.guestName ?? "Guest";
          const waiverUrl =
            ev.requireEventWaiver && g.guestWaiverToken
              ? `${config.APP_URL}/api/v1/events/guest-waiver/${encodeURIComponent(g.guestWaiverToken)}`
              : null;
          await emailSender.send({
            to: g.guestEmail,
            subject: waiverUrl
              ? `Action Required — Sign Waiver for ${ev.title}`
              : `You're registered for ${ev.title}`,
            html: `<p>Hi ${guestName},</p><p>You have been registered as a guest for <strong>${ev.title}</strong> (${ev.location}) on ${ev.startsAt.toUTCString()}.</p>${
              waiverUrl
                ? `<p>Please sign the event waiver before attending: <a href="${waiverUrl}">Review &amp; Sign Waiver</a></p>`
                : ""
            }`,
            text: `Hi ${guestName},\n\nYou have been registered as a guest for ${ev.title} (${ev.location}) on ${ev.startsAt.toUTCString()}.${
              waiverUrl ? `\n\nPlease sign the event waiver before attending: ${waiverUrl}` : ""
            }`,
          });
        }

        // Self-registered non-member guest
        const selfGuest = matchedRegs.find((r) => !r.userId && !r.invitedByUserId);
        if (selfGuest?.guestEmail) {
          const guestName = selfGuest.guestName ?? "Guest";
          await emailSender.send({
            to: selfGuest.guestEmail,
            subject: `Paid & Confirmed: ${ev.title}`,
            html: `<p>Hi ${guestName},</p><p>Payment received! Your guest registration is confirmed for <strong>${ev.title}</strong> (${ev.location}) and your waiver is on file.</p>`,
            text: `Hi ${guestName},\n\nPayment received! Your guest registration is confirmed for ${ev.title} (${ev.location}) and your waiver is on file.`,
          });
        }
      }
    }
  } else if (tx.type === "donation") {
    const [donor] = tx.userId
      ? await db.select().from(users).where(eq(users.id, tx.userId)).limit(1)
      : [];
    if (donor) {
      const amt = `$${(tx.amountCents / 100).toFixed(2)}`;
      await emailSender.send({
        to: donor.email,
        subject: `Thank you for supporting ${config.CLUB_NAME}!`,
        html: `<p>Hi ${donor.firstName},</p><p>Thank you for your generous donation of <strong>${amt}</strong> to <strong>${config.CLUB_NAME}</strong>.</p>`,
        text: `Hi ${donor.firstName},\n\nThank you for your generous donation of ${amt} to ${config.CLUB_NAME}.`,
      });
    }
  }

  return tx;
}

export function registerBillingRoutes(
  app: Hono<AppEnv>,
  deps: {
    db: Database;
    config: AppConfig;
    billing: BillingProvider;
    emailSender: EmailSender;
  },
) {
  const { db, config, billing, emailSender } = deps;

  app.post("/api/v1/billing/join", async (c) => {
    const body = await readJsonBody(c);
    const parsed = JoinCheckoutSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid join request", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;

    const [memberType] = await db
      .select()
      .from(memberTypes)
      .where(eq(memberTypes.slug, data.memberTypeSlug))
      .limit(1);

    if (!memberType || !memberType.active) {
      return c.json({ error: "Membership type not found" }, 404);
    }

    const nowCheck = Date.now();
    if (memberType.availableFrom && memberType.availableFrom.getTime() > nowCheck) {
      return c.json({ error: "This membership tier is not yet open for registration." }, 400);
    }
    if (memberType.availableUntil && memberType.availableUntil.getTime() < nowCheck) {
      return c.json({ error: "This promotional membership tier has ended." }, 400);
    }

    const [existingUser] = await db.select().from(users).where(eq(users.email, data.email)).limit(1);
    let userId: string;
    const stripeCustomerId: string | null = existingUser?.stripeCustomerId ?? null;

    if (existingUser) {
      userId = existingUser.id;
      await db
        .update(users)
        .set({
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone ?? existingUser.phone,
          ...(data.gender !== undefined ? { gender: data.gender } : {}),
          customFields: data.customFields
            ? { ...existingUser.customFields, ...data.customFields }
            : existingUser.customFields,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existingUser.id));
    } else {
      const [inserted] = await db
        .insert(users)
        .values({
          email: data.email,
          firstName: data.firstName,
          lastName: data.lastName,
          phone: data.phone ?? null,
          gender: data.gender ?? null,
          role: "member",
          customFields: data.customFields ?? {},
        })
        .returning();
      userId = inserted.id;
    }

    await db.insert(waiverAcceptances).values({
      userId,
      waiverVersion: data.waiverVersion,
      ipAddress: getClientIp(c),
    });

    const isFreeTier = memberType.priceCents === 0;
    const now = new Date();
    const computedExpiry = computeMembershipExpiry(now, memberType);

    await db
      .insert(memberships)
      .values({
        userId,
        memberTypeId: memberType.id,
        status: isFreeTier ? "active" : "pending",
        startsAt: isFreeTier ? now : null,
        expiresAt: isFreeTier ? computedExpiry : null,
      })
      .onConflictDoUpdate({
        target: memberships.userId,
        set: {
          memberTypeId: memberType.id,
          status: isFreeTier ? "active" : "pending",
          ...(isFreeTier ? { startsAt: now, expiresAt: computedExpiry } : {}),
          updatedAt: now,
        },
      });

    if (isFreeTier) {
      await ensureDefaultMailingSubscriptions(db, userId);
      return c.json(
        {
          ok: true,
          status: "active",
          expiresAt: computedExpiry.toISOString(),
          checkoutUrl: null,
        },
        201,
      );
    }

    const successUrl = data.successUrl ?? `${config.APP_URL}/members.html?joined=1`;
    const cancelUrl = data.cancelUrl ?? `${config.APP_URL}/join.html`;

    const checkout = await billing.createMembershipCheckout({
      email: data.email,
      memberTypeName: memberType.name,
      priceCents: memberType.priceCents,
      billingInterval: memberType.billingInterval,
      stripePriceId: memberType.stripePriceId,
      stripeCustomerId,
      promoCode: data.promoCode,
      metadata: {
        kind: "membership",
        userId,
        memberTypeSlug: memberType.slug,
      },
      successUrl,
      cancelUrl,
    });

    await db.insert(transactions).values({
      userId,
      type: "membership",
      amountCents: memberType.priceCents,
      status: "pending",
      stripeSessionId: checkout.sessionId,
      description: `Membership: ${memberType.name}`,
    });

    return c.json(
      {
        ok: true,
        status: "pending_payment",
        checkoutUrl: checkout.checkoutUrl,
        checkoutMode: checkout.mode,
        sessionId: checkout.sessionId,
      },
      201,
    );
  });

  app.post("/api/v1/billing/donate", async (c) => {
    const body = await readJsonBody(c);
    const parsed = DonateCheckoutSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: "Invalid donation request", details: parsed.error.flatten() }, 400);
    }
    const data = parsed.data;
    const actor = c.get("actor");

    const [matchedUser] = actor
      ? [{ id: actor.userId }]
      : await db.select({ id: users.id }).from(users).where(eq(users.email, data.email)).limit(1);

    const successUrl = data.successUrl ?? `${config.APP_URL}/?donated=1`;
    const cancelUrl = data.cancelUrl ?? `${config.APP_URL}/`;

    const checkout = await billing.createDonationCheckout({
      email: data.email,
      amountCents: data.amountCents,
      donorName: data.name,
      note: data.note,
      metadata: {
        kind: "donation",
        email: data.email,
        ...(data.name ? { donorName: data.name } : {}),
        ...(data.note ? { note: data.note } : {}),
      },
      successUrl,
      cancelUrl,
    });

    const descParts = [`Donation${data.name ? ` from ${data.name}` : ""}`];
    if (data.note) descParts.push(data.note);

    await db.insert(transactions).values({
      userId: matchedUser?.id ?? null,
      type: "donation",
      amountCents: data.amountCents,
      status: "pending",
      stripeSessionId: checkout.sessionId,
      description: descParts.join(" — "),
    });

    return c.json(
      {
        ok: true,
        status: "pending_payment",
        checkoutUrl: checkout.checkoutUrl,
        checkoutMode: checkout.mode,
        sessionId: checkout.sessionId,
      },
      201,
    );
  });

  app.post("/api/v1/billing/portal", async (c) => {
    const auth = requireAuth(c);
    if ("error" in auth) return auth.error;
    const { actor } = auth;

    const [user] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
    if (!user) return c.json({ error: "User not found" }, 404);

    if (billing.isLiveStripe() && !user.stripeCustomerId) {
      return c.json({ error: "No Stripe billing profile found for this account." }, 400);
    }

    const portal = await billing.createPortalSession({
      stripeCustomerId: user.stripeCustomerId ?? "mock_cus",
      returnUrl: `${config.APP_URL}/members.html`,
    });
    return c.json({ url: portal.url });
  });

  const toSafeRedirectPath = (raw: string | undefined, fallback: string): string => {
    if (!raw) return fallback;
    if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
    try {
      const parsed = new URL(raw);
      return `${parsed.pathname}${parsed.search}`;
    } catch {
      return fallback;
    }
  };

  const escapeHtml = (str: string): string =>
    str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  app.get("/api/v1/billing/mock-checkout/:sessionId", async (c) => {
    if (billing.isLiveStripe()) {
      return c.json({ error: "Mock checkout is disabled in live Stripe mode." }, 404);
    }

    const sessionId = c.req.param("sessionId");
    const redirect = c.req.query("redirect");
    const cancel = c.req.query("cancel");
    const wantsHtml =
      (c.req.header("accept") ?? "").includes("text/html") || Boolean(redirect);

    if (wantsHtml) {
      const [tx] = await db
        .select()
        .from(transactions)
        .where(eq(transactions.stripeSessionId, sessionId))
        .limit(1);

      if (!tx) {
        return c.json({ error: "Mock checkout session not found" }, 404);
      }

      const [payer] = tx.userId
        ? await db.select().from(users).where(eq(users.id, tx.userId)).limit(1)
        : [];

      const defaultReturn = tx.type === "membership" ? "/members.html?joined=1" : "/calendar.html";
      const defaultCancel = tx.type === "membership" ? "/join.html" : "/calendar.html";
      const successPath = toSafeRedirectPath(redirect, defaultReturn);
      const cancelPath = toSafeRedirectPath(cancel, defaultCancel);
      const amountStr = `$${(tx.amountCents / 100).toFixed(2)}`;
      const alreadyPaid = tx.status === "succeeded";

      return c.html(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Test Checkout — ${escapeHtml(config.CLUB_NAME)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px 16px; }
    .card { width: 100%; max-width: 460px; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; box-shadow: 0 12px 32px rgba(15,23,42,0.08); overflow: hidden; }
    .banner { background: #fef3c7; color: #92400e; border-bottom: 1px solid #fde68a; padding: 10px 20px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; display: flex; justify-content: space-between; align-items: center; }
    .body { padding: 24px; display: grid; gap: 18px; }
    .club { font-size: 13px; font-weight: 600; color: #64748b; }
    .amount { font-size: 34px; font-weight: 800; letter-spacing: -0.02em; margin: 4px 0 0; }
    .summary { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; display: grid; gap: 8px; font-size: 14px; }
    .row { display: flex; justify-content: space-between; gap: 12px; }
    .muted { color: #64748b; }
    .card-box { border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px 14px; background: #fff; display: grid; gap: 6px; font-size: 14px; }
    .btn { width: 100%; padding: 12px 16px; border-radius: 10px; border: 0; background: #0284c7; color: #fff; font-weight: 700; font-size: 15px; cursor: pointer; text-align: center; text-decoration: none; display: inline-block; }
    .btn:hover { opacity: 0.94; }
    .btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-outline { background: transparent; color: #475569; border: 1px solid #cbd5e1; font-weight: 600; font-size: 14px; }
    .note { font-size: 12px; color: #64748b; line-height: 1.5; margin: 0; }
    .err { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; border-radius: 8px; padding: 10px 12px; font-size: 13px; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <div class="banner">
      <span>Demo &bull; Mock Checkout</span>
      <span>No Real Charge</span>
    </div>
    <div class="body">
      <div>
        <div class="club">${escapeHtml(config.CLUB_NAME)}</div>
        <div class="amount">${escapeHtml(amountStr)} <span style="font-size:15px;font-weight:600;color:#64748b;">USD</span></div>
      </div>

      <div class="summary">
        <div class="row">
          <span class="muted">Item</span>
          <strong style="text-align:right;">${escapeHtml(tx.description)}</strong>
        </div>
        ${payer ? `<div class="row"><span class="muted">Account</span><span>${escapeHtml(payer.email)}</span></div>` : ""}
        <div class="row">
          <span class="muted">Total due</span>
          <strong>${escapeHtml(amountStr)}</strong>
        </div>
      </div>

      ${
        alreadyPaid
          ? `
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;border-radius:10px;padding:12px 14px;font-size:14px;font-weight:600;">
          &#10003; This payment has already been completed.
        </div>
        <a class="btn" href="${escapeHtml(successPath)}">Return to Site</a>
      `
          : `
        <div class="card-box">
          <div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.04em;">Simulated Test Card</div>
          <div style="display:flex;justify-content:space-between;font-family:ui-monospace,monospace;">
            <span>VISA &bull;&bull;&bull;&bull; &bull;&bull;&bull;&bull; &bull;&bull;&bull;&bull; 4242</span>
            <span class="muted">12/30 &bull; 424</span>
          </div>
        </div>

        <div id="err" class="err"></div>

        <div style="display:grid;gap:10px;">
          <button type="button" id="pay-btn" class="btn">Pay ${escapeHtml(amountStr)} (Simulate Success)</button>
          <a class="btn btn-outline" href="${escapeHtml(cancelPath)}">Cancel &amp; Return</a>
        </div>

        <p class="note">
          <code>STRIPE_SECRET_KEY</code> is not set, so ClubRoster shows this mock checkout screen. Add a Stripe test or live key to use real Stripe Checkout.
        </p>
      `
      }
    </div>
  </div>

  <script>
    const payBtn = document.getElementById("pay-btn");
    const errEl = document.getElementById("err");
    if (payBtn) {
      payBtn.addEventListener("click", async () => {
        payBtn.disabled = true;
        payBtn.textContent = "Processing payment...";
        if (errEl) errEl.style.display = "none";
        try {
          const res = await fetch(${JSON.stringify(`/api/v1/billing/mock-checkout/${encodeURIComponent(sessionId)}/complete`)}, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ redirect: ${JSON.stringify(successPath)} }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Payment failed");
          window.location.href = data.redirect || ${JSON.stringify(successPath)};
        } catch (err) {
          if (errEl) {
            errEl.textContent = err.message || "Payment failed";
            errEl.style.display = "block";
          }
          payBtn.disabled = false;
          payBtn.textContent = ${JSON.stringify(`Pay ${amountStr} (Simulate Success)`)};
        }
      });
    }
  </script>
</body>
</html>`);
    }

    const tx = await fulfillCheckoutSession(
      { db, config, emailSender },
      {
        stripeSessionId: sessionId,
        stripeCustomerId: `mock_cus_${sessionId.slice(-8)}`,
        stripeSubscriptionId: sessionId.includes("_mem_") ? `mock_sub_${sessionId.slice(-8)}` : null,
        stripePaymentIntentId: `mock_pi_${sessionId.slice(-8)}`,
      },
    );

    if (!tx) {
      return c.json({ error: "Mock checkout session not found" }, 404);
    }

    return c.json({ ok: true, status: "succeeded", transactionId: tx.id });
  });

  app.post("/api/v1/billing/mock-checkout/:sessionId/complete", async (c) => {
    if (billing.isLiveStripe()) {
      return c.json({ error: "Mock checkout is disabled in live Stripe mode." }, 404);
    }

    const sessionId = c.req.param("sessionId");
    const body = await readJsonBody<{ redirect?: string }>(c);

    const tx = await fulfillCheckoutSession(
      { db, config, emailSender },
      {
        stripeSessionId: sessionId,
        stripeCustomerId: `mock_cus_${sessionId.slice(-8)}`,
        stripeSubscriptionId: sessionId.includes("_mem_") ? `mock_sub_${sessionId.slice(-8)}` : null,
        stripePaymentIntentId: `mock_pi_${sessionId.slice(-8)}`,
      },
    );

    if (!tx) {
      return c.json({ error: "Mock checkout session not found" }, 404);
    }

    const fallback = tx.type === "membership" ? "/members.html?joined=1" : "/calendar.html";
    return c.json({
      ok: true,
      status: "succeeded",
      transactionId: tx.id,
      redirect: toSafeRedirectPath(body.redirect, fallback),
    });
  });

  app.post("/api/v1/billing/webhook", async (c) => {
    const signature = c.req.header("stripe-signature");
    if (!signature) {
      return c.json({ error: "Missing stripe-signature header" }, 400);
    }

    const raw = await c.req.text();
    if (!raw) {
      return c.json({ error: "Missing raw request body" }, 400);
    }

    let event;
    try {
      event = await billing.verifyWebhookEvent(raw, signature);
    } catch (err) {
      return c.json(
        { error: `Webhook signature verification failed: ${(err as Error).message}` },
        400,
      );
    }
    if (!event) {
      return c.json({ error: "Stripe webhook secret is not configured" }, 400);
    }

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as {
        id: string;
        customer?: string | null;
        subscription?: string | null;
        payment_intent?: string | null;
      };
      await fulfillCheckoutSession(
        { db, config, emailSender },
        {
          stripeSessionId: session.id,
          stripeCustomerId: typeof session.customer === "string" ? session.customer : null,
          stripeSubscriptionId:
            typeof session.subscription === "string" ? session.subscription : null,
          stripePaymentIntentId:
            typeof session.payment_intent === "string" ? session.payment_intent : null,
        },
      );
    } else if (
      event.type === "customer.subscription.deleted" ||
      event.type === "customer.subscription.updated"
    ) {
      const sub = event.data.object as {
        id: string;
        status: string;
        current_period_end?: number;
      };
      const mappedStatus =
        sub.status === "active" || sub.status === "trialing"
          ? "active"
          : sub.status === "canceled"
            ? "canceled"
            : "expired";
      await db
        .update(memberships)
        .set({
          status: mappedStatus,
          expiresAt: sub.current_period_end ? new Date(sub.current_period_end * 1000) : undefined,
          updatedAt: new Date(),
        })
        .where(eq(memberships.stripeSubscriptionId, sub.id));
    }

    await logAudit(db, {
      action: `stripe.${event.type}`,
      targetType: "stripe_event",
      targetId: event.id,
    });

    return c.json({ received: true });
  });

  function csvEscape(value: unknown): string {
    const str = value == null ? "" : String(value);
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function parseDateBoundary(raw: string | undefined, endOfDay: boolean): Date | null {
    if (!raw || !raw.trim()) return null;
    const trimmed = raw.trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}${endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z"}`
      : trimmed;
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  async function queryAdminTransactions(opts: {
    from?: string;
    to?: string;
    type?: string;
    status?: string;
    limit?: number;
  }) {
    const conditions = [];
    const fromDate = parseDateBoundary(opts.from, false);
    const toDate = parseDateBoundary(opts.to, true);
    if (fromDate) conditions.push(gte(transactions.createdAt, fromDate));
    if (toDate) conditions.push(lte(transactions.createdAt, toDate));
    if (opts.type && ["membership", "event", "donation"].includes(opts.type)) {
      conditions.push(eq(transactions.type, opts.type));
    }
    if (opts.status && ["pending", "succeeded", "failed", "refunded"].includes(opts.status)) {
      conditions.push(eq(transactions.status, opts.status));
    }

    const baseQuery = db
      .select({
        id: transactions.id,
        type: transactions.type,
        amountCents: transactions.amountCents,
        currency: transactions.currency,
        status: transactions.status,
        description: transactions.description,
        stripeSessionId: transactions.stripeSessionId,
        stripePaymentIntentId: transactions.stripePaymentIntentId,
        createdAt: transactions.createdAt,
        userEmail: users.email,
        userFirstName: users.firstName,
        userLastName: users.lastName,
        eventTitle: events.title,
        memberTypeName: memberTypes.name,
      })
      .from(transactions)
      .leftJoin(users, eq(users.id, transactions.userId))
      .leftJoin(events, eq(events.id, transactions.eventId))
      .leftJoin(memberships, eq(memberships.userId, transactions.userId))
      .leftJoin(memberTypes, eq(memberTypes.id, memberships.memberTypeId))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(transactions.createdAt));

    const rows = opts.limit ? await baseQuery.limit(opts.limit) : await baseQuery;

    let succeededCount = 0;
    let grossCents = 0;
    let estimatedFeeCents = 0;

    const enriched = rows.map((r) => {
      const feeCents =
        r.status === "succeeded" && r.amountCents > 0
          ? Math.round(r.amountCents * 0.029) + 30
          : 0;
      const netCents = r.status === "succeeded" ? Math.max(0, r.amountCents - feeCents) : 0;
      if (r.status === "succeeded") {
        succeededCount += 1;
        grossCents += r.amountCents;
        estimatedFeeCents += feeCents;
      }
      const memberName = [r.userFirstName, r.userLastName].filter(Boolean).join(" ").trim() || null;
      const tierOrEvent =
        r.type === "event"
          ? r.eventTitle
          : r.type === "membership"
            ? r.memberTypeName
            : "Donation";
      return {
        ...r,
        memberName,
        tierOrEvent: tierOrEvent ?? null,
        estimatedFeeCents: feeCents,
        estimatedNetCents: netCents,
      };
    });

    return {
      transactions: enriched,
      summary: {
        count: enriched.length,
        succeededCount,
        grossCents,
        estimatedFeeCents,
        estimatedNetCents: Math.max(0, grossCents - estimatedFeeCents),
      },
    };
  }

  app.get("/api/v1/admin/transactions", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const result = await queryAdminTransactions({
      from: c.req.query("from"),
      to: c.req.query("to"),
      type: c.req.query("type"),
      status: c.req.query("status"),
      limit: 500,
    });

    return c.json(result);
  });

  app.get("/api/v1/admin/export/transactions", async (c) => {
    const auth = requireRole(c, ["admin"]);
    if ("error" in auth) return auth.error;

    const format = c.req.query("format") === "json" ? "json" : "csv";
    const from = c.req.query("from");
    const to = c.req.query("to");
    const type = c.req.query("type");
    const status = c.req.query("status");

    const result = await queryAdminTransactions({ from, to, type, status });

    if (format === "json") {
      return c.json({
        exportedAt: new Date().toISOString(),
        filters: { from: from ?? null, to: to ?? null, type: type ?? null, status: status ?? null },
        summary: result.summary,
        transactions: result.transactions,
      });
    }

    const headers = [
      "date",
      "transaction_id",
      "type",
      "member_name",
      "member_email",
      "tier_or_event",
      "description",
      "gross_usd",
      "estimated_stripe_fee_usd",
      "estimated_net_usd",
      "currency",
      "status",
      "stripe_session_id",
      "stripe_payment_intent_id",
    ];
    const lines = [
      headers.join(","),
      ...result.transactions.map((t) =>
        [
          t.createdAt.toISOString(),
          t.id,
          t.type,
          t.memberName ?? "",
          t.userEmail ?? "",
          t.tierOrEvent ?? "",
          t.description,
          (t.amountCents / 100).toFixed(2),
          (t.estimatedFeeCents / 100).toFixed(2),
          (t.estimatedNetCents / 100).toFixed(2),
          t.currency.toUpperCase(),
          t.status,
          t.stripeSessionId ?? "",
          t.stripePaymentIntentId ?? "",
        ]
          .map(csvEscape)
          .join(","),
      ),
    ];

    const dateSuffix =
      from || to ? `-${from || "start"}-to-${to || "now"}` : "";
    return new Response(lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="clubroster-transactions${dateSuffix}.csv"`,
      },
    });
  });
}
