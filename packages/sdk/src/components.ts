import {
  defaultClient,
  type ClubEvent,
  type ClubPublicSettings,
  type ClubUser,
  type PasskeyItem,
} from "./client.js";

const BASE_STYLES = `
  .cr-wrap { font-family: var(--cr-font, inherit); color: var(--cr-text, #0f172a); }
  .cr-card {
    background: var(--cr-surface, #ffffff);
    border: 1px solid var(--cr-border, #e2e8f0);
    border-radius: var(--cr-radius, 12px);
    padding: 18px 20px;
    box-shadow: 0 1px 2px rgba(15,23,42,0.04);
  }
  .cr-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    background: var(--cr-accent, #0284c7); color: #fff; border: 1px solid transparent;
    border-radius: 8px; padding: 9px 16px; font-weight: 600; font-size: 14px;
    cursor: pointer; text-decoration: none; transition: opacity 0.15s;
  }
  .cr-btn:hover { opacity: 0.92; }
  .cr-btn:disabled { opacity: 0.55; cursor: not-allowed; }
  .cr-btn-outline {
    background: transparent; color: var(--cr-text, #0f172a);
    border: 1px solid var(--cr-border, #cbd5e1);
  }
  .cr-btn-danger { background: #dc2626; }
  .cr-btn-success { background: #059669; }
  .cr-badge {
    display: inline-block; font-size: 11px; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.05em; padding: 3px 9px; border-radius: 999px;
    background: #f1f5f9; color: #475569;
  }
  .cr-cat-swim { background: #dbeafe; color: #1d4ed8; }
  .cr-cat-bike { background: #dcfce7; color: #15803d; }
  .cr-cat-run { background: #ffedd5; color: #c2410c; }
  .cr-cat-clinic { background: #f3e8ff; color: #7e22ce; }
  .cr-cat-social { background: #fce7f3; color: #be185d; }
  .cr-cat-race { background: #fee2e2; color: #b91c1c; }
  .cr-cat-volunteer { background: #ccfbf1; color: #0f766e; }
  .cr-cat-board { background: #e2e8f0; color: #334155; }
  .cr-cat-program { background: #e0e7ff; color: #4338ca; }
  .cr-cat-other { background: #f1f5f9; color: #475569; }
  .cr-badge-paid { background: #fef3c7; color: #92400e; }
  .cr-badge-active { background: #dcfce7; color: #166534; }
  .cr-badge-warn { background: #fee2e2; color: #991b1b; }
  .cr-hidden-pill {
    display: inline-block; font-style: italic; font-size: 13px;
    background: #f1f5f9; color: #64748b; padding: 1px 8px; border-radius: 6px;
  }
  .cr-workout-box {
    background: #f8fafc; border: 1px solid var(--cr-border, #e2e8f0);
    border-left: 3px solid var(--cr-accent, #0284c7); border-radius: 8px;
    padding: 10px 12px; font-size: 14px; line-height: 1.55; color: #1e293b;
  }
  .cr-workout-label {
    font-size: 11px; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.05em; color: #475569; margin-bottom: 4px;
  }
  .cr-input {
    width: 100%; box-sizing: border-box; padding: 10px 12px; font-size: 14px;
    border: 1px solid var(--cr-border, #cbd5e1); border-radius: 8px; background: #fff;
    font-family: inherit;
  }
  .cr-grid { display: grid; gap: 16px; }
  .cr-muted { color: var(--cr-muted, #64748b); font-size: 14px; }
  .cr-modal-backdrop {
    position: fixed; inset: 0; background: rgba(15,23,42,0.55);
    display: flex; align-items: center; justify-content: center; z-index: 9999; padding: 16px;
  }
  .cr-modal {
    background: #fff; color: #0f172a; border-radius: 14px; max-width: 420px; width: 100%;
    padding: 24px; box-shadow: 0 20px 50px rgba(15,23,42,0.25);
  }
  .cr-alert { padding: 10px 12px; border-radius: 8px; font-size: 13px; margin-top: 10px; }
  .cr-alert-error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
  .cr-alert-ok { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
  .cr-cat-pill-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    border-radius: 999px; padding: 6px 14px; font-weight: 600; font-size: 13px;
    line-height: 1.2; cursor: pointer; border: 1.5px solid var(--cr-pill-color, #0284c7);
    transition: background-color 0.15s ease, color 0.15s ease, opacity 0.15s ease, transform 0.1s ease;
  }
  .cr-cat-pill-btn[aria-pressed="true"] {
    background: var(--cr-pill-color, #0284c7);
    color: #ffffff;
  }
  .cr-cat-pill-btn[aria-pressed="false"] {
    background: transparent;
    color: var(--cr-pill-color, #0284c7);
    opacity: 0.78;
  }
  .cr-cat-pill-btn:hover { opacity: 1; }
  .cr-cat-pill-btn:active { transform: scale(0.98); }
  .cr-toggle-group {
    display: inline-flex; border: 1px solid var(--cr-border, #cbd5e1);
    border-radius: 8px; overflow: hidden; background: #fff;
  }
  .cr-toggle-btn {
    border: none; background: transparent; padding: 6px 12px; font-size: 13px;
    font-weight: 600; color: #475569; cursor: pointer;
  }
  .cr-toggle-btn.active { background: var(--cr-accent, #0284c7); color: #fff; }
  .cr-cal-grid-wrap { margin-top: 28px; }
  .cr-cal-grid {
    display: grid; grid-template-columns: repeat(7, minmax(0, 1fr));
    border-top: 1px solid var(--cr-border, #e2e8f0);
    border-left: 1px solid var(--cr-border, #e2e8f0);
    border-radius: 10px; overflow: hidden; background: #fff;
  }
  .cr-cal-dow {
    padding: 8px 6px; text-align: center; font-size: 12px; font-weight: 700;
    color: #64748b; background: #f8fafc;
    border-right: 1px solid var(--cr-border, #e2e8f0);
    border-bottom: 1px solid var(--cr-border, #e2e8f0);
  }
  .cr-cal-cell {
    min-height: 88px; padding: 6px;
    border-right: 1px solid var(--cr-border, #e2e8f0);
    border-bottom: 1px solid var(--cr-border, #e2e8f0);
    display: flex; flex-direction: column; gap: 4px;
  }
  .cr-cal-cell.outside { background: #f8fafc; color: #94a3b8; }
  .cr-cal-cell.today { background: #f0f9ff; }
  .cr-cal-day { font-size: 12px; font-weight: 700; }
  .cr-cal-pill {
    font-size: 11px; font-weight: 600; padding: 2px 6px; border-radius: 5px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: block;
    text-decoration: none; cursor: pointer;
  }
  .cr-cal-pill.cr-cal-pill-past { opacity: 0.62; }
  .cr-cal-pill.cr-cal-pill-past:hover { opacity: 0.92; }
  .cr-card[id^="event-"] {
    scroll-margin-top: var(--cr-scroll-offset, 84px);
    transition: box-shadow 0.25s ease, border-color 0.25s ease;
  }
  .cr-card[id^="event-"].cr-card-highlight,
  .cr-card[id^="event-"]:target {
    border-color: var(--cr-accent, #0284c7);
    box-shadow: 0 0 0 3px rgba(2, 132, 199, 0.22);
  }
  .cr-event-gallery {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 10px;
  }
  .cr-event-gallery.cr-event-gallery-single {
    grid-template-columns: minmax(0, 1fr);
  }
  .cr-event-gallery img {
    width: 100%;
    max-height: 280px;
    object-fit: cover;
    border-radius: 10px;
    border: 1px solid var(--cr-border, #e2e8f0);
    cursor: zoom-in;
    display: block;
    background: #f8fafc;
  }
  @keyframes cr-shimmer {
    0% { background-position: 200% 0; }
    100% { background-position: -200% 0; }
  }
  .cr-skel {
    background: linear-gradient(90deg, #f1f5f9 25%, #e2e8f0 50%, #f1f5f9 75%);
    background-size: 200% 100%;
    animation: cr-shimmer 1.4s ease-in-out infinite;
    border-radius: 8px;
    display: block;
  }
  .cr-dropdown { position: relative; display: inline-block; }
  .cr-dropdown-menu {
    position: absolute; left: 0; top: calc(100% + 6px); z-index: 50;
    width: min(300px, calc(100vw - 24px)); max-width: calc(100vw - 24px);
    box-sizing: border-box; background: #fff; color: #0f172a;
    border: 1px solid var(--cr-border, #e2e8f0); border-radius: 12px;
    box-shadow: 0 12px 32px rgba(15,23,42,0.12); padding: 14px;
    display: grid; gap: 10px;
  }
  @media (max-width: 640px) {
    .cr-dropdown-menu {
      position: fixed;
      left: 12px;
      right: 12px;
      top: auto;
      bottom: 16px;
      width: auto;
      max-width: none;
      max-height: 80vh;
      overflow-y: auto;
      z-index: 9999;
    }
  }
`;

/**
 * Shows a shimmer skeleton only if the caller did not already provide custom fallback HTML
 * inside the custom element. Prevents flashing plain "Loading..." over custom skeletons.
 */
function showSkeletonIfEmpty(el: HTMLElement, skeletonHtml: string) {
  if (el.innerHTML.trim().length > 0) return;
  el.innerHTML = skeletonHtml;
}

function skeletonCards(count = 3): string {
  return `<div class="cr-wrap cr-grid" aria-busy="true" aria-label="Loading">
    ${Array.from({ length: count })
      .map(
        () => `
      <div class="cr-card" style="display:grid;gap:10px;">
        <div style="display:flex;gap:8px;">
          <span class="cr-skel" style="width:64px;height:20px;border-radius:999px;"></span>
          <span class="cr-skel" style="width:52px;height:20px;border-radius:999px;"></span>
        </div>
        <span class="cr-skel" style="width:65%;height:22px;"></span>
        <span class="cr-skel" style="width:90%;height:14px;"></span>
        <span class="cr-skel" style="width:45%;height:14px;"></span>
      </div>`,
      )
      .join("")}
  </div>`;
}

function injectGlobalStylesOnce() {
  if (document.getElementById("clubroster-sdk-styles")) return;
  const style = document.createElement("style");
  style.id = "clubroster-sdk-styles";
  style.textContent = BASE_STYLES;
  document.head.appendChild(style);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderSafeRichText(str: string): string {
  const escaped = escapeHtml(str);
  return escaped.replace(/https?:\/\/[^\s<>"']+/g, (match) => {
    const clean = match.replace(/[.,;:!?)]+$/, "");
    const trailing = match.slice(clean.length);
    return `<a href="${clean}" target="_blank" rel="noopener noreferrer" style="color:var(--cr-accent,#0284c7);text-decoration:underline;word-break:break-word;">${clean}</a>${trailing}`;
  });
}

function categoryClass(category: string): string {
  const known = new Set([
    "swim",
    "bike",
    "run",
    "clinic",
    "social",
    "race",
    "volunteer",
    "board",
    "program",
    "other",
  ]);
  const slug = known.has(category) ? category : "other";
  return `cr-cat-${slug}`;
}

function formatPrice(cents: number): string {
  if (cents === 0) return "Free for Members";
  return `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatActivityTimeWindow(startsAt?: string | null, endsAt?: string | null): string {
  if (!startsAt && !endsAt) return "";
  const fmtTime = (iso: string) =>
    new Date(iso).toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  if (startsAt && endsAt) return `${fmtTime(startsAt)} – ${fmtTime(endsAt)}`;
  if (startsAt) return `Starts ${fmtTime(startsAt)}`;
  return `Ends ${fmtTime(endsAt!)}`;
}

/**
 * Measures any visible fixed/sticky site navigation bar pinned to the top of the viewport,
 * returning an appropriate scroll offset in pixels (header bottom + 16px breathing room, or
 * 16px if there is no sticky header). Honors an explicit `--cr-scroll-offset` CSS variable
 * on `:root` if the club has configured one.
 */
function detectStickyHeaderOffset(): number {
  try {
    const rootCustom = getComputedStyle(document.documentElement)
      .getPropertyValue("--cr-scroll-offset")
      .trim();
    if (rootCustom) {
      const parsed = parseFloat(rootCustom);
      if (Number.isFinite(parsed) && parsed >= 0) return Math.round(parsed);
    }

    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    let maxBottom = 0;
    const candidates = document.querySelectorAll<HTMLElement>(
      "header, nav, [role='banner'], [class*='header'], [class*='nav'], [id*='header'], [id*='nav'], body > div, body > section",
    );
    const seen = new Set<HTMLElement>();
    candidates.forEach((el) => {
      if (seen.has(el)) return;
      seen.add(el);
      const style = getComputedStyle(el);
      if (style.position !== "fixed" && style.position !== "sticky") return;
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return;
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0 || rect.height >= 240) return;
      if (rect.top > 4 || rect.bottom <= 0) return;
      if (rect.width < vw * 0.5) return;
      if (rect.bottom > maxBottom) maxBottom = rect.bottom;
    });
    return Math.round(maxBottom + 16);
  } catch {
    return 16;
  }
}

function scrollToEventCard(card: HTMLElement): void {
  const offset = detectStickyHeaderOffset();
  const targetTop = Math.max(0, card.getBoundingClientRect().top + window.scrollY - offset);
  window.scrollTo({ top: targetTop, behavior: "smooth" });
  if (card.id) {
    try {
      history.replaceState(null, "", `#${card.id}`);
    } catch {
      // Ignore history API restrictions
    }
  }
  card.classList.remove("cr-card-highlight");
  // Force reflow so rapid repeated clicks retrigger highlight
  void card.offsetWidth;
  card.classList.add("cr-card-highlight");
  window.setTimeout(() => {
    card.classList.remove("cr-card-highlight");
  }, 2000);
}

function openImageLightbox(url: string, alt: string): void {
  injectGlobalStylesOnce();
  const existing = document.getElementById("cr-image-lightbox");
  if (existing) existing.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "cr-image-lightbox";
  backdrop.className = "cr-modal-backdrop";
  backdrop.style.padding = "20px";

  const close = () => {
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };
  document.addEventListener("keydown", onKey);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });

  backdrop.innerHTML = `
    <div style="position:relative;max-width:min(960px,95vw);max-height:90vh;display:flex;flex-direction:column;align-items:center;gap:10px;">
      <button type="button" data-close aria-label="Close image" style="position:absolute;top:-12px;right:-12px;width:36px;height:36px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:20px;line-height:1;cursor:pointer;box-shadow:0 4px 12px rgba(15,23,42,0.2);">&times;</button>
      <img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" style="max-width:100%;max-height:82vh;object-fit:contain;border-radius:12px;background:#fff;box-shadow:0 20px 50px rgba(15,23,42,0.35);" />
      ${alt ? `<div style="color:#f8fafc;font-size:13px;text-align:center;max-width:680px;background:rgba(15,23,42,0.72);padding:6px 12px;border-radius:8px;">${escapeHtml(alt)}</div>` : ""}
    </div>
  `;
  backdrop.querySelector("[data-close]")?.addEventListener("click", close);
  document.body.appendChild(backdrop);
}

function openEventDetailModal(
  ev: ClubEvent,
  user: ClubUser | null,
  opts: { isPast: boolean; onJumpToList?: () => void },
): void {
  injectGlobalStylesOnce();
  const existing = document.getElementById("cr-event-detail-modal");
  if (existing) existing.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "cr-event-detail-modal";
  backdrop.className = "cr-modal-backdrop";

  const close = () => {
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };
  document.addEventListener("keydown", onKey);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });

  const isCanceled = Boolean(ev.canceledAt);
  const detailsHidden = Boolean(ev.detailsHidden);
  const evImages = Array.isArray(ev.images) ? ev.images : [];
  const evActivities = Array.isArray(ev.activities) ? ev.activities : [];

  backdrop.innerHTML = `
    <div class="cr-modal" style="max-width:560px;max-height:88vh;overflow-y:auto;display:flex;flex-direction:column;gap:12px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
        <div>
          <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:6px;">
            ${isCanceled ? `<span class="cr-badge" style="background:#fee2e2;color:#b91c1c;font-weight:700;">CANCELED</span>` : ""}
            ${opts.isPast && !isCanceled ? `<span class="cr-badge" style="background:#e2e8f0;color:#475569;">Past Event</span>` : ""}
            <span class="cr-badge ${categoryClass(ev.category)}">${escapeHtml(ev.category)}</span>
            ${
              ev.membershipRequired && !ev.guestsAllowed
                ? `<span class="cr-badge cr-badge-member">Members Only</span>`
                : `<span class="cr-badge cr-badge-open">Open to Guests</span>`
            }
          </div>
          <h3 style="margin:0;font-size:20px;${isCanceled ? "text-decoration:line-through;color:#64748b;" : ""}">${escapeHtml(ev.title)}</h3>
        </div>
        <button type="button" data-close aria-label="Close" style="background:none;border:none;font-size:22px;cursor:pointer;color:#64748b;line-height:1;">&times;</button>
      </div>

      ${
        opts.isPast
          ? `<div style="padding:10px 12px;border-radius:10px;background:#f1f5f9;border:1px solid #e2e8f0;color:#475569;font-size:13px;">
              This event has already taken place.
            </div>`
          : ""
      }

      ${
        isCanceled && ev.cancelReason
          ? `<div style="padding:10px 12px;border-radius:10px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px;">
              <strong>Canceled:</strong> ${escapeHtml(ev.cancelReason)}
            </div>`
          : ""
      }

      <div class="cr-muted" style="font-size:14px;display:flex;flex-direction:column;gap:4px;">
        ${ev.startsAt ? `<div><strong>When:</strong> ${escapeHtml(formatDateTime(ev.startsAt))}${ev.endsAt ? ` &ndash; ${escapeHtml(new Date(ev.endsAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }))}` : ""}</div>` : ""}
        ${ev.location && !detailsHidden ? `<div><strong>Where:</strong> ${escapeHtml(ev.location)}</div>` : ""}
      </div>

      ${
        !detailsHidden && evImages.length > 0
          ? `<div class="cr-event-gallery ${evImages.length === 1 ? "cr-event-gallery-single" : ""}">
              ${evImages
                .map(
                  (img) =>
                    `<img src="${escapeHtml(img.url)}" alt="${escapeHtml(img.alt || ev.title)}" loading="lazy" data-modal-zoom-img="${escapeHtml(img.url)}" />`,
                )
                .join("")}
            </div>`
          : ""
      }

      ${
        detailsHidden
          ? `<div style="padding:12px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px;color:#475569;">
              Event details and location are visible to signed-in members.
              <div style="margin-top:8px;">
                <button type="button" class="cr-btn" style="padding:6px 12px;font-size:13px;" data-modal-signin>Sign in to view details</button>
              </div>
            </div>`
          : `
            ${ev.description ? `<div style="font-size:14px;line-height:1.6;color:#334155;">${renderSafeRichText(ev.description)}</div>` : ""}
            ${
              evActivities.length > 0
                ? `<div style="display:flex;flex-direction:column;gap:6px;">
                    <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#64748b;">Activities</div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      ${evActivities
                        .map((a) => {
                          const tw = formatActivityTimeWindow(a.startsAt, a.endsAt);
                          const memBadge =
                            ev.guestsAllowed && a.effectiveMembershipRequired === true
                              ? " · Members Only"
                              : "";
                          return `<span class="cr-badge" style="background:#f1f5f9;color:#0f172a;border:1px solid #e2e8f0;font-weight:600;">${escapeHtml(a.name)} · ${formatPrice(a.priceCents)}${tw ? ` · ${escapeHtml(tw)}` : ""}${escapeHtml(memBadge)}</span>`;
                        })
                        .join("")}
                    </div>
                  </div>`
                : ""
            }
            ${
              user && ev.workoutNotes
                ? `<div style="padding:10px 12px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;">
                    <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#475569;margin-bottom:4px;">Workout Notes</div>
                    <div style="font-size:13px;line-height:1.5;color:#334155;white-space:pre-line;">${escapeHtml(ev.workoutNotes)}</div>
                  </div>`
                : ""
            }
          `
      }

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;flex-wrap:wrap;">
        ${
          !opts.isPast && opts.onJumpToList
            ? `<button type="button" class="cr-btn" data-jump-list>Show on Calendar &amp; Register</button>`
            : ""
        }
        <button type="button" class="cr-btn cr-btn-outline" data-close>Close</button>
      </div>
    </div>
  `;

  backdrop.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", close));
  backdrop.querySelectorAll<HTMLImageElement>("[data-modal-zoom-img]").forEach((img) => {
    img.addEventListener("click", () => {
      openImageLightbox(img.getAttribute("data-modal-zoom-img")!, img.getAttribute("alt") ?? "");
    });
  });
  backdrop.querySelector("[data-modal-signin]")?.addEventListener("click", () => {
    close();
    openLoginModal();
  });
  backdrop.querySelector("[data-jump-list]")?.addEventListener("click", () => {
    close();
    opts.onJumpToList?.();
  });

  document.body.appendChild(backdrop);
}

