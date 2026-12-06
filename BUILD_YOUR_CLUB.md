# Build Your Club Website with ClubRoster (AI Agent Guide)

Give this file to **Claude Code**, **Codex**, or **Antigravity** to design, build, test, and deploy your club's entire website on top of ClubRoster.

> **Suggested starting prompt:**
> *"Read `BUILD_YOUR_CLUB.md` and `examples/demo-club/` and guide me step-by-step to build and deploy a website for my club."*

---

## Step 1: Interview the Club Organizer

Before writing any HTML or CSS, ask the organizer these concise questions (all at once so it's fast):

1. **Club identity**: Club name, short abbreviation (e.g., `TDC`), primary sport(s) or activity, city/region, and domain name (if they have one).
2. **Look & feel**: Brand colors (primary accent, dark/light vibe), logo/photos (if available), and any existing website URL to draw inspiration or copy text from.
3. **Pages needed**: Which public pages do they want? (Common set: Home, About, Training/Event Calendar, Join / Membership, Members Area, Sponsors/Partners, Contact Us.)
4. **Membership tiers & pricing**: Tier names, annual/monthly price, and any custom profile fields to collect (e.g., emergency contact, league/federation ID, jersey size).
5. **Sample schedule**: A few recurring weekly workouts or upcoming events (title, category, location, free vs. paid) to verify the calendar.
6. **Existing members**: Do they have an exported member CSV from a previous platform to migrate later?
7. **Hosting preference**: **Cloudflare Workers + D1** (recommended: $5/mo Cloudflare Workers Paid + Stripe, zero Linux server) or **Docker on a VM** (Google Cloud, Hetzner, etc.).

---

## Step 2: Build the Club's Static Website (Keep It Decoupled)

Create a **separate directory or Git repo** for the club's static site (for example, `../myclub-website/`) — **never fork or modify ClubRoster's backend or SDK** so the club can always pull ClubRoster updates cleanly.

### Non-Negotiable Architecture Rules
1. Keep the club's website **pure static HTML, CSS, and images** (no bundler required).
2. Include `<script src="/sdk/clubroster.js" defer></script>` in the `<head>` of every HTML page.
3. Communicate with ClubRoster **only** through the drop-in `<cr-*>` components (or `/api/v1/*`). Never import files from `apps/api`.
4. Match the club's brand by overriding `--cr-*` CSS custom properties in `styles.css` rather than editing `packages/sdk`.
5. Link coaches/captains to `/coach` and board administrators to `/admin` (also surfaced automatically inside `<cr-auth>` once signed in).

### Drop-in Components Reference

Use `examples/demo-club/` as a complete working template. Drop these tags directly into your HTML pages:

| Component | HTML Tag | Where to Place It | Optional Attributes |
| :--- | :--- | :--- | :--- |
| **Member Sign-In** | `<cr-auth></cr-auth>` | Top navigation bar on every page | — |
| **Training & Event Calendar** | `<cr-calendar></cr-calendar>` | Calendar page (and homepage preview) | `category="swim"`, `limit="3"`, `filters="false"`, `grid="false"` |
| **Membership Sign-Up** | `<cr-join></cr-join>` | Join / Renew page | — |
| **Club Announcements** | `<cr-announcements></cr-announcements>` | Homepage or News page | `limit="5"` |
| **Contact Form** | `<cr-contact></cr-contact>` | Contact Us page | — |
| **Member Profile** | `<cr-member-profile></cr-member-profile>` | Members Area page | — |
| **Member Directory** | `<cr-directory></cr-directory>` | Members Area page | — |

### Theme Customization (`styles.css`)

Override any of these CSS variables in `:root` to match the club's colors and typography:

```css
:root {
  --cr-accent: #0284c7;      /* Primary buttons & active highlights */
  --cr-text: #0f172a;        /* Main body text */
  --cr-muted: #64748b;       /* Secondary labels & metadata */
  --cr-surface: #ffffff;     /* Card background */
  --cr-border: #e2e8f0;      /* Card & input borders */
  --cr-radius: 12px;         /* Border radius */
  --cr-font: system-ui, -apple-system, sans-serif;
}
```

### Privacy Built In
ClubRoster automatically protects member privacy when visitors are signed out:
- `<cr-calendar>` redacts session times (`When`), locations (`Where`), roster counts, and the monthly grid until a member signs in.
- `<cr-announcements>` shows announcement titles publicly but hides full message bodies until signed in.
- `<cr-directory>` and `<cr-member-profile>` require an authenticated member session.

---

## Step 3: Preview Your Club Site Locally

Point ClubRoster at the new club site folder and preview it locally:

```bash
# Option 1: With Docker (mount your club folder over /app/examples/demo-club)
CLUB_SITE_DIR=../myclub-website docker compose up

# Option 2: With pnpm (no Docker required — uses local SQLite)
STATIC_SITE_DIR=../myclub-website CLUB_NAME="My Club Name" pnpm dev:api
```

Verify the full flow before deploying:
- [ ] Homepage, About, Calendar, Join, Contact, and Members pages render cleanly on desktop and mobile.
- [ ] Signed-out visitors see redacted event times/locations and announcement bodies.
- [ ] Signing in via `/dev-inbox` reveals full calendar details, lets active members register/unregister, and opens the mock checkout flow for paid sessions.
- [ ] `/coach` shows the mobile check-in & walk-up deck; `/admin` loads the board control panel.

---

## Step 4: Deploy to Production

Follow `docs/SETUP_GUIDE.md` for full setup details:

### Option A: Cloudflare Workers + D1 (Recommended — 2 Accounts: Cloudflare $5/mo + Stripe)
1. **Use a unique Worker name & D1 database** (never reuse `clubroster-demo` or its `database_id` from the template!):
   - Create a fresh D1 database: `npx wrangler d1 create myclub-db`
   - Create a club-specific Wrangler config (e.g. `wrangler.myclub.jsonc` or edit `"name"`, `"database_name"`, and `"database_id"` in `wrangler.jsonc`).
2. Apply migrations: `npx wrangler d1 migrations apply myclub-db --remote -c wrangler.myclub.jsonc`.
3. Configure your club's variables (`CLUB_NAME`, `CLUB_SHORT_NAME`, `CLUB_DOMAIN`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `EMAIL_PROVIDER: "cloudflare"`, `DEMO_MODE: "false"`, `ENABLE_DEV_INBOX: "false"`, `AUTO_SEED: "false"`), remove the demo midnight reset `"triggers"` cron, and enable the `"send_email"` binding.
4. Store production secrets:
   ```bash
   npx wrangler secret put SESSION_SECRET -c wrangler.myclub.jsonc
   npx wrangler secret put JWT_SECRET -c wrangler.myclub.jsonc
   npx wrangler secret put STRIPE_SECRET_KEY -c wrangler.myclub.jsonc
   npx wrangler secret put STRIPE_WEBHOOK_SECRET -c wrangler.myclub.jsonc
   ```
5. Build with your custom site and deploy:
   ```bash
   CLUB_SITE_DIR=../myclub-website pnpm build:cf
   npx wrangler deploy -c wrangler.myclub.jsonc
   ```
6. Attach your club's custom domain in the Cloudflare Dashboard, seed your club's membership tiers & mailing lists in D1, and create your first Board Admin user (see `docs/SETUP_GUIDE.md`).

### Option B: Self-Hosted Docker (Google Cloud, Hetzner, or Any Linux VM)
Use `deploy/docker-compose.yml` (single SQLite container + Caddy auto-HTTPS + nightly AES-256 encrypted backups to Cloudflare R2) with `CLUB_SITE_DIR=/path/to/myclub-website` in `.env`.

---

## Step 5: Migrate Existing Members (Optional)

If the club is moving from another platform and has a member CSV export:
1. Sign in to `/admin → API Keys` and generate a temporary Admin API key (`cr_live_...`).
2. Read the OpenAPI schema at `/api/openapi.json` — specifically `POST /api/v1/admin/members` (idempotent by `email`).
3. Write a small one-off Node or Python script to parse the club's CSV and `POST` each member (`email`, `firstName`, `lastName`, `status`, `expiresAt`, `role`, `customFields`, `waiverAcceptedAt`) using header `X-API-Key: cr_live_...`.
4. Verify the roster in `/admin` and revoke the temporary API key.
