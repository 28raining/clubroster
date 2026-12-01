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
        html: `<p>Hi ${user.firstName},</p><p>Your membership in <strong>${config.CLUB_NAME}</strong> is now <strong>active</strong>! You can register for workouts in 1 click at <a href="${config.APP_URL}/calendar.html">${config.APP_URL}/calendar.html</a>.</p>`,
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

  // Built-in local dev / demo mock checkout completion route (disabled when live Stripe key is configured)
  app.get(
    "/api/v1/billing/mock-checkout/:sessionId",
    {
      schema: {
        tags: ["billing"],
        summary: "Complete a local mock checkout session (active only when STRIPE_SECRET_KEY is not set)",
      },
    },
    async (req, reply) => {
      if (billing.isLiveStripe()) {
        return reply.code(404).send({ error: "Mock checkout is disabled in live Stripe mode." });
      }

      const { sessionId } = req.params as { sessionId: string };
      const redirect = (req.query as { redirect?: string }).redirect;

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

      if (redirect) {
        if (redirect.startsWith("/") && !redirect.startsWith("//")) {
          return reply.redirect(redirect);
        }
        try {
          const parsed = new URL(redirect);
          return reply.redirect(`${parsed.pathname}${parsed.search}`);
        } catch {
          // ignore malformed redirect
        }
      }

      return reply.send({ ok: true, status: "succeeded", transactionId: tx.id });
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
