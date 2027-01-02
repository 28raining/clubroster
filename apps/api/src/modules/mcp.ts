import type { Hono } from "hono";
import { cors } from "hono/cors";
import {
  AdminBulkUpsertMembersBaseSchema,
  AdminRestoreMembersSchema,
  AdminSoftDeleteMembersSchema,
  CancelEventSchema,
  CreateAnnouncementSchema,
  CreateEventSchema,
  UpdateEventSchema,
  UploadMediaSchema,
} from "@clubroster/shared";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import { resolveAuthActor, type AppEnv } from "../lib/auth-context.js";
import { zodToJsonSchema, type JsonSchema } from "../lib/zod-openapi.js";
import {
  bulkUpsertAdminMembers,
  listAdminMembers,
  restoreAdminMembers,
  softDeleteAdminMembers,
} from "./members/service.js";

const SUPPORTED_PROTOCOL_VERSION = "2025-03-26";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface McpToolDef {
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

let cachedMcpTools: McpToolDef[] | null = null;

function getMcpTools(): McpToolDef[] {
  if (!cachedMcpTools) {
    cachedMcpTools = buildMcpTools();
  }
  return cachedMcpTools;
}

function buildMcpTools(): McpToolDef[] {
  return [
    {
      name: "list_members",
      description:
        "List club members, membership status summary counts, and per-tier breakdowns (tierCounts) (admin only). Returns all matching members by default (no silent truncation) and excludes soft-deleted members unless status='deleted' or includeDeleted=true. Supports optional filtering by q, status, role, and memberTypeSlug (or 'none' for unassigned tier), plus optional limit/offset pagination; if a very large roster ever returns HTTP 503 on Cloudflare Workers Free, retry with smaller limit/offset pages (e.g. limit: 100).",
      inputSchema: {
        type: "object",
        properties: {
          q: { type: "string", description: "Optional search string matching name or email" },
          status: {
            type: "string",
            enum: ["active", "pending", "expired", "canceled", "deleted"],
            description: "Optional status filter (use 'deleted' to list soft-deleted members)",
          },
          role: {
            type: "string",
            enum: ["member", "coach", "admin"],
            description: "Optional role filter",
          },
          memberTypeSlug: {
            type: "string",
            description: "Optional membership tier slug filter (e.g. 'individual', 'one-month-trial', or 'none' for members with no tier)",
          },
          tier: {
            type: "string",
            description: "Alias for memberTypeSlug",
          },
          includeDeleted: {
            type: "boolean",
            description: "Set true to include soft-deleted members alongside active roster members",
          },
          limit: {
            type: "integer",
            minimum: 1,
            description:
              "Optional maximum number of members to return per page. Omit to return all matching members.",
          },
          offset: {
            type: "integer",
            minimum: 0,
            default: 0,
            description: "Optional number of members to skip for pagination",
          },
        },
      },
    },
    {
      name: "upsert_members",
      description:
        "Atomically create or update up to 500 club members idempotently by email (admin only). Runs inside a single atomic database transaction so partial or orphan rows cannot occur; if a large batch ever returns HTTP 503 on Cloudflare Workers Free, retry in smaller sequential batches (e.g. 50-100 members per call) — retries are safe and idempotent. Use canonical camelCase fields defined in inputSchema (email, firstName, lastName, phone, role, status, memberTypeSlug, startsAt, expiresAt, directoryOptIn, emailBounced, customFields, clubRoles, waiverAcceptedAt, waiverVersion). Automatically restores soft-deleted members by default unless restoreDeleted=false.",
      inputSchema: zodToJsonSchema(AdminBulkUpsertMembersBaseSchema),
    },
    {
      name: "delete_members",
      description:
        "Soft-delete one or more club members by userIds and/or emails into the Deleted section (admin only). Members are never permanently deleted and can be restored later via restore_members. Refuses to delete the currently authenticated admin or the last remaining active admin.",
      inputSchema: zodToJsonSchema(AdminSoftDeleteMembersSchema),
    },
    {
      name: "restore_members",
      description:
        "Restore one or more soft-deleted club members from the Deleted section back onto the club roster by userIds and/or emails (admin only).",
      inputSchema: zodToJsonSchema(AdminRestoreMembersSchema),
    },
    {
      name: "list_events",
      description:
        "List club training sessions and events with spot counts, locations, and workout notes (coach/admin).",
      inputSchema: {
        type: "object",
        properties: {
          category: { type: "string", description: "Optional category slug (e.g. swim, bike, run)" },
          includePast: { type: "boolean", description: "Set true to include past sessions" },
          todayOnly: { type: "boolean", description: "Set true to return only today's sessions" },
        },
      },
    },
    {
      name: "create_event",
      description:
        "Create a single club session or a recurring weekly/biweekly/monthly series, optionally including workout notes, attached images, multi-activity options, and posting to Slack (coach/admin).",
      inputSchema: zodToJsonSchema(CreateEventSchema),
    },
    {
      name: "update_event",
      description:
        "Update any field of an existing club event (or recurring series via scope='series'): title, category, location, startsAt, endsAt, capacity, maxWaitlist, visibility, priceCents, guestPriceCents, activities, images, membershipRequired, description, workoutNotes, and optional Slack re-post. Coaches can update description, workoutNotes, and images; admins can update all fields.",
      inputSchema: zodToJsonSchema(
        UpdateEventSchema.extend({
          eventId: z.string().trim().min(1).describe("Target event ID (from list_events)"),
        }),
      ),
    },
    {
      name: "cancel_event",
      description:
        "Cancel an event (or upcoming series with scope='series') while keeping it visible on the calendar with a CANCELED badge, optional cancellation email, Slack alert, and Stripe refunds (coach/admin; refundPaid requires admin).",
      inputSchema: zodToJsonSchema(
        CancelEventSchema.extend({
          eventId: z.string().trim().min(1).describe("Target event ID (from list_events)"),
        }),
      ),
    },
    {
      name: "restore_event",
      description:
        "Restore a canceled event (or future series occurrences with scope='series') back to active on the calendar (coach/admin).",
      inputSchema: {
        type: "object",
        properties: {
          eventId: { type: "string", description: "Target canceled event ID" },
          scope: {
            type: "string",
            enum: ["single", "series"],
            description: "Whether to restore just this occurrence or this and future occurrences in the series",
          },
        },
        required: ["eventId"],
      },
    },
    {
      name: "update_event_workout",
      description:
        "Update a session's workoutNotes and/or description, and optionally post the workout to Slack (coach/admin).",
      inputSchema: {
        type: "object",
        properties: {
          eventId: { type: "string", description: "Target event ID (from list_events)" },
          workoutNotes: { type: "string", description: "Workout details (line breaks and URLs preserved)" },
          description: { type: "string", description: "Optional updated session description" },
          postToSlack: { type: "boolean", description: "Set true to immediately post to Slack after saving" },
          slackTargetId: { type: "string", description: "Optional specific Slack webhook target ID" },
        },
        required: ["eventId"],
      },
    },
    {
      name: "post_event_to_slack",
      description:
        "Post or re-post an existing session and its workout notes to configured Slack channel(s) (coach/admin).",
      inputSchema: {
        type: "object",
        properties: {
          eventId: { type: "string", description: "Target event ID (from list_events)" },
          slackTargetId: { type: "string", description: "Optional specific Slack webhook target ID" },
        },
        required: ["eventId"],
      },
    },
    {
      name: "send_announcement",
      description:
        "Create and send a full-body club email announcement to all active members, expired members, a mailing list, or event attendees (coach/admin).",
      inputSchema: zodToJsonSchema(CreateAnnouncementSchema),
    },
    {
      name: "get_usage",
      description:
        "Inspect monthly email quota usage, delivery health, and database record counts (admin only).",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "list_backups",
      description:
        "List stored club database backups (daily, manual, and pre-restore snapshots) with dates, keys, sizes, and storage provider status (admin only).",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "create_backup",
      description:
        "Create and store a portable compressed JSON backup snapshot of the entire club database right now (admin only).",
      inputSchema: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["manual", "daily"],
            description: "Backup kind (defaults to 'manual')",
          },
        },
      },
    },
    {
      name: "inspect_backup",
      description:
        "Inspect a stored backup's creation timestamp, club metadata, and record counts (members, events, transactions, etc.) before restoring (admin only).",
      inputSchema: {
        type: "object",
        properties: {
          key: { type: "string", description: "Backup key returned by list_backups" },
        },
        required: ["key"],
      },
    },
    {
      name: "restore_backup",
      description:
        "Restore the club database from a stored backup key (from list_backups). Always automatically saves a pre-restore snapshot of the current database first and returns preRestoreBackupKey so you can roll back if needed. Requires confirm: true (admin only).",
      inputSchema: {
        type: "object",
        properties: {
          key: { type: "string", description: "Stored backup key to restore (from list_backups)" },
          confirm: {
            type: "boolean",
            description: "Must be true to execute the restore",
          },
        },
        required: ["key", "confirm"],
      },
    },
    {
      name: "list_media",
      description:
        "List images stored in the club's R2 Media Library with their URLs, tags (events/emails/general), alt text, sizes, and which events reference each image (coach/admin).",
      inputSchema: {
        type: "object",
        properties: {
          tag: {
            type: "string",
            enum: ["events", "emails", "general"],
            description: "Optional tag filter",
          },
          q: { type: "string", description: "Optional search query matching filename or alt text" },
        },
      },
    },
    {
      name: "upload_media",
      description:
        "Upload an image (JPEG, PNG, WebP, or GIF, up to 3 MB, base64-encoded) into the club's R2 Media Library and receive a reusable URL (/api/v1/media/{id}) to attach to events or embed in club emails (coach/admin).",
      inputSchema: zodToJsonSchema(UploadMediaSchema),
    },
    {
      name: "delete_media",
      description:
        "Delete an image from the Media Library by id (admin only). Returns 409 if still attached to events unless force=true is passed (which also detaches it from those events).",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Media asset ID from list_media" },
          force: {
            type: "boolean",
            description: "Set true to delete even if currently attached to events",
          },
        },
        required: ["id"],
      },
    },
  ];
}

