# ClubRoster Self-Hosting & New Club Setup Guide

This guide walks a club board member or technical volunteer through setting up every external account and deploying a brand-new club on your own cloud VM.

**Typical monthly cost for a ~400-member club:** ~\$7–\$15/month total (VM + backups + email), plus standard Stripe processing fees (2.9% + \$0.30).

---

## 1. Provision a Cloud VM & Harden SSH

Pick any cloud provider with a basic Ubuntu 24.04 LTS VM (**2 vCPU, 2–4 GB RAM, 40 GB SSD** is plenty for thousands of members):
- **Hetzner Cloud** (`CPX11` or `CX22`, ~\$5–\$7/mo)
- **DigitalOcean** (Basic Droplet, \$12/mo)
- **Linode / Akamai** or **AWS Lightsail** (\$10–\$12/mo)

Add your SSH public key during VM creation, then SSH in and install Docker + firewall rules:

```bash
ssh root@YOUR_VM_IP

# Create non-root deploy user
adduser deploy
usermod -aG sudo deploy
rsync --archive --chown=deploy:deploy ~/.ssh /home/deploy

# Enable firewall (SSH, HTTP, HTTPS only)
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# Install Docker & Compose plugin
curl -fsSL https://get.docker.com | sh
usermod -aG docker deploy
```

Re-connect as `deploy@YOUR_VM_IP` for all remaining steps.

---

## 2. Point Your Domain DNS

In your domain registrar (Cloudflare, Namecheap, Route 53, Porkbun):
1. Create an **`A` record** for `@` (e.g., `yourclub.org`) pointing to `YOUR_VM_IP`.
2. Create an **`A` record** (or `CNAME`) for `www` pointing to `YOUR_VM_IP`.

> **Note:** Caddy automatically provisions and renews Let's Encrypt HTTPS certificates once DNS resolves to your VM. No manual certbot setup is needed.

---

## 3. External Account #1 — Stripe (Memberships & Paid Sessions)

ClubRoster never stores credit card numbers. Stripe handles annual subscriptions, promo codes, paid clinics, receipts, and self-serve card updates.

1. Create a Stripe account for your club (if your club is a 501(c)(3) / 501(c)(7), request nonprofit rates if eligible).
2. In Stripe Dashboard → **Developers → API keys**, copy your **Secret key** (`sk_live_...` or `sk_test_...`) into `.env` as `STRIPE_SECRET_KEY`.
3. Enable the **Customer Portal**:
   - Go to **Settings → Billing → Customer portal** and click **Activate link** so members can update expired cards and download receipts from `/members.html`.
4. Create a **Webhook Endpoint**:
   - Go to **Developers → Webhooks → Add endpoint**.
   - **Endpoint URL**: `https://yourclub.org/api/v1/billing/webhook`
   - **Events to listen for**:
     - `checkout.session.completed`
     - `customer.subscription.updated`
     - `customer.subscription.deleted`
     - `invoice.payment_failed`
   - Copy the **Signing secret** (`whsec_...`) into `.env` as `STRIPE_WEBHOOK_SECRET`.
5. *(Optional)* Create **Coupons / Promotion Codes** in Stripe — checkout automatically allows promo codes.

---

## 4. External Account #2 — Transactional Email (Magic Links & Full-Body Announcements)

Never send bulk club announcements directly from your VM IP (they will land in spam). Connect one of these low-cost providers (all have generous free or \$10–\$15/mo tiers):

