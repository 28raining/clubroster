import { desc, eq, notInArray } from "drizzle-orm";
import { marked } from "marked";
import type { EmailTheme } from "@clubroster/shared";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import { clubSettings, devEmails } from "../db/schema.js";

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

export interface SentEmailRecord extends OutgoingEmail {
  messageId: string;
  sentAt: string;
}

export interface EmailSendResult {
  messageId: string;
  fallbackUsed?: boolean;
  fallbackReason?: string;
}

export interface EmailHealthStatus {
  provider: string;
  emailFrom: string;
  devInboxEnabled: boolean;
  hasRecentFallback: boolean;
  recentFallbackCount: number;
  lastFallbackAt: string | null;
  lastFallbackReason: string | null;
  lastSuccessAt: string | null;
}

export interface EmailSender {
  send(msg: OutgoingEmail): Promise<EmailSendResult>;
  getSentMemory(): SentEmailRecord[];
  clearMemory(): void;
}

export interface CloudflareSendEmailBinding {
  send(message: {
    to: string | string[];
    from: string | { email: string; name?: string };
    subject: string;
    html?: string;
    text?: string;
    replyTo?: string;
    headers?: Record<string, string>;
  }): Promise<{ messageId?: string; message_id?: string; id?: string } | void>;
}

/**
 * Parses `"Club Name <noreply@example.org>"` or `"noreply@example.org"`
 * into `{ email, name? }` so Cloudflare's SendEmail binding and REST API
 * always receive their expected address object shape.
 */
export function parseEmailAddress(raw: string): { email: string; name?: string } {
  const trimmed = raw.trim();
  const match = trimmed.match(/^"?([^"<]+?)"?\s*<([^<>\s]+@[^<>\s]+)>$/);
  if (match) {
    const name = match[1].trim();
    const email = match[2].trim();
    return name ? { email, name } : { email };
  }
  const angleOnly = trimmed.match(/^<([^<>\s]+@[^<>\s]+)>$/);
  if (angleOnly) {
    return { email: angleOnly[1].trim() };
  }
  return { email: trimmed };
}

function formatCloudflareEmailError(err: unknown, fromEmail: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  const domain = fromEmail.includes("@") ? fromEmail.split("@")[1] : fromEmail;
  if (/not (verified|onboarded|enabled|allowed)|domain|unauthorized|forbidden/i.test(raw)) {
    return `Cloudflare Email Sending failed for "${fromEmail}": ${raw}. Make sure the domain is onboarded (run: npx wrangler email sending enable ${domain}) or set EMAIL_PROVIDER="memory" while testing.`;
  }
  return `Cloudflare Email Sending failed: ${raw}`;
}

export type SmtpSendFn = (msg: OutgoingEmail) => Promise<{ messageId: string }>;

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function renderMarkdownToHtml(markdown: string): string {
  return marked.parse(markdown, { async: false, gfm: true, breaks: true }) as string;
}

const DEFAULT_EMAIL_THEME: EmailTheme = {
  logoUrl: "",
  logoHeightPx: 44,
  headerBgColor: "#0f172a",
  headerTextColor: "#ffffff",
  accentColor: "#0284c7",
  footerNote: "",
};

