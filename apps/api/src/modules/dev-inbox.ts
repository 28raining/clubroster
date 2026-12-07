import type { Hono } from "hono";
import { desc } from "drizzle-orm";
import type { AppConfig } from "../config.js";
import type { Database } from "../db/index.js";
import { devEmails } from "../db/schema.js";
import type { EmailSender } from "../lib/email.js";
import type { AppEnv } from "../lib/auth-context.js";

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

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderDevInboxHtml(clubName: string): string {
  const safeClubName = escapeHtml(clubName.trim() || "Club");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeClubName} Email Inbox — ClubRoster</title>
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
      <strong>${safeClubName} Email Inbox</strong>
      <span style="margin-left:10px;font-size:13px;color:#94a3b8;">Auto-refreshes every 3s</span>
    </div>
    <div style="display:flex;gap:14px;align-items:center;">
      <a href="/">Back to ${safeClubName}</a>
      <a href="/calendar.html">Calendar</a>
      <a href="/coach">Coach Deck</a>
      <a href="/admin">Admin</a>
    </div>
  </header>
  <main id="inbox-root">
    <div class="empty">Loading messages...</div>
  </main>
  <script>
    const root = document.getElementById("inbox-root");
    function esc(s) {
      return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
    }
    let lastHash = "";
    async function load() {
      try {
        const res = await fetch("/api/v1/dev/inbox", { cache: "no-store" });
        const data = await res.json();
        const msgs = data.messages || [];
        const hash = msgs.map((m) => m.id).join("|");
        if (hash === lastHash && root.children.length > 0) return;
        lastHash = hash;
        if (msgs.length === 0) {
          root.innerHTML = '<div class="empty">No emails yet. Request a magic link from the club site to see it appear here instantly!</div>';
          return;
        }
        root.innerHTML = msgs.map((m) => {
          const quickBar = (m.code || m.magicVerifyPath) ? \`
            <div class="quick-bar">
              \${m.code ? \`<span><strong>6-Digit Code:</strong></span><span class="code-pill">\${esc(m.code)}</span>\` : ""}
              \${m.magicVerifyPath ? \`<a class="btn" href="\${esc(m.magicVerifyPath)}">Sign In via Magic Link &rarr;</a>\` : ""}
            </div>
          \` : "";
          const frameSrc = esc(m.html || ("<pre style='padding:16px;font-family:sans-serif;white-space:pre-wrap;'>" + esc(m.text) + "</pre>"));
          return \`
            <article class="card">
              <div class="card-head">
                <div>
                  <div class="meta"><strong>To:</strong> \${esc(m.to)} &middot; \${esc(new Date(m.sentAt).toLocaleString())}</div>
                  <h2 class="subject">\${esc(m.subject)}</h2>
                </div>
              </div>
              \${quickBar}
              <iframe class="email-frame" sandbox="allow-same-origin" srcdoc="\${frameSrc}"></iframe>
            </article>
          \`;
        }).join("");
      } catch (err) {
        root.innerHTML = '<div class="empty">Error loading inbox: ' + esc(err.message) + '</div>';
      }
    }
    load();
    setInterval(load, 3000);
  </script>
</body>
</html>`;
}

export function registerDevInboxRoutes(
  app: Hono<AppEnv>,
  deps: { db: Database; config: AppConfig; emailSender: EmailSender },
) {
  const { db, config, emailSender } = deps;
  const enabled = config.NODE_ENV !== "production" || config.DEMO_MODE || config.ENABLE_DEV_INBOX;
  if (!enabled) return;

  app.get("/api/v1/dev/inbox", async (c) => {
    try {
      const rows = await db
        .select()
        .from(devEmails)
        .orderBy(desc(devEmails.createdAt))
        .limit(25);

      if (rows.length > 0) {
        const messages: DevInboxMessage[] = rows.map((r) => ({
          id: r.id,
          to: r.toAddress,
          subject: r.subject,
          html: r.html,
          text: r.text,
          sentAt: r.createdAt.toISOString(),
          ...extractHelpers(`${r.subject}\n${r.text}`),
        }));
        return c.json({ source: "database", messages });
      }
    } catch {
      // Fall back to in-memory inbox if table is unavailable
    }

    const mem: DevInboxMessage[] = emailSender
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
    return c.json({ source: "memory", messages: mem });
  });

  app.get("/dev-inbox", (c) => c.html(renderDevInboxHtml(config.CLUB_NAME)));
}
