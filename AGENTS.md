# AGENTS.md — Instructions for AI Coding Agents Working with ClubRoster

## Repository Architecture
- `apps/api`: Modular Fastify + TypeScript + Drizzle ORM + PostgreSQL 16 REST API (`/api/v1/{auth,members,events,billing,comms}`) with OpenAPI 3.1 at `/api/openapi.json`.
- `apps/console`: Built-in React + Vite SPA for `/coach` (mobile poolside check-in & walk-up add) and `/admin` (board control panel).
- `packages/sdk`: Zero-dependency browser client & Web Components bundled to `/sdk/clubroster.js`.
- `packages/shared`: Shared Zod schemas & TypeScript contracts.
- `examples/demo-club`: **The Demo Club** — strictly decoupled static HTML + CSS site demonstrating how any club builds its own frontend.
- `deploy/`: Single-VM Docker Compose (Caddy + API + Postgres + nightly encrypted backup sidecar) & shell scripts.
- `docs/`: Self-hosting guide (`SETUP_GUIDE.md`) and custom HTML guidelines (`HTML_GUIDELINES.md`).

## Rules When Building a Custom Club Site
1. Keep the club's website pure static HTML/CSS/images with `<script src="/sdk/clubroster.js" defer></script>`.
2. Do **not** import internal backend files from `apps/api`; communicate solely through `<cr-*>` Web Components or `/api/v1/*`.
3. Customize appearance via `--cr-*` CSS variables rather than modifying `packages/sdk`.
4. Link coaches to `/coach` and board admins to `/admin`.

## Rules When Migrating Data (e.g., from ClubExpress)
1. Never add a one-off CSV importer to ClubRoster core.
2. Generate an Admin API key in `/admin → API Keys`.
3. Write a small script that reads the exported CSV and calls `POST /api/v1/admin/members` with `X-API-Key: cr_live_...`. That endpoint is idempotent by `email` and accepts `status`, `expiresAt`, `role`, `customFields` (JSONB), and `waiverAcceptedAt`.
