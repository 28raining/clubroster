import {
  AcceptWaiverSchema,
  AdminBulkUpsertMembersBaseSchema,
  AdminPatchMemberSchema,
  AdminRestoreMembersSchema,
  AdminSoftDeleteMembersSchema,
  AdminUpsertMemberBaseSchema,
  BounceWebhookSchema,
  ClubSettingsSchema,
  CoachWalkupSchema,
  ContactFormSchema,
  CreateAnnouncementSchema,
  CreateClubRoleSchema,
  CreateEventSchema,
  CreateMailingListSchema,
  CreateMemberTypeSchema,
  DonateCheckoutSchema,
  GuestEventRegistrationSchema,
  JoinCheckoutSchema,
  MagicLinkRequestSchema,
  PostEventToSlackSchema,
  TestAnnouncementEmailSchema,
  UpdateAnnouncementSchema,
  UpdateClubRoleSchema,
  UpdateEventSchema,
  UpdateMailingListSchema,
  UpdateMemberTypeSchema,
  UpdateProfileSchema,
  VerifyCodeRequestSchema,
} from "@clubroster/shared";
import type { AppConfig } from "../config.js";
import { zodToJsonSchema, type JsonSchema } from "./zod-openapi.js";

const AUTH_SECURITY = [{ oauth2: ["mcp:tools"] }, { bearerAuth: [] }, { cookieAuth: [] }];

function ref(name: string): JsonSchema {
  return { $ref: `#/components/schemas/${name}` };
}

function jsonBody(schema: JsonSchema | string, required = true): JsonSchema {
  return {
    required,
    content: {
      "application/json": {
        schema: typeof schema === "string" ? ref(schema) : schema,
      },
    },
  };
}

function jsonResponse(description: string, schema: JsonSchema | string = "GenericOkResponse"): JsonSchema {
  return {
    description,
    content: {
      "application/json": {
        schema: typeof schema === "string" ? ref(schema) : schema,
      },
    },
  };
}

function pathParam(name: string, description: string): JsonSchema {
  return {
    name,
    in: "path",
    required: true,
    description,
    schema: { type: "string" },
  };
}

function queryParam(name: string, description: string, schema: JsonSchema = { type: "string" }): JsonSchema {
  return {
    name,
    in: "query",
    required: false,
    description,
    schema,
  };
}

function standardErrorResponses(includeForbidden = false): Record<string, JsonSchema> {
  return {
    "400": jsonResponse("Invalid request payload", "ErrorResponse"),
    "401": jsonResponse("Authentication required", "ErrorResponse"),
    ...(includeForbidden ? { "403": jsonResponse("Insufficient role permissions", "ErrorResponse") } : {}),
  };
}

