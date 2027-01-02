# ClubRoster Deployment & New Club Setup Guide

This guide covers both ways to host ClubRoster:
- **Path A (Recommended — Serverless on Cloudflare Workers Free + D1 Free):** Start completely free (**$0/month** on Cloudflare Free + Resend Free + Stripe pay-as-you-go), with a 1-line upgrade to **Cloudflare Paid ($5/month)** if your club sends >100 emails in a single day or wants all-in-one billing. Zero Linux VMs to manage.
- **Path B (Self-Hosted Docker on Google Cloud / Hetzner / Any Linux VM):** Single lightweight Node + SQLite container (~100 MB RAM) with Caddy auto-HTTPS and nightly AES-256 encrypted backups.

---

## Path A: Deploy on Cloudflare Workers + D1 (Recommended)

### A1. Recommended Architecture: Decoupled Club Repo (No Monorepo Clone!)

Every real club should live in its **own small Git repository** that installs `clubroster` as a versioned dependency instead of cloning or forking the full monorepo:

```bash
# Scaffold a clean decoupled club repo (site/, wrangler.jsonc, GitHub Actions, Dependabot)
npx clubroster init --dir myclub-website --name "My Sports Club" --short MSC
cd myclub-website
npm install
```

Your club repository stays tiny:
```text
myclub-website/
├── package.json              # pins "clubroster": "^0.3.0"
├── wrangler.jsonc            # club's Worker name, D1 database_id, custom domain, vars
├── .github/workflows/deploy.yml
├── .github/dependabot.yml
└── site/                     # pure static HTML, CSS, and optimized images
    ├── index.html
    ├── calendar.html
    ├── join.html
    ├── members.html
    └── contact.html
```

#### Create ONE Cloudflare API Token (Powers Deploys, Email Aliases & Usage)

