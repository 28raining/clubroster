import { eq } from "drizzle-orm";
import type { ClubSettings, PublicClubSettings } from "@clubroster/shared";
import type { Database } from "../db/index.js";
import { clubSettings } from "../db/schema.js";

export const DEFAULT_CLUB_SETTINGS: ClubSettings = {
  enableCoachCheckin: true,
  eventCategories: [
    { slug: "swim", label: "Swim", color: "#0284c7" },
    { slug: "bike", label: "Bike", color: "#15803d" },
    { slug: "run", label: "Run", color: "#ea580c" },
    { slug: "clinic", label: "Clinic", color: "#7c3aed" },
    { slug: "social", label: "Social", color: "#db2777" },
    { slug: "race", label: "Race", color: "#dc2626" },
    { slug: "volunteer", label: "Volunteer", color: "#0d9488" },
    { slug: "board", label: "Board", color: "#475569" },
    { slug: "program", label: "Program", color: "#4f46e5" },
  ],
  waiverVersion: "2026-v1",
  waiverText:
    "I accept the club liability waiver and release of claims for all club-organized training sessions, group workouts, and events.",
  customProfileFields: [
    { key: "usatNumber", label: "Federation / Member #", placeholder: "Optional" },
    { key: "emergencyContact", label: "Emergency Contact", placeholder: "Name & phone number" },
  ],
  contactRecipients: [],
  slackWebhooks: [],
  memberCommunityLinks: {
    slackEnabled: false,
    slackInviteUrl: "",
    stravaEnabled: false,
    stravaClubUrl: "",
  },
  donationsEnabled: true,
  donationSuggestedAmountsCents: [2500, 5000, 10000, 25000],
  donationNote: "Thank you for supporting our community club and local athlete programs.",
  privacy: {
    publicShowEventsList: true,
    publicShowEventTime: false,
    publicShowEventLocation: false,
    publicShowEventDescription: true,
    publicShowEventRoster: false,
    publicShowAnnouncementTitles: true,
    publicShowAnnouncementBodies: false,
  },
  pageVisibilityRules: [],
  monthlyEmailLimit: 3000,
};

const SETTINGS_KEY = "site";

function mergeSettings(raw: Partial<ClubSettings> | undefined): ClubSettings {
  const val = raw ?? {};
  return {
    enableCoachCheckin:
      typeof val.enableCoachCheckin === "boolean"
        ? val.enableCoachCheckin
        : DEFAULT_CLUB_SETTINGS.enableCoachCheckin,
    eventCategories:
      Array.isArray(val.eventCategories) && val.eventCategories.length > 0
        ? val.eventCategories
        : DEFAULT_CLUB_SETTINGS.eventCategories,
    waiverVersion:
      typeof val.waiverVersion === "string" && val.waiverVersion.trim()
        ? val.waiverVersion.trim()
        : DEFAULT_CLUB_SETTINGS.waiverVersion,
    waiverText:
      typeof val.waiverText === "string" && val.waiverText.trim()
        ? val.waiverText.trim()
        : DEFAULT_CLUB_SETTINGS.waiverText,
    customProfileFields: Array.isArray(val.customProfileFields)
      ? val.customProfileFields
      : DEFAULT_CLUB_SETTINGS.customProfileFields,
    contactRecipients: Array.isArray(val.contactRecipients)
      ? val.contactRecipients
      : DEFAULT_CLUB_SETTINGS.contactRecipients,
    slackWebhooks: Array.isArray(val.slackWebhooks)
      ? val.slackWebhooks
      : DEFAULT_CLUB_SETTINGS.slackWebhooks,
    memberCommunityLinks: {
      slackEnabled:
        typeof val.memberCommunityLinks?.slackEnabled === "boolean"
          ? val.memberCommunityLinks.slackEnabled
          : DEFAULT_CLUB_SETTINGS.memberCommunityLinks.slackEnabled,
      slackInviteUrl:
        typeof val.memberCommunityLinks?.slackInviteUrl === "string"
          ? val.memberCommunityLinks.slackInviteUrl.trim()
          : DEFAULT_CLUB_SETTINGS.memberCommunityLinks.slackInviteUrl,
      stravaEnabled:
        typeof val.memberCommunityLinks?.stravaEnabled === "boolean"
          ? val.memberCommunityLinks.stravaEnabled
          : DEFAULT_CLUB_SETTINGS.memberCommunityLinks.stravaEnabled,
      stravaClubUrl:
        typeof val.memberCommunityLinks?.stravaClubUrl === "string"
          ? val.memberCommunityLinks.stravaClubUrl.trim()
          : DEFAULT_CLUB_SETTINGS.memberCommunityLinks.stravaClubUrl,
    },
    donationsEnabled:
      typeof val.donationsEnabled === "boolean"
        ? val.donationsEnabled
        : DEFAULT_CLUB_SETTINGS.donationsEnabled,
    donationSuggestedAmountsCents:
      Array.isArray(val.donationSuggestedAmountsCents) && val.donationSuggestedAmountsCents.length > 0
        ? val.donationSuggestedAmountsCents
        : DEFAULT_CLUB_SETTINGS.donationSuggestedAmountsCents,
    donationNote:
      typeof val.donationNote === "string"
        ? val.donationNote
        : DEFAULT_CLUB_SETTINGS.donationNote,
    privacy: {
      publicShowEventsList:
        typeof val.privacy?.publicShowEventsList === "boolean"
          ? val.privacy.publicShowEventsList
          : DEFAULT_CLUB_SETTINGS.privacy.publicShowEventsList,
      publicShowEventTime:
        typeof val.privacy?.publicShowEventTime === "boolean"
          ? val.privacy.publicShowEventTime
          : DEFAULT_CLUB_SETTINGS.privacy.publicShowEventTime,
      publicShowEventLocation:
        typeof val.privacy?.publicShowEventLocation === "boolean"
          ? val.privacy.publicShowEventLocation
          : DEFAULT_CLUB_SETTINGS.privacy.publicShowEventLocation,
      publicShowEventDescription:
        typeof val.privacy?.publicShowEventDescription === "boolean"
          ? val.privacy.publicShowEventDescription
          : DEFAULT_CLUB_SETTINGS.privacy.publicShowEventDescription,
      publicShowEventRoster:
        typeof val.privacy?.publicShowEventRoster === "boolean"
          ? val.privacy.publicShowEventRoster
          : DEFAULT_CLUB_SETTINGS.privacy.publicShowEventRoster,
      publicShowAnnouncementTitles:
        typeof val.privacy?.publicShowAnnouncementTitles === "boolean"
          ? val.privacy.publicShowAnnouncementTitles
          : DEFAULT_CLUB_SETTINGS.privacy.publicShowAnnouncementTitles,
      publicShowAnnouncementBodies:
        typeof val.privacy?.publicShowAnnouncementBodies === "boolean"
          ? val.privacy.publicShowAnnouncementBodies
          : DEFAULT_CLUB_SETTINGS.privacy.publicShowAnnouncementBodies,
    },
    pageVisibilityRules: Array.isArray(val.pageVisibilityRules)
      ? val.pageVisibilityRules
      : DEFAULT_CLUB_SETTINGS.pageVisibilityRules,
    monthlyEmailLimit:
      typeof val.monthlyEmailLimit === "number" &&
      Number.isFinite(val.monthlyEmailLimit) &&
      val.monthlyEmailLimit >= 100
        ? Math.floor(val.monthlyEmailLimit)
        : DEFAULT_CLUB_SETTINGS.monthlyEmailLimit,
  };
}

