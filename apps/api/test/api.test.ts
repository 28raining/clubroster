import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { loadConfig } from "../src/config.js";
import { runMigrations } from "../src/db/migrate.js";
import { seedDemoClub } from "../src/seed.js";
import { buildApp, type BuiltApp } from "../src/app.js";

const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgres://clubroster:clubroster@localhost:5432/clubroster_test";

async function resetDatabase(databaseUrl: string) {
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  } finally {
    await pool.end();
  }
}

function extractCookieHeader(setCookie: string | string[] | undefined): string {
  if (!setCookie) return "";
  const arr = Array.isArray(setCookie) ? setCookie : [setCookie];
  return arr.map((c) => c.split(";")[0]).join("; ");
}

describe("ClubRoster API End-to-End Integration", () => {
  let built: BuiltApp;

  beforeAll(async () => {
    await resetDatabase(TEST_DB_URL);
    await runMigrations(TEST_DB_URL);
    await seedDemoClub(TEST_DB_URL);

    const config = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: TEST_DB_URL,
      APP_URL: "http://localhost:3000",
      CLUB_NAME: "The Demo Club",
      EMAIL_PROVIDER: "memory",
      ENABLE_QUEUE: "false",
      SERVE_DEMO_SITE: "false",
    });

    built = await buildApp(config);
  });

  afterAll(async () => {
    if (built) await built.close();
  });

  async function signInAs(email: string, issueBearerToken = false) {
    built.emailSender.clearMemory();
    const reqRes = await built.app.inject({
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

    const verifyRes = await built.app.inject({
      method: "POST",
      url: "/api/v1/auth/verify-code",
      payload: { email, code, issueBearerToken },
    });
    expect(verifyRes.statusCode).toBe(200);
    const cookie = extractCookieHeader(verifyRes.headers["set-cookie"]);
    const body = verifyRes.json();
    return { cookie, bearerToken: body.bearerToken as string | undefined, user: body.user };
  }

  it("exposes health check, OpenAPI 3.1 spec, and subscribeable .ics calendar feed", async () => {
    const health = await built.app.inject({ method: "GET", url: "/api/v1/health" });
    expect(health.statusCode).toBe(200);
    expect(health.json().clubName).toBe("The Demo Club");

    const openapi = await built.app.inject({ method: "GET", url: "/api/openapi.json" });
    expect(openapi.statusCode).toBe(200);
    expect(openapi.json().openapi).toBe("3.1.0");

    const ics = await built.app.inject({ method: "GET", url: "/api/v1/events/calendar.ics" });
    expect(ics.statusCode).toBe(200);
    expect(ics.body).toContain("BEGIN:VCALENDAR");
    expect(ics.body).toContain("Masters Swim");
  });

  it("supports passwordless magic link & 6-digit code auth plus mobile Bearer JWTs", async () => {
    const { cookie, bearerToken } = await signInAs("maya.chen@example.com", true);
    expect(cookie).toContain("cr_session=");
    expect(bearerToken).toBeTruthy();

    // Cookie auth works
    const meCookie = await built.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie },
    });
    expect(meCookie.json().authenticated).toBe(true);
    expect(meCookie.json().user.membershipStatus).toBe("active");

    // Bearer JWT auth works (for future native iOS/Android app)
    const meBearer = await built.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${bearerToken}` },
    });
    expect(meBearer.json().authenticated).toBe(true);
    expect(meBearer.json().user.email).toBe("maya.chen@example.com");
  });

  it("supports Admin API keys and idempotent member upsert for LLM-driven migrations", async () => {
    const admin = await signInAs("admin@thedemoclub.org");

    const keyRes = await built.app.inject({
      method: "POST",
      url: "/api/v1/auth/api-keys",
      headers: { cookie: admin.cookie },
      payload: { name: "Member Migration Script" },
    });
    expect(keyRes.statusCode).toBe(201);
    const apiKey = keyRes.json().apiKey as string;
    expect(apiKey.startsWith("cr_live_")).toBe(true);

    // Upsert new member using X-API-Key
    const upsert1 = await built.app.inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { "x-api-key": apiKey },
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

    // Re-running same email is idempotent (updates rather than duplicating)
    const upsert2 = await built.app.inject({
      method: "POST",
      url: "/api/v1/admin/members",
      headers: { "x-api-key": apiKey },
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

    // Export CSV works
    const csvRes = await built.app.inject({
      method: "GET",
      url: "/api/v1/admin/export/members?format=csv",
      headers: { "x-api-key": apiKey },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain("migrated.athlete@example.com");
  });

  it("enforces membership gating, 1-click free swim registration, waitlist promotion, and paid session checkout", async () => {
    const admin = await signInAs("admin@thedemoclub.org");
    const active1 = await signInAs("carlos.mendez@example.com");
    const active2 = await signInAs("priya.nair@example.com");
    const expired = await signInAs("owen.kim@example.com");

    const startsAt = new Date(Date.now() + 1000 * 60 * 60 * 24).toISOString();
    const endsAt = new Date(Date.now() + 1000 * 60 * 60 * 25).toISOString();

    // Create a 1-spot free swim to test waitlist promotion
    const freeEvtRes = await built.app.inject({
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
        priceCents: 0,
        membershipRequired: true,
      },
    });
    expect(freeEvtRes.statusCode).toBe(201);
    const freeEventId = freeEvtRes.json().event.id as string;

    // Expired member is blocked by membership gate
    const blockedRes = await built.app.inject({
      method: "POST",
      url: `/api/v1/events/${freeEventId}/register`,
      headers: { cookie: expired.cookie },
    });
    expect(blockedRes.statusCode).toBe(403);
    expect(blockedRes.json().code).toBe("MEMBERSHIP_REQUIRED");

    // Active member 1 registers in 1 click -> confirmed
    const r1 = await built.app.inject({
      method: "POST",
      url: `/api/v1/events/${freeEventId}/register`,
      headers: { cookie: active1.cookie },
    });
    expect(r1.statusCode).toBe(201);
    expect(r1.json().registration.status).toBe("confirmed");

    // Active member 2 registers -> waitlisted
    const r2 = await built.app.inject({
      method: "POST",
      url: `/api/v1/events/${freeEventId}/register`,
      headers: { cookie: active2.cookie },
    });
    expect(r2.statusCode).toBe(201);
    expect(r2.json().registration.status).toBe("waitlisted");

    // Active member 1 cancels -> active member 2 auto-promoted!
    const cancelRes = await built.app.inject({
      method: "DELETE",
      url: `/api/v1/events/${freeEventId}/register`,
      headers: { cookie: active1.cookie },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().promotedRegistrationId).toBe(r2.json().registration.id);

    // Paid session ($25 Open Water Clinic)
    const paidEvtRes = await built.app.inject({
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

    const paidReg = await built.app.inject({
      method: "POST",
      url: `/api/v1/events/${paidEventId}/register`,
      headers: { cookie: active1.cookie },
    });
    expect(paidReg.statusCode).toBe(202);
    expect(paidReg.json().requiresPayment).toBe(true);
    const checkoutUrl = new URL(paidReg.json().checkoutUrl);

    // Complete mock checkout -> confirms registration & marks paid
    const completeRes = await built.app.inject({
      method: "GET",
      url: checkoutUrl.pathname,
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.json().status).toBe("succeeded");

    const eventsList = await built.app.inject({
      method: "GET",
      url: "/api/v1/events",
      headers: { cookie: active1.cookie },
    });
    const paidEventInList = eventsList.json().events.find((e: { id: string }) => e.id === paidEventId);
    expect(paidEventInList.myRegistration.status).toBe("confirmed");
    expect(paidEventInList.myRegistration.paymentStatus).toBe("paid");
  });

  it("lets coaches check athletes in and add walk-ups (members & guests) mid-session", async () => {
    const coach = await signInAs("coach@thedemoclub.org");
    const eventsRes = await built.app.inject({ method: "GET", url: "/api/v1/events" });
    const swimEventId = eventsRes.json().events[0].id as string;

    // Search for an expired member poolside
    const searchRes = await built.app.inject({
      method: "GET",
      url: "/api/v1/members/search?q=Owen",
      headers: { cookie: coach.cookie },
    });
    expect(searchRes.statusCode).toBe(200);
    const owen = searchRes.json().members.find((m: { email: string }) => m.email === "owen.kim@example.com");
    expect(owen).toBeTruthy();
    expect(owen.membershipStatus).toBe("expired");

    // Coach adds Owen mid-session
    const addMemberRes = await built.app.inject({
      method: "POST",
      url: `/api/v1/events/${swimEventId}/roster/walkup`,
      headers: { cookie: coach.cookie },
      payload: { userId: owen.id, notes: "Reminded to renew after swim" },
    });
    expect(addMemberRes.statusCode).toBe(201);
    expect(addMemberRes.json().registration.checkedInAt).toBeTruthy();

    // Coach adds a brand-new walk-up guest mid-session
    const addGuestRes = await built.app.inject({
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

    // Fetch live poolside roster
    const rosterRes = await built.app.inject({
      method: "GET",
      url: `/api/v1/events/${swimEventId}/roster`,
      headers: { cookie: coach.cookie },
    });
    expect(rosterRes.statusCode).toBe(200);
    const roster = rosterRes.json().roster as Array<{ name: string; checkedIn: boolean; addedByCoach: boolean; registrationId: string }>;
    expect(roster.some((r) => r.name === "Owen Kim" && r.checkedIn && r.addedByCoach)).toBe(true);
    expect(roster.some((r) => r.name === "Taylor Walkup" && r.checkedIn && r.addedByCoach)).toBe(true);

    // Toggle check-in off on first athlete
    const firstRegId = roster[0].registrationId;
    const toggleRes = await built.app.inject({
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

    // Mark one address as bounced via webhook
    const bounceRes = await built.app.inject({
      method: "POST",
      url: "/api/v1/comms/webhooks/bounce",
      payload: { email: "hannah.brooks@example.com", reason: "mailbox_full" },
    });
    expect(bounceRes.statusCode).toBe(200);

    built.emailSender.clearMemory();
    const uniqueBodyPhrase = "Lane 3 starts at 1:45 per 100m — bring fins and snorkel!";
    const annRes = await built.app.inject({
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

    // Bounced member was skipped
    expect(sentEmails.some((e) => e.to === "hannah.brooks@example.com")).toBe(false);

    // Full body is rendered directly in HTML & plain text (no click-through truncation)
    const mayaMail = sentEmails.find((e) => e.to === "maya.chen@example.com");
    expect(mayaMail).toBeTruthy();
    expect(mayaMail!.html).toContain(uniqueBodyPhrase);
    expect(mayaMail!.html).toContain("<li>6x200 pull</li>");
    expect(mayaMail!.text).toContain(uniqueBodyPhrase);

    // Extract 1-click unsubscribe URL and hit it
    const unsubMatch = mayaMail!.text.match(/Unsubscribe:\s*(http[^\s]+)/);
    expect(unsubMatch).toBeTruthy();
    const unsubPath = new URL(unsubMatch![1]).pathname;
    const unsubRes = await built.app.inject({ method: "GET", url: unsubPath });
    expect(unsubRes.statusCode).toBe(200);
    expect(unsubRes.body).toContain("unsubscribed");

    // Second announcement to swim list skips Maya after 1-click unsubscribe
    built.emailSender.clearMemory();
    await built.app.inject({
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
    expect(built.emailSender.getSentMemory().some((e) => e.to === "maya.chen@example.com")).toBe(false);
  });

  it("supports new member join flow with waiver acceptance and mock Stripe activation", async () => {
    const joinRes = await built.app.inject({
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

    const complete = await built.app.inject({ method: "GET", url: checkoutUrl.pathname });
    expect(complete.statusCode).toBe(200);

    const devon = await signInAs("new.triathlete@example.com");
    const me = await built.app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: devon.cookie },
    });
    expect(me.json().user.membershipStatus).toBe("active");
    expect(me.json().user.waiverVersion).toBe("2026-v1");
  });

  it("hides event when/where/roster and announcement body when signed out, seeds Thursday swim, allows optional guest email/waiver, and sends Contact Us emails", async () => {
    // 1. Unauthenticated events hide when/where/roster
    const anonEvents = await built.app.inject({ method: "GET", url: "/api/v1/events" });
    expect(anonEvents.statusCode).toBe(200);
    const anonThu = anonEvents
      .json()
      .events.find((e: { title: string }) => e.title.includes("Thursday Masters Swim"));
    expect(anonThu).toBeTruthy();
    expect(anonThu.detailsHidden).toBe(true);
    expect(anonThu.startsAt).toBeNull();
    expect(anonThu.location).toBeNull();
    expect(anonThu.confirmedCount).toBeNull();

    // 2. Unauthenticated announcements show title but hide body
    const anonAnn = await built.app.inject({ method: "GET", url: "/api/v1/comms/announcements" });
    expect(anonAnn.statusCode).toBe(200);
    expect(anonAnn.json().announcements[0].subject).toBeTruthy();
    expect(anonAnn.json().announcements[0].bodyHidden).toBe(true);
    expect(anonAnn.json().announcements[0].bodyHtml).toBeNull();

    // 3. Authenticated member sees full Thursday Masters Swim roster (5 seeded swimmers) & announcement body
    const member = await signInAs("maya.chen@example.com");
    const authEvents = await built.app.inject({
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

    const authAnn = await built.app.inject({
      method: "GET",
      url: "/api/v1/comms/announcements",
      headers: { cookie: member.cookie },
    });
    expect(authAnn.json().announcements[0].bodyHidden).toBe(false);
    expect(authAnn.json().announcements[0].bodyHtml).toBeTruthy();

    // 4. Coach can add a walk-up guest WITHOUT email and WITHOUT ticking waiver
    const coach = await signInAs("coach@thedemoclub.org");
    const minimalGuest = await built.app.inject({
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

    // 5. Contact Us endpoint sends email to club board
    built.emailSender.clearMemory();
    const contactRes = await built.app.inject({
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

    // 6. Site settings toggle for coach check-in
    const admin = await signInAs("admin@thedemoclub.org");
    const disableRes = await built.app.inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: { enableCoachCheckin: false },
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().settings.enableCoachCheckin).toBe(false);

    // Check-in endpoint returns 403 while disabled
    const blockedCheckin = await built.app.inject({
      method: "PATCH",
      url: `/api/v1/events/${authThu.id}/roster/${minimalGuest.json().registration.id}/checkin`,
      headers: { cookie: coach.cookie },
      payload: { checkedIn: true },
    });
    expect(blockedCheckin.statusCode).toBe(403);

    // Re-enable for clean default state
    const enableRes = await built.app.inject({
      method: "PATCH",
      url: "/api/v1/admin/settings",
      headers: { cookie: admin.cookie },
      payload: { enableCoachCheckin: true },
    });
    expect(enableRes.statusCode).toBe(200);
    expect(enableRes.json().settings.enableCoachCheckin).toBe(true);
  });
});
