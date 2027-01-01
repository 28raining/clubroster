import { eq, sql } from "drizzle-orm";
import type { Database } from "./db/index.js";
import { runMigrationsOnDb } from "./db/migrate.js";
import {
  announcements,
  clubRoleAssignments,
  clubRoles,
  eventRegistrations,
  events,
  mailingLists,
  mailingListSubscriptions,
  memberships,
  memberTypes,
  users,
  waiverAcceptances,
} from "./db/schema.js";
import { randomToken } from "./lib/crypto.js";
import { renderMarkdownToHtml } from "./lib/email.js";

function offsetFromToday(days: number, hour: number, minute = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export async function seedDemoClubOnDb(db: Database): Promise<void> {
  await runMigrationsOnDb(db);

  // 1. Membership Types
  const tierData = [
    {
      slug: "individual",
      name: "Individual Annual",
      description: "Full access to coached masters swim sessions, group rides, track nights, and club races.",
      priceCents: 9500,
      billingInterval: "year",
    },
    {
      slug: "student",
      name: "Student / Under-25 Annual",
      description: "Discounted annual membership for full-time students and young athletes.",
      priceCents: 4500,
      billingInterval: "year",
    },
    {
      slug: "family",
      name: "Household / Family Annual",
      description: "Covers up to two adults in the same household for all club workouts and events.",
      priceCents: 15000,
      billingInterval: "year",
    },
  ];

  const tierBySlug = new Map<string, string>();
  for (const t of tierData) {
    const [row] = await db
      .insert(memberTypes)
      .values(t)
      .onConflictDoUpdate({
        target: memberTypes.slug,
        set: { name: t.name, description: t.description, priceCents: t.priceCents },
      })
      .returning();
    tierBySlug.set(row.slug, row.id);
  }

  // 2. Mailing Lists
  const listsData = [
    {
      slug: "general",
      name: "Club Announcements",
      description: "Weekly schedules, board updates, and race-day logistics.",
      defaultSubscribed: true,
    },
    {
      slug: "swim",
      name: "Masters Swim Updates",
      description: "Pool lane changes, holiday schedules, and open-water sessions.",
      defaultSubscribed: true,
    },
    {
      slug: "bike-run",
      name: "Bike & Run Group Workouts",
      description: "Weekend route GPX files, pace groups, and track sets.",
      defaultSubscribed: true,
    },
  ];

  const listBySlug = new Map<string, string>();
  for (const l of listsData) {
    const [row] = await db
      .insert(mailingLists)
      .values(l)
      .onConflictDoUpdate({
        target: mailingLists.slug,
        set: { name: l.name, description: l.description },
      })
      .returning();
    listBySlug.set(row.slug, row.id);
  }

  // 3. Seed Realistic Athletes, Coach, and Board Admin
  const demoPeople = [
    {
      email: "admin@thedemoclub.org",
      firstName: "Jordan",
      lastName: "Rivera",
      gender: "non_binary",
      role: "admin",
      status: "active",
      tier: "individual",
      startDaysAgo: 310,
      expireDaysAhead: 210,
      usat: "100421",
      ice: "Alex Rivera (555-0101)",
    },
    {
      email: "coach@thedemoclub.org",
      firstName: "Elena",
      lastName: "Vasquez",
      gender: "female",
      role: "coach",
      status: "active",
      tier: "individual",
      startDaysAgo: 260,
      expireDaysAhead: 145,
      usat: "100889",
      ice: "Marco Vasquez (555-0102)",
    },
    {
      email: "maya.chen@example.com",
      firstName: "Maya",
      lastName: "Chen",
      gender: "female",
      role: "member",
      status: "active",
      tier: "individual",
      startDaysAgo: 195,
      expireDaysAhead: 50,
      usat: "204112",
      ice: "David Chen (555-0110)",
    },
    {
      email: "liam.patel@example.com",
      firstName: "Liam",
      lastName: "Patel",
      gender: "male",
      role: "member",
      status: "active",
      tier: "individual",
      startDaysAgo: 150,
      expireDaysAhead: 85,
      usat: "204118",
      ice: "Priya Patel (555-0111)",
    },
    {
      email: "hannah.brooks@example.com",
      firstName: "Hannah",
      lastName: "Brooks",
      gender: "female",
      role: "member",
      status: "active",
      tier: "student",
      startDaysAgo: 105,
      expireDaysAhead: 115,
      usat: "204390",
      ice: "Sam Brooks (555-0112)",
    },
    {
      email: "carlos.mendez@example.com",
      firstName: "Carlos",
      lastName: "Mendez",
      gender: "male",
      role: "member",
      status: "active",
      tier: "family",
      startDaysAgo: 65,
      expireDaysAhead: 170,
      usat: "204551",
      ice: "Sofia Mendez (555-0113)",
    },
    {
      email: "priya.nair@example.com",
      firstName: "Priya",
      lastName: "Nair",
      gender: "female",
      role: "member",
      status: "active",
      tier: "individual",
      startDaysAgo: 20,
      expireDaysAhead: 345,
      usat: "204610",
      ice: "Rohan Nair (555-0114)",
    },
    {
      email: "owen.kim@example.com",
      firstName: "Owen",
      lastName: "Kim",
      gender: "male",
      role: "member",
      status: "expired",
      tier: "individual",
      startDaysAgo: 220,
      expireDaysAhead: -30,
      usat: "198223",
      ice: "Grace Kim (555-0115)",
    },
  ];

  const userByEmail = new Map<string, string>();
  const lastMonth = offsetFromToday(-30, 23, 59);

  for (const p of demoPeople) {
    const [u] = await db
      .insert(users)
      .values({
        email: p.email,
        firstName: p.firstName,
        lastName: p.lastName,
        gender: p.gender,
        role: p.role,
        directoryOptIn: true,
        customFields: {
          usatNumber: p.usat,
          emergencyContact: p.ice,
        },
      })
      .onConflictDoUpdate({
        target: users.email,
        set: { firstName: p.firstName, lastName: p.lastName, role: p.role, gender: p.gender },
      })
      .returning();

    userByEmail.set(u.email, u.id);

    const expDate = p.status === "active" ? offsetFromToday(p.expireDaysAhead, 23, 59) : lastMonth;
    await db
      .insert(memberships)
      .values({
        userId: u.id,
        memberTypeId: tierBySlug.get(p.tier) ?? null,
        status: p.status,
        startsAt: offsetFromToday(-p.startDaysAgo, 0, 0),
        expiresAt: expDate,
      })
      .onConflictDoUpdate({
        target: memberships.userId,
        set: {
          status: p.status,
          expiresAt: expDate,
        },
      });

    const existingWaivers = await db
      .select()
      .from(waiverAcceptances)
      .where(eq(waiverAcceptances.userId, u.id))
      .limit(1);
    if (existingWaivers.length === 0) {
      await db.insert(waiverAcceptances).values({
        userId: u.id,
        waiverVersion: "2026-v1",
      });
    }

    for (const listId of listBySlug.values()) {
      await db
        .insert(mailingListSubscriptions)
        .values({
          mailingListId: listId,
          userId: u.id,
          subscribed: true,
          unsubscribeToken: randomToken(24),
        })
        .onConflictDoNothing();
    }
  }

  // 4. Upcoming Sessions (only seed if empty so re-running seed is idempotent)
  const existingEvents = await db.select().from(events).limit(1);
  const coachId = userByEmail.get("coach@thedemoclub.org") ?? null;

  if (existingEvents.length === 0) {
    const seededEvents = await db
      .insert(events)
      .values([
        {
          title: "Masters Swim — Morning Lanes (Today)",
          description:
            "Coached 3,000m aerobic threshold set across 6 lanes (1:25 to 2:10/100m pace groups). Bring fins and pull buoy.",
          category: "swim",
          location: "Civic Aquatics Center — 50m Outdoor Pool",
          startsAt: offsetFromToday(0, 18, 0),
          endsAt: offsetFromToday(0, 19, 15),
          capacity: 24,
          priceCents: 0,
          membershipRequired: true,
          coachId,
        },
        {
          title: "Thursday Masters Swim — Speed & Sighting",
          description:
            "Open-water sighting drills, draft-pack 200s, and tempo 100s. Free for all active club members.",
          category: "swim",
          location: "Civic Aquatics Center — 50m Outdoor Pool",
          startsAt: offsetFromToday(2, 6, 30),
          endsAt: offsetFromToday(2, 7, 45),
          capacity: 24,
          priceCents: 0,
          membershipRequired: true,
          coachId,
        },
        {
          title: "Saturday Bay Loop Group Ride (45 mi)",
          description:
            "No-drop A/B/C pace groups rolling out promptly at 7:30 AM. Coffee stop at mile 28.",
          category: "bike",
          location: "Harbor Park Trailhead",
          startsAt: offsetFromToday(4, 7, 30),
          endsAt: offsetFromToday(4, 10, 30),
          capacity: 40,
          priceCents: 0,
          membershipRequired: true,
          coachId,
        },
        {
          title: "Open-Water Transition & Wetsuit Clinic",
          description:
            "Small-group clinic with safety kayak support, beach starts, buoy turns, and T1 speed drills. Covers kayak support & cove permit.",
          category: "clinic",
          location: "Cove Beach North Dock",
          startsAt: offsetFromToday(6, 8, 0),
          endsAt: offsetFromToday(6, 10, 0),
          capacity: 16,
          priceCents: 2500,
          membershipRequired: true,
          coachId,
        },
        {
          title: "Track Night — 800m Repeats",
          description: "Warmup jog, dynamic drills, and paced 800m repeats on the 400m track.",
          category: "run",
          location: "Central High All-Weather Track",
          startsAt: offsetFromToday(5, 18, 30),
          endsAt: offsetFromToday(5, 19, 45),
          capacity: 35,
          priceCents: 0,
          membershipRequired: true,
          coachId,
        },
      ])
      .returning();

    // Pre-register athletes for today's swim so /coach looks alive immediately
    const todaysSwim = seededEvents[0];
    const initialSwimmers = [
      "maya.chen@example.com",
      "liam.patel@example.com",
      "hannah.brooks@example.com",
    ];
    for (const email of initialSwimmers) {
      const uid = userByEmail.get(email);
      if (uid) {
        await db.insert(eventRegistrations).values({
          eventId: todaysSwim.id,
          userId: uid,
          status: "confirmed",
          paymentStatus: "free",
        });
      }
    }
  }

  // Ensure Thursday Masters Swim has pre-registered athletes for demo visibility
  const [thursdaySwim] = await db
    .select()
    .from(events)
    .where(eq(events.title, "Thursday Masters Swim — Speed & Sighting"))
    .limit(1);
  if (thursdaySwim) {
    const existingThuRegs = await db
      .select()
      .from(eventRegistrations)
      .where(eq(eventRegistrations.eventId, thursdaySwim.id))
      .limit(1);
    if (existingThuRegs.length === 0) {
      const thuSwimmers = [
        "maya.chen@example.com",
        "liam.patel@example.com",
        "hannah.brooks@example.com",
        "carlos.mendez@example.com",
        "priya.nair@example.com",
      ];
      for (const email of thuSwimmers) {
        const uid = userByEmail.get(email);
        if (uid) {
          await db.insert(eventRegistrations).values({
            eventId: thursdaySwim.id,
            userId: uid,
            status: "confirmed",
            paymentStatus: "free",
          });
        }
      }
    }
  }

  // 5. Seed Full-Body Announcements
  const existingAnn = await db.select().from(announcements).limit(1);
  if (existingAnn.length === 0) {
    const adminId = userByEmail.get("admin@thedemoclub.org") ?? null;
    const md1 = `Hi Team,

Pool deck gates now open **10 minutes early** for Tuesday and Thursday Masters Swim.

### What's New This Month
- **Streamlined swim registration**: Sign in once with your email magic link and register directly from the Calendar page — no more multi-page forms.
- **Poolside walk-ups**: Running late? Coach Elena can add you to the lane sheet right from the deck.
- **Open-Water Clinic**: Registration is open for Saturday's $25 wetsuit & sighting clinic (16 spots).

See you on deck,
**The Demo Club Board**`;

    const md2 = `Happy Friday athletes!

Saturday's **45-mile Bay Loop Ride** rolls out at **7:30 AM sharp** from Harbor Park Trailhead.

- **A Group**: 20+ mph rolling
- **B Group**: 17–19 mph steady
- **C Group**: 14–16 mph no-drop

Bring two bottles, a spare tube, and front/rear lights.`;

    await db.insert(announcements).values([
      {
        subject: "Spring Masters Swim Schedule & Lane Updates",
        bodyMarkdown: md1,
        bodyHtml: renderMarkdownToHtml(md1),
        audienceType: "all_active",
        isPublicArchive: true,
        sentBy: adminId,
        recipientCount: 7,
        sentAt: offsetFromToday(-2, 9, 0),
      },
      {
        subject: "Saturday Bay Loop Ride — Route & Pace Groups",
        bodyMarkdown: md2,
        bodyHtml: renderMarkdownToHtml(md2),
        audienceType: "mailing_list",
        mailingListId: listBySlug.get("bike-run") ?? null,
        isPublicArchive: true,
        sentBy: adminId,
        recipientCount: 7,
        sentAt: offsetFromToday(-1, 14, 30),
      },
    ]);
  }

  // 6. Sample Board & Leadership Roles (idempotent)
  const existingRoles = await db.select().from(clubRoles).limit(1);
  if (existingRoles.length === 0) {
    const seededRoles = await db
      .insert(clubRoles)
      .values([
        {
          slug: "president",
          title: "President",
          description: "Leads the club board, partnerships, and annual planning.",
          sortOrder: 1,
          isPublic: true,
          showInContact: true,
        },
        {
          slug: "head-coach",
          title: "Head Coach",
          description: "Directs Masters Swim, track workouts, and open-water safety.",
          sortOrder: 2,
          isPublic: true,
          showInContact: true,
        },
        {
          slug: "membership-director",
          title: "Membership Director",
          description: "Welcomes new athletes and manages club memberships & waivers.",
          sortOrder: 3,
          isPublic: true,
          showInContact: true,
        },
      ])
      .returning();

    const assignments: Array<{ roleId: string; userId: string }> = [];
    const roleMap = new Map(seededRoles.map((r) => [r.slug, r.id]));
    const presidentUid = userByEmail.get("admin@thedemoclub.org");
    const coachUid = userByEmail.get("coach@thedemoclub.org");
    const membershipUid = userByEmail.get("maya.chen@example.com");
    if (presidentUid && roleMap.has("president")) {
      assignments.push({ roleId: roleMap.get("president")!, userId: presidentUid });
    }
    if (coachUid && roleMap.has("head-coach")) {
      assignments.push({ roleId: roleMap.get("head-coach")!, userId: coachUid });
    }
    if (membershipUid && roleMap.has("membership-director")) {
      assignments.push({ roleId: roleMap.get("membership-director")!, userId: membershipUid });
    }
    if (assignments.length > 0) {
      await db.insert(clubRoleAssignments).values(assignments).onConflictDoNothing();
    }
  }
}

export async function ensureDemoSeeded(db: Database): Promise<void> {
  await runMigrationsOnDb(db);
  const existing = await db.select({ id: users.id }).from(users).limit(1);
  if (existing.length === 0) {
    await seedDemoClubOnDb(db);
  }
}

export async function resetDemoClubOnDb(db: Database): Promise<void> {
  await runMigrationsOnDb(db);
  const tablesToClear = [
    "oauth_refresh_tokens",
    "oauth_auth_codes",
    "oauth_clients",
    "club_role_assignments",
    "club_roles",
    "webauthn_challenges",
    "passkey_credentials",
    "dev_emails",
    "audit_logs",
    "transactions",
    "email_deliveries",
    "announcements",
    "mailing_list_subscriptions",
    "mailing_lists",
    "event_registrations",
    "events",
    "api_keys",
    "sessions",
    "auth_tokens",
    "waiver_acceptances",
    "memberships",
    "users",
    "member_types",
    "club_settings",
  ];
  for (const table of tablesToClear) {
    await db.run(sql.raw(`DELETE FROM ${table}`));
  }
  await seedDemoClubOnDb(db);
}