### Option A: Resend (Easiest)
1. Sign up at [resend.com](https://resend.com) and add your club domain (`yourclub.org`).
2. Add the **SPF, DKIM, and DMARC** DNS records Resend gives you at your registrar and click **Verify**.
3. Create an API key and set in `.env`:
   ```env
   EMAIL_PROVIDER=resend
   RESEND_API_KEY=re_xxxxxxxxx
   EMAIL_FROM="Your Club Name <noreply@yourclub.org>"
   EMAIL_REPLY_TO="board@yourclub.org"
   ```

### Option B: Postmark
1. Verify your sender domain at [postmarkapp.com](https://postmarkapp.com).
2. Set in `.env`:
   ```env
   EMAIL_PROVIDER=postmark
   POSTMARK_SERVER_TOKEN=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
   EMAIL_FROM="Your Club Name <noreply@yourclub.org>"
   ```

### Option C: Amazon SES (Cheapest at Scale — ~\$0.10 per 1,000 emails)
1. Verify your domain in SES, request production access, create SMTP credentials.
2. Set `EMAIL_PROVIDER=smtp`, `SMTP_HOST=email-smtp.us-west-2.amazonaws.com`, `SMTP_PORT=587`, `SMTP_USER`, `SMTP_PASS`.

### Bounce Tracking ("Bad Emails")
Point your email provider's hard-bounce webhook (or a tiny relay) to:
```text
POST https://yourclub.org/api/v1/comms/webhooks/bounce
Header: X-Webhook-Secret: <EMAIL_WEBHOOK_SECRET>
Body:   { "email": "bounced@example.com", "reason": "hard_bounce" }
```
ClubRoster flags the member as bounced and automatically skips them on future announcements.

---

## 5. External Account #3 — Automated Off-VM Backups

ClubRoster includes a nightly backup container (`deploy/scripts/backup.sh`) that dumps PostgreSQL, encrypts the archive with **AES-256-CBC (PBKDF2)**, and uploads it off-VM.

1. Create a private bucket on **Cloudflare R2** (10 GB free/month) or **Backblaze B2** (pennies/month) or **AWS S3**.
2. Create an S3-compatible access key restricted to that bucket.
3. Generate a strong backup passphrase and store a copy in your board password manager (e.g., 1Password / Bitwarden):
   ```bash
   openssl rand -base64 32
   ```
4. Set in `.env`:
   ```env
   BACKUP_ENCRYPTION_PASSPHRASE=your-strong-passphrase
   BACKUP_S3_BUCKET=yourclub-backups
   BACKUP_S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
   AWS_ACCESS_KEY_ID=...
   AWS_SECRET_ACCESS_KEY=...
   ```

### Test Backup & Restore Immediately
```bash
docker compose -f deploy/docker-compose.yml exec backup /usr/local/bin/backup.sh
# Verify a new .dump.enc file appears in ./backups and your R2/B2/S3 bucket!
```

---

## 6. Deploy ClubRoster & Launch Your New Club

1. Clone ClubRoster on the VM:
   ```bash
   git clone https://github.com/YOUR_ORG/clubroster.git ~/clubroster
   cd ~/clubroster
   cp .env.example .env
   ```
2. Generate strong secrets and edit `.env`:
   ```bash
   openssl rand -hex 32   # use for SESSION_SECRET
   openssl rand -hex 32   # use for JWT_SECRET
   openssl rand -hex 24   # use for POSTGRES_PASSWORD
   ```
   Set `CLUB_NAME`, `CLUB_SHORT_NAME`, `CLUB_DOMAIN`, `APP_URL=https://yourclub.org`, Stripe keys, Email keys, and Backup settings.
3. Point `CLUB_SITE_DIR` in `.env` at your club's own static HTML directory (for example, a separate Git repo cloned to `/home/deploy/svtc-website/site` — or leave default `../examples/demo-club` while testing).
4. Deploy:
   ```bash
   ./deploy/scripts/deploy.sh
   ```
5. Bootstrap your first Board Admin account (replace email/name):
   ```bash
   docker compose -f deploy/docker-compose.yml exec postgres psql -U clubroster -d clubroster -c "
     WITH u AS (
       INSERT INTO users (email, first_name, last_name, role)
       VALUES ('president@yourclub.org', 'Alex', 'Morgan', 'admin')
       ON CONFLICT (email) DO UPDATE SET role = 'admin'
       RETURNING id
     )
     INSERT INTO memberships (user_id, status, starts_at, expires_at)
     SELECT id, 'active', now(), now() + interval '1 year' FROM u
     ON CONFLICT (user_id) DO UPDATE SET status = 'active';
   "
   ```
6. Visit `https://yourclub.org/admin`, sign in with your magic link, and configure your club!

---

## 7. Building Your Club's Custom Website (Separate Repo Pattern)

Keep your real club's HTML in its **own small Git repo** (e.g., `svtc-website`) so you never have to fork ClubRoster:

```text
svtc-website/
├── index.html
├── about.html
├── calendar.html
├── sponsorships.html
├── join.html
├── members.html
├── styles.css
└── assets/logo.png
```

Copy `examples/demo-club/` as a starting template, give your AI coding agent `docs/HTML_GUIDELINES.md` + `AGENTS.md`, and deploy HTML edits simply by running `git pull` inside `/home/deploy/svtc-website` on the VM (Caddy serves the updated HTML instantly with zero downtime!).

---

## 8. Migrating Members from ClubExpress (Using an LLM + Admin API)

ClubRoster intentionally omits a brittle CSV importer UI. Instead:
1. Export your members CSV from ClubExpress (`Control Panel → Club → Data Export`).
2. In ClubRoster `/admin → API Keys`, create a temporary key (e.g., `"ClubExpress Migration"`).
3. Inspect the OpenAPI spec at `https://yourclub.org/api/openapi.json` (specifically `POST /api/v1/admin/members`, which is **idempotent by email** — safe to re-run!).
4. Have an LLM write a 30-line Node/Python script to read your ClubExpress CSV and `POST` each active/expired member (including custom fields like USAT # and emergency contact, plus expiration dates) with header `X-API-Key: cr_live_...`.
5. Revoke the temporary API key once migration is verified.
