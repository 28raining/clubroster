import { z } from "zod";

export const UserRoleSchema = z.enum(["member", "coach", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const MembershipStatusSchema = z.enum(["active", "pending", "expired", "canceled"]);
export type MembershipStatus = z.infer<typeof MembershipStatusSchema>;

export const RegistrationStatusSchema = z.enum([
  "confirmed",
  "waitlisted",
  "pending_payment",
  "canceled",
]);
export type RegistrationStatus = z.infer<typeof RegistrationStatusSchema>;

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

export const CustomProfileFieldSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,40}$/, "Field key must be alphanumeric/underscore/hyphen"),
  label: z.string().trim().min(1).max(80),
  placeholder: z.string().trim().max(120).optional(),
  required: z.boolean().optional(),
});
export type CustomProfileField = z.infer<typeof CustomProfileFieldSchema>;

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
    .regex(/^[a-z0-9][a-z0-9_-]{0,47}$/, "Slug must be lowercase alphanumeric/hyphen/underscore")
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

export const CreateApiKeySchema = z.object({
  name: z.string().trim().min(2).max(100),
});

export const CustomFieldsSchema = z.record(z.union([z.string(), z.number(), z.boolean(), z.null()]));

export const UpdateProfileSchema = z.object({
  firstName: z.string().trim().min(1).max(80).optional(),
  lastName: z.string().trim().min(1).max(80).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  directoryOptIn: z.boolean().optional(),
  customFields: CustomFieldsSchema.optional(),
});

export const AdminUpsertMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(40).nullable().optional(),
  role: UserRoleSchema.default("member"),
  status: MembershipStatusSchema.default("active"),
  memberTypeSlug: z.string().trim().min(1).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  directoryOptIn: z.boolean().optional(),
  customFields: CustomFieldsSchema.optional(),
  waiverAcceptedAt: z.string().datetime().nullable().optional(),
  waiverVersion: z.string().max(40).optional(),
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
  priceCents: z.number().int().min(0).max(500000).default(0),
  membershipRequired: z.boolean().default(true),
  coachId: z.string().uuid().nullable().optional(),
  recurrence: EventRecurrenceSchema.optional(),
  postToSlack: z.boolean().optional(),
  slackTargetId: z.string().trim().max(40).optional(),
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
  priceCents: z.number().int().min(0).max(500000).optional(),
  membershipRequired: z.boolean().optional(),
  coachId: z.string().uuid().nullable().optional(),
  postToSlack: z.boolean().optional(),
  slackTargetId: z.string().trim().max(40).optional(),
});

export const PostEventToSlackSchema = z.object({
  slackTargetId: z.string().trim().max(40).optional(),
});

export const CoachWalkupSchema = z
  .object({
    userId: z.string().uuid().optional(),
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
  "mailing_list",
  "event_attendees",
]);

export const CreateAnnouncementSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  bodyMarkdown: z.string().trim().min(1).max(50000),
  bodyHtml: z.string().max(100000).optional(),
  audienceType: AnnouncementAudienceSchema.default("all_active"),
  mailingListSlug: z.string().trim().optional(),
  eventId: z.string().uuid().optional(),
  isPublicArchive: z.boolean().default(true),
  sendNow: z.boolean().default(true),
});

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
  customProfileFields: z.array(CustomProfileFieldSchema).max(12),
  contactRecipients: z.array(ContactRecipientSchema).max(30),
  slackWebhooks: z.array(SlackWebhookTargetSchema).max(20),
  memberCommunityLinks: MemberCommunityLinksSchema,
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
    "contactRecipients" | "slackWebhooks" | "memberCommunityLinks" | "monthlyEmailLimit"
  > {
  contactRecipients: Array<{ id: string; label: string }>;
  memberCommunityLinks?: PublicMemberCommunityLinks;
}
