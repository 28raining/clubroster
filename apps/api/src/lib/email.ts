import { desc, notInArray } from "drizzle-orm";
import { marked } from "marked";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import { devEmails } from "../db/schema.js";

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

export interface EmailSender {
  send(msg: OutgoingEmail): Promise<{ messageId: string }>;
  getSentMemory(): SentEmailRecord[];
  clearMemory(): void;
}

export interface CloudflareSendEmailBinding {
  send(message: {
    to: string | string[];
    from: string;
    subject: string;
    html?: string;
    text?: string;
    replyTo?: string;
    headers?: Record<string, string>;
  }): Promise<{ message_id?: string; id?: string } | void>;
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
  webArchiveUrl?: string;
}): { html: string; text: string } {
  const footerLinks: string[] = [];
  if (params.webArchiveUrl) {
    footerLinks.push(
      `<a href="${escapeHtml(params.webArchiveUrl)}" style="color:#475569;">View in browser</a>`,
    );
  }
  if (params.unsubscribeUrl) {
    footerLinks.push(
      `<a href="${escapeHtml(params.unsubscribeUrl)}" style="color:#475569;">Unsubscribe from this list</a>`,
    );
  }

  const html = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:#0f172a;color:#ffffff;padding:20px 24px;">
              <div style="font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#38bdf8;font-weight:700;">${escapeHtml(params.clubName)}</div>
              <h1 style="margin:6px 0 0;font-size:22px;line-height:1.3;color:#ffffff;">${escapeHtml(params.subject)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-size:16px;line-height:1.65;color:#1e293b;">
              ${params.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 24px;background:#f1f5f9;border-top:1px solid #e2e8f0;font-size:13px;color:#64748b;">
              Sent by ${escapeHtml(params.clubName)} via ClubRoster.
              ${footerLinks.length > 0 ? `<div style="margin-top:8px;">${footerLinks.join(" &middot; ")}</div>` : ""}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textParts = [
    `${params.clubName} — ${params.subject}`,
    "=".repeat(Math.min(60, params.subject.length + params.clubName.length + 3)),
    "",
    params.bodyMarkdown,
    "",
    "---",
    params.webArchiveUrl ? `View online: ${params.webArchiveUrl}` : "",
    params.unsubscribeUrl ? `Unsubscribe: ${params.unsubscribeUrl}` : "",
  ].filter(Boolean);

  return { html, text: textParts.join("\n") };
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
    async send(msg: OutgoingEmail): Promise<{ messageId: string }> {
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
        if (options?.cfEmailBinding) {
          const res = await options.cfEmailBinding.send({
            from: config.EMAIL_FROM,
            to: msg.to,
            subject: msg.subject,
            html: msg.html,
            text: msg.text,
            replyTo: msg.replyTo ?? config.EMAIL_REPLY_TO,
            headers: msg.headers,
          });
          await persistDevEmail(msg);
          return { messageId: res?.message_id ?? res?.id ?? `cf_${Date.now()}` };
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
              from: config.EMAIL_FROM,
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
          throw new Error(`Cloudflare Email Sending error (${res.status}): ${errText}`);
        }
        const data = (await res.json()) as { result?: { message_id?: string } };
        await persistDevEmail(msg);
        return { messageId: data.result?.message_id ?? `cf_${Date.now()}` };
      }

      if (config.EMAIL_PROVIDER === "resend") {
        if (!config.RESEND_API_KEY) {
          throw new Error("RESEND_API_KEY is required when EMAIL_PROVIDER=resend");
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
        await persistDevEmail(msg);
        return { messageId: data.id };
      }

      if (config.EMAIL_PROVIDER === "postmark") {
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
        await persistDevEmail(msg);
        return { messageId: data.MessageID };
      }

      if (config.EMAIL_PROVIDER === "smtp") {
        if (!options?.smtpSend) {
          throw new Error(
            "SMTP email delivery is only available on Node.js runtimes. Use EMAIL_PROVIDER=cloudflare, resend, or postmark on Cloudflare Workers.",
          );
        }
        const result = await options.smtpSend(msg);
        await persistDevEmail(msg);
        return result;
      }

      throw new Error(`Unsupported EMAIL_PROVIDER: ${config.EMAIL_PROVIDER}`);
    },
  };
}
