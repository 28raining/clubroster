# Board Admin Guide

This guide is for club presidents, treasurers, membership directors, and board volunteers using the **Board Admin Panel** (`/admin`).

## 1. Signing In
1. Go to `https://yourclub.org/admin` (or sign in from your club's homepage and click **Admin** in the top bar).
2. Enter your board email address — ClubRoster emails you a one-click sign-in link and a 6-digit code.
3. You stay signed in for **90 days** on that device (no password to remember).
4. **Optional one-tap sign-in:** Right after signing in on a supported device, ClubRoster offers a quick 1-step prompt to save a **Passkey** (Face ID, Touch ID, or Windows Hello) for instant 1-tap sign-in next time. You can also manage passkeys anytime in the top bar or Members Area.

## 2. Managing Members, Multiple Admins & Board Positions
In the **People** tab, you can:
- See live counts of **Active**, **Pending**, **Expired**, **Canceled**, and **Deleted** members (members automatically become **Expired** the moment their expiration date passes — no manual status updates needed; click any top summary card to jump straight to that view), view each member's **Membership Tier** directly in the roster, filter by **Membership Tier** (with live per-tier counts composable with status), and search instantly by name, email, phone, tier, or club role.
- Click the **Edit** icon on any member to update their name, email address, phone number, access level, membership tier, start/expiry dates, board/club positions, custom profile fields, directory opt-in, or email bounce status.
- Change any member's access level right from the table (**Member**, **Coach**, or **Admin**) — clubs can have as many **Admins** and **Coaches** as needed (ClubRoster prevents accidentally removing or deleting yourself or the last remaining admin).
- Soft-delete inactive or duplicate members into the **Deleted** section (deleted members cannot sign in or receive club emails, and can be restored anytime from **People → Deleted** — permanent deletion is never exposed in the UI or MCP).
- See each member's assigned email aliases/groups and click **Export CSV** anytime to download a complete backup spreadsheet of your roster (including membership tier, start date, expiry date, and assigned aliases for clean round-trip imports).

## 3. Scheduling Workouts, Recurring Series & Paid Clinics
In the **Calendar** tab:
- Create one-off events or **recurring weekly, biweekly, or monthly series** (up to 52 sessions at once) for regular swims, track nights, group rides, socials, races, or board meetings.
- Click the **Edit** icon on any event to update its title, category, location, date/time, capacity, price, membership requirement, attached photos/maps, description, or weekly workout notes — for recurring series, choose **This event only** or **This & all future events in series** (time edits shift all future occurrences cleanly).
- **Event Photos & Route Maps:** Click **+ Add / Upload Image** inside Create Event or Edit Event to attach route maps, venue photos, or flyers directly from your club's **Media Library** (or upload a new one on the spot), reorder them, and show a clickable zoomable gallery on event cards.
- **Multi-Activity Events (e.g., Race vs. Volunteer):** Add multiple activity options to any event — each with its own name, member price, optional guest price, capacity, optional **start/end time window**, optional **per-activity access override** (*Inherit event*, *Members only*, or *Open to guests*), and shift note — and optionally allow members to sign up for more than one activity (e.g., morning setup volunteer + race). Coaches can filter `/coach` rosters by activity, and admins can email a specific activity group under **Emails → Send & Drafts → Event Registrants**.
- **Past Sessions Archive:** Past events are always preserved in your database. Switch between **Upcoming** and **Past Sessions** in **Admin → Calendar** (or browse **Past** / click any past event pill on the Monthly Calendar to view a read-only Event Details modal) to review past attendance, email attendees post-event, or duplicate a past session.
- Click the **Duplicate** icon on any event to copy its details (+7 days) into the Create Event form, click the **Email** icon to message confirmed registrants directly, or click **Post to Slack** to announce an event in Slack immediately (or set **Auto-post 12h/24h/48h before** when a Cron Trigger is enabled).
- **Cancel vs. Delete Events (+ Notifications & Stripe Refunds):**
  - Click **Cancel** to mark a single session (or all future occurrences in a series) as **Canceled** — it stays visible on the club calendar (and `.ics` feeds with `STATUS:CANCELLED`) with a **Canceled** badge and optional reason, closes registration, can email all registered attendees, post a cancellation notice to Slack, and automatically refund paid registrations via Stripe. Canceled events can be **Restored** anytime.
  - Click the **Delete** trash icon to permanently remove an event from the calendar (with optional attendee email, Slack notice, and Stripe refunds before deleting; past accounting transactions are always preserved).
- **Per-Event Visibility:** Choose visibility on each event individually: **Visible to everyone** (full details public & included in the public `.ics` feed), **Visible to everyone, details to members only** (title, description, and price public; date/time, location, and roster hidden until signed in), or **Visible to members only** (hidden completely until signed in).
- **Capacity & Capped Waitlists (24-Hour Offers):** Set optional capacity limits and a **Max Waitlist** length (defaults to `0`, meaning full events simply close registration). When `Max Waitlist > 0`, both free and paid events allow waitlisting with no upfront charge; if a spot opens, ClubRoster emails the next person in line and holds the spot for **24 hours** to claim (and pay if paid) or decline, automatically cascading to the next waitlisted person if declined or expired.
- **Guests & Separate Guest Pricing:** You can enable **Allow signed-in members to bring guests (+1)** (with an optional **Guest Price** different from the member price, e.g., Free for members / \$20 for guests, and an optional max guests per member) and/or **Allow non-member guests to self-register & sign a waiver** (also using the Guest Price). Members can add guests during registration in one combined Stripe checkout or anytime afterward via **+ Add Guest**, and guests appear on `/coach` labeled **Guest of [Member Name]**. You can also check **Require all attendees (including club members) to sign an event-specific waiver** and upload a PDF or text waiver (member-invited guests with an email automatically receive a 1-click online waiver signing link).

## 4. Sending Club Emails, Mailing Lists & Email Aliases (`@yourclub.org`)
In the **Emails** tab, you have three sections:

### Send & Drafts
- Write your message using the formatting toolbar (headings, bold/italic text, bullet lists, links, and **Insert Image** straight from your club's **Media Library** or via external URL), preview it in **Desktop** or **Mobile** view (with your club's live email theme & logo), and click **Send Test Email to Me** to verify how it looks before sending.
- Choose your audience: **All Active Members**, **Expiring Soon (Renewal Window)** (next N days), **Expired Members**, a specific **Mailing List**, a specific **Membership Tier** (e.g. Trial members), a specific **Email Alias / Group** (e.g. `board`), or **Event Registrants**.
- **Save Draft** to finish later, **Schedule Send** for a future date and time (dispatched automatically when Cloudflare Workers Cron Triggers are enabled, or manually via **Run Due Automations Now**), or click **Send Now**. Manage saved drafts and upcoming scheduled emails in the **Drafts & Scheduled Emails** section (drafts are never shown publicly).
- Click **Preview Email** on any item under **Recent Sent Announcements** to inspect the full rendered email body, formatting, images, and links right inside `/admin`.
- ClubRoster delivers messages directly to members' inboxes, skips bounced email addresses, and honors one-click unsubscribes (including Gmail/Apple Mail RFC 8058 one-click unsubscribe) across both mailing lists and club-wide blasts (`All Active Members`, `Expired`, `Expiring Soon`, tiers, and groups). For urgent club or safety notices (like a pool closure or bylaws vote), admins can check **Include unsubscribed members** in the email composer to reach everyone in the selected audience regardless of opt-out preference. Members can re-subscribe anytime from the confirmation page or their Members Area profile, and admins can see and edit **Unsubscribed** status under **People**.

### Mailing Lists
- Create or remove **Mailing Lists** (e.g., Masters Swim, Weekend Rides, Volunteers) and choose whether new members are subscribed automatically.

### Email Aliases (`@yourclub.org`)
- Create custom club addresses like `president@yourclub.org`, `treasurer@yourclub.org`, or multi-member group aliases like `board@yourclub.org` and assign members from your roster.
- **Single source of truth:** After a one-time Cloudflare Email Routing Catch-All setup pointing to your ClubRoster Worker (works free alongside both **Resend** and **Cloudflare Email Sending**), incoming mail is routed live from ClubRoster's database, and unknown or vacant addresses are rejected automatically. When board officers rotate each year, simply swap the assigned member in `/admin`.
- **Live Setup Status & Verification Badges:** When `CF_ACCOUNT_ID` and `CF_API_TOKEN` are configured, ClubRoster checks whether Cloudflare Email Routing and the Catch-All Worker rule are active, shows live Resend domain verification status, displays a **Verified / Pending / Unverified** badge next to each assigned member, and offers a 1-click **Send Verify** button to trigger Cloudflare's destination confirmation email.
- Toggle **Add to Contact Form** on any alias to also route website Contact Us inquiries to whoever currently holds that alias without exposing personal email addresses publicly.

## 5. Media Library (Photos, Route Maps & Flyers)
In the **Media** tab:
- Drag and drop or upload JPEG, PNG, WebP, or GIF images (automatically resized in the browser to `<= 1600px` and stored in your club's Cloudflare R2 bucket or self-hosted disk — keeping your database fast and lightweight).
- Tag images as **Events**, **Emails**, or **General**, add alt text/captions, search or filter by tag, copy permanent image URLs, see which events currently use each image (**Used by X event(s)**), and safely delete unused images.
- Reuse images seamlessly from the **+ Add / Upload Image** picker inside **Calendar → Create/Edit Event** and **Insert Image** inside **Emails → Send & Drafts**.

## 6. Settings (General, Backups, AI & MCP, and Usage & Quotas)
In **Settings**, your board can customize:
- **Privacy Controls (Non-Member Visibility):** Toggle whether signed-out visitors can see club announcement titles and message bodies. Event visibility is set per event in **Calendar**.
- **Page-Level Visibility Rules:** Restrict individual club pages (such as `/kit.html` or `/volunteers/*`) to **Signed-In Members Only** or **Active Members Only**.
- **Email Branding & Theme:** Pick a preset or customize your club's HTTPS PNG/JPG logo, header background/text colors, link/button accent color, and email footer note with a live preview (automatically applied to club announcements, test emails, renewal reminders, and sign-in emails).
- **Automated Membership Renewal Reminders & Schedules:** Enable automated pre-expiry reminders (e.g. 30 and 7 days before expiration) and an optional post-expiry follow-up email with a direct renewal link — each milestone is tracked so members are never double-emailed. Enable the optional Cloudflare Workers Cron Trigger in `wrangler.jsonc` (included free) to run renewal reminders, scheduled emails, and Slack auto-posts automatically, or click **Run Due Automations Now** anytime.
- **Coach Deck Check-In:** Turn check-in buttons on or off on `/coach`.
- **Liability Waiver:** Update your club's waiver text and version number shown on the Join page.
- **Calendar Categories:** Add or remove event categories (such as Social, Race, Volunteer, Board, or Training Programs).
- **Custom Member Profile Fields:** First Name, Last Name, Email, Phone, and **Gender** (plus automatic **Last Sign-In** tracking) are built-in. Add up to 30 extra text, dropdown, phone, email, or date fields — or use one-click presets for **Mailing Address**, **Structured Emergency Contact**, **Nickname**, and **Shirt / Kit Size** — collected on the Join page and Member Profile.
- **Contact Form Recipients:** Route Contact Us messages to different board officers or coaches via a department dropdown without exposing their email addresses publicly.
- **Members Area Community Buttons (Slack & Strava):** Toggle "Join Club Slack" and "Join Club on Strava" buttons inside the Members Area (only visible to signed-in active members, coaches, and admins so private Slack invite links are never exposed publicly).
- **Slack Workout Posting (Free Plan Compatible):** Add one or more Slack Incoming Webhooks (with built-in 60-second setup steps right inside Site Settings, optional per-category routing like `run` → `#track`, and one-click **Send Test**) so coaches can share workouts straight to Slack from `/coach`.
- **Club Donations:** Turn nonprofit donations on or off, set suggested amounts, and customize your tax-deductible note.

## 7. Money (Transactions & Membership Tiers), Charts, Usage & Quotas, and Backups
- **Payments, Membership Tiers & Treasurer CSV Export:** The **Money** tab has two subtabs:
  - **Transactions:** Lists membership dues, paid session charges, and club donations processed through Stripe, with date-range and transaction-type filters, live Gross / Estimated Stripe Fee / Estimated Net summary totals, and a one-click **Export Accounting CSV** button for treasurer reconciliation. Refunds, receipts, and nonprofit billing settings are managed in your club's Stripe Dashboard.
  - **Membership Tiers:** Create, **Edit** (click the pencil icon on any tier to update name, price, billing interval, Stripe Price ID, sale window, fixed expiry, or description), or hide **Membership Tiers** (annual, monthly, one-time, free trials, or seasonal tiers with a fixed calendar expiration date).
- **Charts & Club Insights:** Open the **Charts** tab in `/admin` (with `6 Months / 12 Months / All Time` views) to track active membership over time and monthly new joins, upcoming 6-month renewal forecasts, monthly revenue by stream (memberships, paid events, donations), session attendance by month and sport category, and roster breakdowns by tier, gender, and recent sign-in engagement.
- **Usage & Quotas:** Under **Settings → Usage & Quotas**, track monthly emails sent (club announcements plus sign-in links/codes) against your club's configurable monthly warning threshold (default 3,000/month), view live database record counts, check if external email delivery recently fell back to `/dev-inbox`, and view live Cloudflare Workers & D1 usage (powered by your club's single Cloudflare API token).
- **Backups & One-Click Restore:** Under **Settings → Backups**, click **Back Up Now** or **Download Current Snapshot (.json)** anytime. When Cloudflare R2 (free up to 10 GB, zero secrets), S3-compatible storage, or self-hosted local storage is enabled, ClubRoster saves daily portable `.json.gz` snapshots automatically — pick any saved date from the dropdown to inspect record counts, download that date's `.json` to review it first, or restore it (also available to admins via MCP `list_backups` / `create_backup` / `inspect_backup` / `restore_backup`). Every restore automatically saves a **Pre-Restore Snapshot** of your current database first so you can undo immediately, and the same backup file can be restored on either Cloudflare or a self-hosted VM.

## 8. Connecting AI Assistants & Migrating Members (Settings → AI & MCP — OAuth 2.1)
In **Settings → AI & MCP**, copy your club's MCP URL (`https://yourclub.org/mcp`) and paste it into Claude, ChatGPT, Cursor, or Antigravity:
- **Zero static API keys:** You (or a coach) sign in securely in your browser with your own Passkey or 6-digit email code via **OAuth 2.1** and click **Approve**. Permissions automatically match your club role (coaches get workout/Slack tools; admins get member import, usage, and full tools).
- **Revoke anytime:** View all connected AI apps and revoke access in one click from `/admin → Settings → AI & MCP`.
- **Migrating from a previous platform:** Connect your AI assistant via MCP (uses `upsert_members`, up to 500 members per call) or share your `/llms.txt` and `/api/openapi.json` URLs with a technical volunteer.