function toSafeCheckoutTarget(url: string): string {
  if (url.includes("/api/v1/billing/mock-checkout/")) {
    try {
      const u = new URL(url);
      return `${u.pathname}${u.search}`;
    } catch {
      return url;
    }
  }
  return url;
}

const PASSKEY_PROMPT_DISMISSED_KEY = "cr_passkey_prompt_dismissed";

function isPasskeyPromptDismissed(): boolean {
  try {
    return localStorage.getItem(PASSKEY_PROMPT_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

function dismissPasskeyPrompt(): void {
  try {
    localStorage.setItem(PASSKEY_PROMPT_DISMISSED_KEY, "1");
  } catch {
    // Ignore storage errors (private mode, etc.)
  }
}

export function openLoginModal(onSuccess?: () => void, prefillEmail = "") {
  injectGlobalStylesOnce();
  const existing = document.getElementById("cr-login-modal");
  if (existing) existing.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "cr-login-modal";
  backdrop.className = "cr-modal-backdrop";

  let step: "email" | "code" | "passkey-offer" = "email";
  let email = prefillEmail;
  let message = "";
  let devInboxNotice: { text: string; url: string; isFallback: boolean } | null = null;
  let error = "";
  let busy = false;
  let passkeyAbort: AbortController | null = null;
  const passkeysSupported = defaultClient.isPasskeySupported();

  const closeModal = () => {
    passkeyAbort?.abort();
    backdrop.remove();
  };

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal();
  });

  const render = () => {
    const title = step === "passkey-offer" ? "You're signed in!" : "Member Sign In";
    backdrop.innerHTML = `
      <div class="cr-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 style="margin:0;font-size:19px;">${title}</h3>
          <button type="button" data-close style="background:none;border:none;font-size:20px;cursor:pointer;color:#64748b;">&times;</button>
        </div>
        ${
          step === "email"
            ? `
          ${
            passkeysSupported
              ? `
            <div style="margin-bottom:14px;">
              <div style="display:flex;gap:8px;">
                <button type="button" class="cr-btn" data-passkey-login ${busy ? "disabled" : ""} style="flex:1;background:#0f172a;">
                  ${busy ? "Waiting for passkey..." : "Sign in with Passkey (Face ID / Touch ID)"}
                </button>
                ${
                  busy
                    ? `<button type="button" class="cr-btn cr-btn-outline" data-passkey-cancel>Cancel</button>`
                    : ""
                }
              </div>
              <div class="cr-muted" style="text-align:center;margin-top:10px;font-size:12px;">— or sign in with an email link —</div>
            </div>
          `
              : ""
          }
          <p class="cr-muted" style="margin-top:0;">Enter your email — we'll send a magic link and 6-digit code. You'll stay signed in for 90 days.</p>
          <form data-email-form>
            <input class="cr-input" type="email" name="email" placeholder="you@example.com" value="${escapeHtml(email)}" required autofocus />
            <div style="margin-top:12px;display:flex;gap:8px;justify-content:flex-end;">
              <button type="submit" class="cr-btn" ${busy ? "disabled" : ""} style="width:100%;">
                ${busy ? "Sending..." : "Send Magic Link &amp; Code"}
              </button>
            </div>
          </form>
        `
            : step === "code"
              ? `
          ${
            devInboxNotice
              ? `
            <div style="background:${devInboxNotice.isFallback ? "#fffbeb" : "#f0f9ff"};border:1px solid ${devInboxNotice.isFallback ? "#fcd34d" : "#bae6fd"};color:${devInboxNotice.isFallback ? "#92400e" : "#075985"};border-radius:10px;padding:12px 14px;margin-bottom:14px;font-size:13px;line-height:1.5;">
              <div style="font-weight:700;margin-bottom:4px;">${devInboxNotice.isFallback ? "Email Delivery Fallback Active" : "Local / Demo Inbox Active"}</div>
              <div>${escapeHtml(devInboxNotice.text)}</div>
              <div style="margin-top:8px;">
                <a href="${escapeHtml(devInboxNotice.url)}" target="_blank" rel="noopener" class="cr-btn" style="padding:6px 12px;font-size:12px;">Open ${escapeHtml(devInboxNotice.url)} &rarr;</a>
              </div>
            </div>
          `
              : `<p class="cr-muted" style="margin-top:0;">Check <strong>${escapeHtml(email)}</strong>! Click the link in your email or paste the 6-digit code below:</p>`
          }
          <form data-code-form>
            <input class="cr-input" type="text" inputmode="numeric" pattern="\\d{6}" maxlength="6" name="code" placeholder="123456" style="font-size:22px;letter-spacing:0.25em;text-align:center;" required autofocus />
            <div style="margin-top:12px;display:flex;gap:8px;">
              <button type="button" data-back class="cr-btn cr-btn-outline" ${busy ? "disabled" : ""}>Back</button>
              <button type="submit" class="cr-btn" ${busy ? "disabled" : ""} style="flex:1;">
                ${busy ? "Verifying..." : "Verify Code"}
              </button>
            </div>
          </form>
        `
              : `
          <p class="cr-muted" style="margin-top:0;line-height:1.55;">
            Save a <strong>Passkey (Face ID / Touch ID)</strong> on this device for 1-tap sign-in next time — no email codes needed.
          </p>
          <div style="display:flex;gap:8px;margin-top:14px;">
            <button type="button" class="cr-btn" data-save-passkey ${busy ? "disabled" : ""} style="flex:1;background:#0f172a;">
              ${busy ? "Waiting for passkey..." : "Save Passkey"}
            </button>
            ${
              busy
                ? `<button type="button" class="cr-btn cr-btn-outline" data-passkey-cancel>Cancel</button>`
                : `<button type="button" class="cr-btn cr-btn-outline" data-skip-passkey>Skip</button>`
            }
          </div>
        `
        }
        ${message ? `<div class="cr-alert cr-alert-ok">${escapeHtml(message)}</div>` : ""}
        ${error ? `<div class="cr-alert cr-alert-error">${escapeHtml(error)}</div>` : ""}
      </div>
    `;

    backdrop.querySelector("[data-close]")?.addEventListener("click", closeModal);

    backdrop.querySelector("[data-passkey-cancel]")?.addEventListener("click", () => {
      passkeyAbort?.abort();
    });

    backdrop.querySelector("[data-passkey-login]")?.addEventListener("click", async () => {
      const emailInput = backdrop.querySelector<HTMLInputElement>("input[name=email]");
      email = emailInput?.value.trim() ?? email;
      error = "";
      message = "";
      busy = true;
      passkeyAbort = new AbortController();
      render();
      try {
        await defaultClient.loginWithPasskey(email || undefined, passkeyAbort.signal);
        passkeyAbort = null;
        backdrop.remove();
        onSuccess?.();
      } catch (err) {
        passkeyAbort = null;
        busy = false;
        error = (err as Error).message;
        render();
      }
    });

    backdrop.querySelector("[data-email-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      email = new FormData(form).get("email")?.toString().trim() ?? "";
      error = "";
      message = "";
      devInboxNotice = null;
      busy = true;
      render();
      try {
        const res = await defaultClient.requestMagicLink(email);
        busy = false;
        step = "code";
        if (res.fallbackToDevInbox && res.devInboxUrl) {
          devInboxNotice = {
            text: res.message,
            url: res.devInboxUrl,
            isFallback: true,
          };
          message = "";
        } else if (res.devInboxAvailable && res.devInboxUrl) {
          devInboxNotice = {
            text: "Emails on this site go to the built-in test inbox instead of external email.",
            url: res.devInboxUrl,
            isFallback: false,
          };
          message = "Magic link & 6-digit code sent!";
        } else {
          message = "Magic link & 6-digit code sent!";
        }
        render();
      } catch (err) {
        busy = false;
        error = (err as Error).message;
        render();
      }
    });

    backdrop.querySelector("[data-back]")?.addEventListener("click", () => {
      step = "email";
      error = "";
      message = "";
      devInboxNotice = null;
      render();
    });

    backdrop.querySelector("[data-code-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const code = new FormData(form).get("code")?.toString().trim() ?? "";
      error = "";
      message = "";
      busy = true;
      render();
      try {
        await defaultClient.verifyCode(email, code);
        busy = false;
        onSuccess?.();

        let shouldOfferPasskey = false;
        if (!isPasskeyPromptDismissed()) {
          try {
            const platformReady = await defaultClient.isPlatformPasskeyAvailable();
            if (platformReady) {
              const existingPasskeys = await defaultClient.listPasskeys();
              shouldOfferPasskey = existingPasskeys.length === 0;
            }
          } catch {
            shouldOfferPasskey = false;
          }
        }

        if (shouldOfferPasskey) {
          step = "passkey-offer";
          devInboxNotice = null;
          message = "";
          error = "";
          render();
        } else {
          backdrop.remove();
        }
      } catch (err) {
        busy = false;
        error = (err as Error).message;
        render();
      }
    });

    backdrop.querySelector("[data-skip-passkey]")?.addEventListener("click", () => {
      dismissPasskeyPrompt();
      closeModal();
    });

    backdrop.querySelector("[data-save-passkey]")?.addEventListener("click", async () => {
      error = "";
      message = "";
      busy = true;
      passkeyAbort = new AbortController();
      render();
      try {
        await defaultClient.registerPasskey(undefined, passkeyAbort.signal);
        passkeyAbort = null;
        busy = false;
        message = "Passkey saved! Next time you can sign in with 1 tap.";
        render();
        setTimeout(() => backdrop.remove(), 1100);
      } catch (err) {
        passkeyAbort = null;
        busy = false;
        error = (err as Error).message;
        render();
      }
    });
  };

  render();
  document.body.appendChild(backdrop);
}

function openGuestRegisterModal(
  ev: ClubEvent,
  defaultWaiverText: string,
  opts: {
    onRegistered?: () => void;
    onSwitchToMemberSignIn?: () => void;
  } = {},
) {
  injectGlobalStylesOnce();
  const existing = document.getElementById("cr-guest-register-modal");
  if (existing) existing.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "cr-guest-register-modal";
  backdrop.className = "cr-modal-backdrop";

  let firstName = "";
  let lastName = "";
  let email = "";
  let phone = "";
  let waiverAccepted = false;
  let busy = false;
  let error = "";
  let completedStatus: string | null = null;
  let alreadyRegistered = false;

  const closeModal = () => backdrop.remove();
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop && !busy) closeModal();
  });

  const waiverTextToShow =
    ev.guestWaiverText?.trim() ||
    (!ev.guestWaiverFileUrl ? defaultWaiverText : "");

  const evActivities = (ev.activities ?? []).filter((a) => a.effectiveMembershipRequired !== true);
  let selectedActivityId = evActivities[0]?.id ?? "";

  const render = () => {
    const chosenAct = evActivities.find((a) => a.id === selectedActivityId) ?? null;
    const guestPriceCents = chosenAct
      ? (chosenAct.effectiveGuestPriceCents ?? chosenAct.guestPriceCents ?? chosenAct.priceCents)
      : (ev.effectiveGuestPriceCents ?? ev.guestPriceCents ?? ev.priceCents);
    const chosenSpots = chosenAct ? chosenAct.spotsRemaining : ev.spotsRemaining;
    const chosenWlSpots = chosenAct
      ? (chosenAct.waitlistSpotsRemaining ?? ev.waitlistSpotsRemaining ?? 0)
      : (ev.waitlistSpotsRemaining ?? 0);
    const chosenIsFull = chosenSpots === 0;
    const canJoinWl = chosenIsFull && chosenWlSpots > 0;
    const blockedFull = chosenIsFull && !canJoinWl;
    const submitLabel = blockedFull
      ? "Event Full"
      : canJoinWl
        ? "Sign Waiver & Join Waitlist"
        : guestPriceCents > 0
          ? `Sign Waiver & Pay (${formatPrice(guestPriceCents)})`
          : "Sign Waiver & Register";

    backdrop.innerHTML = `
      <div class="cr-modal" style="max-width:520px;max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;">
          <div>
            <h3 style="margin:0;font-size:19px;">Guest Registration</h3>
            <div class="cr-muted" style="font-size:13px;margin-top:3px;">
              ${escapeHtml(ev.title)}${ev.startsAt ? ` &middot; ${escapeHtml(formatDateTime(ev.startsAt))}` : ""}
            </div>
          </div>
          <button type="button" data-close style="background:none;border:none;font-size:20px;cursor:pointer;color:#64748b;">&times;</button>
        </div>

        ${
          completedStatus
            ? `
          <div style="padding:14px;border-radius:10px;background:#f0fdf4;border:1px solid #bbf7d0;color:#166534;margin-bottom:14px;">
            <strong>${
              alreadyRegistered
                ? "You're already registered!"
                : completedStatus === "waitlisted"
                  ? "You're on the waitlist!"
                  : "You're registered!"
            }</strong>
            <div style="margin-top:6px;font-size:14px;">
              ${
                completedStatus === "waitlisted"
                  ? `We've recorded your waiver and added <strong>${escapeHtml(firstName)} ${escapeHtml(lastName)}</strong> to the waitlist for <strong>${escapeHtml(ev.title)}</strong>. We'll email ${escapeHtml(email)} if a spot opens.`
                  : `Your waiver has been recorded and <strong>${escapeHtml(firstName)} ${escapeHtml(lastName)}</strong> is confirmed for <strong>${escapeHtml(ev.title)}</strong>${ev.location ? ` at ${escapeHtml(ev.location)}` : ""}. A confirmation was sent to ${escapeHtml(email)}.`
              }
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;">
            <button type="button" class="cr-btn" data-close>Done</button>
          </div>
        `
            : `
          <div class="cr-muted" style="font-size:13px;margin-bottom:12px;">
            Already a club member?
            <button type="button" data-member-signin style="background:none;border:none;padding:0;color:var(--cr-primary,#0284c7);font-weight:600;cursor:pointer;text-decoration:underline;">Sign in for 1-click registration</button>
          </div>

          <form data-guest-form style="display:flex;flex-direction:column;gap:10px;">
            ${
              evActivities.length > 0
                ? `
              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">Select Activity *</label>
                <select class="cr-input" name="activityId" data-guest-act-select required>
                  ${evActivities
                    .map((a) => {
                      const ap = a.effectiveGuestPriceCents ?? a.guestPriceCents ?? a.priceCents;
                      const spots = a.spotsRemaining != null ? ` · ${a.spotsRemaining} spots left` : "";
                      const timeWindow = formatActivityTimeWindow(a.startsAt, a.endsAt);
                      const timeStr = timeWindow ? ` · ${timeWindow}` : "";
                      return `<option value="${escapeHtml(a.id)}" ${a.id === selectedActivityId ? "selected" : ""}>${escapeHtml(a.name)} (${formatPrice(ap)}${timeStr}${spots})</option>`;
                    })
                    .join("")}
                </select>
              </div>
            `
                : ""
            }
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">First Name *</label>
                <input class="cr-input" name="firstName" value="${escapeHtml(firstName)}" required />
              </div>
              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">Last Name *</label>
                <input class="cr-input" name="lastName" value="${escapeHtml(lastName)}" required />
              </div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">Email *</label>
                <input class="cr-input" type="email" name="email" placeholder="you@example.com" value="${escapeHtml(email)}" required />
              </div>
              <div>
                <label style="display:block;font-size:12px;font-weight:600;margin-bottom:4px;">Phone (optional)</label>
                <input class="cr-input" type="tel" name="phone" value="${escapeHtml(phone)}" />
              </div>
            </div>

            <div style="margin-top:4px;padding:12px;border-radius:10px;border:1px solid var(--cr-border,#e2e8f0);background:#f8fafc;">
              <div style="font-size:13px;font-weight:700;margin-bottom:6px;">Event Liability Waiver</div>
              ${
                ev.guestWaiverFileUrl
                  ? `
                <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:${waiverTextToShow ? "8px" : "0"};">
                  <div>
                    <a href="${escapeHtml(ev.guestWaiverFileUrl)}" target="_blank" rel="noopener noreferrer" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;">
                      Open Waiver PDF (${escapeHtml(ev.guestWaiverFileName || "event-waiver.pdf")}) &#8599;
                    </a>
                  </div>
                  <iframe src="${escapeHtml(ev.guestWaiverFileUrl)}" title="Event Waiver PDF" style="width:100%;height:220px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;"></iframe>
                </div>
              `
                  : ""
              }
              ${
                waiverTextToShow
                  ? `
                <div style="max-height:140px;overflow-y:auto;padding:10px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;line-height:1.5;color:#334155;white-space:pre-line;">${escapeHtml(waiverTextToShow)}</div>
              `
                  : ""
              }
              <label style="display:flex;align-items:flex-start;gap:8px;margin-top:10px;font-size:13px;cursor:pointer;">
                <input type="checkbox" name="waiverAccepted" ${waiverAccepted ? "checked" : ""} required style="margin-top:2px;" />
                <span>I have read and agree to the liability waiver for <strong>${escapeHtml(ev.title)}</strong>.</span>
              </label>
            </div>

            ${error ? `<div style="color:#b91c1c;font-size:13px;padding:8px 10px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">${escapeHtml(error)}</div>` : ""}

            <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:4px;">
              <button type="button" class="cr-btn cr-btn-outline" data-close ${busy ? "disabled" : ""}>Cancel</button>
              <button type="submit" class="cr-btn" ${busy || blockedFull ? "disabled" : ""}>
                ${busy ? "Submitting..." : submitLabel}
              </button>
            </div>
          </form>
        `
        }
      </div>
    `;

    backdrop.querySelectorAll("[data-close]").forEach((el) => {
      el.addEventListener("click", () => {
        if (!busy) closeModal();
      });
    });

    backdrop.querySelector("[data-member-signin]")?.addEventListener("click", () => {
      closeModal();
      opts.onSwitchToMemberSignIn?.();
    });

    backdrop.querySelector<HTMLSelectElement>("[data-guest-act-select]")?.addEventListener("change", (e) => {
      selectedActivityId = (e.currentTarget as HTMLSelectElement).value;
      const formEl = backdrop.querySelector<HTMLFormElement>("[data-guest-form]");
      if (formEl) {
        const fd = new FormData(formEl);
        firstName = String(fd.get("firstName") ?? firstName);
        lastName = String(fd.get("lastName") ?? lastName);
        email = String(fd.get("email") ?? email);
        phone = String(fd.get("phone") ?? phone);
        waiverAccepted = fd.get("waiverAccepted") === "on";
      }
      render();
    });

    backdrop.querySelector<HTMLFormElement>("[data-guest-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      firstName = String(fd.get("firstName") ?? "").trim();
      lastName = String(fd.get("lastName") ?? "").trim();
      email = String(fd.get("email") ?? "").trim().toLowerCase();
      phone = String(fd.get("phone") ?? "").trim();
      if (evActivities.length > 0) {
        selectedActivityId = String(fd.get("activityId") ?? selectedActivityId).trim();
      }
      waiverAccepted = fd.get("waiverAccepted") === "on";

      if (!waiverAccepted) {
        error = "Please agree to the liability waiver before registering.";
        render();
        return;
      }

      busy = true;
      error = "";
      render();
      try {
        const res = await defaultClient.registerEventGuest(ev.id, {
          firstName,
          lastName,
          email,
          ...(phone ? { phone } : {}),
          ...(selectedActivityId ? { activityId: selectedActivityId } : {}),
          waiverAccepted: true,
        });
        busy = false;
        if (res.requiresPayment && res.checkoutUrl) {
          window.location.href = toSafeCheckoutTarget(res.checkoutUrl);
          return;
        }
        alreadyRegistered = Boolean(res.alreadyRegistered);
        completedStatus = res.registration?.status ?? "confirmed";
        opts.onRegistered?.();
        render();
      } catch (err) {
        busy = false;
        error = (err as Error).message;
        render();
      }
    });
  };

  render();
  document.body.appendChild(backdrop);
}

