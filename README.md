# ClubRoster

**Free, open-source club management software — built so your club owns its website, member list, and budget.**

ClubRoster gives sports, triathlon, running, swimming, and cycling clubs everything needed to manage memberships, workouts, event payments, coach check-ins, and club emails — without paying hundreds of dollars a month for rigid, outdated software.

- **Try the Live Demo:** https://clubroster-demo.28raining.workers.dev
- **Demo Email Inbox (for sign-in codes):** https://clubroster-demo.28raining.workers.dev/dev-inbox

---

## What ClubRoster Does for Your Club

**Your club designs and owns its own website.** Your homepage, photos, sponsors, and club story look exactly the way you want, while ClubRoster powers all the interactive member features behind the scenes.

### For Your Members
- **Sign In Without Passwords:** Members enter their email, click a sign-in link (or type a 6-digit code), and stay signed in for 90 days — or save a **passkey** (Face ID, Touch ID, or Windows Hello) for one-tap sign-in. No forgotten passwords.
- **Training & Event Calendar:** Browse upcoming workouts by sport (swim, bike, run, clinics), view a monthly calendar, register or unregister in one click, join waitlists automatically when a session fills up, and pay online for paid clinics or camps.
- **Online Join & Renewal:** New and returning members pick a membership tier, sign your club's liability waiver online, and pay dues by credit card.
- **Self-Service Member Area:** Members can update their contact info, emergency contact, passkeys, email preferences, and payment card on their own — plus look up fellow members in an opt-in directory.

### For Your Coaches
- **Mobile Coach Deck:** Open on any phone at the pool, track, or trailhead to see who is registered, see active/expired membership badges at a glance, check athletes in (optional — your board can turn check-ins on or off), and add walk-up members or guests in two taps.

### For Your Board
- **Board Admin Panel:** Manage active and expired members, grant admin or coach access to multiple board members, create custom board positions (like President, Treasurer, or Swim Director) and assign members to them, configure membership tiers and mailing lists, schedule one-off or recurring workouts, collect optional nonprofit donations, send announcements to the entire club or specific groups, review payment history, and export your full member list to a spreadsheet anytime.
- **Member Privacy Controls:** Give your board control over what stays members-only versus public — such as hiding session times, locations, rosters, full announcement messages, and members-only pages (like sponsor codes or volunteer links) until a member signs in.
- **Full-Body Club Emails & Contact Form:** Announcements arrive in full right inside members' email inboxes (no frustrating "click here to read on the website" links), and a built-in Contact Us form routes inquiries directly to the right board officer or coach without exposing their email addresses online.
- **Automatic Backups & Full Data Ownership:** Your club owns its member database outright — never held hostage by a vendor. Includes automatic backups (30-day point-in-time recovery on Cloudflare, or automated nightly encrypted backups when self-hosted) plus one-click spreadsheet exports.

---

## Build Your Club's Website

You don't need to hire a web agency to launch your club on ClubRoster. Open an AI coding assistant — **Claude Code**, **Codex**, or **Antigravity** — and ask it:

> *"Build and deploy a website for my club using https://github.com/28raining/clubroster"*

It will ask a few quick questions about your club (name, colors, sports, membership dues, and weekly schedule), create your club's custom website wired into ClubRoster, help import your existing member spreadsheet, and walk you through putting it online.

---

## What It Costs to Run (External Services)

The ClubRoster software itself is **free forever** (MIT open-source license). To put your club online, you sign up for external hosting, email, and payment services directly under your club's own name.

For the **simplest, lowest-maintenance setup**, you only need **two accounts** — **Cloudflare (~$5/month)** and **Stripe** (standard credit card processing fees) — with no servers to maintain. If your club already uses other providers, every piece except Stripe is swappable:

| What You Need | Simplest Option (Recommended) | Other Supported Options | What It Covers |
| :--- | :--- | :--- | :--- |
| **Website & App Hosting** | **Cloudflare** *(included in $5/mo plan)* | Any cloud server (Google Cloud, Hetzner, DigitalOcean) | Runs your club's website, calendar, Coach Deck, and Admin Panel with automatic HTTPS security |
| **Member Database** | **Cloudflare** *(included in $5/mo plan)* | Built-in local database on your own server | Stores your member roster, waivers, workouts, registrations, and announcements |
| **Club Emails** | **Cloudflare** *(included: 3,000 emails/mo, $0.35 per 1,000 after)* | **Resend**, **Postmark**, or **Amazon SES / SMTP** | Sends sign-in codes, workout confirmations, and full-body club announcements |
| **Backups** | **Cloudflare** *(30-day recovery + free 10 GB backup storage)* | **Backblaze B2** or **AWS S3** (nightly encrypted backups) | Protects your club's records against accidental deletion or server loss |
| **Club Web Address (Domain)** | **Cloudflare** *(~$10/year for `yourclub.org`)* | Keep your current registrar (GoDaddy, Namecheap, Porkbun, etc.) | Gives your club its own web address and branded email sender |
| **Credit Card Payments** | **Stripe** *(~2.9% + 30¢ per charge; nonprofit discounts available)* | — *(built natively for Stripe)* | Collects membership dues, paid clinics, promo codes, receipts, and card updates |

**How many members does this support?** There are **no per-member fees and no member caps** in ClubRoster. Even Cloudflare's **free tier** (5 GB database storage and 100,000 daily visits) can easily hold **tens of thousands of members** and years of workout history — so for almost every sports club, **email volume is the only real limit**:
- **Completely Free ($0/month):** Pair Cloudflare's free hosting/database with a free email tier (such as Resend's 3,000 free emails/month) to run a club of **hundreds of members** at $0/month (for example, 300–500 members receiving a weekly club email).
- **Simplest Paid Setup (~$5/month):** Cloudflare's $5/month plan keeps everything under one roof and includes 3,000 emails/month ($0.35 per 1,000 extra) — so even a **2,000-member club** sending weekly announcements stays around **$6–$7/month total**.

---

## For Technical Volunteers & Developers

### Run the Demo Club Locally (Docker)
```bash
git clone https://github.com/28raining/clubroster.git
cd clubroster
docker compose up
```

Once running, open:
- http://localhost:3000 — **The Demo Club** (with quick-login demo accounts and links to Calendar, Coach Deck, and Admin)
- http://localhost:3000/dev-inbox — **Local Email Inbox** (magic links and 6-digit login codes)
- http://localhost:3000/api/docs — **Interactive OpenAPI 3.1 Reference**

### Documentation
- **[All Documentation](docs/README.md)** — Guides organized by role (**[Board Guide](docs/BOARD_GUIDE.md)**, **[Coach Guide](docs/COACH_GUIDE.md)**, site builders, and developers).
- **[Build Your Club (AI Agent Playbook)](BUILD_YOUR_CLUB.md)** — Guided prompt for Claude Code, Codex, or Antigravity to build and deploy a club site.
- **[Deployment & Self-Hosting Guide](docs/SETUP_GUIDE.md)** — Cloudflare Workers + D1 setup (free demo & $5/mo production), Docker self-hosting, encrypted backups, Stripe setup, and member migration.
- **[Components & Custom HTML Reference](docs/HTML_GUIDELINES.md)** — Full reference for all drop-in Web Components, theme CSS variables, and copy-paste HTML examples.
- **[Live Interactive API Reference](https://clubroster-demo.28raining.workers.dev/api/docs)** — Browse the OpenAPI 3.1 REST API right in your browser (no installation required).
- **[AGENTS.md](AGENTS.md)** — Repository architecture and conventions for AI coding agents.

## License
MIT
