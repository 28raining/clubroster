# ClubRoster

**Free, open-source club management software — built so your club owns its website, member list, and budget.**

ClubRoster gives sports, triathlon, running, swimming, and cycling clubs everything needed to manage memberships, workouts, event payments, coach check-ins, and club emails — without paying hundreds of dollars a month for rigid, outdated software.

- **Try the Live Demo:** https://clubroster-demo.28raining.workers.dev
- **Demo Email Inbox (for sign-in codes):** https://clubroster-demo.28raining.workers.dev/dev-inbox

https://github.com/user-attachments/assets/7f03da01-b7e7-4b70-9d86-418115df6e81

---

## What ClubRoster Does for Your Club

**Your club designs and owns its own website.** Your homepage, photos, sponsors, and club story look exactly the way you want, while ClubRoster powers all the interactive member features behind the scenes.

### For Your Members
- **Sign In Without Passwords:** Members enter their email, click a sign-in link (or type a 6-digit code), and stay signed in for 90 days — or save a **passkey** (Face ID, Touch ID, or Windows Hello) for one-tap sign-in. No forgotten passwords.
- **Training & Event Calendar:** Browse upcoming and past workouts by sport (swim, bike, run, clinics, socials), view a monthly calendar, subscribe directly in Apple/Google/Outlook Calendar, register or unregister in one click (including **multi-activity events** where members can sign up to race, volunteer, or both), configure **capped waitlists** with automatic **24-hour spot offers** (for both free and paid events), see clear **Canceled** notices if a workout is rained out, pay online for paid clinics or events, and optionally **bring guests** (free or with separate guest pricing) or let non-member guests self-register with an online waiver.
- **Online Join & Renewal:** New and returning members pick a membership tier, sign your club's liability waiver online, and pay dues by credit card — with optional automated renewal reminders before and after expiration.
- **Self-Service Member Area:** Members can update their contact info, emergency contact, passkeys, email preferences (club-wide opt-out and individual mailing lists), and payment card on their own — plus join your club's **Slack** and **Strava** and look up fellow members in an opt-in directory.