Create a single Custom API Token at [dash.cloudflare.com/profile/api-tokens](https://dash.cloudflare.com/profile/api-tokens) with these permissions:
- **Account → Workers Scripts: Edit** (deploy Worker & sync secrets)
- **Account → D1: Edit** (create database & apply migrations)
- **Account → Account Analytics: Read** (`/admin → Settings → Usage & Quotas`)
- **Account → Email Routing Addresses: Edit** (live member verification badges & 1-click **Send Verify** in `/admin → Club Emails → Email Aliases`)
- **Zone → Zone: Read**, **Zone → Zone Settings: Read**, & **Zone → Email Routing Rules: Read** (live Email Routing & Catch-All status check)

Save it once as `CLOUDFLARE_API_TOKEN` (along with `CLOUDFLARE_ACCOUNT_ID`) in your club repo's **GitHub Actions Secrets** — the scaffolded `.github/workflows/deploy.yml` automatically syncs it to your Worker as `CF_API_TOKEN` and `CF_ACCOUNT_ID` on every deploy, so you only ever manage **one** Cloudflare token.

#### Provision D1 & Deploy (Wrangler v4 Safe Flags)

> [!IMPORTANT]
> Always pass `--update-config=false` to `wrangler d1 create` so Wrangler v4 does not overwrite `"binding": "DB"` with your database name (ClubRoster's Worker expects `env.DB`). Always pass `-y` for non-interactive remote migrations.

```bash
# 1. Authenticate Wrangler with your Cloudflare account
npx wrangler login
npx wrangler whoami

# 2. Create your club's D1 database (copy the returned database_id into wrangler.jsonc)
npx wrangler d1 create myclub-db --update-config=false

# 3. Store production secrets in GitHub Actions Secrets (Settings → Secrets and variables → Actions):
# Required: CLOUDFLARE_API_TOKEN (the single token above), CLOUDFLARE_ACCOUNT_ID,
#           SESSION_SECRET, JWT_SECRET, and RESEND_API_KEY (when EMAIL_PROVIDER="resend")
# Optional (until Stripe is live): STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
# The scaffolded deploy.yml syncs them automatically (including CF_ACCOUNT_ID & CF_API_TOKEN)
# via `wrangler secret bulk` on every deploy.
# (Or push them manually from your laptop with `npx wrangler secret put <NAME>`.)

# 4. Safely bundle site/ + SDK + Console, apply D1 migrations, and deploy!
npx clubroster deploy
```

#### Upgrading ClubRoster Later (SemVer)
When a new version of ClubRoster ships (e.g., `0.3.0 → 0.4.0`):
```bash
npm install clubroster@latest
npx clubroster deploy
```
`npx clubroster deploy` automatically applies any new additive D1 SQL migrations (`--remote --yes`) and deploys the updated Worker, SDK, and Coach/Admin Console without touching your club's HTML. If you keep `.github/dependabot.yml` + `.github/workflows/deploy.yml`, upgrading is as simple as merging the automated Dependabot PR on GitHub.

---

### A2. Deploying From the Monorepo (Demo Club or Custom Club)

- **Free Live Demo Club ($0/month on Cloudflare Always Free):**
  ```bash
  npx wrangler login
  npx wrangler d1 create clubroster-db --update-config=false
  # Copy database_id into wrangler.jsonc
  npx wrangler d1 migrations apply clubroster-db --remote -y
  pnpm deploy:cf
  ```
- **Real Club from a monorepo checkout:**
  1. Copy `wrangler.club.example.jsonc` to `wrangler.myclub.jsonc` (never reuse the demo `wrangler.jsonc`'s `database_id` or midnight reset cron!).
  2. Update `"main": "apps/api/src/worker.ts"`, `"migrations_dir": "apps/api/migrations"`, `"name"`, `"database_name"`, `"database_id"`, and your club's `"vars"`.
  3. Apply migrations and deploy:
     ```bash
     npx wrangler d1 migrations apply myclub-db --remote -y -c wrangler.myclub.jsonc
     CLUB_SITE_DIR=../myclub-website/site WRANGLER_CONFIG=wrangler.myclub.jsonc pnpm deploy:cf
     ```
  *(Note: `prepare-cf-assets.mjs` automatically filters out `.git/`, `.env*`, `.wrangler/`, `wrangler*.jsonc`, `*.sql`, and `*.md` so private repo files are never exposed as public static assets.)*

---

### A3. Email Setup (Default Free Resend or Optional Cloudflare Email Sending)
1. **Default ($0/month — Resend Free on Cloudflare Workers Free):**
   - Sign up at https://resend.com (free tier includes **3,000 emails/month**, up to **100 emails/day**), verify your club's domain in Resend, and create an API key (`re_...`).
   - Keep `"EMAIL_PROVIDER": "resend"` in `wrangler.jsonc` and save `RESEND_API_KEY` in your club repo's GitHub Actions Secrets (or run `npx wrangler secret put RESEND_API_KEY`).
2. **Optional All-in-One Upgrade ($5/month — Cloudflare Email Sending on Workers Paid):**
   - Ideal for larger clubs sending single-day announcements to **more than 100 members** (includes **3,000 emails/month** with no daily cap, `$0.35` per 1,000 after, and automatic SPF/DKIM on your Cloudflare domain).
   - Switch `"EMAIL_PROVIDER": "cloudflare"`, uncomment `"send_email": [{ "name": "SEND_EMAIL" }]` in `wrangler.jsonc`, and enable your domain:
     ```bash
     npx wrangler email sending list
     npx wrangler email sending enable yourclub.org
     ```
3. During initial beta testing (before your sending key or domain is ready), you can leave `"ENABLE_DEV_INBOX": "true"` in `wrangler.jsonc` — ClubRoster persists every email to `/dev-inbox` before external delivery and falls back gracefully with a clickable `/dev-inbox` link in the login modal if external sending isn't active yet. Flip `"ENABLE_DEV_INBOX": "false"` before going live.
4. **Custom Domain Email Aliases (`president@yourclub.org`, `board@yourclub.org`) — Free on Cloudflare Email Routing:**
   - Works alongside **both** Resend (which uses `send.yourclub.org`) and Cloudflare Email Sending with zero MX conflicts.
   - Make sure `CF_ACCOUNT_ID` and `CF_API_TOKEN` are set (synced automatically from `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` in the scaffolded GitHub Action; grant `Zone:Read`, `Zone Settings:Read`, `Email Routing Rules:Read`, `Email Routing Addresses:Edit`, and `Account Analytics:Read`).
   - In Cloudflare Dashboard → your domain → **Email → Email Routing**, click **Enable**, then edit **Catch-all address** → **Send to a Worker** → select your ClubRoster Worker and toggle **Active**.
   - Manage aliases and verify officers in 1 click inside `/admin → Club Emails → Email Aliases` (click **Send Verify** next to any **Unverified** member; unmatched addresses are rejected with `550 Address not found`).
   - *(Optional — Reply as `president@yourclub.org` from Gmail with Resend)*: Officers can add `president@yourclub.org` in Gmail → Settings → Accounts → **Send mail as** using `smtp.resend.com` (port `465`, SSL, username `resend`, password = Resend API key).

---

### A4. Complete First-Time Bootstrap Recipe for a Real Club (`DEMO_MODE=false`)

When `DEMO_MODE="false"` and `AUTO_SEED="false"`, your D1 database starts clean. Run this one-time command to create your first Board Admin (with an active membership **and** a waiver acceptance row so `/coach` shows a green waiver badge instead of `NEEDS WAIVER`), plus starter membership tiers and mailing lists:

```bash
npx wrangler d1 execute myclub-db --remote --yes --command "
  -- 1. First Board Admin account
  INSERT INTO users (id, email, first_name, last_name, role, directory_opt_in, created_at, updated_at)
  VALUES ('admin-001', 'president@yourclub.org', 'Alex', 'Morgan', 'admin', 1, strftime('%s','now')*1000, strftime('%s','now')*1000)
  ON CONFLICT(email) DO UPDATE SET role='admin';

  INSERT INTO memberships (id, user_id, status, starts_at, expires_at, updated_at)
  VALUES ('mem-001', 'admin-001', 'active', strftime('%s','now')*1000, (strftime('%s','now')+31536000)*1000, strftime('%s','now')*1000)
  ON CONFLICT(user_id) DO UPDATE SET status='active';

  -- Record waiver acceptance so /coach shows waiver on file (not NEEDS WAIVER)
  INSERT INTO waiver_acceptances (id, user_id, waiver_version, accepted_at)
  VALUES ('waiver-001', 'admin-001', '2026-v1', strftime('%s','now')*1000)
  ON CONFLICT(id) DO NOTHING;

  -- 2. Starter Membership Tiers (or manage anytime in /admin -> Tiers & Lists)
  INSERT INTO member_types (id, slug, name, description, price_cents, billing_interval, active, created_at)
  VALUES
    ('mt-annual', 'annual', 'Annual Membership', 'Full access to all weekly workouts, races, and social events.', 9500, 'year', 1, strftime('%s','now')*1000),
    ('mt-trial', 'trial-month', '1-Month Trial', 'Try our club workouts free for 30 days.', 0, 'month', 1, strftime('%s','now')*1000)
  ON CONFLICT(slug) DO NOTHING;

  -- 3. Starter Mailing Lists (or manage anytime in /admin -> Tiers & Lists)
  INSERT INTO mailing_lists (id, slug, name, description, default_subscribed, created_at)
  VALUES
    ('ml-general', 'general', 'Club Announcements', 'Weekly updates, schedule changes, and club news.', 1, strftime('%s','now')*1000),
    ('ml-workouts', 'workouts', 'Workout Alerts', 'Weather updates and poolside/track announcements.', 1, strftime('%s','now')*1000)
  ON CONFLICT(slug) DO NOTHING;
"
```

Once that single command completes, sign in at `https://yourclub.org/admin` to manage **Membership Tiers**, **Mailing Lists**, **Recurring Workouts**, **Waiver Text**, **Custom Profile Fields**, **Calendar Categories**, **Contact Form Departments**, and **Donations** visually — no more SQL needed!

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
2. Clone ClubRoster (or pull the published image `ghcr.io/28raining/clubroster:latest`) and configure `.env`:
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
   Upgrading on Docker is simply `docker compose pull && docker compose up -d` — SQLite migrations run automatically on startup.

### B3. Automated Portable Backups & Encrypted SQLite Backups
- **Portable Backups in `/admin → Settings → Backups` & `/mcp` (Works on Both Cloudflare & Docker):**
  - **Cloudflare Workers + R2 ($0/mo up to 10 GB, zero secrets, $0 egress):**
    1. Run `npx wrangler r2 bucket create <short>-backups`
    2. Uncomment `"r2_buckets": [{ "binding": "BACKUPS_BUCKET", "bucket_name": "<short>-backups" }]` and `"triggers": { "crons": ["*/15 * * * *"] }` in `wrangler.jsonc`, then deploy.
    3. ClubRoster automatically uses this same R2 bucket for **both** daily compressed `.json.gz` backups (default `BACKUP_RETENTION_DAYS=90`, with date-picker inspect/download/restore in `/admin → Settings → Backups` & `/mcp`) **and** the **Media Library** (`/admin → Media`, stored under `media/` for event photos, route maps, and email graphics — or bind a separate `MEDIA_BUCKET` if preferred). On self-hosted Node/Docker, images are stored locally in `MEDIA_LOCAL_DIR` (defaults to `./media`).
  - **Optional Zero-Secret Off-Cloudflare Mirror (GitHub Actions OIDC):**
    - Set `"GITHUB_BACKUP_REPO": "your-org/your-club-repo"` in `wrangler.jsonc` — the scaffolded `.github/workflows/backup.yml` uses GitHub Actions OIDC (`id-token: write`, no API keys!) to pull `GET /api/v1/admin/backup?format=gz` nightly and archive it for 90 days in GitHub Actions Artifacts (or AWS S3 via AWS OIDC if you set `AWS_BACKUP_ROLE_ARN`).
  - **S3-Compatible Storage (AWS S3 / Backblaze B2 / MinIO):** Alternatively set `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY` (and `BACKUP_S3_ENDPOINT` for B2/MinIO).
  - **Migrating to a Vendor-Free VM:** Download any `.json` or `.json.gz` backup from `/admin` (or R2 at $0 egress) and upload it in `/admin → Settings → Backups → Restore from Local Backup File` on your Docker/VM server.
- **Docker Nightly Encrypted SQLite Backups:** `deploy/docker-compose.yml` also includes a nightly backup container (`deploy/scripts/backup.sh`) that runs `sqlite3 .backup`, encrypts the archive with **AES-256-CBC (PBKDF2)**, and uploads it to S3/R2 (and `deploy/scripts/restore.sh` automatically saves a `.pre-restore-*.sqlite` copy before restoring). Test it immediately:
```bash
docker compose -f deploy/docker-compose.yml exec backup /usr/local/bin/backup.sh
```

---

## Stripe Setup (Memberships, Paid Sessions & Donations)

ClubRoster never stores credit card numbers. Stripe handles subscriptions, promo codes, paid clinics, donations, receipts, and self-serve card updates.

### Automated Setup with Stripe CLI (Recommended)
Avoid clicking through the Stripe Dashboard by using the official Stripe CLI installer:

```bash
# 1. Install Stripe CLI (official installer — works on macOS & Linux without Homebrew)
curl -fsSL https://cli.stripe.com/install.sh | sh
stripe login

# 2. Configure the Stripe Customer Portal automatically
stripe billing_portal configurations create \
  --business-profile.headline "Manage your club membership" \
  --features.payment_method_update.enabled=true \
  --features.invoice_history.enabled=true

# 3. Create the Webhook Endpoint and capture its `secret` (whsec_...)
stripe webhook_endpoints create \
  --url "https://yourclub.org/api/v1/billing/webhook" \
  -d "enabled_events[]=checkout.session.completed" \
  -d "enabled_events[]=customer.subscription.updated" \
  -d "enabled_events[]=customer.subscription.deleted" \
  -d "enabled_events[]=invoice.payment_failed"
```

Then copy your Test/Live Secret Key (`sk_test_...` / `sk_live_...`) once from https://dashboard.stripe.com/test/apikeys (request **nonprofit rates** if 501(c)(3)/501(c)(7)) and save both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in your club repo's **GitHub Actions Secrets** (or run `npx wrangler secret put`).

---

## Slack Integration (Free Plan Compatible)

ClubRoster can post session workouts straight into your club's Slack channels using Slack **Incoming Webhooks** — no paid Slack plan required (a single custom Slack App uses just 1 of the Free plan's 10 app slots and can host webhooks for multiple channels).

1. Visit [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From scratch**, name it (e.g. `ClubRoster`), and pick your club's Slack workspace.
2. In the left sidebar, open **Incoming Webhooks** and toggle **Activate Incoming Webhooks** to **On**.
3. Click **Add New Webhook to Workspace**, pick a channel (e.g. `#track-workouts`), and copy the `https://hooks.slack.com/services/...` URL. *(Repeat to add webhooks for additional channels under the same app.)*
4. In ClubRoster `/admin → Settings → Slack Workout Posting`, paste the channel label and webhook URL, optionally select which event categories route to that channel (leave unchecked for a default fallback channel), and click **Send Test** to verify.
5. *(Optional)* You can also set a default fallback webhook via the `SLACK_WEBHOOK_URL` environment variable or Cloudflare secret (`npx wrangler secret put SLACK_WEBHOOK_URL`).

- **Live Cloudflare Analytics in `/admin → Settings → Usage & Quotas`:** Powered automatically by the same single Cloudflare API token (`CF_ACCOUNT_ID` + `CF_API_TOKEN`, synced from `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN`), displaying monthly Workers request counts and D1 read/write headroom alongside your email quota.

---

## Migrating Existing Members & Connecting External AI Assistants (OAuth 2.1 MCP & REST)

Every ClubRoster deployment is self-documenting — an external admin, coach, or AI assistant only needs your club's URL:
- **Built-in Streamable HTTP MCP Server (OAuth 2.1):** `https://yourclub.org/mcp` — paste this single URL into Claude, ChatGPT, Cursor, or Antigravity, sign in with your own Coach or Admin account (Passkey or 6-digit email code), and click **Approve** (no static API keys to copy or leak). Connected apps can be inspected or revoked anytime in `/admin → Settings → AI & MCP`.
- **Agent Quickstart:** `https://yourclub.org/llms.txt`
- **Full OpenAPI 3.1 Spec & Swagger UI:** `https://yourclub.org/api/openapi.json` and `https://yourclub.org/api/docs`

For CSV migrations from a previous platform:
1. Export your existing members CSV from your current club platform.
2. Either connect your AI assistant via **OAuth 2.1 MCP** (`https://yourclub.org/mcp` → `upsert_members` tool) **or** grab a Bearer JWT for a script via `POST /api/v1/auth/magic-link` + `POST /api/v1/auth/verify-code` (`{ "email": "...", "code": "...", "issueBearerToken": true }`).
3. Send rows to `POST /api/v1/admin/members/bulk` (up to **500 members per request**, idempotent by `email`) or `POST /api/v1/admin/members` with `Authorization: Bearer <token>`. Both accept camelCase fields (`firstName`, `lastName`, `status`, `expiresAt`, `customFields`, `waiverAcceptedAt`) **and** snake_case CSV columns exported by `GET /api/v1/admin/export/members?format=csv` (`first_name`, `last_name`, `membership_status`, `expires_at`, `custom_fields_json`), automatically coercing empty strings (`""`) to `null`.
4. *(Cloudflare note)* If scripting in Python against a `.workers.dev` or Cloudflare-proxied domain, pass a custom `User-Agent` header (e.g. `User-Agent: ClubRoster-Client/1.0`) because Python's default `urllib` User-Agent can trigger an HTTP 403 at Cloudflare's edge.
