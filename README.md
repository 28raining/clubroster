# ClubRoster

**Open-source, self-hosted club management for the modern agent era.**

ClubRoster gives your club a complete backend, drop-in components, and built-in Coach & Admin consoles — while your club owns 100% of its public website, branding, and member data. Deploy **serverless on Cloudflare Workers + D1** (no Linux VM to manage) or **self-host anywhere via Docker** (Google Cloud, Hetzner, or your own server) in a single lightweight SQLite container.

**Live Demo Club:** https://clubroster-demo.william-kelsey.workers.dev
*(Use the quick-login demo accounts on the homepage and open https://clubroster-demo.william-kelsey.workers.dev/dev-inbox to grab your magic-link login code. Paid sessions use a built-in simulated checkout — no real card needed.)*

## What's Included

**You write and own all public web pages.** Your club's site stays plain static HTML and CSS (built by hand or generated with AI coding agents), styled however you want. Just include `<script src="/sdk/clubroster.js" defer></script>` and drop in the components below. A complete static reference site (`examples/demo-club/`) is included so you can see how everything connects.

### Drop-in Components (`/sdk/clubroster.js`, zero dependencies)
- **Member Sign-In (`<cr-auth>`)** — Navbar sign-in button, passwordless login modal (magic link + 6-digit code), active/expired status badge, and Coach/Admin links.
- **Training & Event Calendar (`<cr-calendar>`)** — Interactive workout & event calendar with multi-select sport filters (`swim`, `bike`, `run`, `clinic`), `All Events / My Registered` toggle, navigable monthly calendar grid, free & paid registration, waitlists, and automatic logged-out privacy redaction (hides times, locations, and rosters until signed in).
- **Membership Sign-Up (`<cr-join>`)** — Membership tier picker, liability waiver acceptance, and Stripe Checkout onboarding.
- **Club Announcements (`<cr-announcements>`)** — Club announcement archive (titles public; full message bodies shown to signed-in members).
- **Contact Form (`<cr-contact>`)** — Contact Us form that delivers inquiries straight to your club's board email.
- **Member Profile (`<cr-member-profile>`)** — Self-service member profile editor, membership status, and Stripe Billing Portal link.
- **Member Directory (`<cr-directory>`)** — Searchable member directory for signed-in members.

### Built-in Applications
- **Coach Deck (`/coach`)** — Mobile-first poolside/fieldside roster for checking athletes in and adding walk-up members or guests in two taps (with optional guest email/waiver and an admin toggle to enable/disable check-in controls).
- **Board Admin Console (`/admin`)** — Manage members, membership tiers, sessions & capacity, full-body announcements, mailing lists, site settings, and Admin API keys.

## Build Your Club

Ready to build your club's real website? Open **Claude Code**, **Codex**, or **Antigravity** in this repo and point it at **[BUILD_YOUR_CLUB.md](BUILD_YOUR_CLUB.md)**:

> *"Read `BUILD_YOUR_CLUB.md` and `examples/demo-club/` and help me build and deploy a website for my club."*

Your AI coding agent will walk you through your club's branding, pages, membership tiers, and workout schedule, generate a clean decoupled static site wired to ClubRoster's drop-in components, and help you deploy it (and migrate any existing member CSV via the Admin API).

## Run the Demo Club Locally (Docker)

Want to try **The Demo Club** on your own machine? Requires only **Docker** (Docker Desktop or Docker Engine) — no Node.js or database install required:

```bash
git clone https://github.com/28raining/clubroster.git
cd clubroster
docker compose up
```

Once the server prints `ClubRoster API listening on http://0.0.0.0:3000`, open:

| URL | What You'll See |
| :--- | :--- |
| http://localhost:3000 | **The Demo Club** — sample static club site (includes quick-login demo accounts and navigation to Calendar, Coach Deck, and Admin) |
| http://localhost:3000/dev-inbox | **Local Email Inbox** — view magic links, 6-digit login codes, and confirmation emails |
| http://localhost:3000/api/docs | **OpenAPI 3.1 Reference** — interactive REST API explorer |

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
- **[Build Your Club (AI Agent Guide)](BUILD_YOUR_CLUB.md)** — Hand this to Claude Code, Codex, or Antigravity to generate and deploy your club's site.
- **[Self-Hosting & Deployment Guide](docs/SETUP_GUIDE.md)** — Deploying to Cloudflare Workers + D1 (free demo & $5/mo production) or Docker on Google Cloud / any Linux VM, plus Stripe setup and LLM-driven member migration.
- **[Custom HTML Guidelines](docs/HTML_GUIDELINES.md)** — Technical reference for `<cr-*>` components and `--cr-*` CSS variables.
- **[AGENTS.md](AGENTS.md)** — Repository architecture and rules for AI coding agents.

## License
MIT
