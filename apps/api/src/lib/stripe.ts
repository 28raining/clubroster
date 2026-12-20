import Stripe from "stripe";
import type { AppConfig } from "../config.js";

export interface CheckoutSessionResult {
  sessionId: string;
  checkoutUrl: string;
  mode: "stripe" | "mock";
}

export interface BillingProvider {
  isLiveStripe(): boolean;
  createMembershipCheckout(params: {
    email: string;
    memberTypeName: string;
    priceCents: number;
    billingInterval: string;
    stripePriceId?: string | null;
    stripeCustomerId?: string | null;
    promoCode?: string;
    metadata: Record<string, string>;
    successUrl: string;
    cancelUrl: string;
  }): Promise<CheckoutSessionResult>;
  createEventCheckout(params: {
    email: string;
    eventTitle: string;
    priceCents: number;
    lineItems?: Array<{ name: string; unitAmountCents: number; quantity: number }>;
    stripeCustomerId?: string | null;
    metadata: Record<string, string>;
    successUrl: string;
    cancelUrl: string;
  }): Promise<CheckoutSessionResult>;
  createRefund(params: {
    paymentIntentId?: string | null;
    checkoutSessionId?: string | null;
    amountCents?: number;
    reason?: "requested_by_customer" | "duplicate" | "fraudulent";
  }): Promise<{ refunded: boolean; refundId: string; mode: "stripe" | "mock"; alreadyRefunded?: boolean }>;
  createDonationCheckout(params: {
    email: string;
    amountCents: number;
    donorName?: string;
    note?: string;
    metadata: Record<string, string>;
    successUrl: string;
    cancelUrl: string;
  }): Promise<CheckoutSessionResult>;
  createPortalSession(params: {
    stripeCustomerId: string;
    returnUrl: string;
  }): Promise<{ url: string }>;
  verifyWebhookEvent(rawBody: string, signature: string): Promise<Stripe.Event | null>;
}

const subtleCrypto = Stripe.createSubtleCryptoProvider();

