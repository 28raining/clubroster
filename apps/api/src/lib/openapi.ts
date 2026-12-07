import type { AppConfig } from "../config.js";

export function buildOpenApiSpec(config: AppConfig) {
  return {
    openapi: "3.1.0",
    info: {
      title: "ClubRoster API",
      description:
        "Open-source, self-hosted club management API for custom static HTML sites, AI agents, and native mobile apps.",
      version: "0.2.0",
    },
    servers: [{ url: config.APP_URL }],
    components: {
      securitySchemes: {
        cookieAuth: { type: "apiKey", in: "cookie", name: "cr_session" },
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
        apiKeyAuth: { type: "apiKey", in: "header", name: "X-API-Key" },
      },
    },
    paths: {
      "/api/v1/health": {
        get: { tags: ["system"], summary: "Health check and club metadata" },
      },
      "/api/v1/settings": {
        get: { tags: ["system"], summary: "Get public club site settings (categories, waiver, custom fields, contact department labels, donations)" },
      },
      "/api/v1/admin/settings": {
        get: { tags: ["admin"], summary: "Get full club site settings including contact recipients and Slack webhooks (admin only)" },
        patch: { tags: ["admin"], summary: "Update club site settings (admin only)" },
      },
      "/api/v1/admin/slack/test": {
        post: { tags: ["admin"], summary: "Send a test message to a configured Slack Incoming Webhook (admin only)" },
      },
      "/api/v1/auth/magic-link": {
        post: { tags: ["auth"], summary: "Request a passwordless magic link and 6-digit login code" },
      },
      "/api/v1/auth/verify": {
        get: { tags: ["auth"], summary: "Verify magic link token and set 90-day session cookie" },
      },
      "/api/v1/auth/verify-code": {
        post: { tags: ["auth"], summary: "Verify 6-digit login code and optionally issue Bearer JWT" },
      },
      "/api/v1/auth/me": {
        get: { tags: ["auth"], summary: "Get current signed-in member, role, and membership status" },
      },
      "/api/v1/auth/logout": {
        post: { tags: ["auth"], summary: "Sign out and revoke current browser session" },
      },
      "/api/v1/auth/passkeys": {
        get: { tags: ["auth"], summary: "List registered passkeys (WebAuthn credentials) for the signed-in member" },
      },
      "/api/v1/auth/passkeys/{id}": {
        delete: { tags: ["auth"], summary: "Delete a registered passkey owned by the signed-in member" },
      },
      "/api/v1/auth/passkeys/register/options": {
        post: { tags: ["auth"], summary: "Generate WebAuthn registration options for adding a passkey (authenticated)" },
      },
      "/api/v1/auth/passkeys/register/verify": {
        post: { tags: ["auth"], summary: "Verify WebAuthn registration attestation and save a new passkey (authenticated)" },
      },
      "/api/v1/auth/passkeys/login/options": {
        post: { tags: ["auth"], summary: "Generate WebAuthn authentication options for passkey sign-in (usernameless or optional email)" },
      },
      "/api/v1/auth/passkeys/login/verify": {
        post: { tags: ["auth"], summary: "Verify WebAuthn passkey assertion and issue 90-day session cookie (and optional Bearer JWT)" },
      },
      "/api/v1/auth/api-keys": {
        get: { tags: ["auth"], summary: "List Admin API keys" },
        post: { tags: ["auth"], summary: "Create an Admin API key" },
      },
      "/api/v1/auth/api-keys/{id}": {
        delete: { tags: ["auth"], summary: "Revoke an Admin API key" },
      },
      "/api/v1/members/types": {
        get: { tags: ["members"], summary: "List active membership tiers" },
      },
      "/api/v1/members/me": {
        patch: { tags: ["members"], summary: "Update signed-in member profile and custom fields" },
      },
      "/api/v1/members/me/waiver": {
        post: { tags: ["members"], summary: "Record signed club waiver acceptance" },
      },
      "/api/v1/members/me/calendar-token": {
        get: { tags: ["members"], summary: "Get signed-in member's private tokenized iCal subscription URLs (all & registered)" },
      },
      "/api/v1/members/me/calendar-token/rotate": {
        post: { tags: ["members"], summary: "Rotate/revoke the signed-in member's private iCal subscription token" },
      },
      "/api/v1/members/directory": {
        get: { tags: ["members"], summary: "Members-only opt-in directory" },
      },
      "/api/v1/members/search": {
        get: { tags: ["members"], summary: "Typeahead member search (coach/admin)" },
      },
      "/api/v1/admin/members": {
        get: { tags: ["admin"], summary: "List members and summary counts" },
        post: {
          tags: ["admin"],
          summary: "Idempotently create or update a member by email (great for LLM migrations)",
        },
      },
      "/api/v1/admin/members/{id}": {
        patch: { tags: ["admin"], summary: "Update member role, status, expiry, or bounce flag" },
      },
      "/api/v1/admin/export/members": {
        get: { tags: ["admin"], summary: "Export member roster as JSON or CSV" },
      },
      "/api/v1/admin/member-types": {
        get: { tags: ["admin"], summary: "List all membership tiers including inactive (admin)" },
        post: { tags: ["admin"], summary: "Create a membership tier with billing interval and optional fixed expiry (admin)" },
      },
      "/api/v1/admin/member-types/{id}": {
        patch: { tags: ["admin"], summary: "Update a membership tier (admin)" },
        delete: { tags: ["admin"], summary: "Delete a membership tier (admin)" },
      },
      "/api/v1/admin/mailing-lists": {
        post: { tags: ["admin"], summary: "Create a club mailing list (admin)" },
      },
      "/api/v1/admin/mailing-lists/{id}": {
        patch: { tags: ["admin"], summary: "Update a club mailing list (admin)" },
        delete: { tags: ["admin"], summary: "Delete a club mailing list (admin)" },
      },
      "/api/v1/roles": {
        get: { tags: ["members"], summary: "List public club leadership / board roles and currently assigned member names" },
      },
      "/api/v1/admin/roles": {
        get: { tags: ["admin"], summary: "List all club roles / board positions with assigned members (admin)" },
        post: { tags: ["admin"], summary: "Create a custom club role / board position and optionally assign members (admin)" },
      },
      "/api/v1/admin/roles/{id}": {
        patch: { tags: ["admin"], summary: "Update a club role or modify which members hold that position (admin)" },
        delete: { tags: ["admin"], summary: "Delete a club role / board position (admin)" },
      },
      "/api/v1/admin/audit-logs": {
        get: { tags: ["admin"], summary: "List recent audit log entries" },
      },
      "/api/v1/events": {
        get: { tags: ["events"], summary: "List upcoming sessions with spot counts (redacted when signed out)" },
        post: { tags: ["events"], summary: "Create a single session or recurring series (weekly/biweekly/monthly) (coach/admin)" },
      },
      "/api/v1/events/calendar.ics": {
        get: { tags: ["events"], summary: "Privacy-aware iCalendar (.ics) feed supporting ?token=<memberToken>&scope=all|registered" },
      },
      "/api/v1/events/{id}": {
        patch: {
          tags: ["events"],
          summary: "Update session details or coach workout notes, with optional Slack posting (coach/admin)",
        },
        delete: { tags: ["events"], summary: "Cancel a single event or entire future series (?scope=series) (admin)" },
      },
      "/api/v1/events/{id}/slack": {
        post: { tags: ["events"], summary: "Post or re-post a session and its workout to configured Slack channel(s) (coach/admin)" },
      },
      "/api/v1/events/{id}/register": {
        post: { tags: ["events"], summary: "Register for a session (instant free or Stripe/mock checkout)" },
        delete: { tags: ["events"], summary: "Unregister and automatically promote waitlisted athlete" },
      },
      "/api/v1/events/{id}/roster": {
        get: { tags: ["coach"], summary: "Get live poolside session roster (coach/admin)" },
      },
      "/api/v1/events/{id}/roster/{regId}/checkin": {
        patch: { tags: ["coach"], summary: "Toggle athlete check-in status (coach/admin)" },
      },
      "/api/v1/events/{id}/roster/walkup": {
        post: { tags: ["coach"], summary: "Add existing member or walk-up guest to a session (coach/admin)" },
      },
      "/api/v1/billing/join": {
        post: { tags: ["billing"], summary: "Join or renew club membership with waiver and Stripe Checkout" },
      },
      "/api/v1/billing/donate": {
        post: { tags: ["billing"], summary: "Create a nonprofit club donation checkout session (Stripe or mock)" },
      },
      "/api/v1/billing/portal": {
        post: { tags: ["billing"], summary: "Create Stripe Customer Portal session" },
      },
      "/api/v1/billing/webhook": {
        post: { tags: ["billing"], summary: "Stripe webhook handler" },
      },
      "/api/v1/admin/transactions": {
        get: { tags: ["admin"], summary: "List payment transactions (admin)" },
      },
      "/api/v1/admin/usage": {
        get: {
          tags: ["admin"],
          summary:
            "Monthly email quota, email delivery health, D1 record counts, and optional Cloudflare account analytics (admin)",
        },
      },
      "/api/v1/comms/lists": {
        get: { tags: ["comms"], summary: "List club mailing lists" },
      },
      "/api/v1/comms/lists/{slug}": {
        patch: { tags: ["comms"], summary: "Subscribe or unsubscribe from a mailing list" },
      },
      "/api/v1/comms/unsubscribe/{token}": {
        get: { tags: ["comms"], summary: "1-click unsubscribe from a mailing list" },
      },
      "/api/v1/comms/announcements": {
        get: { tags: ["comms"], summary: "List club announcements archive (respects board privacy settings when signed out)" },
        post: { tags: ["comms"], summary: "Create and send a club email announcement (coach/admin)" },
      },
      "/api/v1/comms/announcements/test": {
        post: { tags: ["comms"], summary: "Send a test preview of a draft club email to the signed-in coach/admin" },
      },
      "/api/v1/comms/contact": {
        post: { tags: ["comms"], summary: "Submit Contact Us form to club board email" },
      },
      "/api/v1/comms/webhooks/bounce": {
        post: { tags: ["comms"], summary: "Record bounced email address" },
      },
    },
  };
}

export const OPENAPI_DOCS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ClubRoster API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body style="margin:0;">
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.ui = SwaggerUIBundle({
      url: "/api/openapi.json",
      dom_id: "#swagger-ui",
    });
  </script>
</body>
</html>`;