function openMemberWaiverModal(
  ev: ClubEvent,
  defaultWaiverText: string,
  onAccept: () => Promise<void>,
) {
  injectGlobalStylesOnce();
  const existing = document.getElementById("cr-member-waiver-modal");
  if (existing) existing.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "cr-member-waiver-modal";
  backdrop.className = "cr-modal-backdrop";

  let waiverAccepted = false;
  let busy = false;
  let error = "";

  const closeModal = () => backdrop.remove();
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop && !busy) closeModal();
  });

  const waiverTextToShow =
    ev.guestWaiverText?.trim() ||
    (!ev.guestWaiverFileUrl ? defaultWaiverText : "");

  const render = () => {
    const isFull = ev.spotsRemaining === 0;
    const canJoinWl = isFull && (ev.waitlistSpotsRemaining ?? 0) > 0;
    const submitLabel = canJoinWl
      ? "Agree & Join Waitlist"
      : ev.priceCents > 0
        ? `Agree & Pay (${formatPrice(ev.priceCents)})`
        : "Agree & Register";

    backdrop.innerHTML = `
      <div class="cr-modal" style="max-width:520px;max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;">
          <div>
            <h3 style="margin:0;font-size:19px;">Event Waiver Required</h3>
            <div class="cr-muted" style="font-size:13px;margin-top:3px;">
              ${escapeHtml(ev.title)}${ev.startsAt ? ` &middot; ${escapeHtml(formatDateTime(ev.startsAt))}` : ""}
            </div>
          </div>
          <button type="button" data-close style="background:none;border:none;font-size:20px;cursor:pointer;color:#64748b;">&times;</button>
        </div>

        <form data-member-waiver-form style="display:flex;flex-direction:column;gap:12px;">
          <div style="padding:12px;border-radius:10px;border:1px solid var(--cr-border,#e2e8f0);background:#f8fafc;">
            ${
              ev.guestWaiverFileUrl
                ? `
              <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:${waiverTextToShow ? "8px" : "0"};">
                <div>
                  <a href="${escapeHtml(ev.guestWaiverFileUrl)}" target="_blank" rel="noopener noreferrer" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;">
                    Open Waiver PDF (${escapeHtml(ev.guestWaiverFileName || "event-waiver.pdf")}) &#8599;
                  </a>
                </div>
                <iframe src="${escapeHtml(ev.guestWaiverFileUrl)}" title="Event Waiver PDF" style="width:100%;height:240px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;"></iframe>
              </div>
            `
                : ""
            }
            ${
              waiverTextToShow
                ? `
              <div style="max-height:180px;overflow-y:auto;padding:10px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;line-height:1.5;color:#334155;white-space:pre-line;">${escapeHtml(waiverTextToShow)}</div>
            `
                : ""
            }
            <label style="display:flex;align-items:flex-start;gap:8px;margin-top:10px;font-size:13px;cursor:pointer;">
              <input type="checkbox" name="waiverAccepted" ${waiverAccepted ? "checked" : ""} required style="margin-top:2px;" />
              <span>I have read and agree to the event waiver for <strong>${escapeHtml(ev.title)}</strong>.</span>
            </label>
          </div>

          ${error ? `<div style="color:#b91c1c;font-size:13px;padding:8px 10px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">${escapeHtml(error)}</div>` : ""}

          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="cr-btn cr-btn-outline" data-close ${busy ? "disabled" : ""}>Cancel</button>
            <button type="submit" class="cr-btn" ${busy ? "disabled" : ""}>
              ${busy ? "Registering..." : submitLabel}
            </button>
          </div>
        </form>
      </div>
    `;

    backdrop.querySelectorAll("[data-close]").forEach((el) => {
      el.addEventListener("click", () => {
        if (!busy) closeModal();
      });
    });

    backdrop.querySelector<HTMLFormElement>("[data-member-waiver-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      waiverAccepted = fd.get("waiverAccepted") === "on";
      if (!waiverAccepted) {
        error = "Please agree to the event waiver before registering.";
        render();
        return;
      }
      busy = true;
      error = "";
      render();
      try {
        await onAccept();
        closeModal();
      } catch (err) {
        busy = false;
        error = (err as Error).message;
        render();
      }
    });
  };

  render();
  document.body.appendChild(backdrop);
}

function renderCustomFieldControl(
  f: {
    key: string;
    label: string;
    type?: "text" | "select" | "tel" | "email" | "date";
    options?: string[];
    placeholder?: string;
    required?: boolean;
  },
  currentValue = "",
): string {
  const nameAttr = `cf_${escapeHtml(f.key)}`;
  if (f.type === "select" && f.options && f.options.length > 0) {
    return `
      <div>
        <label style="font-weight:600;display:block;margin-bottom:4px;">${escapeHtml(f.label)}</label>
        <select class="cr-input" name="${nameAttr}" ${f.required ? "required" : ""}>
          <option value="">Select...</option>
          ${f.options
            .map(
              (opt) =>
                `<option value="${escapeHtml(opt)}" ${currentValue === opt ? "selected" : ""}>${escapeHtml(opt)}</option>`,
            )
            .join("")}
        </select>
      </div>
    `;
  }
  const inputType =
    f.type === "tel" || f.type === "email" || f.type === "date" ? f.type : "text";
  return `
    <div>
      <label style="font-weight:600;display:block;margin-bottom:4px;">${escapeHtml(f.label)}</label>
      <input class="cr-input" type="${inputType}" name="${nameAttr}" placeholder="${escapeHtml(f.placeholder ?? "")}" value="${escapeHtml(currentValue)}" ${f.required ? "required" : ""} />
    </div>
  `;
}

function openMemberGuestsModal(
  ev: ClubEvent,
  opts: {
    mode: "register_with_guests" | "guests_only";
    defaultWaiverText: string;
    onComplete: () => void;
  },
) {
  injectGlobalStylesOnce();
  const existing = document.getElementById("cr-member-guests-modal");
  if (existing) existing.remove();

  const backdrop = document.createElement("div");
  backdrop.id = "cr-member-guests-modal";
  backdrop.className = "cr-modal-backdrop";

  const evActivities = ev.activities ?? [];
  const hasActivities = evActivities.length > 0;
  const allowMultiActs = Boolean(ev.allowMultipleActivities);
  const alreadyActIds = new Set(
    (ev.myRegistrations ?? [])
      .filter((r) => r.status === "confirmed" || r.status === "waitlisted" || r.status === "waitlist_offered")
      .map((r) => r.activityId)
      .filter((x): x is string => Boolean(x)),
  );
  const availableMemberActs = hasActivities
    ? evActivities.filter((a) => !alreadyActIds.has(a.id))
    : [];
  const defaultActId = availableMemberActs[0]?.id ?? evActivities[0]?.id ?? "";

  const guestPriceCentsFallback = ev.effectiveGuestPriceCents ?? ev.guestPriceCents ?? ev.priceCents;
  const existingGuestCount = (ev.myGuests ?? []).filter(
    (g) => g.status === "confirmed" || g.status === "waitlisted" || g.status === "waitlist_offered",
  ).length;
  const maxRemaining =
    ev.maxGuestsPerMember != null
      ? Math.max(0, ev.maxGuestsPerMember - existingGuestCount)
      : 10;

  let selectedActIds: string[] =
    opts.mode === "register_with_guests" && hasActivities && defaultActId ? [defaultActId] : [];
  let guests: Array<{ firstName: string; lastName: string; email: string; activityId: string }> =
    opts.mode === "guests_only"
      ? [{ firstName: "", lastName: "", email: "", activityId: evActivities[0]?.id ?? "" }]
      : [];
  let waiverAccepted = false;
  let busy = false;
  let error = "";

  const closeModal = () => backdrop.remove();
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop && !busy) closeModal();
  });

  const waiverTextToShow =
    ev.guestWaiverText?.trim() || (!ev.guestWaiverFileUrl ? opts.defaultWaiverText : "");

  const getGuestPrice = (actId: string): number => {
    if (hasActivities) {
      const a = evActivities.find((x) => x.id === actId) ?? evActivities[0];
      return a ? (a.effectiveGuestPriceCents ?? a.guestPriceCents ?? a.priceCents) : guestPriceCentsFallback;
    }
    return guestPriceCentsFallback;
  };

  const syncGuestInputsFromDom = () => {
    guests = guests.map((g, idx) => {
      const fn = backdrop.querySelector<HTMLInputElement>(`[data-g-first="${idx}"]`)?.value ?? g.firstName;
      const ln = backdrop.querySelector<HTMLInputElement>(`[data-g-last="${idx}"]`)?.value ?? g.lastName;
      const em = backdrop.querySelector<HTMLInputElement>(`[data-g-email="${idx}"]`)?.value ?? g.email;
      const act = backdrop.querySelector<HTMLSelectElement>(`[data-g-act="${idx}"]`)?.value ?? g.activityId;
      return { firstName: fn, lastName: ln, email: em, activityId: act };
    });
    const wEl = backdrop.querySelector<HTMLInputElement>("[data-mg-waiver]");
    if (wEl) waiverAccepted = wEl.checked;
  };

  const render = () => {
    const memberCost =
      opts.mode !== "register_with_guests"
        ? 0
        : hasActivities
          ? selectedActIds.reduce((sum, aid) => {
              const a = evActivities.find((x) => x.id === aid);
              return sum + (a?.priceCents ?? 0);
            }, 0)
          : ev.priceCents;
    const guestsCost = guests.reduce((sum, g) => sum + getGuestPrice(g.activityId), 0);
    const totalCents = memberCost + guestsCost;
    const canAddMore = Boolean(ev.allowMemberGuests) && guests.length < maxRemaining;

    const title = opts.mode === "guests_only" ? "Bring a Guest" : "Register for Event";
    const totalSpots = (opts.mode === "register_with_guests" ? Math.max(1, selectedActIds.length) : 0) + guests.length;
    const submitLabel =
      totalCents > 0
        ? `Checkout (${formatPrice(totalCents)})`
        : opts.mode === "guests_only"
          ? `Add ${guests.length} Guest${guests.length === 1 ? "" : "s"}`
          : totalSpots > 1
            ? `Confirm (${totalSpots} Spots)`
            : "Confirm Registration";

    backdrop.innerHTML = `
      <div class="cr-modal" style="max-width:520px;max-height:90vh;overflow-y:auto;">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:10px;">
          <div>
            <h3 style="margin:0;font-size:19px;">${title}</h3>
            <div class="cr-muted" style="font-size:13px;margin-top:3px;">
              ${escapeHtml(ev.title)}${ev.startsAt ? ` &middot; ${escapeHtml(formatDateTime(ev.startsAt))}` : ""}
            </div>
          </div>
          <button type="button" data-close style="background:none;border:none;font-size:20px;cursor:pointer;color:#64748b;">&times;</button>
        </div>

        <form data-mg-form style="display:flex;flex-direction:column;gap:12px;">
          ${
            opts.mode === "register_with_guests" && hasActivities
              ? `
            <div style="display:flex;flex-direction:column;gap:8px;">
              <strong style="font-size:14px;">${allowMultiActs ? "Choose Your Activity / Activities" : "Choose Your Activity"}</strong>
              ${availableMemberActs
                .map((act) => {
                  const checked = selectedActIds.includes(act.id);
                  const spotsText =
                    act.capacity != null
                      ? act.spotsRemaining === 0
                        ? (act.waitlistSpotsRemaining ?? 0) > 0
                          ? `Full (Waitlist open · ${act.waitlistSpotsRemaining} left)`
                          : "Full"
                        : `${act.spotsRemaining} of ${act.capacity} spots left`
                      : act.confirmedCount != null
                        ? `${act.confirmedCount} going`
                        : "";
                  return `
                    <label style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:10px;border:1px solid ${checked ? "var(--cr-primary,#0284c7)" : "#e2e8f0"};background:${checked ? "#f0f9ff" : "#fff"};cursor:pointer;">
                      <div style="display:flex;gap:8px;align-items:flex-start;">
                        <input
                          type="${allowMultiActs ? "checkbox" : "radio"}"
                          name="memberActivity"
                          value="${escapeHtml(act.id)}"
                          data-member-act="${escapeHtml(act.id)}"
                          ${checked ? "checked" : ""}
                          style="margin-top:3px;"
                        />
                        <div>
                          <div style="font-weight:600;font-size:14px;">
                            ${escapeHtml(act.name)}
                            ${act.effectiveMembershipRequired === true ? `<span class="cr-badge" style="margin-left:6px;background:#f1f5f9;color:#475569;font-size:10px;">Members Only</span>` : ""}
                          </div>
                          ${formatActivityTimeWindow(act.startsAt, act.endsAt) ? `<div class="cr-muted" style="font-size:12px;">${escapeHtml(formatActivityTimeWindow(act.startsAt, act.endsAt))}</div>` : ""}
                          ${act.description ? `<div class="cr-muted" style="font-size:12px;">${escapeHtml(act.description)}</div>` : ""}
                          ${spotsText ? `<div class="cr-muted" style="font-size:12px;">${escapeHtml(spotsText)}</div>` : ""}
                        </div>
                      </div>
                      <span class="cr-badge ${act.priceCents > 0 ? "cr-badge-paid" : "cr-badge-active"}">${formatPrice(act.priceCents)}</span>
                    </label>
                  `;
                })
                .join("")}
            </div>
          `
              : opts.mode === "register_with_guests"
                ? `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:14px;">
              <strong>Your Member Spot</strong>
              <span class="cr-badge ${ev.priceCents > 0 ? "cr-badge-paid" : "cr-badge-active"}">${formatPrice(ev.priceCents)}</span>
            </div>
          `
                : ""
          }

          ${
            ev.allowMemberGuests
              ? `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div>
                <strong style="font-size:14px;">Guests${!hasActivities ? ` (${formatPrice(guestPriceCentsFallback)} each)` : ""}</strong>
                ${ev.maxGuestsPerMember != null ? `<span class="cr-muted" style="font-size:12px;margin-left:6px;">Max ${ev.maxGuestsPerMember} per member</span>` : ""}
              </div>
              ${
                canAddMore
                  ? `<button type="button" class="cr-btn cr-btn-outline" style="padding:5px 10px;font-size:12px;" data-mg-add ${busy ? "disabled" : ""}>+ Add Guest</button>`
                  : ""
              }
            </div>

            ${
              guests.length === 0
                ? `<div class="cr-muted" style="font-size:13px;">Going solo? Just click <strong>${escapeHtml(submitLabel)}</strong> below, or tap <strong>+ Add Guest</strong> to bring someone along.</div>`
                : guests
                    .map(
                      (g, idx) => `
                  <div style="padding:10px 12px;border-radius:10px;border:1px solid #e2e8f0;background:#fff;display:flex;flex-direction:column;gap:8px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <strong style="font-size:13px;">Guest #${idx + 1} (${formatPrice(getGuestPrice(g.activityId))})</strong>
                      ${
                        opts.mode === "register_with_guests" || guests.length > 1
                          ? `<button type="button" data-mg-remove="${idx}" style="border:none;background:none;color:#b91c1c;font-size:12px;font-weight:600;cursor:pointer;padding:0;">Remove</button>`
                          : ""
                      }
                    </div>
                    ${
                      hasActivities
                        ? `
                      <select class="cr-input" data-g-act="${idx}">
                        ${evActivities
                          .map((a) => {
                            const gp = a.effectiveGuestPriceCents ?? a.guestPriceCents ?? a.priceCents;
                            return `<option value="${escapeHtml(a.id)}" ${g.activityId === a.id ? "selected" : ""}>${escapeHtml(a.name)} (${formatPrice(gp)})</option>`;
                          })
                          .join("")}
                      </select>
                    `
                        : ""
                    }
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                      <input class="cr-input" data-g-first="${idx}" placeholder="First Name *" value="${escapeHtml(g.firstName)}" required />
                      <input class="cr-input" data-g-last="${idx}" placeholder="Last Name *" value="${escapeHtml(g.lastName)}" required />
                    </div>
                    <input class="cr-input" type="email" data-g-email="${idx}" placeholder="${ev.requireEventWaiver ? "Guest Email (recommended — sends 1-click waiver link)" : "Guest Email (optional)"}" value="${escapeHtml(g.email)}" />
                  </div>
                `,
                    )
                    .join("")
            }
          </div>
          `
              : ""
          }

          ${
            opts.mode === "register_with_guests" && ev.requireEventWaiver
              ? `
            <div style="padding:12px;border-radius:10px;border:1px solid #e2e8f0;background:#f8fafc;">
              <div style="font-size:13px;font-weight:700;margin-bottom:6px;">Event Liability Waiver</div>
              ${
                ev.guestWaiverFileUrl
                  ? `<div style="margin-bottom:8px;"><a href="${escapeHtml(ev.guestWaiverFileUrl)}" target="_blank" rel="noopener noreferrer" class="cr-btn cr-btn-outline" style="padding:5px 10px;font-size:12px;">Open Waiver PDF &#8599;</a></div>`
                  : ""
              }
              ${
                waiverTextToShow
                  ? `<div style="max-height:130px;overflow-y:auto;padding:10px;background:#fff;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;line-height:1.5;color:#334155;white-space:pre-line;">${escapeHtml(waiverTextToShow)}</div>`
                  : ""
              }
              <label style="display:flex;align-items:flex-start;gap:8px;margin-top:10px;font-size:13px;cursor:pointer;">
                <input type="checkbox" data-mg-waiver ${waiverAccepted ? "checked" : ""} required style="margin-top:2px;" />
                <span>I have read and agree to the event waiver for <strong>${escapeHtml(ev.title)}</strong>.</span>
              </label>
            </div>
          `
              : ""
          }

          ${
            totalCents > 0
              ? `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-radius:10px;background:#f0f9ff;border:1px solid #bae6fd;font-size:14px;">
              <strong>Total Due</strong>
              <strong style="color:#0369a1;font-size:16px;">${formatPrice(totalCents)}</strong>
            </div>
          `
              : ""
          }

          ${error ? `<div style="color:#b91c1c;font-size:13px;padding:8px 10px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">${escapeHtml(error)}</div>` : ""}

          <div style="display:flex;gap:8px;justify-content:flex-end;">
            <button type="button" class="cr-btn cr-btn-outline" data-close ${busy ? "disabled" : ""}>Cancel</button>
            <button type="submit" class="cr-btn" ${busy ? "disabled" : ""}>
              ${busy ? "Processing..." : submitLabel}
            </button>
          </div>
        </form>
      </div>
    `;

    backdrop.querySelectorAll("[data-close]").forEach((el) => {
      el.addEventListener("click", () => {
        if (!busy) closeModal();
      });
    });

    backdrop.querySelectorAll<HTMLInputElement>("[data-member-act]").forEach((input) => {
      input.addEventListener("change", () => {
        syncGuestInputsFromDom();
        const aid = input.dataset.memberAct!;
        if (allowMultiActs) {
          if (input.checked) {
            if (!selectedActIds.includes(aid)) selectedActIds.push(aid);
          } else {
            selectedActIds = selectedActIds.filter((x) => x !== aid);
          }
        } else {
          selectedActIds = [aid];
        }
        error = "";
        render();
      });
    });

    backdrop.querySelectorAll<HTMLSelectElement>("[data-g-act]").forEach((sel) => {
      sel.addEventListener("change", () => {
        syncGuestInputsFromDom();
        render();
      });
    });

    backdrop.querySelector("[data-mg-add]")?.addEventListener("click", () => {
      syncGuestInputsFromDom();
      if (guests.length < maxRemaining) {
        guests.push({
          firstName: "",
          lastName: "",
          email: "",
          activityId: selectedActIds[0] ?? evActivities[0]?.id ?? "",
        });
        error = "";
        render();
      }
    });

    backdrop.querySelectorAll<HTMLButtonElement>("[data-mg-remove]").forEach((btn) => {
      btn.addEventListener("click", () => {
        syncGuestInputsFromDom();
        const idx = Number(btn.getAttribute("data-mg-remove"));
        guests.splice(idx, 1);
        error = "";
        render();
      });
    });

    backdrop.querySelector<HTMLFormElement>("[data-mg-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      syncGuestInputsFromDom();

      if (opts.mode === "register_with_guests" && hasActivities && selectedActIds.length === 0) {
        error = "Please choose at least one activity.";
        render();
        return;
      }

      const cleanedGuests = guests.map((g) => ({
        firstName: g.firstName.trim(),
        lastName: g.lastName.trim(),
        ...(g.email.trim() ? { email: g.email.trim().toLowerCase() } : {}),
        ...(hasActivities && g.activityId ? { activityId: g.activityId } : {}),
      }));
      for (const g of cleanedGuests) {
        if (!g.firstName || !g.lastName) {
          error = "Please enter both first and last name for each guest.";
          render();
          return;
        }
      }
      if (opts.mode === "guests_only" && cleanedGuests.length === 0) {
        error = "Add at least one guest.";
        render();
        return;
      }
      if (opts.mode === "register_with_guests" && ev.requireEventWaiver && !waiverAccepted) {
        error = "Please agree to the event waiver before registering.";
        render();
        return;
      }

      busy = true;
      error = "";
      render();
      try {
        const res =
          opts.mode === "guests_only"
            ? await defaultClient.addEventGuests(ev.id, cleanedGuests)
            : await defaultClient.registerEvent(ev.id, {
                ...(ev.requireEventWaiver ? { waiverAccepted: true } : {}),
                ...(hasActivities
                  ? allowMultiActs
                    ? { activityIds: selectedActIds }
                    : { activityId: selectedActIds[0] }
                  : {}),
                ...(cleanedGuests.length > 0 ? { guests: cleanedGuests } : {}),
              });
        if (res.requiresPayment && res.checkoutUrl) {
          window.location.href = toSafeCheckoutTarget(res.checkoutUrl);
          return;
        }
        closeModal();
        opts.onComplete();
      } catch (err) {
        busy = false;
        error = (err as Error).message;
        render();
      }
    });
  };

  render();
  document.body.appendChild(backdrop);
}

