import type { FastifyInstance } from "fastify";
import { desc, eq } from "drizzle-orm";
import { JoinCheckoutSchema } from "@clubroster/shared";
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
import { requireAuth, requireRole } from "../../lib/auth-context.js";
import { ensureDefaultMailingSubscriptions } from "../members/routes.js";
import { logAudit } from "../../lib/audit.js";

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
    const expiresAt = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 365);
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
    const [reg] = await db
      .select()
      .from(eventRegistrations)
      .where(eq(eventRegistrations.stripeCheckoutSessionId, params.stripeSessionId))
      .limit(1);

    if (reg) {
      await db
        .update(eventRegistrations)
        .set({ status: "confirmed", paymentStatus: "paid", updatedAt: new Date() })
        .where(eq(eventRegistrations.id, reg.id));

      if (reg.userId) {
        const [user] = await db.select().from(users).where(eq(users.id, reg.userId)).limit(1);
        const [ev] = await db.select().from(events).where(eq(events.id, reg.eventId)).limit(1);
        if (user && ev) {
          await emailSender.send({
            to: user.email,
            subject: `Paid & Confirmed: ${ev.title}`,
            html: `<p>Hi ${user.firstName},</p><p>Payment received! You are confirmed for <strong>${ev.title}</strong> (${ev.location}).</p>`,
            text: `Hi ${user.firstName},\n\nPayment received! You are confirmed for ${ev.title} (${ev.location}).`,
          });
        }
      }
    }
  }

  return tx;
}