function rpcOk(id: string | number | null, result: unknown) {
  return { jsonrpc: "2.0", id, result };
}

function rpcErr(id: string | number | null, code: number, message: string, data?: unknown) {
  return {
    jsonrpc: "2.0",
    id,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

export function registerMcpRoutes(
  app: Hono<AppEnv>,
  deps: { db: Database; config: AppConfig; version: string },
) {
  const { db, config, version } = deps;
  const tools = getMcpTools();
  const baseUrl = config.APP_URL.replace(/\/$/, "");
  const wwwAuthenticateHeader = `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource", scope="mcp:tools"`;

  app.use(
    "/mcp",
    cors({
      origin: (origin) => origin || "*",
      allowMethods: ["POST", "GET", "OPTIONS"],
      allowHeaders: [
        "Content-Type",
        "Accept",
        "Authorization",
        "Mcp-Session-Id",
        "MCP-Protocol-Version",
      ],
      exposeHeaders: ["WWW-Authenticate"],
      credentials: true,
    }),
  );

  // Stateless Streamable HTTP MCP server: GET SSE stream is not offered
  app.get("/mcp", (c) => {
    return c.json(
      {
        error:
          "Use HTTP POST with JSON-RPC 2.0 (Streamable HTTP MCP) authenticated via OAuth 2.1 Bearer token.",
      },
      405,
      { Allow: "POST, OPTIONS" },
    );
  });

  app.post("/mcp", async (c) => {
    const actor = await resolveAuthActor(c, db, config);
    if (!actor) {
      return c.json(
        rpcErr(
          null,
          -32001,
          "Authentication required. Authenticate with OAuth 2.1 (see WWW-Authenticate / /.well-known/oauth-protected-resource).",
        ),
        401,
        { "WWW-Authenticate": wwwAuthenticateHeader },
      );
    }
    if (actor.role !== "admin" && actor.role !== "coach") {
      return c.json(
        rpcErr(null, -32003, "MCP endpoint requires coach or admin role"),
        403,
      );
    }
    const authenticatedActor = actor;

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json(rpcErr(null, -32700, "Parse error: expected valid JSON body"), 400);
    }

    // Forward caller auth headers into internal REST dispatch so RBAC & audit logging match 1:1
    const forwardHeaders: Record<string, string> = {};
    const authHeader = c.req.header("authorization");
    const cookieHeader = c.req.header("cookie");
    if (authHeader) forwardHeaders["authorization"] = authHeader;
    if (cookieHeader) forwardHeaders["cookie"] = cookieHeader;

    async function dispatchRest(
      method: string,
      path: string,
      payload?: unknown,
    ): Promise<{ ok: boolean; status: number; data: unknown }> {
      const headers: Record<string, string> = { ...forwardHeaders };
      let body: string | undefined;
      if (payload !== undefined) {
        headers["content-type"] = "application/json";
        body = JSON.stringify(payload);
      }
      const res = await app.request(path, { method, headers, body });
      const text = await res.text();
      let data: unknown;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text };
      }
      return { ok: res.ok, status: res.status, data };
    }

    async function callTool(
      name: string,
      args: Record<string, unknown>,
    ): Promise<{ content: Array<{ type: "text"; text: string }>; structuredContent?: unknown; isError?: boolean }> {
      let result: { ok: boolean; status: number; data: unknown };

      switch (name) {
        case "list_members": {
          if (authenticatedActor.role !== "admin") {
            result = { ok: false, status: 403, data: { error: "Requires role: admin" } };
            break;
          }
          const data = await listAdminMembers(db, {
            q: typeof args.q === "string" ? args.q : undefined,
            status: typeof args.status === "string" ? args.status : undefined,
            role: typeof args.role === "string" ? args.role : undefined,
            memberTypeSlug:
              typeof args.memberTypeSlug === "string"
                ? args.memberTypeSlug
                : typeof args.tier === "string"
                  ? args.tier
                  : undefined,
            includeDeleted: args.includeDeleted === true,
            limit:
              typeof args.limit === "number" && Number.isFinite(args.limit)
                ? args.limit
                : undefined,
            offset:
              typeof args.offset === "number" && Number.isFinite(args.offset)
                ? args.offset
                : undefined,
          });
          result = { ok: true, status: 200, data };
          break;
        }
        case "upsert_members": {
          if (authenticatedActor.role !== "admin") {
            result = { ok: false, status: 403, data: { error: "Requires role: admin" } };
            break;
          }
          const res = await bulkUpsertAdminMembers(db, authenticatedActor.userId, args);
          result = { ok: res.status >= 200 && res.status < 300, status: res.status, data: res.body };
          break;
        }
        case "delete_members": {
          if (authenticatedActor.role !== "admin") {
            result = { ok: false, status: 403, data: { error: "Requires role: admin" } };
            break;
          }
          const res = await softDeleteAdminMembers(db, authenticatedActor.userId, args);
          result = { ok: res.status >= 200 && res.status < 300, status: res.status, data: res.body };
          break;
        }
        case "restore_members": {
          if (authenticatedActor.role !== "admin") {
            result = { ok: false, status: 403, data: { error: "Requires role: admin" } };
            break;
          }
          const res = await restoreAdminMembers(db, authenticatedActor.userId, args);
          result = { ok: res.status >= 200 && res.status < 300, status: res.status, data: res.body };
          break;
        }
        case "list_events": {
          const qs = new URLSearchParams();
          if (typeof args.category === "string" && args.category.trim()) {
            qs.set("category", args.category.trim());
          }
          if (args.includePast === true) qs.set("includePast", "true");
          if (args.todayOnly === true) qs.set("todayOnly", "true");
          const suffix = qs.toString() ? `?${qs.toString()}` : "";
          result = await dispatchRest("GET", `/api/v1/events${suffix}`);
          break;
        }
        case "create_event": {
          result = await dispatchRest("POST", "/api/v1/events", args);
          break;
        }
        case "update_event": {
          const eventId = typeof args.eventId === "string" ? args.eventId.trim() : "";
          if (!eventId) {
            return {
              content: [{ type: "text", text: JSON.stringify({ error: "eventId is required" }) }],
              isError: true,
            };
          }
          const { eventId: _ignore, ...patchBody } = args;
          result = await dispatchRest(
            "PATCH",
            `/api/v1/events/${encodeURIComponent(eventId)}`,
            patchBody,
          );
          break;
        }
        case "cancel_event": {
          const eventId = typeof args.eventId === "string" ? args.eventId.trim() : "";
          if (!eventId) {
            return {
              content: [{ type: "text", text: JSON.stringify({ error: "eventId is required" }) }],
              isError: true,
            };
          }
          const { eventId: _ignore, ...cancelBody } = args;
          result = await dispatchRest(
            "POST",
            `/api/v1/events/${encodeURIComponent(eventId)}/cancel`,
            cancelBody,
          );
          break;
        }
        case "restore_event": {
          const eventId = typeof args.eventId === "string" ? args.eventId.trim() : "";
          if (!eventId) {
            return {
              content: [{ type: "text", text: JSON.stringify({ error: "eventId is required" }) }],
              isError: true,
            };
          }
          const scope = args.scope === "series" ? "series" : "single";
          result = await dispatchRest(
            "POST",
            `/api/v1/events/${encodeURIComponent(eventId)}/restore`,
            { scope },
          );
          break;
        }
        case "update_event_workout": {
          const eventId = typeof args.eventId === "string" ? args.eventId.trim() : "";
          if (!eventId) {
            return {
              content: [{ type: "text", text: JSON.stringify({ error: "eventId is required" }) }],
              isError: true,
            };
          }
          const { eventId: _ignore, ...patchBody } = args;
          result = await dispatchRest(
            "PATCH",
            `/api/v1/events/${encodeURIComponent(eventId)}`,
            patchBody,
          );
          break;
        }
        case "post_event_to_slack": {
          const eventId = typeof args.eventId === "string" ? args.eventId.trim() : "";
          if (!eventId) {
            return {
              content: [{ type: "text", text: JSON.stringify({ error: "eventId is required" }) }],
              isError: true,
            };
          }
          const body =
            typeof args.slackTargetId === "string" && args.slackTargetId.trim()
              ? { slackTargetId: args.slackTargetId.trim() }
              : {};
          result = await dispatchRest(
            "POST",
            `/api/v1/events/${encodeURIComponent(eventId)}/slack`,
            body,
          );
          break;
        }
        case "send_announcement": {
          result = await dispatchRest("POST", "/api/v1/comms/announcements", args);
          break;
        }
        case "get_usage": {
          result = await dispatchRest("GET", "/api/v1/admin/usage");
          break;
        }
        case "list_backups": {
          result = await dispatchRest("GET", "/api/v1/admin/backups");
          break;
        }
        case "create_backup": {
          const kind = args.kind === "daily" ? "daily" : "manual";
          result = await dispatchRest("POST", "/api/v1/admin/backups", { kind });
          break;
        }
        case "inspect_backup": {
          const key = typeof args.key === "string" ? args.key.trim() : "";
          if (!key) {
            return {
              content: [{ type: "text", text: JSON.stringify({ error: "key is required" }) }],
              isError: true,
            };
          }
          result = await dispatchRest(
            "GET",
            `/api/v1/admin/backups/inspect?key=${encodeURIComponent(key)}`,
          );
          break;
        }
        case "restore_backup": {
          const key = typeof args.key === "string" ? args.key.trim() : "";
          const confirm = args.confirm === true;
          result = await dispatchRest("POST", "/api/v1/admin/restore", { key, confirm });
          break;
        }
        case "list_media": {
          const qs = new URLSearchParams();
          if (typeof args.tag === "string" && args.tag.trim()) qs.set("tag", args.tag.trim());
          if (typeof args.q === "string" && args.q.trim()) qs.set("q", args.q.trim());
          const suffix = qs.toString() ? `?${qs.toString()}` : "";
          result = await dispatchRest("GET", `/api/v1/admin/media${suffix}`);
          break;
        }
        case "upload_media": {
          result = await dispatchRest("POST", "/api/v1/admin/media", args);
          break;
        }
        case "delete_media": {
          const id = typeof args.id === "string" ? args.id.trim() : "";
          if (!id) {
            return {
              content: [{ type: "text", text: JSON.stringify({ error: "id is required" }) }],
              isError: true,
            };
          }
          const suffix = args.force === true ? "?force=true" : "";
          result = await dispatchRest(
            "DELETE",
            `/api/v1/admin/media/${encodeURIComponent(id)}${suffix}`,
          );
          break;
        }
        default:
          return {
            content: [{ type: "text", text: JSON.stringify({ error: `Unknown tool: ${name}` }) }],
            isError: true,
          };
      }

      return {
        content: [{ type: "text", text: JSON.stringify(result.data) }],
        ...(result.data && typeof result.data === "object"
          ? { structuredContent: result.data }
          : {}),
        ...(result.ok ? {} : { isError: true }),
      };
    }

    async function handleSingle(req: JsonRpcRequest): Promise<unknown | null> {
      if (!req || typeof req !== "object" || req.jsonrpc !== "2.0" || typeof req.method !== "string") {
        return rpcErr(req?.id ?? null, -32600, "Invalid JSON-RPC 2.0 request");
      }

      const isNotification = req.id === undefined;
      const id = req.id ?? null;

      if (req.method === "notifications/initialized" || req.method.startsWith("notifications/")) {
        return null;
      }

      if (req.method === "initialize") {
        const requestedVersion =
          typeof req.params?.protocolVersion === "string"
            ? req.params.protocolVersion
            : SUPPORTED_PROTOCOL_VERSION;
        return rpcOk(id, {
          protocolVersion: requestedVersion,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: "clubroster-mcp",
            version,
          },
          instructions: `Connected to ${config.CLUB_NAME} (ClubRoster v${version}). Use tools/list to inspect available club admin and coach tools.`,
        });
      }

      if (req.method === "ping") {
        return rpcOk(id, {});
      }

      if (req.method === "tools/list") {
        return rpcOk(id, { tools });
      }

      if (req.method === "tools/call") {
        const params = req.params ?? {};
        const name = typeof params.name === "string" ? params.name : "";
        const args =
          params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {};
        if (!name) {
          return rpcErr(id, -32602, "Invalid params: tool name is required");
        }
        const toolResult = await callTool(name, args);
        return isNotification ? null : rpcOk(id, toolResult);
      }

      return isNotification ? null : rpcErr(id, -32601, `Method not found: ${req.method}`);
    }

    if (Array.isArray(rawBody)) {
      if (rawBody.length === 0) {
        return c.json(rpcErr(null, -32600, "Invalid Request: empty batch"), 400);
      }
      const responses = (
        await Promise.all(rawBody.map((item) => handleSingle(item as JsonRpcRequest)))
      ).filter((r) => r !== null);
      if (responses.length === 0) {
        return c.body(null, 202);
      }
      return c.json(responses, 200);
    }

    const single = await handleSingle(rawBody as JsonRpcRequest);
    if (single === null) {
      return c.body(null, 202);
    }
    return c.json(single, 200);
  });
}