function consumeJustSignedInCookie(): boolean {
  if (typeof document === "undefined") return false;
  if (!/(?:^|;\s*)cr_just_signed_in=1(?:;|$)/.test(document.cookie)) return false;
  document.cookie = "cr_just_signed_in=; Max-Age=0; Path=/; SameSite=Lax";
  return true;
}

export function openPasskeyPromptModal() {
  injectGlobalStylesOnce();
  if (document.getElementById("cr-login-modal")) return;
  const backdrop = document.createElement("div");
  backdrop.id = "cr-login-modal";
  backdrop.className = "cr-modal-backdrop";
  let busy = false;
  let message = "";
  let error = "";
  let passkeyAbort: AbortController | null = null;

  const closeModal = () => {
    passkeyAbort?.abort();
    backdrop.remove();
  };
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) closeModal();
  });

  const render = () => {
    backdrop.innerHTML = `
      <div class="cr-modal">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <h3 style="margin:0;font-size:19px;">You're signed in!</h3>
          <button type="button" data-close style="background:none;border:none;font-size:20px;cursor:pointer;color:#64748b;">&times;</button>
        </div>
        <p class="cr-muted" style="margin-top:0;line-height:1.55;">
          Save a <strong>Passkey (Face ID / Touch ID)</strong> on this device for 1-tap sign-in next time — no email codes needed.
        </p>
        <div style="display:flex;gap:8px;margin-top:14px;">
          <button type="button" class="cr-btn" data-save-passkey ${busy ? "disabled" : ""} style="flex:1;background:#0f172a;">
            ${busy ? "Waiting for passkey..." : "Save Passkey"}
          </button>
          ${
            busy
              ? `<button type="button" class="cr-btn cr-btn-outline" data-passkey-cancel>Cancel</button>`
              : `<button type="button" class="cr-btn cr-btn-outline" data-skip-passkey>Skip</button>`
          }
        </div>
        ${message ? `<div class="cr-alert cr-alert-ok">${escapeHtml(message)}</div>` : ""}
        ${error ? `<div class="cr-alert cr-alert-error">${escapeHtml(error)}</div>` : ""}
      </div>
    `;
    backdrop.querySelector("[data-close]")?.addEventListener("click", closeModal);
    backdrop.querySelector("[data-passkey-cancel]")?.addEventListener("click", () => {
      passkeyAbort?.abort();
    });
    backdrop.querySelector("[data-skip-passkey]")?.addEventListener("click", () => {
      dismissPasskeyPrompt();
      closeModal();
    });
    backdrop.querySelector("[data-save-passkey]")?.addEventListener("click", async () => {
      error = "";
      message = "";
      busy = true;
      passkeyAbort = new AbortController();
      render();
      try {
        await defaultClient.registerPasskey(undefined, passkeyAbort.signal);
        passkeyAbort = null;
        busy = false;
        message = "Passkey saved! Next time you can sign in with 1 tap.";
        render();
        setTimeout(() => backdrop.remove(), 1100);
      } catch (err) {
        passkeyAbort = null;
        busy = false;
        error = (err as Error).message;
        render();
      }
    });
  };
  render();
  document.body.appendChild(backdrop);
}

/** <cr-auth> — Navbar authentication widget */
class CrAuthElement extends HTMLElement {
  private unsub?: () => void;
  private lastRenderKey = "";

  connectedCallback() {
    injectGlobalStylesOnce();
    const snapshot = defaultClient.getCachedMeSnapshot();
    if (snapshot) {
      this.paintAuth(snapshot, false);
    } else {
      showSkeletonIfEmpty(
        this,
        `<span class="cr-skel" style="width:124px;height:36px;border-radius:8px;" aria-busy="true"></span>`,
      );
    }
    this.unsub = defaultClient.onAuthChange(() => void this.render());
    void this.render();
  }

  disconnectedCallback() {
    this.unsub?.();
  }

  private paintAuth(auth: { authenticated: boolean; user: ClubUser | null }, checkJustSignedIn: boolean) {
    const key = auth.authenticated && auth.user
      ? `in:${auth.user.id}:${auth.user.firstName}:${auth.user.role}:${auth.user.membershipStatus}`
      : "out";

    if (auth.authenticated && auth.user && checkJustSignedIn && consumeJustSignedInCookie() && !isPasskeyPromptDismissed()) {
      void defaultClient
        .isPlatformPasskeyAvailable()
        .then(async (ok) => {
          if (!ok) return;
          const existing = await defaultClient.listPasskeys().catch(() => null);
          if (existing && existing.length === 0) {
            openPasskeyPromptModal();
          }
        })
        .catch(() => undefined);
    }

    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    if (!auth.authenticated || !auth.user) {
      this.innerHTML = `<button type="button" class="cr-btn" data-signin>Member Sign In</button>`;
      this.querySelector("[data-signin]")?.addEventListener("click", () => openLoginModal());
      return;
    }

    const u = auth.user;
    const roleLinks: string[] = [];
    if (u.role === "admin") {
      roleLinks.push(`<a href="/admin" class="cr-btn cr-btn-outline" style="padding:6px 10px;font-size:13px;">Admin</a>`);
    }

    const statusBadge =
      u.membershipStatus !== "active"
        ? `<a href="/join.html" class="cr-badge cr-badge-warn" style="text-decoration:none;" title="Renew your club membership">Membership ${escapeHtml(u.membershipStatus)}</a>`
        : "";

    this.innerHTML = `
      <div class="cr-wrap" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:14px;font-weight:600;">${escapeHtml(u.firstName)}</span>
        ${statusBadge}
        ${roleLinks.join("")}
        <button type="button" class="cr-btn cr-btn-outline" style="padding:6px 10px;font-size:13px;" data-logout>Sign Out</button>
      </div>
    `;
    this.querySelector("[data-logout]")?.addEventListener("click", () => void defaultClient.logout());
  }

  async render() {
    const auth = await defaultClient.getMe().catch(() => ({ authenticated: false, user: null }));
    this.paintAuth(auth, true);
  }
}

const DEFAULT_CATEGORY_COLORS: Record<string, string> = {
  swim: "#0284c7",
  bike: "#15803d",
  run: "#ea580c",
  clinic: "#7c3aed",
  social: "#db2777",
  race: "#dc2626",
  volunteer: "#0d9488",
  board: "#475569",
  program: "#4f46e5",
  other: "#475569",
};

function sanitizeHexColor(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : null;
}

function resolveCategoryColor(slug: string, customColor?: string | null): string {
  return sanitizeHexColor(customColor) ?? DEFAULT_CATEGORY_COLORS[slug] ?? "#0284c7";
}

function hexToSoftBg(hex: string): string {
  const clean = hex.replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : clean.slice(0, 6);
  if (full.length !== 6) return "#f1f5f9";
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return "#f1f5f9";
  return `rgba(${r},${g},${b},0.14)`;
}

const FALLBACK_CALENDAR_CATEGORIES: Array<{ slug: string; label: string; color: string }> = [
  { slug: "swim", label: "Swim", color: DEFAULT_CATEGORY_COLORS.swim },
  { slug: "bike", label: "Bike", color: DEFAULT_CATEGORY_COLORS.bike },
  { slug: "run", label: "Run", color: DEFAULT_CATEGORY_COLORS.run },
  { slug: "clinic", label: "Clinic", color: DEFAULT_CATEGORY_COLORS.clinic },
];

/** <cr-calendar category="swim" categories="swim,bike,run,social" limit="10" filters="true" grid="true"> — Workout calendar & monthly grid */
class CrCalendarElement extends HTMLElement {
  private unsub?: () => void;
  private fixedCategory = "";
  private availableCategories: Array<{ slug: string; label: string; color: string }> = [...FALLBACK_CALENDAR_CATEGORIES];
  private selectedCategories = new Set<string>(FALLBACK_CALENDAR_CATEGORIES.map((c) => c.slug));
  private categoriesInitialized = false;
  private viewScope: "upcoming" | "mine" | "past" = "upcoming";
  private pastLoaded = false;
  private gridMonthOffset = 0;
  private auth: { authenticated: boolean; user: ClubUser | null } = { authenticated: false, user: null };
  private allEvents: ClubEvent[] = [];
  private eventsHidden = false;
  private calScope: "all" | "registered" = "all";
  private calSubInfo: { allEventsUrl: string; myEventsUrl: string } | null = null;
  private hasLoaded = false;
  private shellMounted = false;
  private shellCategoriesKey = "";
  private loadSeq = 0;

  connectedCallback() {
    injectGlobalStylesOnce();
    this.fixedCategory = (this.getAttribute("category") ?? "").trim();
    this.unsub = defaultClient.onAuthChange(() => void this.loadData());
    void this.loadData();
  }

  disconnectedCallback() {
    this.unsub?.();
  }

  async render() {
    await this.loadData();
  }

  private resolveCategories(
    settings: ClubPublicSettings | null,
    events: ClubEvent[],
  ): Array<{ slug: string; label: string; color: string }> {
    const metaBySlug = new Map<string, { label: string; color: string }>();
    for (const c of settings?.eventCategories ?? FALLBACK_CALENDAR_CATEGORIES) {
      metaBySlug.set(c.slug, {
        label: c.label,
        color: resolveCategoryColor(c.slug, "color" in c ? c.color : undefined),
      });
    }
    const formatMeta = (slug: string) =>
      metaBySlug.get(slug) ?? {
        label: slug.charAt(0).toUpperCase() + slug.slice(1),
        color: resolveCategoryColor(slug),
      };

    const explicitAttr = (this.getAttribute("categories") ?? "").trim();
    if (explicitAttr) {
      return explicitAttr
        .split(",")
        .map((c) => c.trim().toLowerCase())
        .filter(Boolean)
        .map((slug) => ({ slug, ...formatMeta(slug) }));
    }

    const eventCats = new Set(events.map((e) => e.category));
    if (eventCats.size === 0) {
      return (settings?.eventCategories ?? FALLBACK_CALENDAR_CATEGORIES)
        .slice(0, 6)
        .map((c) => ({
          slug: c.slug,
          label: c.label,
          color: resolveCategoryColor(c.slug, "color" in c ? c.color : undefined),
        }));
    }

    const ordered: Array<{ slug: string; label: string; color: string }> = [];
    const seen = new Set<string>();
    for (const c of settings?.eventCategories ?? FALLBACK_CALENDAR_CATEGORIES) {
      if (eventCats.has(c.slug)) {
        ordered.push({
          slug: c.slug,
          label: c.label,
          color: resolveCategoryColor(c.slug, "color" in c ? c.color : undefined),
        });
        seen.add(c.slug);
      }
    }
    for (const slug of eventCats) {
      if (!seen.has(slug)) {
        ordered.push({ slug, ...formatMeta(slug) });
        seen.add(slug);
      }
    }
    return ordered;
  }

  private async loadData() {
    const seq = ++this.loadSeq;
    if (!this.hasLoaded) {
      showSkeletonIfEmpty(this, skeletonCards(3));
    }

    try {
      const wantPast = this.pastLoaded || this.viewScope === "past" || this.gridMonthOffset < 0;
      const [auth, eventsPayload, settings] = await Promise.all([
        defaultClient.getMe().catch(() => ({ authenticated: false, user: null })),
        defaultClient.listEventsWithMeta(
          this.fixedCategory || undefined,
          wantPast ? { includePast: true } : undefined,
        ),
        defaultClient.getSettings().catch(() => null),
      ]);
      if (seq !== this.loadSeq) return;

      if (wantPast) this.pastLoaded = true;
      this.auth = auth;
      this.allEvents = eventsPayload.events;
      this.eventsHidden = Boolean(eventsPayload.eventsHidden);
      if (!auth.authenticated) this.calSubInfo = null;

      const nextCats = this.resolveCategories(settings, this.allEvents);
      const nextKey = nextCats.map((c) => c.slug).join(",");

      if (!this.categoriesInitialized) {
        this.availableCategories = nextCats;
        this.selectedCategories = new Set(nextCats.map((c) => c.slug));
        this.categoriesInitialized = true;
      } else if (nextKey !== this.shellCategoriesKey) {
        // Select any newly discovered categories without overriding user toggles
        const prevSlugs = new Set(this.availableCategories.map((c) => c.slug));
        for (const c of nextCats) {
          if (!prevSlugs.has(c.slug)) this.selectedCategories.add(c.slug);
        }
        this.availableCategories = nextCats;
        this.shellMounted = false;
      }

      this.hasLoaded = true;
      this.renderView();
    } catch (err) {
      if (seq !== this.loadSeq) return;
      this.shellMounted = false;
      this.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
    }
  }