/**
 * Strips raw board/coach recipient email addresses, Slack webhook URLs, and (for unauthenticated/inactive visitors)
 * member-only Slack/Strava community invite links from public settings.
 */
export function toPublicClubSettings(
  settings: ClubSettings,
  opts?: { includeMemberCommunityLinks?: boolean },
): PublicClubSettings {
  const {
    slackWebhooks: _slackWebhooks,
    memberCommunityLinks,
    contactRecipients,
    monthlyEmailLimit: _monthlyEmailLimit,
    ...rest
  } = settings;

  const base: PublicClubSettings = {
    ...rest,
    contactRecipients: contactRecipients.map(({ id, label }) => ({ id, label })),
  };

  if (opts?.includeMemberCommunityLinks) {
    const slackUrl = memberCommunityLinks.slackInviteUrl.trim();
    const stravaUrl = memberCommunityLinks.stravaClubUrl.trim();
    base.memberCommunityLinks = {
      slackInviteUrl:
        memberCommunityLinks.slackEnabled && slackUrl.startsWith("https://") ? slackUrl : null,
      stravaClubUrl:
        memberCommunityLinks.stravaEnabled && stravaUrl.startsWith("https://") ? stravaUrl : null,
    };
  }

  return base;
}

const SETTINGS_CACHE = new Map<string, { settings: ClubSettings; expiresAt: number }>();

export async function getClubSettings(
  db: Database,
  opts?: { cacheKey?: string; ttlMs?: number },
): Promise<ClubSettings> {
  const cacheKey = opts?.cacheKey;
  const ttlMs = opts?.ttlMs ?? 0;
  if (cacheKey && ttlMs > 0) {
    const cached = SETTINGS_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.settings;
    }
  }

  const [row] = await db
    .select()
    .from(clubSettings)
    .where(eq(clubSettings.key, SETTINGS_KEY))
    .limit(1);

  const merged = row ? mergeSettings(row.value as Partial<ClubSettings>) : mergeSettings(undefined);
  if (cacheKey && ttlMs > 0) {
    SETTINGS_CACHE.set(cacheKey, { settings: merged, expiresAt: Date.now() + ttlMs });
  }
  return merged;
}

export async function updateClubSettings(
  db: Database,
  patch: Partial<ClubSettings>,
): Promise<ClubSettings> {
  const current = await getClubSettings(db);
  const next = mergeSettings({ ...current, ...patch });

  await db
    .insert(clubSettings)
    .values({
      key: SETTINGS_KEY,
      value: next as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: clubSettings.key,
      set: {
        value: next as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      },
    });

  SETTINGS_CACHE.clear();
  return next;
}