export function buildOpenApiSpec(config: AppConfig, version = "0.6.0") {
  const adminUpsertSchema = zodToJsonSchema(AdminUpsertMemberBaseSchema);
  adminUpsertSchema.description =
    "Idempotently create or update a member by email (auto-restores if soft-deleted). Canonical camelCase fields are shown; REST requests also accept exported CSV snake_case aliases (first_name, last_name, membership_status, member_type_slug, starts_at, expires_at, directory_opt_in, email_bounced, club_roles, custom_fields_json, waiver_accepted_at, waiver_version) and coerce empty strings (\"\") to null/undefined.";

  const adminBulkUpsertSchema = zodToJsonSchema(AdminBulkUpsertMembersBaseSchema);
  adminBulkUpsertSchema.description =
    "Atomically upsert 1 to 500 members in a single database transaction (idempotent by email, no partial/orphan rows). Accepts either { \"members\": [...], \"restoreDeleted\"?: boolean } or a top-level JSON array [...]. If a very large batch ever returns HTTP 503 on Cloudflare Workers Free, retry in smaller sequential batches (e.g. 50-100 members per call).";

  const schemas: Record<string, JsonSchema> = {
    // Shared Zod-derived request schemas
    MagicLinkRequest: zodToJsonSchema(MagicLinkRequestSchema),
    VerifyCodeRequest: zodToJsonSchema(VerifyCodeRequestSchema),
    UpdateProfileRequest: zodToJsonSchema(UpdateProfileSchema),
    AcceptWaiverRequest: zodToJsonSchema(AcceptWaiverSchema),
    AdminUpsertMemberRequest: adminUpsertSchema,
    AdminBulkUpsertMembersRequest: adminBulkUpsertSchema,
    AdminSoftDeleteMembersRequest: zodToJsonSchema(AdminSoftDeleteMembersSchema),
    AdminRestoreMembersRequest: zodToJsonSchema(AdminRestoreMembersSchema),
    AdminPatchMemberRequest: zodToJsonSchema(AdminPatchMemberSchema),
    CreateMemberTypeRequest: zodToJsonSchema(CreateMemberTypeSchema),
    UpdateMemberTypeRequest: zodToJsonSchema(UpdateMemberTypeSchema),
    CreateMailingListRequest: zodToJsonSchema(CreateMailingListSchema),
    UpdateMailingListRequest: zodToJsonSchema(UpdateMailingListSchema),
    CreateClubRoleRequest: zodToJsonSchema(CreateClubRoleSchema),
    UpdateClubRoleRequest: zodToJsonSchema(UpdateClubRoleSchema),
    CreateEventRequest: zodToJsonSchema(CreateEventSchema),
    UpdateEventRequest: zodToJsonSchema(UpdateEventSchema),
    PostEventToSlackRequest: zodToJsonSchema(PostEventToSlackSchema),
    GuestEventRegistrationRequest: zodToJsonSchema(GuestEventRegistrationSchema),
    CoachWalkupRequest: zodToJsonSchema(CoachWalkupSchema),
    JoinCheckoutRequest: zodToJsonSchema(JoinCheckoutSchema),
    DonateCheckoutRequest: zodToJsonSchema(DonateCheckoutSchema),
    CreateAnnouncementRequest: zodToJsonSchema(CreateAnnouncementSchema),
    UpdateAnnouncementRequest: zodToJsonSchema(UpdateAnnouncementSchema),
    TestAnnouncementEmailRequest: zodToJsonSchema(TestAnnouncementEmailSchema),
    ContactFormRequest: zodToJsonSchema(ContactFormSchema),
    BounceWebhookRequest: zodToJsonSchema(BounceWebhookSchema),
    ClubSettings: zodToJsonSchema(ClubSettingsSchema),
    ClubSettingsPatchRequest: zodToJsonSchema(ClubSettingsSchema.partial()),

    // Common response & auxiliary schemas
    GenericOkResponse: {
      type: "object",
      properties: { ok: { type: "boolean" } },
      required: ["ok"],
    },
    ErrorResponse: {
      type: "object",
      properties: {
        error: { type: "string" },
        code: { type: "string" },
        details: { type: "object", additionalProperties: true },
      },
      required: ["error"],
    },
    HealthResponse: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        service: { type: "string" },
        version: { type: "string" },
        clubName: { type: "string" },
        billingMode: { type: "string", enum: ["stripe", "mock"] },
        emailProvider: { type: "string" },
        demoMode: { type: "boolean" },
      },
      required: ["ok", "service", "version", "clubName"],
    },
    AdminMemberItem: {
      type: "object",
      properties: {
        id: { type: "string" },
        email: { type: "string", format: "email" },
        firstName: { type: "string" },
        lastName: { type: "string" },
        phone: { type: ["string", "null"] },
        gender: { type: ["string", "null"], enum: ["female", "male", "non_binary", "prefer_not_to_say", null] },
        role: { type: "string", enum: ["member", "coach", "admin"] },
        status: { type: "string", enum: ["active", "pending", "expired", "canceled"] },
        membershipStatus: { type: "string", enum: ["active", "pending", "expired", "canceled"] },
        memberTypeSlug: { type: ["string", "null"] },
        startsAt: { type: ["string", "null"], format: "date-time" },
        expiresAt: { type: ["string", "null"], format: "date-time" },
        lastLoginAt: { type: ["string", "null"], format: "date-time" },
        deletedAt: { type: ["string", "null"], format: "date-time" },
        directoryOptIn: { type: "boolean" },
        emailBounced: { type: "boolean" },
        emailUnsubscribed: { type: "boolean" },
        customFields: { type: "object", additionalProperties: true },
        clubRoles: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              slug: { type: "string" },
              title: { type: "string" },
            },
          },
        },
      },
    },
    AdminUpsertMemberResponse: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        created: { type: "boolean" },
        restored: { type: "boolean" },
        userId: { type: "string" },
        email: { type: "string", format: "email" },
        status: { type: "string", enum: ["active", "pending", "expired", "canceled"] },
      },
      required: ["ok", "created", "restored", "userId", "email", "status"],
    },
    AdminBulkUpsertMembersResponse: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        total: { type: "integer" },
        created: { type: "integer" },
        updated: { type: "integer" },
        restored: { type: "integer" },
        failed: { type: "integer" },
        errors: {
          type: "array",
          items: {
            type: "object",
            properties: {
              index: { type: "integer" },
              email: { type: "string" },
              error: { type: "string" },
            },
            required: ["index", "error"],
          },
        },
      },
      required: ["ok", "total", "created", "updated", "restored", "failed", "errors"],
    },
    AdminSoftDeleteMembersResponse: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        deleted: { type: "integer" },
        failed: { type: "integer" },
        deletedUserIds: { type: "array", items: { type: "string" } },
        errors: {
          type: "array",
          items: {
            type: "object",
            properties: { target: { type: "string" }, error: { type: "string" } },
            required: ["target", "error"],
          },
        },
      },
      required: ["ok", "deleted", "failed", "deletedUserIds", "errors"],
    },
    AdminRestoreMembersResponse: {
      type: "object",
      properties: {
        ok: { type: "boolean" },
        restored: { type: "integer" },
        failed: { type: "integer" },
        restoredUserIds: { type: "array", items: { type: "string" } },
        errors: {
          type: "array",
          items: {
            type: "object",
            properties: { target: { type: "string" }, error: { type: "string" } },
            required: ["target", "error"],
          },
        },
      },
      required: ["ok", "restored", "failed", "restoredUserIds", "errors"],
    },
    EventImage: {
      type: "object",
      properties: {
        mediaId: { type: "string" },
        url: { type: "string" },
        alt: { type: "string" },
      },
      required: ["url"],
    },
    MediaAsset: {
      type: "object",
      properties: {
        id: { type: "string" },
        url: { type: "string", description: "Public immutable URL (/api/v1/media/{id})" },
        fileName: { type: "string" },
        mimeType: { type: "string", enum: ["image/jpeg", "image/png", "image/webp", "image/gif"] },
        sizeBytes: { type: "integer" },
        width: { type: ["integer", "null"] },
        height: { type: ["integer", "null"] },
        alt: { type: "string" },
        tag: { type: "string", enum: ["events", "emails", "general"] },
        createdAt: { type: "string", format: "date-time" },
        usedByEventCount: { type: "integer" },
        usedByEventTitles: { type: "array", items: { type: "string" } },
      },
      required: ["id", "url", "fileName", "mimeType", "sizeBytes", "alt", "tag", "createdAt"],
    },
    EventItem: {
      type: "object",
      properties: {
        id: { type: "string" },
        title: { type: "string" },
        description: { type: ["string", "null"] },
        workoutNotes: { type: ["string", "null"] },
        category: { type: "string" },
        visibility: { type: "string", enum: ["public", "details_members_only", "members_only"] },
        location: { type: ["string", "null"] },
        startsAt: { type: ["string", "null"], format: "date-time" },
        endsAt: { type: ["string", "null"], format: "date-time" },
        capacity: { type: ["integer", "null"] },
        maxWaitlist: { type: "integer" },
        priceCents: { type: "integer" },
        membershipRequired: { type: "boolean" },
        requireEventWaiver: { type: "boolean" },
        guestsAllowed: { type: "boolean" },
        hasCustomWaiver: { type: "boolean" },
        guestWaiverText: { type: ["string", "null"] },
        guestWaiverFileName: { type: ["string", "null"] },
        guestWaiverFileUrl: { type: ["string", "null"] },
        images: { type: "array", items: ref("EventImage") },
        seriesId: { type: ["string", "null"] },
        slackPostedAt: { type: ["string", "null"], format: "date-time" },
        slackAutoPostHoursBefore: { type: ["integer", "null"] },
        coachName: { type: ["string", "null"] },
        confirmedCount: { type: ["integer", "null"] },
        offeredCount: { type: ["integer", "null"] },
        waitlistedCount: { type: ["integer", "null"] },
        spotsRemaining: { type: ["integer", "null"] },
        waitlistSpotsRemaining: { type: ["integer", "null"] },
      },
    },
    SlackDeliverySummary: {
      type: "object",
      properties: {
        posted: { type: "boolean" },
        channels: { type: "array", items: { type: "string" } },
        error: { type: "string" },
      },
      required: ["posted", "channels"],
    },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: `${config.CLUB_NAME} — ClubRoster API`,
      description:
        "Open-source, self-hosted club management REST API & Streamable HTTP MCP server for custom static HTML sites, AI agents, and native mobile apps. See /llms.txt for an agent quickstart and /mcp for the built-in MCP endpoint.",
      version,
    },
    servers: [{ url: config.APP_URL }],
    components: {
      securitySchemes: {
        oauth2: {
          type: "oauth2",
          description:
            "OAuth 2.1 Authorization Code + PKCE (S256) with Dynamic Client Registration (/oauth/register) for remote MCP clients and AI assistants.",
          flows: {
            authorizationCode: {
              authorizationUrl: `${config.APP_URL.replace(/\/$/, "")}/oauth/authorize`,
              tokenUrl: `${config.APP_URL.replace(/\/$/, "")}/oauth/token`,
              scopes: {
                "mcp:tools": "Access ClubRoster tools matching the signed-in user's coach or admin role",
              },
            },
          },
        },
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
          description: "OAuth 2.1 access token or Bearer JWT from POST /api/v1/auth/verify-code (with issueBearerToken: true)",
        },
        cookieAuth: {
          type: "apiKey",
          in: "cookie",
          name: "cr_session",
          description: "90-day HTTP-only browser session cookie",
        },
      },
      schemas,
    },
    paths: {
      "/llms.txt": {
        get: {
          tags: ["system"],
          summary: "Plain-text guide for external AI agents and automation scripts",
          responses: {
            "200": {
              description: "Agent quickstart document",
              content: { "text/plain": { schema: { type: "string" } } },
            },
          },
        },
      },
      "/.well-known/oauth-protected-resource": {
        get: {
          tags: ["oauth"],
          summary: "OAuth 2.1 Protected Resource Metadata (RFC 9728) for MCP discovery",
          responses: { "200": jsonResponse("Protected resource metadata", { type: "object", additionalProperties: true }) },
        },
      },
      "/.well-known/oauth-authorization-server": {
        get: {
          tags: ["oauth"],
          summary: "OAuth 2.1 Authorization Server Metadata (RFC 8414)",
          responses: { "200": jsonResponse("Authorization server metadata", { type: "object", additionalProperties: true }) },
        },
      },
      "/oauth/register": {
        post: {
          tags: ["oauth"],
          summary: "OAuth 2.1 Dynamic Client Registration (RFC 7591) for public PKCE clients",
          requestBody: jsonBody({
            type: "object",
            properties: {
              client_name: { type: "string" },
              redirect_uris: { type: "array", items: { type: "string", format: "uri" } },
              scope: { type: "string" },
            },
            required: ["redirect_uris"],
          }),
          responses: {
            "201": jsonResponse("Registered client metadata", { type: "object", additionalProperties: true }),
            "400": jsonResponse("Invalid client metadata", { type: "object", additionalProperties: true }),
          },
        },
      },
      "/oauth/authorize": {
        get: {
          tags: ["oauth"],
          summary: "OAuth 2.1 browser authorization & consent screen (PKCE S256 required; coach/admin)",
          responses: { "200": { description: "HTML sign-in or consent screen" } },
        },
        post: {
          tags: ["oauth"],
          summary: "Approve or deny OAuth 2.1 consent and redirect with single-use authorization code",
          responses: { "302": { description: "Redirect to registered redirect_uri with code or error" } },
        },
      },
      "/oauth/token": {
        post: {
          tags: ["oauth"],
          summary: "Exchange authorization_code (with PKCE code_verifier) or rotating refresh_token for Bearer access_token",
          responses: {
            "200": jsonResponse("OAuth 2.1 token response", {
              type: "object",
              properties: {
                access_token: { type: "string" },
                token_type: { type: "string", enum: ["Bearer"] },
                expires_in: { type: "integer" },
                refresh_token: { type: "string" },
                scope: { type: "string" },
              },
            }),
            "400": jsonResponse("Invalid grant or PKCE mismatch", { type: "object", additionalProperties: true }),
          },
        },
      },
      "/oauth/revoke": {
        post: {
          tags: ["oauth"],
          summary: "Revoke an OAuth 2.1 refresh token (RFC 7009)",
          responses: { "200": jsonResponse("Token revoked") },
        },
      },
      "/mcp": {
        post: {
          tags: ["system"],
          summary: "Streamable HTTP Model Context Protocol (MCP) JSON-RPC 2.0 endpoint (OAuth 2.1 Bearer, coach/admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody({
            type: "object",
            properties: {
              jsonrpc: { type: "string", const: "2.0" },
              id: { anyOf: [{ type: "string" }, { type: "integer" }] },
              method: {
                type: "string",
                enum: ["initialize", "notifications/initialized", "ping", "tools/list", "tools/call"],
              },
              params: { type: "object", additionalProperties: true },
            },
            required: ["jsonrpc", "method"],
          }),
          responses: {
            "200": jsonResponse("JSON-RPC 2.0 response", { type: "object", additionalProperties: true }),
            "202": { description: "Notification accepted" },
            "401": jsonResponse("Authentication required", "ErrorResponse"),
            "403": jsonResponse("Requires coach or admin role", "ErrorResponse"),
          },
        },
      },
      "/api/v1/health": {
        get: {
          tags: ["system"],
          summary: "Health check and club metadata",
          responses: { "200": jsonResponse("Service health and metadata", "HealthResponse") },
        },
      },
      "/api/v1/settings": {
        get: {
          tags: ["system"],
          summary: "Get public club site settings (categories, waiver, custom fields, contact department labels, donations)",
          responses: {
            "200": jsonResponse("Public club settings", {
              type: "object",
              properties: { settings: { type: "object", additionalProperties: true } },
            }),
          },
        },
      },
      "/api/v1/admin/settings": {
        get: {
          tags: ["admin"],
          summary: "Get full club site settings including contact recipients and Slack webhooks (admin only)",
          security: AUTH_SECURITY,
          responses: {
            "200": jsonResponse("Full club settings", {
              type: "object",
              properties: { settings: ref("ClubSettings") },
            }),
            ...standardErrorResponses(true),
          },
        },
        patch: {
          tags: ["admin"],
          summary: "Update club site settings (admin only)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("ClubSettingsPatchRequest"),
          responses: {
            "200": jsonResponse("Updated club settings", {
              type: "object",
              properties: { ok: { type: "boolean" }, settings: ref("ClubSettings") },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/slack/test": {
        post: {
          tags: ["admin"],
          summary: "Send a test message to a configured Slack Incoming Webhook (admin only)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("PostEventToSlackRequest", false),
          responses: {
            "200": jsonResponse("Slack test message sent", {
              type: "object",
              properties: { ok: { type: "boolean" }, channelLabel: { type: "string" } },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/auth/magic-link": {
        post: {
          tags: ["auth"],
          summary: "Request a passwordless magic link and 6-digit login code",
          requestBody: jsonBody("MagicLinkRequest"),
          responses: {
            "200": jsonResponse("Magic link sent", {
              type: "object",
              properties: { ok: { type: "boolean" }, message: { type: "string" } },
            }),
            "400": jsonResponse("Invalid email", "ErrorResponse"),
          },
        },
      },
      "/api/v1/auth/verify": {
        get: {
          tags: ["auth"],
          summary: "Verify magic link token and set 90-day session cookie",
          parameters: [queryParam("token", "One-time magic link token")],
          responses: { "302": { description: "Redirect to application with session cookie set" } },
        },
      },
      "/api/v1/auth/verify-code": {
        post: {
          tags: ["auth"],
          summary: "Verify 6-digit login code and optionally issue Bearer JWT",
          requestBody: jsonBody("VerifyCodeRequest"),
          responses: {
            "200": jsonResponse("Authenticated user and optional bearerToken", {
              type: "object",
              properties: {
                ok: { type: "boolean" },
                user: { type: "object", additionalProperties: true },
                bearerToken: { type: "string" },
              },
            }),
            "400": jsonResponse("Invalid or expired code", "ErrorResponse"),
          },
        },
      },
      "/api/v1/auth/me": {
        get: {
          tags: ["auth"],
          summary: "Get current signed-in member, role, and membership status",
          responses: {
            "200": jsonResponse("Authentication state", {
              type: "object",
              properties: {
                authenticated: { type: "boolean" },
                user: { anyOf: [{ type: "object", additionalProperties: true }, { type: "null" }] },
              },
            }),
          },
        },
      },
      "/api/v1/auth/logout": {
        post: {
          tags: ["auth"],
          summary: "Sign out and revoke current browser session",
          responses: { "200": jsonResponse("Signed out") },
        },
      },
      "/api/v1/auth/passkeys": {
        get: {
          tags: ["auth"],
          summary: "List registered passkeys (WebAuthn credentials) for the signed-in member",
          security: AUTH_SECURITY,
          responses: {
            "200": jsonResponse("Passkey list", {
              type: "object",
              properties: { passkeys: { type: "array", items: { type: "object", additionalProperties: true } } },
            }),
            "401": jsonResponse("Authentication required", "ErrorResponse"),
          },
        },
      },
      "/api/v1/auth/passkeys/{id}": {
        delete: {
          tags: ["auth"],
          summary: "Delete a registered passkey owned by the signed-in member",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Passkey ID")],
          responses: { "200": jsonResponse("Passkey deleted"), ...standardErrorResponses() },
        },
      },
      "/api/v1/auth/passkeys/register/options": {
        post: {
          tags: ["auth"],
          summary: "Generate WebAuthn registration options for adding a passkey (authenticated)",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("WebAuthn PublicKeyCredentialCreationOptions", { type: "object", additionalProperties: true }) },
        },
      },
      "/api/v1/auth/passkeys/register/verify": {
        post: {
          tags: ["auth"],
          summary: "Verify WebAuthn registration attestation and save a new passkey (authenticated)",
          security: AUTH_SECURITY,
          requestBody: jsonBody({
            type: "object",
            properties: {
              response: { type: "object", additionalProperties: true },
              deviceName: { type: "string" },
            },
            required: ["response"],
          }),
          responses: { "201": jsonResponse("Passkey saved"), ...standardErrorResponses() },
        },
      },
      "/api/v1/auth/passkeys/login/options": {
        post: {
          tags: ["auth"],
          summary: "Generate WebAuthn authentication options for passkey sign-in (usernameless or optional email)",
          requestBody: jsonBody({ type: "object", properties: { email: { type: "string", format: "email" } } }, false),
          responses: { "200": jsonResponse("WebAuthn PublicKeyCredentialRequestOptions", { type: "object", additionalProperties: true }) },
        },
      },
      "/api/v1/auth/passkeys/login/verify": {
        post: {
          tags: ["auth"],
          summary: "Verify WebAuthn passkey assertion and issue 90-day session cookie (and optional Bearer JWT)",
          requestBody: jsonBody({
            type: "object",
            properties: {
              response: { type: "object", additionalProperties: true },
              issueBearerToken: { type: "boolean" },
            },
            required: ["response"],
          }),
          responses: { "200": jsonResponse("Passkey login verified"), "400": jsonResponse("Verification failed", "ErrorResponse") },
        },
      },
      "/api/v1/admin/oauth/connections": {
        get: {
          tags: ["admin"],
          summary: "List connected OAuth 2.1 AI apps / MCP sessions (admin)",
          security: AUTH_SECURITY,
          responses: {
            "200": jsonResponse("OAuth connections", {
              type: "object",
              properties: { connections: { type: "array", items: { type: "object", additionalProperties: true } } },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/oauth/connections/{id}": {
        delete: {
          tags: ["admin"],
          summary: "Revoke a connected OAuth 2.1 AI app session (admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "OAuth connection ID")],
          responses: { "200": jsonResponse("OAuth connection revoked"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/members/types": {
        get: {
          tags: ["members"],
          summary: "List active membership tiers",
          responses: {
            "200": jsonResponse("Active membership tiers", {
              type: "object",
              properties: { memberTypes: { type: "array", items: { type: "object", additionalProperties: true } } },
            }),
          },
        },
      },
      "/api/v1/members/me": {
        patch: {
          tags: ["members"],
          summary: "Update signed-in member profile and custom fields",
          security: AUTH_SECURITY,
          requestBody: jsonBody("UpdateProfileRequest"),
          responses: { "200": jsonResponse("Updated user", { type: "object", properties: { user: { type: "object", additionalProperties: true } } }), ...standardErrorResponses() },
        },
      },
      "/api/v1/members/me/waiver": {
        post: {
          tags: ["members"],
          summary: "Record signed club waiver acceptance",
          security: AUTH_SECURITY,
          requestBody: jsonBody("AcceptWaiverRequest"),
          responses: { "201": jsonResponse("Waiver accepted"), ...standardErrorResponses() },
        },
      },
      "/api/v1/members/me/calendar-token": {
        get: {
          tags: ["members"],
          summary: "Get signed-in member's private tokenized iCal subscription URLs (all & registered)",
          security: AUTH_SECURITY,
          responses: {
            "200": jsonResponse("Member iCal URLs", {
              type: "object",
              properties: { token: { type: "string" }, allUrl: { type: "string", format: "uri" }, registeredUrl: { type: "string", format: "uri" } },
            }),
            "401": jsonResponse("Authentication required", "ErrorResponse"),
          },
        },
      },
      "/api/v1/members/me/calendar-token/rotate": {
        post: {
          tags: ["members"],
          summary: "Rotate/revoke the signed-in member's private iCal subscription token",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("Rotated iCal URLs"), "401": jsonResponse("Authentication required", "ErrorResponse") },
        },
      },
      "/api/v1/members/directory": {
        get: {
          tags: ["members"],
          summary: "Members-only opt-in directory",
          security: AUTH_SECURITY,
          parameters: [queryParam("q", "Optional name/email search filter")],
          responses: {
            "200": jsonResponse("Directory entries", {
              type: "object",
              properties: { members: { type: "array", items: { type: "object", additionalProperties: true } } },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/members/search": {
        get: {
          tags: ["members"],
          summary: "Typeahead member search (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [queryParam("q", "Name or email query")],
          responses: {
            "200": jsonResponse("Matching members", {
              type: "object",
              properties: { members: { type: "array", items: { type: "object", additionalProperties: true } } },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/members": {
        get: {
          tags: ["admin"],
          summary: "List members and summary counts (admin; returns all matching members by default, optional limit/offset pagination, excludes soft-deleted by default)",
          security: AUTH_SECURITY,
          parameters: [
            queryParam("q", "Optional name or email search"),
            queryParam("status", "Filter by membership status (use 'deleted' for the Deleted section)", {
              type: "string",
              enum: ["active", "pending", "expired", "canceled", "deleted"],
            }),
            queryParam("role", "Filter by user role", { type: "string", enum: ["member", "coach", "admin"] }),
            queryParam("memberTypeSlug", "Filter by membership tier slug (or 'none' for unassigned tier)"),
            queryParam("tier", "Alias for memberTypeSlug"),
            queryParam("includeDeleted", "Set to 'true' to include soft-deleted members", {
              type: "string",
              enum: ["true", "false"],
            }),
            queryParam("limit", "Optional page size (>= 1; omit to return all matching members)", {
              type: "integer",
              minimum: 1,
            }),
            queryParam("offset", "Optional number of rows to skip (default 0)", {
              type: "integer",
              minimum: 0,
            }),
          ],
          responses: {
            "200": jsonResponse("Members list, status counts, and per-tier breakdowns", {
              type: "object",
              properties: {
                counts: { type: "object", additionalProperties: { type: "integer" } },
                tierCounts: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      slug: { type: ["string", "null"] },
                      name: { type: "string" },
                      active: { type: "integer" },
                      pending: { type: "integer" },
                      expired: { type: "integer" },
                      canceled: { type: "integer" },
                      total: { type: "integer" },
                    },
                  },
                },
                total: { type: "integer" },
                limit: { type: ["integer", "null"] },
                offset: { type: "integer" },
                hasMore: { type: "boolean" },
                nextOffset: { type: "integer" },
                members: { type: "array", items: ref("AdminMemberItem") },
              },
            }),
            ...standardErrorResponses(true),
          },
        },
        post: {
          tags: ["admin"],
          summary: "Idempotently create or update a member by email (accepts camelCase or CSV snake_case)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("AdminUpsertMemberRequest"),
          responses: {
            "200": jsonResponse("Existing member updated", "AdminUpsertMemberResponse"),
            "201": jsonResponse("New member created", "AdminUpsertMemberResponse"),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/members/bulk": {
        post: {
          tags: ["admin"],
          summary: "Atomically bulk upsert up to 500 members in one transaction (idempotent by email; auto-restores soft-deleted by default)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("AdminBulkUpsertMembersRequest"),
          responses: {
            "200": jsonResponse("Bulk upsert summary with per-row errors", "AdminBulkUpsertMembersResponse"),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/members/delete": {
        post: {
          tags: ["admin"],
          summary: "Soft-delete member(s) into the Deleted section by userIds and/or emails (admin; protects self & last admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("AdminSoftDeleteMembersRequest"),
          responses: {
            "200": jsonResponse("Soft-delete summary", "AdminSoftDeleteMembersResponse"),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/members/restore": {
        post: {
          tags: ["admin"],
          summary: "Restore soft-deleted member(s) by userIds and/or emails (admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("AdminRestoreMembersRequest"),
          responses: {
            "200": jsonResponse("Restore summary", "AdminRestoreMembersResponse"),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/members/{id}": {
        patch: {
          tags: ["admin"],
          summary: "Edit a member's profile, email, phone, role, status, tier, dates, club roles, custom fields, or bounce flag (admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Member user ID")],
          requestBody: jsonBody("AdminPatchMemberRequest"),
          responses: {
            "200": jsonResponse("Member updated"),
            "409": jsonResponse("Email already used by another member", "ErrorResponse"),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/export/members": {
        get: {
          tags: ["admin"],
          summary: "Export member roster as JSON or CSV (round-trips cleanly into POST /api/v1/admin/members/bulk)",
          security: AUTH_SECURITY,
          parameters: [
            queryParam("format", "Export format", { type: "string", enum: ["json", "csv"], default: "json" }),
            queryParam("includeDeleted", "Include soft-deleted members when set to 'true'", {
              type: "string",
              enum: ["true", "false"],
            }),
          ],
          responses: {
            "200": {
              description: "Exported roster (JSON or CSV)",
              content: {
                "application/json": { schema: { type: "object", properties: { exportedAt: { type: "string" }, count: { type: "integer" }, members: { type: "array", items: ref("AdminMemberItem") } } } },
                "text/csv": { schema: { type: "string" } },
              },
            },
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/member-types": {
        get: {
          tags: ["admin"],
          summary: "List all membership tiers including inactive (admin)",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("All membership tiers", { type: "object", properties: { memberTypes: { type: "array", items: { type: "object", additionalProperties: true } } } }), ...standardErrorResponses(true) },
        },
        post: {
          tags: ["admin"],
          summary: "Create a membership tier with billing interval and optional fixed expiry (admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("CreateMemberTypeRequest"),
          responses: { "201": jsonResponse("Created membership tier"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/member-types/{id}": {
        patch: {
          tags: ["admin"],
          summary: "Update a membership tier (admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Membership tier ID")],
          requestBody: jsonBody("UpdateMemberTypeRequest"),
          responses: { "200": jsonResponse("Updated membership tier"), ...standardErrorResponses(true) },
        },
        delete: {
          tags: ["admin"],
          summary: "Delete a membership tier (admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Membership tier ID")],
          responses: { "200": jsonResponse("Deleted membership tier"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/mailing-lists": {
        post: {
          tags: ["admin"],
          summary: "Create a club mailing list (admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("CreateMailingListRequest"),
          responses: { "201": jsonResponse("Created mailing list"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/mailing-lists/{id}": {
        patch: {
          tags: ["admin"],
          summary: "Update a club mailing list (admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Mailing list ID")],
          requestBody: jsonBody("UpdateMailingListRequest"),
          responses: { "200": jsonResponse("Updated mailing list"), ...standardErrorResponses(true) },
        },
        delete: {
          tags: ["admin"],
          summary: "Delete a club mailing list (admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Mailing list ID")],
          responses: { "200": jsonResponse("Deleted mailing list"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/roles": {
        get: {
          tags: ["members"],
          summary: "List public club leadership / board roles and currently assigned member names",
          responses: { "200": jsonResponse("Public club roles", { type: "object", properties: { roles: { type: "array", items: { type: "object", additionalProperties: true } } } }) },
        },
      },
      "/api/v1/admin/roles": {
        get: {
          tags: ["admin"],
          summary: "List all club roles / board positions with assigned members (admin)",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("All club roles"), ...standardErrorResponses(true) },
        },
        post: {
          tags: ["admin"],
          summary: "Create a custom club role / board position and optionally assign members (admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("CreateClubRoleRequest"),
          responses: { "201": jsonResponse("Created club role"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/roles/{id}": {
        patch: {
          tags: ["admin"],
          summary: "Update a club role or modify which members hold that position (admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Club role ID")],
          requestBody: jsonBody("UpdateClubRoleRequest"),
          responses: { "200": jsonResponse("Updated club role"), ...standardErrorResponses(true) },
        },
        delete: {
          tags: ["admin"],
          summary: "Delete a club role / board position (admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Club role ID")],
          responses: { "200": jsonResponse("Deleted club role"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/audit-logs": {
        get: {
          tags: ["admin"],
          summary: "List recent audit log entries (admin)",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("Audit logs", { type: "object", properties: { logs: { type: "array", items: { type: "object", additionalProperties: true } } } }), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/events": {
        get: {
          tags: ["events"],
          summary: "List upcoming sessions with spot counts (respects privacy settings when signed out)",
          parameters: [
            queryParam("category", "Filter by event category slug (e.g. swim, bike, run)"),
            queryParam("includePast", "Include past events when set to 'true'", { type: "string", enum: ["true", "false"] }),
            queryParam("todayOnly", "Return only today's events when set to 'true'", { type: "string", enum: ["true", "false"] }),
          ],
          responses: {
            "200": jsonResponse("Events list", {
              type: "object",
              properties: { events: { type: "array", items: ref("EventItem") } },
            }),
          },
        },
        post: {
          tags: ["events"],
          summary: "Create a single session or recurring series (weekly/biweekly/monthly) (coach/admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("CreateEventRequest"),
          responses: {
            "201": jsonResponse("Created event or recurring series", {
              type: "object",
              properties: {
                event: ref("EventItem"),
                events: { type: "array", items: ref("EventItem") },
                seriesId: { type: ["string", "null"] },
                slack: ref("SlackDeliverySummary"),
              },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/events/calendar.ics": {
        get: {
          tags: ["events"],
          summary: "Privacy-aware iCalendar (.ics) feed supporting ?token=<memberToken>&scope=all|registered",
          parameters: [
            queryParam("token", "Member private iCal token"),
            queryParam("scope", "Event scope", { type: "string", enum: ["all", "registered"] }),
          ],
          responses: {
            "200": { description: "iCalendar feed", content: { "text/calendar": { schema: { type: "string" } } } },
          },
        },
      },
      "/api/v1/events/{id}": {
        patch: {
          tags: ["events"],
          summary: "Update session details or coach workout notes, with optional Slack posting (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          requestBody: jsonBody("UpdateEventRequest"),
          responses: {
            "200": jsonResponse("Updated event or series", {
              type: "object",
              properties: {
                ok: { type: "boolean" },
                event: ref("EventItem"),
                updatedCount: { type: "integer" },
                slack: ref("SlackDeliverySummary"),
              },
            }),
            ...standardErrorResponses(true),
          },
        },
        delete: {
          tags: ["events"],
          summary: "Permanently delete a single event or entire future series from the calendar with optional attendee email, Slack notice, and Stripe refunds (admin)",
          security: AUTH_SECURITY,
          parameters: [
            pathParam("id", "Event ID"),
            queryParam("scope", "Set to 'series' to delete this and all future occurrences", { type: "string", enum: ["single", "series"] }),
          ],
          responses: {
            "200": jsonResponse("Event deleted", {
              type: "object",
              properties: { ok: { type: "boolean" }, deletedCount: { type: "integer" } },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/events/{id}/waiver": {
        get: {
          tags: ["events"],
          summary: "View or download an event's uploaded PDF waiver (or fallback text waiver)",
          parameters: [pathParam("id", "Event ID")],
          responses: {
            "200": { description: "Event waiver PDF or plain text" },
            "404": jsonResponse("Event not found", "ErrorResponse"),
          },
        },
      },
      "/api/v1/events/{id}/register-guest": {
        post: {
          tags: ["events"],
          summary: "Public non-member guest registration with mandatory waiver acceptance (only for guest-open events)",
          parameters: [pathParam("id", "Event ID")],
          requestBody: jsonBody("GuestEventRegistrationRequest"),
          responses: {
            "201": jsonResponse("Guest registered or waitlisted"),
            "202": jsonResponse("Paid event checkout URL returned"),
            "400": jsonResponse("Invalid guest registration or waiver not accepted", "ErrorResponse"),
            "403": jsonResponse("Event is restricted to active club members", "ErrorResponse"),
          },
        },
      },
      "/api/v1/events/{id}/slack": {
        post: {
          tags: ["events"],
          summary: "Post or re-post a session and its workout to configured Slack channel(s) (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          requestBody: jsonBody("PostEventToSlackRequest", false),
          responses: {
            "200": jsonResponse("Posted to Slack", {
              type: "object",
              properties: {
                ok: { type: "boolean" },
                event: ref("EventItem"),
                slack: ref("SlackDeliverySummary"),
              },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/events/{id}/cancel": {
        post: {
          tags: ["events"],
          summary: "Cancel an event (keeps visible on calendar as CANCELED; optionally emails attendees, posts to Slack, and refunds paid registrations)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          requestBody: jsonBody(
            {
              type: "object",
              properties: {
                reason: { type: "string" },
                scope: { type: "string", enum: ["single", "series"] },
                notifyEmail: { type: "boolean" },
                notifySlack: { type: "boolean" },
                slackTargetId: { type: "string" },
                refundPaid: { type: "boolean" },
              },
            },
            false,
          ),
          responses: { "200": jsonResponse("Event canceled"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/events/{id}/restore": {
        post: {
          tags: ["events"],
          summary: "Restore a canceled event back to active on the calendar (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          responses: { "200": jsonResponse("Event restored"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/events/{id}/register": {
        post: {
          tags: ["events"],
          summary: "Register for a session with optional +1 guests (instant free or combined Stripe/mock checkout; requires waiverAccepted: true when requireEventWaiver is enabled)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          requestBody: jsonBody(
            {
              type: "object",
              properties: {
                waiverAccepted: { type: "boolean" },
                activityId: { type: "string" },
                activityIds: { type: "array", items: { type: "string" } },
                guests: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      firstName: { type: "string" },
                      lastName: { type: "string" },
                      email: { type: "string", format: "email" },
                      activityId: { type: "string" },
                      notes: { type: "string" },
                    },
                    required: ["firstName", "lastName"],
                  },
                },
                successUrl: { type: "string", format: "uri" },
                cancelUrl: { type: "string", format: "uri" },
              },
            },
            false,
          ),
          responses: { "201": jsonResponse("Registration created or checkoutUrl returned"), ...standardErrorResponses(true) },
        },
        delete: {
          tags: ["events"],
          summary: "Unregister and send a 24-hour waitlist offer to the next waitlisted athlete",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          responses: { "200": jsonResponse("Unregistered"), ...standardErrorResponses() },
        },
      },
      "/api/v1/events/{id}/waitlist/accept": {
        post: {
          tags: ["events"],
          summary: "Claim an active 24-hour waitlist offer as the signed-in member (confirms free spot or returns Stripe checkoutUrl for paid spot)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          responses: {
            "200": jsonResponse("Waitlist spot confirmed"),
            "202": jsonResponse("Paid waitlist spot checkout URL"),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/events/{id}/waitlist/decline": {
        post: {
          tags: ["events"],
          summary: "Decline an active 24-hour waitlist offer and immediately offer the spot to the next person in line",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          responses: { "200": jsonResponse("Offer declined and cascaded"), ...standardErrorResponses() },
        },
      },
      "/api/v1/events/waitlist-offer/{token}": {
        get: {
          tags: ["events"],
          summary: "1-click waitlist offer response page from offer email (claim or decline within 24 hours)",
          parameters: [pathParam("token", "Waitlist offer token")],
          responses: { "200": { description: "HTML offer response page" }, "410": { description: "Offer expired" } },
        },
      },
      "/api/v1/events/waitlist-offer/{token}/accept": {
        post: {
          tags: ["events"],
          summary: "Accept a 24-hour waitlist offer by email token (free confirm or paid Stripe checkout redirect)",
          parameters: [pathParam("token", "Waitlist offer token")],
          responses: { "200": jsonResponse("Confirmed"), "202": jsonResponse("Checkout URL"), "410": jsonResponse("Offer expired") },
        },
      },
      "/api/v1/events/waitlist-offer/{token}/decline": {
        post: {
          tags: ["events"],
          summary: "Decline a 24-hour waitlist offer by email token and cascade to the next waitlisted person",
          parameters: [pathParam("token", "Waitlist offer token")],
          responses: { "200": jsonResponse("Declined and cascaded") },
        },
      },
      "/api/v1/events/{id}/guests": {
        post: {
          tags: ["events"],
          summary: "Add one or more guests to an event as a signed-in member (free or Stripe/mock checkout)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          requestBody: jsonBody(
            {
              type: "object",
              properties: {
                guests: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      firstName: { type: "string" },
                      lastName: { type: "string" },
                      email: { type: "string", format: "email" },
                      notes: { type: "string" },
                    },
                    required: ["firstName", "lastName"],
                  },
                },
                successUrl: { type: "string", format: "uri" },
                cancelUrl: { type: "string", format: "uri" },
              },
              required: ["guests"],
            },
            true,
          ),
          responses: { "201": jsonResponse("Guest(s) added or checkoutUrl returned"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/events/{id}/guests/{regId}": {
        delete: {
          tags: ["events"],
          summary: "Remove an unpaid guest added by the signed-in member",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID"), pathParam("regId", "Guest Registration ID")],
          responses: { "200": jsonResponse("Guest removed"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/events/guest-waiver/{token}": {
        get: {
          tags: ["events"],
          summary: "Public 1-click event waiver signing page for a member-invited guest",
          parameters: [pathParam("token", "Guest waiver token")],
          responses: { "200": { description: "HTML waiver signing page" } },
        },
        post: {
          tags: ["events"],
          summary: "Record signed waiver for a member-invited guest",
          parameters: [pathParam("token", "Guest waiver token")],
          responses: { "200": { description: "Waiver confirmation HTML" } },
        },
      },
      "/api/v1/events/{id}/roster": {
        get: {
          tags: ["coach"],
          summary: "Get live poolside session roster and non-secret Slack channel targets (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          responses: { "200": jsonResponse("Session roster", { type: "object", additionalProperties: true }), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/events/{id}/roster/{regId}/checkin": {
        patch: {
          tags: ["coach"],
          summary: "Toggle athlete check-in status (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID"), pathParam("regId", "Registration ID")],
          requestBody: jsonBody({ type: "object", properties: { checkedIn: { type: "boolean" } } }, false),
          responses: { "200": jsonResponse("Check-in updated"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/events/{id}/roster/walkup": {
        post: {
          tags: ["coach"],
          summary: "Add existing member or walk-up guest to a session (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Event ID")],
          requestBody: jsonBody("CoachWalkupRequest"),
          responses: { "201": jsonResponse("Walk-up athlete added"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/billing/join": {
        post: {
          tags: ["billing"],
          summary: "Join or renew club membership with waiver and Stripe Checkout",
          requestBody: jsonBody("JoinCheckoutRequest"),
          responses: { "201": jsonResponse("Checkout URL or activated membership"), "400": jsonResponse("Invalid join payload", "ErrorResponse") },
        },
      },
      "/api/v1/billing/donate": {
        post: {
          tags: ["billing"],
          summary: "Create a nonprofit club donation checkout session (Stripe or mock)",
          requestBody: jsonBody("DonateCheckoutRequest"),
          responses: { "201": jsonResponse("Donation checkout URL"), "400": jsonResponse("Invalid donation payload", "ErrorResponse") },
        },
      },
      "/api/v1/billing/portal": {
        post: {
          tags: ["billing"],
          summary: "Create Stripe Customer Portal session",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("Portal URL"), ...standardErrorResponses() },
        },
      },
      "/api/v1/billing/webhook": {
        post: {
          tags: ["billing"],
          summary: "Stripe webhook handler",
          responses: { "200": jsonResponse("Webhook processed") },
        },
      },
      "/api/v1/admin/transactions": {
        get: {
          tags: ["admin"],
          summary: "List payment transactions with optional date range, type, and status filters plus totals summary (admin)",
          security: AUTH_SECURITY,
          parameters: [
            queryParam("from", "Start date filter (YYYY-MM-DD or ISO-8601)"),
            queryParam("to", "End date filter (YYYY-MM-DD or ISO-8601)"),
            queryParam("type", "Filter by transaction type", { type: "string", enum: ["membership", "event", "donation"] }),
            queryParam("status", "Filter by payment status", { type: "string", enum: ["pending", "succeeded", "failed", "refunded"] }),
          ],
          responses: { "200": jsonResponse("Transactions list and summary", { type: "object", additionalProperties: true }), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/export/transactions": {
        get: {
          tags: ["admin"],
          summary: "Export treasurer accounting CSV or JSON of transactions with gross, estimated Stripe fees, and net totals (admin)",
          security: AUTH_SECURITY,
          parameters: [
            queryParam("format", "Output format ('csv' default or 'json')", { type: "string", enum: ["csv", "json"] }),
            queryParam("from", "Start date filter (YYYY-MM-DD or ISO-8601)"),
            queryParam("to", "End date filter (YYYY-MM-DD or ISO-8601)"),
            queryParam("type", "Filter by transaction type", { type: "string", enum: ["membership", "event", "donation"] }),
            queryParam("status", "Filter by payment status", { type: "string", enum: ["pending", "succeeded", "failed", "refunded"] }),
          ],
          responses: {
            "200": { description: "Accounting CSV download or JSON export" },
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/cron/run": {
        post: {
          tags: ["admin"],
          summary: "Manually run due scheduled automations: Slack auto-posts, scheduled emails, and renewal reminder emails (admin)",
          security: AUTH_SECURITY,
          responses: {
            "200": jsonResponse("Automation run summary", {
              type: "object",
              properties: {
                ok: { type: "boolean" },
                slackPosted: { type: "integer" },
                announcementsSent: { type: "integer" },
                renewalRemindersSent: { type: "integer" },
                errors: { type: "array", items: { type: "string" } },
              },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/usage": {
        get: {
          tags: ["admin"],
          summary:
            "Monthly email quota, email delivery health, D1 record counts, and optional Cloudflare account analytics (admin)",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("Usage and quota metrics", { type: "object", additionalProperties: true }), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/email-routing/status": {
        get: {
          tags: ["admin"],
          summary:
            "Live setup status for outbound email (Resend/Cloudflare) and Cloudflare Email Routing (enabled, catch-all Worker rule, and per-member destination verification) (admin)",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("Email routing setup status", { type: "object", additionalProperties: true }), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/email-routing/verify-destination": {
        post: {
          tags: ["admin"],
          summary:
            "Trigger Cloudflare's one-time destination address verification email for a member (requires CF_API_TOKEN with Email Routing Addresses:Edit) (admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody({ type: "object", properties: { email: { type: "string", format: "email" } }, required: ["email"] }),
          responses: { "200": jsonResponse("Verification triggered", { type: "object", additionalProperties: true }), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/comms/lists": {
        get: {
          tags: ["comms"],
          summary: "List club mailing lists",
          responses: { "200": jsonResponse("Mailing lists", { type: "object", additionalProperties: true }) },
        },
      },
      "/api/v1/comms/lists/{slug}": {
        patch: {
          tags: ["comms"],
          summary: "Subscribe or unsubscribe from a mailing list",
          security: AUTH_SECURITY,
          parameters: [pathParam("slug", "Mailing list slug")],
          requestBody: jsonBody({ type: "object", properties: { subscribed: { type: "boolean" } }, required: ["subscribed"] }),
          responses: { "200": jsonResponse("Subscription updated"), ...standardErrorResponses() },
        },
      },
      "/api/v1/comms/unsubscribe/{token}": {
        get: {
          tags: ["comms"],
          summary: "1-click unsubscribe from a mailing list or all club announcement emails",
          parameters: [pathParam("token", "Unsubscribe token")],
          responses: { "200": { description: "Unsubscribed HTML confirmation with re-subscribe option" } },
        },
        post: {
          tags: ["comms"],
          summary: "RFC 8058 one-click unsubscribe endpoint for email clients (Gmail, Yahoo, Apple Mail)",
          parameters: [pathParam("token", "Unsubscribe token")],
          responses: { "200": { description: "Unsubscribed plain-text confirmation" } },
        },
      },
      "/api/v1/comms/resubscribe/{token}": {
        post: {
          tags: ["comms"],
          summary: "Re-subscribe to a mailing list or club announcement emails using an unsubscribe token",
          parameters: [pathParam("token", "Unsubscribe token")],
          responses: { "200": { description: "Re-subscribed HTML confirmation" } },
        },
      },
      "/api/v1/comms/announcements": {
        get: {
          tags: ["comms"],
          summary: "List club announcements archive (respects board privacy settings; coaches/admins may pass ?includeDrafts=true)",
          parameters: [
            queryParam("includeDrafts", "Include draft and scheduled announcements (coach/admin only)", { type: "boolean" }),
          ],
          responses: { "200": jsonResponse("Announcements archive", { type: "object", additionalProperties: true }) },
        },
        post: {
          tags: ["comms"],
          summary: "Create, save as draft, schedule, or send a club email announcement (coach/admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody("CreateAnnouncementRequest"),
          responses: { "201": jsonResponse("Announcement created/sent", { type: "object", additionalProperties: true }), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/comms/announcements/{id}": {
        patch: {
          tags: ["comms"],
          summary: "Edit a draft or scheduled club email (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Announcement ID")],
          requestBody: jsonBody("UpdateAnnouncementRequest"),
          responses: { "200": jsonResponse("Announcement updated", { type: "object", additionalProperties: true }), ...standardErrorResponses(true) },
        },
        delete: {
          tags: ["comms"],
          summary: "Delete a draft or scheduled club email (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Announcement ID")],
          responses: { "200": jsonResponse("Announcement deleted"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/comms/announcements/{id}/send": {
        post: {
          tags: ["comms"],
          summary: "Immediately send a draft or scheduled club email (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Announcement ID")],
          responses: { "200": jsonResponse("Announcement sent", { type: "object", additionalProperties: true }), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/comms/announcements/test": {
        post: {
          tags: ["comms"],
          summary: "Send a test preview of a draft club email to the signed-in coach/admin",
          security: AUTH_SECURITY,
          requestBody: jsonBody("TestAnnouncementEmailRequest"),
          responses: { "200": jsonResponse("Test email sent"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/comms/contact": {
        post: {
          tags: ["comms"],
          summary: "Submit Contact Us form to club board email",
          requestBody: jsonBody("ContactFormRequest"),
          responses: { "201": jsonResponse("Contact message delivered"), "400": jsonResponse("Invalid contact payload", "ErrorResponse") },
        },
      },
      "/api/v1/comms/webhooks/bounce": {
        post: {
          tags: ["comms"],
          summary: "Record bounced email address",
          requestBody: jsonBody("BounceWebhookRequest"),
          responses: { "200": jsonResponse("Bounce recorded") },
        },
      },
      "/api/v1/admin/analytics": {
        get: {
          tags: ["admin"],
          summary: "Club analytics series for /admin Charts tab: active membership over time, renewal forecast, stacked revenue, session attendance by month/sport, and roster breakdown (admin)",
          security: AUTH_SECURITY,
          parameters: [queryParam("range", "Time range window", { type: "string", enum: ["6m", "12m", "all"], default: "12m" })],
          responses: { "200": jsonResponse("Club analytics payload"), ...standardErrorResponses() },
        },
      },
      "/api/v1/admin/backups": {
        get: {
          tags: ["admin"],
          summary: "List stored portable club backups (daily, manual, and pre-restore snapshots) and storage status (admin)",
          security: AUTH_SECURITY,
          responses: { "200": jsonResponse("Backups list"), ...standardErrorResponses() },
        },
        post: {
          tags: ["admin"],
          summary: "Create and store a portable compressed JSON backup snapshot now (admin or GitHub Actions OIDC)",
          security: AUTH_SECURITY,
          requestBody: jsonBody({ type: "object", properties: { kind: { type: "string", enum: ["manual", "daily"] } } }, false),
          responses: { "201": jsonResponse("Backup created"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/admin/backup": {
        get: {
          tags: ["admin"],
          summary: "Download a live portable JSON (or .json.gz) snapshot of the full club database (admin or GitHub Actions OIDC)",
          security: AUTH_SECURITY,
          parameters: [queryParam("format", "Output format", { type: "string", enum: ["json", "gz"], default: "json" })],
          responses: { "200": { description: "Portable backup snapshot (.json or .json.gz)" }, ...standardErrorResponses() },
        },
      },
      "/api/v1/admin/backups/inspect": {
        get: {
          tags: ["admin"],
          summary: "Inspect a stored backup's creation timestamp and record counts before restoring (admin)",
          security: AUTH_SECURITY,
          parameters: [queryParam("key", "Stored backup key from GET /api/v1/admin/backups", { type: "string" })],
          responses: { "200": jsonResponse("Backup summary"), ...standardErrorResponses() },
        },
      },
      "/api/v1/admin/backups/download": {
        get: {
          tags: ["admin"],
          summary: "Download a specific stored backup by key (.json or .json.gz) to inspect before restoring (admin)",
          security: AUTH_SECURITY,
          parameters: [
            queryParam("key", "Stored backup key from GET /api/v1/admin/backups", { type: "string" }),
            queryParam("format", "Pass 'json' to decompress .json.gz for inspection", { type: "string", enum: ["json", "gz"] }),
          ],
          responses: { "200": { description: "Backup file download" }, ...standardErrorResponses() },
        },
      },
      "/api/v1/admin/restore": {
        post: {
          tags: ["admin"],
          summary: "Restore club database from a stored backup key or uploaded JSON payload (always saves a pre-restore snapshot first; requires confirm: true) (admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody(
            {
              type: "object",
              properties: {
                key: { type: "string", description: "Stored backup key to restore" },
                backup: { type: "object", description: "Uploaded ClubRosterBackupV1 JSON payload" },
                confirm: { type: "boolean", description: "Must be true to execute restore" },
              },
              required: ["confirm"],
            },
            true,
          ),
          responses: { "200": jsonResponse("Restored with preRestoreBackupKey"), ...standardErrorResponses(true) },
        },
      },
      "/api/v1/media/{id}": {
        get: {
          tags: ["media"],
          summary: "Publicly serve an uploaded media image with immutable cache headers",
          parameters: [pathParam("id", "Media asset ID")],
          responses: { "200": { description: "Binary image response (JPEG, PNG, WebP, or GIF)" }, "404": { description: "Media not found" } },
        },
      },
      "/api/v1/admin/media": {
        get: {
          tags: ["media", "admin"],
          summary: "List media library images with event usage counts (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [
            queryParam("tag", "Optional tag filter", { type: "string", enum: ["events", "emails", "general"] }),
            queryParam("q", "Optional search substring matching fileName or alt text", { type: "string" }),
          ],
          responses: {
            "200": jsonResponse("Media library list", {
              type: "object",
              properties: {
                storageProvider: { type: "string" },
                configured: { type: "boolean" },
                items: { type: "array", items: ref("MediaAsset") },
              },
            }),
            ...standardErrorResponses(),
          },
        },
        post: {
          tags: ["media", "admin"],
          summary: "Upload a JPEG, PNG, WebP, or GIF image (<= 3 MB) via multipart/form-data or JSON base64 (coach/admin)",
          security: AUTH_SECURITY,
          requestBody: jsonBody(
            {
              type: "object",
              properties: {
                fileName: { type: "string" },
                mimeType: { type: "string", enum: ["image/jpeg", "image/png", "image/webp", "image/gif"] },
                dataBase64: { type: "string", description: "Base64 or data-URI encoded image payload" },
                alt: { type: "string" },
                tag: { type: "string", enum: ["events", "emails", "general"] },
                width: { type: "integer" },
                height: { type: "integer" },
              },
              required: ["fileName", "dataBase64"],
            },
            false,
          ),
          responses: {
            "201": jsonResponse("Uploaded media asset", {
              type: "object",
              properties: { media: ref("MediaAsset") },
            }),
            ...standardErrorResponses(true),
          },
        },
      },
      "/api/v1/admin/media/{id}": {
        patch: {
          tags: ["media", "admin"],
          summary: "Update alt text or tag on a media library image (coach/admin)",
          security: AUTH_SECURITY,
          parameters: [pathParam("id", "Media asset ID")],
          requestBody: jsonBody({
            type: "object",
            properties: {
              alt: { type: "string" },
              tag: { type: "string", enum: ["events", "emails", "general"] },
            },
          }),
          responses: { "200": jsonResponse("Updated media asset"), ...standardErrorResponses(true) },
        },
        delete: {
          tags: ["media", "admin"],
          summary: "Delete a media asset (returns 409 MEDIA_IN_USE if attached to events unless force=true) (admin)",
          security: AUTH_SECURITY,
          parameters: [
            pathParam("id", "Media asset ID"),
            queryParam("force", "Pass 'true' to delete and detach from events using it", { type: "string", enum: ["true", "false"] }),
          ],
          responses: { "200": jsonResponse("Deleted"), "409": { description: "Image is attached to one or more events" }, ...standardErrorResponses() },
        },
      },
    },
  };
}

function escapeHtmlAttr(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildOpenApiDocsHtml(config: AppConfig): string {
  const baseUrl = config.APP_URL.replace(/\/$/, "");
  const clubName = escapeHtmlAttr(config.CLUB_NAME);
  const openApiUrl = escapeHtmlAttr(`${baseUrl}/api/openapi.json`);
  const llmsUrl = escapeHtmlAttr(`${baseUrl}/llms.txt`);
  const mcpUrl = escapeHtmlAttr(`${baseUrl}/mcp`);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${clubName} — ClubRoster API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    .cr-ai-banner {
      background: #0f172a;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 16px 24px;
      border-bottom: 1px solid #1e293b;
    }
    .cr-ai-inner {
      max-width: 1400px;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      align-items: center;
      justify-content: space-between;
    }
    .cr-ai-links {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      font-size: 13px;
    }
    .cr-ai-pill {
      background: #1e293b;
      border: 1px solid #334155;
      color: #e2e8f0;
      padding: 6px 10px;
      border-radius: 8px;
      text-decoration: none;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
    }
    .cr-ai-pill:hover { border-color: #38bdf8; color: #fff; }
  </style>
</head>
<body style="margin:0;">
  <div class="cr-ai-banner">
    <div class="cr-ai-inner">
      <div>
        <div style="font-weight:700;font-size:15px;">Connect an AI Assistant or Script — ${clubName}</div>
        <div style="font-size:13px;color:#94a3b8;margin-top:3px;">
          Paste <code>${mcpUrl}</code> into Claude, ChatGPT, Cursor, or Antigravity to sign in with <strong>OAuth 2.1</strong> (Passkey or 6-digit email code) — or use a Bearer JWT from <code>POST /api/v1/auth/verify-code</code> for scripts. Manage connected apps in <a href="/admin" style="color:#38bdf8;">/admin &rarr; Settings &rarr; AI &amp; MCP</a>.
        </div>
      </div>
      <div class="cr-ai-links">
        <a class="cr-ai-pill" href="${llmsUrl}">llms.txt: ${llmsUrl}</a>
        <a class="cr-ai-pill" href="${openApiUrl}">OpenAPI: ${openApiUrl}</a>
        <span class="cr-ai-pill">MCP: ${mcpUrl}</span>
      </div>
    </div>
  </div>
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
}

export const OPENAPI_DOCS_HTML = buildOpenApiDocsHtml({
  APP_URL: "",
  CLUB_NAME: "ClubRoster",
} as AppConfig);