  private openAddToCalendarModal() {
    injectGlobalStylesOnce();
    const existing = document.getElementById("cr-add-cal-modal");
    if (existing) existing.remove();

    const backdrop = document.createElement("div");
    backdrop.id = "cr-add-cal-modal";
    backdrop.className = "cr-modal-backdrop";

    const closeModal = () => {
      document.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
    };
    document.addEventListener("keydown", onKeyDown);
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeModal();
    });

    const render = () => {
      if (!this.auth.authenticated) {
        backdrop.innerHTML = `
          <div class="cr-modal" role="dialog" aria-modal="true" aria-label="Subscribe to Club Calendar" style="display:grid;gap:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
              <h3 style="margin:0;font-size:18px;">Subscribe to Club Calendar</h3>
              <button type="button" data-close aria-label="Close" style="background:none;border:none;font-size:22px;line-height:1;cursor:pointer;color:#64748b;">&times;</button>
            </div>
            <div class="cr-muted" style="font-size:14px;">Sign in to get your personal Apple &amp; Google Calendar subscription link.</div>
            <div style="display:flex;gap:8px;justify-content:flex-end;">
              <button type="button" class="cr-btn cr-btn-outline" data-close>Cancel</button>
              <button type="button" class="cr-btn" data-cal-signin>Member Sign In</button>
            </div>
          </div>
        `;
        backdrop.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeModal));
        backdrop.querySelector("[data-cal-signin]")?.addEventListener("click", () => {
          closeModal();
          openLoginModal();
        });
        return;
      }

      if (!this.calSubInfo) {
        backdrop.innerHTML = `
          <div class="cr-modal" role="dialog" aria-modal="true" aria-label="Add to Your Calendar" style="display:grid;gap:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
              <h3 style="margin:0;font-size:18px;">Add to Your Calendar</h3>
              <button type="button" data-close aria-label="Close" style="background:none;border:none;font-size:22px;line-height:1;cursor:pointer;color:#64748b;">&times;</button>
            </div>
            <div class="cr-muted" style="font-size:14px;">Generating your personal calendar link...</div>
          </div>
        `;
        backdrop.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeModal));
        defaultClient
          .getCalendarSubscription()
          .then((info) => {
            this.calSubInfo = info;
            if (backdrop.isConnected) render();
          })
          .catch((err) => {
            if (!backdrop.isConnected) return;
            backdrop.innerHTML = `
              <div class="cr-modal" role="dialog" aria-modal="true" style="display:grid;gap:12px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
                  <h3 style="margin:0;font-size:18px;">Add to Your Calendar</h3>
                  <button type="button" data-close aria-label="Close" style="background:none;border:none;font-size:22px;line-height:1;cursor:pointer;color:#64748b;">&times;</button>
                </div>
                <div class="cr-alert cr-alert-error" style="margin:0;">${escapeHtml((err as Error).message)}</div>
              </div>
            `;
            backdrop.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeModal));
          });
        return;
      }

      const feedUrl = this.calScope === "registered" ? this.calSubInfo.myEventsUrl : this.calSubInfo.allEventsUrl;
      const webcalUrl = feedUrl.replace(/^https?:\/\//i, "webcal://");
      const googleUrl = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`;

      backdrop.innerHTML = `
        <div class="cr-modal" role="dialog" aria-modal="true" aria-label="Add to Your Calendar" style="display:grid;gap:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <h3 style="margin:0;font-size:18px;">Add to Your Calendar</h3>
            <button type="button" data-close aria-label="Close" style="background:none;border:none;font-size:22px;line-height:1;cursor:pointer;color:#64748b;">&times;</button>
          </div>
          <div class="cr-toggle-group" style="width:100%;">
            <button type="button" data-cal-scope="all" class="cr-toggle-btn ${this.calScope === "all" ? "active" : ""}" style="flex:1;font-size:13px;">All Club Events</button>
            <button type="button" data-cal-scope="registered" class="cr-toggle-btn ${this.calScope === "registered" ? "active" : ""}" style="flex:1;font-size:13px;">My Registered</button>
          </div>
          <div style="display:grid;gap:8px;">
            <a href="${escapeHtml(webcalUrl)}" class="cr-btn cr-btn-outline" style="padding:10px 14px;font-size:14px;justify-content:flex-start;">Apple Calendar / Outlook</a>
            <a href="${escapeHtml(googleUrl)}" target="_blank" rel="noopener noreferrer" class="cr-btn cr-btn-outline" style="padding:10px 14px;font-size:14px;justify-content:flex-start;">Google Calendar</a>
            <button type="button" class="cr-btn cr-btn-outline" data-cal-copy style="padding:10px 14px;font-size:14px;justify-content:flex-start;">Copy Feed URL</button>
          </div>
          <div class="cr-muted" style="font-size:12px;line-height:1.45;">Personal subscription link &mdash; updates automatically as sessions change.</div>
        </div>
      `;

      backdrop.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeModal));
      backdrop.querySelectorAll<HTMLButtonElement>("[data-cal-scope]").forEach((b) => {
        b.addEventListener("click", () => {
          this.calScope = b.dataset.calScope === "registered" ? "registered" : "all";
          render();
        });
      });

      backdrop.querySelector<HTMLButtonElement>("[data-cal-copy]")?.addEventListener("click", async (e) => {
        const btn = e.currentTarget as HTMLButtonElement;
        try {
          await navigator.clipboard.writeText(feedUrl);
          btn.textContent = "Copied!";
          setTimeout(() => {
            if (btn.isConnected) btn.textContent = "Copy Feed URL";
          }, 1800);
        } catch {
          window.prompt("Copy calendar feed URL:", feedUrl);
        }
      });
    };

    render();
    document.body.appendChild(backdrop);
  }

  private ensureShell(showFilters: boolean) {
    const currentKey = this.availableCategories.map((c) => c.slug).join(",");
    if (this.shellMounted && this.shellCategoriesKey === currentKey) return;

    const filterBar = showFilters
      ? `
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:16px;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;" role="group" aria-label="Filter session types">
          ${this.availableCategories
            .map((cat) => {
              return `
              <button
                type="button"
                data-cat="${escapeHtml(cat.slug)}"
                aria-pressed="true"
                class="cr-cat-pill-btn"
                style="--cr-pill-color:${escapeHtml(cat.color)};"
              >${escapeHtml(cat.label)}</button>
            `;
            })
            .join("")}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <div class="cr-toggle-group" role="group" aria-label="Filter events">
            <button type="button" data-scope="upcoming" class="cr-toggle-btn active">Upcoming</button>
            <button type="button" data-scope="mine" class="cr-toggle-btn">My Registered</button>
            <button type="button" data-scope="past" class="cr-toggle-btn">Past</button>
          </div>
          <button type="button" class="cr-btn cr-btn-outline" data-cal-toggle style="padding:6px 12px;font-size:13px;">Add to Calendar</button>
        </div>
      </div>
    `
      : "";

    this.innerHTML = `
      <div class="cr-wrap">
        ${filterBar}
        <div class="cr-grid" data-cr-list></div>
        <div data-cr-month-grid></div>
      </div>
    `;

    this.querySelectorAll<HTMLButtonElement>("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cat = btn.getAttribute("data-cat") ?? "";
        if (!cat) return;
        if (this.selectedCategories.has(cat)) {
          this.selectedCategories.delete(cat);
        } else {
          this.selectedCategories.add(cat);
        }
        this.renderView();
      });
    });

    this.querySelectorAll<HTMLButtonElement>("[data-scope]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextScope = btn.getAttribute("data-scope") as "upcoming" | "mine" | "past";
        this.viewScope = nextScope || "upcoming";
        if (this.viewScope === "past" && !this.pastLoaded) {
          this.pastLoaded = true;
          void this.loadData();
          return;
        }
        this.renderView();
      });
    });

    this.querySelector<HTMLButtonElement>("[data-cal-toggle]")?.addEventListener("click", () => {
      this.openAddToCalendarModal();
    });

    this.shellMounted = true;
    this.shellCategoriesKey = currentKey;
  }

  private renderView() {
    if (this.eventsHidden && !this.auth.authenticated) {
      this.shellMounted = false;
      this.innerHTML = `
        <div class="cr-wrap cr-card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0 0 4px;font-size:18px;">Members-Only Training &amp; Event Calendar</h3>
            <div class="cr-muted">Sign in with your club account to view upcoming workouts and events.</div>
          </div>
          <button type="button" class="cr-btn" data-cal-hidden-signin>Member Sign In</button>
        </div>
      `;
      this.querySelector("[data-cal-hidden-signin]")?.addEventListener("click", () => openLoginModal());
      return;
    }

    const limit = Number(this.getAttribute("limit") ?? "0");
    const showFilters = this.getAttribute("filters") !== "false";
    const showGrid = this.getAttribute("grid") !== "false" && showFilters;

    this.ensureShell(showFilters);

    const categoryFiltered = showFilters
      ? this.allEvents.filter((ev) => this.selectedCategories.has(ev.category))
      : this.allEvents;

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const isPastEvent = (ev: ClubEvent) =>
      Boolean(ev.endsAt && new Date(ev.endsAt).getTime() < startOfToday.getTime());

    const isActivelyRegistered = (ev: ClubEvent) => {
      if (ev.myRegistrations && ev.myRegistrations.length > 0) {
        return ev.myRegistrations.some(
          (r) => r.status === "confirmed" || r.status === "waitlisted" || r.status === "waitlist_offered",
        );
      }
      return (
        ev.myRegistration?.status === "confirmed" ||
        ev.myRegistration?.status === "waitlisted" ||
        ev.myRegistration?.status === "waitlist_offered"
      );
    };

    const upcomingEvents = categoryFiltered.filter((ev) => !isPastEvent(ev));
    const pastEvents = categoryFiltered
      .filter((ev) => isPastEvent(ev))
      .sort((a, b) => {
        const ta = a.startsAt ? new Date(a.startsAt).getTime() : 0;
        const tb = b.startsAt ? new Date(b.startsAt).getTime() : 0;
        return tb - ta;
      });

    const filtered =
      this.viewScope === "past"
        ? pastEvents
        : this.viewScope === "mine"
          ? upcomingEvents.filter(isActivelyRegistered)
          : upcomingEvents;
    const items = limit > 0 ? filtered.slice(0, limit) : filtered;
    const myCount = upcomingEvents.filter(isActivelyRegistered).length;

    if (showFilters) {
      this.querySelectorAll<HTMLButtonElement>("[data-cat]").forEach((btn) => {
        const cat = btn.getAttribute("data-cat") ?? "";
        const isSelected = this.selectedCategories.has(cat);
        btn.setAttribute("aria-pressed", String(isSelected));
      });

      const upcomingBtn = this.querySelector<HTMLButtonElement>('[data-scope="upcoming"]');
      const mineBtn = this.querySelector<HTMLButtonElement>('[data-scope="mine"]');
      const pastBtn = this.querySelector<HTMLButtonElement>('[data-scope="past"]');
      if (upcomingBtn) upcomingBtn.classList.toggle("active", this.viewScope === "upcoming");
      if (mineBtn) {
        mineBtn.classList.toggle("active", this.viewScope === "mine");
        mineBtn.textContent = `My Registered${this.auth.authenticated ? ` (${myCount})` : ""}`;
      }
      if (pastBtn) pastBtn.classList.toggle("active", this.viewScope === "past");
    }

    const emptyText =
      showFilters && this.selectedCategories.size === 0
        ? "Select at least one session type above to view sessions."
        : this.viewScope === "past"
          ? "No past sessions found."
          : this.viewScope === "mine"
            ? this.auth.authenticated
              ? "You haven't registered for any matching upcoming sessions yet."
              : "Sign in to view your registered sessions."
            : "No upcoming sessions scheduled.";

    const listEl = this.querySelector<HTMLElement>("[data-cr-list]");
    if (listEl) {
      const cards = items.map((ev) => this.renderEventCard(ev, this.auth.user)).join("");
      listEl.innerHTML = cards || `<div class="cr-card cr-muted">${escapeHtml(emptyText)}</div>`;

      listEl.querySelectorAll("[data-register]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const eventId = btn.getAttribute("data-register")!;
          const currentAuth = await defaultClient.getMe();
          if (!currentAuth.authenticated) {
            openLoginModal(() => void this.handleRegister(eventId, btn as HTMLButtonElement));
            return;
          }
          await this.handleRegister(eventId, btn as HTMLButtonElement);
        });
      });

      listEl.querySelectorAll("[data-register-guest]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const eventId = btn.getAttribute("data-register-guest")!;
          const targetEv = this.allEvents.find((e) => e.id === eventId);
          if (!targetEv) return;
          const settings = await defaultClient.getSettings().catch(() => null);
          const fallbackWaiver =
            settings?.waiverText ??
            "I accept the club liability waiver and release of claims for this event.";
          openGuestRegisterModal(targetEv, fallbackWaiver, {
            onRegistered: () => void this.loadData(),
            onSwitchToMemberSignIn: () =>
              openLoginModal(() => void this.handleRegister(eventId, btn as HTMLButtonElement)),
          });
        });
      });

      listEl.querySelectorAll("[data-add-guest]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const eventId = btn.getAttribute("data-add-guest")!;
          const targetEv = this.allEvents.find((e) => e.id === eventId);
          if (!targetEv) return;
          const settings = await defaultClient.getSettings().catch(() => null);
          openMemberGuestsModal(targetEv, {
            mode: "guests_only",
            defaultWaiverText:
              settings?.waiverText ??
              "I accept the club liability waiver and release of claims for this event.",
            onComplete: () => void this.loadData(),
          });
        });
      });

      listEl.querySelectorAll("[data-remove-guest]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const eventId = btn.getAttribute("data-event-id")!;
          const regId = btn.getAttribute("data-remove-guest")!;
          const button = btn as HTMLButtonElement;
          button.disabled = true;
          button.textContent = "Removing...";
          try {
            await defaultClient.removeEventGuest(eventId, regId);
            await this.loadData();
          } catch (err) {
            alert((err as Error).message);
            button.disabled = false;
            button.textContent = "Remove";
          }
        });
      });

      listEl.querySelectorAll("[data-wl-accept]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const eventId = btn.getAttribute("data-wl-accept")!;
          const regId = btn.getAttribute("data-reg-id") || undefined;
          const button = btn as HTMLButtonElement;
          const prevText = button.textContent ?? "Claim Spot";
          button.disabled = true;
          button.textContent = "Claiming...";
          try {
            const res = await defaultClient.acceptWaitlistOffer(eventId, regId);
            if (res.requiresPayment && res.checkoutUrl) {
              window.location.href = toSafeCheckoutTarget(res.checkoutUrl);
              return;
            }
            await this.loadData();
          } catch (err) {
            alert((err as Error).message);
            button.disabled = false;
            button.textContent = prevText;
            await this.loadData();
          }
        });
      });

      listEl.querySelectorAll("[data-wl-decline]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const eventId = btn.getAttribute("data-wl-decline")!;
          const regId = btn.getAttribute("data-reg-id") || undefined;
          const button = btn as HTMLButtonElement;
          button.disabled = true;
          button.textContent = "Declining...";
          try {
            await defaultClient.declineWaitlistOffer(eventId, regId);
            await this.loadData();
          } catch (err) {
            alert((err as Error).message);
            button.disabled = false;
            button.textContent = "Decline";
          }
        });
      });

      listEl.querySelectorAll<HTMLImageElement>("[data-zoom-img]").forEach((img) => {
        img.addEventListener("click", () => {
          openImageLightbox(img.getAttribute("data-zoom-img")!, img.getAttribute("alt") ?? "");
        });
      });

      listEl.querySelectorAll("[data-cancel]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const eventId = btn.getAttribute("data-cancel")!;
          const regId = btn.getAttribute("data-reg-id") || undefined;
          const button = btn as HTMLButtonElement;
          const prevText = button.textContent ?? "Unregister";
          button.disabled = true;
          button.textContent = prevText === "Leave Waitlist" ? "Leaving..." : "Unregistering...";
          try {
            await defaultClient.cancelRegistration(eventId, regId ? { registrationId: regId } : undefined);
            await this.loadData();
          } catch (err) {
            alert((err as Error).message);
            button.disabled = false;
            button.textContent = prevText;
          }
        });
      });
    }

    const gridWrapEl = this.querySelector<HTMLElement>("[data-cr-month-grid]");
    if (gridWrapEl) {
      const gridEvents =
        this.viewScope === "mine"
          ? categoryFiltered.filter(isActivelyRegistered)
          : categoryFiltered;
      gridWrapEl.innerHTML = showGrid ? this.renderMonthlyGrid(gridEvents, this.auth.user) : "";

      gridWrapEl.querySelector("[data-prev-month]")?.addEventListener("click", () => {
        this.gridMonthOffset -= 1;
        if (this.gridMonthOffset < 0 && !this.pastLoaded) {
          this.pastLoaded = true;
          void this.loadData();
          return;
        }
        this.renderView();
      });

      gridWrapEl.querySelector("[data-next-month]")?.addEventListener("click", () => {
        this.gridMonthOffset += 1;
        this.renderView();
      });

      gridWrapEl.querySelectorAll("[data-open-signin]").forEach((btn) => {
        btn.addEventListener("click", () => openLoginModal());
      });

      // Apply auto-detected sticky header offset to CSS variable if the club didn't override it
      const detectedOffset = detectStickyHeaderOffset();
      const rootCustom = getComputedStyle(document.documentElement)
        .getPropertyValue("--cr-scroll-offset")
        .trim();
      if (!rootCustom) {
        this.style.setProperty("--cr-scroll-offset", `${detectedOffset}px`);
      }

      gridWrapEl.querySelectorAll<HTMLAnchorElement>("[data-pill-event-id]").forEach((pill) => {
        pill.addEventListener("click", (e) => {
          e.preventDefault();
          const evId = pill.getAttribute("data-pill-event-id");
          if (!evId) return;
          const card = document.getElementById(`event-${evId}`);
          if (card) {
            scrollToEventCard(card);
            return;
          }
          const targetEv = this.allEvents.find((ev) => ev.id === evId);
          if (!targetEv) return;
          const isPast = isPastEvent(targetEv);
          openEventDetailModal(targetEv, this.auth.user, {
            isPast,
            onJumpToList: isPast
              ? undefined
              : () => {
                  this.viewScope = "upcoming";
                  this.selectedCategories.add(targetEv.category);
                  this.renderView();
                  requestAnimationFrame(() => {
                    const nextCard = document.getElementById(`event-${evId}`);
                    if (nextCard) scrollToEventCard(nextCard);
                  });
                },
          });
        });
      });
    }
  }

  private async handleRegister(eventId: string, btn: HTMLButtonElement) {
    const targetEv = this.allEvents.find((e) => e.id === eventId);
    if (targetEv?.allowMemberGuests || (targetEv?.activities && targetEv.activities.length > 0)) {
      const settings = await defaultClient.getSettings().catch(() => null);
      openMemberGuestsModal(targetEv, {
        mode: "register_with_guests",
        defaultWaiverText:
          settings?.waiverText ??
          "I accept the club liability waiver and release of claims for this event.",
        onComplete: () => void this.loadData(),
      });
      return;
    }

    if (targetEv?.requireEventWaiver) {
      const settings = await defaultClient.getSettings().catch(() => null);
      const fallbackWaiver =
        settings?.waiverText ??
        "I accept the club liability waiver and release of claims for this event.";
      openMemberWaiverModal(targetEv, fallbackWaiver, async () => {
        const res = await defaultClient.registerEvent(eventId, { waiverAccepted: true });
        if (res.requiresPayment && res.checkoutUrl) {
          window.location.href = toSafeCheckoutTarget(res.checkoutUrl);
          return;
        }
        await this.loadData();
      });
      return;
    }

    btn.disabled = true;
    btn.textContent = "Registering...";
    try {
      const res = await defaultClient.registerEvent(eventId);
      if (res.requiresPayment && res.checkoutUrl) {
        window.location.href = toSafeCheckoutTarget(res.checkoutUrl);
        return;
      }
      await this.loadData();
    } catch (err) {
      alert((err as Error).message);
      btn.disabled = false;
      await this.loadData();
    }
  }

  private getCategoryBadgeStyle(slug: string): string {
    const matched = this.availableCategories.find((c) => c.slug === slug);
    const color = matched?.color ?? resolveCategoryColor(slug);
    return `style="background:${hexToSoftBg(color)};color:${escapeHtml(color)};"`;
  }

  private renderEventCard(ev: ClubEvent, user: ClubUser | null): string {
    const reg = ev.myRegistration;
    const myRegs = (ev.myRegistrations ?? (reg ? [reg] : [])).filter(
      (r) => r.status === "confirmed" || r.status === "waitlisted" || r.status === "waitlist_offered",
    );
    const offeredRegs = myRegs.filter((r) => r.status === "waitlist_offered");
    const evActivities = ev.activities ?? [];
    const hasActivities = evActivities.length > 0;
    const isCanceled = Boolean(ev.canceledAt);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const isPast = Boolean(ev.endsAt && new Date(ev.endsAt).getTime() < startOfToday.getTime());
    const guestPriceCents = ev.effectiveGuestPriceCents ?? ev.guestPriceCents ?? ev.priceCents;
    const myGuests = (ev.myGuests ?? []).filter(
      (g) => g.status === "confirmed" || g.status === "waitlisted" || g.status === "waitlist_offered",
    );
    const canBringMoreGuests =
      Boolean(ev.allowMemberGuests) &&
      !isCanceled &&
      !isPast &&
      (ev.maxGuestsPerMember == null || myGuests.length < ev.maxGuestsPerMember);
    const registeredActIds = new Set(myRegs.map((r) => r.activityId).filter((x): x is string => Boolean(x)));
    const canAddMoreActivities =
      hasActivities &&
      Boolean(ev.allowMultipleActivities) &&
      !isCanceled &&
      !isPast &&
      evActivities.some((a) => !registeredActIds.has(a.id));

    const maxWaitlist = ev.maxWaitlist ?? 0;
    const wlSpotsRem = ev.waitlistSpotsRemaining ?? 0;
    const isFull = ev.spotsRemaining === 0;
    const canJoinWaitlist = isFull && maxWaitlist > 0 && wlSpotsRem > 0;
    const isWaitlistFull = isFull && maxWaitlist > 0 && wlSpotsRem === 0;
    const isHardFull = isFull && !canJoinWaitlist;

    const whenHtml =
      ev.startsAt == null
        ? `<span class="cr-hidden-pill">Hidden</span>`
        : escapeHtml(formatDateTime(ev.startsAt));
    const whereHtml =
      ev.location == null
        ? `<span class="cr-hidden-pill">Hidden</span>`
        : escapeHtml(ev.location || "TBD");
    const rosterHtml =
      ev.confirmedCount == null
        ? `<span class="cr-hidden-pill">Hidden</span>`
        : escapeHtml(
            ev.capacity == null
              ? `${ev.confirmedCount} going`
              : isFull
                ? canJoinWaitlist
                  ? `Full (${ev.confirmedCount}/${ev.capacity}) • Waitlist open (${wlSpotsRem} left)`
                  : isWaitlistFull
                    ? `Full (${ev.confirmedCount}/${ev.capacity}) • Waitlist full`
                    : `Full (${ev.confirmedCount}/${ev.capacity})`
                : `${ev.confirmedCount} registered (${ev.spotsRemaining} of ${ev.capacity} spots left)`,
          );

    let actionHtml = "";
    if (isCanceled) {
      actionHtml = `<span class="cr-badge" style="background:#fee2e2;color:#b91c1c;font-weight:700;">Canceled</span>`;
    } else if (isPast) {
      actionHtml = `<span class="cr-badge" style="background:#f1f5f9;color:#475569;">Past Event</span>`;
    } else if (myRegs.length > 0) {
      const addGuestLabel =
        !hasActivities && guestPriceCents > 0 ? `+ Add Guest (${formatPrice(guestPriceCents)})` : "+ Add Guest";
      if (hasActivities) {
        actionHtml = `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
            ${myRegs
              .filter((r) => r.status !== "waitlist_offered")
              .map(
                (r) => `
              <span class="cr-badge ${r.status === "waitlisted" ? "cr-badge-paid" : "cr-badge-active"}">
                &#10003; ${escapeHtml(r.activityName || "Registered")}${r.status === "waitlisted" ? " (Waitlist)" : ""}
              </span>
              <button type="button" class="cr-btn cr-btn-outline" style="padding:4px 9px;font-size:12px;" data-cancel="${ev.id}" data-reg-id="${r.id}">
                ${myRegs.length > 1 ? `Cancel ${escapeHtml(r.activityName || "")}` : r.status === "waitlisted" ? "Leave Waitlist" : "Unregister"}
              </button>
            `,
              )
              .join("")}
            ${canAddMoreActivities ? `<button type="button" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;" data-register="${ev.id}">+ Add Activity</button>` : ""}
            ${canBringMoreGuests ? `<button type="button" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;" data-add-guest="${ev.id}">${addGuestLabel}</button>` : ""}
          </div>
        `;
      } else if (reg && reg.status === "waitlist_offered") {
        actionHtml = `<span class="cr-badge" style="background:#fef3c7;color:#92400e;font-weight:700;">Spot Offered (24h)</span>`;
      } else if (reg && reg.status === "confirmed") {
        actionHtml = `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="cr-badge cr-badge-active">&#10003; Registered</span>
            ${canBringMoreGuests ? `<button type="button" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;" data-add-guest="${ev.id}">${addGuestLabel}</button>` : ""}
            <button type="button" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;" data-cancel="${ev.id}">Unregister</button>
          </div>
        `;
      } else if (reg && reg.status === "waitlisted") {
        actionHtml = `
          <div style="display:flex;align-items:center;gap:8px;">
            <span class="cr-badge cr-badge-paid">Waitlisted</span>
            <button type="button" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;" data-cancel="${ev.id}">Leave Waitlist</button>
          </div>
        `;
      }
    } else if (user && ev.membershipRequired && !ev.guestsAllowed && user.membershipStatus !== "active" && user.role === "member") {
      actionHtml = `<a href="/join.html" class="cr-btn cr-btn-outline">Renew Membership to Register</a>`;
    } else if (!hasActivities && isHardFull) {
      actionHtml = `<button type="button" class="cr-btn cr-btn-outline" disabled>${isWaitlistFull ? "Waitlist Full" : "Event Full"}</button>`;
    } else if (!user && (ev.guestsAllowed || !ev.membershipRequired)) {
      const label = hasActivities
        ? "Choose Activity & Register as Guest"
        : canJoinWaitlist
          ? "Join Waitlist as Guest"
          : guestPriceCents > 0
            ? `Register as Guest (${formatPrice(guestPriceCents)})`
            : "Register as Guest";
      actionHtml = `<button type="button" class="cr-btn" data-register-guest="${ev.id}">${label}</button>`;
    } else {
      const label = hasActivities
        ? "Choose Activity & Register"
        : canJoinWaitlist
          ? "Join Waitlist"
          : ev.priceCents > 0
            ? `Register & Pay (${formatPrice(ev.priceCents)})`
            : "Register";
      actionHtml = `<button type="button" class="cr-btn" data-register="${ev.id}">${label}</button>`;
    }

    const offeredBannersHtml = !isCanceled && !isPast && offeredRegs.length > 0
      ? offeredRegs
          .map((or) => {
            const actObj = or.activityId ? evActivities.find((a) => a.id === or.activityId) : null;
            const claimPriceCents = actObj ? actObj.priceCents : ev.priceCents;
            const claimLabel =
              claimPriceCents > 0 ? `Claim & Pay (${formatPrice(claimPriceCents)})` : "Claim My Spot";
            const deadlineStr = or.waitlistOfferExpiresAt
              ? formatDateTime(or.waitlistOfferExpiresAt)
              : "within 24 hours";
            return `
              <div style="padding:12px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fcd34d;color:#92400e;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
                <div style="font-size:13px;">
                  <strong>A spot opened up for you${or.activityName ? ` (${escapeHtml(or.activityName)})` : ""}!</strong>
                  <div style="margin-top:2px;">Claim by <strong>${escapeHtml(deadlineStr)}</strong> before it passes to the next person.</div>
                </div>
                <div style="display:flex;gap:8px;flex-wrap:wrap;">
                  <button type="button" class="cr-btn" style="padding:7px 14px;font-size:13px;" data-wl-accept="${ev.id}" data-reg-id="${or.id}">${claimLabel}</button>
                  <button type="button" class="cr-btn cr-btn-outline" style="padding:7px 12px;font-size:13px;" data-wl-decline="${ev.id}" data-reg-id="${or.id}">Decline</button>
                </div>
              </div>
            `;
          })
          .join("")
      : "";

    const showGuestPriceBadge =
      !hasActivities && (ev.allowMemberGuests || !ev.membershipRequired) && guestPriceCents !== ev.priceCents;

    const activitiesHtml = hasActivities
      ? `
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${evActivities
            .map((a) => {
              const spots =
                a.capacity != null && a.spotsRemaining != null
                  ? ` · ${a.spotsRemaining === 0 ? "Full" : `${a.spotsRemaining}/${a.capacity} left`}`
                  : a.confirmedCount != null
                    ? ` · ${a.confirmedCount} going`
                    : "";
              const timeWindow = formatActivityTimeWindow(a.startsAt, a.endsAt);
              const timePart = timeWindow ? ` · ${timeWindow}` : "";
              const memBadge =
                ev.guestsAllowed && a.effectiveMembershipRequired === true ? " · Members Only" : "";
              return `<span class="cr-badge" style="background:#f1f5f9;color:#0f172a;border:1px solid #e2e8f0;font-weight:600;">${escapeHtml(a.name)} · ${formatPrice(a.priceCents)}${escapeHtml(timePart)}${escapeHtml(spots)}${escapeHtml(memBadge)}</span>`;
            })
            .join("")}
        </div>
      `
      : "";

    const myGuestsHtml =
      myGuests.length > 0
        ? `
          <div style="padding:10px 12px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px;display:flex;flex-direction:column;gap:6px;">
            <strong style="font-size:12px;text-transform:uppercase;letter-spacing:0.04em;color:#475569;">Your Guests (${myGuests.length})</strong>
            ${myGuests
              .map(
                (g) => `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span>${escapeHtml(g.guestName)}</span>
                  ${g.activityName ? `<span class="cr-badge" style="background:#e2e8f0;color:#334155;font-size:11px;">${escapeHtml(g.activityName)}</span>` : ""}
                  <span class="cr-badge ${g.paymentStatus === "paid" ? "cr-badge-active" : "cr-badge-paid"}" style="font-size:11px;">
                    ${g.paymentStatus === "paid" ? "Paid" : g.status === "waitlisted" ? "Waitlisted" : "Confirmed"}
                  </span>
                  ${ev.requireEventWaiver && !g.guestWaiverSigned ? `<span class="cr-badge" style="background:#fef3c7;color:#92400e;font-size:11px;">Waiver Pending</span>` : ""}
                </div>
                ${
                  g.paymentStatus !== "paid" && !isCanceled && !isPast
                    ? `<button type="button" class="cr-btn cr-btn-outline" style="padding:3px 8px;font-size:11px;" data-event-id="${ev.id}" data-remove-guest="${g.id}">Remove</button>`
                    : ""
                }
              </div>
            `,
              )
              .join("")}
          </div>
        `
        : "";

    return `
      <div class="cr-card" id="event-${ev.id}" style="display:flex;flex-direction:column;gap:10px;${isCanceled ? "opacity:0.78;border-color:#fecaca;background:#fffbfb;" : isPast ? "opacity:0.82;background:#f8fafc;" : ""}">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="display:flex;gap:6px;align-items:center;margin-bottom:6px;flex-wrap:wrap;">
              ${isCanceled ? `<span class="cr-badge" style="background:#fee2e2;color:#b91c1c;font-weight:700;">CANCELED</span>` : ""}
              <span class="cr-badge ${categoryClass(ev.category)}" ${this.getCategoryBadgeStyle(ev.category)}>${escapeHtml(ev.category)}</span>
              ${!hasActivities ? `<span class="cr-badge ${ev.priceCents > 0 ? "cr-badge-paid" : "cr-badge-active"}">${formatPrice(ev.priceCents)}</span>` : ""}
              ${showGuestPriceBadge ? `<span class="cr-badge" style="background:#e0f2fe;color:#0369a1;">Guests: ${formatPrice(guestPriceCents)}</span>` : ""}
              ${ev.allowMemberGuests && !showGuestPriceBadge ? `<span class="cr-badge" style="background:#e0f2fe;color:#0369a1;">Guests Welcome</span>` : ""}
              ${!ev.membershipRequired && !ev.allowMemberGuests ? `<span class="cr-badge" style="background:#e0f2fe;color:#0369a1;">Open to Guests</span>` : ""}
              ${ev.requireEventWaiver ? `<span class="cr-badge" style="background:#fef3c7;color:#92400e;">Waiver Required</span>` : ""}
            </div>
            <h3 style="margin:0;font-size:18px;${isCanceled ? "text-decoration:line-through;color:#991b1b;" : ""}">${escapeHtml(ev.title)}</h3>
          </div>
          <div>${actionHtml}</div>
        </div>
        ${offeredBannersHtml}
        ${activitiesHtml}
        ${
          isCanceled && ev.cancelReason
            ? `<div style="padding:10px 12px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;color:#991b1b;font-size:13px;"><strong>Cancellation note:</strong> ${escapeHtml(ev.cancelReason)}</div>`
            : ""
        }
        <div class="cr-muted" style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;">
          <span><strong>When:</strong> ${whenHtml}</span>
          <span><strong>Where:</strong> ${whereHtml}</span>
          <span><strong>Roster:</strong> ${rosterHtml}</span>
        </div>
        ${
          ev.images && ev.images.length > 0
            ? `
          <div class="cr-event-gallery ${ev.images.length === 1 ? "cr-event-gallery-single" : ""}">
            ${ev.images
              .map(
                (img) => `
              <img
                src="${escapeHtml(img.url)}"
                alt="${escapeHtml(img.alt || ev.title)}"
                loading="lazy"
                data-zoom-img="${escapeHtml(img.url)}"
              />
            `,
              )
              .join("")}
          </div>
        `
            : ""
        }
        ${ev.description ? `<p style="margin:0;font-size:14px;line-height:1.55;color:#334155;white-space:pre-line;">${renderSafeRichText(ev.description)}</p>` : ""}
        ${myGuestsHtml}
        ${
          Boolean(user) && ev.workoutNotes?.trim()
            ? `<div class="cr-workout-box"><div class="cr-workout-label">Workout</div><div style="white-space:pre-line;">${renderSafeRichText(ev.workoutNotes.trim())}</div></div>`
            : ""
        }
      </div>
    `;
  }

  private renderMonthlyGrid(events: ClubEvent[], user: ClubUser | null): string {
    if (!user && !events.some((e) => e.startsAt != null)) {
      return `
        <div class="cr-cal-grid-wrap cr-card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
          <div>
            <h3 style="margin:0 0 4px;font-size:18px;">Monthly Calendar Grid</h3>
            <div class="cr-muted">Session dates and locations are <span class="cr-hidden-pill">Hidden</span> until you sign in.</div>
          </div>
          <button type="button" class="cr-btn" data-open-signin>Sign In to View Calendar Grid</button>
        </div>
      `;
    }

    const now = new Date();
    const viewDate = new Date(now.getFullYear(), now.getMonth() + this.gridMonthOffset, 1);
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();
    const monthLabel = viewDate.toLocaleString(undefined, { month: "long", year: "numeric" });

    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((firstWeekday + daysInMonth) / 7) * 7;

    const eventsByDayKey = new Map<string, ClubEvent[]>();
    for (const ev of events) {
      if (!ev.startsAt) continue;
      const d = new Date(ev.startsAt);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      const list = eventsByDayKey.get(key) ?? [];
      list.push(ev);
      eventsByDayKey.set(key, list);
    }

    const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
    const cells: string[] = [];

    for (let i = 0; i < totalCells; i += 1) {
      const cellDate = new Date(year, month, i - firstWeekday + 1);
      const isOutside = cellDate.getMonth() !== month;
      const key = `${cellDate.getFullYear()}-${cellDate.getMonth()}-${cellDate.getDate()}`;
      const isToday = key === todayKey;
      const dayEvents = eventsByDayKey.get(key) ?? [];

      const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const pills = dayEvents
        .map((ev) => {
          const isCanceled = Boolean(ev.canceledAt);
          const isPastPill = Boolean(ev.endsAt && new Date(ev.endsAt).getTime() < startOfTodayMs);
          const check = !isCanceled && ev.myRegistration?.status === "confirmed" ? "&#10003; " : "";
          const timeStr = ev.startsAt
            ? new Date(ev.startsAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
            : "";
          const pillStyle = isCanceled
            ? `style="background:#fee2e2;color:#b91c1c;text-decoration:line-through;"`
            : this.getCategoryBadgeStyle(ev.category);
          return `<a href="#event-${ev.id}" data-pill-event-id="${ev.id}" class="cr-cal-pill ${categoryClass(ev.category)}${isPastPill ? " cr-cal-pill-past" : ""}" ${pillStyle} title="${escapeHtml(`${isCanceled ? "[CANCELED] " : ""}${ev.title}${timeStr ? ` (${timeStr})` : ""}${isPastPill ? " — Past Event" : ""}`)}">${check}${escapeHtml(ev.title)}</a>`;
        })
        .join("");

      cells.push(`
        <div class="cr-cal-cell ${isOutside ? "outside" : ""} ${isToday ? "today" : ""}">
          <div class="cr-cal-day">${cellDate.getDate()}</div>
          ${pills}
        </div>
      `);
    }

    return `
      <div class="cr-cal-grid-wrap">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:12px;flex-wrap:wrap;">
          <h2 style="margin:0;font-size:22px;">Monthly Calendar — ${escapeHtml(monthLabel)}</h2>
          <div style="display:flex;gap:6px;">
            <button type="button" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;" data-prev-month>&larr; Prev</button>
            <button type="button" class="cr-btn cr-btn-outline" style="padding:6px 12px;font-size:13px;" data-next-month>Next &rarr;</button>
          </div>
        </div>
        <div class="cr-cal-grid">
          ${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
            .map((d) => `<div class="cr-cal-dow">${d}</div>`)
            .join("")}
          ${cells.join("")}
        </div>
      </div>
    `;
  }
}

/** <cr-join> — Membership tier picker, configurable custom fields & waiver, and Stripe Checkout */
class CrJoinElement extends HTMLElement {
  connectedCallback() {
    injectGlobalStylesOnce();
    void this.render();
  }

  async render() {
    showSkeletonIfEmpty(this, skeletonCards(2));
    try {
      const [types, settings] = await Promise.all([
        defaultClient.listMemberTypes(),
        defaultClient.getSettings().catch(() => null),
      ]);
      const customFields = settings?.customProfileFields ?? [
        { key: "usatNumber", label: "Federation / Member # (optional)", placeholder: "" },
        { key: "emergencyContact", label: "Emergency Contact", placeholder: "Name & phone", required: true },
      ];
      const waiverVersion = settings?.waiverVersion ?? "2026-v1";
      const waiverText =
        settings?.waiverText ??
        "I accept the club Member Joining Agreement & Liability Waiver for club-organized training sessions and events.";

      const formatTierPrice = (t: {
        priceCents: number;
        billingInterval: string;
        fixedExpiresAt?: string | null;
      }) => {
        const price = t.priceCents === 0 ? "Free" : `$${(t.priceCents / 100).toFixed(0)}`;
        const interval =
          t.priceCents === 0
            ? t.billingInterval === "month"
              ? " / 1 month"
              : ""
            : t.billingInterval === "one_time"
              ? " one-time"
              : `/${escapeHtml(t.billingInterval)}`;
        const fixed = t.fixedExpiresAt
          ? `<div class="cr-muted" style="font-size:12px;">Valid through ${escapeHtml(new Date(t.fixedExpiresAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }))}</div>`
          : "";
        return `<div style="font-size:20px;font-weight:700;margin:6px 0;">${price}<span class="cr-muted">${interval}</span></div>${fixed}`;
      };

      this.innerHTML = `
        <form class="cr-wrap cr-card cr-grid" data-join-form>
          <div>
            <label style="font-weight:600;display:block;margin-bottom:8px;">1. Select Membership Tier</label>
            <div class="cr-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
              ${types
                .map(
                  (t, idx) => `
                <label class="cr-card" style="cursor:pointer;display:block;">
                  <input type="radio" name="memberTypeSlug" value="${escapeHtml(t.slug)}" ${idx === 0 ? "checked" : ""} />
                  <strong style="margin-left:6px;">${escapeHtml(t.name)}</strong>
                  ${formatTierPrice(t)}
                  <div class="cr-muted">${escapeHtml(t.description)}</div>
                </label>
              `,
                )
                .join("")}
            </div>
          </div>

          <div class="cr-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));">
            <div>
              <label style="font-weight:600;display:block;margin-bottom:4px;">First Name</label>
              <input class="cr-input" name="firstName" required />
            </div>
            <div>
              <label style="font-weight:600;display:block;margin-bottom:4px;">Last Name</label>
              <input class="cr-input" name="lastName" required />
            </div>
            <div>
              <label style="font-weight:600;display:block;margin-bottom:4px;">Email</label>
              <input class="cr-input" type="email" name="email" required />
            </div>
            <div>
              <label style="font-weight:600;display:block;margin-bottom:4px;">Phone</label>
              <input class="cr-input" name="phone" placeholder="(555) 555-0199" />
            </div>
            <div>
              <label style="font-weight:600;display:block;margin-bottom:4px;">Gender</label>
              <select class="cr-input" name="gender" required>
                <option value="">Select gender...</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="non_binary">Non-Binary</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>
            ${customFields.map((f) => renderCustomFieldControl(f, "")).join("")}
          </div>

          <label style="display:flex;gap:10px;align-items:flex-start;font-size:14px;background:#f8fafc;padding:12px;border-radius:8px;border:1px solid #e2e8f0;">
            <input type="checkbox" name="waiverAccepted" required style="margin-top:3px;" />
            <span>${escapeHtml(waiverText)} <span class="cr-muted" style="font-size:12px;">(${escapeHtml(waiverVersion)})</span></span>
          </label>

          <div>
            <button type="submit" class="cr-btn" style="font-size:16px;padding:12px 24px;">Continue to Checkout</button>
          </div>
          <div data-join-status></div>
        </form>
      `;

      this.querySelector("[data-join-form]")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const form = e.currentTarget as HTMLFormElement;
        const fd = new FormData(form);
        const statusEl = this.querySelector("[data-join-status]")!;
        statusEl.innerHTML = `<div class="cr-muted">Creating checkout session...</div>`;
        try {
          const cfPayload: Record<string, string> = {};
          for (const f of customFields) {
            cfPayload[f.key] = String(fd.get(`cf_${f.key}`) || "");
          }
          const res = await defaultClient.joinClub({
            memberTypeSlug: String(fd.get("memberTypeSlug")),
            firstName: String(fd.get("firstName")),
            lastName: String(fd.get("lastName")),
            email: String(fd.get("email")),
            phone: String(fd.get("phone") || ""),
            gender: String(fd.get("gender") || "") || undefined,
            waiverAccepted: true,
            waiverVersion,
            customFields: cfPayload,
          });
          if (res.checkoutUrl) {
            window.location.href = toSafeCheckoutTarget(res.checkoutUrl);
          } else {
            statusEl.innerHTML = `<div class="cr-alert cr-alert-ok">Membership activated! You can now sign in with your email magic link.</div>`;
          }
        } catch (err) {
          statusEl.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
        }
      });
    } catch (err) {
      this.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
    }
  }
}

/** <cr-announcements limit="5"> — Club announcements feed (content hidden when signed out) */
class CrAnnouncementsElement extends HTMLElement {
  private unsub?: () => void;

  connectedCallback() {
    injectGlobalStylesOnce();
    showSkeletonIfEmpty(this, skeletonCards(2));
    this.unsub = defaultClient.onAuthChange(() => void this.render());
    void this.render();
  }

  disconnectedCallback() {
    this.unsub?.();
  }

  async render() {
    const limit = Number(this.getAttribute("limit") ?? "10");
    try {
      const payload = await defaultClient.listAnnouncementsWithMeta();
      if (payload.announcementsHidden) {
        this.innerHTML = `
          <div class="cr-wrap cr-card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
            <div>
              <h3 style="margin:0 0 4px;font-size:18px;">Members-Only Club Announcements</h3>
              <div class="cr-muted">Sign in to read club announcements and updates.</div>
            </div>
            <button type="button" class="cr-btn" data-ann-hidden-signin>Member Sign In</button>
          </div>
        `;
        this.querySelector("[data-ann-hidden-signin]")?.addEventListener("click", () => openLoginModal());
        return;
      }
      const items = payload.announcements.slice(0, limit);
      if (items.length === 0) {
        this.innerHTML = `<div class="cr-card cr-muted">No announcements yet.</div>`;
        return;
      }
      this.innerHTML = `
        <div class="cr-wrap cr-grid">
          ${items
            .map(
              (a) => `
            <article class="cr-card">
              <div class="cr-muted" style="font-size:12px;margin-bottom:4px;">${escapeHtml(formatDateTime(a.sentAt ?? a.createdAt))}</div>
              <h3 style="margin:0 0 10px;font-size:19px;">${escapeHtml(a.subject)}</h3>
              ${
                a.bodyHidden || !a.bodyHtml
                  ? `<div class="cr-muted" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                      <span class="cr-hidden-pill">Hidden</span>
                      <span>Sign in to read this announcement.</span>
                      <button type="button" class="cr-btn cr-btn-outline" style="padding:4px 10px;font-size:12px;" data-ann-signin>Sign In</button>
                    </div>`
                  : `<div style="font-size:15px;line-height:1.6;color:#334155;">${a.bodyHtml}</div>`
              }
            </article>
          `,
            )
            .join("")}
        </div>
      `;
      this.querySelectorAll("[data-ann-signin]").forEach((btn) => {
        btn.addEventListener("click", () => openLoginModal());
      });
    } catch (err) {
      this.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
    }
  }
}

/** <cr-contact> — Contact Us email form */
class CrContactElement extends HTMLElement {
  connectedCallback() {
    injectGlobalStylesOnce();
    void this.render();
  }

  async render() {
    const [auth, settings] = await Promise.all([
      defaultClient.getMe().catch(() => ({ authenticated: false, user: null })),
      defaultClient.getSettings().catch(() => null),
    ]);
    const preName = auth.user ? `${auth.user.firstName} ${auth.user.lastName}` : "";
    const preEmail = auth.user?.email ?? "";
    const recipients = settings?.contactRecipients ?? [];

    this.innerHTML = `
      <form class="cr-wrap cr-card cr-grid" data-contact-form style="max-width:680px;">
        ${
          recipients.length > 0
            ? `
          <div>
            <label style="font-weight:600;display:block;margin-bottom:4px;">Send To</label>
            <select class="cr-input" name="recipientId">
              ${recipients
                .map((r) => `<option value="${escapeHtml(r.id)}">${escapeHtml(r.label)}</option>`)
                .join("")}
            </select>
          </div>
        `
            : ""
        }
        <div class="cr-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));">
          <div>
            <label style="font-weight:600;display:block;margin-bottom:4px;">Your Name</label>
            <input class="cr-input" name="name" value="${escapeHtml(preName)}" placeholder="Alex Morgan" required />
          </div>
          <div>
            <label style="font-weight:600;display:block;margin-bottom:4px;">Your Email</label>
            <input class="cr-input" type="email" name="email" value="${escapeHtml(preEmail)}" placeholder="you@example.com" required />
          </div>
        </div>
        <div>
          <label style="font-weight:600;display:block;margin-bottom:4px;">Subject</label>
          <input class="cr-input" name="subject" placeholder="Question about training or membership" required />
        </div>
        <div>
          <label style="font-weight:600;display:block;margin-bottom:4px;">Message</label>
          <textarea class="cr-input" name="message" rows="5" placeholder="How can our board or coaches help?" required></textarea>
        </div>
        <div>
          <button type="submit" class="cr-btn" style="padding:11px 22px;">Send Message</button>
        </div>
        <div data-contact-status></div>
      </form>
    `;

    this.querySelector("[data-contact-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const btn = form.querySelector("button[type=submit]") as HTMLButtonElement;
      const statusEl = this.querySelector("[data-contact-status]")!;
      const fd = new FormData(form);
      const recipientId = String(fd.get("recipientId") || "").trim();
      btn.disabled = true;
      btn.textContent = "Sending...";
      try {
        const res = await defaultClient.sendContactMessage({
          name: String(fd.get("name") || ""),
          email: String(fd.get("email") || ""),
          subject: String(fd.get("subject") || ""),
          message: String(fd.get("message") || ""),
          ...(recipientId ? { recipientId } : {}),
        });
        form.reset();
        statusEl.innerHTML = `<div class="cr-alert cr-alert-ok">${escapeHtml(res.message)}</div>`;
      } catch (err) {
        statusEl.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
      } finally {
        btn.disabled = false;
        btn.textContent = "Send Message";
      }
    });
  }
}

/** <cr-member-profile> — Signed-in member profile, mailing lists & billing portal */
class CrMemberProfileElement extends HTMLElement {
  private unsub?: () => void;

  connectedCallback() {
    injectGlobalStylesOnce();
    showSkeletonIfEmpty(this, skeletonCards(2));
    this.unsub = defaultClient.onAuthChange(() => void this.render());
    void this.render();
  }

  disconnectedCallback() {
    this.unsub?.();
  }

  async render() {
    const auth = await defaultClient.getMe(true).catch(() => ({ authenticated: false, user: null }));
    if (!auth.authenticated || !auth.user) {
      this.innerHTML = `
        <div class="cr-wrap cr-card">
          <h3 style="margin-top:0;">Members-Only Area</h3>
          <p class="cr-muted">Sign in with a passkey or email magic link to manage your profile, passkeys, email preferences, billing, and view the member directory.</p>
          <button type="button" class="cr-btn" data-signin>Sign In</button>
        </div>
      `;
      this.querySelector("[data-signin]")?.addEventListener("click", () => openLoginModal());
      return;
    }

    const u = auth.user;
    const [lists, passkeys, settings, platformPasskeyReady] = await Promise.all([
      defaultClient.listMailingLists().catch(() => []),
      defaultClient.listPasskeys().catch(() => [] as PasskeyItem[]),
      defaultClient.getSettings(true).catch(() => null),
      defaultClient.isPlatformPasskeyAvailable().catch(() => false),
    ]);
    const communitySlackUrl = settings?.memberCommunityLinks?.slackInviteUrl ?? null;
    const communityStravaUrl = settings?.memberCommunityLinks?.stravaClubUrl ?? null;
    const hasCommunityLinks = Boolean(communitySlackUrl || communityStravaUrl);
    const passkeysSupported = platformPasskeyReady;
    const customFields = settings?.customProfileFields ?? [
      { key: "usatNumber", label: "Federation / Member #", placeholder: "" },
      { key: "emergencyContact", label: "Emergency Contact", placeholder: "Name & phone" },
    ];

    const formatShortDate = (iso: string | null) =>
      iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "";

    const renderPasskeyRows = (items: PasskeyItem[]) => {
      if (items.length === 0) {
        return `<div class="cr-muted" style="font-size:14px;">No passkeys saved yet. Add one to sign in instantly with Face ID, Touch ID, or Windows Hello.</div>`;
      }
      return items
        .map(
          (p) => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid #f1f5f9;flex-wrap:wrap;">
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${escapeHtml(p.deviceName)}</strong>
              ${p.backedUp ? `<span class="cr-badge cr-badge-active">Synced</span>` : ""}
            </div>
            <div class="cr-muted" style="font-size:12px;">
              Added ${escapeHtml(formatShortDate(p.createdAt))}${p.lastUsedAt ? ` • Last used ${escapeHtml(formatShortDate(p.lastUsedAt))}` : ""}
            </div>
          </div>
          <button type="button" class="cr-btn cr-btn-outline" style="padding:5px 10px;font-size:12px;" data-delete-passkey="${escapeHtml(p.id)}">Remove</button>
        </div>
      `,
        )
        .join("");
    };

    this.innerHTML = `
      <div class="cr-wrap cr-grid">
        <div class="cr-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
            <div>
              <h3 style="margin:0;">${escapeHtml(u.firstName)} ${escapeHtml(u.lastName)}</h3>
              <div class="cr-muted">${escapeHtml(u.email)}</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
              <span class="cr-badge ${u.membershipStatus === "active" ? "cr-badge-active" : "cr-badge-warn"}">Membership: ${escapeHtml(u.membershipStatus)}</span>
              ${
                u.role === "coach" || u.role === "admin"
                  ? `<a href="/coach" class="cr-btn cr-btn-outline" style="padding:7px 12px;font-size:13px;">Coach Deck</a>`
                  : ""
              }
              <button type="button" class="cr-btn cr-btn-outline" data-portal>Manage Billing</button>
            </div>
          </div>
          <form data-profile-form style="margin-top:16px;" class="cr-grid">
            <div class="cr-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
              <div>
                <label style="font-weight:600;display:block;margin-bottom:4px;">Phone</label>
                <input class="cr-input" name="phone" value="${escapeHtml(u.phone ?? "")}" />
              </div>
              <div>
                <label style="font-weight:600;display:block;margin-bottom:4px;">Gender</label>
                <select class="cr-input" name="gender">
                  <option value="">Not specified</option>
                  <option value="female" ${u.gender === "female" ? "selected" : ""}>Female</option>
                  <option value="male" ${u.gender === "male" ? "selected" : ""}>Male</option>
                  <option value="non_binary" ${u.gender === "non_binary" ? "selected" : ""}>Non-Binary</option>
                  <option value="prefer_not_to_say" ${u.gender === "prefer_not_to_say" ? "selected" : ""}>Prefer not to say</option>
                </select>
              </div>
              ${customFields
                .map((f) => renderCustomFieldControl(f, String(u.customFields?.[f.key] ?? "")))
                .join("")}
            </div>
            <label style="display:flex;gap:8px;align-items:center;font-size:14px;">
              <input type="checkbox" name="directoryOptIn" ${u.directoryOptIn ? "checked" : ""} />
              Show my name and email in the members-only directory
            </label>
            <div><button type="submit" class="cr-btn">Save Profile</button></div>
            <div data-save-msg></div>
          </form>
        </div>

        ${
          hasCommunityLinks
            ? `
        <div class="cr-card">
          <h3 style="margin:0 0 6px;">Club Community</h3>
          <p class="cr-muted" style="margin:0 0 14px;">Connect with fellow club members for workouts, race updates, and group training.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            ${
              communitySlackUrl
                ? `<a href="${escapeHtml(communitySlackUrl)}" target="_blank" rel="noopener noreferrer" class="cr-btn" style="background:#4A154B;">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>
                    Join Club Slack
                  </a>`
                : ""
            }
            ${
              communityStravaUrl
                ? `<a href="${escapeHtml(communityStravaUrl)}" target="_blank" rel="noopener noreferrer" class="cr-btn" style="background:#FC4C02;">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M15.387 17.944l-2.089-4.116h-3.065L15.387 24l5.15-10.172h-3.066m-7.008-5.599l2.836 5.598h4.172L10.463 0l-7 13.828h4.169"/></svg>
                    Join Club on Strava
                  </a>`
                : ""
            }
          </div>
        </div>
        `
            : ""
        }

        <div class="cr-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px;">
            <div>
              <h3 style="margin:0;">Passkeys (Face ID / Touch ID)</h3>
              <p class="cr-muted" style="margin:4px 0 0;">Sign in with one tap — no waiting for an email code.</p>
            </div>
            ${
              passkeysSupported
                ? `<div style="display:flex;gap:8px;align-items:center;">
                    <button type="button" class="cr-btn" data-add-passkey>Add Passkey on This Device</button>
                    <button type="button" class="cr-btn cr-btn-outline" data-cancel-passkey style="display:none;">Cancel</button>
                  </div>`
                : `<span class="cr-muted" style="font-size:13px;">Open in Safari or Chrome to set up Face ID / Touch ID passkeys</span>`
            }
          </div>
          <div data-passkey-list>${renderPasskeyRows(passkeys)}</div>
          <div data-passkey-msg></div>
        </div>

        <div class="cr-card">
          <h3 style="margin-top:0;">Email Preferences</h3>
          <p class="cr-muted" style="margin-top:0;">Club announcements and workout updates are delivered directly to your inbox.</p>
          <div class="cr-grid">
            <label style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid #e2e8f0;">
              <div>
                <strong>Club Announcements &amp; Blasts</strong>
                <div class="cr-muted">Receive club-wide emails and updates. Essential account emails (sign-in codes, receipts, registered event updates) are always sent.</div>
              </div>
              <input type="checkbox" data-global-email-optin ${u.emailUnsubscribed ? "" : "checked"} />
            </label>
            ${lists
              .map(
                (l) => `
              <label style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f9;">
                <div>
                  <strong>${escapeHtml(l.name)}</strong>
                  <div class="cr-muted">${escapeHtml(l.description)}</div>
                </div>
                <input type="checkbox" data-list-slug="${escapeHtml(l.slug)}" ${l.subscribed ? "checked" : ""} />
              </label>
            `,
              )
              .join("")}
          </div>
          <div data-email-pref-msg></div>
        </div>
      </div>
    `;

    const bindPasskeyDeleteButtons = () => {
      this.querySelectorAll<HTMLButtonElement>("[data-delete-passkey]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.deletePasskey!;
          const msgEl = this.querySelector("[data-passkey-msg]")!;
          btn.disabled = true;
          btn.textContent = "Removing...";
          try {
            await defaultClient.deletePasskey(id);
            const updated = await defaultClient.listPasskeys().catch(() => [] as PasskeyItem[]);
            const listEl = this.querySelector("[data-passkey-list]");
            if (listEl) listEl.innerHTML = renderPasskeyRows(updated);
            bindPasskeyDeleteButtons();
            msgEl.innerHTML = `<div class="cr-alert cr-alert-ok">Passkey removed.</div>`;
          } catch (err) {
            btn.disabled = false;
            btn.textContent = "Remove";
            msgEl.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
          }
        });
      });
    };

    bindPasskeyDeleteButtons();

    let regAbort: AbortController | null = null;
    const cancelBtn = this.querySelector<HTMLButtonElement>("[data-cancel-passkey]");
    cancelBtn?.addEventListener("click", () => regAbort?.abort());

    this.querySelector<HTMLButtonElement>("[data-add-passkey]")?.addEventListener("click", async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      const msgEl = this.querySelector("[data-passkey-msg]")!;
      btn.disabled = true;
      btn.textContent = "Setting up passkey...";
      if (cancelBtn) cancelBtn.style.display = "inline-flex";
      msgEl.innerHTML = "";
      regAbort = new AbortController();
      try {
        await defaultClient.registerPasskey(undefined, regAbort.signal);
        const updated = await defaultClient.listPasskeys().catch(() => [] as PasskeyItem[]);
        const listEl = this.querySelector("[data-passkey-list]");
        if (listEl) listEl.innerHTML = renderPasskeyRows(updated);
        bindPasskeyDeleteButtons();
        msgEl.innerHTML = `<div class="cr-alert cr-alert-ok">Passkey saved! Next time, tap "Sign in with Passkey" to log in instantly.</div>`;
      } catch (err) {
        msgEl.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
      } finally {
        regAbort = null;
        if (cancelBtn) cancelBtn.style.display = "none";
        btn.disabled = false;
        btn.textContent = "Add Passkey on This Device";
      }
    });

    this.querySelector("[data-portal]")?.addEventListener("click", async () => {
      try {
        const url = await defaultClient.openBillingPortal();
        window.location.href = url;
      } catch (err) {
        alert((err as Error).message);
      }
    });

    this.querySelector("[data-profile-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget as HTMLFormElement);
      const msg = this.querySelector("[data-save-msg]")!;
      try {
        const cfPayload: Record<string, string> = {};
        for (const f of customFields) {
          cfPayload[f.key] = String(fd.get(`cf_${f.key}`) || "");
        }
        await defaultClient.updateProfile({
          phone: String(fd.get("phone") || ""),
          gender: String(fd.get("gender") || "") || null,
          directoryOptIn: fd.get("directoryOptIn") === "on",
          customFields: cfPayload,
        });
        msg.innerHTML = `<div class="cr-alert cr-alert-ok">Profile saved.</div>`;
      } catch (err) {
        msg.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
      }
    });

    this.querySelector<HTMLInputElement>("[data-global-email-optin]")?.addEventListener("change", async (e) => {
      const el = e.currentTarget as HTMLInputElement;
      const prefMsg = this.querySelector("[data-email-pref-msg]");
      try {
        await defaultClient.updateProfile({ emailUnsubscribed: !el.checked });
        if (prefMsg) {
          prefMsg.innerHTML = `<div class="cr-alert cr-alert-ok" style="margin-top:10px;">${el.checked ? "Subscribed to club announcement emails." : "Unsubscribed from club announcement emails."}</div>`;
        }
      } catch (err) {
        el.checked = !el.checked;
        if (prefMsg) {
          prefMsg.innerHTML = `<div class="cr-alert cr-alert-error" style="margin-top:10px;">${escapeHtml((err as Error).message)}</div>`;
        }
      }
    });

    this.querySelectorAll("[data-list-slug]").forEach((cb) => {
      cb.addEventListener("change", async () => {
        const el = cb as HTMLInputElement;
        await defaultClient.toggleMailingList(el.dataset.listSlug!, el.checked);
      });
    });
  }
}

