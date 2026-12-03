import nodemailer from "nodemailer";
import { marked } from "marked";
import type { AppConfig } from "../config.js";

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
    footerLinks.push(`<a href="${escapeHtml(params.webArchiveUrl)}" style="color:#475569;">View in browser</a>`);
  }
  if (params.unsubscribeUrl) {
    footerLinks.push(`<a href="${escapeHtml(params.unsubscribeUrl)}" style="color:#475569;">Unsubscribe from this list</a>`);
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

export function createEmailSender(config: AppConfig): EmailSender {
  const memoryInbox: SentEmailRecord[] = [];

  const smtpTransport =
    config.EMAIL_PROVIDER === "smtp"
      ? nodemailer.createTransport({
          host: config.SMTP_HOST,
          port: config.SMTP_PORT,
          secure: config.SMTP_SECURE,
          auth:
            config.SMTP_USER && config.SMTP_PASS
              ? { user: config.SMTP_USER, pass: config.SMTP_PASS }
              : undefined,
        })
      : null;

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
        return { messageId };
      }

      if (config.EMAIL_PROVIDER === "console") {
        const messageId = `console_${Date.now()}`;
        console.log(`\n[ClubRoster Email -> ${msg.to}] Subject: ${msg.subject}\n${msg.text}\n`);
        memoryInbox.push({ ...msg, messageId, sentAt: new Date().toISOString() });
        return { messageId };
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
        return { messageId: data.MessageID };
      }

      if (!smtpTransport) {
        throw new Error(`Unsupported EMAIL_PROVIDER: ${config.EMAIL_PROVIDER}`);
      }
      const info = await smtpTransport.sendMail({
        from: config.EMAIL_FROM,
        to: msg.to,
        replyTo: msg.replyTo ?? config.EMAIL_REPLY_TO,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
        headers: msg.headers,
      });
      return { messageId: info.messageId };
    },
  };
}
