export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    cache: "no-store",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: "member" | "coach" | "admin";
  membershipStatus: string;
}

export interface EventImageItem {
  mediaId?: string;
  url: string;
  alt?: string;
}

export interface MediaAssetItem {
  id: string;
  url: string;
  fullUrl?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  alt: string;
  tag: "events" | "emails" | "general";
  createdAt: string;
  usedByEventCount: number;
  usedByEventTitles: string[];
}

export interface EventActivityItem {
  id: string;
  name: string;
  description?: string;
  priceCents: number;
  guestPriceCents?: number | null;
  effectiveGuestPriceCents?: number;
  capacity?: number | null;
  maxWaitlist?: number | null;
  startsAt?: string | null;
  endsAt?: string | null;
  membershipRequired?: boolean | null;
  effectiveMembershipRequired?: boolean;
  confirmedCount?: number | null;
  offeredCount?: number | null;
  waitlistedCount?: number | null;
  spotsRemaining?: number | null;
  waitlistSpotsRemaining?: number | null;
}

export interface SessionEvent {
  id: string;
  title: string;
  description: string;
  workoutNotes?: string;
  category: string;
  visibility?: "public" | "details_members_only" | "members_only";
  location: string;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  maxWaitlist?: number;
  priceCents: number;
  guestPriceCents?: number | null;
  effectiveGuestPriceCents?: number;
  allowMemberGuests?: boolean;
  maxGuestsPerMember?: number | null;
  activities?: EventActivityItem[];
  allowMultipleActivities?: boolean;
  images?: EventImageItem[];
  membershipRequired: boolean;
  requireEventWaiver?: boolean;
  guestsAllowed?: boolean;
  hasCustomWaiver?: boolean;
  guestWaiverText?: string | null;
  guestWaiverFileName?: string | null;
  guestWaiverFileUrl?: string | null;
  seriesId?: string | null;
  slackPostedAt?: string | null;
  slackAutoPostHoursBefore?: number | null;
  canceledAt?: string | null;
  cancelReason?: string | null;
  confirmedCount: number;
  offeredCount?: number;
  waitlistedCount?: number;
  waitlistSpotsRemaining?: number;
  checkedInCount: number;
}

export interface PublicSlackTarget {
  id: string;
  label: string;
  categories: string[];
}

export interface RosterItem {
  registrationId: string;
  userId: string | null;
  invitedByUserId?: string | null;
  invitedByName?: string | null;
  name: string;
  email: string | null;
  isGuest: boolean;
  activityId?: string | null;
  activityName?: string | null;
  membershipStatus: string;
  hasWaiver: boolean;
  status: string;
  paymentStatus: string;
  waitlistOfferExpiresAt?: string | null;
  checkedIn: boolean;
  checkedInAt: string | null;
  addedByCoach: boolean;
  notes: string | null;
}

export interface SearchMember {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  membershipStatus: string;
  hasWaiver: boolean;
}