/** <cr-directory> — Active members-only directory */
class CrDirectoryElement extends HTMLElement {
  private unsub?: () => void;

  connectedCallback() {
    injectGlobalStylesOnce();
    showSkeletonIfEmpty(this, skeletonCards(1));
    this.unsub = defaultClient.onAuthChange(() => void this.render());
    void this.render();
  }

  disconnectedCallback() {
    this.unsub?.();
  }

  async render(q = "") {
    const auth = await defaultClient.getMe().catch(() => ({ authenticated: false, user: null }));
    if (!auth.authenticated) {
      this.innerHTML = `<div class="cr-card cr-muted">Sign in as an active member to view the club directory.</div>`;
      return;
    }
    try {
      const members = await defaultClient.listDirectory(q);
      this.innerHTML = `
        <div class="cr-wrap cr-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
            <h3 style="margin:0;">Member Directory (${members.length})</h3>
            <input class="cr-input" style="max-width:260px;" placeholder="Filter by name..." value="${escapeHtml(q)}" data-dir-search />
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;">
            ${members
              .map(
                (m) => `
              <div style="padding:10px 12px;border:1px solid #e2e8f0;border-radius:8px;">
                <div style="font-weight:600;">${escapeHtml(m.firstName)} ${escapeHtml(m.lastName)}</div>
                <div class="cr-muted" style="font-size:13px;">${escapeHtml(m.email)}</div>
              </div>
            `,
              )
              .join("")}
          </div>
        </div>
      `;
      const input = this.querySelector("[data-dir-search]") as HTMLInputElement | null;
      input?.addEventListener("change", () => void this.render(input.value));
    } catch (err) {
      this.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
    }
  }
}

