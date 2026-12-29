# Build Your Club Website with ClubRoster (AI Agent Guide)

Give this file to **Claude Code**, **Codex**, or **Antigravity** to design, build, test, and deploy your club's entire website on top of ClubRoster.

> **Suggested starting prompt:**
> *"Build and deploy a website for my club using https://github.com/28raining/clubroster"*

---

## Step 0: Account Setup & Linking Checklist (Do This First!)

Before writing code or deploying, check and guide the organizer through connecting their external accounts:

1. **Cloudflare Account (Free Plan — $0/month, required for Workers + D1 hosting):**
   - Check `npx wrangler whoami`. If not signed in, guide the organizer to create a **free** Cloudflare account at https://dash.cloudflare.com (no credit card required — includes 100,000 req/day + 5 GB D1 database) and run `npx wrangler login`.
2. **Email Account (Resend Free — $0/month default, or Cloudflare Paid $5/month):**
   - **Default ($0/month):** Create a free account at https://resend.com (3,000 emails/month free, up to 100/day), verify the club's sending domain, and store `RESEND_API_KEY` in GitHub Actions Secrets (with `EMAIL_PROVIDER: "resend"` in `wrangler.jsonc`).
   - **All-in-one upgrade ($5/month Cloudflare Workers Paid):** If the club prefers a single provider or sends single-day announcements to >100 members, set `EMAIL_PROVIDER: "cloudflare"`, uncomment `"send_email": [{ "name": "SEND_EMAIL" }]` in `wrangler.jsonc`, and run `npx wrangler email sending enable <domain>` (includes 3,000 emails/month with no daily cap).
3. **Stripe Account (optional to start — automate with Stripe CLI!):**
   - Ask whether the club already has a Stripe account.
   - If **yes** (or after they create a free Stripe account, noting **501(c)(3) / 501(c)(7) nonprofit fee discounts** when going live), automate setup via the official Stripe CLI installer (do **not** assume Homebrew):
     ```bash
     curl -fsSL https://cli.stripe.com/install.sh | sh
     stripe login
     # Automate Customer Portal + Webhook creation (captures whsec_... directly):
     stripe billing_portal configurations create --business-profile.headline "Manage your club membership" --features.payment_method_update.enabled=true --features.invoice_history.enabled=true
     stripe webhook_endpoints create --url "https://<worker-url>/api/v1/billing/webhook" \
       -d "enabled_events[]=checkout.session.completed" \
       -d "enabled_events[]=customer.subscription.updated" \
       -d "enabled_events[]=customer.subscription.deleted" \
       -d "enabled_events[]=invoice.payment_failed"
     ```
   - **Only 1 manual copy-paste:** Because Stripe CLI stores its session in the OS Keychain and does not print `sk_test_...`, ask the organizer to copy their Test/Sandbox Secret Key once from https://dashboard.stripe.com/test/apikeys.
   - **Recommended secret storage:** Keep `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SESSION_SECRET`, and `JWT_SECRET` in **GitHub Actions Secrets** (`Settings → Secrets and variables → Actions`) in the club's repo — the scaffolded `.github/workflows/deploy.yml` syncs them straight to Cloudflare Workers via `wrangler secret bulk` on every deploy (easy to maintain and rotate in one place!).
   - If they prefer to skip Stripe for now, ClubRoster automatically runs its built-in **Mock Checkout** until `STRIPE_SECRET_KEY` is added.
4. **Portable Daily Backups (Cloudflare R2 — $0/month up to 10 GB, zero secrets, $0 egress):**
   - Ask before launch whether they want automated daily portable JSON backups (recommended!).
   - **Zero-secret R2 setup:** Run `npx wrangler r2 bucket create <short>-backups`, uncomment the `r2_buckets` (`BACKUPS_BUCKET`) and `triggers` (`crons`) blocks in `wrangler.jsonc`, and deploy. ClubRoster automatically saves daily compressed `.json.gz` snapshots (90-day retention by default) and lets admins pick any date, download it to inspect, or restore in `/admin → Settings → Backups` and via `/mcp` — always saving a `Pre-Restore Snapshot` first.
   - **Optional off-Cloudflare mirror (zero secrets via GitHub OIDC):** Set `"GITHUB_BACKUP_REPO": "owner/repo"` in `wrangler.jsonc` — the scaffolded `.github/workflows/backup.yml` uses GitHub Actions OIDC (`id-token: write`, no API keys!) to archive nightly `.json.gz` backups to GitHub Actions Artifacts (90 days) or AWS S3 via AWS OIDC.
   - **Vendor-free VM portability:** Because every backup is a portable `.json.gz` (and R2 has $0 egress), the club can download a backup anytime and restore directly onto a single self-hosted Docker/SQLite VM with zero lock-in.