function sanitizeHexColor(hex: string | undefined, fallback: string): string {
  if (!hex) return fallback;
  const trimmed = hex.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

function isLightHex(hex: string): boolean {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.72;
}

function resolveEmailTheme(raw?: Partial<EmailTheme>): EmailTheme {
  const logoUrl =
    typeof raw?.logoUrl === "string" && raw.logoUrl.trim().startsWith("https://")
      ? raw.logoUrl.trim()
      : "";
  const logoHeightPx =
    typeof raw?.logoHeightPx === "number" && Number.isFinite(raw.logoHeightPx)
      ? Math.min(120, Math.max(20, Math.floor(raw.logoHeightPx)))
      : DEFAULT_EMAIL_THEME.logoHeightPx;
  return {
    logoUrl,
    logoHeightPx,
    headerBgColor: sanitizeHexColor(raw?.headerBgColor, DEFAULT_EMAIL_THEME.headerBgColor),
    headerTextColor: sanitizeHexColor(raw?.headerTextColor, DEFAULT_EMAIL_THEME.headerTextColor),
    accentColor: sanitizeHexColor(raw?.accentColor, DEFAULT_EMAIL_THEME.accentColor),
    footerNote: typeof raw?.footerNote === "string" ? raw.footerNote.trim().slice(0, 300) : "",
  };
}

function applyAccentToBareLinks(html: string, accentColor: string): string {
  return html.replace(/<a\b(?![^>]*\bstyle=)([^>]*)>/gi, `<a style="color:${accentColor};"$1>`);
}

export function renderBrandedEmailShell(params: {
  clubName: string;
  heading: string;
  bodyHtml: string;
  theme?: Partial<EmailTheme>;
  footerLinksHtml?: string;
}): string {
  const theme = resolveEmailTheme(params.theme);
  const lightHeader = isLightHex(theme.headerBgColor);
  const eyebrowColor = lightHeader
    ? theme.accentColor
    : theme.headerBgColor.toLowerCase() === "#0f172a" && theme.accentColor.toLowerCase() === "#0284c7"
      ? "#38bdf8"
      : theme.headerTextColor;
  const eyebrowStyle = lightHeader
    ? `font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:${eyebrowColor};font-weight:700;`
    : `font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:${eyebrowColor};opacity:0.88;font-weight:700;`;
  const logoHtml = theme.logoUrl
    ? `<img src="${escapeHtml(theme.logoUrl)}" alt="${escapeHtml(params.clubName)}" height="${theme.logoHeightPx}" style="display:block;max-height:${theme.logoHeightPx}px;width:auto;max-width:240px;margin:0 0 12px;border:0;" />`
    : "";
  const headerBorder = lightHeader ? "border-bottom:1px solid #e2e8f0;" : "";
  const footerNoteHtml = theme.footerNote
    ? `<div style="margin-bottom:6px;color:#475569;">${escapeHtml(theme.footerNote)}</div>`
    : "";

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:${theme.headerBgColor};color:${theme.headerTextColor};padding:20px 24px;${headerBorder}">
              ${logoHtml}
              <div style="${eyebrowStyle}">${escapeHtml(params.clubName)}</div>
              <h1 style="margin:6px 0 0;font-size:22px;line-height:1.3;color:${theme.headerTextColor};">${escapeHtml(params.heading)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-size:16px;line-height:1.65;color:#1e293b;">
              ${applyAccentToBareLinks(params.bodyHtml, theme.accentColor)}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px;background:#f1f5f9;border-top:1px solid #e2e8f0;font-size:13px;color:#64748b;">
              ${footerNoteHtml}
              <div>Sent by ${escapeHtml(params.clubName)} via ClubRoster.</div>
              ${params.footerLinksHtml ? `<div style="margin-top:8px;">${params.footerLinksHtml}</div>` : ""}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Renders a full-body club announcement email so members read the ENTIRE
 * message directly in their inbox without clicking through to the website.
 */
export function renderAnnouncementEmail(params: {
  clubName: string;
  subject: string;
  bodyHtml: string;
  bodyMarkdown: string;
  unsubscribeUrl?: string;
  unsubscribeLabel?: string;
  webArchiveUrl?: string;
  theme?: Partial<EmailTheme>;
}): { html: string; text: string } {
  const theme = resolveEmailTheme(params.theme);
  const footerLinks: string[] = [];
  if (params.webArchiveUrl) {
    footerLinks.push(
      `<a href="${escapeHtml(params.webArchiveUrl)}" style="color:${theme.accentColor};">View in browser</a>`,
    );
  }
  if (params.unsubscribeUrl) {
    const label = params.unsubscribeLabel ?? "Unsubscribe from this list";
    footerLinks.push(
      `<a href="${escapeHtml(params.unsubscribeUrl)}" style="color:${theme.accentColor};">${escapeHtml(label)}</a>`,
    );
  }

  const html = renderBrandedEmailShell({
    clubName: params.clubName,
    heading: params.subject,
    bodyHtml: params.bodyHtml,
    theme,
    footerLinksHtml: footerLinks.length > 0 ? footerLinks.join(" &middot; ") : undefined,
  });

  const textParts = [
    `${params.clubName} — ${params.subject}`,
    "=".repeat(Math.min(60, params.subject.length + params.clubName.length + 3)),
    "",
    params.bodyMarkdown,
    "",
    "---",
    theme.footerNote ? theme.footerNote : "",
    params.webArchiveUrl ? `View online: ${params.webArchiveUrl}` : "",
    params.unsubscribeUrl ? `Unsubscribe: ${params.unsubscribeUrl}` : "",
  ].filter(Boolean);

  return { html, text: textParts.join("\n") };
}

export function renderSignInEmail(params: {
  clubName: string;
  verifyUrl: string;
  code: string;
  theme?: Partial<EmailTheme>;
}): { html: string; text: string } {
  const theme = resolveEmailTheme(params.theme);
  const bodyHtml = `
    <p style="margin:0 0 16px;color:#334155;line-height:1.6;">Tap the button below to sign in instantly (you&rsquo;ll stay signed in for 90 days):</p>
    <p style="margin:24px 0;">
      <a href="${escapeHtml(params.verifyUrl)}" style="display:inline-block;background:${theme.accentColor};color:#ffffff;text-decoration:none;font-weight:600;padding:12px 24px;border-radius:8px;">Sign in to ${escapeHtml(params.clubName)}</a>
    </p>
    <p style="margin:0 0 12px;color:#334155;line-height:1.6;">Or enter this 6-digit code in the browser or app where you started:</p>
    <div style="font-size:32px;font-weight:700;letter-spacing:0.2em;color:#0f172a;background:#f1f5f9;padding:14px 20px;border-radius:8px;display:inline-block;">${escapeHtml(params.code)}</div>
    <p style="margin:20px 0 0;font-size:13px;color:#64748b;">This link and code expire in 15 minutes.</p>
  `;
  const html = renderBrandedEmailShell({
    clubName: params.clubName,
    heading: `Sign in to ${params.clubName}`,
    bodyHtml,
    theme,
  });
  const text = `Sign in to ${params.clubName}\n\nMagic link: ${params.verifyUrl}\n6-digit code: ${params.code}\n\nExpires in 15 minutes.`;
  return { html, text };
}

const EMAIL_STATUS_KEY = "email_status";

interface StoredEmailStatus {
  hasRecentFallback?: boolean;
  recentFallbackCount?: number;
  lastFallbackAt?: string | null;
  lastFallbackReason?: string | null;
  lastSuccessAt?: string | null;
}

export async function getEmailHealthStatus(
  db: Database,
  config: AppConfig,
): Promise<EmailHealthStatus> {
  const devInboxEnabled =
    config.NODE_ENV !== "production" || config.DEMO_MODE || config.ENABLE_DEV_INBOX;
  let stored: StoredEmailStatus = {};
  try {
    const [row] = await db
      .select()
      .from(clubSettings)
      .where(eq(clubSettings.key, EMAIL_STATUS_KEY))
      .limit(1);
    if (row?.value && typeof row.value === "object") {
      stored = row.value as StoredEmailStatus;
    }
  } catch {
    // Table may not exist during partial test setups
  }

  return {
    provider: config.EMAIL_PROVIDER,
    emailFrom: config.EMAIL_FROM,
    devInboxEnabled,
    hasRecentFallback:
      Boolean(stored.hasRecentFallback) &&
      (config.EMAIL_PROVIDER === "cloudflare" || config.EMAIL_PROVIDER === "resend"),
    recentFallbackCount: typeof stored.recentFallbackCount === "number" ? stored.recentFallbackCount : 0,
    lastFallbackAt: typeof stored.lastFallbackAt === "string" ? stored.lastFallbackAt : null,
    lastFallbackReason:
      typeof stored.lastFallbackReason === "string" ? stored.lastFallbackReason : null,
    lastSuccessAt: typeof stored.lastSuccessAt === "string" ? stored.lastSuccessAt : null,
  };
}

export function createEmailSender(
  config: AppConfig,
  options?: {
    db?: Database;
    cfEmailBinding?: CloudflareSendEmailBinding;
    smtpSend?: SmtpSendFn;
  },
): EmailSender {
  const memoryInbox: SentEmailRecord[] = [];
  const shouldPersistDevInbox =
    Boolean(options?.db) &&
    (config.DEMO_MODE ||
      config.ENABLE_DEV_INBOX ||
      config.EMAIL_PROVIDER === "console" ||
      config.EMAIL_PROVIDER === "memory");

  const recordEmailStatus = async (update: {
    ok: boolean;
    fallbackReason?: string;
  }) => {
    if (!options?.db) return;
    try {
      const [existing] = await options.db
        .select()
        .from(clubSettings)
        .where(eq(clubSettings.key, EMAIL_STATUS_KEY))
        .limit(1);
      const prev = (existing?.value as StoredEmailStatus | undefined) ?? {};
      const nowIso = new Date().toISOString();
      const next: StoredEmailStatus = update.ok
        ? {
            hasRecentFallback: false,
            recentFallbackCount: 0,
            lastFallbackAt: prev.lastFallbackAt ?? null,
            lastFallbackReason: null,
            lastSuccessAt: nowIso,
          }
        : {
            hasRecentFallback: true,
            recentFallbackCount: (prev.recentFallbackCount ?? 0) + 1,
            lastFallbackAt: nowIso,
            lastFallbackReason: update.fallbackReason ?? "External email delivery failed",
            lastSuccessAt: prev.lastSuccessAt ?? null,
          };

      await options.db
        .insert(clubSettings)
        .values({
          key: EMAIL_STATUS_KEY,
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
    } catch {
      // Non-fatal
    }
  };

  const persistDevEmail = async (msg: OutgoingEmail) => {
    if (!shouldPersistDevInbox || !options?.db) return;
    try {
      await options.db.insert(devEmails).values({
        toAddress: msg.to,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
      });
      // Cap stored dev inbox emails to the latest 50 rows so free D1 storage stays clean
      const keep = await options.db
        .select({ id: devEmails.id })
        .from(devEmails)
        .orderBy(desc(devEmails.createdAt))
        .limit(50);
      if (keep.length === 50) {
        await options.db.delete(devEmails).where(
          notInArray(
            devEmails.id,
            keep.map((k) => k.id),
          ),
        );
      }
    } catch {
      // Non-fatal: dev inbox table may not exist yet during partial test setups
    }
  };

  return {
    getSentMemory() {
      return memoryInbox;
    },
    clearMemory() {
      memoryInbox.length = 0;
    },
    async send(msg: OutgoingEmail): Promise<EmailSendResult> {
      if (config.EMAIL_PROVIDER === "memory") {
        const messageId = `mem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        memoryInbox.push({ ...msg, messageId, sentAt: new Date().toISOString() });
        await persistDevEmail(msg);
        return { messageId };
      }

      if (config.EMAIL_PROVIDER === "console") {
        const messageId = `console_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        console.log(`\n[ClubRoster Email -> ${msg.to}] Subject: ${msg.subject}\n${msg.text}\n`);
        memoryInbox.push({ ...msg, messageId, sentAt: new Date().toISOString() });
        await persistDevEmail(msg);
        return { messageId };
      }

      if (config.EMAIL_PROVIDER === "cloudflare") {
        // Persist to /dev-inbox BEFORE external delivery when dev inbox is enabled
        // so beta testing never bricks login while DNS/domain onboarding is pending.
        await persistDevEmail(msg);
        const parsedFrom = parseEmailAddress(config.EMAIL_FROM);

        try {
          if (options?.cfEmailBinding) {
            const res = await options.cfEmailBinding.send({
              from: parsedFrom.name ? { email: parsedFrom.email, name: parsedFrom.name } : parsedFrom.email,
              to: msg.to,
              subject: msg.subject,
              html: msg.html,
              text: msg.text,
              replyTo: msg.replyTo ?? config.EMAIL_REPLY_TO,
              headers: msg.headers,
            });
            await recordEmailStatus({ ok: true });
            return { messageId: res?.messageId ?? res?.message_id ?? res?.id ?? `cf_${Date.now()}` };
          }
          if (!config.CF_ACCOUNT_ID || !config.CF_API_TOKEN) {
            throw new Error(
              "Cloudflare Email Sending requires either a Worker SEND_EMAIL binding or CF_ACCOUNT_ID + CF_API_TOKEN.",
            );
          }
          const res = await fetch(
            `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(config.CF_ACCOUNT_ID)}/email/sending/send`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${config.CF_API_TOKEN}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: parsedFrom.name
                  ? { address: parsedFrom.email, name: parsedFrom.name }
                  : { address: parsedFrom.email },
                to: [msg.to],
                subject: msg.subject,
                html: msg.html,
                text: msg.text,
                reply_to: msg.replyTo ?? config.EMAIL_REPLY_TO,
                headers: msg.headers,
              }),
            },
          );
          if (!res.ok) {
            const errText = await res.text();
            throw new Error(`HTTP ${res.status}: ${errText}`);
          }
          const data = (await res.json()) as {
            result?: { messageId?: string; message_id?: string; id?: string };
          };
          await recordEmailStatus({ ok: true });
          return {
            messageId: data.result?.messageId ?? data.result?.message_id ?? data.result?.id ?? `cf_${Date.now()}`,
          };
        } catch (err) {
          const diagnostic = formatCloudflareEmailError(err, parsedFrom.email);
          if (shouldPersistDevInbox) {
            console.warn(`[ClubRoster Email Fallback -> /dev-inbox] ${diagnostic}`);
            await recordEmailStatus({ ok: false, fallbackReason: diagnostic });
            const messageId = `dev_fallback_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            memoryInbox.push({ ...msg, messageId, sentAt: new Date().toISOString() });
            return { messageId, fallbackUsed: true, fallbackReason: diagnostic };
          }
          throw new Error(diagnostic);
        }
      }

      if (config.EMAIL_PROVIDER === "resend") {
        await persistDevEmail(msg);
        try {
          if (!config.RESEND_API_KEY) {
            throw new Error("RESEND_API_KEY is not set yet (add it in GitHub Actions Secrets or via wrangler secret put RESEND_API_KEY).");
          }
          const res = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${config.RESEND_API_KEY}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: config.EMAIL_FROM,
              to: [msg.to],
              subject: msg.subject,
              html: msg.html,
              text: msg.text,
              reply_to: msg.replyTo ?? config.EMAIL_REPLY_TO,
              headers: msg.headers,
            }),
          });
          if (!res.ok) {
            const errText = await res.text();
            throw new Error(`Resend API error (${res.status}): ${errText}`);
          }
          const data = (await res.json()) as { id: string };
          await recordEmailStatus({ ok: true });
          return { messageId: data.id };
        } catch (err) {
          const diagnostic = err instanceof Error ? err.message : String(err);
          if (shouldPersistDevInbox) {
            console.warn(`[ClubRoster Email Fallback -> /dev-inbox] ${diagnostic}`);
            await recordEmailStatus({ ok: false, fallbackReason: diagnostic });
            const messageId = `dev_fallback_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            memoryInbox.push({ ...msg, messageId, sentAt: new Date().toISOString() });
            return { messageId, fallbackUsed: true, fallbackReason: diagnostic };
          }
          throw new Error(diagnostic);
        }
      }

      if (config.EMAIL_PROVIDER === "postmark") {
        await persistDevEmail(msg);
        if (!config.POSTMARK_SERVER_TOKEN) {
          throw new Error("POSTMARK_SERVER_TOKEN is required when EMAIL_PROVIDER=postmark");
        }
        const res = await fetch("https://api.postmarkapp.com/email", {
          method: "POST",
          headers: {
            "X-Postmark-Server-Token": config.POSTMARK_SERVER_TOKEN,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            From: config.EMAIL_FROM,
            To: msg.to,
            Subject: msg.subject,
            HtmlBody: msg.html,
            TextBody: msg.text,
            ReplyTo: msg.replyTo ?? config.EMAIL_REPLY_TO,
          }),
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Postmark API error (${res.status}): ${errText}`);
        }
        const data = (await res.json()) as { MessageID: string };
        return { messageId: data.MessageID };
      }

      if (config.EMAIL_PROVIDER === "smtp") {
        await persistDevEmail(msg);
        if (!options?.smtpSend) {
          throw new Error(
            "SMTP email delivery is only available on Node.js runtimes. Use EMAIL_PROVIDER=cloudflare, resend, or postmark on Cloudflare Workers.",
          );
        }
        return options.smtpSend(msg);
      }

      throw new Error(`Unsupported EMAIL_PROVIDER: ${config.EMAIL_PROVIDER}`);
    },
  };
}
