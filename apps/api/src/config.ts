import { z } from "zod";

const boolFlag = (defaultValue: boolean) =>
  z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => {
      if (v === undefined || v === "") return defaultValue;
      if (typeof v === "boolean") return v;
      return v.toLowerCase() === "true" || v === "1";
    });

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default("0.0.0.0"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  CLUB_NAME: z.string().default("The Demo Club"),
  CLUB_SHORT_NAME: z.string().default("TDC"),
  CLUB_DOMAIN: z.string().default("localhost"),
  SESSION_SECRET: z.string().min(16).default("dev-session-secret-change-me-in-production"),
  JWT_SECRET: z.string().min(16).default("dev-jwt-secret-change-me-in-production"),
  DATABASE_URL: z.string().default("file:./data/clubroster.db"),
  EMAIL_PROVIDER: z
    .enum(["cloudflare", "resend", "postmark", "smtp", "console", "memory"])
    .default("console"),
  EMAIL_FROM: z.string().default("The Demo Club <noreply@thedemoclub.local>"),
  EMAIL_REPLY_TO: z.string().optional(),
  CF_ACCOUNT_ID: z.string().optional(),
  CF_API_TOKEN: z.string().optional(),
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: boolFlag(false),
  RESEND_API_KEY: z.string().optional(),
  POSTMARK_SERVER_TOKEN: z.string().optional(),
  EMAIL_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  SLACK_WEBHOOK_URL: z.string().optional(),
  GITHUB_BACKUP_REPO: z.string().optional(),
  BACKUP_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
  BACKUP_S3_BUCKET: z.string().optional(),
  BACKUP_S3_REGION: z.string().default("auto"),
  BACKUP_S3_ENDPOINT: z.string().optional(),
  BACKUP_S3_ACCESS_KEY_ID: z.string().optional(),
  BACKUP_S3_SECRET_ACCESS_KEY: z.string().optional(),
  BACKUP_S3_PREFIX: z.string().default("clubroster"),
  BACKUP_LOCAL_DIR: z.string().optional(),
  MEDIA_LOCAL_DIR: z.string().optional(),
  SERVE_DEMO_SITE: boolFlag(true),
  DEMO_MODE: boolFlag(false),
  ENABLE_DEV_INBOX: boolFlag(false),
  AUTO_SEED: boolFlag(false),
  STATIC_SITE_DIR: z.string().optional(),
  CONSOLE_DIST_DIR: z.string().optional(),
  SDK_DIST_DIR: z.string().optional(),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env?: Record<string, unknown>): AppConfig {
  const raw =
    env ?? (typeof process !== "undefined" && process.env ? (process.env as Record<string, unknown>) : {});
  const source: Record<string, unknown> = {
    ...raw,
    CF_ACCOUNT_ID: raw.CF_ACCOUNT_ID || raw.CLOUDFLARE_ACCOUNT_ID || undefined,
    CF_API_TOKEN: raw.CF_API_TOKEN || raw.CLOUDFLARE_API_TOKEN || undefined,
  };
  return EnvSchema.parse(source);
}
