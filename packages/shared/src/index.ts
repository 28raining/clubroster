import { z } from "zod";

export const UserRoleSchema = z.enum(["member", "coach", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const GenderSchema = z.enum(["female", "male", "non_binary", "prefer_not_to_say"]);
export type Gender = z.infer<typeof GenderSchema>;

export function coerceOptionalGender(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if (s === "") return null;
    if (s === "f" || s === "female" || s === "woman") return "female";
    if (s === "m" || s === "male" || s === "man") return "male";
    if (s === "nb" || s === "non_binary" || s === "nonbinary" || s === "other") return "non_binary";
    if (s === "prefer_not_to_say" || s === "unknown" || s === "unspecified" || s === "decline") {
      return "prefer_not_to_say";
    }
  }
  return val;
}

export const MembershipStatusSchema = z.enum(["active", "pending", "expired", "canceled"]);
export type MembershipStatus = z.infer<typeof MembershipStatusSchema>;

export const RegistrationStatusSchema = z.enum([
  "confirmed",
  "waitlisted",
  "waitlist_offered",
  "pending_payment",
  "canceled",
  "expired",
]);
export type RegistrationStatus = z.infer<typeof RegistrationStatusSchema>;

export const EventVisibilitySchema = z.enum([
  "public",
  "details_members_only",
  "members_only",
]);
export type EventVisibility = z.infer<typeof EventVisibilitySchema>;

export const EventCategorySchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_-]{0,31}$/, "Category must be 1-32 lowercase letters, numbers, hyphens, or underscores");
export type EventCategory = z.infer<typeof EventCategorySchema>;

export const EventCategoryConfigSchema = z.object({
  slug: EventCategorySchema,
  label: z.string().trim().min(1).max(40),
  color: z.string().trim().max(32).optional(),
});
export type EventCategoryConfig = z.infer<typeof EventCategoryConfigSchema>;

export const CustomProfileFieldTypeSchema = z.enum(["text", "select", "tel", "email", "date"]);
export type CustomProfileFieldType = z.infer<typeof CustomProfileFieldTypeSchema>;

export const CustomProfileFieldSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,40}$/, "Field key must be alphanumeric/underscore/hyphen"),
  label: z.string().trim().min(1).max(80),
  type: CustomProfileFieldTypeSchema.optional(),
  options: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  placeholder: z.string().trim().max(120).optional(),
  required: z.boolean().optional(),
});
export type CustomProfileField = z.infer<typeof CustomProfileFieldSchema>;

export const MediaTagSchema = z.enum(["events", "emails", "general"]);
export type MediaTag = z.infer<typeof MediaTagSchema>;

export const EventImageSchema = z.object({
  mediaId: z.string().trim().min(1).max(120).nullable().optional(),
  url: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine(
      (u) => u.startsWith("/api/v1/media/") || u.startsWith("https://") || u.startsWith("http://"),
      "Image URL must be a ClubRoster media URL (/api/v1/media/...) or valid http(s) URL",
    ),
  alt: z.string().trim().max(240).optional(),
});
export type EventImage = z.infer<typeof EventImageSchema>;

export const UploadMediaSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "image/gif"]),
  dataBase64: z.string().min(1).max(4_500_000),
  alt: z.string().trim().max(240).default(""),
  tag: MediaTagSchema.default("general"),
  width: z.number().int().min(1).max(12000).nullable().optional(),
  height: z.number().int().min(1).max(12000).nullable().optional(),
});

export const UpdateMediaSchema = z.object({
  alt: z.string().trim().max(240).optional(),
  tag: MediaTagSchema.optional(),
});

