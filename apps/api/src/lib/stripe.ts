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
    stripeCustomerId?: string | null;
    metadata: Record<string, string>;
    successUrl: string;
    cancelUrl: string;
  }): Promise<CheckoutSessionResult>;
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

      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer: params.stripeCustomerId ?? undefined,
        customer_email: params.stripeCustomerId ? undefined : params.email,
        allow_promotion_codes: true,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: params.priceCents,
              product_data: { name: params.eventTitle },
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
