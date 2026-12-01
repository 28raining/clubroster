import type { FastifyInstance } from "fastify";
import type { AppConfig } from "../config.js";
import type { EmailSender } from "../lib/email.js";

interface DevInboxMessage {
  id: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  sentAt: string;
  code: string | null;
  magicVerifyPath: string | null;
}

function extractHelpers(text: string): { code: string | null; magicVerifyPath: string | null } {
  const codeMatch = text.match(/6-digit code:\s*(\d{6})/) ?? text.match(/Code:\s*(\d{6})/);
  const urlMatch = text.match(/Magic link:\s*(https?:\/\/[^\s]+)/);
  let magicVerifyPath: string | null = null;
  if (urlMatch) {
    try {
      const u = new URL(urlMatch[1]);
      magicVerifyPath = `${u.pathname}${u.search}`;
    } catch {
      magicVerifyPath = null;
    }
  }
  return {
    code: codeMatch ? codeMatch[1] : null,
    magicVerifyPath,
  };
}

async function fetchMailpitMessages(smtpHost: string): Promise<DevInboxMessage[] | null> {
  try {
    const listRes = await fetch(`http://${smtpHost}:8025/api/v1/messages?limit=25`, {
      signal: AbortSignal.timeout(1500),
    });
    if (!listRes.ok) return null;
    const listData = (await listRes.json()) as {
      messages?: Array<{
        ID: string;
        To?: Array<{ Address: string }>;
        Subject: string;
        Created: string;
      }>;
    };

    const items = listData.messages ?? [];
    const detailed = await Promise.all(
      items.map(async (m): Promise<DevInboxMessage> => {
        try {
          const msgRes = await fetch(`http://${smtpHost}:8025/api/v1/message/${m.ID}`, {
            signal: AbortSignal.timeout(1500),
          });
          if (msgRes.ok) {
            const full = (await msgRes.json()) as { HTML?: string; Text?: string };
            const text = full.Text ?? "";
            const html = full.HTML ?? "";
            const helpers = extractHelpers(`${m.Subject}\n${text}`);
            return {
              id: m.ID,
              to: m.To?.map((t) => t.Address).join(", ") ?? "",
              subject: m.Subject,
              html,
              text,
              sentAt: m.Created,
              ...helpers,
            };
          }
        } catch {
          // fall back to summary
        }
        return {
          id: m.ID,
          to: m.To?.map((t) => t.Address).join(", ") ?? "",
          subject: m.Subject,
          html: "",
          text: "",
          sentAt: m.Created,
          code: null,
          magicVerifyPath: null,
        };
      }),
    );
    return detailed;
  } catch {
    return null;
  }
}