### Opinionated Defaults (Do NOT Overwhelm the Organizer!)
- **Default to the $0/month stack: Cloudflare Workers Free + D1 Free + Resend Free (`EMAIL_PROVIDER: "resend"`) + Stripe Test Mode** — do **not** ask the organizer to choose between mock checkout, dev-inbox, Resend, Postmark, or Cloudflare Email unless they specifically mention sending >100 emails/day (in which case recommend Cloudflare Paid $5/mo with `EMAIL_PROVIDER: "cloudflare"`). Keep `ENABLE_DEV_INBOX: "true"` during initial beta testing so `/dev-inbox` captures sign-in codes safely before `RESEND_API_KEY` is added; switch `ENABLE_DEV_INBOX: "false"` before public launch.
- **Auto-derive the Cloudflare Worker name and D1 database name** from the club's short name (e.g., `<short>-clubroster` and `<short>-db`) — do **not** ask the organizer to invent infrastructure names.

---

## Step 1: Interview the Club Organizer

Ask the organizer these concise questions all at once:

1. **Club identity**: Club name, short abbreviation (e.g., `TDC`), primary sport(s) or activity, city/region, and domain name (if they have one).
2. **Look & feel**: Brand colors, logo/photos (if available), and any existing website URL to draw inspiration or copy text from.
3. **Pages needed**: Common set: Home, About, Training/Event Calendar, Join / Membership, Members Area, Donate / Sponsors, Contact Us.
4. **Membership tiers & pricing**: Tier names, billing interval (annual, monthly, one-time, or fixed seasonal expiration date), price, and any custom profile fields to collect (e.g., emergency contact, federation #, jersey size).
5. **Sample schedule & categories**: Weekly recurring workouts or upcoming events (including non-workout categories like `social`, `race`, `volunteer`, `board`, or `program`).
6. **Existing members**: Do they have an exported member CSV from a previous platform to migrate later?

---

## Step 2: Build the Club's Static Website (Keep It Decoupled)

Create a **separate Git repo** for the club with all public static files inside a **`site/`** subdirectory — **never fork or modify ClubRoster's backend or SDK** so the club gets one-command upgrades cleanly:

```text
myclub-website/
├── package.json        # depends on "clubroster": "^0.3.0"
├── wrangler.jsonc      # club-specific Worker name, D1 database_id, and vars
└── site/               # pure static HTML, CSS, and optimized images
    ├── index.html
    ├── calendar.html
    ├── join.html
    ├── members.html
    ├── contact.html
    └── assets/
```

### Non-Negotiable Architecture Rules
1. Keep the club's website **pure static HTML, CSS, and images** inside `site/`.
2. **Optimize images before deploying:** If migrating photos from a legacy club platform, resize and compress large images (e.g., max 1600px wide, WebP/JPEG quality ~80) so Workers Static Assets stay fast and lightweight.
3. Include `<script src="/sdk/clubroster.js" defer></script>` in `<head>` on every HTML page.
4. Communicate with ClubRoster **only** through `<cr-*>` Web Components (or `/api/v1/*`). Never import files from `apps/api`.
5. Match the club's brand by overriding `--cr-*` CSS custom properties in `styles.css` rather than editing `packages/sdk`.
6. Link coaches to `/coach` and board admins to `/admin` (also surfaced automatically in `<cr-auth>` once signed in).

### Drop-in Components Reference

Use `examples/demo-club/` as a complete working template. Drop these tags directly into your HTML pages:

| Component | HTML Tag | Where to Place It | Optional Attributes |
| :--- | :--- | :--- | :--- |
| **Member Sign-In** | `<cr-auth></cr-auth>` | Top navigation bar on every page (Passkeys + email magic link/code) | — |
| **Training & Event Calendar** | `<cr-calendar></cr-calendar>` | Calendar page & homepage preview (auto-discovers all club categories) | `category="swim"`, `categories="swim,bike,run,social"`, `limit="3"`, `filters="false"`, `grid="false"` |
| **Membership Sign-Up** | `<cr-join></cr-join>` | Join / Renew page (dynamic custom fields & waiver from Site Settings) | — |
| **Club Announcements** | `<cr-announcements></cr-announcements>` | Homepage or News page | `limit="5"` |
| **Contact Form** | `<cr-contact></cr-contact>` | Contact Us page (supports department dropdown from Site Settings) | — |
| **Member Profile & Passkeys** | `<cr-member-profile></cr-member-profile>` | Members Area page | — |
| **Member Directory** | `<cr-directory></cr-directory>` | Members Area page | — |
| **Nonprofit Donations** | `<cr-donate></cr-donate>` | Donate / Support page | `note="Custom tax-deductible note"` |
| **Members-Only Gate** | `<cr-members-only>...</cr-members-only>` | Wrap any static HTML (Slack links, sponsor codes, volunteer signups) | `require-active="true"`, `heading="..."`, `message="..."` |
| **Board & Leadership** | `<cr-board></cr-board>` | About / Board of Directors page (live list of custom roles & assigned members) | `contact-url="/contact.html"` |

### Theme Customization (`styles.css`)

```css
:root {
  --cr-accent: #0284c7;
  --cr-text: #0f172a;
  --cr-muted: #64748b;
  --cr-surface: #ffffff;
  --cr-border: #e2e8f0;
  --cr-radius: 12px;
  --cr-font: system-ui, -apple-system, sans-serif;
}
```

---

## Step 3: Preview Locally

- **With the decoupled `clubroster` package (recommended):**
  ```bash
  npx clubroster dev
  ```
- **Or from a monorepo checkout:**
  ```bash
  CLUB_SITE_DIR=../myclub-website/site WRANGLER_CONFIG=wrangler.myclub.jsonc pnpm dev:cf
  ```

Verify the full flow before deploying:
- [ ] All public pages render cleanly on desktop and mobile.
- [ ] Signed-out visitors see redacted event times/locations, announcement bodies, and `<cr-members-only>` blocks.
- [ ] Signing in via `/dev-inbox` (or Passkey) reveals full calendar details, lets active members register/unregister, and completes checkout for paid clinics or donations.
- [ ] `/coach` shows the mobile check-in & walk-up deck; `/admin` loads cleanly with **Tiers & Lists** and **Site Settings**.

---

## Step 4: Deploy to Production (Cloudflare Workers + D1)

1. **Create a fresh D1 database** with the auto-derived name (`--update-config=false` prevents Wrangler v4 from overwriting `"binding": "DB"`!):
   ```bash
   npx wrangler d1 create <short>-db --update-config=false
   ```
2. **Start from `wrangler.club.example.jsonc`** (never reuse the demo `wrangler.jsonc`'s `database_id` or midnight reset cron!):
   - Set `"name": "<short>-clubroster"`, `"database_name": "<short>-db"`, `"database_id": "<returned-id>"`, and keep `"binding": "DB"`.
   - Set `CLUB_NAME`, `CLUB_SHORT_NAME`, `CLUB_DOMAIN`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `EMAIL_PROVIDER: "resend"` (or `"cloudflare"` if using Workers Paid $5/mo), `DEMO_MODE: "false"`, `AUTO_SEED: "false"`.
3. **Create ONE Cloudflare API Token & store production secrets (recommended: GitHub Actions Secrets synced via `wrangler secret bulk`):**
   - At `https://dash.cloudflare.com/profile/api-tokens`, create **one** token with: `Workers Scripts:Edit`, `D1:Edit`, `Account Analytics:Read`, `Email Routing Addresses:Edit`, `Zone:Read`, `Zone Settings:Read`, and `Email Routing Rules:Read`.
   - Save it once as `CLOUDFLARE_API_TOKEN` (+ `CLOUDFLARE_ACCOUNT_ID`) in GitHub Actions Secrets — the scaffolded `deploy.yml` automatically syncs it to your Worker as `CF_API_TOKEN` / `CF_ACCOUNT_ID` alongside your other secrets:
   ```bash
   npx wrangler secret put CF_ACCOUNT_ID    # Same as CLOUDFLARE_ACCOUNT_ID
   npx wrangler secret put CF_API_TOKEN     # Same single token as CLOUDFLARE_API_TOKEN
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put JWT_SECRET
   npx wrangler secret put RESEND_API_KEY   # Required when EMAIL_PROVIDER="resend"
   # Optional until ready for Stripe Test/Live Mode:
   npx wrangler secret put STRIPE_SECRET_KEY
   npx wrangler secret put STRIPE_WEBHOOK_SECRET
   ```
4. **Apply migrations & deploy:**
   - **Decoupled repo:** `npx clubroster deploy` (safely copies `site/`, applies pending D1 migrations with `-y`, and deploys!)
   - **Monorepo checkout:**
     ```bash
     npx wrangler d1 migrations apply <short>-db --remote -y -c wrangler.<short>.jsonc
     CLUB_SITE_DIR=../myclub-website/site WRANGLER_CONFIG=wrangler.<short>.jsonc pnpm deploy:cf
     ```
5. **Bootstrap the club** (see `docs/SETUP_GUIDE.md` for copy-paste SQL): insert the first Board Admin user + active membership + waiver acceptance, then configure Membership Tiers, Mailing Lists, Email Aliases, Waiver text, Calendar Categories, Contact Departments, and Recurring Workouts right inside `/admin`!

---

## Step 5: Migrate Existing Members (Optional)

If the club is moving from another platform and has a member CSV export:
1. Connect your AI assistant to `https://<your-club-domain>/mcp` via **OAuth 2.1** (sign in with your Board Admin account — see `/admin → Settings → AI & MCP`), or obtain a Bearer JWT via `POST /api/v1/auth/magic-link` + `POST /api/v1/auth/verify-code` (`issueBearerToken: true`).
2. Call `upsert_members` via MCP (or `POST /api/v1/admin/members/bulk`, up to 500 members per call — idempotent by `email`, accepts camelCase or snake_case columns, `status`, `expiresAt`, `memberTypeSlug`, `role`, `customFields`, and **`waiverAcceptedAt`** so `/coach` shows waivers on file).
3. Verify the roster in `/admin → People`.
