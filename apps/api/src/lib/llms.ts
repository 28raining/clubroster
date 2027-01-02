import type { AppConfig } from "../config.js";

export function buildLlmsTxt(config: AppConfig, version: string): string {
  const baseUrl = config.APP_URL.replace(/\/$/, "");
  return `# ${config.CLUB_NAME} — ClubRoster Agent & API Guide

> Self-service guide for AI assistants, MCP clients, and automation scripts connecting to ${config.CLUB_NAME} (ClubRoster v${version}).

## Discovery URLs
- Base URL: ${baseUrl}
- Built-in Streamable HTTP MCP Endpoint (OAuth 2.1): ${baseUrl}/mcp
- OAuth 2.1 Protected Resource Metadata: ${baseUrl}/.well-known/oauth-protected-resource
- OAuth 2.1 Authorization Server Metadata: ${baseUrl}/.well-known/oauth-authorization-server
- OpenAPI 3.1 Spec (full request/response schemas): ${baseUrl}/api/openapi.json
- Interactive API Docs (Swagger UI): ${baseUrl}/api/docs

## Authentication (OAuth 2.1 — No Static API Keys)
ClubRoster uses **OAuth 2.1 with PKCE (S256)** and Dynamic Client Registration (\`POST /oauth/register\`) for remote MCP clients and per-user role scoping (Coaches get coach tools; Admins get full admin tools).

1. **For AI Assistants (Claude, ChatGPT, Cursor, Antigravity):**
   - Point the client to \`${baseUrl}/mcp\`.
   - On unauthenticated requests, \`/mcp\` returns \`401\` with a \`WWW-Authenticate\` header pointing to \`${baseUrl}/.well-known/oauth-protected-resource\`.
   - The client registers dynamically at \`POST /oauth/register\`, opens \`${baseUrl}/oauth/authorize\` so the coach or admin can sign in (Passkey or 6-digit email code) and click **Approve**, and exchanges the code + PKCE \`code_verifier\` at \`POST /oauth/token\` for a short-lived \`Authorization: Bearer <access_token>\` plus rotating \`refresh_token\`.
   - Admins can inspect and revoke connected AI apps anytime in \`${baseUrl}/admin → Settings → AI & MCP\`.

2. **For Headless Scripts / CLI Automation:**
   - Request a 6-digit login code via \`POST ${baseUrl}/api/v1/auth/magic-link\` with \`{ "email": "admin@yourclub.org" }\`.
   - Exchange the 6-digit code via \`POST ${baseUrl}/api/v1/auth/verify-code\` with \`{ "email": "admin@yourclub.org", "code": "123456", "issueBearerToken": true }\` to receive a \`bearerToken\`.
   - Pass \`Authorization: Bearer <token>\` on subsequent REST requests.

## Important: HTTP User-Agent Note (Cloudflare Edge)
If you call this API from a Python script on a Cloudflare-proxied domain or \`.workers.dev\`, Python's default \`urllib\` User-Agent (\`Python-urllib/...\`) can receive **HTTP 403** from Cloudflare's edge firewall.
- Always set an explicit header such as \`User-Agent: ClubRoster-Client/1.0\` (or use \`curl\`, \`requests\`, \`httpx\`, Node \`fetch\`, or the built-in MCP endpoint at \`${baseUrl}/mcp\`).

## Option A: Connect via Built-In MCP Server (Recommended)
Connect any Streamable HTTP MCP client to \`${baseUrl}/mcp\` (OAuth 2.1 automatic discovery).

Available MCP tools (automatically scoped to the signed-in user's role):
- \`list_members\` — List club members, status counts, and per-tier counts (\`tierCounts\`); returns all matching members by default (no silent truncation) with optional \`status\`, \`role\`, \`memberTypeSlug\` (or \`"none"\`), \`includeDeleted\`, and \`limit\`/\`offset\` pagination (use \`status: "deleted"\` for the Deleted section). If a very large roster ever returns HTTP 503 on Cloudflare Workers Free, retry with smaller \`limit\`/\`offset\` pages (admin)
- \`upsert_members\` — Atomically bulk upsert up to 500 members by email in a single transaction using canonical camelCase fields (\`startsAt\`, \`clubRoles\`, etc.; auto-restores soft-deleted emails unless \`restoreDeleted: false\`). Safe to retry in smaller batches (e.g. 50-100) if HTTP 503 ever occurs on Workers Free (admin)
- \`delete_members\` — Soft-delete member(s) by \`userIds\` and/or \`emails\` into the Deleted section (protects active admin & last admin; never permanently deletes) (admin)
- \`restore_members\` — Restore soft-deleted member(s) from the Deleted section by \`userIds\` and/or \`emails\` (admin)
- \`list_events\` — List upcoming (or past) club sessions and workouts (coach/admin)
- \`create_event\` — Create a single session or recurring weekly/biweekly/monthly series with optional multi-activity options (including per-activity start/end time & membership gating), images from the Media Library, visibility, capacity/waitlist, guest pricing, and Slack post (coach/admin)
- \`update_event\` — Edit any event field (title, time, location, description, workoutNotes, capacity, maxWaitlist, visibility, pricing, per-activity options, images, Slack auto-post) on a single event or upcoming series (coach/admin)
- \`cancel_event\` — Cancel an event (or series) while keeping it visible on the calendar with optional reason, attendee email notice, Slack post, and Stripe refunds (coach/admin)
- \`restore_event\` — Restore a canceled event back to active status (coach/admin)
- \`update_event_workout\` — Quick shortcut to update workout notes or description on a session, with optional Slack post (coach/admin)
- \`post_event_to_slack\` — Post or re-post a session & workout to configured Slack channel(s) (coach/admin)
- \`list_media\` — List uploaded club Media Library images (route maps, flyers, photos) with tags, URLs, and event usage counts (coach/admin)
- \`upload_media\` — Upload a JPEG, PNG, WebP, or GIF image (<= 3 MB, base64) to the Media Library and get back its permanent public URL to attach to events or embed in emails (coach/admin)
- \`delete_media\` — Delete an image from the Media Library (guards against in-use event images unless \`force: true\`) (admin)
- \`send_announcement\` — Send a club email announcement to active members, expired members, a mailing list, or event attendees (coach/admin)
- \`get_usage\` — Inspect monthly email quota, delivery health, and database counts (admin)
- \`list_backups\` — List stored portable club backups (daily, manual, and pre-restore snapshots) with dates, keys, and sizes (admin)
- \`create_backup\` — Save a fresh compressed portable JSON backup of the entire club database right now (admin)
- \`inspect_backup\` — Preview a stored backup's creation date and record counts before restoring (admin)
- \`restore_backup\` — Restore a stored backup by \`key\` with \`confirm: true\`; always saves a \`pre-restore\` snapshot of the current database first and returns \`preRestoreBackupKey\` so you can undo anytime (admin)

## Option B: Key REST API Workflows
Inspect \`${baseUrl}/api/openapi.json\` for exact field types, enums, and required flags.

### 1. Bulk CSV Member Import & Soft-Delete/Restore (Recommended for Migrations)
\`POST ${baseUrl}/api/v1/admin/members/bulk\` (up to 500 rows per request, executed atomically in a single transaction, idempotent by \`email\`)
- Accepts \`{ "members": [...], "restoreDeleted"?: boolean }\` or a top-level JSON array \`[...]\`.
- If a very large batch ever receives HTTP \`503\` on Cloudflare Workers Free, retry in smaller sequential batches (e.g. 50-100 rows per call) — every call is atomic and idempotent by \`email\`, so retries never create duplicates or orphan rows.
- Accepts canonical camelCase (\`email\`, \`firstName\`, \`lastName\`, \`phone\`, \`role\`, \`status\`, \`memberTypeSlug\`, \`startsAt\`, \`expiresAt\`, \`directoryOptIn\`, \`emailBounced\`, \`customFields\`, \`clubRoles\`, \`waiverAcceptedAt\`, \`waiverVersion\`) **and** snake_case columns exported by \`GET /api/v1/admin/export/members?format=csv\` (\`first_name\`, \`last_name\`, \`membership_status\`, \`member_type_slug\`, \`starts_at\`, \`expires_at\`, \`directory_opt_in\`, \`email_bounced\`, \`club_roles\`, \`custom_fields_json\`).
- Empty strings (\`""\`) for optional fields like \`phone\` or \`expiresAt\` are automatically coerced to \`null\`. \`YYYY-MM-DD\` dates are accepted.
- Soft-delete members into the Deleted section via \`POST ${baseUrl}/api/v1/admin/members/delete\` and restore them via \`POST ${baseUrl}/api/v1/admin/members/restore\` (both accept \`{ "userIds": [...], "emails": [...] }\`).
- Single-member idempotent upsert is also available at \`POST ${baseUrl}/api/v1/admin/members\`.

Example:
\`\`\`bash
curl -X POST "${baseUrl}/api/v1/admin/members/bulk" \\
  -H "Authorization: Bearer YOUR_BEARER_TOKEN" \\
  -H "Content-Type: application/json" \\
  -H "User-Agent: ClubRoster-Client/1.0" \\
  -d '{
    "members": [
      {
        "email": "athlete@example.com",
        "firstName": "Alex",
        "lastName": "Rivera",
        "status": "active",
        "expiresAt": "2027-12-31",
        "waiverAcceptedAt": "2026-01-15T12:00:00Z",
        "customFields": { "usatNumber": "123456" }
      }
    ]
  }'
\`\`\`

### 2. Export Members (CSV or JSON)
- \`GET ${baseUrl}/api/v1/admin/export/members?format=csv\`
- \`GET ${baseUrl}/api/v1/admin/export/members?format=json\`

### 3. Create an Event or Recurring Series
\`POST ${baseUrl}/api/v1/events\`
\`\`\`json
{
  "title": "Tuesday Track Night",
  "category": "run",
  "location": "Foothill Track",
  "startsAt": "2026-12-15T01:30:00Z",
  "endsAt": "2026-12-15T02:30:00Z",
  "description": "All paces welcome.",
  "workoutNotes": "Warmup: 2mi easy\\nMain Set: 6x800m @ 5K pace",
  "recurrence": { "frequency": "weekly", "count": 8 },
  "postToSlack": true
}
\`\`\`

### 4. Update Workout Notes & Post to Slack
- \`PATCH ${baseUrl}/api/v1/events/{id}\` with \`{ "workoutNotes": "...", "postToSlack": true }\`
- \`POST ${baseUrl}/api/v1/events/{id}/slack\` with \`{}\` (or \`{ "slackTargetId": "..." }\`)

### 5. Send Club Announcements & Check Usage
- \`POST ${baseUrl}/api/v1/comms/announcements\` with \`{ "subject": "...", "bodyMarkdown": "...", "audienceType": "all_active" }\`
- \`GET ${baseUrl}/api/v1/admin/usage\`
`;
}
