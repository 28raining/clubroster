import { z } from "zod";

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
  DATABASE_URL: z.string().default("postgres://clubroster:clubroster@localhost:5432/clubroster"),
  EMAIL_PROVIDER: z.enum(["smtp", "resend", "postmark", "console", "memory"]).default("console"),
  EMAIL_FROM: z.string().default("The Demo Club <noreply@thedemoclub.local>"),
  EMAIL_REPLY_TO: z.string().optional(),
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((v) => v === "true"),
  RESEND_API_KEY: z.string().optional(),
  POSTMARK_SERVER_TOKEN: z.string().optional(),
  EMAIL_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  SERVE_DEMO_SITE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
  STATIC_SITE_DIR: z.string().optional(),
  CONSOLE_DIST_DIR: z.string().optional(),
  SDK_DIST_DIR: z.string().optional(),
  ENABLE_QUEUE: z
    .string()
    .optional()
    .transform((v) => v !== "false"),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return EnvSchema.parse(env);
}