export const EventActivitySchema = z.object({
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, "Activity ID must be lowercase alphanumeric, hyphen, or underscore"),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(300).optional(),
  priceCents: z.number().int().min(0).max(500000).default(0),
  guestPriceCents: z.number().int().min(0).max(500000).nullable().optional(),
  capacity: z.number().int().min(1).max(2000).nullable().optional(),
  maxWaitlist: z.number().int().min(0).max(500).nullable().optional(),
  startsAt: z.string().datetime().nullable().optional(),
  endsAt: z.string().datetime().nullable().optional(),
  membershipRequired: z.boolean().nullable().optional(),
});
export type EventActivity = z.infer<typeof EventActivitySchema>;

export const ContactRecipientSchema = z.object({
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{1,40}$/),
  label: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email(),
});
export type ContactRecipient = z.infer<typeof ContactRecipientSchema>;

export const SlackWebhookTargetSchema = z.object({
  id: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_-]{1,40}$/),
  label: z.string().trim().min(1).max(80),
  webhookUrl: z
    .string()
    .trim()
    .url()
    .refine(
      (u) =>
        u.startsWith("https://hooks.slack.com/") ||
        u.startsWith("https://hooks.slack-gov.com/"),
      "Must be a valid Slack Incoming Webhook URL (https://hooks.slack.com/...)",
    ),
  categories: z.array(EventCategorySchema).max(20).default([]),
});
export type SlackWebhookTarget = z.infer<typeof SlackWebhookTargetSchema>;

export const BillingIntervalSchema = z.enum(["year", "month", "one_time"]);
export type BillingInterval = z.infer<typeof BillingIntervalSchema>;

export const CreateMemberTypeSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, "Slug must be lowercase alphanumeric/hyphen/underscore"),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).default(""),
  priceCents: z.number().int().min(0).max(5000000).default(0),
  billingInterval: BillingIntervalSchema.default("year"),
  fixedExpiresAt: z.string().datetime().nullable().optional(),
  availableFrom: z.string().datetime().nullable().optional(),
  availableUntil: z.string().datetime().nullable().optional(),
  stripePriceId: z.string().trim().max(120).nullable().optional(),
  active: z.boolean().default(true),
});

export const UpdateMemberTypeSchema = CreateMemberTypeSchema.partial().omit({ slug: true });

export const CreateMailingListSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, "Slug must be lowercase alphanumeric/hyphen/underscore"),
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500).default(""),
  defaultSubscribed: z.boolean().default(true),
});

export const UpdateMailingListSchema = CreateMailingListSchema.partial().omit({ slug: true });

export const CreateClubRoleSchema = z.object({
  title: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "Alias must start with a letter or number and contain only lowercase letters, numbers, dots, hyphens, or underscores")
    .optional(),
  description: z.string().max(500).default(""),
  sortOrder: z.number().int().min(0).max(9999).default(0),
  isPublic: z.boolean().default(true),
  showInContact: z.boolean().default(true),
  userIds: z.array(z.string().min(1)).max(50).optional(),
});

export const UpdateClubRoleSchema = z.object({
  title: z.string().trim().min(2).max(100).optional(),
  description: z.string().max(500).optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  isPublic: z.boolean().optional(),
  showInContact: z.boolean().optional(),
  userIds: z.array(z.string().min(1)).max(50).optional(),
});

export const MagicLinkRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  redirectTo: z.string().optional(),
});

export const VerifyCodeRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  code: z.string().trim().regex(/^\d{6}$/, "Must be a 6-digit code"),
  issueBearerToken: z.boolean().optional(),
});

export const CustomFieldsSchema = z.record(z.union([z.string(), z.number(), z.boolean(), z.null()]));

export const UpdateProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  gender: z.preprocess(coerceOptionalGender, GenderSchema.nullable()).optional(),
  directoryOptIn: z.boolean().optional(),
  emailUnsubscribed: z.boolean().optional(),
  customFields: CustomFieldsSchema.optional(),
});

function coerceOptionalBoolean(val: unknown): unknown {
  if (val === undefined || val === null || val === "") return undefined;
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  if (typeof val === "string") {
    const s = val.trim().toLowerCase();
    if (s === "true" || s === "1" || s === "yes") return true;
    if (s === "false" || s === "0" || s === "no") return false;
  }
  return val;
}

