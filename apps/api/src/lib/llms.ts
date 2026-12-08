import type { AppConfig } from "../config.js";

export function buildLlmsTxt(config: AppConfig, version: string): string {
  const baseUrl = config.APP_URL.replace(/\/$/, "");
  return `# ${config.CLUB_NAME} — ClubRoster Agent & API Guide

> Self-service guide for AI assistants, MCP clients, and automation scripts connecting to ${config.CLUB_NAME} (ClubRoster v${version}).

## Discovery URLs
- Base URL: ${baseUrl}
- OpenAPI 3.1 Spec (full request/response schemas): ${baseUrl}/api/openapi.json
- Interactive API Docs (Swagger UI): ${baseUrl}/api/docs
- Built-in Streamable HTTP MCP Endpoint: ${baseUrl}/mcp

## Authentication
Generate an Admin API key in ${baseUrl}/admin → API Keys (format: \`cr_live_...\`).
Pass it using either header:
- \`X-API-Key: cr_live_...\`
- \`Authorization: Bearer cr_live_...\`

(Coaches and members can also authenticate with a Bearer JWT from \`POST /api/v1/auth/verify-code\` or browser session cookie \`cr_session\`.)

## Important: HTTP User-Agent Note (Cloudflare Edge)
If you call this API from a Python script on a Cloudflare-proxied domain or \`.workers.dev\`, Python's default \`urllib\` User-Agent (\`Python-urllib/...\`) can receive **HTTP 403** from Cloudflare's edge firewall.
- Always set an explicit header such as \`User-Agent: ClubRoster-Client/1.0\` (or use \`curl\`, \`requests\`, \`httpx\`, Node \`fetch\`, or the built-in MCP endpoint at \`${baseUrl}/mcp\`).

## Option A: Connect via Built-In MCP Server (No Scripts Needed)
Connect any Streamable HTTP MCP client (Claude, ChatGPT, Antigravity, Cursor) to:
- URL: \`${baseUrl}/mcp\`
- Header: \`X-API-Key: cr_live_...\` (or \`Authorization: Bearer cr_live_...\`)
- Protocol: JSON-RPC 2.0 over HTTP POST (\`initialize\`, \`tools/list\`, \`tools/call\`)

Available MCP tools:
- \`list_members\` — List club members and membership status counts (admin)
- \`upsert_members\` — Bulk idempotent upsert of up to 500 members by email; accepts camelCase or CSV snake_case (admin)
- \`list_events\` — List upcoming (or past) club sessions and workouts (coach/admin)
- \`create_event\` — Create a single session or recurring weekly/biweekly/monthly series, with optional Slack post (coach/admin)
- \`update_event_workout\` — Update workout notes or description on a session, with optional Slack post (coach/admin)
- \`post_event_to_slack\` — Post or re-post a session & workout to configured Slack channel(s) (coach/admin)
- \`send_announcement\` — Send a club email announcement to active members, expired members, a mailing list, or event attendees (coach/admin)
- \`get_usage\` — Inspect monthly email quota, delivery health, and database counts (admin)

## Option B: Key REST API Workflows
Inspect \`${baseUrl}/api/openapi.json\` for exact field types, enums, and required flags.

### 1. Bulk CSV Member Import (Recommended for Migrations)
\`POST ${baseUrl}/api/v1/admin/members/bulk\` (up to 500 rows per request, idempotent by \`email\`)
- Accepts \`{ "members": [...] }\` or a top-level JSON array \`[...]\`.
- Accepts canonical camelCase (\`email\`, \`firstName\`, \`lastName\`, \`phone\`, \`role\`, \`status\`, \`memberTypeSlug\`, \`expiresAt\`, \`directoryOptIn\`, \`emailBounced\`, \`customFields\`, \`waiverAcceptedAt\`, \`waiverVersion\`) **and** snake_case columns exported by \`GET /api/v1/admin/export/members?format=csv\` (\`first_name\`, \`last_name\`, \`membership_status\`, \`expires_at\`, \`directory_opt_in\`, \`email_bounced\`, \`custom_fields_json\`).
- Empty strings (\`""\`) for optional fields like \`phone\` or \`expiresAt\` are automatically coerced to \`null\`. \`YYYY-MM-DD\` dates are accepted.
- Single-member idempotent upsert is also available at \`POST ${baseUrl}/api/v1/admin/members\`.

Example:
\`\`\`bash
curl -X POST "${baseUrl}/api/v1/admin/members/bulk" \\
  -H "X-API-Key: cr_live_YOUR_KEY" \\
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
