import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { createNodeDb } from "../src/db/node.js";
import { runMigrationsOnDb } from "../src/db/migrate.js";
import { seedDemoClubOnDb } from "../src/seed.js";
import { createClubRosterApp, type BuiltApp } from "../src/app.js";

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

    built = createClubRosterApp({
      db,
      config,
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

    const ics = await inject({ method: "GET", url: "/api/v1/events/calendar.ics" });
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

  it("supports Admin API keys and idempotent member upsert for LLM-driven migrations", async () => {
    const admin = await signInAs("admin@thedemoclub.org");

    const keyRes = await inject({
      method: "POST",
      url: "/api/v1/auth/api-keys",
      headers: { cookie: admin.cookie },
      payload: { name: "Member Migration Script" },
    });
    expect(keyRes.statusCode).toBe(201);
    const apiKey = keyRes.json().apiKey as string;
    expect(apiKey.startsWith("cr_live_")).toBe(true);

    const upsert1 = await inject({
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

    const upsert2 = await inject({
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

    const csvRes = await inject({
      method: "GET",
      url: "/api/v1/admin/export/members?format=csv",
      headers: { "x-api-key": apiKey },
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
    expect(cancelRes.json().promotedRegistrationId).toBe(r2.json().registration.id);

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
    expect(inboxHtml.body).toContain("Demo Email Inbox");
  });
});
