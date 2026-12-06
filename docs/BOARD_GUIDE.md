# Board Admin Guide

This guide is for club presidents, treasurers, membership directors, and board volunteers using the **Board Admin Panel** (`/admin`).

## 1. Signing In
1. Go to `https://yourclub.org/admin` (or sign in from your club's homepage and click **Admin** in the top bar).
2. Enter your board email address — ClubRoster emails you a one-click sign-in link and a 6-digit code.
3. You stay signed in for **90 days** on that device (no password to remember).
4. **Optional one-tap sign-in:** Once signed in, click **Add Passkey** in the top bar (or in the Members Area) to save Face ID, Touch ID, or Windows Hello for instant sign-in next time.

## 2. Managing Members
In the **Members** tab, you can:
- See live counts of **Active**, **Pending**, **Expired**, and **Canceled** members.
- Search by name or email, filter by membership status, and inspect custom profile fields (such as emergency contact or federation/USAT number).
- Manually add or update a member, change a member's role (**Member**, **Coach**, or **Admin**), or adjust expiration dates.
- Click **Export CSV** (or JSON) anytime to download a complete backup spreadsheet of your club roster.

## 3. Scheduling Workouts & Paid Clinics
In the **Events** tab:
- Create free recurring workouts (e.g., Masters Swim, Group Rides, Track Nights) or paid sessions/clinics (e.g., an Open-Water Clinic with a $25 fee).
- Set optional capacity limits — free sessions automatically open a waitlist when full and promote the next waitlisted athlete if someone unregisters.
- All sessions are **membership-gated** by default so only active members can register, and session times, locations, and rosters stay hidden from visitors who aren't signed in.

## 4. Sending Full-Body Club Announcements
In the **Announcements** tab:
- Write your announcement (supports headings, bold text, bullet lists, and links).
- Choose your audience: **All Active Members**, **Expired Members** (great for renewal reminders), a specific **Mailing List** (e.g., Masters Swim or Bike & Run), or **Event Attendees**.
- ClubRoster delivers the **entire message directly inside the email** so members never have to click through to read it, and automatically skips bounced email addresses and respects one-click unsubscribes.

## 5. Site Settings (Coach Check-In Toggle)
In **Site Settings**:
- Turn **Enable Coach Deck Check-In** on or off depending on whether your coaches actively check athletes in at workouts. When turned off, check-in buttons are hidden on `/coach` while coaches can still view rosters and add walk-ups.

## 6. Payments & Backups
- **Payments:** The **Transactions** tab lists membership dues and paid session charges processed through Stripe. Refunds, receipts, and nonprofit billing settings are managed in your club's Stripe Dashboard.
- **Backups:** Your member database is backed up automatically (30-day point-in-time recovery on Cloudflare, or automated nightly encrypted backups when self-hosted), and you can download a fresh CSV export from `/admin` whenever you like.

## 7. Migrating From a Previous Platform (API Keys)
In the **API Keys** tab, you can generate a temporary key so a technical volunteer (or an AI assistant like Claude Code, Codex, or Antigravity) can import your club's existing member spreadsheet safely. Revoke the key once the import is verified.
