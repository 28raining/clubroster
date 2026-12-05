# ClubRoster

**Open-source, self-hosted club management for the modern agent era.**

ClubRoster gives your club a complete backend, drop-in components, and built-in Coach & Admin consoles — while your club owns 100% of its public website, branding, and member data. Deploy **serverless on Cloudflare Workers + D1** (no Linux VM to manage) or **self-host anywhere via Docker** (Google Cloud, Hetzner, or your own server) in a single lightweight SQLite container.

**Live Demo Club:** https://clubroster-demo.28raining.workers.dev
*(Sign in with any of the demo accounts on the homepage and open https://clubroster-demo.28raining.workers.dev/dev-inbox to grab your magic-link login code. Paid sessions use a built-in simulated checkout, and the demo database resets automatically every night at midnight Pacific.)*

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

### Backups & Data Ownership
- **Zero lock-in:** Your club owns its entire SQLite database and can export the full member roster as CSV or JSON anytime from `/admin`.
- **Cloudflare D1 deployments:** Includes built-in **D1 Time Travel** (point-in-time recovery up to 30 days) plus on-demand SQLite exports via `wrangler d1 export`.
- **Docker / VM deployments:** Ships with an automated nightly backup container (`deploy/scripts/backup.sh`) that runs a consistent `sqlite3 .backup`, encrypts the archive with **AES-256-CBC (PBKDF2)**, and uploads it off-VM to S3-compatible object storage (Cloudflare R2, Backblaze B2, or AWS S3), paired with a tested restore script (`deploy/scripts/restore.sh`).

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

Running a real club requires six infrastructure pieces. Our **recommended default** bundles five of them into a single **$5/month Cloudflare account** plus **Stripe** (just **2 accounts total**), while every piece remains swappable if you prefer to self-host on another cloud:

| Piece | Recommended Default (2 Accounts Total) | Bring-Your-Own / Self-Hosted Alternative | What It Does |
| :--- | :--- | :--- | :--- |
| **App & Website Hosting** | **Cloudflare Workers** *(included in $5/mo plan)* | Any Linux VM with Docker — e.g., **Google Cloud** (`e2-micro`), **Hetzner**, or DigitalOcean (~100 MB RAM) | Runs the ClubRoster API, `/coach`, `/admin`, and serves your club's static HTML & HTTPS |
| **Database** | **Cloudflare D1** *(included in $5/mo plan)* | Embedded **SQLite** inside the Docker container (no separate database server needed) | Stores members, sessions, registrations, waivers, announcements, and settings |
| **Domain & DNS** | **Cloudflare Registrar / DNS** *(domain ~$10/yr)* | Any domain registrar (Porkbun, Namecheap, Route 53) | Points `yourclub.org` to your site with automatic HTTPS |
| **Transactional & Club Email** | **Cloudflare Email Sending** *(included: 3,000 emails/mo, $0.35/1k after)* | **Resend**, **Postmark**, or **Amazon SES / SMTP** (Docker/VM) | Sends magic-link sign-in codes, confirmations, and full-body club announcements |
| **Off-Site Backups** | **Cloudflare D1 Time Travel + R2** *(10 GB/mo free)* | **Backblaze B2** or **AWS S3** with nightly AES-256 encrypted SQLite backups (`deploy/scripts/backup.sh`) | Protects club member and registration data against accidental loss |
| **Payments** | **Stripe** *(standard card fees: 2.9% + 30¢)* | — *(ClubRoster integrates natively with Stripe)* | Collects membership dues, paid clinics/sessions, promo codes, receipts, and self-serve card updates |

> **Free Live Demo Hosting ($0/mo):** Hosting **The Demo Club** on Cloudflare Workers Free + D1 Free requires no paid plan and no Stripe account — `wrangler.jsonc` ships preconfigured with `DEMO_MODE=true`, D1-backed `/dev-inbox`, interactive mock checkout, and a nightly midnight auto-reset.

## Documentation
- **[Build Your Club (AI Agent Guide)](BUILD_YOUR_CLUB.md)** — Hand this to Claude Code, Codex, or Antigravity to generate and deploy your club's site.
- **[Self-Hosting & Deployment Guide](docs/SETUP_GUIDE.md)** — Deploying to Cloudflare Workers + D1 (free demo & $5/mo production) or Docker on Google Cloud / any Linux VM, plus Stripe setup and LLM-driven member migration.
- **[Custom HTML Guidelines](docs/HTML_GUIDELINES.md)** — Technical reference for `<cr-*>` components and `--cr-*` CSS variables.
- **[AGENTS.md](AGENTS.md)** — Repository architecture and rules for AI coding agents.

## License
MIT