/** <cr-donate> — Nonprofit / club donation widget powered by Stripe or Mock Checkout */
class CrDonateElement extends HTMLElement {
  connectedCallback() {
    injectGlobalStylesOnce();
    void this.render();
  }

  async render() {
    showSkeletonIfEmpty(this, skeletonCards(1));
    const [auth, settings] = await Promise.all([
      defaultClient.getMe().catch(() => ({ authenticated: false, user: null })),
      defaultClient.getSettings().catch(() => null),
    ]);

    if (settings && !settings.donationsEnabled) {
      this.innerHTML = "";
      return;
    }

    const amounts = settings?.donationSuggestedAmountsCents ?? [2500, 5000, 10000, 25000];
    let selectedCents = amounts[1] ?? amounts[0] ?? 5000;
    const preName = auth.user ? `${auth.user.firstName} ${auth.user.lastName}` : "";
    const preEmail = auth.user?.email ?? "";
    const noteText =
      this.getAttribute("note") ||
      settings?.donationNote ||
      "Thank you for supporting our community club.";

    this.innerHTML = `
      <form class="cr-wrap cr-card cr-grid" data-donate-form style="max-width:600px;">
        <div>
          <h3 style="margin:0 0 6px;">Support the Club</h3>
          <p class="cr-muted" style="margin:0;">${escapeHtml(noteText)}</p>
        </div>

        <div>
          <label style="font-weight:600;display:block;margin-bottom:8px;">Choose an amount</label>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;" data-amount-pills>
            ${amounts
              .map(
                (cents) => `
              <button
                type="button"
                class="cr-btn ${cents === selectedCents ? "" : "cr-btn-outline"}"
                data-preset-cents="${cents}"
                style="padding:8px 16px;"
              >$${(cents / 100).toFixed(0)}</button>
            `,
              )
              .join("")}
          </div>
          <label style="font-size:13px;font-weight:600;display:block;margin-bottom:4px;">Or enter a custom amount (USD)</label>
          <input class="cr-input" type="number" min="1" step="1" name="customDollars" value="${(selectedCents / 100).toFixed(0)}" required />
        </div>

        <div class="cr-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <div>
            <label style="font-weight:600;display:block;margin-bottom:4px;">Your Name</label>
            <input class="cr-input" name="name" value="${escapeHtml(preName)}" placeholder="Alex Morgan" />
          </div>
          <div>
            <label style="font-weight:600;display:block;margin-bottom:4px;">Email (for receipt)</label>
            <input class="cr-input" type="email" name="email" value="${escapeHtml(preEmail)}" placeholder="you@example.com" required />
          </div>
        </div>

        <div>
          <label style="font-weight:600;display:block;margin-bottom:4px;">Note or Dedication (optional)</label>
          <input class="cr-input" name="note" placeholder="Youth scholarship fund, equipment, etc." />
        </div>

        <div>
          <button type="submit" class="cr-btn" style="padding:11px 22px;">Continue to Donation Checkout</button>
        </div>
        <div data-donate-status></div>
      </form>
    `;

    const customInput = this.querySelector<HTMLInputElement>("input[name=customDollars]");
    const pills = this.querySelectorAll<HTMLButtonElement>("[data-preset-cents]");
    pills.forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedCents = Number(btn.dataset.presetCents || 5000);
        if (customInput) customInput.value = String(Math.round(selectedCents / 100));
        pills.forEach((p) => {
          p.className = `cr-btn ${Number(p.dataset.presetCents) === selectedCents ? "" : "cr-btn-outline"}`;
        });
      });
    });

    this.querySelector("[data-donate-form]")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const form = e.currentTarget as HTMLFormElement;
      const btn = form.querySelector("button[type=submit]") as HTMLButtonElement;
      const statusEl = this.querySelector("[data-donate-status]")!;
      const fd = new FormData(form);
      const dollars = Number(fd.get("customDollars") || 0);
      const amountCents = Math.round(dollars * 100);
      if (!Number.isFinite(amountCents) || amountCents < 100) {
        statusEl.innerHTML = `<div class="cr-alert cr-alert-error">Please enter a donation of at least $1.</div>`;
        return;
      }

      btn.disabled = true;
      btn.textContent = "Redirecting to checkout...";
      statusEl.innerHTML = "";
      try {
        const res = await defaultClient.donate({
          amountCents,
          email: String(fd.get("email") || ""),
          name: String(fd.get("name") || "").trim() || undefined,
          note: String(fd.get("note") || "").trim() || undefined,
        });
        window.location.href = toSafeCheckoutTarget(res.checkoutUrl);
      } catch (err) {
        statusEl.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
        btn.disabled = false;
        btn.textContent = "Continue to Donation Checkout";
      }
    });
  }
}

