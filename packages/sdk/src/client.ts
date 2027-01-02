import {
  createPasskeyCredential,
  getPasskeyAssertion,
  isPasskeySupported,
  isPlatformPasskeyAvailable,
  type PasskeyCreationOptionsJSON,
  type PasskeyRequestOptionsJSON,
} from "./webauthn.js";

export interface ClubUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  gender?: string | null;
  lastLoginAt?: string | null;
  role: "member" | "coach" | "admin";
  directoryOptIn: boolean;
  emailUnsubscribed?: boolean;
  customFields: Record<string, string | number | boolean | null>;
  membershipStatus: "active" | "pending" | "expired" | "canceled";
  membershipExpiresAt: string | null;
  waiverAcceptedAt: string | null;
  waiverVersion: string | null;
}

export interface ClubEventActivity {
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

export interface ClubEvent {
  id: string;
  title: string;
  description: string;
  workoutNotes?: string | null;
  category: string;
  visibility?: "public" | "details_members_only" | "members_only";
  location: string | null;
  startsAt: string | null;
  endsAt: string | null;
  capacity: number | null;
  maxWaitlist?: number;
  priceCents: number;
  guestPriceCents?: number | null;
  effectiveGuestPriceCents?: number;
  allowMemberGuests?: boolean;
  maxGuestsPerMember?: number | null;
  activities?: ClubEventActivity[];
  allowMultipleActivities?: boolean;
  images?: Array<{ mediaId?: string | null; url: string; alt?: string }>;
  membershipRequired: boolean;
  requireEventWaiver?: boolean;
  guestsAllowed?: boolean;
  hasCustomWaiver?: boolean;
  guestWaiverText?: string | null;
  guestWaiverFileName?: string | null;
  guestWaiverFileUrl?: string | null;
  seriesId?: string | null;
  slackPostedAt?: string | null;
  canceledAt?: string | null;
  cancelReason?: string | null;
  coachName: string | null;
  confirmedCount: number | null;
  offeredCount?: number | null;
  waitlistedCount: number | null;
  spotsRemaining: number | null;
  waitlistSpotsRemaining?: number | null;
  descriptionHidden?: boolean;
  detailsHidden?: boolean;
  myRegistration: {
    id: string;
    status: string;
    paymentStatus: string;
    activityId?: string | null;
    activityName?: string | null;
    waitlistOfferExpiresAt?: string | null;
  } | null;
  myRegistrations?: Array<{
    id: string;
    status: string;
    paymentStatus: string;
    activityId?: string | null;
    activityName?: string | null;
    waitlistOfferExpiresAt?: string | null;
  }>;
  myGuests?: Array<{
    id: string;
    guestName: string;
    guestEmail: string | null;
    activityId?: string | null;
    activityName?: string | null;
    status: string;
    paymentStatus: string;
    guestWaiverSigned: boolean;
    waitlistOfferExpiresAt?: string | null;
  }>;
}

export interface CalendarSubscriptionInfo {
  token: string;
  allEventsUrl: string;
  myEventsUrl: string;
}

export interface MemberType {
  id: string;
  slug: string;
  name: string;
  description: string;
  priceCents: number;
  billingInterval: string;
  fixedExpiresAt?: string | null;
}

export interface ClubPublicSettings {
  enableCoachCheckin: boolean;
  eventCategories: Array<{ slug: string; label: string; color?: string }>;
  waiverVersion: string;
  waiverText: string;
  customProfileFields: Array<{
    key: string;
    label: string;
    type?: "text" | "select" | "tel" | "email" | "date";
    options?: string[];
    placeholder?: string;
    required?: boolean;
  }>;
  contactRecipients: Array<{ id: string; label: string }>;
  memberCommunityLinks?: {
    slackInviteUrl: string | null;
    stravaClubUrl: string | null;
  };
  donationsEnabled: boolean;
  donationSuggestedAmountsCents: number[];
  donationNote: string;
}

export interface AnnouncementItem {
  id: string;
  subject: string;
  bodyHtml: string | null;
  bodyHidden?: boolean;
  audienceType: string;
  sentAt: string | null;
  createdAt: string;
}

export interface MailingListItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  subscribed: boolean | null;
}