function coerceOptionalNullableDatetime(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (trimmed === "") return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return `${trimmed}T23:59:59.000Z`;
    }
    return trimmed;
  }
  return val;
}

function coerceOptionalCustomFields(val: unknown): unknown {
  if (val === undefined || val === null || val === "") return undefined;
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return undefined;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return val;
    }
  }
  return val;
}

function coerceOptionalClubRoles(val: unknown): unknown {
  if (val === undefined || val === null) return undefined;
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        if (typeof item === "string") return item.trim().toLowerCase();
        if (item && typeof item === "object" && "slug" in item) {
          return String((item as { slug?: unknown }).slug ?? "").trim().toLowerCase();
        }
        return "";
      })
      .filter(Boolean);
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return coerceOptionalClubRoles(parsed);
      } catch {
        // fall through to delimiter split
      }
    }
    return trimmed
      .split(/[,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }
  return val;
}

export function normalizeAdminUpsertMemberInput(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  const out: Record<string, unknown> = { ...r };

  if (out.firstName === undefined && r.first_name !== undefined) out.firstName = r.first_name;
  if (out.lastName === undefined && r.last_name !== undefined) out.lastName = r.last_name;
  if (out.status === undefined && r.membership_status !== undefined) out.status = r.membership_status;
  if (out.memberTypeSlug === undefined && r.member_type_slug !== undefined) {
    out.memberTypeSlug = r.member_type_slug;
  }
  if (out.startsAt === undefined && r.starts_at !== undefined) out.startsAt = r.starts_at;
  if (out.expiresAt === undefined && r.expires_at !== undefined) out.expiresAt = r.expires_at;
  if (out.directoryOptIn === undefined && r.directory_opt_in !== undefined) {
    out.directoryOptIn = r.directory_opt_in;
  }
  if (out.emailBounced === undefined && r.email_bounced !== undefined) {
    out.emailBounced = r.email_bounced;
  }
  if (out.emailUnsubscribed === undefined && r.email_unsubscribed !== undefined) {
    out.emailUnsubscribed = r.email_unsubscribed;
  }
  if (out.lastLoginAt === undefined) {
    if (r.last_login_at !== undefined) out.lastLoginAt = r.last_login_at;
    else if (r.last_login_datetime !== undefined) out.lastLoginAt = r.last_login_datetime;
  }
  if (out.customFields === undefined) {
    if (r.custom_fields !== undefined) out.customFields = r.custom_fields;
    else if (r.custom_fields_json !== undefined) out.customFields = r.custom_fields_json;
  }
  if (out.clubRoles === undefined && r.club_roles !== undefined) out.clubRoles = r.club_roles;
  if (out.waiverAcceptedAt === undefined && r.waiver_accepted_at !== undefined) {
    out.waiverAcceptedAt = r.waiver_accepted_at;
  }
  if (out.waiverVersion === undefined && r.waiver_version !== undefined) {
    out.waiverVersion = r.waiver_version;
  }

  // Empty-string coercions so exported CSV rows round-trip seamlessly
  if (typeof out.phone === "string" && out.phone.trim() === "") out.phone = null;
  if (typeof out.memberTypeSlug === "string" && out.memberTypeSlug.trim() === "") {
    out.memberTypeSlug = undefined;
  }
  if (typeof out.waiverVersion === "string" && out.waiverVersion.trim() === "") {
    out.waiverVersion = undefined;
  }
  if (typeof out.role === "string" && out.role.trim() === "") out.role = undefined;
  if (typeof out.status === "string" && out.status.trim() === "") out.status = undefined;

  if (out.startsAt !== undefined) {
    out.startsAt = coerceOptionalNullableDatetime(out.startsAt);
  }
  if (out.expiresAt !== undefined) {
    out.expiresAt = coerceOptionalNullableDatetime(out.expiresAt);
  }
  if (out.waiverAcceptedAt !== undefined) {
    out.waiverAcceptedAt = coerceOptionalNullableDatetime(out.waiverAcceptedAt);
  }
  if (out.lastLoginAt !== undefined) {
    out.lastLoginAt = coerceOptionalNullableDatetime(out.lastLoginAt);
  }
  if (out.gender !== undefined) {
    out.gender = coerceOptionalGender(out.gender);
  }
  if (out.directoryOptIn !== undefined) {
    out.directoryOptIn = coerceOptionalBoolean(out.directoryOptIn);
  }
  if (out.emailBounced !== undefined) {
    out.emailBounced = coerceOptionalBoolean(out.emailBounced);
  }
  if (out.emailUnsubscribed !== undefined) {
    out.emailUnsubscribed = coerceOptionalBoolean(out.emailUnsubscribed);
  }
  if (out.customFields !== undefined) {
    out.customFields = coerceOptionalCustomFields(out.customFields);
  }
  if (out.clubRoles !== undefined) {
    out.clubRoles = coerceOptionalClubRoles(out.clubRoles);
  }

  return out;
}

export const AdminUpsertMemberBaseSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(40).nullable().optional(),
  gender: z.preprocess(coerceOptionalGender, GenderSchema.nullable()).optional(),
  role: UserRoleSchema.default("member"),
  status: MembershipStatusSchema.default("active"),
  memberTypeSlug: z.string().trim().min(1).optional(),
  startsAt: z.string().datetime().nullable().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  lastLoginAt: z.string().datetime().nullable().optional(),
  directoryOptIn: z.boolean().optional(),
  emailBounced: z.boolean().optional(),
  emailUnsubscribed: z.boolean().optional(),
  customFields: CustomFieldsSchema.optional(),
  clubRoles: z.array(z.string().trim().toLowerCase().min(1).max(48)).max(20).optional(),
  waiverAcceptedAt: z.string().datetime().nullable().optional(),
  waiverVersion: z.string().max(40).optional(),
});

export const AdminUpsertMemberSchema = z.preprocess(
  normalizeAdminUpsertMemberInput,
  AdminUpsertMemberBaseSchema,
);

export const AdminBulkUpsertMembersBaseSchema = z.object({
  members: z.array(AdminUpsertMemberBaseSchema).min(1).max(500),
  restoreDeleted: z
    .boolean()
    .default(true)
    .describe("When true (default), upserting an email belonging to a soft-deleted member automatically restores them. Set false to skip soft-deleted emails."),
});

export const AdminBulkUpsertMembersSchema = z.preprocess(
  (raw) => (Array.isArray(raw) ? { members: raw } : raw),
  z.object({
    members: z.array(z.unknown()).min(1).max(500),
    restoreDeleted: z.boolean().default(true),
  }),
);

export const AdminSoftDeleteMembersSchema = z
  .object({
    userIds: z.array(z.string().trim().min(1).max(120)).max(500).optional(),
    emails: z.array(z.string().trim().toLowerCase().email()).max(500).optional(),
  })
  .refine((v) => (v.userIds?.length ?? 0) + (v.emails?.length ?? 0) > 0, {
    message: "Provide at least one userId or email",
  });

export const AdminRestoreMembersSchema = AdminSoftDeleteMembersSchema;

export const AdminPatchMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email().optional(),
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  phone: z
    .preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(40).nullable())
    .optional(),
  gender: z.preprocess(coerceOptionalGender, GenderSchema.nullable()).optional(),
  role: UserRoleSchema.optional(),
  status: MembershipStatusSchema.optional(),
  memberTypeSlug: z
    .preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().min(1).nullable())
    .optional(),
  startsAt: z.preprocess(coerceOptionalNullableDatetime, z.string().datetime().nullable()).optional(),
  expiresAt: z.preprocess(coerceOptionalNullableDatetime, z.string().datetime().nullable()).optional(),
  directoryOptIn: z.boolean().optional(),
  emailBounced: z.boolean().optional(),
  emailUnsubscribed: z.boolean().optional(),
  customFields: CustomFieldsSchema.optional(),
  clubRoles: z.array(z.string().trim().toLowerCase().min(1).max(48)).max(20).optional(),
});

