import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";

const uuidPk = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const nowMs = (col: string) =>
  integer(col, { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());

export interface EventActivityRow {
  id: string;
  name: string;
  description?: string;
  priceCents: number;
  guestPriceCents?: number | null;
  capacity?: number | null;
  maxWaitlist?: number | null;
  startsAt?: string | null;
  endsAt?: string | null;
  membershipRequired?: boolean | null;
}

export interface EventImageRow {
  mediaId?: string | null;
  url: string;
  alt?: string;
}

export const memberTypes = sqliteTable("member_types", {
  id: uuidPk(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  priceCents: integer("price_cents").notNull().default(0),
  billingInterval: text("billing_interval").notNull().default("year"), // year | month | one_time
  fixedExpiresAt: integer("fixed_expires_at", { mode: "timestamp_ms" }),
  availableFrom: integer("available_from", { mode: "timestamp_ms" }),
  availableUntil: integer("available_until", { mode: "timestamp_ms" }),
  stripePriceId: text("stripe_price_id"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: nowMs("created_at"),
});

export const users = sqliteTable(
  "users",
  {
    id: uuidPk(),
    email: text("email").notNull().unique(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    phone: text("phone"),
    gender: text("gender"), // female | male | non_binary | prefer_not_to_say
    role: text("role").notNull().default("member"), // member | coach | admin
    directoryOptIn: integer("directory_opt_in", { mode: "boolean" }).notNull().default(true),
    emailBounced: integer("email_bounced", { mode: "boolean" }).notNull().default(false),
    emailBounceReason: text("email_bounce_reason"),
    emailUnsubscribed: integer("email_unsubscribed", { mode: "boolean" }).notNull().default(false),
    emailUnsubscribeToken: text("email_unsubscribe_token").unique(),
    customFields: text("custom_fields", { mode: "json" })
      .$type<Record<string, string | number | boolean | null>>()
      .notNull()
      .$defaultFn(() => ({})),
    stripeCustomerId: text("stripe_customer_id"),
    calendarToken: text("calendar_token").unique(),
    lastLoginAt: integer("last_login_at", { mode: "timestamp_ms" }),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    createdAt: nowMs("created_at"),
    updatedAt: nowMs("updated_at"),
  },
  (t) => [
    index("users_role_idx").on(t.role),
    index("users_deleted_at_idx").on(t.deletedAt),
  ],
);

export const memberships = sqliteTable(
  "memberships",
  {
    id: uuidPk(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    memberTypeId: text("member_type_id").references(() => memberTypes.id, {
      onDelete: "set null",
    }),
    status: text("status").notNull().default("pending"), // active | pending | expired | canceled
    startsAt: integer("starts_at", { mode: "timestamp_ms" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }),
    stripeSubscriptionId: text("stripe_subscription_id"),
    updatedAt: nowMs("updated_at"),
  },
  (t) => [index("memberships_status_idx").on(t.status)],
);

export const waiverAcceptances = sqliteTable(
  "waiver_acceptances",
  {
    id: uuidPk(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    waiverVersion: text("waiver_version").notNull(),
    acceptedAt: nowMs("accepted_at"),
    ipAddress: text("ip_address"),
  },
  (t) => [index("waiver_user_idx").on(t.userId)],
);

export const authTokens = sqliteTable(
  "auth_tokens",
  {
    id: uuidPk(),
    email: text("email").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    codeHash: text("code_hash").notNull(),
    redirectTo: text("redirect_to"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("auth_tokens_email_idx").on(t.email)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: uuidPk(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    lastSeenAt: nowMs("last_seen_at"),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const apiKeys = sqliteTable("api_keys", {
  id: uuidPk(),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
  createdAt: nowMs("created_at"),
});

export const events = sqliteTable(
  "events",
  {
    id: uuidPk(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    workoutNotes: text("workout_notes").notNull().default(""),
    category: text("category").notNull().default("swim"),
    location: text("location").notNull(),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }).notNull(),
    capacity: integer("capacity"),
    maxWaitlist: integer("max_waitlist").notNull().default(0),
    visibility: text("visibility").notNull().default("details_members_only"), // public | details_members_only | members_only
    priceCents: integer("price_cents").notNull().default(0),
    guestPriceCents: integer("guest_price_cents"),
    allowMemberGuests: integer("allow_member_guests", { mode: "boolean" }).notNull().default(false),
    maxGuestsPerMember: integer("max_guests_per_member"),
    activities: text("activities", { mode: "json" })
      .$type<EventActivityRow[]>()
      .notNull()
      .$defaultFn(() => []),
    allowMultipleActivities: integer("allow_multiple_activities", { mode: "boolean" })
      .notNull()
      .default(false),
    images: text("images", { mode: "json" })
      .$type<EventImageRow[]>()
      .notNull()
      .$defaultFn(() => []),
    membershipRequired: integer("membership_required", { mode: "boolean" }).notNull().default(true),
    requireEventWaiver: integer("require_event_waiver", { mode: "boolean" }).notNull().default(false),
    guestWaiverText: text("guest_waiver_text"),
    guestWaiverFileName: text("guest_waiver_file_name"),
    guestWaiverFileData: text("guest_waiver_file_data"),
    coachId: text("coach_id").references(() => users.id, { onDelete: "set null" }),
    seriesId: text("series_id"),
    slackPostedAt: integer("slack_posted_at", { mode: "timestamp_ms" }),
    slackAutoPostHoursBefore: integer("slack_auto_post_hours_before"),
    canceledAt: integer("canceled_at", { mode: "timestamp_ms" }),
    cancelReason: text("cancel_reason"),
    createdAt: nowMs("created_at"),
  },
  (t) => [
    index("events_starts_at_idx").on(t.startsAt),
    index("events_series_idx").on(t.seriesId),
  ],
);

export const eventRegistrations = sqliteTable(
  "event_registrations",
  {
    id: uuidPk(),
    eventId: text("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    invitedByUserId: text("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
    guestName: text("guest_name"),
    guestEmail: text("guest_email"),
    activityId: text("activity_id"),
    activityName: text("activity_name"),
    status: text("status").notNull().default("confirmed"), // confirmed | waitlisted | waitlist_offered | pending_payment | canceled | expired
    waitlistOfferToken: text("waitlist_offer_token").unique(),
    waitlistOfferedAt: integer("waitlist_offered_at", { mode: "timestamp_ms" }),
    waitlistOfferExpiresAt: integer("waitlist_offer_expires_at", { mode: "timestamp_ms" }),
    checkedInAt: integer("checked_in_at", { mode: "timestamp_ms" }),
    checkedInBy: text("checked_in_by").references(() => users.id, { onDelete: "set null" }),
    addedByCoachId: text("added_by_coach_id").references(() => users.id, { onDelete: "set null" }),
    guestWaiverSigned: integer("guest_waiver_signed", { mode: "boolean" }).notNull().default(false),
    guestWaiverAcceptedAt: integer("guest_waiver_accepted_at", { mode: "timestamp_ms" }),
    guestWaiverIp: text("guest_waiver_ip"),
    guestWaiverToken: text("guest_waiver_token").unique(),
    paymentStatus: text("payment_status").notNull().default("free"), // free | pending | paid | comped | refunded
    stripeCheckoutSessionId: text("stripe_checkout_session_id"),
    notes: text("notes"),
    createdAt: nowMs("created_at"),
    updatedAt: nowMs("updated_at"),
  },
  (t) => [
    index("event_regs_event_idx").on(t.eventId),
    index("event_regs_user_idx").on(t.userId),
    index("event_regs_invited_by_idx").on(t.invitedByUserId),
  ],
);

export const mailingLists = sqliteTable("mailing_lists", {
  id: uuidPk(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  defaultSubscribed: integer("default_subscribed", { mode: "boolean" }).notNull().default(true),
  createdAt: nowMs("created_at"),
});

export const mailingListSubscriptions = sqliteTable(
  "mailing_list_subscriptions",
  {
    id: uuidPk(),
    mailingListId: text("mailing_list_id")
      .notNull()
      .references(() => mailingLists.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subscribed: integer("subscribed", { mode: "boolean" }).notNull().default(true),
    unsubscribeToken: text("unsubscribe_token").notNull().unique(),
    updatedAt: nowMs("updated_at"),
  },
  (t) => [uniqueIndex("mls_list_user_uidx").on(t.mailingListId, t.userId)],
);

export const announcements = sqliteTable(
  "announcements",
  {
    id: uuidPk(),
    subject: text("subject").notNull(),
    bodyMarkdown: text("body_markdown").notNull(),
    bodyHtml: text("body_html").notNull(),
    audienceType: text("audience_type").notNull().default("all_active"),
    status: text("status").notNull().default("sent"), // draft | scheduled | sent
    scheduledFor: integer("scheduled_for", { mode: "timestamp_ms" }),
    mailingListId: text("mailing_list_id").references(() => mailingLists.id, {
      onDelete: "set null",
    }),
    eventId: text("event_id").references(() => events.id, { onDelete: "set null" }),
    eventActivityId: text("event_activity_id"),
    memberTypeSlug: text("member_type_slug"),
    clubRoleSlug: text("club_role_slug"),
    expiringWithinDays: integer("expiring_within_days"),
    isPublicArchive: integer("is_public_archive", { mode: "boolean" }).notNull().default(true),
    includeUnsubscribed: integer("include_unsubscribed", { mode: "boolean" }).notNull().default(false),
    sentBy: text("sent_by").references(() => users.id, { onDelete: "set null" }),
    recipientCount: integer("recipient_count").notNull().default(0),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("announcements_sent_at_idx").on(t.sentAt)],
);

export const emailDeliveries = sqliteTable(
  "email_deliveries",
  {
    id: uuidPk(),
    announcementId: text("announcement_id").references(() => announcements.id, {
      onDelete: "cascade",
    }),
    recipientEmail: text("recipient_email").notNull(),
    subject: text("subject").notNull(),
    status: text("status").notNull().default("queued"), // queued | sent | bounced | failed
    providerMessageId: text("provider_message_id"),
    error: text("error"),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("email_deliveries_ann_idx").on(t.announcementId)],
);

export const transactions = sqliteTable(
  "transactions",
  {
    id: uuidPk(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    eventId: text("event_id").references(() => events.id, { onDelete: "set null" }),
    type: text("type").notNull(), // membership | event | refund
    amountCents: integer("amount_cents").notNull(),
    currency: text("currency").notNull().default("usd"),
    status: text("status").notNull().default("pending"), // pending | succeeded | failed | refunded
    stripeSessionId: text("stripe_session_id"),
    stripePaymentIntentId: text("stripe_payment_intent_id"),
    description: text("description").notNull().default(""),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("transactions_user_idx").on(t.userId)],
);

export const auditLogs = sqliteTable(
  "audit_logs",
  {
    id: uuidPk(),
    actorUserId: text("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: text("metadata", { mode: "json" })
      .$type<Record<string, unknown>>()
      .notNull()
      .$defaultFn(() => ({})),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("audit_logs_created_idx").on(t.createdAt)],
);

export const clubSettings = sqliteTable("club_settings", {
  key: text("key").primaryKey(),
  value: text("value", { mode: "json" })
    .$type<Record<string, unknown>>()
    .notNull()
    .$defaultFn(() => ({})),
  updatedAt: nowMs("updated_at"),
});

export const devEmails = sqliteTable(
  "dev_emails",
  {
    id: uuidPk(),
    toAddress: text("to_address").notNull(),
    subject: text("subject").notNull(),
    html: text("html").notNull(),
    text: text("text").notNull(),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("dev_emails_created_idx").on(t.createdAt)],
);

export const passkeyCredentials = sqliteTable(
  "passkey_credentials",
  {
    id: uuidPk(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull().default(0),
    deviceType: text("device_type").notNull().default("singleDevice"),
    backedUp: integer("backed_up", { mode: "boolean" }).notNull().default(false),
    transports: text("transports", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .$defaultFn(() => []),
    deviceName: text("device_name").notNull().default("Passkey"),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("passkey_creds_user_idx").on(t.userId)],
);

export const webauthnChallenges = sqliteTable(
  "webauthn_challenges",
  {
    id: uuidPk(),
    challenge: text("challenge").notNull().unique(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(), // registration | authentication
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("webauthn_challenges_exp_idx").on(t.expiresAt)],
);

export const clubRoles = sqliteTable(
  "club_roles",
  {
    id: uuidPk(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    sortOrder: integer("sort_order").notNull().default(0),
    isPublic: integer("is_public", { mode: "boolean" }).notNull().default(true),
    showInContact: integer("show_in_contact", { mode: "boolean" }).notNull().default(true),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("club_roles_sort_idx").on(t.sortOrder)],
);

export const clubRoleAssignments = sqliteTable(
  "club_role_assignments",
  {
    id: uuidPk(),
    roleId: text("role_id")
      .notNull()
      .references(() => clubRoles.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: nowMs("created_at"),
  },
  (t) => [
    uniqueIndex("club_role_assign_uidx").on(t.roleId, t.userId),
    index("club_role_assign_user_idx").on(t.userId),
  ],
);

export const oauthClients = sqliteTable("oauth_clients", {
  clientId: text("client_id").primaryKey(),
  clientName: text("client_name").notNull(),
  redirectUris: text("redirect_uris", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .$defaultFn(() => []),
  grantTypes: text("grant_types", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .$defaultFn(() => ["authorization_code", "refresh_token"]),
  responseTypes: text("response_types", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .$defaultFn(() => ["code"]),
  tokenEndpointAuthMethod: text("token_endpoint_auth_method").notNull().default("none"),
  scope: text("scope").notNull().default("mcp:tools"),
  createdAt: nowMs("created_at"),
});

export const oauthAuthCodes = sqliteTable(
  "oauth_auth_codes",
  {
    codeHash: text("code_hash").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    redirectUri: text("redirect_uri").notNull(),
    scope: text("scope").notNull().default("mcp:tools"),
    resource: text("resource"),
    codeChallenge: text("code_challenge").notNull(),
    codeChallengeMethod: text("code_challenge_method").notNull().default("S256"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    consumedAt: integer("consumed_at", { mode: "timestamp_ms" }),
    createdAt: nowMs("created_at"),
  },
  (t) => [index("oauth_auth_codes_exp_idx").on(t.expiresAt)],
);

export const oauthRefreshTokens = sqliteTable(
  "oauth_refresh_tokens",
  {
    id: uuidPk(),
    tokenHash: text("token_hash").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope").notNull().default("mcp:tools"),
    resource: text("resource"),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    createdAt: nowMs("created_at"),
  },
  (t) => [
    index("oauth_refresh_tokens_user_idx").on(t.userId),
    index("oauth_refresh_tokens_client_idx").on(t.clientId),
  ],
);

export const renewalReminderLogs = sqliteTable(
  "renewal_reminder_logs",
  {
    id: uuidPk(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    milestone: text("milestone").notNull(), // e.g. before_30d, before_7d, after_1d
    sentAt: nowMs("sent_at"),
  },
  (t) => [uniqueIndex("renewal_reminder_uidx").on(t.userId, t.expiresAt, t.milestone)],
);

export const mediaAssets = sqliteTable(
  "media_assets",
  {
    id: uuidPk(),
    storageKey: text("storage_key").notNull().unique(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    width: integer("width"),
    height: integer("height"),
    alt: text("alt").notNull().default(""),
    tag: text("tag").notNull().default("general"), // events | emails | general
    uploadedBy: text("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: nowMs("created_at"),
  },
  (t) => [
    index("media_assets_tag_idx").on(t.tag),
    index("media_assets_created_idx").on(t.createdAt),
  ],
);