export interface PasskeyItem {
  id: string;
  deviceName: string;
  deviceType: string;
  backedUp: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface ClubRoleItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  sortOrder: number;
  isPublic: boolean;
  showInContact: boolean;
  members: Array<{ id: string; firstName: string; lastName: string }>;
}

const AUTH_SNAPSHOT_KEY = "cr_auth_snapshot_v1";
const SETTINGS_SNAPSHOT_KEY = "cr_settings_snapshot_v1";
const AUTH_SNAPSHOT_TTL_MS = 1000 * 60 * 5; // 5 minutes
const SETTINGS_SNAPSHOT_TTL_MS = 1000 * 60 * 2; // 2 minutes

function readSessionJson<T>(key: string, ttlMs: number): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; value?: T };
    if (!parsed || typeof parsed.savedAt !== "number" || Date.now() - parsed.savedAt > ttlMs) {
      return null;
    }
    return parsed.value ?? null;
  } catch {
    return null;
  }
}

function writeSessionJson<T>(key: string, value: T | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value === null) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify({ savedAt: Date.now(), value }));
    }
  } catch {
    // Ignore storage restrictions (e.g. private browsing / quota)
  }
}

export class ClubRosterClient {
  private baseUrl: string;
  private cachedAuth: { authenticated: boolean; user: ClubUser | null } | null = null;
  private inFlightAuth: Promise<{ authenticated: boolean; user: ClubUser | null }> | null = null;
  private authEpoch = 0;
  private cachedSettings: ClubPublicSettings | null = null;
  private inFlightSettings: Promise<ClubPublicSettings> | null = null;
  private listeners = new Set<() => void>();

