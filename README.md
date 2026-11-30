# ClubRoster

**Minimal, free, open-source, self-hosted club management for the modern agent era.**

ClubRoster replaces bloated legacy club platforms (like ClubExpress) with a clean self-hosted API, built-in Admin & mobile Coach console, and drop-in Web Components — so clubs can build fast, modern HTML websites (by hand or with AI agents) on a single \$10/month cloud VM.

## Why ClubRoster?
- **1-Click Swim & Workout Registration**: Passwordless magic-link login with 90-day sessions means athletes tap **Register** once — instant confirmation for free sessions, seamless Stripe Checkout for paid sessions.
- **Poolside Coach Deck (`/coach`)**: Mobile-first roster where coaches check athletes in and add walk-up members or guests mid-session in two taps.
- **Full-Body Announcement Emails**: Announcements render the entire Markdown/HTML body directly inside the email (no "click to view on website" truncation), with 1-click list unsubscribes and bounce handling.
- **Self-Hosted & Zero Lock-In**: Runs via Docker Compose (Caddy auto-HTTPS + Fastify API + PostgreSQL 16 + automated encrypted S3/R2/B2 backups) with full JSON/CSV data export.
- **OpenAPI 3.1 First**: Ready for AI coding agents, scripted migrations (no bloated CSV importer needed), and future native iOS/Android apps.

## Quick Local Start (The Demo Club)

```bash
# 1. Start PostgreSQL 16 & Mailpit (local email inbox at http://localhost:8025)
pnpm dev:infra

# 2. Install dependencies, build SDK + Console, migrate & seed The Demo Club
pnpm install
cp .env.example .env
pnpm build
pnpm db:migrate
pnpm db:seed

# 3. Run the API (serves The Demo Club at http://localhost:3000, /coach, /admin, /api/docs)
pnpm dev:api
```

**Seeded Demo Accounts** (sign in via magic link / 6-digit code in Mailpit at `http://localhost:8025`):
- **Board Admin**: `admin@thedemoclub.org` (`/admin` & `/coach`)
- **Head Swim Coach**: `coach@thedemoclub.org` (`/coach`)
- **Active Athlete**: `maya.chen@example.com` (`/calendar.html` & `/members.html`)
- **Expired Athlete**: `owen.kim@example.com` (demonstrates membership gating)

## Documentation
- **[Self-Hosting & New Club Setup Guide](docs/SETUP_GUIDE.md)** — VM provisioning, SSH, DNS, Stripe, Resend/Postmark/SES, automated encrypted backups, and LLM-driven migration from ClubExpress.
- **[Custom HTML Guidelines](docs/HTML_GUIDELINES.md)** — Building your club's own static HTML site with `<cr-*>` Web Components.
- **[AGENTS.md](AGENTS.md)** — Drop-in context for AI coding agents.

## License
MIT
