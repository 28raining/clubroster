import nodemailer from "nodemailer";
import type { AppConfig } from "../config.js";
import type { SmtpSendFn } from "./email.js";

export function createNodeSmtpSender(config: AppConfig): SmtpSendFn | undefined {
  if (config.EMAIL_PROVIDER !== "smtp") return undefined;

  const transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    auth:
      config.SMTP_USER && config.SMTP_PASS
        ? { user: config.SMTP_USER, pass: config.SMTP_PASS }
        : undefined,
  });

  return async (msg) => {
    const info = await transport.sendMail({
      from: config.EMAIL_FROM,
      to: msg.to,
      replyTo: msg.replyTo ?? config.EMAIL_REPLY_TO,
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      headers: msg.headers,
    });
    return { messageId: info.messageId };
  };
}
