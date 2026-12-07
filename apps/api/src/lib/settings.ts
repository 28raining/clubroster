import { eq } from "drizzle-orm";
import type { ClubSettings, PublicClubSettings } from "@clubroster/shared";
import type { Database } from "../db/index.js";
import { clubSettings } from "../db/schema.js";

export const DEFAULT_CLUB_SETTINGS: ClubSettings = {
  enableCoachCheckin: true,
  eventCategories: [
    { slug: "swim", label: "Swim", color: "#0284c7" },
    { slug: "bike", label: "Bike", color: "#d97706" },
    { slug: "run", label: "Run", color: "#059669" },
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
  donationsEnabled: true,
  donationSuggestedAmountsCents: [2500, 5000, 10000, 25000],
  donationNote: "Thank you for supporting our community club and local athlete programs.",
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
  };
}

/**
 * Strips raw board/coach recipient email addresses and Slack webhook URLs from public settings
 * so `<cr-contact>` works without exposing emails or secret webhook URLs publicly.
 */
export function toPublicClubSettings(settings: ClubSettings): PublicClubSettings {
  const { slackWebhooks: _slackWebhooks, contactRecipients, ...rest } = settings;
  return {
    ...rest,
    contactRecipients: contactRecipients.map(({ id, label }) => ({ id, label })),
  };
}

export async function getClubSettings(db: Database): Promise<ClubSettings> {
  const [row] = await db
    .select()
    .from(clubSettings)
    .where(eq(clubSettings.key, SETTINGS_KEY))
    .limit(1);

  if (!row) return mergeSettings(undefined);
  return mergeSettings(row.value as Partial<ClubSettings>);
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

  return next;
}
