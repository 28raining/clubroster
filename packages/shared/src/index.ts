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

export const EventCategorySchema = z.enum(["swim", "bike", "run", "clinic", "social", "race", "other"]);
export type EventCategory = z.infer<typeof EventCategorySchema>;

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

export const CreateEventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().max(4000).default(""),
  category: EventCategorySchema.default("swim"),
  location: z.string().trim().min(1).max(200),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  capacity: z.number().int().min(1).max(2000).nullable().optional(),
  priceCents: z.number().int().min(0).max(500000).default(0),
  membershipRequired: z.boolean().default(true),
  coachId: z.string().uuid().nullable().optional(),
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
  audienceType: AnnouncementAudienceSchema.default("all_active"),
  mailingListSlug: z.string().trim().optional(),
  eventId: z.string().uuid().optional(),
  isPublicArchive: z.boolean().default(true),
  sendNow: z.boolean().default(true),
});

export const BounceWebhookSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  reason: z.string().max(500).default("hard_bounce"),
});

export const ClubSettingsSchema = z.object({
  enableCoachCheckin: z.boolean(),
});
export type ClubSettings = z.infer<typeof ClubSettingsSchema>;
