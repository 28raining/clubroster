import { eq } from "drizzle-orm";
import type { ClubSettings } from "@clubroster/shared";
import type { Database } from "../db/index.js";
import { clubSettings } from "../db/schema.js";

const DEFAULT_SETTINGS: ClubSettings = {
  enableCoachCheckin: true,
};

const SETTINGS_KEY = "site";

export async function getClubSettings(db: Database): Promise<ClubSettings> {
  const [row] = await db
    .select()
    .from(clubSettings)
    .where(eq(clubSettings.key, SETTINGS_KEY))
    .limit(1);

  if (!row) return { ...DEFAULT_SETTINGS };
  const val = row.value as Partial<ClubSettings>;
  return {
    enableCoachCheckin:
      typeof val.enableCoachCheckin === "boolean"
        ? val.enableCoachCheckin
        : DEFAULT_SETTINGS.enableCoachCheckin,
  };
}

export async function updateClubSettings(
  db: Database,
  patch: Partial<ClubSettings>,
): Promise<ClubSettings> {
  const current = await getClubSettings(db);
  const next: ClubSettings = {
    enableCoachCheckin:
      typeof patch.enableCoachCheckin === "boolean"
        ? patch.enableCoachCheckin
        : current.enableCoachCheckin,
  };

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
