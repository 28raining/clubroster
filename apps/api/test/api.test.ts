import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { loadConfig } from "../src/config.js";
import { createNodeDb } from "../src/db/node.js";
import { runMigrationsOnDb } from "../src/db/migrate.js";
import { seedDemoClubOnDb } from "../src/seed.js";
import { createClubRosterApp, type BuiltApp } from "../src/app.js";
import { eventRegistrations, mailingListSubscriptions, memberships, users } from "../src/db/schema.js";
import type { SlackSender, SlackWebhookPayload } from "../src/lib/slack.js";
import { bytesToBase64Url, sha256Base64Url } from "../src/lib/crypto.js";
import { createEmailSender, parseEmailAddress } from "../src/lib/email.js";
import { computeMembershipExpiry } from "../src/modules/billing/routes.js";
import { checkPageVisibility } from "../src/lib/page-visibility.js";
import {
  getEmailRoutingSetupStatus,
  handleInboundEmail,
  sendCloudflareDestinationVerification,
} from "../src/lib/inbound-email.js";
import type { Database } from "../src/db/index.js";
import type { AppConfig } from "../src/config.js";

function cborUint(major: number, n: number): Uint8Array {
  const m = major << 5;
  if (n < 24) return Uint8Array.from([m | n]);
  if (n < 256) return Uint8Array.from([m | 24, n]);
  return Uint8Array.from([m | 25, (n >> 8) & 0xff, n & 0xff]);
}
function cborInt(n: number): Uint8Array {
  return n >= 0 ? cborUint(0, n) : cborUint(1, -1 - n);
}
function cborBytes(b: Uint8Array): Uint8Array {
  return concatBytes(cborUint(2, b.length), b);
}
function cborText(s: string): Uint8Array {
  const b = new TextEncoder().encode(s);
  return concatBytes(cborUint(3, b.length), b);
}
function cborMap(entries: Array<[Uint8Array, Uint8Array]>): Uint8Array {
  return concatBytes(cborUint(5, entries.length), ...entries.flat());
}
function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}
function rawEcdsaToDer(raw: Uint8Array): Uint8Array {
  const encodeInt = (bytes: Uint8Array) => {
    let i = 0;
    while (i < bytes.length - 1 && bytes[i] === 0) i += 1;
    let slice = bytes.slice(i);
    if (slice[0] & 0x80) slice = concatBytes(Uint8Array.from([0]), slice);
    return concatBytes(Uint8Array.from([0x02, slice.length]), slice);
  };
  const r = encodeInt(raw.slice(0, 32));
  const s = encodeInt(raw.slice(32, 64));
  return concatBytes(Uint8Array.from([0x30, r.length + s.length]), r, s);
}

function extractCookieHeader(res: Response): string {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  const cookies =
    typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : res.headers.get("set-cookie")
        ? [res.headers.get("set-cookie")!]
        : [];
  return cookies.map((c) => c.split(";")[0]).join("; ");
}