export function registerBillingRoutes(
  app: FastifyInstance,
  deps: {
    db: Database;
    config: AppConfig;
    billing: BillingProvider;
    emailSender: EmailSender;
  },
) {
  const { db, config, billing, emailSender } = deps;

  app.post(
    "/api/v1/billing/join",
    {
      schema: {
        tags: ["billing"],
        summary: "Join or renew club membership with waiver acceptance and Stripe Checkout",
      },
    },
    async (req, reply) => {
      const parsed = JoinCheckoutSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({ error: "Invalid join request", details: parsed.error.flatten() });
      }
      const data = parsed.data;

      const [memberType] = await db
        .select()
        .from(memberTypes)
        .where(eq(memberTypes.slug, data.memberTypeSlug))
        .limit(1);

      if (!memberType || !memberType.active) {
        return reply.code(404).send({ error: "Membership type not found" });
      }

      // Upsert user record
      const [existingUser] = await db.select().from(users).where(eq(users.email, data.email)).limit(1);
      let userId: string;
      let stripeCustomerId: string | null = existingUser?.stripeCustomerId ?? null;

      if (existingUser) {
        userId = existingUser.id;
        await db
          .update(users)
          .set({
            firstName: data.firstName,
            lastName: data.lastName,
            phone: data.phone ?? existingUser.phone,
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
            role: "member",
            customFields: data.customFields ?? {},
          })
          .returning();
        userId = inserted.id;
      }

      // Record timestamped waiver acceptance
      await db.insert(waiverAcceptances).values({
        userId,
        waiverVersion: data.waiverVersion,
        ipAddress: req.ip,
      });

      const isFreeTier = memberType.priceCents === 0;
      const now = new Date();
      const nextYear = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 365);

      await db
        .insert(memberships)
        .values({
          userId,
          memberTypeId: memberType.id,
          status: isFreeTier ? "active" : "pending",
          startsAt: isFreeTier ? now : null,
          expiresAt: isFreeTier ? nextYear : null,
        })
        .onConflictDoUpdate({
          target: memberships.userId,
          set: {
            memberTypeId: memberType.id,
            status: isFreeTier ? "active" : "pending",
            updatedAt: now,
          },
        });

      if (isFreeTier) {
        await ensureDefaultMailingSubscriptions(db, userId);
        return reply.code(201).send({
          ok: true,
          status: "active",
          checkoutUrl: null,
        });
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

      return reply.code(201).send({
        ok: true,
        status: "pending_payment",
        checkoutUrl: checkout.checkoutUrl,
        checkoutMode: checkout.mode,
        sessionId: checkout.sessionId,
      });
    },
  );

  app.post(
    "/api/v1/billing/portal",
    {
      schema: {
        tags: ["billing"],
        summary: "Create a Stripe Customer Portal link for the signed-in member",
      },
    },
    async (req, reply) => {
      const actor = requireAuth(req, reply);
      if (!actor) return;

      const [user] = await db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
      if (!user) return reply.code(404).send({ error: "User not found" });

      if (billing.isLiveStripe() && !user.stripeCustomerId) {
        return reply.code(400).send({ error: "No Stripe billing profile found for this account." });
      }

      const portal = await billing.createPortalSession({
        stripeCustomerId: user.stripeCustomerId ?? "mock_cus",
        returnUrl: `${config.APP_URL}/members.html`,
      });
      return reply.send({ url: portal.url });
    },
  );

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

  // Built-in local dev / demo mock checkout screen & completion routes (disabled when live Stripe key is configured)
  app.get(
    "/api/v1/billing/mock-checkout/:sessionId",
    {
      schema: {
        tags: ["billing"],
        summary: "Render local mock checkout page in browser, or auto-complete for JSON API clients (active only when STRIPE_SECRET_KEY is not set)",
      },
    },
    async (req, reply) => {
      if (billing.isLiveStripe()) {
        return reply.code(404).send({ error: "Mock checkout is disabled in live Stripe mode." });
      }

      const { sessionId } = req.params as { sessionId: string };
      const query = req.query as { redirect?: string; cancel?: string };
      const wantsHtml =
        (req.headers.accept ?? "").includes("text/html") || Boolean(query.redirect);

      if (wantsHtml) {
        const [tx] = await db
          .select()
          .from(transactions)
          .where(eq(transactions.stripeSessionId, sessionId))
          .limit(1);

        if (!tx) {
          return reply.code(404).send({ error: "Mock checkout session not found" });
        }

        const [payer] = tx.userId
          ? await db.select().from(users).where(eq(users.id, tx.userId)).limit(1)
          : [];

        const defaultReturn = tx.type === "membership" ? "/members.html?joined=1" : "/calendar.html";
        const defaultCancel = tx.type === "membership" ? "/join.html" : "/calendar.html";
        const successPath = toSafeRedirectPath(query.redirect, defaultReturn);
        const cancelPath = toSafeRedirectPath(query.cancel, defaultCancel);
        const amountStr = `$${(tx.amountCents / 100).toFixed(2)}`;
        const alreadyPaid = tx.status === "succeeded";

        reply.type("text/html; charset=utf-8");
        return reply.send(`<!doctype html>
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
      <span>Local Dev &bull; Mock Checkout</span>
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
          <code>STRIPE_SECRET_KEY</code> is not set in <code>.env</code>, so ClubRoster shows this local mock checkout screen. Add a Stripe test or live key to use real Stripe Checkout.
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
        return reply.code(404).send({ error: "Mock checkout session not found" });
      }

      return reply.send({ ok: true, status: "succeeded", transactionId: tx.id });
    },
  );

  app.post(
    "/api/v1/billing/mock-checkout/:sessionId/complete",
    {
      schema: {
        tags: ["billing"],
        summary: "Complete a local mock checkout session from the mock checkout screen",
      },
    },
    async (req, reply) => {
      if (billing.isLiveStripe()) {
        return reply.code(404).send({ error: "Mock checkout is disabled in live Stripe mode." });
      }

      const { sessionId } = req.params as { sessionId: string };
      const body = (req.body ?? {}) as { redirect?: string };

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
        return reply.code(404).send({ error: "Mock checkout session not found" });
      }

      const fallback = tx.type === "membership" ? "/members.html?joined=1" : "/calendar.html";
      return reply.send({
        ok: true,
        status: "succeeded",
        transactionId: tx.id,
        redirect: toSafeRedirectPath(body.redirect, fallback),
      });
    },
  );

  // Live Stripe Webhook handler
  app.post(
    "/api/v1/billing/webhook",
    {
      config: { rawBody: true },
      schema: {
        tags: ["billing"],
        summary: "Stripe webhook endpoint for subscription renewals, expirations, and paid sessions",
      },
    },
    async (req, reply) => {
      const signature = req.headers["stripe-signature"];
      if (typeof signature !== "string") {
        return reply.code(400).send({ error: "Missing stripe-signature header" });
      }

      const raw = (req as unknown as { rawBody?: Buffer }).rawBody;
      if (!raw) {
        return reply.code(400).send({ error: "Missing raw request body" });
      }

      let event;
      try {
        event = billing.verifyWebhookEvent(raw, signature);
      } catch (err) {
        return reply.code(400).send({ error: `Webhook signature verification failed: ${(err as Error).message}` });
      }
      if (!event) {
        return reply.code(400).send({ error: "Stripe webhook secret is not configured" });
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
            expiresAt: sub.current_period_end
              ? new Date(sub.current_period_end * 1000)
              : undefined,
            updatedAt: new Date(),
          })
          .where(eq(memberships.stripeSubscriptionId, sub.id));
      }

      await logAudit(db, {
        action: `stripe.${event.type}`,
        targetType: "stripe_event",
        targetId: event.id,
      });

      return reply.send({ received: true });
    },
  );

  app.get(
    "/api/v1/admin/transactions",
    {
      schema: {
        tags: ["admin"],
        summary: "List recent membership and event payment transactions (admin only)",
      },
    },
    async (req, reply) => {
      const actor = requireRole(req, reply, ["admin"]);
      if (!actor) return;

      const rows = await db
        .select({
          id: transactions.id,
          type: transactions.type,
          amountCents: transactions.amountCents,
          currency: transactions.currency,
          status: transactions.status,
          description: transactions.description,
          createdAt: transactions.createdAt,
          userEmail: users.email,
          userFirstName: users.firstName,
          userLastName: users.lastName,
        })
        .from(transactions)
        .leftJoin(users, eq(users.id, transactions.userId))
        .orderBy(desc(transactions.createdAt))
        .limit(200);

      return reply.send({ transactions: rows });
    },
  );
}