export const AcceptWaiverSchema = z.object({
  waiverVersion: z.string().trim().min(1).max(40).default("2026-v1"),
});

export const EventRecurrenceSchema = z.object({
  frequency: z.enum(["weekly", "biweekly", "monthly"]),
  count: z.number().int().min(2).max(52),
});

export const CreateEventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().max(4000).default(""),
  workoutNotes: z.string().max(8000).default(""),
  category: EventCategorySchema.default("swim"),
  location: z.string().trim().min(1).max(200),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  capacity: z.number().int().min(1).max(2000).nullable().optional(),
  maxWaitlist: z.number().int().min(0).max(500).default(0),
  visibility: EventVisibilitySchema.optional(),
  priceCents: z.number().int().min(0).max(500000).default(0),
  guestPriceCents: z.number().int().min(0).max(500000).nullable().optional(),
  allowMemberGuests: z.boolean().default(false),
  maxGuestsPerMember: z.number().int().min(1).max(20).nullable().optional(),
  activities: z.array(EventActivitySchema).max(20).default([]),
  allowMultipleActivities: z.boolean().default(false),
  images: z.array(EventImageSchema).max(10).default([]),
  membershipRequired: z.boolean().default(true),
  requireEventWaiver: z.boolean().default(false),
  guestWaiverText: z.string().max(20000).nullable().optional(),
  guestWaiverFileName: z.string().trim().max(200).nullable().optional(),
  guestWaiverFileData: z.string().max(2_200_000).nullable().optional(),
  coachId: z.string().trim().min(1).max(120).nullable().optional(),
  recurrence: EventRecurrenceSchema.optional(),
  postToSlack: z.boolean().optional(),
  slackTargetId: z.string().trim().max(40).optional(),
  slackAutoPostHoursBefore: z.number().int().min(1).max(168).nullable().optional(),
});

export const UpdateEventSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().max(4000).optional(),
  workoutNotes: z.string().max(8000).optional(),
  category: EventCategorySchema.optional(),
  location: z.string().trim().min(1).max(200).optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  capacity: z.number().int().min(1).max(2000).nullable().optional(),
  maxWaitlist: z.number().int().min(0).max(500).optional(),
  visibility: EventVisibilitySchema.optional(),
  priceCents: z.number().int().min(0).max(500000).optional(),
  guestPriceCents: z.number().int().min(0).max(500000).nullable().optional(),
  allowMemberGuests: z.boolean().optional(),
  maxGuestsPerMember: z.number().int().min(1).max(20).nullable().optional(),
  activities: z.array(EventActivitySchema).max(20).optional(),
  allowMultipleActivities: z.boolean().optional(),
  images: z.array(EventImageSchema).max(10).optional(),
  membershipRequired: z.boolean().optional(),
  requireEventWaiver: z.boolean().optional(),
  guestWaiverText: z.string().max(20000).nullable().optional(),
  guestWaiverFileName: z.string().trim().max(200).nullable().optional(),
  guestWaiverFileData: z.string().max(2_200_000).nullable().optional(),
  coachId: z.string().trim().min(1).max(120).nullable().optional(),
  postToSlack: z.boolean().optional(),
  slackTargetId: z.string().trim().max(40).optional(),
  slackAutoPostHoursBefore: z.number().int().min(1).max(168).nullable().optional(),
  scope: z.enum(["single", "series"]).optional(),
});

export const PostEventToSlackSchema = z.object({
  slackTargetId: z.string().trim().max(40).optional(),
});