describe("ClubRoster API End-to-End Integration (SQLite / Hono)", () => {
  let built: BuiltApp;
  let testDb: Database;
  let testConfig: AppConfig;
  const sentSlackMessages: Array<{ webhookUrl: string; payload: SlackWebhookPayload }> = [];
  const mockSlackSender: SlackSender = {
    async send(webhookUrl, payload) {
      sentSlackMessages.push({ webhookUrl, payload });
      return { ok: true };
    },
  };

  async function inject(opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    payload?: unknown;
  }) {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    let body: string | undefined;
    if (opts.payload !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(opts.payload);
    }
    const res = await built.app.request(opts.url, {
      method: opts.method,
      headers,
      body,
    });
    const text = await res.text();
    return {
      statusCode: res.status,
      headers: res.headers,
      body: text,
      cookieHeader: extractCookieHeader(res),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      json: () => JSON.parse(text) as any,
    };
  }

  beforeAll(async () => {
    const { client, db } = createNodeDb(":memory:");
    testDb = db;
    await runMigrationsOnDb(db);
    await seedDemoClubOnDb(db);

    const config = loadConfig({
      NODE_ENV: "production",
      DATABASE_URL: ":memory:",
      APP_URL: "http://localhost:3000",
      CLUB_NAME: "The Demo Club",
      EMAIL_PROVIDER: "memory",
      DEMO_MODE: "true",
      ENABLE_DEV_INBOX: "true",
      SERVE_DEMO_SITE: "false",
    });
    testConfig = config;

    built = createClubRosterApp({
      db,
      config,
      slackSender: mockSlackSender,
      onClose: () => client.close(),
    });
  });

  afterAll(async () => {
    if (built) await built.close();
  });

  async function signInAs(email: string, issueBearerToken = false) {
    built.emailSender.clearMemory();
    const reqRes = await inject({
      method: "POST",
      url: "/api/v1/auth/magic-link",
      payload: { email, redirectTo: "/calendar.html" },
    });
    expect(reqRes.statusCode).toBe(200);

    const sent = built.emailSender.getSentMemory().find((m) => m.to === email);
    expect(sent).toBeTruthy();

    const codeMatch = sent!.text.match(/6-digit code:\s*(\d{6})/);
    expect(codeMatch).toBeTruthy();
    const code = codeMatch![1];

    const verifyRes = await inject({
      method: "POST",
      url: "/api/v1/auth/verify-code",
      payload: { email, code, issueBearerToken },
    });
    expect(verifyRes.statusCode).toBe(200);
    const cookie = verifyRes.cookieHeader;
    const body = verifyRes.json();
    return { cookie, bearerToken: body.bearerToken as string | undefined, user: body.user };
  }

  it("exposes health check, OpenAPI 3.1 spec, and subscribeable .ics calendar feed", async () => {
    const health = await inject({ method: "GET", url: "/api/v1/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json().clubName).toBe("The Demo Club");
    expect(health.json().demoMode).toBe(true);

    const openapi = await inject({ method: "GET", url: "/api/openapi.json" });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().openapi).toBe("3.1.0");

    // Unauthenticated .ics calendar feed only includes visibility="public" events (excludes details_members_only sessions)
    const anonIcs = await inject({ method: "GET", url: "/api/v1/events/calendar.ics" });
    expect(anonIcs.statusCode).toBe(200);
    expect(anonIcs.body).toContain("BEGIN:VCALENDAR");
    expect(anonIcs.body).not.toContain("Masters Swim");

    // Authenticated member gets a personal tokenized .ics feed
    const member = await signInAs("maya.chen@example.com");
    const calTokenRes = await inject({
      method: "GET",
      url: "/api/v1/members/me/calendar-token",
      headers: { cookie: member.cookie },
    });
    expect(calTokenRes.statusCode).toBe(200);
    const calToken = calTokenRes.json().token as string;

    const ics = await inject({
      method: "GET",
      url: `/api/v1/events/calendar.ics?token=${encodeURIComponent(calToken)}&scope=all`,
    });
    expect(ics.statusCode).toBe(200);
    expect(ics.body).toContain("BEGIN:VCALENDAR");
    expect(ics.body).toContain("Masters Swim");
  });

  it("supports passwordless magic link & 6-digit code auth plus mobile Bearer JWTs", async () => {
    const { cookie, bearerToken } = await signInAs("maya.chen@example.com", true);
    expect(cookie).toContain("cr_session=");
    expect(bearerToken).toBeTruthy();

    const meCookie = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie },
    });
    expect(meCookie.json().authenticated).toBe(true);
    expect(meCookie.json().user.membershipStatus).toBe("active");

    const meBearer = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${bearerToken}` },
    });
    expect(meBearer.json().authenticated).toBe(true);
    expect(meBearer.json().user.email).toBe("maya.chen@example.com");
  });

  it("supports Bearer JWTs and idempotent member upsert for LLM-driven migrations (no static API keys)", async () => {
    const admin = await signInAs("admin@thedemoclub.org", true);
    expect(admin.bearerToken).toBeTruthy();

    // Static API keys are removed
    const removedApiKeys = await inject({
      method: "POST",
      url: "/api/v1/auth/api-keys",
      headers: { cookie: admin.cookie },
      payload: { name: "Legacy Key" },
    });
    expect(removedApiKeys.statusCode).toBe(404);

    const upsert1 = await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        email: "migrated.athlete@example.com",
        firstName: "Sam",
        lastName: "Taylor",
        status: "active",
        customFields: { usatNumber: "998877" },
      },
    });
    expect(upsert1.statusCode).toBe(201);
    expect(upsert1.json().created).toBe(true);

    const upsert2 = await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        email: "migrated.athlete@example.com",
        firstName: "Samuel",
        lastName: "Taylor",
        status: "active",
      },
    });
    expect(upsert2.statusCode).toBe(200);
    expect(upsert2.json().created).toBe(false);
    expect(upsert2.json().userId).toBe(upsert1.json().userId);

    const csvRes = await inject({
      method: "GET",
      url: "/api/v1/admin/export/members?format=csv",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain("migrated.athlete@example.com");
  });

  it("enforces membership gating, free swim registration, waitlist promotion, and interactive paid checkout", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const active1 = await signInAs("carlos.mendez@example.com");
    const active2 = await signInAs("priya.nair@example.com");
    const expired = await signInAs("owen.kim@example.com");

    const startsAt = new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString();
    const endsAt = new Date(Date.now() + 1000 * 60 * 60 * 25).toISOString();

    const freeEvtRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Mini Lane Swim (1 Spot)",
        category: "swim",
        location: "Pool Lane 1",
        startsAt,
        endsAt,
        capacity: 1,
        maxWaitlist: 5,
        priceCents: 0,
        membershipRequired: true,
      },
    });
    expect(freeEvtRes.statusCode).toBe(201);
    const freeEventId = freeEvtRes.json().event.id as string;

    const blockedRes = await inject({
      method: "POST",
      url: `/api/v1/events/${freeEventId}/register`,
      headers: { cookie: expired.cookie },
    });
    expect(blockedRes.statusCode).toBe(403);
    expect(blockedRes.json().code).toBe("MEMBERSHIP_REQUIRED");

    const r1 = await inject({
      method: "POST",
      url: `/api/v1/events/${freeEventId}/register`,
      headers: { cookie: active1.cookie },
    });
    expect(r1.statusCode).toBe(201);
    expect(r1.json().registration.status).toBe("confirmed");

    const r2 = await inject({
      method: "POST",
      url: `/api/v1/events/${freeEventId}/register`,
      headers: { cookie: active2.cookie },
    });
    expect(r2.statusCode).toBe(201);
    expect(r2.json().registration.status).toBe("waitlisted");

    const cancelRes = await inject({
      method: "DELETE",
      url: `/api/v1/events/${freeEventId}/register`,
      headers: { cookie: active1.cookie },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().offeredRegistrationId).toBe(r2.json().registration.id);
    expect(cancelRes.json().promotedRegistrationId).toBe(r2.json().registration.id);

    // Waitlisted athlete accepts the 24-hour spot offer
    const claimRes = await inject({
      method: "POST",
      url: `/api/v1/events/${freeEventId}/waitlist/accept`,
      headers: { cookie: active2.cookie },
    });
    expect(claimRes.statusCode).toBe(200);
    expect(claimRes.json().registration.status).toBe("confirmed");

    const paidEvtRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Paid Open-Water Clinic",
        category: "clinic",
        location: "Cove Beach",
        startsAt,
        endsAt,
        capacity: 10,
        priceCents: 2500,
        membershipRequired: true,
      },
    });
    const paidEventId = paidEvtRes.json().event.id as string;

    const paidReg = await inject({
      method: "POST",
      url: `/api/v1/events/${paidEventId}/register`,
      headers: { cookie: active1.cookie },
    });
    expect(paidReg.statusCode).toBe(202);
    expect(paidReg.json().requiresPayment).toBe(true);
    const checkoutUrl = new URL(paidReg.json().checkoutUrl);

    // Browser visit renders interactive Mock Checkout page without auto-charging
    const checkoutPage = await inject({
      method: "GET",
      url: `${checkoutUrl.pathname}${checkoutUrl.search}`,
      headers: { accept: "text/html" },
    });
    expect(checkoutPage.statusCode).toBe(200);
    expect(checkoutPage.body).toContain("Simulate Success");
    expect(checkoutPage.body).toContain("$25.00");

    // Clicking Pay completes mock checkout via POST
    const completeRes = await inject({
      method: "POST",
      url: `${checkoutUrl.pathname}/complete`,
      payload: { redirect: "/calendar.html" },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().status).toBe("succeeded");

    const eventsList = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: active1.cookie },
    });
    const paidEventInList = eventsList
      .json()
      .events.find((e: { id: string }) => e.id === paidEventId);
    expect(paidEventInList.myRegistration.status).toBe("confirmed");
    expect(paidEventInList.myRegistration.paymentStatus).toBe("paid");
  });

  it("lets coaches check athletes in and add walk-ups (members & guests) mid-session", async () => {
    const coach = await signInAs("coach@thedemoclub.org");
    const eventsRes = await inject({ method: "GET", url: "/api/v1/events" });
    const swimEventId = eventsRes.json().events[0].id as string;

    const searchRes = await inject({
      method: "GET",
      url: "/api/v1/members/search?q=Owen",
      headers: { cookie: coach.cookie },
    });
    expect(searchRes.statusCode).toBe(200);
    const owen = searchRes
      .json()
      .members.find((m: { email: string }) => m.email === "owen.kim@example.com");
    expect(owen).toBeTruthy();
    expect(owen.membershipStatus).toBe("expired");

    const addMemberRes = await inject({
      method: "POST",
      url: `/api/v1/events/${swimEventId}/roster/walkup`,
      headers: { cookie: coach.cookie },
      payload: { userId: owen.id, notes: "Reminded to renew after swim" },
    });
    expect(addMemberRes.statusCode).toBe(201);
    expect(addMemberRes.json().registration.checkedInAt).toBeTruthy();

    const addGuestRes = await inject({
      method: "POST",
      url: `/api/v1/events/${swimEventId}/roster/walkup`,
      headers: { cookie: coach.cookie },
      payload: {
        firstName: "Taylor",
        lastName: "Walkup",
        email: "taylor.walkup@example.com",
        guestWaiverSigned: true,
      },
    });
    expect(addGuestRes.statusCode).toBe(201);

    const rosterRes = await inject({
      method: "GET",
      url: `/api/v1/events/${swimEventId}/roster`,
      headers: { cookie: coach.cookie },
    });
    expect(rosterRes.statusCode).toBe(200);
    const roster = rosterRes.json().roster as Array<{
      name: string;
      checkedIn: boolean;
      addedByCoach: boolean;
      registrationId: string;
    }>;
    expect(roster.some((r) => r.name === "Owen Kim" && r.checkedIn && r.addedByCoach)).toBe(true);
    expect(roster.some((r) => r.name === "Taylor Walkup" && r.checkedIn && r.addedByCoach)).toBe(
      true,
    );

    const firstRegId = roster[0].registrationId;
    const toggleRes = await inject({
      method: "PATCH",
      url: `/api/v1/events/${swimEventId}/roster/${firstRegId}/checkin`,
      headers: { cookie: coach.cookie },
      payload: { checkedIn: false },
    });
    expect(toggleRes.statusCode).toBe(200);
    expect(toggleRes.json().checkedIn).toBe(false);
  });

  it("sends full-body announcement emails inline, honors 1-click unsubscribe, and skips bounced addresses", async () => {
    const admin = await signInAs("admin@thedemoclub.org");

    const bounceRes = await inject({
      method: "POST",
      url: "/api/v1/comms/webhooks/bounce",
      payload: { email: "hannah.brooks@example.com", reason: "mailbox_full" },
    });
    expect(bounceRes.statusCode).toBe(200);

    built.emailSender.clearMemory();
    const uniqueBodyPhrase = "Lane 3 starts at 1:45 per 100m — bring fins and snorkel!";
    const annRes = await inject({
      method: "POST",
      url: "/api/v1/comms/announcements",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Tuesday Swim Set Preview",
        bodyMarkdown: `## Main Set\n\n${uniqueBodyPhrase}\n\n- 6x200 pull\n- 8x50 fast`,
        audienceType: "mailing_list",
        mailingListSlug: "swim",
        isPublicArchive: true,
        sendNow: true,
      },
    });
    expect(annRes.statusCode).toBe(201);

    const sentEmails = built.emailSender.getSentMemory();
    expect(sentEmails.length).toBeGreaterThan(0);
    expect(sentEmails.some((e) => e.to === "hannah.brooks@example.com")).toBe(false);

    const mayaMail = sentEmails.find((e) => e.to === "maya.chen@example.com");
    expect(mayaMail).toBeTruthy();
    expect(mayaMail!.html).toContain(uniqueBodyPhrase);
    expect(mayaMail!.html).toContain("<li>6x200 pull</li>");
    expect(mayaMail!.text).toContain(uniqueBodyPhrase);

    const unsubMatch = mayaMail!.text.match(/Unsubscribe:\s*(http[^\s]+)/);
    expect(unsubMatch).toBeTruthy();
    const unsubPath = new URL(unsubMatch![1]).pathname;
    const unsubRes = await inject({ method: "GET", url: unsubPath });
    expect(unsubRes.statusCode).toBe(200);
    expect(unsubRes.body).toContain("unsubscribed");

    built.emailSender.clearMemory();
    await inject({
      method: "POST",
      url: "/api/v1/comms/announcements",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Follow-up Swim Notice",
        bodyMarkdown: "Pool deck opens at 6:20 AM.",
        audienceType: "mailing_list",
        mailingListSlug: "swim",
        sendNow: true,
      },
    });
    expect(built.emailSender.getSentMemory().some((e) => e.to === "maya.chen@example.com")).toBe(
      false,
    );

    // Global unsubscribe on "all_active" blasts + RFC 8058 POST + includeUnsubscribed override + resubscribe
    built.emailSender.clearMemory();
    const activeBlastRes = await inject({
      method: "POST",
      url: "/api/v1/comms/announcements",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Monthly Club Newsletter",
        bodyMarkdown: "Big race weekend coming up!",
        audienceType: "all_active",
        sendNow: true,
      },
    });
    expect(activeBlastRes.statusCode).toBe(201);

    const mayaGlobalMail = built.emailSender
      .getSentMemory()
      .find((e) => e.to === "maya.chen@example.com");
    expect(mayaGlobalMail).toBeTruthy();
    expect(mayaGlobalMail!.html).toContain("Unsubscribe from club emails");
    expect(mayaGlobalMail!.headers?.["List-Unsubscribe"]).toBeTruthy();
    expect(mayaGlobalMail!.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");

    const globalUnsubMatch = mayaGlobalMail!.text.match(/Unsubscribe:\s*(http[^\s]+)/);
    expect(globalUnsubMatch).toBeTruthy();
    const globalUnsubPath = new URL(globalUnsubMatch![1]).pathname;
    const globalToken = globalUnsubPath.split("/").pop()!;

    // Trigger RFC 8058 POST one-click unsubscribe
    const postUnsubRes = await inject({ method: "POST", url: globalUnsubPath });
    expect(postUnsubRes.statusCode).toBe(200);

    // Subsequent all_active blast skips Maya by default
    built.emailSender.clearMemory();
    await inject({
      method: "POST",
      url: "/api/v1/comms/announcements",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Regular Club Update",
        bodyMarkdown: "Weekly notes.",
        audienceType: "all_active",
        sendNow: true,
      },
    });
    expect(built.emailSender.getSentMemory().some((e) => e.to === "maya.chen@example.com")).toBe(
      false,
    );

    // Critical notice with includeUnsubscribed: true DOES reach Maya (and keeps her unsubscribed)
    built.emailSender.clearMemory();
    const urgentRes = await inject({
      method: "POST",
      url: "/api/v1/comms/announcements",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "URGENT: Pool Closed Today",
        bodyMarkdown: "Pool deck closed due to lightning.",
        audienceType: "all_active",
        includeUnsubscribed: true,
        sendNow: true,
      },
    });
    expect(urgentRes.statusCode).toBe(201);
    expect(urgentRes.json().announcement.includeUnsubscribed).toBe(true);
    expect(built.emailSender.getSentMemory().some((e) => e.to === "maya.chen@example.com")).toBe(
      true,
    );

    // Verify Maya is still marked unsubscribed in /api/v1/auth/me
    const mayaSession = await signInAs("maya.chen@example.com");
    const mayaMe1 = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: mayaSession.cookie },
    });
    expect(mayaMe1.json().user.emailUnsubscribed).toBe(true);

    // One-click re-subscribe restores delivery
    const resubRes = await inject({
      method: "POST",
      url: `/api/v1/comms/resubscribe/${globalToken}`,
    });
    expect(resubRes.statusCode).toBe(200);
    expect(resubRes.body).toContain("re-subscribed");

    const mayaMe2 = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: mayaSession.cookie },
    });
    expect(mayaMe2.json().user.emailUnsubscribed).toBe(false);

    built.emailSender.clearMemory();
    await inject({
      method: "POST",
      url: "/api/v1/comms/announcements",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Welcome Back Newsletter",
        bodyMarkdown: "Glad to have you back!",
        audienceType: "all_active",
        sendNow: true,
      },
    });
    expect(built.emailSender.getSentMemory().some((e) => e.to === "maya.chen@example.com")).toBe(
      true,
    );
  });

  it("supports new member join flow with waiver acceptance and mock Stripe activation", async () => {
    const joinRes = await inject({
      method: "POST",
      url: "/api/v1/billing/join",
      payload: {
        email: "new.triathlete@example.com",
        firstName: "Devon",
        lastName: "Lane",
        memberTypeSlug: "individual",
        waiverAccepted: true,
        customFields: { usatNumber: "555123" },
      },
    });
    expect(joinRes.statusCode).toBe(201);
    const checkoutUrl = new URL(joinRes.json().checkoutUrl);

    const complete = await inject({ method: "GET", url: checkoutUrl.pathname });
    expect(complete.statusCode).toBe(200);

    const devon = await signInAs("new.triathlete@example.com");
    const me = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: devon.cookie },
    });
    expect(me.json().user.membershipStatus).toBe("active");
    expect(me.json().user.waiverVersion).toBe("2026-v1");
  });

  it("hides event when/where/roster and announcement body when signed out, seeds Thursday swim, allows optional guest email/waiver, and sends Contact Us emails", async () => {
    const anonEvents = await inject({ method: "GET", url: "/api/v1/events" });
    expect(anonEvents.statusCode).toBe(200);
    const anonThu = anonEvents
      .json()
      .events.find((e: { title: string }) => e.title.includes("Thursday Masters Swim"));
    expect(anonThu).toBeTruthy();
    expect(anonThu.detailsHidden).toBe(true);
    expect(anonThu.startsAt).toBeNull();
    expect(anonThu.location).toBeNull();
    expect(anonThu.confirmedCount).toBeNull();

    const anonAnn = await inject({ method: "GET", url: "/api/v1/comms/announcements" });
    expect(anonAnn.statusCode).toBe(200);
    expect(anonAnn.json().announcements[0].subject).toBeTruthy();
    expect(anonAnn.json().announcements[0].bodyHidden).toBe(true);
    expect(anonAnn.json().announcements[0].bodyHtml).toBeNull();

    const member = await signInAs("maya.chen@example.com");
    const authEvents = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: member.cookie },
    });
    const authThu = authEvents
      .json()
      .events.find((e: { title: string }) => e.title.includes("Thursday Masters Swim"));
    expect(authThu.detailsHidden).toBe(false);
    expect(authThu.location).toBeTruthy();
    expect(authThu.confirmedCount).toBeGreaterThanOrEqual(5);

    const authAnn = await inject({
      method: "GET",
      url: "/api/v1/comms/announcements",
      headers: { cookie: member.cookie },
    });
    expect(authAnn.json().announcements[0].bodyHidden).toBe(false);
    expect(authAnn.json().announcements[0].bodyHtml).toBeTruthy();

    const coach = await signInAs("coach@thedemoclub.org");
    const minimalGuest = await inject({
      method: "POST",
      url: `/api/v1/events/${authThu.id}/roster/walkup`,
      headers: { cookie: coach.cookie },
      payload: {
        firstName: "NoEmail",
        lastName: "Swimmer",
      },
    });
    expect(minimalGuest.statusCode).toBe(201);
    expect(minimalGuest.json().registration.guestEmail).toBeNull();
    expect(minimalGuest.json().registration.guestWaiverSigned).toBe(false);

    built.emailSender.clearMemory();
    const contactRes = await inject({
      method: "POST",
      url: "/api/v1/comms/contact",
      payload: {
        name: "Prospective Athlete",
        email: "curious@example.com",
        subject: "Beginner swim lanes?",
        message: "Hi! Do you have a lane for 2:10/100m swimmers?",
      },
    });
    expect(contactRes.statusCode).toBe(201);
    const contactMail = built.emailSender
      .getSentMemory()
      .find((m) => m.subject.includes("Beginner swim lanes?"));
    expect(contactMail).toBeTruthy();
    expect(contactMail!.replyTo).toBe("curious@example.com");

    const admin = await signInAs("admin@thedemoclub.org");
    const disableRes = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: { enableCoachCheckin: false },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().settings.enableCoachCheckin).toBe(false);

    const blockedCheckin = await inject({
      method: "PATCH",
      url: `/api/v1/events/${authThu.id}/roster/${minimalGuest.json().registration.id}/checkin`,
      headers: { cookie: coach.cookie },
      payload: { checkedIn: true },
    });
    expect(blockedCheckin.statusCode).toBe(403);

    const enableRes = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: { enableCoachCheckin: true },
    });
    expect(enableRes.statusCode).toBe(200);
    expect(enableRes.json().settings.enableCoachCheckin).toBe(true);
  });

  it("persists demo inbox emails in SQLite/D1 for free hosted Demo Club deployments", async () => {
    const inboxRes = await inject({ method: "GET", url: "/api/v1/dev/inbox" });
    expect(inboxRes.statusCode).toBe(200);
    expect(inboxRes.json().source).toBe("database");
    expect(inboxRes.json().messages.length).toBeGreaterThan(0);

    const inboxHtml = await inject({ method: "GET", url: "/dev-inbox" });
    expect(inboxHtml.statusCode).toBe(200);
    expect(inboxHtml.body).toContain("The Demo Club Email Inbox");
    expect(inboxHtml.body).toContain("Back to The Demo Club");
  });

  it("supports end-to-end WebAuthn passkey registration, login, replay protection, and deletion", async () => {
    // Unauthenticated users cannot list or register passkeys
    const unauthList = await inject({ method: "GET", url: "/api/v1/auth/passkeys" });
    expect(unauthList.statusCode).toBe(401);

    const member = await signInAs("maya.chen@example.com");

    // Step 1: Request registration options
    const regOptsRes = await inject({
      method: "POST",
      url: "/api/v1/auth/passkeys/register/options",
      headers: { cookie: member.cookie },
      payload: {},
    });
    expect(regOptsRes.statusCode).toBe(200);
    const { challengeId: regChallengeId, options: regOpts } = regOptsRes.json();
    expect(regOpts.rp.id).toBe("localhost");
    expect(regOpts.authenticatorSelection.residentKey).toBe("required");

    // Generate a software P-256 WebAuthn keypair and construct a valid "none" attestationObject
    const keyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const jwk = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
    const decodeB64Url = (s: string) => {
      const padded = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
      return new Uint8Array(Buffer.from(padded, "base64"));
    };
    const xBytes = decodeB64Url(jwk.x!);
    const yBytes = decodeB64Url(jwk.y!);
    const cosePublicKey = cborMap([
      [cborInt(1), cborInt(2)], // kty: EC2
      [cborInt(3), cborInt(-7)], // alg: ES256
      [cborInt(-1), cborInt(1)], // crv: P-256
      [cborInt(-2), cborBytes(xBytes)],
      [cborInt(-3), cborBytes(yBytes)],
    ]);

    const credIdBytes = crypto.getRandomValues(new Uint8Array(32));
    const credId = bytesToBase64Url(credIdBytes);
    const rpIdHash = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode("localhost")),
    );
    // Flags: UP (0x01) | UV (0x04) | BE (0x08) | BS (0x10) | AT (0x40) = 0x5d
    const flags = Uint8Array.from([0x5d]);
    const signCount = Uint8Array.from([0, 0, 0, 1]);
    const aaguid = new Uint8Array(16);
    const credIdLen = Uint8Array.from([(credIdBytes.length >> 8) & 0xff, credIdBytes.length & 0xff]);
    const authData = concatBytes(rpIdHash, flags, signCount, aaguid, credIdLen, credIdBytes, cosePublicKey);
    const attestationObject = cborMap([
      [cborText("fmt"), cborText("none")],
      [cborText("attStmt"), cborMap([])],
      [cborText("authData"), cborBytes(authData)],
    ]);

    const regClientData = new TextEncoder().encode(
      JSON.stringify({
        type: "webauthn.create",
        challenge: regOpts.challenge,
        origin: "http://localhost:3000",
        crossOrigin: false,
      }),
    );

    // Step 2: Verify registration
    const regVerifyRes = await inject({
      method: "POST",
      url: "/api/v1/auth/passkeys/register/verify",
      headers: { cookie: member.cookie, "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)" },
      payload: {
        challengeId: regChallengeId,
        deviceName: "Maya's iPhone",
        response: {
          id: credId,
          rawId: credId,
          type: "public-key",
          clientExtensionResults: {},
          response: {
            clientDataJSON: bytesToBase64Url(regClientData),
            attestationObject: bytesToBase64Url(attestationObject),
            transports: ["internal", "hybrid"],
          },
        },
      },
    });
    expect(regVerifyRes.statusCode).toBe(201);
    expect(regVerifyRes.json().ok).toBe(true);
    const savedPasskeyId = regVerifyRes.json().passkey.id as string;
    expect(regVerifyRes.json().passkey.deviceName).toBe("Maya's iPhone");
    expect(regVerifyRes.json().passkey.backedUp).toBe(true);

    // Step 3: List registered passkeys
    const listRes = await inject({
      method: "GET",
      url: "/api/v1/auth/passkeys",
      headers: { cookie: member.cookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().passkeys.length).toBe(1);
    expect(listRes.json().passkeys[0].id).toBe(savedPasskeyId);

    // Step 4: Public passkey login options (usernameless AND with email)
    const loginOptsRes = await inject({
      method: "POST",
      url: "/api/v1/auth/passkeys/login/options",
      payload: {},
    });
    expect(loginOptsRes.statusCode).toBe(200);
    const { challengeId: loginChallengeId, options: loginOpts } = loginOptsRes.json();
    expect(loginOpts.rpId).toBe("localhost");

    const loginOptsWithEmail = await inject({
      method: "POST",
      url: "/api/v1/auth/passkeys/login/options",
      payload: { email: "maya.chen@example.com" },
    });
    expect(loginOptsWithEmail.statusCode).toBe(200);
    expect(loginOptsWithEmail.json().options.allowCredentials[0].id).toBe(credId);

    // Step 5: Construct a signed WebAuthn assertion for the discoverable login challenge
    const assertClientData = new TextEncoder().encode(
      JSON.stringify({
        type: "webauthn.get",
        challenge: loginOpts.challenge,
        origin: "http://localhost:3000",
        crossOrigin: false,
      }),
    );
    const assertClientDataHash = new Uint8Array(await crypto.subtle.digest("SHA-256", assertClientData));
    // Flags: UP (0x01) | UV (0x04) | BE (0x08) | BS (0x10) = 0x1d; counter = 2
    const assertAuthData = concatBytes(rpIdHash, Uint8Array.from([0x1d]), Uint8Array.from([0, 0, 0, 2]));
    const signedPayload = concatBytes(assertAuthData, assertClientDataHash);
    const rawSig = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        keyPair.privateKey,
        signedPayload as BufferSource,
      ),
    );
    const derSig = rawEcdsaToDer(rawSig);

    const assertionResponse = {
      id: credId,
      rawId: credId,
      type: "public-key",
      clientExtensionResults: {},
      response: {
        clientDataJSON: bytesToBase64Url(assertClientData),
        authenticatorData: bytesToBase64Url(assertAuthData),
        signature: bytesToBase64Url(derSig),
      },
    };

    const loginVerifyRes = await inject({
      method: "POST",
      url: "/api/v1/auth/passkeys/login/verify",
      payload: {
        challengeId: loginChallengeId,
        issueBearerToken: true,
        response: assertionResponse,
      },
    });
    expect(loginVerifyRes.statusCode).toBe(200);
    expect(loginVerifyRes.json().ok).toBe(true);
    expect(loginVerifyRes.json().user.email).toBe("maya.chen@example.com");
    expect(loginVerifyRes.cookieHeader).toContain("cr_session=");
    expect(loginVerifyRes.json().bearerToken).toBeTruthy();

    // Confirm the issued session cookie authenticates /api/v1/auth/me
    const meAfterPasskey = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: loginVerifyRes.cookieHeader },
    });
    expect(meAfterPasskey.json().authenticated).toBe(true);
    expect(meAfterPasskey.json().user.email).toBe("maya.chen@example.com");

    // Step 6: Single-use challenge replay is rejected
    const replayRes = await inject({
      method: "POST",
      url: "/api/v1/auth/passkeys/login/verify",
      payload: {
        challengeId: loginChallengeId,
        response: assertionResponse,
      },
    });
    expect(replayRes.statusCode).toBe(401);

    // Step 7: Delete passkey
    const delRes = await inject({
      method: "DELETE",
      url: `/api/v1/auth/passkeys/${savedPasskeyId}`,
      headers: { cookie: member.cookie },
    });
    expect(delRes.statusCode).toBe(200);

    const listAfterDel = await inject({
      method: "GET",
      url: "/api/v1/auth/passkeys",
      headers: { cookie: member.cookie },
    });
    expect(listAfterDel.json().passkeys.length).toBe(0);
  });

  it("parses Cloudflare email addresses, reads messageId, and falls back to /dev-inbox when ENABLE_DEV_INBOX is true", async () => {
    expect(parseEmailAddress("The Demo Club <noreply@example.org>")).toEqual({
      email: "noreply@example.org",
      name: "The Demo Club",
    });
    expect(parseEmailAddress("plain@example.org")).toEqual({
      email: "plain@example.org",
    });

    const { client, db } = createNodeDb(":memory:");
    await runMigrationsOnDb(db);

    const receivedCalls: unknown[] = [];
    const okConfig = loadConfig({
      NODE_ENV: "production",
      DATABASE_URL: ":memory:",
      EMAIL_PROVIDER: "cloudflare",
      EMAIL_FROM: "My Club <noreply@myclub.org>",
      ENABLE_DEV_INBOX: "true",
    });

    const okSender = createEmailSender(okConfig, {
      db,
      cfEmailBinding: {
        async send(message) {
          receivedCalls.push(message);
          return { messageId: "cf_msg_12345" };
        },
      },
    });
    const okRes = await okSender.send({
      to: "athlete@example.com",
      subject: "Test",
      html: "<p>Hi</p>",
      text: "Hi",
    });
    expect(okRes.messageId).toBe("cf_msg_12345");
    expect((receivedCalls[0] as { from: unknown }).from).toEqual({
      email: "noreply@myclub.org",
      name: "My Club",
    });

    // When domain is not yet onboarded and ENABLE_DEV_INBOX=true, gracefully falls back instead of throwing 500
    const fallbackSender = createEmailSender(okConfig, {
      db,
      cfEmailBinding: {
        async send() {
          throw new Error("Sending domain not verified");
        },
      },
    });
    const fallbackRes = await fallbackSender.send({
      to: "beta@example.com",
      subject: "Magic Link",
      html: "<p>Code 123456</p>",
      text: "Code 123456",
    });
    expect(fallbackRes.messageId.startsWith("dev_fallback_")).toBe(true);

    // When ENABLE_DEV_INBOX=false, throws an actionable diagnostic mentioning wrangler email sending enable
    const strictConfig = loadConfig({
      NODE_ENV: "production",
      DATABASE_URL: ":memory:",
      EMAIL_PROVIDER: "cloudflare",
      EMAIL_FROM: "My Club <noreply@myclub.org>",
      DEMO_MODE: "false",
      ENABLE_DEV_INBOX: "false",
    });
    const strictSender = createEmailSender(strictConfig, {
      db,
      cfEmailBinding: {
        async send() {
          throw new Error("Sending domain not onboarded");
        },
      },
    });
    await expect(
      strictSender.send({ to: "prod@example.com", subject: "Test", html: "<p>x</p>", text: "x" }),
    ).rejects.toThrow(/wrangler email sending enable myclub\.org/);

    client.close();
  });

  it("supports admin tiers & mailing lists CRUD, accurate monthly/fixed expirations, recurring series, multi-recipient contact, and donations", async () => {
    const admin = await signInAs("admin@thedemoclub.org");

    // 1. Accurate expiry helper checks
    const baseNow = new Date("2026-03-01T12:00:00Z");
    const monthExp = computeMembershipExpiry(baseNow, { billingInterval: "month" });
    expect(monthExp.getUTCMonth()).toBe(3); // April
    const fixedTarget = new Date("2027-12-31T23:59:59Z");
    const fixedExp = computeMembershipExpiry(baseNow, {
      billingInterval: "year",
      fixedExpiresAt: fixedTarget,
    });
    expect(fixedExp.toISOString()).toBe(fixedTarget.toISOString());

    // 2. Admin CRUD for Membership Tiers (free 1-month trial + seasonal fixed-expiry tier)
    const trialRes = await inject({
      method: "POST",
      url: "/api/v1/admin/member-types",
      headers: { cookie: admin.cookie },
      payload: {
        slug: "one-month-trial",
        name: "1-Month Trial",
        description: "Free 30-day trial",
        priceCents: 0,
        billingInterval: "month",
      },
    });
    expect(trialRes.statusCode).toBe(201);
    const trialTierId = trialRes.json().memberType.id as string;

    const joinTrial = await inject({
      method: "POST",
      url: "/api/v1/billing/join",
      payload: {
        email: "trial.athlete@example.com",
        firstName: "Trial",
        lastName: "Athlete",
        memberTypeSlug: "one-month-trial",
        waiverAccepted: true,
      },
    });
    expect(joinTrial.statusCode).toBe(201);
    expect(joinTrial.json().status).toBe("active");
    const trialExpiryMs = new Date(joinTrial.json().expiresAt).getTime() - Date.now();
    // Should be ~1 month (27 to 32 days), NOT 365 days!
    expect(trialExpiryMs).toBeGreaterThan(1000 * 60 * 60 * 24 * 27);
    expect(trialExpiryMs).toBeLessThan(1000 * 60 * 60 * 24 * 33);

    const delTier = await inject({
      method: "DELETE",
      url: `/api/v1/admin/member-types/${trialTierId}`,
      headers: { cookie: admin.cookie },
    });
    expect(delTier.statusCode).toBe(200);

    // 3. Admin CRUD for Mailing Lists
    const mlRes = await inject({
      method: "POST",
      url: "/api/v1/admin/mailing-lists",
      headers: { cookie: admin.cookie },
      payload: {
        slug: "volunteers",
        name: "Race Volunteers",
        description: "Volunteer coordination list",
        defaultSubscribed: false,
      },
    });
    expect(mlRes.statusCode).toBe(201);
    const mlId = mlRes.json().list.id as string;

    const delMl = await inject({
      method: "DELETE",
      url: `/api/v1/admin/mailing-lists/${mlId}`,
      headers: { cookie: admin.cookie },
    });
    expect(delMl.statusCode).toBe(200);

    // 4. Recurring Event Series (custom category "program") & Series Cancellation
    const recStart = new Date(Date.now() + 1000 * 60 * 60 * 48);
    const recEnd = new Date(recStart.getTime() + 1000 * 60 * 60);
    const recRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Tuesday Track Night",
        category: "program",
        location: "Community Track",
        startsAt: recStart.toISOString(),
        endsAt: recEnd.toISOString(),
        priceCents: 0,
        recurrence: { frequency: "weekly", count: 4 },
      },
    });
    expect(recRes.statusCode).toBe(201);
    expect(recRes.json().events.length).toBe(4);
    expect(recRes.json().seriesId).toBeTruthy();

    const cancelSeries = await inject({
      method: "DELETE",
      url: `/api/v1/events/${recRes.json().event.id}?scope=series`,
      headers: { cookie: admin.cookie },
    });
    expect(cancelSeries.statusCode).toBe(200);
    expect(cancelSeries.json().canceledCount).toBe(4);

    // 5. Multi-recipient Contact Form (emails hidden publicly, routed server-side)
    const patchSettings = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        contactRecipients: [
          { id: "swim-director", label: "Swim Director", email: "swim-dir@thedemoclub.local" },
        ],
      },
    });
    expect(patchSettings.statusCode).toBe(200);

    const pubSettings = await inject({ method: "GET", url: "/api/v1/settings" });
    expect(pubSettings.json().settings.contactRecipients).toContainEqual({
      id: "swim-director",
      label: "Swim Director",
    });
    expect(
      pubSettings.json().settings.contactRecipients.every((r: Record<string, unknown>) => r.email === undefined),
    ).toBe(true);

    built.emailSender.clearMemory();
    const routedContact = await inject({
      method: "POST",
      url: "/api/v1/comms/contact",
      payload: {
        name: "Swimmer",
        email: "swimmer@example.com",
        subject: "Lane pace?",
        message: "Which lane is 1:45/100y?",
        recipientId: "swim-director",
      },
    });
    expect(routedContact.statusCode).toBe(201);
    const routedMail = built.emailSender
      .getSentMemory()
      .find((m) => m.to === "swim-dir@thedemoclub.local");
    expect(routedMail).toBeTruthy();
    expect(routedMail!.subject).toContain("Swim Director");

    // 6. Nonprofit Donation Checkout + Fulfillment
    const donateRes = await inject({
      method: "POST",
      url: "/api/v1/billing/donate",
      payload: {
        amountCents: 5000,
        email: "maya.chen@example.com",
        name: "Maya Chen",
        note: "Youth scholarship fund",
      },
    });
    expect(donateRes.statusCode).toBe(201);
    const donUrl = new URL(donateRes.json().checkoutUrl);
    built.emailSender.clearMemory();
    const donComplete = await inject({
      method: "POST",
      url: `${donUrl.pathname}/complete`,
      payload: { redirect: "/?donated=1" },
    });
    expect(donComplete.statusCode).toBe(200);
    expect(donComplete.json().status).toBe("succeeded");
    const thankYouMail = built.emailSender
      .getSentMemory()
      .find((m) => m.to === "maya.chen@example.com" && m.subject.includes("Thank you"));
    expect(thankYouMail).toBeTruthy();
  });

  it("supports coach workout editing, category-routed Slack webhooks, and redaction when signed out", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const coach = await signInAs("coach@thedemoclub.org");
    const trackWebhook = "https://hooks.slack.com/services/T00000000/B00000001/TRACKSECRET";
    const generalWebhook = "https://hooks.slack.com/services/T00000000/B00000002/GENERALSECRET";

    // 1. Admin configures category-routed + default Slack webhooks
    const saveSlack = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        slackWebhooks: [
          { id: "track", label: "#track-workouts", webhookUrl: trackWebhook, categories: ["run"] },
          { id: "general", label: "#general", webhookUrl: generalWebhook, categories: [] },
        ],
      },
    });
    expect(saveSlack.statusCode).toBe(200);
    expect(saveSlack.json().settings.slackWebhooks).toHaveLength(2);

    // Public settings must NEVER expose Slack webhook URLs or channel list
    const publicSettings = await inject({ method: "GET", url: "/api/v1/settings" });
    expect(publicSettings.statusCode).toBe(200);
    expect(publicSettings.json().settings.slackWebhooks).toBeUndefined();
    expect(publicSettings.body).not.toContain("TRACKSECRET");

    // 2. Admin can send a test Slack message
    sentSlackMessages.length = 0;
    const testSlack = await inject({
      method: "POST",
      url: "/api/v1/admin/slack/test",
      headers: { cookie: admin.cookie },
      payload: { slackTargetId: "track" },
    });
    expect(testSlack.statusCode).toBe(200);
    expect(testSlack.json().channelLabel).toBe("#track-workouts");
    expect(sentSlackMessages).toHaveLength(1);
    expect(sentSlackMessages[0].webhookUrl).toBe(trackWebhook);

    // 3. Create a track (run) event and a swim event
    const startsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000 + 3600_000).toISOString();
    const trackEvRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Tuesday Track Night",
        category: "run",
        location: "Stanford Track",
        startsAt,
        endsAt,
        description: "Meet at lane 1. All paces welcome!",
      },
    });
    expect(trackEvRes.statusCode).toBe(201);
    const trackEventId = trackEvRes.json().event.id as string;

    // 4. Roster endpoint returns slackTargets without webhook URLs
    const rosterRes = await inject({
      method: "GET",
      url: `/api/v1/events/${trackEventId}/roster`,
      headers: { cookie: coach.cookie },
    });
    expect(rosterRes.statusCode).toBe(200);
    expect(rosterRes.json().slackTargets).toHaveLength(2);
    expect(rosterRes.body).not.toContain("TRACKSECRET");

    // 5. Coach cannot change admin-only event fields like priceCents
    const forbiddenCoachEdit = await inject({
      method: "PATCH",
      url: `/api/v1/events/${trackEventId}`,
      headers: { cookie: coach.cookie },
      payload: { priceCents: 2500 },
    });
    expect(forbiddenCoachEdit.statusCode).toBe(403);

    // 6. Coach adds workout notes and posts to Slack -> routes specifically to #track-workouts
    sentSlackMessages.length = 0;
    const workoutText = "Warmup: 2mi easy\nMain Set: 6x800m @ 5K pace, 400m jog\nCooldown: 1mi easy";
    const coachWorkoutRes = await inject({
      method: "PATCH",
      url: `/api/v1/events/${trackEventId}`,
      headers: { cookie: coach.cookie },
      payload: {
        workoutNotes: workoutText,
        postToSlack: true,
      },
    });
    expect(coachWorkoutRes.statusCode).toBe(200);
    expect(coachWorkoutRes.json().event.workoutNotes).toBe(workoutText);
    expect(coachWorkoutRes.json().event.slackPostedAt).toBeTruthy();
    expect(coachWorkoutRes.json().slack).toEqual({
      posted: true,
      channels: ["#track-workouts"],
    });
    expect(sentSlackMessages).toHaveLength(1);
    expect(sentSlackMessages[0].webhookUrl).toBe(trackWebhook);
    expect(JSON.stringify(sentSlackMessages[0].payload)).toContain("6x800m @ 5K pace");
    expect(JSON.stringify(sentSlackMessages[0].payload)).toContain("<!date^");

    // 7. Signed-out visitors cannot see workoutNotes; signed-in members can
    const anonEvents = await inject({ method: "GET", url: "/api/v1/events" });
    const anonTrack = anonEvents.json().events.find((e: { id: string }) => e.id === trackEventId);
    expect(anonTrack.workoutNotes).toBeNull();

    const authEvents = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: coach.cookie },
    });
    const authTrack = authEvents.json().events.find((e: { id: string }) => e.id === trackEventId);
    expect(authTrack.workoutNotes).toBe(workoutText);

    // 8. Swim event falls back to default (#general) webhook via POST /api/v1/events/:id/slack
    const swimEvRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Masters Swim",
        category: "swim",
        location: "Civic Pool",
        startsAt,
        endsAt,
        workoutNotes: "Main: 10x100 on 1:35",
      },
    });
    const swimEventId = swimEvRes.json().event.id as string;
    sentSlackMessages.length = 0;
    const postSwimSlack = await inject({
      method: "POST",
      url: `/api/v1/events/${swimEventId}/slack`,
      headers: { cookie: coach.cookie },
      payload: {},
    });
    expect(postSwimSlack.statusCode).toBe(200);
    expect(postSwimSlack.json().slack.channels).toEqual(["#general"]);
    expect(sentSlackMessages).toHaveLength(1);
    expect(sentSlackMessages[0].webhookUrl).toBe(generalWebhook);

    // 9. Members Area community buttons (Slack invite + Strava club) gated to active members/coaches/admins
    const slackInvite = "https://join.slack.com/t/demo-club/shared_invite/zt-secret123";
    const stravaUrl = "https://www.strava.com/clubs/DemoTriClub";
    const saveCommunity = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        memberCommunityLinks: {
          slackEnabled: true,
          slackInviteUrl: slackInvite,
          stravaEnabled: true,
          stravaClubUrl: stravaUrl,
        },
      },
    });
    expect(saveCommunity.statusCode).toBe(200);

    // Signed-out visitors must NOT see Slack invite or Strava community links
    const anonSettings = await inject({ method: "GET", url: "/api/v1/settings" });
    expect(anonSettings.json().settings.memberCommunityLinks).toBeUndefined();
    expect(anonSettings.body).not.toContain("zt-secret123");

    // Expired members must NOT see the Slack invite link
    const expiredMember = await signInAs("owen.kim@example.com");
    const expiredSettings = await inject({
      method: "GET",
      url: "/api/v1/settings",
      headers: { cookie: expiredMember.cookie },
    });
    expect(expiredSettings.json().settings.memberCommunityLinks).toBeUndefined();
    expect(expiredSettings.body).not.toContain("zt-secret123");

    // Active members receive both enabled links
    const activeMember = await signInAs("maya.chen@example.com");
    const activeSettings = await inject({
      method: "GET",
      url: "/api/v1/settings",
      headers: { cookie: activeMember.cookie },
    });
    expect(activeSettings.json().settings.memberCommunityLinks).toEqual({
      slackInviteUrl: slackInvite,
      stravaClubUrl: stravaUrl,
    });

    // Disabling Slack hides only Slack while keeping Strava active
    await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        memberCommunityLinks: {
          slackEnabled: false,
          slackInviteUrl: slackInvite,
          stravaEnabled: true,
          stravaClubUrl: stravaUrl,
        },
      },
    });
    const stravaOnlySettings = await inject({
      method: "GET",
      url: "/api/v1/settings",
      headers: { cookie: activeMember.cookie },
    });
    expect(stravaOnlySettings.json().settings.memberCommunityLinks).toEqual({
      slackInviteUrl: null,
      stravaClubUrl: stravaUrl,
    });
  });

  it("supports multiple admins (with last-admin safeguard) and custom club roles / board positions with dynamic contact routing", async () => {
    const admin = await signInAs("admin@thedemoclub.org");

    // 1. Fetch members so we have IDs for admin, maya, and carlos
    const membersRes = await inject({
      method: "GET",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
    });
    expect(membersRes.statusCode).toBe(200);
    const membersList = membersRes.json().members as Array<{ id: string; email: string; role: string }>;
    const adminUser = membersList.find((m) => m.email === "admin@thedemoclub.org")!;
    const mayaUser = membersList.find((m) => m.email === "maya.chen@example.com")!;
    const carlosUser = membersList.find((m) => m.email === "carlos.mendez@example.com")!;

    // 2. Last-admin safeguard prevents accidentally removing the only admin
    const selfDemote = await inject({
      method: "PATCH",
      url: `/api/v1/admin/members/${adminUser.id}`,
      headers: { cookie: admin.cookie },
      payload: { role: "member" },
    });
    expect(selfDemote.statusCode).toBe(400);
    expect(selfDemote.json().error).toMatch(/last remaining admin/i);

    // 3. Promote a second member to admin -> both admins can access /api/v1/admin/*
    const promoteRes = await inject({
      method: "PATCH",
      url: `/api/v1/admin/members/${mayaUser.id}`,
      headers: { cookie: admin.cookie },
      payload: { role: "admin" },
    });
    expect(promoteRes.statusCode).toBe(200);

    const secondAdmin = await signInAs("maya.chen@example.com");
    const secondAdminCheck = await inject({
      method: "GET",
      url: "/api/v1/admin/roles",
      headers: { cookie: secondAdmin.cookie },
    });
    expect(secondAdminCheck.statusCode).toBe(200);

    // 4. Create a custom Board Position ("Bike Director") assigned to Maya
    const createRoleRes = await inject({
      method: "POST",
      url: "/api/v1/admin/roles",
      headers: { cookie: secondAdmin.cookie },
      payload: {
        title: "Bike Director",
        description: "Coordinates weekend group rides and bike safety.",
        sortOrder: 5,
        isPublic: true,
        showInContact: true,
        userIds: [mayaUser.id],
      },
    });
    expect(createRoleRes.statusCode).toBe(201);
    const bikeRole = createRoleRes.json().role;
    expect(bikeRole.slug).toBe("bike-director");
    expect(bikeRole.members).toHaveLength(1);
    expect(bikeRole.members[0].id).toBe(mayaUser.id);

    // 5. Public GET /api/v1/roles returns names without leaking emails
    const publicRolesRes = await inject({ method: "GET", url: "/api/v1/roles" });
    expect(publicRolesRes.statusCode).toBe(200);
    const pubBike = publicRolesRes.json().roles.find((r: { slug: string }) => r.slug === "bike-director");
    expect(pubBike).toBeTruthy();
    expect(pubBike.members[0].firstName).toBe("Maya");
    expect(pubBike.members[0].email).toBeUndefined();

    // 6. Public settings automatically surface contactable role, and contact form routes to Maya
    const settingsRes = await inject({ method: "GET", url: "/api/v1/settings" });
    expect(
      settingsRes.json().settings.contactRecipients.some(
        (r: { id: string; label: string }) => r.id === "role:bike-director" && r.label === "Bike Director",
      ),
    ).toBe(true);

    built.emailSender.clearMemory();
    const contactMaya = await inject({
      method: "POST",
      url: "/api/v1/comms/contact",
      payload: {
        name: "Rider",
        email: "rider@example.com",
        subject: "Saturday route?",
        message: "Is the A group doing the coastal loop?",
        recipientId: "role:bike-director",
      },
    });
    expect(contactMaya.statusCode).toBe(201);
    expect(built.emailSender.getSentMemory().some((m) => m.to === "maya.chen@example.com")).toBe(true);

    // 7. Reassign Bike Director to Carlos (board rotation!) -> contact routing immediately follows Carlos
    const reassignRes = await inject({
      method: "PATCH",
      url: `/api/v1/admin/roles/${bikeRole.id}`,
      headers: { cookie: admin.cookie },
      payload: { userIds: [carlosUser.id] },
    });
    expect(reassignRes.statusCode).toBe(200);
    expect(reassignRes.json().role.members).toHaveLength(1);
    expect(reassignRes.json().role.members[0].id).toBe(carlosUser.id);

    built.emailSender.clearMemory();
    const contactCarlos = await inject({
      method: "POST",
      url: "/api/v1/comms/contact",
      payload: {
        name: "Rider 2",
        email: "rider2@example.com",
        subject: "Bike clinic?",
        message: "When is the next flat-tire clinic?",
        recipientId: "role:bike-director",
      },
    });
    expect(contactCarlos.statusCode).toBe(201);
    expect(built.emailSender.getSentMemory().some((m) => m.to === "carlos.mendez@example.com")).toBe(true);
    expect(built.emailSender.getSentMemory().some((m) => m.to === "maya.chen@example.com")).toBe(false);

    // 8. Delete the role cleanly and restore Maya's role
    const delRole = await inject({
      method: "DELETE",
      url: `/api/v1/admin/roles/${bikeRole.id}`,
      headers: { cookie: admin.cookie },
    });
    expect(delRole.statusCode).toBe(200);

    const demoteMaya = await inject({
      method: "PATCH",
      url: `/api/v1/admin/members/${mayaUser.id}`,
      headers: { cookie: admin.cookie },
      payload: { role: "member" },
    });
    expect(demoteMaya.statusCode).toBe(200);
  });

  it("enforces granular privacy controls, tokenized iCal scopes/rotation, page visibility rules, Early Bird sale windows, and test emails", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const active = await signInAs("maya.chen@example.com");
    const expired = await signInAs("owen.kim@example.com");

    // 1. Tokenized iCal rotation & scope=registered
    const tok1Res = await inject({
      method: "GET",
      url: "/api/v1/members/me/calendar-token",
      headers: { cookie: active.cookie },
    });
    const oldToken = tok1Res.json().token as string;

    const regFeed = await inject({
      method: "GET",
      url: `/api/v1/events/calendar.ics?token=${encodeURIComponent(oldToken)}&scope=registered`,
    });
    expect(regFeed.statusCode).toBe(200);
    expect(regFeed.body).toContain("BEGIN:VCALENDAR");

    const rotRes = await inject({
      method: "POST",
      url: "/api/v1/members/me/calendar-token/rotate",
      headers: { cookie: active.cookie },
    });
    expect(rotRes.statusCode).toBe(200);
    expect(rotRes.json().token).not.toBe(oldToken);

    const oldTokCheck = await inject({
      method: "GET",
      url: `/api/v1/events/calendar.ics?token=${encodeURIComponent(oldToken)}`,
    });
    expect(oldTokCheck.statusCode).toBe(401);

    // 2. Announcement Privacy Controls + Per-Event Visibility across /events and /calendar.ics
    const hideAllAnn = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        privacy: {
          publicShowAnnouncementTitles: false,
          publicShowAnnouncementBodies: false,
        },
      },
    });
    expect(hideAllAnn.statusCode).toBe(200);

    const anonHiddenAnn = await inject({ method: "GET", url: "/api/v1/comms/announcements" });
    expect(anonHiddenAnn.json().announcements).toEqual([]);
    expect(anonHiddenAnn.json().announcementsHidden).toBe(true);

    const openAnn = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        privacy: {
          publicShowAnnouncementTitles: true,
          publicShowAnnouncementBodies: true,
        },
      },
    });
    expect(openAnn.statusCode).toBe(200);

    const pubAnn = await inject({ method: "GET", url: "/api/v1/comms/announcements" });
    expect(pubAnn.json().announcements[0].bodyHidden).toBe(false);
    expect(pubAnn.json().announcements[0].bodyHtml).toBeTruthy();

    // Restore default announcement privacy
    await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        privacy: {
          publicShowAnnouncementTitles: true,
          publicShowAnnouncementBodies: false,
        },
      },
    });

    // 3. Page-Level Visibility Rules enforced at edge router
    await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        pageVisibilityRules: [{ path: "/kit.html", access: "active_member" }],
      },
    });

    const anonGate = await checkPageVisibility(
      new Request("http://localhost:3000/kit.html"),
      testDb,
      testConfig,
    );
    expect(anonGate?.status).toBe(401);

    const expiredGate = await checkPageVisibility(
      new Request("http://localhost:3000/kit.html", { headers: { cookie: expired.cookie } }),
      testDb,
      testConfig,
    );
    expect(expiredGate?.status).toBe(403);

    const activePass = await checkPageVisibility(
      new Request("http://localhost:3000/kit.html", { headers: { cookie: active.cookie } }),
      testDb,
      testConfig,
    );
    expect(activePass).toBeNull();

    // 4. Early Bird Sale Window Dates hide closed tiers and reject expired checkout attempts
    const pastStart = new Date(Date.now() - 1000 * 60 * 60 * 24 * 60).toISOString();
    const pastEnd = new Date(Date.now() - 1000 * 60 * 60 * 24 * 10).toISOString();
    const closedTierRes = await inject({
      method: "POST",
      url: "/api/v1/admin/member-types",
      headers: { cookie: admin.cookie },
      payload: {
        slug: "expired-early-bird",
        name: "Closed Early Bird",
        priceCents: 6500,
        billingInterval: "year",
        availableFrom: pastStart,
        availableUntil: pastEnd,
      },
    });
    expect(closedTierRes.statusCode).toBe(201);
    const closedTierId = closedTierRes.json().memberType.id as string;

    const publicTypes = await inject({ method: "GET", url: "/api/v1/members/types" });
    expect(
      publicTypes.json().memberTypes.some((t: { slug: string }) => t.slug === "expired-early-bird"),
    ).toBe(false);

    const joinClosed = await inject({
      method: "POST",
      url: "/api/v1/billing/join",
      payload: {
        email: "late@example.com",
        firstName: "Late",
        lastName: "Joiner",
        memberTypeSlug: "expired-early-bird",
        waiverAccepted: true,
      },
    });
    expect(joinClosed.statusCode).toBe(400);

    await inject({
      method: "DELETE",
      url: `/api/v1/admin/member-types/${closedTierId}`,
      headers: { cookie: admin.cookie },
    });

    // 5. Send Test Email to Me
    built.emailSender.clearMemory();
    const testMailRes = await inject({
      method: "POST",
      url: "/api/v1/comms/announcements/test",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Spring Kickoff Newsletter",
        bodyMarkdown: "## Welcome!\n\nSee you at **Masters Swim**.",
      },
    });
    expect(testMailRes.statusCode).toBe(200);
    expect(testMailRes.json().sentTo).toBe("admin@thedemoclub.org");
    expect(
      built.emailSender
        .getSentMemory()
        .some((m) => m.to === "admin@thedemoclub.org" && m.subject.includes("[Test]")),
    ).toBe(true);
  });

  it("brands /dev-inbox dynamically, signals Cloudflare email fallbacks, returns full OTP user payloads, and exposes /api/v1/admin/usage", async () => {
    // 1. /dev-inbox uses CLUB_NAME dynamically (never hardcoded Demo Club)
    let failCloudflare = true;
    const cfConfig = loadConfig({
      NODE_ENV: "production",
      APP_URL: "https://bayareatri.org",
      CLUB_NAME: "Bay Area Tri Club",
      CLUB_DOMAIN: "bayareatri.org",
      EMAIL_PROVIDER: "cloudflare",
      EMAIL_FROM: "Bay Area Tri Club <noreply@bayareatri.org>",
      ENABLE_DEV_INBOX: "true",
      SESSION_SECRET: "test-session-secret-1234567890",
      JWT_SECRET: "test-jwt-secret-1234567890",
    });

    const cfBuilt = createClubRosterApp({
      db: testDb,
      config: cfConfig,
      cfEmailBinding: {
        async send() {
          if (failCloudflare) {
            throw new Error("Sending domain not verified");
          }
          return { messageId: "cf_live_ok_1" };
        },
      },
    });

    const cfReq = async (method: string, url: string, payload?: unknown, cookie?: string) => {
      const headers = new Headers();
      if (cookie) headers.set("cookie", cookie);
      if (payload !== undefined) headers.set("content-type", "application/json");
      return cfBuilt.app.request(`http://localhost:3000${url}`, {
        method,
        headers,
        body: payload !== undefined ? JSON.stringify(payload) : undefined,
      });
    };

    const inboxPage = await cfReq("GET", "/dev-inbox");
    expect(inboxPage.status).toBe(200);
    const inboxHtml = await inboxPage.text();
    expect(inboxHtml).toContain("Bay Area Tri Club Email Inbox");
    expect(inboxHtml).toContain("Back to Bay Area Tri Club");
    expect(inboxHtml).not.toContain("Back to Demo Club");

    // 2. When Cloudflare Email Sending fails with ENABLE_DEV_INBOX=true, magic-link surfaces fallbackToDevInbox + /dev-inbox
    const mlFallbackRes = await cfReq("POST", "/api/v1/auth/magic-link", {
      email: "admin@thedemoclub.org",
    });
    expect(mlFallbackRes.status).toBe(200);
    const mlFallbackJson = (await mlFallbackRes.json()) as {
      ok: boolean;
      message: string;
      fallbackToDevInbox?: boolean;
      devInboxUrl?: string;
      fallbackReason?: string;
    };
    expect(mlFallbackJson.fallbackToDevInbox).toBe(true);
    expect(mlFallbackJson.devInboxUrl).toBe("/dev-inbox");
    expect(mlFallbackJson.message).toContain("bayareatri.org");
    expect(mlFallbackJson.fallbackReason).toContain("Sending domain not verified");

    // 3. Verify 6-digit OTP returns full user shape (including membershipStatus) & /auth/me sets Cache-Control: no-store
    const sentMsg = cfBuilt.emailSender.getSentMemory().find((m) => m.to === "admin@thedemoclub.org");
    const code = sentMsg?.text.match(/6-digit code:\s*(\d{6})/)?.[1];
    expect(code).toBeTruthy();

    const verifyRes = await cfReq("POST", "/api/v1/auth/verify-code", {
      email: "admin@thedemoclub.org",
      code,
    });
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as {
      ok: boolean;
      user: { role: string; membershipStatus: string };
    };
    expect(verifyJson.user.role).toBe("admin");
    expect(verifyJson.user.membershipStatus).toBe("active");
    const cfAdminCookie = (verifyRes.headers.get("set-cookie") ?? "").split(";")[0];

    const meRes = await cfReq("GET", "/api/v1/auth/me", undefined, cfAdminCookie);
    expect(meRes.headers.get("cache-control")).toBe("no-store");

    // 4. GET /api/v1/admin/usage reports recent Cloudflare fallback + monthly email counts + D1 record counts
    const usageFailRes = await cfReq("GET", "/api/v1/admin/usage", undefined, cfAdminCookie);
    expect(usageFailRes.status).toBe(200);
    const usageFail = (await usageFailRes.json()) as {
      email: { sentThisMonth: number; authEmailsThisMonth: number; monthlyLimit: number };
      emailHealth: { hasRecentFallback: boolean; recentFallbackCount: number; lastFallbackReason: string | null };
      database: { members: number; activeMembers: number; events: number; announcements: number };
      cloudflare: { configured: boolean };
    };
    expect(usageFail.emailHealth.hasRecentFallback).toBe(true);
    expect(usageFail.emailHealth.recentFallbackCount).toBeGreaterThanOrEqual(1);
    expect(usageFail.emailHealth.lastFallbackReason).toContain("Sending domain not verified");
    expect(usageFail.email.sentThisMonth).toBeGreaterThan(0);
    expect(usageFail.email.authEmailsThisMonth).toBeGreaterThan(0);
    expect(usageFail.email.monthlyLimit).toBe(3000);
    expect(usageFail.database.members).toBeGreaterThan(0);
    expect(usageFail.database.activeMembers).toBeGreaterThan(0);
    expect(usageFail.cloudflare.configured).toBe(false);

    // 5. Once Cloudflare Email Sending succeeds, fallback flag clears automatically
    failCloudflare = false;
    const mlLiveRes = await cfReq("POST", "/api/v1/auth/magic-link", {
      email: "admin@thedemoclub.org",
    });
    expect(mlLiveRes.status).toBe(200);
    const mlLiveJson = (await mlLiveRes.json()) as { fallbackToDevInbox?: boolean };
    expect(mlLiveJson.fallbackToDevInbox).toBeUndefined();

    const usageOkRes = await cfReq("GET", "/api/v1/admin/usage", undefined, cfAdminCookie);
    expect(usageOkRes.status).toBe(200);
    const usageOk = (await usageOkRes.json()) as {
      emailHealth: { hasRecentFallback: boolean; lastSuccessAt: string | null };
    };
    expect(usageOk.emailHealth.hasRecentFallback).toBe(false);
    expect(usageOk.emailHealth.lastSuccessAt).toBeTruthy();
  });

  it("serves full OpenAPI 3.1 schemas, /llms.txt, CSV round-trip & bulk member upsert, and OAuth 2.1 Streamable HTTP /mcp", async () => {
    const admin = await signInAs("admin@thedemoclub.org", true);
    const coach = await signInAs("coach@thedemoclub.org", true);
    const member = await signInAs("maya.chen@example.com");

    // 1. Full OpenAPI 3.1 schemas derived from Zod + OAuth 2.1 security scheme + /api/docs banner
    const specRes = await inject({ method: "GET", url: "/api/openapi.json" });
    expect(specRes.statusCode).toBe(200);
    const spec = specRes.json();
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.info.version).toBe("0.5.0");
    expect(spec.components.securitySchemes.oauth2.type).toBe("oauth2");
    expect(spec.components.securitySchemes.apiKeyAuth).toBeUndefined();
    expect(spec.paths["/api/v1/auth/api-keys"]).toBeUndefined();
    expect(spec.paths["/.well-known/oauth-protected-resource"]).toBeTruthy();
    expect(spec.components.schemas.AdminUpsertMemberRequest.properties.firstName.type).toBe("string");
    expect(spec.components.schemas.AdminUpsertMemberRequest.required).toEqual(
      expect.arrayContaining(["email", "firstName", "lastName"]),
    );
    expect(spec.components.schemas.CreateEventRequest.properties.recurrence.properties.frequency.enum).toEqual([
      "weekly",
      "biweekly",
      "monthly",
    ]);
    expect(spec.components.schemas.UpdateEventRequest.properties.workoutNotes.type).toBe("string");
    expect(
      spec.paths["/api/v1/admin/members/bulk"].post.requestBody.content["application/json"].schema.$ref,
    ).toBe("#/components/schemas/AdminBulkUpsertMembersRequest");
    expect(spec.paths["/mcp"].post.security).toBeTruthy();

    const docsRes = await inject({ method: "GET", url: "/api/docs" });
    expect(docsRes.statusCode).toBe(200);
    expect(docsRes.body).toContain("/llms.txt");
    expect(docsRes.body).toContain("/mcp");
    expect(docsRes.body).toContain("OAuth 2.1");

    // 2. Self-documenting /llms.txt
    const llmsRes = await inject({ method: "GET", url: "/llms.txt" });
    expect(llmsRes.statusCode).toBe(200);
    expect(llmsRes.headers.get("content-type")).toContain("text/plain");
    expect(llmsRes.body).toContain("/api/openapi.json");
    expect(llmsRes.body).toContain("/mcp");
    expect(llmsRes.body).toContain("OAuth 2.1");
    expect(llmsRes.body).toContain("User-Agent");
    expect(llmsRes.body).toContain("/api/v1/admin/members/bulk");

    // 3. OAuth 2.1 discovery, Dynamic Client Registration, PKCE S256, consent, token exchange & refresh rotation
    const mcpUnauth = await inject({
      method: "POST",
      url: "/mcp",
      payload: { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    });
    expect(mcpUnauth.statusCode).toBe(401);
    expect(mcpUnauth.headers.get("www-authenticate")).toContain(
      'resource_metadata="http://localhost:3000/.well-known/oauth-protected-resource"',
    );

    const prmRes = await inject({ method: "GET", url: "/.well-known/oauth-protected-resource" });
    expect(prmRes.statusCode).toBe(200);
    expect(prmRes.json().resource).toBe("http://localhost:3000/mcp");
    expect(prmRes.json().authorization_servers).toEqual(["http://localhost:3000"]);

    const asRes = await inject({ method: "GET", url: "/.well-known/oauth-authorization-server" });
    expect(asRes.statusCode).toBe(200);
    expect(asRes.json().code_challenge_methods_supported).toEqual(["S256"]);
    expect(asRes.json().registration_endpoint).toBe("http://localhost:3000/oauth/register");

    // Reject non-https non-localhost redirect URIs
    const badReg = await inject({
      method: "POST",
      url: "/oauth/register",
      payload: { client_name: "Bad Client", redirect_uris: ["http://evil.example.com/cb"] },
    });
    expect(badReg.statusCode).toBe(400);

    // Register a valid MCP client (e.g. Claude)
    const redirectUri = "https://claude.ai/api/mcp/auth_callback";
    const regRes = await inject({
      method: "POST",
      url: "/oauth/register",
      payload: { client_name: "Claude", redirect_uris: [redirectUri] },
    });
    expect(regRes.statusCode).toBe(201);
    const clientId = regRes.json().client_id as string;
    expect(clientId.startsWith("cr_client_")).toBe(true);

    const codeVerifier = "test-pkce-verifier-with-plenty-of-entropy-1234567890abcdef";
    const codeChallenge = await sha256Base64Url(codeVerifier);
    const authQs = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      state: "xyz123",
      scope: "mcp:tools",
      resource: "http://localhost:3000/mcp",
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    }).toString();

    // Unauthenticated GET /oauth/authorize renders sign-in UI
    const authAnon = await inject({ method: "GET", url: `/oauth/authorize?${authQs}` });
    expect(authAnon.statusCode).toBe(200);
    expect(authAnon.body).toContain("Sign in to connect Claude");

    // Member role gets 403 on consent screen
    const authMember = await inject({
      method: "GET",
      url: `/oauth/authorize?${authQs}`,
      headers: { cookie: member.cookie },
    });
    expect(authMember.statusCode).toBe(403);

    // Admin sees consent screen and approves
    const authAdminView = await inject({
      method: "GET",
      url: `/oauth/authorize?${authQs}`,
      headers: { cookie: admin.cookie },
    });
    expect(authAdminView.statusCode).toBe(200);
    expect(authAdminView.body).toContain("Authorize Claude");

    const approveRes = await inject({
      method: "POST",
      url: "/oauth/authorize",
      headers: { cookie: admin.cookie },
      payload: {
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        state: "xyz123",
        scope: "mcp:tools",
        resource: "http://localhost:3000/mcp",
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        decision: "approve",
      },
    });
    expect(approveRes.statusCode).toBe(302);
    const loc = new URL(approveRes.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe(redirectUri);
    expect(loc.searchParams.get("state")).toBe("xyz123");
    const authCode = loc.searchParams.get("code")!;
    expect(authCode).toBeTruthy();

    // Wrong PKCE verifier fails and consumes the single-use code
    const badPkce = await inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grant_type: "authorization_code",
        code: authCode,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: "wrong-verifier-value-that-does-not-match-at-all",
      },
    });
    expect(badPkce.statusCode).toBe(400);

    // Re-approve to get a fresh code and exchange with valid PKCE verifier
    const approveRes2 = await inject({
      method: "POST",
      url: "/oauth/authorize",
      headers: { cookie: admin.cookie },
      payload: {
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        state: "xyz456",
        scope: "mcp:tools",
        resource: "http://localhost:3000/mcp",
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        decision: "approve",
      },
    });
    const authCode2 = new URL(approveRes2.headers.get("location")!).searchParams.get("code")!;

    const tokenRes = await inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grant_type: "authorization_code",
        code: authCode2,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: codeVerifier,
      },
    });
    expect(tokenRes.statusCode).toBe(200);
    expect(tokenRes.headers.get("cache-control")).toBe("no-store");
    const oauthAccessToken = tokenRes.json().access_token as string;
    const oauthRefreshToken = tokenRes.json().refresh_token as string;
    expect(oauthAccessToken).toBeTruthy();
    expect(oauthRefreshToken.startsWith("cr_rt_")).toBe(true);

    // Code replay must fail
    const replayRes = await inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grant_type: "authorization_code",
        code: authCode2,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: codeVerifier,
      },
    });
    expect(replayRes.statusCode).toBe(400);

    // 4. CSV export -> snake_case & empty-string round-trip into single and bulk upsert (using OAuth Bearer token)
    const csvRes = await inject({
      method: "GET",
      url: "/api/v1/admin/export/members?format=csv",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain("first_name,last_name,phone,gender,role,membership_status");

    const snakeSingle = await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
      payload: {
        email: "csv.roundtrip@example.com",
        first_name: "Casey",
        last_name: "Runner",
        phone: "",
        role: "",
        membership_status: "active",
        expires_at: "",
        directory_opt_in: "false",
        email_bounced: "false",
        custom_fields_json: '{"usatNumber":"USAT-999","shirtSize":"M"}',
        waiver_accepted_at: "2026-06-01",
      },
    });
    expect(snakeSingle.statusCode).toBe(201);
    expect(snakeSingle.json().email).toBe("csv.roundtrip@example.com");

    const bulkRes = await inject({
      method: "POST",
      url: "/api/v1/admin/members/bulk",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
      payload: {
        members: [
          {
            email: "csv.roundtrip@example.com",
            first_name: "Casey",
            last_name: "Runner-Updated",
            phone: "",
            membership_status: "active",
            expires_at: "2027-12-31",
            custom_fields_json: '{"usatNumber":"USAT-1000"}',
          },
          {
            email: "bulk.new@example.com",
            firstName: "Jordan",
            lastName: "Cyclist",
            phone: "",
            status: "active",
            expiresAt: "",
          },
          {
            email: "not-an-email",
            firstName: "Bad",
            lastName: "Row",
          },
        ],
      },
    });
    expect(bulkRes.statusCode).toBe(200);
    const bulkJson = bulkRes.json();
    expect(bulkJson.ok).toBe(false);
    expect(bulkJson.total).toBe(3);
    expect(bulkJson.created).toBe(1);
    expect(bulkJson.updated).toBe(1);
    expect(bulkJson.failed).toBe(1);
    expect(bulkJson.errors).toHaveLength(1);
    expect(bulkJson.errors[0].index).toBe(2);

    // 5. Streamable HTTP MCP endpoint (/mcp) with OAuth 2.1 Bearer access token
    const mcpGet = await inject({ method: "GET", url: "/mcp" });
    expect(mcpGet.statusCode).toBe(405);

    const mcpMemberForbidden = await inject({
      method: "POST",
      url: "/mcp",
      headers: { cookie: member.cookie },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} },
    });
    expect(mcpMemberForbidden.statusCode).toBe(403);

    const mcpInit = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-03-26" },
      },
    });
    expect(mcpInit.statusCode).toBe(200);
    expect(mcpInit.json().result.serverInfo.name).toBe("clubroster-mcp");
    expect(mcpInit.json().result.capabilities.tools).toBeTruthy();

    const mcpNotif = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
      payload: { jsonrpc: "2.0", method: "notifications/initialized" },
    });
    expect(mcpNotif.statusCode).toBe(202);

    const mcpToolsList = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
      payload: { jsonrpc: "2.0", id: 2, method: "tools/list" },
    });
    expect(mcpToolsList.statusCode).toBe(200);
    const toolNames = (mcpToolsList.json().result.tools as Array<{ name: string }>).map(
      (t) => t.name,
    );
    expect(toolNames).toEqual(
      expect.arrayContaining([
        "list_members",
        "upsert_members",
        "list_events",
        "create_event",
        "update_event_workout",
        "post_event_to_slack",
        "send_announcement",
        "get_usage",
      ]),
    );

    const mcpUpsert = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "upsert_members",
          arguments: {
            members: [
              {
                email: "mcp.athlete@example.com",
                first_name: "Morgan",
                last_name: "Zwift",
                membership_status: "active",
                expires_at: "",
              },
            ],
          },
        },
      },
    });
    expect(mcpUpsert.statusCode).toBe(200);
    expect(mcpUpsert.json().result.isError).toBeUndefined();
    expect(mcpUpsert.json().result.structuredContent.created).toBe(1);

    const startsAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000 + 3600_000).toISOString();
    const mcpCreateEv = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "create_event",
          arguments: {
            title: "MCP Track Intervals",
            category: "run",
            location: "Foothill Track",
            startsAt,
            endsAt,
          },
        },
      },
    });
    expect(mcpCreateEv.statusCode).toBe(200);
    const mcpEventId = mcpCreateEv.json().result.structuredContent.event.id as string;
    expect(mcpEventId).toBeTruthy();

    // Coach OAuth flow: coach gets coach-scoped token (can update workout + post to Slack, blocked on admin get_usage)
    const coachApprove = await inject({
      method: "POST",
      url: "/oauth/authorize",
      headers: { cookie: coach.cookie },
      payload: {
        response_type: "code",
        client_id: clientId,
        redirect_uri: redirectUri,
        state: "coach1",
        scope: "mcp:tools",
        resource: "http://localhost:3000/mcp",
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        decision: "approve",
      },
    });
    const coachCode = new URL(coachApprove.headers.get("location")!).searchParams.get("code")!;
    const coachTokRes = await inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grant_type: "authorization_code",
        code: coachCode,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: codeVerifier,
      },
    });
    expect(coachTokRes.statusCode).toBe(200);
    const coachOAuthToken = coachTokRes.json().access_token as string;

    sentSlackMessages.length = 0;
    const mcpCoachWorkout = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${coachOAuthToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "update_event_workout",
          arguments: {
            eventId: mcpEventId,
            workoutNotes: "8x400m @ 5K pace",
            postToSlack: true,
          },
        },
      },
    });
    expect(mcpCoachWorkout.statusCode).toBe(200);
    expect(mcpCoachWorkout.json().result.isError).toBeUndefined();
    expect(mcpCoachWorkout.json().result.structuredContent.event.workoutNotes).toBe(
      "8x400m @ 5K pace",
    );
    expect(sentSlackMessages).toHaveLength(1);

    const mcpCoachUsage = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${coachOAuthToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "get_usage", arguments: {} },
      },
    });
    expect(mcpCoachUsage.statusCode).toBe(200);
    expect(mcpCoachUsage.json().result.isError).toBe(true);

    const mcpAdminUsage = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${oauthAccessToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "get_usage", arguments: {} },
      },
    });
    expect(mcpAdminUsage.statusCode).toBe(200);
    expect(mcpAdminUsage.json().result.isError).toBeUndefined();
    expect(mcpAdminUsage.json().result.structuredContent.database.members).toBeGreaterThan(0);

    // 6. Refresh token rotation & admin revocation via /api/v1/admin/oauth/connections
    const refreshRes = await inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grant_type: "refresh_token",
        refresh_token: oauthRefreshToken,
        client_id: clientId,
      },
    });
    expect(refreshRes.statusCode).toBe(200);
    const rotatedRefreshToken = refreshRes.json().refresh_token as string;
    expect(rotatedRefreshToken).not.toBe(oauthRefreshToken);

    // Reusing old rotated refresh token fails
    const reuseOldRefresh = await inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grant_type: "refresh_token",
        refresh_token: oauthRefreshToken,
        client_id: clientId,
      },
    });
    expect(reuseOldRefresh.statusCode).toBe(400);

    // Admin lists connected apps and revokes active connection
    const connList = await inject({
      method: "GET",
      url: "/api/v1/admin/oauth/connections",
      headers: { cookie: admin.cookie },
    });
    expect(connList.statusCode).toBe(200);
    const activeAdminConn = (
      connList.json().connections as Array<{ id: string; userEmail: string; revokedAt: string | null }>
    ).find((c) => c.userEmail === "admin@thedemoclub.org" && !c.revokedAt);
    expect(activeAdminConn).toBeTruthy();

    const revokeRes = await inject({
      method: "DELETE",
      url: `/api/v1/admin/oauth/connections/${activeAdminConn!.id}`,
      headers: { cookie: admin.cookie },
    });
    expect(revokeRes.statusCode).toBe(200);

    const refreshAfterRevoke = await inject({
      method: "POST",
      url: "/oauth/token",
      payload: {
        grant_type: "refresh_token",
        refresh_token: rotatedRefreshToken,
        client_id: clientId,
      },
    });
    expect(refreshAfterRevoke.statusCode).toBe(400);
  });

  it("supports member soft-delete/restore with admin safeguards, list_members pagination & status consistency, lossless CSV round-trip, and non-UUID coachId (Issue #4)", async () => {
    const admin = await signInAs("admin@thedemoclub.org", true);
    const coach = await signInAs("coach@thedemoclub.org");
    const member = await signInAs("carlos.mendez@example.com");

    // 1. Verify MCP tools/list exposes delete_members & restore_members, aligned upsert_members schema, and non-UUID coachId
    const toolsRes = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(toolsRes.statusCode).toBe(200);
    const tools = toolsRes.json().result.tools as Array<{
      name: string;
      description: string;
      inputSchema: Record<string, unknown>;
    }>;
    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.has("delete_members")).toBe(true);
    expect(byName.has("restore_members")).toBe(true);

    // upsert_members schema includes startsAt, clubRoles, emailBounced, restoreDeleted and matches description
    const upsertProps = (
      (byName.get("upsert_members")!.inputSchema.properties as Record<string, unknown>).members as {
        items: { properties: Record<string, unknown> };
      }
    ).items.properties;
    expect(upsertProps.startsAt).toBeTruthy();
    expect(upsertProps.clubRoles).toBeTruthy();
    expect(upsertProps.emailBounced).toBeTruthy();
    expect(
      (byName.get("upsert_members")!.inputSchema.properties as Record<string, unknown>).restoreDeleted,
    ).toBeTruthy();

    // create_event.coachId does NOT require format: "uuid"
    const createEvCoachProp = (
      byName.get("create_event")!.inputSchema.properties as Record<string, Record<string, unknown>>
    ).coachId;
    expect(createEvCoachProp.format).toBeUndefined();

    // 2. Non-UUID coachId works in create_event (e.g. seeded coach IDs like demo-coach-1 / svtc-user-coach)
    const listCoaches = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_members", arguments: { role: "coach" } },
      },
    });
    expect(listCoaches.statusCode).toBe(200);
    const coachId = listCoaches.json().result.structuredContent.members[0].id as string;
    const startsAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000 + 3600_000).toISOString();
    const evWithCoach = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "create_event",
          arguments: {
            title: "Track With Non-UUID Coach",
            category: "run",
            location: "Stanford Track",
            startsAt,
            endsAt,
            coachId,
          },
        },
      },
    });
    expect(evWithCoach.statusCode).toBe(200);
    expect(evWithCoach.json().result.isError).toBeUndefined();
    expect(evWithCoach.json().result.structuredContent.event.coachId).toBe(coachId);

    // 3. Safeguard: Admin cannot soft-delete themselves via MCP delete_members
    const selfDelete = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "delete_members",
          arguments: { emails: ["admin@thedemoclub.org"] },
        },
      },
    });
    expect(selfDelete.statusCode).toBe(200);
    expect(selfDelete.json().result.isError).toBe(true);
    expect(selfDelete.json().result.structuredContent.error).toContain("currently authenticated admin");

    // 4. Soft-delete a member via MCP delete_members (revokes session, hides from default list & CSV, shows in Deleted section)
    const delMember = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: {
          name: "delete_members",
          arguments: { emails: ["carlos.mendez@example.com"] },
        },
      },
    });
    expect(delMember.statusCode).toBe(200);
    expect(delMember.json().result.isError).toBeUndefined();
    expect(delMember.json().result.structuredContent.deleted).toBe(1);

    // Soft-deleted member's existing session cookie is immediately invalidated
    const deletedMe = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: member.cookie },
    });
    expect(deletedMe.json().authenticated).toBe(false);

    // Excluded from default list_members, included under status="deleted"
    const defaultList = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 6,
        method: "tools/call",
        params: { name: "list_members", arguments: { limit: 2, offset: 0 } },
      },
    });
    const defaultBody = defaultList.json().result.structuredContent;
    expect(defaultBody.limit).toBe(2);
    expect(defaultBody.offset).toBe(0);
    expect(defaultBody.total).toBeGreaterThan(2);
    expect(defaultBody.hasMore).toBe(true);
    expect(defaultBody.counts.deleted).toBeGreaterThanOrEqual(1);
    expect(defaultBody.members[0].status).toBe(defaultBody.members[0].membershipStatus);

    const deletedList = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 7,
        method: "tools/call",
        params: { name: "list_members", arguments: { status: "deleted" } },
      },
    });
    const deletedMembers = deletedList.json().result.structuredContent.members as Array<{
      email: string;
      deletedAt: string | null;
    }>;
    expect(deletedMembers.some((m) => m.email === "carlos.mendez@example.com" && Boolean(m.deletedAt))).toBe(true);

    // 5. upsert_members with restoreDeleted: false skips soft-deleted member; restore_members restores them
    const skipDeletedUpsert = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 8,
        method: "tools/call",
        params: {
          name: "upsert_members",
          arguments: {
            restoreDeleted: false,
            members: [
              {
                email: "carlos.mendez@example.com",
                firstName: "Carlos",
                lastName: "Mendez",
                status: "active",
              },
            ],
          },
        },
      },
    });
    expect(skipDeletedUpsert.json().result.structuredContent.failed).toBe(1);

    const restoreRes = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 9,
        method: "tools/call",
        params: {
          name: "restore_members",
          arguments: { emails: ["carlos.mendez@example.com"] },
        },
      },
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().result.structuredContent.restored).toBe(1);

    // 6. Lossless CSV export & upsert round-trip for startsAt, memberTypeSlug, and clubRoles
    const roleUpsert = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "upsert_members",
          arguments: {
            members: [
              {
                email: "roundtrip.leader@example.com",
                firstName: "Taylor",
                lastName: "Leader",
                status: "active",
                memberTypeSlug: "annual",
                startsAt: "2025-01-15T00:00:00.000Z",
                expiresAt: "2027-01-15T00:00:00.000Z",
                clubRoles: ["president"],
              },
            ],
          },
        },
      },
    });
    expect(roleUpsert.statusCode).toBe(200);
    expect(roleUpsert.json().result.structuredContent.created).toBe(1);

    const csvExport = await inject({
      method: "GET",
      url: "/api/v1/admin/export/members?format=csv",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
    });
    expect(csvExport.statusCode).toBe(200);
    expect(csvExport.body).toContain("member_type_slug,starts_at,expires_at");
    expect(csvExport.body).toContain("club_roles,custom_fields_json");
    expect(csvExport.body).toContain("roundtrip.leader@example.com");
    expect(csvExport.body).toContain("2025-01-15T00:00:00.000Z");
    expect(csvExport.body).toContain("president");

    // Soft-delete & auto-restore via default upsert_members (restoreDeleted defaults to true)
    await inject({
      method: "POST",
      url: "/api/v1/admin/members/delete",
      headers: { cookie: admin.cookie },
      payload: { emails: ["roundtrip.leader@example.com"] },
    });
    const autoRestoreRes = await inject({
      method: "POST",
      url: "/api/v1/admin/members/bulk",
      headers: { cookie: admin.cookie },
      payload: {
        members: [
          {
            email: "roundtrip.leader@example.com",
            first_name: "Taylor",
            last_name: "Leader",
            membership_status: "active",
            member_type_slug: "annual",
            starts_at: "2025-01-15T00:00:00.000Z",
            expires_at: "2027-01-15T00:00:00.000Z",
            club_roles: "president",
          },
        ],
      },
    });
    expect(autoRestoreRes.statusCode).toBe(200);
    expect(autoRestoreRes.json().restored).toBe(1);

    // Coach search ignores deleted members
    const searchActive = await inject({
      method: "GET",
      url: "/api/v1/members/search?q=roundtrip.leader",
      headers: { cookie: coach.cookie },
    });
    expect(searchActive.json().members).toHaveLength(1);
  });

  it("counts orphan users without memberships consistently, returns full roster by default, and executes large bulk upserts atomically (Issue #5)", async () => {
    const admin = await signInAs("admin@thedemoclub.org", true);
    const coach = await signInAs("coach@thedemoclub.org", true);

    // 1. Simulate a pre-existing orphan user row with NO memberships row
    await testDb.insert(users).values({
      email: "orphan.member@example.com",
      firstName: "Orphan",
      lastName: "Athlete",
      role: "member",
    });

    // 2. list_members with NO limit returns ALL non-deleted members, and counts sum === total
    const fullListRes = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 101,
        method: "tools/call",
        params: { name: "list_members", arguments: {} },
      },
    });
    expect(fullListRes.statusCode).toBe(200);
    expect(fullListRes.json().result.isError).toBeUndefined();
    const fullBody = fullListRes.json().result.structuredContent;
    expect(fullBody.limit).toBeNull();
    expect(fullBody.hasMore).toBe(false);
    expect(fullBody.members.length).toBe(fullBody.total);

    const statusSum =
      fullBody.counts.active +
      fullBody.counts.pending +
      fullBody.counts.expired +
      fullBody.counts.canceled;
    expect(statusSum).toBe(fullBody.total);

    const orphanEntry = (fullBody.members as Array<{ email: string; status: string; membershipStatus: string }>).find(
      (m) => m.email === "orphan.member@example.com",
    );
    expect(orphanEntry).toBeTruthy();
    expect(orphanEntry!.status).toBe("pending");
    expect(orphanEntry!.membershipStatus).toBe("pending");

    // status="pending" filter also includes orphan users with NULL memberships.status
    const pendingRes = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 102,
        method: "tools/call",
        params: { name: "list_members", arguments: { status: "pending" } },
      },
    });
    const pendingBody = pendingRes.json().result.structuredContent;
    expect(pendingBody.total).toBe(fullBody.counts.pending);
    expect(
      (pendingBody.members as Array<{ email: string }>).some(
        (m) => m.email === "orphan.member@example.com",
      ),
    ).toBe(true);

    // 3. Atomic bulk upsert of 120 members (> D1's 100-param IN limit) including in-batch duplicate merge, customFields, clubRoles, waiver
    const batchMembers = Array.from({ length: 120 }, (_, i) => ({
      email: `batch.athlete.${i}@example.com`,
      firstName: `Batch${i}`,
      lastName: "Swimmer",
      status: i % 5 === 0 ? "expired" : "active",
      customFields: { lane: i % 4 + 1 },
      ...(i === 0 ? { clubRoles: ["president"], waiverAcceptedAt: "2026-01-10T00:00:00.000Z" } : {}),
    }));
    // Add duplicate of batch.athlete.1 in same request to verify clean in-batch merge
    batchMembers.push({
      email: "batch.athlete.1@example.com",
      firstName: "Batch1Updated",
      lastName: "Swimmer",
      status: "active",
      customFields: { lane: 9 },
    });

    const bulkRes = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 103,
        method: "tools/call",
        params: { name: "upsert_members", arguments: { members: batchMembers } },
      },
    });
    expect(bulkRes.statusCode).toBe(200);
    expect(bulkRes.json().result.isError).toBeUndefined();
    const bulkBody = bulkRes.json().result.structuredContent;
    expect(bulkBody.ok).toBe(true);
    expect(bulkBody.created).toBe(120);
    expect(bulkBody.updated).toBe(1);
    expect(bulkBody.failed).toBe(0);

    // Verify zero orphan users: every batch user has a matching membership row + default mailing subscriptions
    const sampleEmails = Array.from({ length: 120 }, (_, i) => `batch.athlete.${i}@example.com`);
    const insertedUsers = [
      ...(await testDb.select({ id: users.id, email: users.email, firstName: users.firstName }).from(users).where(inArray(users.email, sampleEmails.slice(0, 60)))),
      ...(await testDb.select({ id: users.id, email: users.email, firstName: users.firstName }).from(users).where(inArray(users.email, sampleEmails.slice(60)))),
    ];
    expect(insertedUsers.length).toBe(120);
    expect(insertedUsers.find((u) => u.email === "batch.athlete.1@example.com")?.firstName).toBe(
      "Batch1Updated",
    );

    const insertedUserIds = insertedUsers.map((u) => u.id);
    const insertedMemberships = [
      ...(await testDb.select({ userId: memberships.userId }).from(memberships).where(inArray(memberships.userId, insertedUserIds.slice(0, 60)))),
      ...(await testDb.select({ userId: memberships.userId }).from(memberships).where(inArray(memberships.userId, insertedUserIds.slice(60)))),
    ];
    expect(insertedMemberships.length).toBe(120);

    const sampleSubs = await testDb
      .select({ userId: mailingListSubscriptions.userId })
      .from(mailingListSubscriptions)
      .where(inArray(mailingListSubscriptions.userId, insertedUserIds.slice(0, 5)));
    expect(sampleSubs.length).toBeGreaterThanOrEqual(5);

    // 4. Full list_members returns all >120 members in one call with compact JSON text and consistent counts
    const afterBulkList = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 104,
        method: "tools/call",
        params: { name: "list_members", arguments: {} },
      },
    });
    expect(afterBulkList.statusCode).toBe(200);
    const afterText = afterBulkList.json().result.content[0].text as string;
    expect(afterText.includes("\n  ")).toBe(false); // compact JSON, not pretty-printed
    const afterBody = afterBulkList.json().result.structuredContent;
    expect(afterBody.members.length).toBe(afterBody.total);
    expect(afterBody.total).toBeGreaterThanOrEqual(125);
    expect(afterBody.hasMore).toBe(false);
    expect(
      afterBody.counts.active +
        afterBody.counts.pending +
        afterBody.counts.expired +
        afterBody.counts.canceled,
    ).toBe(afterBody.total);

    // Optional pagination still works when explicitly requested
    const pagedRes = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 105,
        method: "tools/call",
        params: { name: "list_members", arguments: { limit: 25, offset: 50 } },
      },
    });
    const pagedBody = pagedRes.json().result.structuredContent;
    expect(pagedBody.limit).toBe(25);
    expect(pagedBody.offset).toBe(50);
    expect(pagedBody.members.length).toBe(25);
    expect(pagedBody.hasMore).toBe(true);
    expect(pagedBody.nextOffset).toBe(75);

    // Direct MCP member dispatch enforces admin RBAC (coach rejected)
    const coachListRes = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${coach.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 106,
        method: "tools/call",
        params: { name: "list_members", arguments: {} },
      },
    });
    expect(coachListRes.statusCode).toBe(200);
    expect(coachListRes.json().result.isError).toBe(true);

    // 5. Expanded PATCH /api/v1/admin/members/:id edits profile, email, phone, tier, dates, custom fields, and club roles
    const targetUser = insertedUsers.find((u) => u.email === "batch.athlete.2@example.com")!;
    const patchRes = await inject({
      method: "PATCH",
      url: `/api/v1/admin/members/${targetUser.id}`,
      headers: { cookie: admin.cookie },
      payload: {
        firstName: "Edited",
        lastName: "Athlete",
        email: "edited.athlete@example.com",
        phone: "555-0199",
        status: "active",
        memberTypeSlug: "individual",
        startsAt: "2026-02-01",
        expiresAt: "2027-02-01",
        directoryOptIn: false,
        emailBounced: false,
        clubRoles: ["president"],
        customFields: { lane: 3, shirtSize: "M" },
      },
    });
    expect(patchRes.statusCode).toBe(200);

    // Duplicate email rejected with 409
    const dupPatchRes = await inject({
      method: "PATCH",
      url: `/api/v1/admin/members/${targetUser.id}`,
      headers: { cookie: admin.cookie },
      payload: { email: "admin@thedemoclub.org" },
    });
    expect(dupPatchRes.statusCode).toBe(409);

    const verifyEdited = await inject({
      method: "GET",
      url: "/api/v1/admin/members?q=edited.athlete@example.com",
      headers: { cookie: admin.cookie },
    });
    expect(verifyEdited.statusCode).toBe(200);
    const edited = verifyEdited.json().members[0];
    expect(edited.firstName).toBe("Edited");
    expect(edited.lastName).toBe("Athlete");
    expect(edited.email).toBe("edited.athlete@example.com");
    expect(edited.phone).toBe("555-0199");
    expect(edited.memberTypeSlug).toBe("individual");
    expect(edited.directoryOptIn).toBe(false);
    expect(edited.customFields.shirtSize).toBe("M");
    expect(edited.clubRoles.some((r: { slug: string }) => r.slug === "president")).toBe(true);
  });

  it("applies club emailTheme (logo, colors, and footer note) to announcements, test emails, and sign-in emails", async () => {
    const admin = await signInAs("admin@thedemoclub.org");

    const patchTheme = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        emailTheme: {
          logoUrl: "https://thedemoclub.org/images/logo.png",
          logoHeightPx: 48,
          headerBgColor: "#ffffff",
          headerTextColor: "#0f172a",
          accentColor: "#dc2626",
          footerNote: "Demo Endurance Club · 501(c)(3) Nonprofit",
        },
      },
    });
    expect(patchTheme.statusCode).toBe(200);
    expect(patchTheme.json().settings.emailTheme.logoUrl).toBe("https://thedemoclub.org/images/logo.png");
    expect(patchTheme.json().settings.emailTheme.accentColor).toBe("#dc2626");

    // 1. Test announcement email renders logo, custom colors, accent links, and footer note
    built.emailSender.clearMemory();
    const testEmailRes = await inject({
      method: "POST",
      url: "/api/v1/comms/announcements/test",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Spring Race Kickoff",
        bodyMarkdown: "Check out the [race calendar](https://thedemoclub.org/events) for details.",
      },
    });
    expect(testEmailRes.statusCode).toBe(200);
    const sentTest = built.emailSender.getSentMemory().find((m) => m.subject.includes("Spring Race Kickoff"));
    expect(sentTest).toBeTruthy();
    expect(sentTest!.html).toContain("https://thedemoclub.org/images/logo.png");
    expect(sentTest!.html).toContain("max-height:48px");
    expect(sentTest!.html).toContain("background:#ffffff");
    expect(sentTest!.html).toContain("color:#dc2626");
    expect(sentTest!.html).toContain("Demo Endurance Club · 501(c)(3) Nonprofit");

    // 2. Magic-link sign-in email also applies the club's logo, header, accent CTA, and footer note
    built.emailSender.clearMemory();
    const magicRes = await inject({
      method: "POST",
      url: "/api/v1/auth/magic-link",
      payload: { email: "maya.chen@example.com" },
    });
    expect(magicRes.statusCode).toBe(200);
    const sentMagic = built.emailSender.getSentMemory().find((m) => m.to === "maya.chen@example.com");
    expect(sentMagic).toBeTruthy();
    expect(sentMagic!.html).toContain("https://thedemoclub.org/images/logo.png");
    expect(sentMagic!.html).toContain("background:#dc2626");
    expect(sentMagic!.html).toContain("Demo Endurance Club · 501(c)(3) Nonprofit");

    // 3. Invalid non-HTTPS logoUrl or invalid hex rejected with 400
    const badTheme = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        emailTheme: {
          logoUrl: "http://insecure.example.com/logo.png",
          logoHeightPx: 44,
          headerBgColor: "#0f172a",
          headerTextColor: "#ffffff",
          accentColor: "#0284c7",
          footerNote: "",
        },
      },
    });
    expect(badTheme.statusCode).toBe(400);
  });

  it("supports guest-open events with uploaded PDF/text waivers, public guest registration, Coach Deck roster visibility, and paid guest checkout", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const coach = await signInAs("coach@thedemoclub.org");

    const samplePdfBytes = Buffer.from("%PDF-1.4\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n", "utf8");
    const samplePdfB64 = samplePdfBytes.toString("base64");
    const startsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 + 3600_000).toISOString();

    // 1. Admin creates a free guest-open event with an uploaded PDF waiver + custom waiver text
    const createGuestEv = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Open Community Track Night",
        category: "run",
        location: "Community Track",
        startsAt,
        endsAt,
        capacity: 30,
        priceCents: 0,
        membershipRequired: false,
        guestWaiverText: "Guest athletes agree to follow track safety rules.",
        guestWaiverFileName: "track-guest-waiver.pdf",
        guestWaiverFileData: samplePdfB64,
        description: "Bring a friend!",
      },
    });
    expect(createGuestEv.statusCode).toBe(201);
    const guestEv = createGuestEv.json().event;
    expect(guestEv.membershipRequired).toBe(false);
    expect(guestEv.guestsAllowed).toBe(true);
    expect(guestEv.hasCustomWaiver).toBe(true);
    expect(guestEv.guestWaiverFileUrl).toBe(`/api/v1/events/${guestEv.id}/waiver`);
    expect(guestEv.guestWaiverFileData).toBeUndefined();

    // 2. Signed-out visitor sees date/location & waiver metadata for guest-open event
    const anonList = await inject({ method: "GET", url: "/api/v1/events" });
    expect(anonList.statusCode).toBe(200);
    const publicGuestEv = (anonList.json().events as Array<{
      id: string;
      startsAt: string | null;
      location: string | null;
      guestsAllowed: boolean;
      guestWaiverFileUrl: string | null;
      guestWaiverText: string | null;
    }>).find((e) => e.id === guestEv.id);
    expect(publicGuestEv).toBeTruthy();
    expect(publicGuestEv!.guestsAllowed).toBe(true);
    expect(publicGuestEv!.location).toBe("Community Track");
    expect(publicGuestEv!.startsAt).toBeTruthy();
    expect(publicGuestEv!.guestWaiverFileUrl).toBe(`/api/v1/events/${guestEv.id}/waiver`);
    expect(publicGuestEv!.guestWaiverText).toContain("track safety rules");

    // 3. Public waiver PDF endpoint serves the uploaded PDF
    const waiverRes = await built.app.request(`/api/v1/events/${guestEv.id}/waiver`);
    expect(waiverRes.status).toBe(200);
    expect(waiverRes.headers.get("content-type")).toBe("application/pdf");
    expect(waiverRes.headers.get("content-disposition")).toContain("track-guest-waiver.pdf");
    const servedPdf = await waiverRes.text();
    expect(servedPdf).toContain("%PDF-1.4");

    // 4. Rejects guest registration without waiverAccepted: true
    const noWaiverRes = await inject({
      method: "POST",
      url: `/api/v1/events/${guestEv.id}/register-guest`,
      payload: {
        firstName: "Jordan",
        lastName: "Guest",
        email: "jordan.guest@example.com",
        waiverAccepted: false,
      },
    });
    expect(noWaiverRes.statusCode).toBe(400);

    // 5. Rejects guest registration on a members-only event (Thursday Masters Swim)
    const membersOnlyEv = (anonList.json().events as Array<{ id: string; title: string; membershipRequired: boolean }>).find(
      (e) => e.membershipRequired,
    )!;
    const blockedGuest = await inject({
      method: "POST",
      url: `/api/v1/events/${membersOnlyEv.id}/register-guest`,
      payload: {
        firstName: "Jordan",
        lastName: "Guest",
        email: "jordan.guest@example.com",
        waiverAccepted: true,
      },
    });
    expect(blockedGuest.statusCode).toBe(403);

    // 6. Successful guest self-registration records waiver, emails guest, and appears on Coach Deck roster
    built.emailSender.clearMemory();
    const guestReg = await inject({
      method: "POST",
      url: `/api/v1/events/${guestEv.id}/register-guest`,
      payload: {
        firstName: "Jordan",
        lastName: "Guest",
        email: "jordan.guest@example.com",
        phone: "555-0142",
        waiverAccepted: true,
      },
    });
    expect(guestReg.statusCode).toBe(201);
    expect(guestReg.json().registration.status).toBe("confirmed");
    expect(guestReg.json().registration.guestWaiverSigned).toBe(true);
    expect(built.emailSender.getSentMemory().some((m) => m.to === "jordan.guest@example.com")).toBe(true);

    // Duplicate registration is idempotent
    const dupGuestReg = await inject({
      method: "POST",
      url: `/api/v1/events/${guestEv.id}/register-guest`,
      payload: {
        firstName: "Jordan",
        lastName: "Guest",
        email: "jordan.guest@example.com",
        waiverAccepted: true,
      },
    });
    expect(dupGuestReg.statusCode).toBe(200);
    expect(dupGuestReg.json().alreadyRegistered).toBe(true);

    // Coach Deck roster immediately shows the guest with Waiver Signed
    const rosterRes = await inject({
      method: "GET",
      url: `/api/v1/events/${guestEv.id}/roster`,
      headers: { cookie: coach.cookie },
    });
    expect(rosterRes.statusCode).toBe(200);
    const guestRow = (rosterRes.json().roster as Array<{
      name: string;
      email: string;
      isGuest: boolean;
      hasWaiver: boolean;
    }>).find((r) => r.email === "jordan.guest@example.com");
    expect(guestRow).toBeTruthy();
    expect(guestRow!.isGuest).toBe(true);
    expect(guestRow!.hasWaiver).toBe(true);
    expect(guestRow!.name).toBe("Jordan Guest");

    // 7. Paid guest-open event completes mock Stripe checkout and confirms guest
    const paidGuestEvRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Open Water Clinic (Guests Welcome)",
        category: "clinic",
        location: "Aquatic Park",
        startsAt,
        endsAt,
        capacity: 20,
        priceCents: 2500,
        membershipRequired: false,
      },
    });
    expect(paidGuestEvRes.statusCode).toBe(201);
    const paidEvId = paidGuestEvRes.json().event.id as string;

    built.emailSender.clearMemory();
    const paidGuestReg = await inject({
      method: "POST",
      url: `/api/v1/events/${paidEvId}/register-guest`,
      payload: {
        firstName: "Sam",
        lastName: "Visitor",
        email: "sam.visitor@example.com",
        waiverAccepted: true,
      },
    });
    expect(paidGuestReg.statusCode).toBe(202);
    expect(paidGuestReg.json().requiresPayment).toBe(true);
    const checkoutUrl = new URL(paidGuestReg.json().checkoutUrl);
    const completePaid = await inject({ method: "GET", url: checkoutUrl.pathname });
    expect(completePaid.statusCode).toBe(200);
    expect(built.emailSender.getSentMemory().some((m) => m.to === "sam.visitor@example.com")).toBe(true);

    const paidRoster = await inject({
      method: "GET",
      url: `/api/v1/events/${paidEvId}/roster`,
      headers: { cookie: coach.cookie },
    });
    const samRow = (paidRoster.json().roster as Array<{ email: string; status: string; paymentStatus: string; hasWaiver: boolean }>).find(
      (r) => r.email === "sam.visitor@example.com",
    );
    expect(samRow).toBeTruthy();
    expect(samRow!.status).toBe("confirmed");
    expect(samRow!.paymentStatus).toBe("paid");
    expect(samRow!.hasWaiver).toBe(true);

    // 8. Special members-only event with requireEventWaiver: true requires member waiver acceptance
    const member = await signInAs("maya.chen@example.com");
    const specialEvRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Bay Open-Water Swim Clinic",
        category: "swim",
        location: "Aquatic Park Cove",
        startsAt,
        endsAt,
        capacity: 15,
        priceCents: 0,
        membershipRequired: true,
        requireEventWaiver: true,
        guestWaiverText: "I acknowledge cold open-water swim risks and agree to wear a bright swim cap.",
      },
    });
    expect(specialEvRes.statusCode).toBe(201);
    const specialEv = specialEvRes.json().event;
    expect(specialEv.requireEventWaiver).toBe(true);

    // Member registration rejected without waiverAccepted: true
    const missingMemberWaiver = await inject({
      method: "POST",
      url: `/api/v1/events/${specialEv.id}/register`,
      headers: { cookie: member.cookie },
      payload: {},
    });
    expect(missingMemberWaiver.statusCode).toBe(400);
    expect(missingMemberWaiver.json().code).toBe("EVENT_WAIVER_REQUIRED");

    // Member registration succeeds with waiverAccepted: true and shows hasWaiver: true on Coach Deck
    const acceptedMemberWaiver = await inject({
      method: "POST",
      url: `/api/v1/events/${specialEv.id}/register`,
      headers: { cookie: member.cookie },
      payload: { waiverAccepted: true },
    });
    expect(acceptedMemberWaiver.statusCode).toBe(201);
    expect(acceptedMemberWaiver.json().registration.guestWaiverSigned).toBe(true);

    const specialRoster = await inject({
      method: "GET",
      url: `/api/v1/events/${specialEv.id}/roster`,
      headers: { cookie: coach.cookie },
    });
    const mayaRow = (specialRoster.json().roster as Array<{ email: string; hasWaiver: boolean }>).find(
      (r) => r.email === "maya.chen@example.com",
    );
    expect(mayaRow).toBeTruthy();
    expect(mayaRow!.hasWaiver).toBe(true);
  });

  it("supports memberTypeSlug/tier filtering, canceled status filtering, and per-tier counts in REST and MCP (Issue #6)", async () => {
    const admin = await signInAs("admin@thedemoclub.org", true);

    // 1. Create a trial membership tier
    const createTier = await inject({
      method: "POST",
      url: "/api/v1/admin/member-types",
      headers: { cookie: admin.cookie },
      payload: {
        slug: "one-month-trial",
        name: "One Month Trial",
        priceCents: 0,
        billingInterval: "month",
      },
    });
    expect(createTier.statusCode).toBe(201);

    // 2. Upsert active, expired, and canceled trial members
    const upsertRes = await inject({
      method: "POST",
      url: "/api/v1/admin/members/bulk",
      headers: { cookie: admin.cookie },
      payload: {
        members: [
          {
            email: "trial.active.1@example.com",
            firstName: "Trial",
            lastName: "One",
            status: "active",
            memberTypeSlug: "one-month-trial",
          },
          {
            email: "trial.active.2@example.com",
            firstName: "Trial",
            lastName: "Two",
            status: "active",
            memberTypeSlug: "one-month-trial",
          },
          {
            email: "trial.expired@example.com",
            firstName: "Trial",
            lastName: "Expired",
            status: "expired",
            memberTypeSlug: "one-month-trial",
          },
          {
            email: "trial.canceled@example.com",
            firstName: "Trial",
            lastName: "Canceled",
            status: "canceled",
            memberTypeSlug: "one-month-trial",
          },
        ],
      },
    });
    expect(upsertRes.statusCode).toBe(200);
    expect(upsertRes.json().created).toBe(4);

    // 3. REST: filter by memberTypeSlug + status and inspect tierCounts
    const restTrialAll = await inject({
      method: "GET",
      url: "/api/v1/admin/members?memberTypeSlug=one-month-trial",
      headers: { cookie: admin.cookie },
    });
    expect(restTrialAll.statusCode).toBe(200);
    const allTrialBody = restTrialAll.json();
    expect(allTrialBody.total).toBe(4);
    expect(allTrialBody.members.length).toBe(4);
    expect(allTrialBody.members.every((m: { memberTypeSlug: string }) => m.memberTypeSlug === "one-month-trial")).toBe(true);

    const trialSummary = (allTrialBody.tierCounts as Array<{
      slug: string | null;
      name: string;
      active: number;
      expired: number;
      canceled: number;
      total: number;
    }>).find((t) => t.slug === "one-month-trial");
    expect(trialSummary).toBeTruthy();
    expect(trialSummary!.name).toBe("One Month Trial");
    expect(trialSummary!.active).toBe(2);
    expect(trialSummary!.expired).toBe(1);
    expect(trialSummary!.canceled).toBe(1);
    expect(trialSummary!.total).toBe(4);

    // tier alias + composable status filter
    const restActiveTrial = await inject({
      method: "GET",
      url: "/api/v1/admin/members?tier=one-month-trial&status=active",
      headers: { cookie: admin.cookie },
    });
    expect(restActiveTrial.statusCode).toBe(200);
    expect(restActiveTrial.json().total).toBe(2);
    expect(restActiveTrial.json().members.length).toBe(2);

    // memberTypeSlug=none returns unassigned-tier members (e.g. orphan.member@example.com from earlier test)
    const restNoTier = await inject({
      method: "GET",
      url: "/api/v1/admin/members?memberTypeSlug=none",
      headers: { cookie: admin.cookie },
    });
    expect(restNoTier.statusCode).toBe(200);
    expect(restNoTier.json().total).toBeGreaterThanOrEqual(1);
    expect(
      (restNoTier.json().members as Array<{ memberTypeSlug: string | null }>).every(
        (m) => m.memberTypeSlug === null,
      ),
    ).toBe(true);

    // 4. MCP list_members supports memberTypeSlug + status='canceled' and returns tierCounts
    const mcpCanceledTrial = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 201,
        method: "tools/call",
        params: {
          name: "list_members",
          arguments: { memberTypeSlug: "one-month-trial", status: "canceled" },
        },
      },
    });
    expect(mcpCanceledTrial.statusCode).toBe(200);
    const mcpBody = mcpCanceledTrial.json().result.structuredContent;
    expect(mcpBody.total).toBe(1);
    expect(mcpBody.members[0].email).toBe("trial.canceled@example.com");
    expect(mcpBody.members[0].memberTypeName).toBe("One Month Trial");
    expect(Array.isArray(mcpBody.tierCounts)).toBe(true);
    const mcpTrialSummary = (mcpBody.tierCounts as Array<{ slug: string | null; active: number; total: number }>).find(
      (t) => t.slug === "one-month-trial",
    );
    expect(mcpTrialSummary?.active).toBe(2);
    expect(mcpTrialSummary?.total).toBe(4);
  });

  it("computes membership expiration dynamically across roster, directory, page visibility, and email segments", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const pastExpiry = new Date(Date.now() - 3 * 86_400_000).toISOString();

    // Create a member with status='active' in DB, but expiresAt in the past
    const createRes = await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
      payload: {
        email: "past.expiry@example.com",
        firstName: "Past",
        lastName: "Expiry",
        status: "active",
        expiresAt: pastExpiry,
        directoryOptIn: true,
      },
    });
    expect(createRes.statusCode).toBe(201);

    // 1. Admin members list dynamically reports status='expired' and excludes from status=active
    const activeList = await inject({
      method: "GET",
      url: "/api/v1/admin/members?status=active&q=past.expiry@example.com",
      headers: { cookie: admin.cookie },
    });
    expect(activeList.statusCode).toBe(200);
    expect(activeList.json().total).toBe(0);

    const expiredList = await inject({
      method: "GET",
      url: "/api/v1/admin/members?status=expired&q=past.expiry@example.com",
      headers: { cookie: admin.cookie },
    });
    expect(expiredList.statusCode).toBe(200);
    expect(expiredList.json().total).toBe(1);
    expect(expiredList.json().members[0].status).toBe("expired");
    expect(expiredList.json().members[0].membershipStatus).toBe("expired");

    // 2. Member directory excludes dynamically expired member
    const dirRes = await inject({
      method: "GET",
      url: "/api/v1/members/directory?q=past.expiry",
      headers: { cookie: admin.cookie },
    });
    expect(dirRes.statusCode).toBe(200);
    expect(dirRes.json().members).toHaveLength(0);

    // 3. Page visibility rule treats dynamically expired member as expired (403)
    const pastMember = await signInAs("past.expiry@example.com");
    await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: { pageVisibilityRules: [{ path: "/members-secret.html", access: "active_member" }] },
    });
    const gateRes = await checkPageVisibility(
      new Request("http://localhost:3000/members-secret.html", {
        headers: { cookie: pastMember.cookie },
      }),
      testDb,
      testConfig,
    );
    expect(gateRes?.status).toBe(403);
    await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: { pageVisibilityRules: [] },
    });
  });

  it("supports series editing, email drafts & targeted segments, scheduled automations cron, and treasurer CSV export", async () => {
    const admin = await signInAs("admin@thedemoclub.org");

    // 1. Create a 3-week recurring series with Slack auto-post 24h before
    const soonStart = new Date(Date.now() + 6 * 3_600_000); // 6h from now (inside 24h window!)
    const soonEnd = new Date(soonStart.getTime() + 3_600_000);
    const seriesCreate = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Tuesday Track Series",
        category: "run",
        location: "Old Track",
        startsAt: soonStart.toISOString(),
        endsAt: soonEnd.toISOString(),
        slackAutoPostHoursBefore: 24,
        recurrence: { frequency: "weekly", count: 3 },
      },
    });
    expect(seriesCreate.statusCode).toBe(201);
    const createdSeries = seriesCreate.json().events as Array<{ id: string; startsAt: string; endsAt: string }>;
    expect(createdSeries).toHaveLength(3);

    // 2. Edit series (scope='series') shifting start by +1 hour and updating location
    const shiftedStart = new Date(soonStart.getTime() + 3_600_000);
    const shiftedEnd = new Date(shiftedStart.getTime() + 90 * 60_000);
    const seriesPatch = await inject({
      method: "PATCH",
      url: `/api/v1/events/${createdSeries[0].id}`,
      headers: { cookie: admin.cookie },
      payload: {
        location: "New Stadium Track",
        startsAt: shiftedStart.toISOString(),
        endsAt: shiftedEnd.toISOString(),
        scope: "series",
      },
    });
    expect(seriesPatch.statusCode).toBe(200);
    expect(seriesPatch.json().updatedCount).toBe(3);

    const eventsAfterPatch = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
    });
    const updatedOccs = (eventsAfterPatch.json().events as Array<{ id: string; location: string; startsAt: string; endsAt: string }>)
      .filter((e) => createdSeries.some((cs) => cs.id === e.id));
    expect(updatedOccs).toHaveLength(3);
    expect(updatedOccs.every((e) => e.location === "New Stadium Track")).toBe(true);
    // Second occurrence should also be shifted by +1 hour and have 90-minute duration
    const secondOcc = updatedOccs.find((e) => e.id === createdSeries[1].id)!;
    expect(new Date(secondOcc.endsAt).getTime() - new Date(secondOcc.startsAt).getTime()).toBe(90 * 60_000);

    // 3. Targeted email segments: expiring_soon, member_tier, club_role + drafts & scheduled sends
    const expiringDate = new Date(Date.now() + 5 * 86_400_000).toISOString();
    await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
      payload: {
        email: "expiring.soon@example.com",
        firstName: "Soon",
        lastName: "Expiring",
        status: "active",
        expiresAt: expiringDate,
      },
    });

    // Save a draft -> must NOT appear in public GET /api/v1/comms/announcements
    const draftRes = await inject({
      method: "POST",
      url: "/api/v1/comms/announcements",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Secret Draft Subject",
        bodyMarkdown: "Draft body text",
        audienceType: "expiring_soon",
        expiringWithinDays: 14,
        isPublicArchive: true,
        sendNow: false,
      },
    });
    expect(draftRes.statusCode).toBe(201);
    const draftId = draftRes.json().announcement.id as string;
    expect(draftRes.json().announcement.status).toBe("draft");

    const publicAnnRes = await inject({ method: "GET", url: "/api/v1/comms/announcements" });
    expect(
      (publicAnnRes.json().announcements as Array<{ id: string }>).some((a) => a.id === draftId),
    ).toBe(false);

    const adminDraftsRes = await inject({
      method: "GET",
      url: "/api/v1/comms/announcements?includeDrafts=true",
      headers: { cookie: admin.cookie },
    });
    expect(
      (adminDraftsRes.json().announcements as Array<{ id: string }>).some((a) => a.id === draftId),
    ).toBe(true);

    // Edit draft into a due scheduled email (scheduled 1 minute ago)
    const pastSchedule = new Date(Date.now() - 60_000).toISOString();
    const patchDraft = await inject({
      method: "PATCH",
      url: `/api/v1/comms/announcements/${draftId}`,
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Scheduled Expiring Soon Notice",
        scheduledFor: pastSchedule,
      },
    });
    expect(patchDraft.statusCode).toBe(200);
    expect(patchDraft.json().announcement.status).toBe("scheduled");

    // Configure Slack webhook + enable automated renewal reminders
    await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        slackWebhooks: [
          {
            id: "track-ch",
            label: "#track",
            webhookUrl: "https://hooks.slack.com/services/T000/B000/AUTOTEST",
            categories: ["run"],
          },
        ],
        renewalReminders: {
          enabled: true,
          daysBefore: [30, 7],
          sendPostExpiry: true,
        },
      },
    });

    // 4. Run scheduled automations via POST /api/v1/admin/cron/run
    built.emailSender.clearMemory();
    const prevSlackCount = sentSlackMessages.length;
    const cronRun1 = await inject({
      method: "POST",
      url: "/api/v1/admin/cron/run",
      headers: { cookie: admin.cookie },
    });
    expect(cronRun1.statusCode).toBe(200);
    const c1 = cronRun1.json();
    expect(c1.slackPosted).toBeGreaterThanOrEqual(1);
    expect(sentSlackMessages.length).toBeGreaterThan(prevSlackCount);
    expect(c1.announcementsSent).toBe(1);
    expect(c1.renewalRemindersSent).toBeGreaterThanOrEqual(1);

    const sentEmails = built.emailSender.getSentMemory();
    expect(
      sentEmails.some(
        (m) => m.to === "expiring.soon@example.com" && m.subject === "Scheduled Expiring Soon Notice",
      ),
    ).toBe(true);
    expect(
      sentEmails.some(
        (m) => m.to === "expiring.soon@example.com" && m.subject.includes("expires in"),
      ),
    ).toBe(true);

    // Running cron a second time must be 100% idempotent (0 duplicate sends!)
    const cronRun2 = await inject({
      method: "POST",
      url: "/api/v1/admin/cron/run",
      headers: { cookie: admin.cookie },
    });
    expect(cronRun2.statusCode).toBe(200);
    expect(cronRun2.json().slackPosted).toBe(0);
    expect(cronRun2.json().announcementsSent).toBe(0);
    expect(cronRun2.json().renewalRemindersSent).toBe(0);

    // 5. Treasurer Accounting CSV Export with filters
    const txCsvRes = await inject({
      method: "GET",
      url: "/api/v1/admin/export/transactions?format=csv",
      headers: { cookie: admin.cookie },
    });
    expect(txCsvRes.statusCode).toBe(200);
    expect(txCsvRes.headers.get("content-type")).toContain("text/csv");
    expect(txCsvRes.body).toContain(
      "date,transaction_id,type,member_name,member_email,tier_or_event,description,gross_usd,estimated_stripe_fee_usd,estimated_net_usd,currency,status,stripe_session_id,stripe_payment_intent_id",
    );

    const txJsonRes = await inject({
      method: "GET",
      url: "/api/v1/admin/transactions?type=membership",
      headers: { cookie: admin.cookie },
    });
    expect(txJsonRes.statusCode).toBe(200);
    expect(txJsonRes.json().summary).toBeDefined();
    expect(typeof txJsonRes.json().summary.grossCents).toBe("number");
    expect(
      (txJsonRes.json().transactions as Array<{ type: string }>).every((t) => t.type === "membership"),
    ).toBe(true);
  });

  it("routes inbound custom-domain email aliases from D1, rejects unknown/vacant addresses, and reports live Cloudflare/Resend setup status", async () => {
    const admin = await signInAs("admin@thedemoclub.org");

    // Create two officers + one loop-domain user
    const u1 = await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
      payload: {
        email: "officer.one@gmail.com",
        firstName: "Officer",
        lastName: "One",
        status: "active",
      },
    });
    const u2 = await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
      payload: {
        email: "officer.two@gmail.com",
        firstName: "Officer",
        lastName: "Two",
        status: "active",
      },
    });
    const loopUser = await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
      payload: {
        email: "loopback@thedemoclub.local",
        firstName: "Loop",
        lastName: "Back",
        status: "active",
      },
    });

    const boardAliasRes = await inject({
      method: "POST",
      url: "/api/v1/admin/roles",
      headers: { cookie: admin.cookie },
      payload: {
        slug: "board-routing",
        title: "Board Group",
        isPublic: false,
        showInContact: true,
        userIds: [u1.json().userId, u2.json().userId, loopUser.json().userId],
      },
    });
    expect(boardAliasRes.statusCode).toBe(201);

    const vacantAliasRes = await inject({
      method: "POST",
      url: "/api/v1/admin/roles",
      headers: { cookie: admin.cookie },
      payload: {
        slug: "vacant-alias",
        title: "Vacant Alias",
        isPublic: false,
        showInContact: false,
      },
    });
    expect(vacantAliasRes.statusCode).toBe(201);

    // 1. Multi-member group alias forwards to both personal emails and skips loop domain
    const forwarded: string[] = [];
    let rejectedReason: string | null = null;
    const res1 = await handleInboundEmail({
      db: testDb,
      config: testConfig,
      message: {
        from: "athlete@example.com",
        to: '"Club Board" <board-routing+sponsor@thedemoclub.local>',
        async forward(rcptTo) {
          forwarded.push(rcptTo);
        },
        setReject(reason) {
          rejectedReason = reason;
        },
      },
    });
    expect(res1.action).toBe("forwarded");
    expect(res1.alias).toBe("board-routing");
    expect(forwarded.sort()).toEqual(["officer.one@gmail.com", "officer.two@gmail.com"]);
    expect(rejectedReason).toBeNull();

    // 2. Per-recipient failure isolation (1 unverified fails, other still succeeds)
    const partialForwarded: string[] = [];
    const resPartial = await handleInboundEmail({
      db: testDb,
      config: testConfig,
      message: {
        from: "athlete@example.com",
        to: "board-routing@thedemoclub.local",
        async forward(rcptTo) {
          if (rcptTo === "officer.one@gmail.com") throw new Error("Destination address not verified");
          partialForwarded.push(rcptTo);
        },
        setReject(reason) {
          rejectedReason = reason;
        },
      },
    });
    expect(resPartial.action).toBe("forwarded");
    expect(partialForwarded).toEqual(["officer.two@gmail.com"]);
    expect(resPartial.failed).toHaveLength(1);
    expect(rejectedReason).toBeNull();

    // 3. Unknown and vacant addresses are rejected by default
    let unknownReject: string | null = null;
    const resUnknown = await handleInboundEmail({
      db: testDb,
      config: testConfig,
      message: {
        from: "spammer@example.com",
        to: "doesnotexist@thedemoclub.local",
        async forward() {},
        setReject(reason) {
          unknownReject = reason;
        },
      },
    });
    expect(resUnknown.action).toBe("rejected");
    expect(unknownReject).toBe("Address not found");

    let vacantReject: string | null = null;
    const resVacant = await handleInboundEmail({
      db: testDb,
      config: testConfig,
      message: {
        from: "athlete@example.com",
        to: "vacant-alias@thedemoclub.local",
        async forward() {},
        setReject(reason) {
          vacantReject = reason;
        },
      },
    });
    expect(resVacant.action).toBe("rejected");
    expect(vacantReject).toBe("Address not found");

    // 4. REST status endpoint + mocked Cloudflare & Resend live setup status check
    const statusRes = await inject({
      method: "GET",
      url: "/api/v1/admin/email-routing/status",
      headers: { cookie: admin.cookie },
    });
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.json().clubDomain).toBe(testConfig.CLUB_DOMAIN);
    expect(statusRes.json().cloudflare.configured).toBe(false);

    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = String(url);
      if (u.includes("api.resend.com/domains")) {
        return new Response(
          JSON.stringify({ data: [{ name: "svtriclub.org", status: "verified" }] }),
          { status: 200 },
        );
      }
      if (u.includes("/zones?name=")) {
        return new Response(
          JSON.stringify({ success: true, result: [{ id: "zone-123", name: "svtriclub.org" }] }),
          { status: 200 },
        );
      }
      if (u.endsWith("/email/routing")) {
        return new Response(
          JSON.stringify({ success: true, result: { enabled: true, status: "ready" } }),
          { status: 200 },
        );
      }
      if (u.endsWith("/rules/catch_all")) {
        return new Response(
          JSON.stringify({
            success: true,
            result: { enabled: true, actions: [{ type: "worker", value: ["svtc-clubroster"] }] },
          }),
          { status: 200 },
        );
      }
      if (u.includes("/email/routing/addresses") && init?.method === "POST") {
        return new Response(
          JSON.stringify({ success: true, result: { email: "new@gmail.com", verified: null } }),
          { status: 200 },
        );
      }
      if (u.includes("/email/routing/addresses")) {
        return new Response(
          JSON.stringify({
            success: true,
            result: [
              { email: "officer.one@gmail.com", verified: "2026-01-01T00:00:00Z" },
              { email: "officer.two@gmail.com", verified: null },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const liveStatus = await getEmailRoutingSetupStatus({
      config: {
        ...testConfig,
        CLUB_DOMAIN: "https://www.svtriclub.org/",
        EMAIL_PROVIDER: "resend",
        EMAIL_FROM: "SVTC <noreply@svtriclub.org>",
        RESEND_API_KEY: "re_test_123",
        CF_ACCOUNT_ID: "acct-123",
        CF_API_TOKEN: "cf-tok-123",
      },
      assignedEmails: ["officer.one@gmail.com", "officer.two@gmail.com", "new@gmail.com"],
      fetchImpl: mockFetch,
    });
    expect(liveStatus.clubDomain).toBe("svtriclub.org");
    expect(liveStatus.outbound.resendDomainStatus).toBe("verified");
    expect(liveStatus.cloudflare.routingEnabled).toBe(true);
    expect(liveStatus.cloudflare.catchAllEnabled).toBe(true);
    expect(liveStatus.cloudflare.catchAllWorker).toBe("svtc-clubroster");
    expect(liveStatus.cloudflare.destinations).toEqual({
      "officer.one@gmail.com": "verified",
      "officer.two@gmail.com": "pending",
      "new@gmail.com": "unverified",
    });

    const verifyTrigger = await sendCloudflareDestinationVerification({
      config: {
        ...testConfig,
        CF_ACCOUNT_ID: "acct-123",
        CF_API_TOKEN: "cf-tok-123",
      },
      email: "new@gmail.com",
      fetchImpl: mockFetch,
    });
    expect(verifyTrigger).toEqual({ ok: true, status: "pending" });

    // Clean up aliases
    await inject({ method: "DELETE", url: `/api/v1/admin/roles/${boardAliasRes.json().role.id}`, headers: { cookie: admin.cookie } });
    await inject({ method: "DELETE", url: `/api/v1/admin/roles/${vacantAliasRes.json().role.id}`, headers: { cookie: admin.cookie } });
  });

  it("supports event cancel (calendar visible + Slack + email + Stripe refund), restore, permanent delete, and paid +1 guests", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const maya = await signInAs("maya.chen@example.com");

    // Configure a Slack webhook so cancel Slack delivery can be verified
    const settingsRes = await inject({
      method: "GET",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
    });
    const currentSettings = settingsRes.json().settings;
    await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        ...currentSettings,
        slackWebhooks: [
          {
            id: "social-alerts",
            label: "#club-alerts",
            webhookUrl: "https://hooks.slack.com/services/T000/B000/CANCELTEST",
            categories: [],
          },
        ],
      },
    });

    // 1. Create a paid event with separate guest pricing ($10 member, $25 guest) + member guests + waiver
    const start = new Date(Date.now() + 72 * 3600_000);
    const end = new Date(start.getTime() + 2 * 3600_000);
    const createRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Club Social & Clinic",
        category: "social",
        location: "Bayfront Clubhouse",
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        capacity: 10,
        priceCents: 1000,
        guestPriceCents: 2500,
        allowMemberGuests: true,
        maxGuestsPerMember: 2,
        membershipRequired: false,
        requireEventWaiver: true,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const eventId = createRes.json().event.id as string;
    expect(createRes.json().event.effectiveGuestPriceCents).toBe(2500);

    // 2. Maya registers herself + 1 paid guest ($10 + $25 = $35) in one checkout
    built.emailSender.clearMemory();
    const regRes = await inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/register`,
      headers: { cookie: maya.cookie },
      payload: {
        waiverAccepted: true,
        guests: [{ firstName: "Jamie", lastName: "Lee", email: "jamie.guest@example.com" }],
      },
    });
    expect(regRes.statusCode).toBe(202);
    expect(regRes.json().requiresPayment).toBe(true);
    const checkoutUrl = new URL(regRes.json().checkoutUrl);

    // Complete mock checkout
    const payRes = await inject({ method: "POST", url: `${checkoutUrl.pathname}/complete`, payload: {} });
    expect(payRes.statusCode).toBe(200);

    // Verify Maya + Jamie both confirmed, Maya sees myGuests, and Jamie received 1-click waiver link
    const eventsAfterPay = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: maya.cookie },
    });
    const evView = eventsAfterPay.json().events.find((e: { id: string }) => e.id === eventId);
    expect(evView.myRegistration.status).toBe("confirmed");
    expect(evView.myGuests).toHaveLength(1);
    expect(evView.myGuests[0].guestName).toBe("Jamie Lee");
    expect(evView.myGuests[0].paymentStatus).toBe("paid");
    expect(evView.myGuests[0].guestWaiverSigned).toBe(false);

    // Jamie signs the 1-click guest waiver from her email
    const jamieEmail = built.emailSender
      .getSentMemory()
      .find((m) => m.to === "jamie.guest@example.com");
    expect(jamieEmail).toBeTruthy();
    const waiverMatch = jamieEmail!.text.match(/\/api\/v1\/events\/guest-waiver\/[^\s]+/);
    expect(waiverMatch).toBeTruthy();
    const waiverGet = await inject({ method: "GET", url: waiverMatch![0] });
    expect(waiverGet.statusCode).toBe(200);
    const waiverPost = await inject({ method: "POST", url: waiverMatch![0] });
    expect(waiverPost.statusCode).toBe(200);

    // Check Coach roster shows "Guest of Maya Chen" and hasWaiver = true
    const rosterRes = await inject({
      method: "GET",
      url: `/api/v1/events/${eventId}/roster`,
      headers: { cookie: admin.cookie },
    });
    const jamieRow = rosterRes.json().roster.find((r: { name: string }) => r.name === "Jamie Lee");
    expect(jamieRow.invitedByName).toBe("Maya Chen");
    expect(jamieRow.hasWaiver).toBe(true);

    // 3. Maya adds a 2nd guest after registering (works) and a 3rd guest fails maxGuestsPerMember=2
    const addGuest2 = await inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/guests`,
      headers: { cookie: maya.cookie },
      payload: { guests: [{ firstName: "Sam", lastName: "Patel" }] },
    });
    expect(addGuest2.statusCode).toBe(202);
    const g2Url = new URL(addGuest2.json().checkoutUrl);
    await inject({ method: "POST", url: `${g2Url.pathname}/complete`, payload: {} });

    const addGuest3 = await inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/guests`,
      headers: { cookie: maya.cookie },
      payload: { guests: [{ firstName: "Extra", lastName: "Guest" }] },
    });
    expect(addGuest3.statusCode).toBe(400);

    // 4. Cancel event with email + Slack + automatic Stripe refund
    built.emailSender.clearMemory();
    sentSlackMessages.length = 0;
    const cancelRes = await inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/cancel`,
      headers: { cookie: admin.cookie },
      payload: {
        reason: "Storm warning at clubhouse",
        notifyEmail: true,
        notifySlack: true,
        refundPaid: true,
      },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().canceledCount).toBe(1);
    expect(cancelRes.json().refundedCount).toBe(2); // Maya+Jamie checkout + Sam guest checkout
    expect(cancelRes.json().emailedCount).toBeGreaterThanOrEqual(2); // Maya + Jamie
    expect(cancelRes.json().slack?.posted).toBe(true);
    expect(sentSlackMessages.some((m) => m.payload.text.includes("CANCELED"))).toBe(true);

    // Cancellation email mentions reason and automatic refund
    const mayaCancelMail = built.emailSender
      .getSentMemory()
      .find((m) => m.to === "maya.chen@example.com");
    expect(mayaCancelMail).toBeTruthy();
    expect(mayaCancelMail!.text).toContain("Storm warning at clubhouse");
    expect(mayaCancelMail!.text).toContain("refunded");

    // Event still appears on calendar marked as canceled, and .ics has STATUS:CANCELLED
    const calAfterCancel = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: maya.cookie },
    });
    const canceledView = calAfterCancel.json().events.find((e: { id: string }) => e.id === eventId);
    expect(canceledView).toBeTruthy();
    expect(canceledView.canceledAt).toBeTruthy();
    expect(canceledView.cancelReason).toBe("Storm warning at clubhouse");

    const icsRes = await inject({
      method: "GET",
      url: "/api/v1/events/calendar.ics",
      headers: { cookie: maya.cookie },
    });
    expect(icsRes.body).toContain("STATUS:CANCELLED");
    expect(icsRes.body).toContain("[CANCELED] Club Social & Clinic");

    // 5. Restore canceled event
    const restoreRes = await inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/restore`,
      headers: { cookie: admin.cookie },
    });
    expect(restoreRes.statusCode).toBe(200);
    const calAfterRestore = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: maya.cookie },
    });
    const restoredView = calAfterRestore.json().events.find((e: { id: string }) => e.id === eventId);
    expect(restoredView.canceledAt).toBeNull();

    // 6. Permanent DELETE removes it from the calendar and emails attendees when requested
    built.emailSender.clearMemory();
    const deleteRes = await inject({
      method: "DELETE",
      url: `/api/v1/events/${eventId}`,
      headers: { cookie: admin.cookie },
      payload: { notifyEmail: true, reason: "Rescheduled to next month" },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json().deletedCount).toBe(1);
    expect(deleteRes.json().emailedCount).toBeGreaterThanOrEqual(2);

    const calAfterDelete = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: maya.cookie },
    });
    expect(calAfterDelete.json().events.some((e: { id: string }) => e.id === eventId)).toBe(false);
  });

  it("supports multi-activity events (race vs. volunteer), past event browsing, gender, lastLoginAt, and dropdown custom profile fields", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const maya = await signInAs("maya.chen@example.com");

    // 1. Verify lastLoginAt was recorded on sign-in, gender updates work, and dropdown custom profile fields save
    const meRes = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: maya.cookie },
    });
    expect(meRes.json().user.lastLoginAt).toBeTruthy();

    const patchMe = await inject({
      method: "PATCH",
      url: "/api/v1/members/me",
      headers: { cookie: maya.cookie },
      payload: { gender: "Female" },
    });
    expect(patchMe.statusCode).toBe(200);
    expect(patchMe.json().user.gender).toBe("female");

    // Bulk upsert normalizes legacy CSV gender + last_login_datetime
    const upsertRes = await inject({
      method: "POST",
      url: "/api/v1/admin/members/bulk",
      headers: { cookie: admin.cookie },
      payload: {
        members: [
          {
            email: "csv.legacy@example.com",
            first_name: "Jordan",
            last_name: "Smith",
            gender: "Non-Binary",
            last_login_datetime: "2026-09-14T11:44:00.000Z",
          },
        ],
      },
    });
    expect(upsertRes.statusCode).toBe(200);
    const exportCsv = await inject({
      method: "GET",
      url: "/api/v1/admin/export/members?format=csv",
      headers: { cookie: admin.cookie },
    });
    expect(exportCsv.body).toContain("gender");
    expect(exportCsv.body).toContain("last_login_at");
    expect(exportCsv.body).toContain("non_binary");

    // Settings accepts dropdown customProfileFields (up to 30)
    const curSettings = (
      await inject({ method: "GET", url: "/api/v1/admin/settings", headers: { cookie: admin.cookie } })
    ).json().settings;
    const updSettings = await inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: {
        ...curSettings,
        customProfileFields: [
          ...curSettings.customProfileFields,
          { key: "kitSize", label: "Kit Size", type: "select", options: ["S", "M", "L", "XL"] },
        ],
      },
    });
    expect(updSettings.statusCode).toBe(200);

    // 2. Multi-activity event: Race ($50 / Guest $65 / cap 5) + Volunteer (Free / cap 2)
    const start = new Date(Date.now() + 96 * 3600_000);
    const end = new Date(start.getTime() + 4 * 3600_000);
    const createRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Club Championship Tri",
        category: "race",
        location: "Shoreline Lake",
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        priceCents: 0,
        allowMemberGuests: true,
        membershipRequired: false,
        allowMultipleActivities: true,
        activities: [
          { id: "race", name: "Race", priceCents: 5000, guestPriceCents: 6500, capacity: 5 },
          { id: "volunteer", name: "Volunteer", description: "Aid station", priceCents: 0, guestPriceCents: 0, capacity: 2 },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const multiId = createRes.json().event.id as string;

    // Maya registers for BOTH Race ($50) and Volunteer ($0) + brings a Volunteer guest ($0) in one checkout
    const regMulti = await inject({
      method: "POST",
      url: `/api/v1/events/${multiId}/register`,
      headers: { cookie: maya.cookie },
      payload: {
        activityIds: ["race", "volunteer"],
        guests: [{ firstName: "Chris", lastName: "Helper", email: "chris.vol@example.com", activityId: "volunteer" }],
      },
    });
    expect(regMulti.statusCode).toBe(202);
    const payUrl = new URL(regMulti.json().checkoutUrl);
    await inject({ method: "POST", url: `${payUrl.pathname}/complete`, payload: {} });

    // Non-member guest registers for Race at guest price ($65)
    const guestRace = await inject({
      method: "POST",
      url: `/api/v1/events/${multiId}/register-guest`,
      payload: {
        firstName: "Taylor",
        lastName: "Racer",
        email: "taylor.racer@example.com",
        activityId: "race",
        waiverAccepted: true,
      },
    });
    expect(guestRace.statusCode).toBe(202);
    const gPayUrl = new URL(guestRace.json().checkoutUrl);
    await inject({ method: "POST", url: `${gPayUrl.pathname}/complete`, payload: {} });

    // Verify per-activity counts & spotsRemaining
    const listMulti = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: maya.cookie },
    });
    const evMulti = listMulti.json().events.find((e: { id: string }) => e.id === multiId);
    expect(evMulti.myRegistrations).toHaveLength(2);
    const raceAct = evMulti.activities.find((a: { id: string }) => a.id === "race");
    const volAct = evMulti.activities.find((a: { id: string }) => a.id === "volunteer");
    expect(raceAct.confirmedCount).toBe(2); // Maya + Taylor
    expect(raceAct.spotsRemaining).toBe(3);
    expect(volAct.confirmedCount).toBe(2); // Maya + Chris
    expect(volAct.spotsRemaining).toBe(0);

    // Email ONLY Volunteers (should reach Maya + Chris, NOT Taylor who is Race-only)
    built.emailSender.clearMemory();
    const volMailRes = await inject({
      method: "POST",
      url: "/api/v1/comms/announcements",
      headers: { cookie: admin.cookie },
      payload: {
        subject: "Volunteer Check-In Instructions",
        bodyMarkdown: "Meet at Tent A at 6:30 AM.",
        audienceType: "event_attendees",
        eventId: multiId,
        eventActivityId: "volunteer",
        sendNow: true,
      },
    });
    expect(volMailRes.statusCode).toBe(201);
    const sentVolTo = built.emailSender.getSentMemory().map((m) => m.to);
    expect(sentVolTo).toContain("maya.chen@example.com");
    expect(sentVolTo).toContain("chris.vol@example.com");
    expect(sentVolTo).not.toContain("taylor.racer@example.com");

    // Cancel ONLY Maya's Volunteer registration; her Race registration stays active
    const cancelVol = await inject({
      method: "DELETE",
      url: `/api/v1/events/${multiId}/register?activityId=volunteer`,
      headers: { cookie: maya.cookie },
    });
    expect(cancelVol.statusCode).toBe(200);
    const afterCancelVol = await inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: maya.cookie },
    });
    const evAfterCancelVol = afterCancelVol.json().events.find((e: { id: string }) => e.id === multiId);
    expect(evAfterCancelVol.myRegistrations).toHaveLength(1);
    expect(evAfterCancelVol.myRegistrations[0].activityId).toBe("race");

    // 3. Past events query (?onlyPast=true and ?includePast=true)
    const pastStart = new Date(Date.now() - 10 * 86_400_000);
    const pastEnd = new Date(pastStart.getTime() + 2 * 3600_000);
    const pastCreate = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Last Week Swim",
        category: "swim",
        location: "Civic Pool",
        startsAt: pastStart.toISOString(),
        endsAt: pastEnd.toISOString(),
      },
    });
    expect(pastCreate.statusCode).toBe(201);
    const pastId = pastCreate.json().event.id as string;

    const upcomingOnly = await inject({ method: "GET", url: "/api/v1/events", headers: { cookie: admin.cookie } });
    expect(upcomingOnly.json().events.some((e: { id: string }) => e.id === pastId)).toBe(false);

    const pastOnly = await inject({ method: "GET", url: "/api/v1/events?onlyPast=true", headers: { cookie: admin.cookie } });
    expect(pastOnly.json().events.some((e: { id: string }) => e.id === pastId)).toBe(true);

    // Clean up test events
    await inject({ method: "DELETE", url: `/api/v1/events/${multiId}`, headers: { cookie: admin.cookie }, payload: {} });
    await inject({ method: "DELETE", url: `/api/v1/events/${pastId}`, headers: { cookie: admin.cookie }, payload: {} });
  });

  it("enforces per-event visibility modes and capped waitlists with 24h offers, decline, paid claim, and expiry cascade", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const maya = await signInAs("maya.chen@example.com");
    const carlos = await signInAs("carlos.mendez@example.com");
    const priya = await signInAs("priya.nair@example.com");

    const startsAt = new Date(Date.now() + 72 * 3600_000).toISOString();
    const endsAt = new Date(Date.now() + 74 * 3600_000).toISOString();

    // 1. Per-event visibility: public, details_members_only, members_only
    const pubRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Vis Test — Open Community 5K",
        category: "run",
        location: "Riverfront Park",
        startsAt,
        endsAt,
        visibility: "public",
      },
    });
    expect(pubRes.statusCode).toBe(201);
    const pubId = pubRes.json().event.id as string;

    const detRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Vis Test — Members Details Track",
        category: "run",
        location: "Secret High School Track",
        startsAt,
        endsAt,
        visibility: "details_members_only",
      },
    });
    expect(detRes.statusCode).toBe(201);
    const detId = detRes.json().event.id as string;

    const memRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Vis Test — Private Board Dinner",
        category: "social",
        location: "Clubhouse Vault",
        startsAt,
        endsAt,
        visibility: "members_only",
      },
    });
    expect(memRes.statusCode).toBe(201);
    const memId = memRes.json().event.id as string;

    // Signed-out visitor: sees public with full details, sees details_members_only with hidden location/time, does NOT see members_only
    const anonList = await inject({ method: "GET", url: "/api/v1/events" });
    expect(anonList.statusCode).toBe(200);
    const anonEvents = anonList.json().events as Array<{
      id: string;
      location: string | null;
      startsAt: string | null;
      detailsHidden: boolean;
    }>;
    const anonPub = anonEvents.find((e) => e.id === pubId);
    const anonDet = anonEvents.find((e) => e.id === detId);
    const anonMem = anonEvents.find((e) => e.id === memId);
    expect(anonPub).toBeTruthy();
    expect(anonPub?.location).toBe("Riverfront Park");
    expect(anonPub?.startsAt).toBeTruthy();
    expect(anonPub?.detailsHidden).toBe(false);
    expect(anonDet).toBeTruthy();
    expect(anonDet?.location).toBeNull();
    expect(anonDet?.startsAt).toBeNull();
    expect(anonDet?.detailsHidden).toBe(true);
    expect(anonMem).toBeUndefined();

    // Unauthenticated iCal feed includes ONLY visibility="public" events
    const anonIcs = await inject({ method: "GET", url: "/api/v1/events/calendar.ics" });
    expect(anonIcs.statusCode).toBe(200);
    expect(anonIcs.body).toContain("Vis Test — Open Community 5K");
    expect(anonIcs.body).toContain("LOCATION:Riverfront Park");
    expect(anonIcs.body).not.toContain("Vis Test — Members Details Track");
    expect(anonIcs.body).not.toContain("Vis Test — Private Board Dinner");

    // Signed-in member sees all 3 with full details
    const memberList = await inject({ method: "GET", url: "/api/v1/events", headers: { cookie: maya.cookie } });
    const memberEvents = memberList.json().events as Array<{ id: string; location: string | null }>;
    expect(memberEvents.find((e) => e.id === pubId)?.location).toBe("Riverfront Park");
    expect(memberEvents.find((e) => e.id === detId)?.location).toBe("Secret High School Track");
    expect(memberEvents.find((e) => e.id === memId)?.location).toBe("Clubhouse Vault");

    // 2. Default maxWaitlist = 0 rejects registrations once capacity is reached
    const noWlRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "No Waitlist Clinic",
        category: "clinic",
        location: "Pool",
        startsAt,
        endsAt,
        capacity: 1,
        priceCents: 0,
      },
    });
    expect(noWlRes.statusCode).toBe(201);
    expect(noWlRes.json().event.maxWaitlist).toBe(0);
    const noWlId = noWlRes.json().event.id as string;

    expect((await inject({ method: "POST", url: `/api/v1/events/${noWlId}/register`, headers: { cookie: maya.cookie } })).statusCode).toBe(201);
    const rejectedFull = await inject({ method: "POST", url: `/api/v1/events/${noWlId}/register`, headers: { cookie: carlos.cookie } });
    expect(rejectedFull.statusCode).toBe(409);
    expect(rejectedFull.json().code).toBe("EVENT_FULL");

    // 3. Paid event with maxWaitlist = 2: waitlist is free upfront, decline cascades, paid claim completes checkout
    const paidWlRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Paid Bike Fit (Waitlist)",
        category: "bike",
        location: "Bike Studio",
        startsAt,
        endsAt,
        capacity: 1,
        maxWaitlist: 2,
        priceCents: 3000,
      },
    });
    expect(paidWlRes.statusCode).toBe(201);
    const paidWlId = paidWlRes.json().event.id as string;

    // Maya pays and takes the 1 confirmed spot
    const mayaPay = await inject({ method: "POST", url: `/api/v1/events/${paidWlId}/register`, headers: { cookie: maya.cookie } });
    expect(mayaPay.statusCode).toBe(202);
    const mayaCheckoutPath = new URL(mayaPay.json().checkoutUrl as string).pathname;
    expect((await inject({ method: "POST", url: `${mayaCheckoutPath}/complete`, payload: {} })).statusCode).toBe(200);

    // Carlos & Priya join the paid waitlist WITHOUT paying upfront
    const carlosWl = await inject({ method: "POST", url: `/api/v1/events/${paidWlId}/register`, headers: { cookie: carlos.cookie } });
    expect(carlosWl.statusCode).toBe(201);
    expect(carlosWl.json().requiresPayment).toBe(false);
    expect(carlosWl.json().registration.status).toBe("waitlisted");

    const priyaWl = await inject({ method: "POST", url: `/api/v1/events/${paidWlId}/register`, headers: { cookie: priya.cookie } });
    expect(priyaWl.statusCode).toBe(201);
    expect(priyaWl.json().registration.status).toBe("waitlisted");

    // Admin tries to join as 3rd waitlisted -> rejected with 409 WAITLIST_FULL
    const adminWlFull = await inject({ method: "POST", url: `/api/v1/events/${paidWlId}/register`, headers: { cookie: admin.cookie } });
    expect(adminWlFull.statusCode).toBe(409);
    expect(adminWlFull.json().code).toBe("WAITLIST_FULL");

    // Maya cancels -> Carlos receives 24h offer email with token link
    built.emailSender.clearMemory();
    const mayaCancel = await inject({ method: "DELETE", url: `/api/v1/events/${paidWlId}/register`, headers: { cookie: maya.cookie } });
    expect(mayaCancel.statusCode).toBe(200);
    expect(mayaCancel.json().offeredRegistrationId).toBe(carlosWl.json().registration.id);

    const offerEmail = built.emailSender.getSentMemory().find((m) => m.to === "carlos.mendez@example.com");
    expect(offerEmail).toBeTruthy();
    const tokenMatch = offerEmail!.text.match(/\/api\/v1\/events\/waitlist-offer\/([A-Za-z0-9_-]+)/);
    expect(tokenMatch).toBeTruthy();
    const carlosOfferToken = tokenMatch![1];

    // Offer page renders cleanly
    const offerPage = await inject({ method: "GET", url: `/api/v1/events/waitlist-offer/${carlosOfferToken}` });
    expect(offerPage.statusCode).toBe(200);
    expect(offerPage.body).toContain("Paid Bike Fit (Waitlist)");

    // Carlos declines via email token -> spot cascades immediately to Priya
    const carlosDecline = await inject({
      method: "POST",
      url: `/api/v1/events/waitlist-offer/${carlosOfferToken}/decline`,
      headers: { accept: "application/json" },
    });
    expect(carlosDecline.statusCode).toBe(200);
    expect(carlosDecline.json().offeredNextRegistrationId).toBe(priyaWl.json().registration.id);

    // Priya claims her paid waitlist offer -> gets 202 checkoutUrl, completes payment -> confirmed & paid
    const priyaClaim = await inject({
      method: "POST",
      url: `/api/v1/events/${paidWlId}/waitlist/accept`,
      headers: { cookie: priya.cookie },
    });
    expect(priyaClaim.statusCode).toBe(202);
    expect(priyaClaim.json().requiresPayment).toBe(true);
    const priyaCheckoutPath = new URL(priyaClaim.json().checkoutUrl as string).pathname;
    expect((await inject({ method: "POST", url: `${priyaCheckoutPath}/complete`, payload: {} })).statusCode).toBe(200);

    const paidRoster = await inject({ method: "GET", url: `/api/v1/events/${paidWlId}/roster`, headers: { cookie: admin.cookie } });
    const priyaRow = (paidRoster.json().roster as Array<{ email: string; status: string; paymentStatus: string }>).find(
      (r) => r.email === "priya.nair@example.com",
    );
    expect(priyaRow?.status).toBe("confirmed");
    expect(priyaRow?.paymentStatus).toBe("paid");

    // 4. 24-hour offer expiration auto-cascades to next waitlisted person on next read
    const expWlRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Expiry Cascade Swim",
        category: "swim",
        location: "Pool Lane 2",
        startsAt,
        endsAt,
        capacity: 1,
        maxWaitlist: 2,
        priceCents: 0,
      },
    });
    const expWlId = expWlRes.json().event.id as string;

    await inject({ method: "POST", url: `/api/v1/events/${expWlId}/register`, headers: { cookie: maya.cookie } });
    const cReg = (await inject({ method: "POST", url: `/api/v1/events/${expWlId}/register`, headers: { cookie: carlos.cookie } })).json().registration;
    const pReg = (await inject({ method: "POST", url: `/api/v1/events/${expWlId}/register`, headers: { cookie: priya.cookie } })).json().registration;

    await inject({ method: "DELETE", url: `/api/v1/events/${expWlId}/register`, headers: { cookie: maya.cookie } });

    // Fast-forward Carlos's 24h offer expiration into the past
    await testDb
      .update(eventRegistrations)
      .set({ waitlistOfferExpiresAt: new Date(Date.now() - 60_000) })
      .where(eq(eventRegistrations.id, cReg.id));

    // Reading events lazily expires Carlos and immediately offers the spot to Priya!
    const afterExpiry = await inject({ method: "GET", url: "/api/v1/events", headers: { cookie: priya.cookie } });
    const expEv = (afterExpiry.json().events as Array<{
      id: string;
      myRegistration: { id: string; status: string; waitlistOfferExpiresAt: string | null } | null;
    }>).find((e) => e.id === expWlId);
    expect(expEv?.myRegistration?.id).toBe(pReg.id);
    expect(expEv?.myRegistration?.status).toBe("waitlist_offered");
    expect(expEv?.myRegistration?.waitlistOfferExpiresAt).toBeTruthy();

    // Clean up test events
    for (const eid of [pubId, detId, memId, noWlId, paidWlId, expWlId]) {
      await inject({ method: "DELETE", url: `/api/v1/events/${eid}`, headers: { cookie: admin.cookie }, payload: {} });
    }
  });

  it("supports portable backups, date inspect/download, safe restore with auto pre-restore undo, MCP tools, cron backups, and GitHub Actions OIDC", async () => {
    const admin = await signInAs("admin@thedemoclub.org", true);

    // 1. Create a manual backup snapshot in storage
    const createRes = await inject({
      method: "POST",
      url: "/api/v1/admin/backups",
      headers: { cookie: admin.cookie },
      payload: { kind: "manual" },
    });
    expect(createRes.statusCode).toBe(201);
    const snap1Key = createRes.json().backup.key as string;
    expect(snap1Key).toMatch(/^manual\/clubroster-manual-.*\.json\.gz$/);
    const initialMemberCount = createRes.json().counts.users as number;
    expect(initialMemberCount).toBeGreaterThan(0);

    // 2. List & inspect stored backups + download decompressed JSON to check before restoring
    const listRes = await inject({
      method: "GET",
      url: "/api/v1/admin/backups",
      headers: { cookie: admin.cookie },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().configured).toBe(true);
    expect(listRes.json().backups.some((b: { key: string }) => b.key === snap1Key)).toBe(true);

    const inspectRes = await inject({
      method: "GET",
      url: `/api/v1/admin/backups/inspect?key=${encodeURIComponent(snap1Key)}`,
      headers: { cookie: admin.cookie },
    });
    expect(inspectRes.statusCode).toBe(200);
    expect(inspectRes.json().counts.users).toBe(initialMemberCount);

    const downloadJsonRes = await inject({
      method: "GET",
      url: `/api/v1/admin/backups/download?key=${encodeURIComponent(snap1Key)}&format=json`,
      headers: { cookie: admin.cookie },
    });
    expect(downloadJsonRes.statusCode).toBe(200);
    const downloadedPayload = downloadJsonRes.json();
    expect(downloadedPayload.format).toBe("clubroster-backup");
    expect(downloadedPayload.version).toBe(1);
    expect(downloadedPayload.tables.users.length).toBe(initialMemberCount);

    // 3. Mutate the database: add a brand-new member after snap1 was taken
    const addMemberRes = await inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
      payload: {
        email: "post.backup.athlete@example.com",
        firstName: "PostBackup",
        lastName: "Athlete",
        status: "active",
      },
    });
    expect(addMemberRes.statusCode).toBe(201);

    // 4. Restore without confirm=true is rejected
    const rejectNoConfirm = await inject({
      method: "POST",
      url: "/api/v1/admin/restore",
      headers: { cookie: admin.cookie },
      payload: { key: snap1Key, confirm: false },
    });
    expect(rejectNoConfirm.statusCode).toBe(400);

    // 5. Restore snap1 -> automatically saves pre-restore snapshot, rolls back PostBackup Athlete, and preserves admin session!
    const restoreRes = await inject({
      method: "POST",
      url: "/api/v1/admin/restore",
      headers: { cookie: admin.cookie },
      payload: { key: snap1Key, confirm: true },
    });
    expect(restoreRes.statusCode).toBe(200);
    const preRestoreKey = restoreRes.json().preRestoreBackupKey as string;
    expect(preRestoreKey).toMatch(/^pre-restore\/clubroster-pre-restore-.*\.json\.gz$/);

    // Admin cookie session is still valid after restore!
    const meAfterRestore = await inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: admin.cookie },
    });
    expect(meAfterRestore.statusCode).toBe(200);
    expect(meAfterRestore.json().authenticated).toBe(true);

    // PostBackup Athlete is gone after restoring snap1
    const membersAfterRestore = await inject({
      method: "GET",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
    });
    expect(
      (membersAfterRestore.json().members as Array<{ email: string }>).some(
        (m) => m.email === "post.backup.athlete@example.com",
      ),
    ).toBe(false);

    // 6. Restore the auto-saved pre-restore snapshot via MCP restore_backup -> brings PostBackup Athlete right back!
    const mcpList = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_backups", arguments: {} } },
    });
    expect(mcpList.statusCode).toBe(200);
    expect(mcpList.json().result.structuredContent.backups.some((b: { key: string }) => b.key === preRestoreKey)).toBe(true);

    const mcpRestore = await inject({
      method: "POST",
      url: "/mcp",
      headers: { authorization: `Bearer ${admin.bearerToken}` },
      payload: {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "restore_backup", arguments: { key: preRestoreKey, confirm: true } },
      },
    });
    expect(mcpRestore.statusCode).toBe(200);
    expect(mcpRestore.json().result.isError).toBeUndefined();

    const membersAfterUndo = await inject({
      method: "GET",
      url: "/api/v1/admin/members",
      headers: { cookie: admin.cookie },
    });
    expect(
      (membersAfterUndo.json().members as Array<{ email: string }>).some(
        (m) => m.email === "post.backup.athlete@example.com",
      ),
    ).toBe(true);

    // Restore snap1 once more to leave test DB clean without PostBackup Athlete
    await inject({
      method: "POST",
      url: "/api/v1/admin/restore",
      headers: { cookie: admin.cookie },
      payload: { key: snap1Key, confirm: true },
    });

    // 7. Cron creates daily backup once per day and skips duplicate same-day run
    const todayDailyKey = `daily/clubroster-${new Date().toISOString().slice(0, 10)}.json.gz`;
    await built.backupStorage.delete(todayDailyKey);
    const cron1 = await inject({
      method: "POST",
      url: "/api/v1/admin/cron/run",
      headers: { cookie: admin.cookie },
    });
    expect(cron1.statusCode).toBe(200);
    expect(cron1.json().backupCreated).toBe(true);

    const cron2 = await inject({
      method: "POST",
      url: "/api/v1/admin/cron/run",
      headers: { cookie: admin.cookie },
    });
    expect(cron2.statusCode).toBe(200);
    expect(cron2.json().backupCreated).toBe(false);

    // 8. GitHub Actions OIDC RS256 verification (zero-secret backup fetch)
    const keyPair = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const pubJwk = (await crypto.subtle.exportKey("jwk", keyPair.publicKey)) as {
      kty: string;
      n: string;
      e: string;
    };
    const kid = "gh-test-kid-1";
    const signOidcJwt = async (claims: Record<string, unknown>) => {
      const h = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", kid })));
      const p = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(claims)));
      const sigBuf = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        keyPair.privateKey,
        new TextEncoder().encode(`${h}.${p}`),
      );
      return `${h}.${p}.${bytesToBase64Url(new Uint8Array(sigBuf))}`;
    };

    const oidcConfig = loadConfig({
      ...testConfig,
      APP_URL: "https://svtriclub.org",
      GITHUB_BACKUP_REPO: "svtc/svtc-website",
    });
    const oidcBuilt = createClubRosterApp({
      db: testDb,
      config: oidcConfig,
      githubOidcJwks: [{ ...pubJwk, kid, alg: "RS256" }],
    });

    const nowSec = Math.floor(Date.now() / 1000);
    const validOidcJwt = await signOidcJwt({
      iss: "https://token.actions.githubusercontent.com",
      aud: "https://svtriclub.org",
      exp: nowSec + 300,
      nbf: nowSec - 10,
      repository: "svtc/svtc-website",
      ref: "refs/heads/main",
    });
    const validOidcRes = await oidcBuilt.app.request("/api/v1/admin/backup?format=json", {
      headers: { Authorization: `Bearer ${validOidcJwt}` },
    });
    expect(validOidcRes.status).toBe(200);
    const oidcJson = (await validOidcRes.json()) as { format: string; version: number };
    expect(oidcJson.format).toBe("clubroster-backup");
    expect(oidcJson.version).toBe(1);

    const wrongRepoJwt = await signOidcJwt({
      iss: "https://token.actions.githubusercontent.com",
      aud: "https://svtriclub.org",
      exp: nowSec + 300,
      repository: "attacker/evil-repo",
      ref: "refs/heads/main",
    });
    const wrongRepoRes = await oidcBuilt.app.request("/api/v1/admin/backup?format=json", {
      headers: { Authorization: `Bearer ${wrongRepoJwt}` },
    });
    expect(wrongRepoRes.status).toBe(401);
  });

  it("returns club analytics series for the Admin Charts tab (membership history, renewals, revenue, attendance, breakdown)", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const member = await signInAs("maya.chen@example.com");

    // Non-admin blocked
    const forbidden = await inject({
      method: "GET",
      url: "/api/v1/admin/analytics",
      headers: { cookie: member.cookie },
    });
    expect(forbidden.statusCode).toBe(403);

    // 12-month default
    const res12 = await inject({
      method: "GET",
      url: "/api/v1/admin/analytics?range=12m",
      headers: { cookie: admin.cookie },
    });
    expect(res12.statusCode).toBe(200);
    const body12 = res12.json();
    expect(body12.range).toBe("12m");
    expect(body12.membershipHistory).toHaveLength(12);
    expect(body12.renewalForecast).toHaveLength(6);
    expect(body12.revenueHistory).toHaveLength(12);
    expect(body12.attendanceHistory).toHaveLength(12);
    expect(body12.rosterBreakdown.activeCount).toBeGreaterThan(0);
    expect(body12.rosterBreakdown.byTier.length).toBeGreaterThan(0);
    expect(body12.rosterBreakdown.byGender.length).toBeGreaterThan(0);
    expect(body12.membershipHistory[11].activeCount).toBe(body12.rosterBreakdown.activeCount);

    // 6-month range
    const res6 = await inject({
      method: "GET",
      url: "/api/v1/admin/analytics?range=6m",
      headers: { cookie: admin.cookie },
    });
    expect(res6.statusCode).toBe(200);
    expect(res6.json().membershipHistory).toHaveLength(6);
  });

  it("supports Media Library upload/serve/usage/force-delete, event images, and MCP event & media tools", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    // Obtain a Bearer JWT for MCP tool calls
    built.emailSender.clearMemory();
    await inject({
      method: "POST",
      url: "/api/v1/auth/magic-link",
      payload: { email: "admin@thedemoclub.org" },
    });
    const code = built.emailSender
      .getSentMemory()
      .find((m) => m.to === "admin@thedemoclub.org")
      ?.text.match(/6-digit code:\s*(\d{6})/)?.[1];
    expect(code).toBeTruthy();
    const tokenRes = await inject({
      method: "POST",
      url: "/api/v1/auth/verify-code",
      payload: { email: "admin@thedemoclub.org", code, issueBearerToken: true },
    });
    const bearer = tokenRes.json().bearerToken as string;
    expect(bearer).toBeTruthy();

    const callMcp = async (name: string, args: Record<string, unknown>) => {
      const res = await inject({
        method: "POST",
        url: "/mcp",
        headers: { authorization: `Bearer ${bearer}` },
        payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
      });
      expect(res.statusCode).toBe(200);
      const result = res.json().result;
      const text = result.content?.[0]?.text ?? "{}";
      return { isError: Boolean(result.isError), data: JSON.parse(text) };
    };

    // Valid 1x1 PNG (68 bytes)
    const pngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

    // 1. Rejects non-image payload disguised as PNG (magic-byte check)
    const badRes = await inject({
      method: "POST",
      url: "/api/v1/admin/media",
      headers: { cookie: admin.cookie },
      payload: {
        fileName: "evil.png",
        mimeType: "image/png",
        dataBase64: Buffer.from("not actually a png file").toString("base64"),
      },
    });
    expect(badRes.statusCode).toBe(400);

    // 2. Upload via MCP upload_media
    const up = await callMcp("upload_media", {
      fileName: "route-map.png",
      mimeType: "image/png",
      dataBase64: pngBase64,
      alt: "Bay Trail 10K Route Map",
      tag: "events",
      width: 1,
      height: 1,
    });
    expect(up.isError).toBe(false);
    const mediaId = up.data.media.id as string;
    const mediaUrl = up.data.media.url as string;
    expect(mediaUrl).toBe(`/api/v1/media/${mediaId}`);

    // 3. Publicly served with immutable caching (no auth required)
    const pubImg = await inject({ method: "GET", url: mediaUrl });
    expect(pubImg.statusCode).toBe(200);
    expect(pubImg.headers.get("content-type")).toBe("image/png");
    expect(pubImg.headers.get("cache-control")).toContain("immutable");

    // 4. Create event via MCP attaching the image
    const futureStart = new Date(Date.now() + 1000 * 60 * 60 * 24 * 12).toISOString();
    const futureEnd = new Date(Date.now() + 1000 * 60 * 60 * 24 * 12 + 7200_000).toISOString();
    const evCreate = await callMcp("create_event", {
      title: "Bay Trail Long Run",
      category: "run",
      location: "Shoreline Park",
      startsAt: futureStart,
      endsAt: futureEnd,
      visibility: "public",
      membershipRequired: false,
      images: [{ mediaId, url: mediaUrl, alt: "Bay Trail 10K Route Map" }],
    });
    expect(evCreate.isError).toBe(false);
    const createdEventId = evCreate.data.event.id as string;
    expect(evCreate.data.event.images).toHaveLength(1);

    // 5. list_media reports usedByEventCount === 1
    const listed = await callMcp("list_media", { tag: "events" });
    expect(listed.isError).toBe(false);
    const matched = (listed.data.items as Array<{ id: string; usedByEventCount: number; usedByEventTitles: string[] }>).find(
      (m) => m.id === mediaId,
    );
    expect(matched?.usedByEventCount).toBe(1);
    expect(matched?.usedByEventTitles).toContain("Bay Trail Long Run");

    // 6. DELETE without force=true returns 409 MEDIA_IN_USE
    const blockedDel = await inject({
      method: "DELETE",
      url: `/api/v1/admin/media/${mediaId}`,
      headers: { cookie: admin.cookie },
    });
    expect(blockedDel.statusCode).toBe(409);
    expect(blockedDel.json().code).toBe("MEDIA_IN_USE");

    // 7. MCP update_event, cancel_event, restore_event
    const upd = await callMcp("update_event", {
      eventId: createdEventId,
      title: "Bay Trail Long Run (Updated)",
      location: "Shoreline Boathouse",
    });
    expect(upd.isError).toBe(false);
    expect(upd.data.event.title).toBe("Bay Trail Long Run (Updated)");

    const canc = await callMcp("cancel_event", {
      eventId: createdEventId,
      reason: "Heavy rain",
      notifyAttendeesEmail: false,
    });
    expect(canc.isError).toBe(false);
    expect(canc.data.canceledCount).toBe(1);

    const rest = await callMcp("restore_event", { eventId: createdEventId });
    expect(rest.isError).toBe(false);
    expect(rest.data.ok).toBe(true);

    // 8. MCP delete_media with force=true detaches from event and removes binary
    const forceDel = await callMcp("delete_media", { id: mediaId, force: true });
    expect(forceDel.isError).toBe(false);
    expect(forceDel.data.detachedFromEvents).toBe(1);

    const gone = await inject({ method: "GET", url: mediaUrl });
    expect(gone.statusCode).toBe(404);

    // Cleanup created event
    await inject({
      method: "DELETE",
      url: `/api/v1/events/${createdEventId}`,
      headers: { cookie: admin.cookie },
    });
  });

  it("enforces per-activity startsAt/endsAt time windows and membershipRequired overrides", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const activeMember = await signInAs("maya.chen@example.com");

    const baseStart = new Date(Date.now() + 1000 * 60 * 60 * 24 * 15);
    const baseEnd = new Date(baseStart.getTime() + 4 * 3600_000);
    const act1Start = new Date(baseStart.getTime()).toISOString();
    const act1End = new Date(baseStart.getTime() + 2 * 3600_000).toISOString();
    const act2Start = new Date(baseStart.getTime() + 2 * 3600_000).toISOString();
    const act2End = baseEnd.toISOString();

    const createRes = await inject({
      method: "POST",
      url: "/api/v1/events",
      headers: { cookie: admin.cookie },
      payload: {
        title: "Season Kickoff Party & Volunteer Setup",
        category: "social",
        location: "Clubhouse Pavilion",
        startsAt: baseStart.toISOString(),
        endsAt: baseEnd.toISOString(),
        visibility: "public",
        membershipRequired: false,
        activities: [
          {
            id: "setup-crew",
            name: "Volunteer Setup Crew",
            priceCents: 0,
            startsAt: act1Start,
            endsAt: act1End,
            membershipRequired: true,
          },
          {
            id: "open-social",
            name: "Open House Social",
            priceCents: 0,
            startsAt: act2Start,
            endsAt: act2End,
            membershipRequired: false,
          },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    const eventId = createRes.json().event.id as string;

    // Public list returns per-activity time windows & effectiveMembershipRequired
    const listRes = await inject({ method: "GET", url: "/api/v1/events" });
    const ev = (listRes.json().events as Array<{
      id: string;
      guestsAllowed: boolean;
      activities: Array<{
        id: string;
        startsAt: string | null;
        endsAt: string | null;
        membershipRequired: boolean | null;
        effectiveMembershipRequired: boolean;
      }>;
    }>).find((e) => e.id === eventId);
    expect(ev).toBeTruthy();
    expect(ev!.guestsAllowed).toBe(true);
    const setupAct = ev!.activities.find((a) => a.id === "setup-crew");
    const socialAct = ev!.activities.find((a) => a.id === "open-social");
    expect(setupAct?.startsAt).toBe(act1Start);
    expect(setupAct?.effectiveMembershipRequired).toBe(true);
    expect(socialAct?.startsAt).toBe(act2Start);
    expect(socialAct?.effectiveMembershipRequired).toBe(false);

    // Non-member guest blocked from member-only activity
    const guestBlocked = await inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/register-guest`,
      payload: {
        firstName: "Sam",
        lastName: "Visitor",
        email: "sam.visitor.act@example.com",
        activityId: "setup-crew",
        waiverAccepted: true,
      },
    });
    expect(guestBlocked.statusCode).toBe(403);
    expect(guestBlocked.json().code).toBe("MEMBERSHIP_REQUIRED");

    // Non-member guest allowed on public activity
    const guestOk = await inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/register-guest`,
      payload: {
        firstName: "Sam",
        lastName: "Visitor",
        email: "sam.visitor.act@example.com",
        activityId: "open-social",
        waiverAccepted: true,
      },
    });
    expect(guestOk.statusCode).toBe(201);

    // Active member allowed on member-only activity
    const memberOk = await inject({
      method: "POST",
      url: `/api/v1/events/${eventId}/register`,
      headers: { cookie: activeMember.cookie },
      payload: { activityId: "setup-crew" },
    });
    expect(memberOk.statusCode).toBe(201);

    // Cleanup
    await inject({
      method: "DELETE",
      url: `/api/v1/events/${eventId}`,
      headers: { cookie: admin.cookie },
    });
  });
});