### For Your Coaches
- **Mobile Coach Deck:** Open on any phone at the pool, track, or trailhead to see who is registered (including active/expired membership, waiver, and `Guest of [Member]` badges at a glance), write or update the weekly workout, **post workouts straight to Slack** (works on Slack's free plan), check athletes in (optional — your board can turn check-ins on or off), and add walk-up members or guests in two taps.

### For Your Board
- **Board Admin Panel:** Manage active, pending, expired, and soft-deleted members (with automatic date-based expiration), grant admin or coach access to multiple board members, configure membership tiers and mailing lists, schedule one-off or recurring workouts (edit single sessions or entire series, attach route maps or event photos from your club's **Media Library**, configure per-activity shift times and guest/member access, **cancel** sessions while keeping them visible as Canceled with email, Slack, and automatic Stripe refunds, or permanently **delete** them), view **Charts** (membership growth over time, upcoming renewals, revenue, attendance by sport, and demographics), collect optional nonprofit donations, export treasurer accounting spreadsheets, and download your full member list anytime.
- **Custom Club Email Aliases (`@yourclub.org`):** Manage real club forwarding addresses like `president@yourclub.org`, `treasurer@yourclub.org`, or multi-member group aliases like `board@yourclub.org` right inside **Emails → Email Aliases**. When board officers rotate each year, swap the assigned member in one click — unmatched addresses are rejected automatically, and you can route website Contact Us inquiries to any alias without exposing personal email addresses online.
- **Branded Club Emails & Media Library:** Upload club photos, route maps, and flyers once in the **Media** tab, then attach them to calendar events or drop them straight into formatted club emails. Send announcements with your club's logo and colors (with desktop/mobile preview, drafts, scheduled sends, and test emails) to all active members, members expiring soon, expired members, specific tiers, email alias groups, mailing lists, or event registrants. One-click unsubscribes are honored automatically across all club blasts, with an explicit override checkbox when your board needs to send an urgent club or safety notice to everyone.
- **Member Privacy Controls:** Set visibility **per event** (*visible to everyone*, *visible to everyone with details for members only*, or *members only*), control whether club announcements are public or members-only, and lock individual static pages (like kit orders, sponsor codes, or volunteer links) to signed-in or active members.
- **AI Assistant Ready & Portable Backups:** Optionally connect Claude, ChatGPT, Cursor, or Antigravity with one-click browser sign-in to import rosters, check club stats, create/restore backups, or draft announcements. Your club owns its data outright, with automatic daily portable backups (free up to 10 GB on Cloudflare R2 with zero secrets, plus optional off-Cloudflare GitHub Actions OIDC mirrors or S3/local storage), a date picker in `/admin` to inspect, download, or safely restore any snapshot (always saving a pre-restore copy first), and one-click spreadsheet exports.

---

## Build Your Club's Website

You don't need to hire a web agency to launch your club on ClubRoster. Open an AI coding assistant — **Claude Code**, **Codex**, or **Antigravity** — and ask it:

> *"Build and deploy a website for my club using https://github.com/28raining/clubroster"*

It will ask a few quick questions about your club (name, colors, sports, membership dues, and weekly schedule), create your club's custom website wired into ClubRoster, help import your existing member spreadsheet, and walk you through putting it online.

---

## What It Costs to Run (External Services)

The ClubRoster software itself is **free forever** (MIT open-source license). To put your club online, you sign up for external hosting, email, and payment services directly under your club's own name.

**Most clubs can run completely free ($0/month)** using **Cloudflare's free plan** for website hosting and database storage, paired with **Resend's free email plan** (3,000 emails/month, up to 100/day) and **Stripe** (standard credit card processing fees only when members pay). Larger clubs that send single-day announcements to more than 100 members can switch email to **Cloudflare's $5/month all-in-one plan** (3,000 emails/month with no daily cap):

| What You Need | Default Free Setup ($0/month) | All-in-One / Other Options | What It Covers |
| :--- | :--- | :--- | :--- |
| **Website & App Hosting** | **Cloudflare Free** *($0/mo — 100,000 daily visits)* | Cloudflare $5/mo plan, or any cloud server (Google Cloud, Hetzner, DigitalOcean) | Runs your club's website, calendar, Coach Deck, and Admin Panel with automatic HTTPS security |
| **Member Database** | **Cloudflare Free** *($0/mo — 5 GB storage)* | Built-in local database on your own server | Stores your member roster, waivers, workouts, registrations, and announcements |
| **Club Emails** | **Resend Free** *($0/mo — 3,000/mo, up to 100/day)* | **Cloudflare** *(included in $5/mo plan: 3,000/mo, no daily cap, $0.35/1,000 after)*, **Postmark**, or **SMTP** | Sends sign-in codes, workout confirmations, and club announcements |
| **Backups** | **Cloudflare Free** *(automated recovery + free 10 GB storage)* | **Backblaze B2** or **AWS S3** (nightly encrypted backups) | Protects your club's records against accidental deletion or server loss |
| **Club Web Address (Domain)** | **Cloudflare** *(~$10/year for `yourclub.org`)* | Keep your current registrar (GoDaddy, Namecheap, Porkbun, etc.) | Gives your club its own web address and branded email sender |
| **Credit Card Payments** | **Stripe** *(~2.9% + 30¢ per charge; nonprofit discounts available)* | — *(built natively for Stripe)* | Collects membership dues, paid clinics, promo codes, receipts, and card updates |

**How many members does this support?** There are **no per-member fees and no member caps** in ClubRoster. Cloudflare's **free tier** (5 GB database storage and 100,000 daily visits) easily holds **tens of thousands of members** and years of workout history — so for almost every sports club, **email volume is the only real limit**:
- **Default Free Setup ($0/month):** Cloudflare Free + Resend Free supports **tens of thousands of stored members** and up to **100 emails/day (3,000/month)** — ideal for small-to-medium clubs (up to ~100 active members on a newsletter blast) or clubs that coordinate workouts on Slack and only email sign-in links.
- **All-in-One Paid Upgrade (~$5/month):** When your club wants to blast announcements to **more than 100 members in a single day** (or prefers keeping hosting + email in one account), Cloudflare's $5/month plan includes 3,000 emails/month with no daily cap ($0.35 per 1,000 extra) — so even a **2,000-member club** sending weekly newsletters stays around **$6–$7/month total**.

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
