# AGENTS.md — Instructions for AI Coding Agents Working with ClubRoster

## Repository Architecture
- `apps/api`: Modular **Hono** + TypeScript + **Drizzle ORM (SQLite / Cloudflare D1)** + Web Crypto REST API (`/api/v1/{auth,members,events,billing,comms}`) with OpenAPI 3.1 at `/api/openapi.json`.
  - `apps/api/src/worker.ts`: Cloudflare Workers + D1 + Workers Static Assets entrypoint (supports $0/mo Free Demo Club and $5/mo production clubs).
  - `apps/api/src/server.ts`: Node.js / Docker / Google Cloud / VM entrypoint using `@hono/node-server` + `@libsql/client` local SQLite.
- `apps/console`: Built-in React + Vite SPA for `/coach` (mobile poolside check-in & walk-up add) and `/admin` (board control panel).
- `packages/sdk`: Zero-dependency browser client & Web Components bundled to `/sdk/clubroster.js`.
- `packages/shared`: Shared Zod schemas & TypeScript contracts.
- `examples/demo-club`: **The Demo Club** — strictly decoupled static HTML + CSS site demonstrating how any club builds its own frontend.
- `wrangler.jsonc` & `scripts/prepare-cf-assets.mjs`: Cloudflare Workers + D1 deployment config and static asset bundler.
- `deploy/`: Optional single-VM Docker Compose (Caddy + API/SQLite + nightly AES-256 encrypted backup sidecar) & shell scripts.
- `docs/`: Deployment & setup guide (`SETUP_GUIDE.md`) and custom HTML guidelines (`HTML_GUIDELINES.md`).

## Rules When Building a Custom Club Site
1. Keep the club's website pure static HTML/CSS/images with `<script src="/sdk/clubroster.js" defer></script>`.
2. Do **not** import internal backend files from `apps/api`; communicate solely through `<cr-*>` Web Components or `/api/v1/*`.
3. Customize appearance via `--cr-*` CSS variables rather than modifying `packages/sdk`.
4. Link coaches to `/coach` and board admins to `/admin`.

## Rules When Migrating Data from a Previous Platform
1. Never add a one-off CSV importer to ClubRoster core.
2. Connect your AI assistant via OAuth 2.1 MCP (`https://yourclub.org/mcp` — see `/admin → Settings → AI & MCP`), or obtain a Bearer JWT via `POST /api/v1/auth/magic-link` + `POST /api/v1/auth/verify-code` (`issueBearerToken: true`).
3. Call `POST /api/v1/admin/members/bulk` (up to 500 members per call) or `POST /api/v1/admin/members` with `Authorization: Bearer <token>`. Both endpoints are idempotent by `email`, accept camelCase or snake_case CSV columns, coerce `""` to `null`, and accept `status`, `expiresAt`, `role`, `customFields` (JSONB/JSON), and `waiverAcceptedAt`.

## Rules for Keeping Documentation in Sync
1. Keep `README.md` plain-English and accessible to a non-technical club president (avoid raw HTML tags like `<cr-auth>` and infrastructure jargon outside the bottom developer section).
2. Whenever you add or change a `<cr-*>` Web Component, API endpoint, environment variable, or board/coach workflow, update the matching guide in `docs/` (`HTML_GUIDELINES.md`, `SETUP_GUIDE.md`, `BOARD_GUIDE.md`, `COACH_GUIDE.md`) and `apps/api/src/lib/openapi.ts` in the same commit.