/** <cr-members-only require-active="true"> — Declarative wrapper that hides inner static HTML until signed in */
class CrMembersOnlyElement extends HTMLElement {
  private unsub?: () => void;
  private protectedHtml: string | null = null;
  private isUnlocked = false;

  connectedCallback() {
    injectGlobalStylesOnce();
    if (this.protectedHtml === null) {
      this.protectedHtml = this.innerHTML;
      this.innerHTML = skeletonCards(1);
    }
    this.unsub = defaultClient.onAuthChange(() => void this.render());
    void this.render();
  }

  disconnectedCallback() {
    this.unsub?.();
  }

  async render() {
    const requireActive = this.getAttribute("require-active") !== "false";
    const heading = this.getAttribute("heading") || "Members-Only Content";
    const message =
      this.getAttribute("message") ||
      "Sign in with your club account to view this members-only section.";

    const auth = await defaultClient.getMe().catch(() => ({ authenticated: false, user: null }));
    if (!auth.authenticated || !auth.user) {
      this.isUnlocked = false;
      this.innerHTML = `
        <div class="cr-wrap cr-card">
          <h3 style="margin-top:0;">${escapeHtml(heading)}</h3>
          <p class="cr-muted">${escapeHtml(message)}</p>
          <button type="button" class="cr-btn" data-mo-signin>Member Sign In</button>
        </div>
      `;
      this.querySelector("[data-mo-signin]")?.addEventListener("click", () => openLoginModal());
      return;
    }

    if (requireActive && auth.user.membershipStatus !== "active" && auth.user.role === "member") {
      this.isUnlocked = false;
      this.innerHTML = `
        <div class="cr-wrap cr-card">
          <h3 style="margin-top:0;">Active Membership Required</h3>
          <p class="cr-muted">Your membership is currently <strong>${escapeHtml(auth.user.membershipStatus)}</strong>. Renew to unlock this members-only content.</p>
          <a href="/join.html" class="cr-btn">Renew Membership</a>
        </div>
      `;
      return;
    }

    if (!this.isUnlocked) {
      this.isUnlocked = true;
      this.innerHTML = this.protectedHtml ?? "";
    }
  }
}

/** <cr-board contact-url="/contact.html"> — Public Board of Directors & Club Leadership directory */
class CrBoardElement extends HTMLElement {
  connectedCallback() {
    injectGlobalStylesOnce();
    void this.render();
  }

  async render() {
    showSkeletonIfEmpty(this, skeletonCards(2));
    try {
      const roles = await defaultClient.listClubRoles();
      const contactUrl = this.getAttribute("contact-url") || "/contact.html";
      if (roles.length === 0) {
        this.innerHTML = `<div class="cr-wrap cr-card cr-muted">Club leadership positions will appear here soon.</div>`;
        return;
      }

      this.innerHTML = `
        <div class="cr-wrap" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px;">
          ${roles
            .map((r) => {
              const names =
                r.members.length > 0
                  ? r.members.map((m) => `${m.firstName} ${m.lastName}`).join(", ")
                  : "Open Position";
              return `
              <div class="cr-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
                <div>
                  <div class="cr-badge" style="margin-bottom:8px;">${escapeHtml(r.title)}</div>
                  <div style="font-size:17px;font-weight:700;">${escapeHtml(names)}</div>
                  ${r.description ? `<p class="cr-muted" style="margin:6px 0 0;font-size:13px;line-height:1.5;">${escapeHtml(r.description)}</p>` : ""}
                </div>
                ${
                  r.showInContact && r.members.length > 0
                    ? `<div><a href="${escapeHtml(contactUrl)}" class="cr-btn cr-btn-outline" style="padding:5px 12px;font-size:12px;">Contact</a></div>`
                    : ""
                }
              </div>
            `;
            })
            .join("")}
        </div>
      `;
    } catch (err) {
      this.innerHTML = `<div class="cr-alert cr-alert-error">${escapeHtml((err as Error).message)}</div>`;
    }
  }
}

let loginTriggerBound = false;

export function registerClubRosterComponents() {
  if (!customElements.get("cr-auth")) customElements.define("cr-auth", CrAuthElement);
  if (!customElements.get("cr-calendar")) customElements.define("cr-calendar", CrCalendarElement);
  if (!customElements.get("cr-join")) customElements.define("cr-join", CrJoinElement);
  if (!customElements.get("cr-announcements")) customElements.define("cr-announcements", CrAnnouncementsElement);
  if (!customElements.get("cr-contact")) customElements.define("cr-contact", CrContactElement);
  if (!customElements.get("cr-member-profile")) customElements.define("cr-member-profile", CrMemberProfileElement);
  if (!customElements.get("cr-directory")) customElements.define("cr-directory", CrDirectoryElement);
  if (!customElements.get("cr-donate")) customElements.define("cr-donate", CrDonateElement);
  if (!customElements.get("cr-members-only")) customElements.define("cr-members-only", CrMembersOnlyElement);
  if (!customElements.get("cr-board")) customElements.define("cr-board", CrBoardElement);

  if (!loginTriggerBound && typeof document !== "undefined") {
    loginTriggerBound = true;
    document.addEventListener("click", (e) => {
      const target = (e.target as HTMLElement | null)?.closest("[data-cr-login-email]") as HTMLElement | null;
      if (target) {
        e.preventDefault();
        openLoginModal(undefined, target.getAttribute("data-cr-login-email") ?? "");
      }
    });
  }
}