  constructor(baseUrl = "") {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  /**
   * Synchronously returns the last known auth state (in-memory or sessionStorage snapshot)
   * so navbar widgets can render immediately on MPA page transitions with zero skeleton flash,
   * while getMe() silently revalidates with the server in the background.
   */
  getCachedMeSnapshot(): { authenticated: boolean; user: ClubUser | null } | null {
    if (this.cachedAuth) return this.cachedAuth;
    return readSessionJson<{ authenticated: boolean; user: ClubUser | null }>(
      AUTH_SNAPSHOT_KEY,
      AUTH_SNAPSHOT_TTL_MS,
    );
  }

  onAuthChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  notifyAuthChange(nextAuth?: { authenticated: boolean; user: ClubUser | null } | null): void {
    this.authEpoch += 1;
    this.inFlightAuth = null;
    this.cachedAuth = nextAuth ?? null;
    this.cachedSettings = null;
    this.inFlightSettings = null;
    writeSessionJson(AUTH_SNAPSHOT_KEY, nextAuth ?? null);
    writeSessionJson(SETTINGS_SNAPSHOT_KEY, null);
    for (const cb of Array.from(this.listeners)) cb();
    if (typeof window !== "undefined") {
      try {
        window.dispatchEvent(
          new CustomEvent("clubroster:auth-change", { detail: nextAuth ?? null }),
        );
      } catch {
        // Ignore in non-browser environments
      }
    }
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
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

  async getMe(force = false): Promise<{ authenticated: boolean; user: ClubUser | null }> {
    if (!force && this.cachedAuth) return this.cachedAuth;
    if (!force && this.inFlightAuth) return this.inFlightAuth;
    const epoch = this.authEpoch;
    const promise = this.request<{ authenticated: boolean; user: ClubUser | null }>(
      "/api/v1/auth/me",
    )
      .then((data) => {
        if (epoch === this.authEpoch) {
          this.cachedAuth = data;
          this.inFlightAuth = null;
          writeSessionJson(AUTH_SNAPSHOT_KEY, data);
        }
        return data;
      })
      .catch((err) => {
        if (epoch === this.authEpoch) {
          this.inFlightAuth = null;
        }
        throw err;
      });
    this.inFlightAuth = promise;
    return promise;
  }

  async getSettings(force = false): Promise<ClubPublicSettings> {
    if (!force && this.cachedSettings) return this.cachedSettings;
    if (!force) {
      const snap = readSessionJson<ClubPublicSettings>(
        SETTINGS_SNAPSHOT_KEY,
        SETTINGS_SNAPSHOT_TTL_MS,
      );
      if (snap) {
        this.cachedSettings = snap;
        // Silently refresh in background without blocking the initial paint
        void this.request<{ settings: ClubPublicSettings }>("/api/v1/settings")
          .then((d) => {
            this.cachedSettings = d.settings;
            writeSessionJson(SETTINGS_SNAPSHOT_KEY, d.settings);
          })
          .catch(() => undefined);
        return snap;
      }
    }
    if (!force && this.inFlightSettings) return this.inFlightSettings;
    const promise = this.request<{ settings: ClubPublicSettings }>("/api/v1/settings")
      .then((data) => {
        this.cachedSettings = data.settings;
        this.inFlightSettings = null;
        writeSessionJson(SETTINGS_SNAPSHOT_KEY, data.settings);
        return data.settings;
      })
      .catch((err) => {
        this.inFlightSettings = null;
        throw err;
      });
    this.inFlightSettings = promise;
    return promise;
  }

  async requestMagicLink(email: string, redirectTo = window.location.pathname) {
    return this.request<{
      ok: boolean;
      message: string;
      fallbackToDevInbox?: boolean;
      devInboxAvailable?: boolean;
      devInboxUrl?: string;
      fallbackReason?: string;
    }>("/api/v1/auth/magic-link", {
      method: "POST",
      body: JSON.stringify({ email, redirectTo }),
    });
  }

  async verifyCode(email: string, code: string) {
    const result = await this.request<{ ok: boolean; user: ClubUser }>("/api/v1/auth/verify-code", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    });
    this.notifyAuthChange(result.user ? { authenticated: true, user: result.user } : null);
    return result;
  }

  async logout() {
    await this.request("/api/v1/auth/logout", { method: "POST" });
    this.notifyAuthChange({ authenticated: false, user: null });
  }

  isPasskeySupported(): boolean {
    return isPasskeySupported();
  }

  async isPlatformPasskeyAvailable(): Promise<boolean> {
    return isPlatformPasskeyAvailable();
  }

  async listPasskeys(): Promise<PasskeyItem[]> {
    const data = await this.request<{ passkeys: PasskeyItem[] }>("/api/v1/auth/passkeys");
    return data.passkeys;
  }

  async registerPasskey(deviceName?: string, signal?: AbortSignal): Promise<PasskeyItem> {
    const { challengeId, options } = await this.request<{
      challengeId: string;
      options: PasskeyCreationOptionsJSON;
    }>("/api/v1/auth/passkeys/register/options", {
      method: "POST",
      body: JSON.stringify({}),
    });
    const response = await createPasskeyCredential(options, signal);
    const data = await this.request<{ ok: boolean; passkey: PasskeyItem }>(
      "/api/v1/auth/passkeys/register/verify",
      {
        method: "POST",
        body: JSON.stringify({ challengeId, response, ...(deviceName ? { deviceName } : {}) }),
      },
    );
    return data.passkey;
  }

  async deletePasskey(id: string): Promise<void> {
    await this.request<{ ok: boolean }>(`/api/v1/auth/passkeys/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  }

  async loginWithPasskey(email?: string, signal?: AbortSignal) {
    const { challengeId, options } = await this.request<{
      challengeId: string;
      options: PasskeyRequestOptionsJSON;
    }>("/api/v1/auth/passkeys/login/options", {
      method: "POST",
      body: JSON.stringify(email ? { email } : {}),
    });
    const response = await getPasskeyAssertion(options, signal);
    const result = await this.request<{ ok: boolean; user: ClubUser }>(
      "/api/v1/auth/passkeys/login/verify",
      {
        method: "POST",
        body: JSON.stringify({ challengeId, response }),
      },
    );
    this.notifyAuthChange(result.user ? { authenticated: true, user: result.user } : null);
    return result;
  }

  async listEvents(category?: string): Promise<ClubEvent[]> {
    const data = await this.listEventsWithMeta(category);
    return data.events;
  }

  async listEventsWithMeta(
    category?: string,
    opts?: { includePast?: boolean; onlyPast?: boolean; from?: string; to?: string },
  ): Promise<{ events: ClubEvent[]; eventsHidden?: boolean }> {
    const params = new URLSearchParams();
    if (category) params.set("category", category);
    if (opts?.includePast) params.set("includePast", "true");
    if (opts?.onlyPast) params.set("onlyPast", "true");
    if (opts?.from) params.set("from", opts.from);
    if (opts?.to) params.set("to", opts.to);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return this.request<{ events: ClubEvent[]; eventsHidden?: boolean }>(`/api/v1/events${qs}`);
  }

  async getCalendarSubscription(): Promise<CalendarSubscriptionInfo> {
    return this.request<CalendarSubscriptionInfo>("/api/v1/members/me/calendar-token");
  }

  async rotateCalendarSubscription(): Promise<CalendarSubscriptionInfo> {
    return this.request<CalendarSubscriptionInfo>("/api/v1/members/me/calendar-token/rotate", {
      method: "POST",
    });
  }

  async registerEvent(
    eventId: string,
    opts?: {
      waiverAccepted?: boolean;
      activityId?: string;
      activityIds?: string[];
      guests?: Array<{ firstName: string; lastName: string; email?: string; activityId?: string; notes?: string }>;
    },
  ) {
    return this.request<{
      ok: boolean;
      requiresPayment?: boolean;
      checkoutUrl?: string;
      registration: { id: string; status: string };
    }>(`/api/v1/events/${eventId}/register`, {
      method: "POST",
      body: JSON.stringify({
        ...(opts?.waiverAccepted ? { waiverAccepted: true } : {}),
        ...(opts?.activityId ? { activityId: opts.activityId } : {}),
        ...(opts?.activityIds && opts.activityIds.length > 0 ? { activityIds: opts.activityIds } : {}),
        ...(opts?.guests && opts.guests.length > 0 ? { guests: opts.guests } : {}),
        successUrl: `${window.location.origin}${window.location.pathname}?registered=${eventId}`,
        cancelUrl: `${window.location.origin}${window.location.pathname}`,
      }),
    });
  }

  async addEventGuests(
    eventId: string,
    guests: Array<{ firstName: string; lastName: string; email?: string; activityId?: string; notes?: string }>,
  ) {
    return this.request<{
      ok: boolean;
      requiresPayment?: boolean;
      checkoutUrl?: string;
    }>(`/api/v1/events/${eventId}/guests`, {
      method: "POST",
      body: JSON.stringify({
        guests,
        successUrl: `${window.location.origin}${window.location.pathname}?registered=${eventId}`,
        cancelUrl: `${window.location.origin}${window.location.pathname}`,
      }),
    });
  }

  async removeEventGuest(eventId: string, registrationId: string) {
    return this.request<{ ok: boolean }>(`/api/v1/events/${eventId}/guests/${registrationId}`, {
      method: "DELETE",
    });
  }

  async registerEventGuest(
    eventId: string,
    payload: {
      firstName: string;
      lastName: string;
      email: string;
      phone?: string;
      activityId?: string;
      waiverAccepted: true;
      notes?: string;
    },
  ) {
    return this.request<{
      ok: boolean;
      alreadyRegistered?: boolean;
      requiresPayment?: boolean;
      checkoutUrl?: string;
      registration: { id: string; status: string };
    }>(`/api/v1/events/${eventId}/register-guest`, {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        successUrl: `${window.location.origin}${window.location.pathname}?registered=${eventId}`,
        cancelUrl: `${window.location.origin}${window.location.pathname}`,
      }),
    });
  }

  async cancelRegistration(eventId: string, opts?: { registrationId?: string; activityId?: string }) {
    const params = new URLSearchParams();
    if (opts?.registrationId) params.set("registrationId", opts.registrationId);
    if (opts?.activityId) params.set("activityId", opts.activityId);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return this.request<{ ok: boolean }>(`/api/v1/events/${eventId}/register${qs}`, {
      method: "DELETE",
    });
  }

  async acceptWaitlistOffer(eventId: string, registrationId?: string) {
    return this.request<{
      ok: boolean;
      requiresPayment?: boolean;
      checkoutUrl?: string;
      registration: { id: string; status: string };
    }>(`/api/v1/events/${eventId}/waitlist/accept`, {
      method: "POST",
      body: JSON.stringify({
        ...(registrationId ? { registrationId } : {}),
        successUrl: `${window.location.origin}${window.location.pathname}?registered=${eventId}`,
        cancelUrl: `${window.location.origin}${window.location.pathname}`,
      }),
    });
  }

  async declineWaitlistOffer(eventId: string, registrationId?: string) {
    return this.request<{ ok: boolean; offeredNextRegistrationId?: string | null }>(
      `/api/v1/events/${eventId}/waitlist/decline`,
      {
        method: "POST",
        body: JSON.stringify(registrationId ? { registrationId } : {}),
      },
    );
  }

  async listMemberTypes(): Promise<MemberType[]> {
    const data = await this.request<{ memberTypes: MemberType[] }>("/api/v1/members/types");
    return data.memberTypes;
  }

  async joinClub(payload: {
    email: string;
    firstName: string;
    lastName: string;
    phone?: string;
    gender?: string;
    memberTypeSlug: string;
    waiverAccepted: true;
    waiverVersion?: string;
    customFields?: Record<string, string>;
  }) {
    return this.request<{ ok: boolean; status: string; checkoutUrl: string | null }>(
      "/api/v1/billing/join",
      {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          successUrl: `${window.location.origin}/members.html?joined=1`,
          cancelUrl: `${window.location.origin}/join.html`,
        }),
      },
    );
  }

  async donate(payload: {
    amountCents: number;
    email: string;
    name?: string;
    note?: string;
  }) {
    return this.request<{ ok: boolean; status: string; checkoutUrl: string }>(
      "/api/v1/billing/donate",
      {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          successUrl: `${window.location.origin}${window.location.pathname}?donated=1`,
          cancelUrl: `${window.location.origin}${window.location.pathname}`,
        }),
      },
    );
  }

  async openBillingPortal(): Promise<string> {
    const data = await this.request<{ url: string }>("/api/v1/billing/portal", {
      method: "POST",
    });
    return data.url;
  }

  async updateProfile(payload: {
    firstName?: string;
    lastName?: string;
    phone?: string | null;
    gender?: string | null;
    directoryOptIn?: boolean;
    emailUnsubscribed?: boolean;
    customFields?: Record<string, string>;
  }) {
    const data = await this.request<{ user: ClubUser }>("/api/v1/members/me", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    this.notifyAuthChange();
    return data.user;
  }

  async listDirectory(q = "") {
    const qs = q ? `?q=${encodeURIComponent(q)}` : "";
    const data = await this.request<{
      members: Array<{ id: string; firstName: string; lastName: string; email: string; role: string }>;
    }>(`/api/v1/members/directory${qs}`);
    return data.members;
  }

  async listAnnouncements(): Promise<AnnouncementItem[]> {
    const data = await this.listAnnouncementsWithMeta();
    return data.announcements;
  }

  async listAnnouncementsWithMeta(): Promise<{
    announcements: AnnouncementItem[];
    announcementsHidden?: boolean;
  }> {
    return this.request<{ announcements: AnnouncementItem[]; announcementsHidden?: boolean }>(
      "/api/v1/comms/announcements",
    );
  }

  async listMailingLists(): Promise<MailingListItem[]> {
    const data = await this.request<{ lists: MailingListItem[] }>("/api/v1/comms/lists");
    return data.lists;
  }

  async toggleMailingList(slug: string, subscribed: boolean) {
    return this.request(`/api/v1/comms/lists/${encodeURIComponent(slug)}`, {
      method: "PATCH",
      body: JSON.stringify({ subscribed }),
    });
  }

  async listClubRoles(): Promise<ClubRoleItem[]> {
    const data = await this.request<{ roles: ClubRoleItem[] }>("/api/v1/roles");
    return data.roles;
  }

  async sendContactMessage(payload: {
    name: string;
    email: string;
    subject: string;
    message: string;
    recipientId?: string;
  }) {
    return this.request<{ ok: boolean; message: string }>("/api/v1/comms/contact", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }
}

export const defaultClient = new ClubRosterClient("");
