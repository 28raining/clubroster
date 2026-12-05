# ClubRoster

**Open-source, self-hosted club management for the modern agent era.**

ClubRoster gives your club a complete backend, drop-in Web Components, and built-in Coach & Admin consoles — while your club owns 100% of its public website, branding, and member data. Deploy **serverless on Cloudflare Workers + D1** (no Linux VM to manage) or **self-host anywhere via Docker** (Google Cloud, Hetzner, or your own server) in a single lightweight SQLite container.

## What's Included

**You write and own all public web pages.** Your club's site stays plain static HTML and CSS (built by hand or generated with AI coding agents), styled however you want. Just include `<script src="/sdk/clubroster.js" defer></script>` and drop in the components below. A complete static reference site (`examples/demo-club/`) is included so you can see how everything connects.

### Drop-in Web Components (`/sdk/clubroster.js`, zero dependencies)
- **`<cr-auth>`** — Navbar sign-in button, passwordless login modal (magic link + 6-digit code), active/expired status badge, and role links.
- **`<cr-calendar>`** — Interactive workout & event calendar with multi-select sport filters (`swim`, `bike`, `run`, `clinic`), `All Events / My Registered` toggle, navigable monthly calendar grid, free & paid registration, waitlists, and automatic logged-out privacy redaction (hides times, locations, and rosters until signed in).
- **`<cr-join>`** — Membership tier picker, liability waiver acceptance, and Stripe Checkout onboarding.
- **`<cr-announcements>`** — Club announcement archive (titles public; full message bodies shown to signed-in members).
- **`<cr-contact>`** — Contact Us form that delivers inquiries straight to your club's board email.
- **`<cr-member-profile>`** — Self-service member profile editor, membership status, and Stripe Billing Portal link.
- **`<cr-directory>`** — Searchable member directory for signed-in members.

### Built-in Applications
- **Coach Deck (`/coach`)** — Mobile-first poolside/fieldside roster for checking athletes in and adding walk-up members or guests in two taps (with optional guest email/waiver and an admin toggle to enable/disable check-in controls).
- **Board Admin Console (`/admin`)** — Manage members, membership tiers, sessions & capacity, full-body announcements, mailing lists, site settings, and Admin API keys.

### Backend & Operations
- **Runs Everywhere (Hono + Drizzle SQLite/D1)**: One Web-Standard TypeScript codebase runs natively on **Cloudflare Workers + D1** *and* **Node.js / Docker** (Google Cloud, Hetzner, local) with zero separate database server to manage.
- **Passwordless Auth**: Email magic links + 6-digit one-time codes, 90-day sliding session cookies, and Bearer JWTs for future native mobile apps.
- **Membership-Gated Sessions**: Free instant registration, paid Stripe Checkout sessions (with built-in interactive mock checkout in local/demo mode), and automatic waitlist promotion.
- **Full-Body Announcement Emails**: Renders the complete Markdown/HTML message directly inside the email (no truncated links), with 1-click list unsubscribes and bounce handling.
- **OpenAPI 3.1 + Agent-Ready Admin API**: Full OpenAPI spec (`/api/openapi.json`, `/api/docs`) and `X-API-Key` endpoints (including idempotent member upsert) so AI agents can migrate member rosters or automate club tasks.

## Quick Local Start (Docker)

Requires only **Docker** (Docker Desktop or Docker Engine). No Node.js or external database install required:

```bash
git clone https://github.com/28raining/clubroster.git
cd clubroster
docker compose up
```

Once the server prints `ClubRoster API listening on http://0.0.0.0:3000`, open:

| URL | What You'll See |
| :--- | :--- |
| http://localhost:3000 | **The Demo Club** — sample static club homepage with quick-login demo accounts |
| http://localhost:3000/calendar.html | **Training Calendar** — multi-select filters, free & paid registration (with interactive mock checkout), monthly grid |
| http://localhost:3000/coach | **Coach Deck** — mobile check-in & walk-up athlete add |
| http://localhost:3000/admin | **Board Admin Console** — members, events, announcements, site settings, API keys |
| http://localhost:3000/dev-inbox | **Local Email Inbox** — view magic links, 6-digit login codes, and confirmation emails |
| http://localhost:3000/api/docs | **OpenAPI 3.1 Reference** — interactive REST API explorer |

**Seeded Demo Accounts** (sign in via magic link or 6-digit code in http://localhost:3000/dev-inbox):
- **Board Admin**: `admin@thedemoclub.org`
- **Head Swim Coach**: `coach@thedemoclub.org`
- **Active Athlete**: `maya.chen@example.com`
- **Expired Athlete**: `owen.kim@example.com` (demonstrates membership gating)

## External Services Needed for Production

To run ClubRoster for a real club with zero Linux server maintenance, you only need **2 external accounts** (typical total cost: **$5/month** plus standard card processing fees):

| Category | Recommended Service | Used For |
| :--- | :--- | :--- |
| **Hosting, DB, DNS & Email** | **Cloudflare** (Workers Paid, $5/mo) | Serverless app + static club site hosting, global HTTPS, D1 SQLite database, R2 backups, and **Cloudflare Email Sending** (3,000 emails/mo included, no daily cap) |
| **Payments** | **Stripe** | Annual/monthly memberships, paid sessions/clinics, promo codes, receipts, and self-serve billing portal |

> **Free Live Demo Hosting ($0/mo):** Hosting **The Demo Club** on Cloudflare Workers Free + D1 Free requires no paid plan and no Stripe account — `wrangler.jsonc` ships preconfigured with `DEMO_MODE=true`, D1-backed `/dev-inbox`, and interactive mock checkout.
>
> **Prefer a traditional VM (Google Cloud, Hetzner, or your own server)?** ClubRoster also runs in a single lightweight Docker container + SQLite (~100 MB RAM) using `deploy/docker-compose.yml` with Caddy auto-HTTPS and AES-256 encrypted backups.

## Documentation
- **[Self-Hosting & Deployment Guide](docs/SETUP_GUIDE.md)** — Deploying to Cloudflare Workers + D1 (free demo & $5/mo production) or Docker on Google Cloud / any Linux VM, plus Stripe setup and LLM-driven member migration.
- **[Custom HTML Guidelines](docs/HTML_GUIDELINES.md)** — Building your club's own static HTML site with `<cr-*>` Web Components and `--cr-*` CSS variables.
- **[AGENTS.md](AGENTS.md)** — Drop-in context for AI coding agents working on your club site or data migration.

## License
MIT