export const CancelEventSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  scope: z.enum(["single", "series"]).default("single"),
  notifyEmail: z.boolean().default(true),
  notifySlack: z.boolean().default(false),
  slackTargetId: z.string().trim().max(40).optional(),
  refundPaid: z.boolean().default(false),
});

export const DeleteEventSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  scope: z.enum(["single", "series"]).default("single"),
  notifyEmail: z.boolean().default(false),
  notifySlack: z.boolean().default(false),
  slackTargetId: z.string().trim().max(40).optional(),
  refundPaid: z.boolean().default(false),
});

export const MemberGuestInputSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .optional()
    .or(z.literal("").transform(() => undefined)),
  activityId: z.string().trim().toLowerCase().max(48).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const AddEventGuestsSchema = z.object({
  guests: z.array(MemberGuestInputSchema).min(1).max(20),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
});

export const GuestEventRegistrationSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email(),
  phone: z.string().trim().max(40).optional(),
  waiverAccepted: z.literal(true),
  activityId: z.string().trim().toLowerCase().max(48).optional(),
  notes: z.string().trim().max(300).optional(),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
});

export const CoachWalkupSchema = z
  .object({
    userId: z.string().trim().min(1).max(120).optional(),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email()
      .optional()
      .or(z.literal("").transform(() => undefined)),
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    guestWaiverSigned: z.boolean().default(false),
    compPayment: z.boolean().default(true),
    notes: z.string().max(300).optional(),
  })
  .refine((v) => Boolean(v.userId) || Boolean(v.firstName && v.lastName), {
    message: "Provide either userId or guest (firstName and lastName)",
  });

export const ContactFormSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email(),
  subject: z.string().trim().min(2).max(200),
  message: z.string().trim().min(5).max(5000),
  recipientId: z.string().trim().toLowerCase().max(40).optional(),
});

export const DonateCheckoutSchema = z.object({
  amountCents: z.number().int().min(100).max(10000000),
  email: z.string().trim().toLowerCase().email(),
  name: z.string().trim().min(1).max(120).optional(),
  note: z.string().trim().max(500).optional(),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
});

export const JoinCheckoutSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(40).optional(),
  gender: z.preprocess(coerceOptionalGender, GenderSchema.nullable()).optional(),
  memberTypeSlug: z.string().trim().min(1),
  waiverAccepted: z.literal(true),
  waiverVersion: z.string().trim().min(1).default("2026-v1"),
  promoCode: z.string().trim().max(60).optional(),
  customFields: CustomFieldsSchema.optional(),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
});

export const AnnouncementAudienceSchema = z.enum([
  "all_active",
  "expired",
  "expiring_soon",
  "member_tier",
  "club_role",
  "mailing_list",
  "event_attendees",
]);

export const CreateAnnouncementSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  bodyMarkdown: z.string().trim().min(1).max(50000),
  bodyHtml: z.string().max(100000).optional(),
  audienceType: AnnouncementAudienceSchema.default("all_active"),
  mailingListSlug: z.string().trim().optional(),
  eventId: z.string().trim().min(1).max(120).optional(),
  eventActivityId: z.string().trim().toLowerCase().max(48).nullable().optional(),
  memberTypeSlug: z.string().trim().min(1).max(80).optional(),
  clubRoleSlug: z.string().trim().min(1).max(80).optional(),
  expiringWithinDays: z.number().int().min(1).max(365).optional(),
  isPublicArchive: z.boolean().default(true),
  includeUnsubscribed: z.boolean().default(false),
  sendNow: z.boolean().default(true),
  scheduledFor: z.string().datetime().nullable().optional(),
});

export const UpdateAnnouncementSchema = CreateAnnouncementSchema.partial();

export const TestAnnouncementEmailSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  bodyMarkdown: z.string().trim().min(1).max(50000),
  bodyHtml: z.string().max(100000).optional(),
});

export const BounceWebhookSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  reason: z.string().max(500).default("hard_bounce"),
});

const OptionalHttpsUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === "" || v.startsWith("https://"), "Must be an https:// URL")
  .default("");

const HexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Must be a 6-digit hex color like #0f172a");

export const EmailThemeSchema = z.object({
  logoUrl: OptionalHttpsUrlSchema,
  logoHeightPx: z.number().int().min(20).max(120).default(44),
  headerBgColor: HexColorSchema.default("#0f172a"),
  headerTextColor: HexColorSchema.default("#ffffff"),
  accentColor: HexColorSchema.default("#0284c7"),
  footerNote: z.string().trim().max(300).default(""),
});
export type EmailTheme = z.infer<typeof EmailThemeSchema>;

export const RenewalRemindersSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  daysBefore: z.array(z.number().int().min(1).max(180)).max(5).default([30, 7]),
  sendPostExpiry: z.boolean().default(true),
});
export type RenewalRemindersSettings = z.infer<typeof RenewalRemindersSettingsSchema>;

export const MemberCommunityLinksSchema = z.object({
  slackEnabled: z.boolean().default(false),
  slackInviteUrl: OptionalHttpsUrlSchema,
  stravaEnabled: z.boolean().default(false),
  stravaClubUrl: OptionalHttpsUrlSchema,
});
export type MemberCommunityLinks = z.infer<typeof MemberCommunityLinksSchema>;

export const ClubPrivacySettingsSchema = z.object({
  publicShowEventsList: z.boolean().default(true),
  publicShowEventTime: z.boolean().default(false),
  publicShowEventLocation: z.boolean().default(false),
  publicShowEventDescription: z.boolean().default(true),
  publicShowEventRoster: z.boolean().default(false),
  publicShowAnnouncementTitles: z.boolean().default(true),
  publicShowAnnouncementBodies: z.boolean().default(false),
});
export type ClubPrivacySettings = z.infer<typeof ClubPrivacySettingsSchema>;

export const PageVisibilityRuleSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((p) => p.startsWith("/"), "Path must start with /"),
  access: z.enum(["public", "signed_in", "active_member"]),
});
export type PageVisibilityRule = z.infer<typeof PageVisibilityRuleSchema>;

export const ClubSettingsSchema = z.object({
  enableCoachCheckin: z.boolean(),
  eventCategories: z.array(EventCategoryConfigSchema).min(1).max(20),
  waiverVersion: z.string().trim().min(1).max(40),
  waiverText: z.string().trim().min(1).max(10000),
  customProfileFields: z.array(CustomProfileFieldSchema).max(30),
  contactRecipients: z.array(ContactRecipientSchema).max(30),
  slackWebhooks: z.array(SlackWebhookTargetSchema).max(20),
  memberCommunityLinks: MemberCommunityLinksSchema,
  emailTheme: EmailThemeSchema,
  renewalReminders: RenewalRemindersSettingsSchema,
  donationsEnabled: z.boolean(),
  donationSuggestedAmountsCents: z.array(z.number().int().min(100).max(10000000)).min(1).max(8),
  donationNote: z.string().max(500),
  privacy: ClubPrivacySettingsSchema,
  pageVisibilityRules: z.array(PageVisibilityRuleSchema).max(50),
  monthlyEmailLimit: z.number().int().min(100).max(10000000).default(3000),
});
export type ClubSettings = z.infer<typeof ClubSettingsSchema>;

export interface PublicMemberCommunityLinks {
  slackInviteUrl: string | null;
  stravaClubUrl: string | null;
}

export interface PublicClubSettings
  extends Omit<
    ClubSettings,
    | "contactRecipients"
    | "slackWebhooks"
    | "memberCommunityLinks"
    | "emailTheme"
    | "renewalReminders"
    | "monthlyEmailLimit"
  > {
  contactRecipients: Array<{ id: string; label: string }>;
  memberCommunityLinks?: PublicMemberCommunityLinks;
}
