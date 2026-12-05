# ClubRoster Deployment & New Club Setup Guide

This guide covers both ways to host ClubRoster:
- **Path A (Recommended — Serverless on Cloudflare Workers + D1):** Just **2 external accounts** (**Cloudflare $5/mo + Stripe**), zero Linux VMs to manage, plus a **$0/month Free Demo Club** mode.
- **Path B (Self-Hosted Docker on Google Cloud / Hetzner / Any Linux VM):** Single lightweight Node + SQLite container (~100 MB RAM) with Caddy auto-HTTPS and nightly AES-256 encrypted backups.

---

## Path A: Deploy on Cloudflare Workers + D1 (Recommended)

### A1. Deploy the Free Live Demo Club ($0/month)
Runs completely inside Cloudflare's **Always Free** tier (Workers Free + D1 Free) using built-in `/dev-inbox` (persisted in D1) and interactive Mock Checkout — no Stripe key or paid email plan required:

```bash
# 1. Authenticate Wrangler with your Cloudflare account
npx wrangler login

# 2. Create a free D1 SQLite database (copy the returned database_id into wrangler.jsonc)
npx wrangler d1 create clubroster-db

# 3. Apply the SQLite schema to D1
npx wrangler d1 migrations apply clubroster-db --remote

# 4. Build the API, SDK, Console, and Demo Club static assets and deploy!
pnpm deploy:cf
```

Visit your `https://clubroster-demo.<subdomain>.workers.dev` URL — The Demo Club auto-seeds on first visit, with `/dev-inbox`, `/calendar.html`, `/coach`, and `/admin` ready immediately.

### A2. Deploy a Real Club ($5/month Cloudflare Workers Paid + Stripe)
1. Upgrade your Cloudflare account to **Workers Paid ($5/month)** — this unlocks **Cloudflare Email Sending** (3,000 emails/month to arbitrary recipients included, $0.35/1k after, with automatic SPF/DKIM on your Cloudflare domain).
2. Point `CLUB_SITE_DIR` to your club's own static HTML folder when building:
   ```bash
   CLUB_SITE_DIR=../myclub-website pnpm build:cf
   ```
3. In `wrangler.jsonc`:
   - Set `"CLUB_NAME"`, `"CLUB_SHORT_NAME"`, `"CLUB_DOMAIN"`, `"EMAIL_FROM"`, `"EMAIL_REPLY_TO"`.
   - Set `"EMAIL_PROVIDER": "cloudflare"`, `"DEMO_MODE": "false"`, `"ENABLE_DEV_INBOX": "false"`, `"AUTO_SEED": "false"`.
   - Uncomment the `"send_email": [{ "name": "SEND_EMAIL" }]` binding.
4. Set production secrets via Wrangler:
   ```bash
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put STRIPE_SECRET_KEY
   npx wrangler secret put STRIPE_WEBHOOK_SECRET
   ```
5. Deploy with `CLUB_SITE_DIR=../myclub-website pnpm deploy:cf` and attach your custom domain in **Cloudflare Dashboard → Workers → Triggers → Custom Domains**.
6. Seed your first Board Admin account via D1:
   ```bash
   npx wrangler d1 execute clubroster-db --remote --command "
     INSERT INTO users (id, email, first_name, last_name, role, created_at, updated_at)
     VALUES ('admin-001', 'president@yourclub.org', 'Alex', 'Morgan', 'admin', strftime('%s','now')*1000, strftime('%s','now')*1000)
     ON CONFLICT(email) DO UPDATE SET role='admin';
     INSERT INTO memberships (id, user_id, status, starts_at, expires_at, updated_at)
     VALUES ('mem-001', 'admin-001', 'active', strftime('%s','now')*1000, (strftime('%s','now')+31536000)*1000, strftime('%s','now')*1000)
     ON CONFLICT(user_id) DO UPDATE SET status='active';
   "
   ```

---

## Path B: Self-Host via Docker on Google Cloud / Hetzner / Any Linux VM

Because ClubRoster uses embedded SQLite (`@libsql/client`), there is no Postgres container to size or tune — a tiny VM (**Google Cloud Always Free `e2-micro`**, Hetzner `CX22`, or any 256 MB–1 GB Ubuntu VM) runs the entire stack easily.

### B1. Provision VM & Install Docker
```bash
ssh root@YOUR_VM_IP
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw --force enable
curl -fsSL https://get.docker.com | sh
```

### B2. Point DNS & Configure `.env`
1. Create an `A` record for `@` and `www` pointing to `YOUR_VM_IP` (Caddy provisions Let's Encrypt HTTPS automatically).
2. Clone ClubRoster and configure `.env`:
   ```bash
   git clone https://github.com/28raining/clubroster.git ~/clubroster
   cd ~/clubroster
   cp .env.example .env
   ```
   Generate secrets with `openssl rand -hex 32` for `SESSION_SECRET` and `JWT_SECRET`, set `CLUB_NAME`, `CLUB_DOMAIN`, `APP_URL=https://yourclub.org`, Stripe keys, email provider (`cloudflare`, `resend`, `postmark`, or `smtp`), and backup settings.
3. Deploy:
   ```bash
   ./deploy/scripts/deploy.sh
   ```

### B3. Automated Encrypted SQLite Backups (Cloudflare R2)
`deploy/docker-compose.yml` includes a nightly backup container (`deploy/scripts/backup.sh`) that runs `sqlite3 .backup`, encrypts the archive with **AES-256-CBC (PBKDF2)**, and uploads it to **Cloudflare R2** (10 GB/mo free). Test it immediately:
```bash
docker compose -f deploy/docker-compose.yml exec backup /usr/local/bin/backup.sh
```

---

## Stripe Setup (Memberships & Paid Sessions)

ClubRoster never stores credit card numbers. Stripe handles subscriptions, promo codes, paid clinics, receipts, and self-serve card updates.

1. Create a Stripe account for your club (request nonprofit rates if 501(c)(3)/501(c)(7)).
2. Copy your **Secret key** (`sk_live_...` or `sk_test_...`) into `STRIPE_SECRET_KEY`.
3. Enable the **Customer Portal** in **Settings → Billing → Customer portal** so members can update cards and view receipts from `/members.html`.
4. Add a **Webhook Endpoint** at `https://yourclub.org/api/v1/billing/webhook` listening for:
   - `checkout.session.completed`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.payment_failed`
   Copy the **Signing secret** (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`.

---

## Building Your Club's Custom Website (Separate Repo Pattern)

Keep your real club's HTML in its **own small Git repo** (e.g., `myclub-website`) so you never have to fork ClubRoster:

```text
myclub-website/
├── index.html
├── about.html
├── calendar.html
├── sponsorships.html
├── contact.html
├── join.html
├── members.html
├── styles.css
└── assets/logo.png
```

Copy `examples/demo-club/` as a starting template and give your AI coding agent `docs/HTML_GUIDELINES.md` + `AGENTS.md`.

---

## Migrating Existing Members (Using an LLM + Admin API)

ClubRoster intentionally omits a brittle CSV importer UI. Instead:
1. Export your existing members CSV from your current club platform.
2. In ClubRoster `/admin → API Keys`, create a temporary key (e.g., `"Member Migration"`).
3. Inspect the OpenAPI spec at `https://yourclub.org/api/openapi.json` (specifically `POST /api/v1/admin/members`, which is **idempotent by email** — safe to re-run).
4. Have an LLM write a 30-line Node/Python script to read your exported CSV and `POST` each active/expired member (including custom fields and expiration dates) with header `X-API-Key: cr_live_...`.
5. Revoke the temporary API key once migration is verified.