export function createBillingProvider(config: AppConfig): BillingProvider {
  const stripe = config.STRIPE_SECRET_KEY
    ? new Stripe(config.STRIPE_SECRET_KEY, {
        httpClient: Stripe.createFetchHttpClient(),
      })
    : null;

  return {
    isLiveStripe() {
      return Boolean(stripe);
    },

    async createMembershipCheckout(params) {
      if (!stripe) {
        const sessionId = `mock_cs_mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const checkoutUrl = `${config.APP_URL}/api/v1/billing/mock-checkout/${sessionId}?redirect=${encodeURIComponent(params.successUrl)}&cancel=${encodeURIComponent(params.cancelUrl)}`;
        return { sessionId, checkoutUrl, mode: "mock" };
      }

      const isRecurring = params.billingInterval === "year" || params.billingInterval === "month";
      const lineItem: Stripe.Checkout.SessionCreateParams.LineItem = params.stripePriceId
        ? { price: params.stripePriceId, quantity: 1 }
        : {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: params.priceCents,
              product_data: { name: `${config.CLUB_NAME} — ${params.memberTypeName}` },
              ...(isRecurring
                ? { recurring: { interval: params.billingInterval as "year" | "month" } }
                : {}),
            },
          };

      const session = await stripe.checkout.sessions.create({
        mode: isRecurring ? "subscription" : "payment",
        customer: params.stripeCustomerId ?? undefined,
        customer_email: params.stripeCustomerId ? undefined : params.email,
        allow_promotion_codes: true,
        line_items: [lineItem],
        metadata: params.metadata,
        success_url: params.successUrl,
        cancel_url: params.cancelUrl,
      });

      return {
        sessionId: session.id,
        checkoutUrl: session.url ?? params.successUrl,
        mode: "stripe",
      };
    },

    async createEventCheckout(params) {
      if (!stripe) {
        const sessionId = `mock_cs_evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const checkoutUrl = `${config.APP_URL}/api/v1/billing/mock-checkout/${sessionId}?redirect=${encodeURIComponent(params.successUrl)}&cancel=${encodeURIComponent(params.cancelUrl)}`;
        return { sessionId, checkoutUrl, mode: "mock" };
      }

      const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] =
        params.lineItems && params.lineItems.length > 0
          ? params.lineItems.map((item) => ({
              quantity: item.quantity,
              price_data: {
                currency: "usd",
                unit_amount: item.unitAmountCents,
                product_data: { name: item.name },
              },
            }))
          : [
              {
                quantity: 1,
                price_data: {
                  currency: "usd",
                  unit_amount: params.priceCents,
                  product_data: { name: params.eventTitle },
                },
              },
            ];

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer: params.stripeCustomerId ?? undefined,
        customer_email: params.stripeCustomerId ? undefined : params.email,
        allow_promotion_codes: true,
        line_items: lineItems,
        metadata: params.metadata,
        success_url: params.successUrl,
        cancel_url: params.cancelUrl,
      });

      return {
        sessionId: session.id,
        checkoutUrl: session.url ?? params.successUrl,
        mode: "stripe",
      };
    },

    async createRefund(params) {
      if (!stripe) {
        return {
          refunded: true,
          refundId: `mock_re_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          mode: "mock",
        };
      }

      let paymentIntentId = params.paymentIntentId ?? null;
      if (!paymentIntentId && params.checkoutSessionId) {
        const session = await stripe.checkout.sessions.retrieve(params.checkoutSessionId);
        if (typeof session.payment_intent === "string") {
          paymentIntentId = session.payment_intent;
        } else if (session.payment_intent && typeof session.payment_intent === "object") {
          paymentIntentId = session.payment_intent.id;
        }
      }

      if (!paymentIntentId) {
        throw new Error("No Stripe PaymentIntent found for this transaction.");
      }

      try {
        const refund = await stripe.refunds.create({
          payment_intent: paymentIntentId,
          ...(params.amountCents ? { amount: params.amountCents } : {}),
          reason: params.reason ?? "requested_by_customer",
        });
        return {
          refunded: true,
          refundId: refund.id,
          mode: "stripe",
        };
      } catch (err) {
        const code = (err as { code?: string })?.code;
        if (code === "charge_already_refunded") {
          return {
            refunded: true,
            refundId: "already_refunded",
            mode: "stripe",
            alreadyRefunded: true,
          };
        }
        throw err;
      }
    },

    async createDonationCheckout(params) {
      if (!stripe) {
        const sessionId = `mock_cs_don_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const checkoutUrl = `${config.APP_URL}/api/v1/billing/mock-checkout/${sessionId}?redirect=${encodeURIComponent(params.successUrl)}&cancel=${encodeURIComponent(params.cancelUrl)}`;
        return { sessionId, checkoutUrl, mode: "mock" };
      }

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: params.email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: params.amountCents,
              product_data: {
                name: `Donation to ${config.CLUB_NAME}`,
                ...(params.note ? { description: params.note } : {}),
              },
            },
          },
        ],
        metadata: params.metadata,
        success_url: params.successUrl,
        cancel_url: params.cancelUrl,
      });

      return {
        sessionId: session.id,
        checkoutUrl: session.url ?? params.successUrl,
        mode: "stripe",
      };
    },

    async createPortalSession(params) {
      if (!stripe) {
        return { url: `${params.returnUrl}?portal=mock` };
      }
      const portal = await stripe.billingPortal.sessions.create({
        customer: params.stripeCustomerId,
        return_url: params.returnUrl,
      });
      return { url: portal.url };
    },

    async verifyWebhookEvent(rawBody, signature) {
      if (!stripe || !config.STRIPE_WEBHOOK_SECRET) return null;
      return stripe.webhooks.constructEventAsync(
        rawBody,
        signature,
        config.STRIPE_WEBHOOK_SECRET,
        undefined,
        subtleCrypto,
      );
    },
  };
}
