# ClubRoster

**Open-source, self-hosted club management for the modern agent era.**

ClubRoster gives your club a complete backend, drop-in Web Components, and built-in Coach & Admin consoles — while your club owns 100% of its public website, branding, and member data on a single low-cost cloud VM.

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
- **Passwordless Auth**: Email magic links + 6-digit one-time codes, 90-day sliding session cookies, and Bearer JWTs for future native mobile apps.
- **Membership-Gated Sessions**: Free instant registration, paid Stripe Checkout sessions (with built-in mock checkout in local dev), and automatic waitlist promotion.
- **Full-Body Announcement Emails**: Renders the complete Markdown/HTML message directly inside the email (no truncated links), with 1-click list unsubscribes and bounce handling.
- **OpenAPI 3.1 + Agent-Ready Admin API**: Full OpenAPI spec (`/api/openapi.json`, `/api/docs`) and `X-API-Key` endpoints (including idempotent member upsert) so AI agents can migrate member rosters or automate club tasks.
- **Production Deployment Stack**: Docker Compose with Caddy automatic HTTPS and nightly AES-256 encrypted PostgreSQL backups.

## Quick Local Start (Docker)

Requires **Docker** (Docker Desktop or Docker Engine). No Node.js or PostgreSQL install required:

```bash
git clone https://github.com/28raining/clubroster.git
cd clubroster
docker compose up
```

Once the server prints `ClubRoster API listening on http://0.0.0.0:3000`, open:

| URL | What You'll See |
| :--- | :--- |
| http://localhost:3000 | **The Demo Club** — sample static club homepage with quick-login demo accounts |
| http://localhost:3000/calendar.html | **Training Calendar** — multi-select filters, free & paid registration (with local mock checkout), monthly grid |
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

To self-host ClubRoster for a real club, sign up for these four services (typical total cost: **~$6–10/month** plus standard card processing fees):

| Category | Recommended Service | Used For |
| :--- | :--- | :--- |
| **Cloud VM** | **Hetzner Cloud** | Runs Docker Compose (Caddy HTTPS + ClubRoster API + PostgreSQL 16 + nightly backups) on a single Ubuntu VM (~$5/mo) |
| **Payments** | **Stripe** | Annual/monthly memberships, paid sessions/clinics, promo codes, receipts, and self-serve billing portal |
| **Transactional Email** | **Resend** | Magic-link sign-in codes and full-body club announcement emails (free up to 3,000 emails/mo) |
| **Domain, DNS & Backups** | **Cloudflare** | Club domain DNS plus **Cloudflare R2** for off-VM encrypted database backups (10 GB/mo free) |

## Documentation
- **[Self-Hosting & New Club Setup Guide](docs/SETUP_GUIDE.md)** — Step-by-step VM provisioning, SSH, DNS, Stripe, email, encrypted backups, and LLM-driven member migration.
- **[Custom HTML Guidelines](docs/HTML_GUIDELINES.md)** — Building your club's own static HTML site with `<cr-*>` Web Components and `--cr-*` CSS variables.
- **[AGENTS.md](AGENTS.md)** — Drop-in context for AI coding agents working on your club site or data migration.

## License
MIT