const DEV_INBOX_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Demo Email Inbox — ClubRoster</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f8fafc; color: #0f172a; }
    header { background: #0f172a; color: #fff; padding: 14px 20px; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
    header a { color: #38bdf8; text-decoration: none; font-weight: 600; font-size: 14px; }
    main { max-width: 900px; margin: 0 auto; padding: 20px 16px 48px; display: grid; gap: 16px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; box-shadow: 0 1px 2px rgba(15,23,42,0.05); }
    .card-head { padding: 14px 18px; border-bottom: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .meta { font-size: 13px; color: #64748b; }
    .subject { margin: 4px 0 0; font-size: 18px; }
    .quick-bar { padding: 12px 18px; background: #f0f9ff; border-bottom: 1px solid #bae6fd; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .code-pill { font-family: ui-monospace, monospace; font-size: 22px; font-weight: 800; letter-spacing: 0.18em; background: #fff; border: 1px solid #7dd3fc; color: #0369a1; padding: 4px 12px; border-radius: 8px; }
    .btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px; border: 1px solid transparent; background: #0284c7; color: #fff; font-weight: 600; font-size: 13px; cursor: pointer; text-decoration: none; }
    .btn-outline { background: #fff; color: #0f172a; border-color: #cbd5e1; }
    .email-frame { width: 100%; border: 0; min-height: 260px; background: #fff; display: block; }
    .empty { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; text-align: center; color: #64748b; }
  </style>
</head>
<body>
  <header>
    <div>
      <strong>Demo Email Inbox</strong>
      <span style="margin-left:10px;font-size:13px;color:#94a3b8;">Auto-refreshes every 3s</span>
    </div>
    <div style="display:flex;gap:14px;align-items:center;">
      <a href="/">&larr; Back to The Demo Club</a>
      <button type="button" class="btn btn-outline" id="refresh-btn">Refresh</button>
    </div>
  </header>
  <main id="inbox">
    <div class="empty">Loading captured emails...</div>
  </main>
  <script>
    function esc(s) {
      return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    }
    let lastHash = "";
    async function loadInbox(force) {
      try {
        const res = await fetch("/api/v1/dev/inbox");
        const data = await res.json();
        const messages = data.messages || [];
        const hash = JSON.stringify(messages.map(m => m.id));
        if (!force && hash === lastHash) return;
        lastHash = hash;

        const root = document.getElementById("inbox");
        if (messages.length === 0) {
          root.innerHTML = '<div class="empty">No emails captured yet. Trigger a <strong>Member Sign In</strong> magic link or send an announcement from <strong>/admin</strong>.</div>';
          return;
        }
        root.innerHTML = messages.map((m, idx) => {
          const quickBar = (m.code || m.magicVerifyPath) ? (
            '<div class="quick-bar">' +
              (m.code ? '<span style="font-size:13px;font-weight:600;color:#0369a1;">6-Digit Code:</span><span class="code-pill">' + esc(m.code) + '</span>' : '') +
              (m.magicVerifyPath ? '<a class="btn" href="' + esc(m.magicVerifyPath) + '">1-Click Sign In Now</a>' : '') +
            '</div>'
          ) : '';
          return '<article class="card">' +
            '<div class="card-head">' +
              '<div><div class="meta"><strong>To:</strong> ' + esc(m.to) + ' &middot; ' + esc(new Date(m.sentAt).toLocaleString()) + '</div>' +
              '<h2 class="subject">' + esc(m.subject) + '</h2></div>' +
            '</div>' +
            quickBar +
            '<iframe class="email-frame" id="frame-' + idx + '" sandbox="allow-popups allow-top-navigation-by-user-activation"></iframe>' +
          '</article>';
        }).join("");

        messages.forEach((m, idx) => {
          const iframe = document.getElementById("frame-" + idx);
          if (iframe) {
            iframe.srcdoc = m.html || ('<pre style="font-family:sans-serif;padding:16px;white-space:pre-wrap;">' + esc(m.text) + '</pre>');
            iframe.onload = () => {
              try {
                const h = iframe.contentDocument.body.scrollHeight;
                if (h > 100) iframe.style.height = Math.min(h + 24, 640) + "px";
              } catch {}
            };
          }
        });
      } catch (err) {
        document.getElementById("inbox").innerHTML = '<div class="empty">Error loading inbox: ' + esc(err.message) + '</div>';
      }
    }
    document.getElementById("refresh-btn").addEventListener("click", () => loadInbox(true));
    loadInbox(true);
    setInterval(() => loadInbox(false), 3000);
  </script>
</body>
</html>`;

export function registerDevInboxRoutes(
  app: FastifyInstance,
  deps: { config: AppConfig; emailSender: EmailSender },
) {
  const { config, emailSender } = deps;
  if (config.NODE_ENV === "production") return;

  app.get("/api/v1/dev/inbox", async (_req, reply) => {
    const mailpitMessages = await fetchMailpitMessages(config.SMTP_HOST);
    if (mailpitMessages) {
      return reply.send({ source: "mailpit", messages: mailpitMessages });
    }

    const mem = emailSender
      .getSentMemory()
      .slice()
      .reverse()
      .map((m) => ({
        id: m.messageId,
        to: m.to,
        subject: m.subject,
        html: m.html,
        text: m.text,
        sentAt: m.sentAt,
        ...extractHelpers(`${m.subject}\n${m.text}`),
      }));
    return reply.send({ source: "memory", messages: mem });
  });

  app.get("/dev-inbox", async (_req, reply) => {
    reply.type("text/html; charset=utf-8");
    return reply.send(DEV_INBOX_HTML);
  });
}
