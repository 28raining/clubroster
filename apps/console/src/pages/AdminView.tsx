import { useEffect, useRef, useState } from "react";
import { apiFetch, type EventImageItem, type MediaAssetItem, type SessionEvent } from "../api";
import { AdminChartsTab } from "../components/AdminChartsTab";
import { AdminMediaTab, MediaPickerModal } from "../components/AdminMediaTab";

function renderSimpleEmailPreviewHtml(md: string, accentColor = "#0284c7"): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const lines = md.split("\n");
  const out: string[] = [];
  let inList = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (inList) {
        out.push("</ul>");
        inList = false;
      }
      continue;
    }
    const formatInline = (txt: string) =>
      esc(txt)
        .replace(
          /!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g,
          '<img src="$2" alt="$1" style="max-width:100%;border-radius:8px;margin:8px 0;display:block;" />',
        )
        .replace(
          /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
          `<a href="$2" style="color:${accentColor};">$1</a>`,
        )
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\*([^*]+)\*/g, "<em>$1</em>");

    if (line.startsWith("### ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h3 style="margin:12px 0 6px;">${formatInline(line.slice(4))}</h3>`);
    } else if (line.startsWith("## ")) {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<h2 style="margin:14px 0 6px;">${formatInline(line.slice(3))}</h2>`);
    } else if (line.startsWith("- ") || line.startsWith("* ")) {
      if (!inList) { out.push("<ul style='margin:8px 0;padding-left:20px;'>"); inList = true; }
      out.push(`<li>${formatInline(line.slice(2))}</li>`);
    } else {
      if (inList) { out.push("</ul>"); inList = false; }
      out.push(`<p style="margin:0 0 10px;line-height:1.6;">${formatInline(line)}</p>`);
    }
  }
  if (inList) out.push("</ul>");
  return out.join("");
}

interface AdminMember {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  gender?: string | null;
  lastLoginAt?: string | null;
  role: "member" | "coach" | "admin";
  membershipStatus: string | null;
  memberTypeName?: string | null;
  memberTypeSlug?: string | null;
  startsAt?: string | null;
  expiresAt: string | null;
  deletedAt?: string | null;
  directoryOptIn?: boolean;
  emailBounced: boolean;
  emailBounceReason?: string | null;
  emailUnsubscribed?: boolean;
  customFields?: Record<string, string | number | boolean | null>;
  clubRoles?: Array<{ id: string; slug: string; title: string }>;
}

interface ClubRoleRecord {
  id: string;
  slug: string;
  title: string;
  description: string;
  sortOrder: number;
  isPublic: boolean;
  showInContact: boolean;
  members: Array<{
    id: string;
    firstName: string;
    lastName: string;
    email?: string;
    role?: string;
    membershipStatus?: string | null;
  }>;
}

interface MemberTypeRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  priceCents: number;
  billingInterval: "year" | "month" | "one_time";
  fixedExpiresAt: string | null;
  availableFrom: string | null;
  availableUntil: string | null;
  stripePriceId: string | null;
  active: boolean;
}

interface MailingListRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  defaultSubscribed: boolean;
}

interface AnnouncementRecord {
  id: string;
  subject: string;
  bodyMarkdown?: string | null;
  bodyHtml: string | null;
  audienceType: string;
  mailingListId?: string | null;
  eventId?: string | null;
  eventActivityId?: string | null;
  memberTypeSlug?: string | null;
  clubRoleSlug?: string | null;
  expiringWithinDays?: number | null;
  status?: "draft" | "scheduled" | "sent";
  scheduledFor?: string | null;
  isPublicArchive?: boolean;
  includeUnsubscribed?: boolean;
  recipientCount: number;
  sentAt: string | null;
  createdAt?: string | null;
}

interface UsageReport {
  billingMonth: string;
  periodStart: string;
  email: {
    sentThisMonth: number;
    announcementEmailsThisMonth: number;
    authEmailsThisMonth: number;
    monthlyLimit: number;
    percentUsed: number;
    warning: boolean;
  };
  emailHealth: {
    provider: string;
    emailFrom: string;
    devInboxEnabled: boolean;
    hasRecentFallback: boolean;
    recentFallbackCount: number;
    lastFallbackAt: string | null;
    lastFallbackReason: string | null;
    lastSuccessAt: string | null;
  };
  database: {
    members: number;
    activeMembers: number;
    events: number;
    announcements: number;
    transactions: number;
    registrations: number;
  };
  cloudflare: {
    configured: boolean;
    periodStart?: string;
    workersRequestsThisMonth?: number | null;
    d1ReadQueriesThisMonth?: number | null;
    d1WriteQueriesThisMonth?: number | null;
    d1RowsReadThisMonth?: number | null;
    d1RowsWrittenThisMonth?: number | null;
    error?: string;
  };
}

interface TransactionRecord {
  id: string;
  type: string;
  amountCents: number;
  status: string;
  description: string;
  userEmail: string | null;
  memberName?: string | null;
  tierOrEvent?: string | null;
  estimatedFeeCents?: number;
  estimatedNetCents?: number;
  stripeSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  createdAt: string;
}

interface TransactionSummary {
  count: number;
  succeededCount: number;
  grossCents: number;
  estimatedFeeCents: number;
  estimatedNetCents: number;
}

interface OAuthConnectionRecord {
  id: string;
  clientId: string;
  clientName: string;
  userEmail: string;
  userName: string;
  userRole: string;
  scope: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

interface SlackWebhookSetting {
  id: string;
  label: string;
  webhookUrl: string;
  categories: string[];
}

interface MemberCommunityLinksSetting {
  slackEnabled: boolean;
  slackInviteUrl: string;
  stravaEnabled: boolean;
  stravaClubUrl: string;
}

interface EmailThemeSetting {
  logoUrl: string;
  logoHeightPx: number;
  headerBgColor: string;
  headerTextColor: string;
  accentColor: string;
  footerNote: string;
}

const EMAIL_THEME_PRESETS: Array<{
  name: string;
  headerBgColor: string;
  headerTextColor: string;
  accentColor: string;
}> = [
  { name: "Classic Navy", headerBgColor: "#0f172a", headerTextColor: "#ffffff", accentColor: "#0284c7" },
  { name: "Clean Light", headerBgColor: "#ffffff", headerTextColor: "#0f172a", accentColor: "#0284c7" },
  { name: "Athletic Blue", headerBgColor: "#0369a1", headerTextColor: "#ffffff", accentColor: "#0284c7" },
  { name: "Track Crimson", headerBgColor: "#991b1b", headerTextColor: "#ffffff", accentColor: "#dc2626" },
  { name: "Endurance Forest", headerBgColor: "#14532d", headerTextColor: "#ffffff", accentColor: "#059669" },
];

function isLightHexColor(hex: string): boolean {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.72;
}

interface PrivacySettings {
  publicShowEventsList: boolean;
  publicShowEventTime: boolean;
  publicShowEventLocation: boolean;
  publicShowEventDescription: boolean;
  publicShowEventRoster: boolean;
  publicShowAnnouncementTitles: boolean;
  publicShowAnnouncementBodies: boolean;
}

interface PageVisibilityRule {
  path: string;
  access: "public" | "signed_in" | "active_member";
}

interface RenewalRemindersSetting {
  enabled: boolean;
  daysBefore: number[];
  sendPostExpiry: boolean;
}

interface FullClubSettings {
  enableCoachCheckin: boolean;
  eventCategories: Array<{ slug: string; label: string; color?: string }>;
  waiverVersion: string;
  waiverText: string;
  customProfileFields: Array<{
    key: string;
    label: string;
    type?: "text" | "select" | "tel" | "email" | "date";
    options?: string[];
    placeholder?: string;
    required?: boolean;
  }>;
  contactRecipients: Array<{ id: string; label: string; email: string }>;
  slackWebhooks: SlackWebhookSetting[];
  memberCommunityLinks: MemberCommunityLinksSetting;
  emailTheme: EmailThemeSetting;
  renewalReminders: RenewalRemindersSetting;
  donationsEnabled: boolean;
  donationSuggestedAmountsCents: number[];
  donationNote: string;
  privacy: PrivacySettings;
  pageVisibilityRules: PageVisibilityRule[];
  monthlyEmailLimit: number;
}

const DEFAULT_ADMIN_SETTINGS: FullClubSettings = {
  enableCoachCheckin: true,
  eventCategories: [
    { slug: "swim", label: "Swim" },
    { slug: "bike", label: "Bike" },
    { slug: "run", label: "Run" },
    { slug: "clinic", label: "Clinic" },
    { slug: "social", label: "Social" },
    { slug: "race", label: "Race" },
    { slug: "volunteer", label: "Volunteer" },
    { slug: "board", label: "Board" },
    { slug: "program", label: "Program" },
  ],
  waiverVersion: "2026-v1",
  waiverText:
    "I accept the club liability waiver and release of claims for all club-organized training sessions, group workouts, and events.",
  customProfileFields: [],
  contactRecipients: [],
  slackWebhooks: [],
  memberCommunityLinks: {
    slackEnabled: false,
    slackInviteUrl: "",
    stravaEnabled: false,
    stravaClubUrl: "",
  },
  emailTheme: {
    logoUrl: "",
    logoHeightPx: 44,
    headerBgColor: "#0f172a",
    headerTextColor: "#ffffff",
    accentColor: "#0284c7",
    footerNote: "",
  },
  renewalReminders: {
    enabled: false,
    daysBefore: [30, 7],
    sendPostExpiry: true,
  },
  donationsEnabled: true,
  donationSuggestedAmountsCents: [2500, 5000, 10000, 25000],
  donationNote: "Thank you for supporting our community club.",
  privacy: {
    publicShowEventsList: true,
    publicShowEventTime: false,
    publicShowEventLocation: false,
    publicShowEventDescription: true,
    publicShowEventRoster: false,
    publicShowAnnouncementTitles: true,
    publicShowAnnouncementBodies: false,
  },
  pageVisibilityRules: [],
  monthlyEmailLimit: 3000,
};

interface BackupObjectMeta {
  key: string;
  kind: "daily" | "manual" | "pre-restore";
  createdAt: string;
  sizeBytes: number;
  label: string;
}

interface BackupsListResponse {
  storageProvider: "r2" | "s3" | "local" | "memory" | "none";
  configured: boolean;
  retentionDays: number;
  githubBackupRepo: string | null;
  backups: BackupObjectMeta[];
  error?: string;
}

interface BackupInspectResponse {
  ok: boolean;
  key: string;
  sizeBytes: number;
  createdAt: string;
  clubName: string;
  clubDomain: string;
  appVersion: string;
  counts: Record<string, number>;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatBackupOptionLabel(b: BackupObjectMeta): string {
  const dt = new Date(b.createdAt).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  const kindLabel =
    b.kind === "pre-restore"
      ? "Pre-Restore Snapshot"
      : b.kind === "daily"
        ? "Daily Backup"
        : "Manual Backup";
  return `${dt} — ${kindLabel} (${formatByteSize(b.sizeBytes)})`;
}

function formatBackupProviderName(p: BackupsListResponse["storageProvider"]): string {
  if (p === "r2") return "Cloudflare R2";
  if (p === "s3") return "S3-Compatible Storage";
  if (p === "local") return "Server Local Disk";
  if (p === "memory") return "Demo In-Memory Storage";
  return "Manual Download Only";
}

function BusySpinner() {
  return <span className="spinner" aria-hidden="true" />;
}

function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function readEventWaiverFile(
  file: File,
): Promise<
  | { kind: "pdf"; fileName: string; base64: string }
  | { kind: "text"; fileName: string; text: string }
  | { kind: "error"; message: string }
> {
  const nameLower = file.name.toLowerCase();
  if (file.type === "application/pdf" || nameLower.endsWith(".pdf")) {
    if (file.size > 1_572_864) {
      return { kind: "error", message: "Waiver PDF must be 1.5 MB or smaller." };
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.onerror = () => reject(new Error("Could not read PDF file."));
      reader.readAsDataURL(file);
    });
    const commaIdx = dataUrl.indexOf(",");
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    return { kind: "pdf", fileName: file.name, base64 };
  }
  if (file.type.startsWith("text/") || nameLower.endsWith(".txt") || nameLower.endsWith(".md")) {
    if (file.size > 200_000) {
      return { kind: "error", message: "Text waiver file is too large (max 200 KB)." };
    }
    const text = await file.text();
    return { kind: "text", fileName: file.name, text: text.slice(0, 20000) };
  }
  return { kind: "error", message: "Please upload a PDF (.pdf) or text (.txt, .md) waiver file." };
}

function MemberAssignPicker({
  candidates,
  roleTitle,
  busy,
  onAssign,
}: {
  candidates: AdminMember[];
  roleTitle: string;
  busy: boolean;
  onAssign: (member: AdminMember) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const sortedCandidates = [...candidates].sort((a, b) => {
    const nameCmp = `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`, undefined, {
      sensitivity: "base",
    });
    if (nameCmp !== 0) return nameCmp;
    return a.email.localeCompare(b.email, undefined, { sensitivity: "base" });
  });

  const q = query.trim().toLowerCase();
  const filtered = q
    ? sortedCandidates.filter((m) => {
        const full = `${m.firstName} ${m.lastName}`.toLowerCase();
        const rev = `${m.lastName}, ${m.firstName}`.toLowerCase();
        return full.includes(q) || rev.includes(q) || m.email.toLowerCase().includes(q);
      })
    : sortedCandidates;

  const MAX_SHOWN = 50;
  const shown = filtered.slice(0, MAX_SHOWN);
  const safeIdx = shown.length > 0 ? Math.min(highlightIdx, shown.length - 1) : 0;

  const pickMember = (member: AdminMember) => {
    setQuery("");
    setOpen(false);
    setHighlightIdx(0);
    onAssign(member);
  };

  return (
    <div ref={containerRef} className="member-picker">
      <div className="search-box" style={{ maxWidth: "100%", minWidth: 0 }}>
        <span className="search-box-icon" aria-hidden="true">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
        </span>
        <input
          type="text"
          className="input"
          disabled={busy}
          placeholder={busy ? "Assigning..." : `Search member to assign to ${roleTitle}...`}
          aria-label={`Search member to assign to ${roleTitle}`}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setHighlightIdx(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!open && (e.key === "ArrowDown" || e.key === "Enter")) {
              setOpen(true);
              return;
            }
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHighlightIdx((i) => Math.min(shown.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlightIdx((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter" && open && shown[safeIdx]) {
              e.preventDefault();
              pickMember(shown[safeIdx]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {busy ? (
          <span style={{ position: "absolute", right: 10, display: "inline-flex" }}>
            <BusySpinner />
          </span>
        ) : query ? (
          <button
            type="button"
            className="search-box-clear"
            aria-label="Clear member search"
            onClick={() => {
              setQuery("");
              setHighlightIdx(0);
            }}
          >
            &times;
          </button>
        ) : null}
      </div>

      {open && !busy && (
        <div className="member-picker-menu" role="listbox" aria-label={`Members for ${roleTitle}`}>
          {shown.length === 0 ? (
            <div className="muted" style={{ padding: "10px 12px", fontSize: 13 }}>
              {sortedCandidates.length === 0
                ? "All active members are already assigned to this role."
                : `No members match "${query.trim()}".`}
            </div>
          ) : (
            <>
              {shown.map((m, idx) => (
                <button
                  key={m.id}
                  type="button"
                  role="option"
                  aria-selected={idx === safeIdx}
                  className={`member-picker-option ${idx === safeIdx ? "highlighted" : ""}`}
                  onMouseEnter={() => setHighlightIdx(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickMember(m);
                  }}
                >
                  <span className="member-picker-option-meta">
                    <span className="member-picker-option-name">
                      {m.firstName} {m.lastName}
                    </span>
                    <span className="member-picker-option-email">{m.email}</span>
                  </span>
                  <span className="member-picker-option-action">+ Assign</span>
                </button>
              ))}
              {filtered.length > MAX_SHOWN && (
                <div className="member-picker-footer">
                  Showing first {MAX_SHOWN} of {filtered.length} members (A&ndash;Z) — type a name or email to narrow.
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface EmailRoutingStatus {
  clubDomain: string;
  outbound: {
    provider: string;
    emailFrom: string;
    resendConfigured: boolean;
    resendDomainStatus?: "verified" | "pending" | "not_found" | "error";
    resendDomainName?: string | null;
    error?: string;
  };
  cloudflare: {
    configured: boolean;
    zoneId?: string | null;
    zoneName?: string | null;
    routingEnabled?: boolean | null;
    routingStatus?: string | null;
    catchAllEnabled?: boolean | null;
    catchAllAction?: string | null;
    catchAllWorker?: string | null;
    destinationsChecked: boolean;
    destinations: Record<string, "verified" | "pending" | "unverified">;
    error?: string;
  };
}

interface ActivityDraft {
  id: string;
  name: string;
  description: string;
  priceDollars: string;
  guestPriceDollars: string;
  capacity: string;
  startsAt: string;
  endsAt: string;
  membershipMode: "inherit" | "members_only" | "guests_allowed";
}

function slugifyActivityId(name: string, fallbackIndex: number): string {
  const s = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
  return s || `activity-${fallbackIndex + 1}`;
}

function serializeActivityDrafts(drafts: ActivityDraft[]) {
  const used = new Set<string>();
  return drafts
    .filter((d) => d.name.trim().length > 0)
    .map((d, idx) => {
      let id = d.id.trim().toLowerCase() || slugifyActivityId(d.name, idx);
      if (!/^[a-z0-9][a-z0-9_-]{0,47}$/.test(id)) {
        id = slugifyActivityId(d.name, idx);
      }
      while (used.has(id)) {
        id = `${id.slice(0, 42)}-${idx + 1}`;
      }
      used.add(id);
      const startIso =
        d.startsAt.trim() && !Number.isNaN(new Date(d.startsAt).getTime())
          ? new Date(d.startsAt).toISOString()
          : null;
      const endIso =
        d.endsAt.trim() && !Number.isNaN(new Date(d.endsAt).getTime())
          ? new Date(d.endsAt).toISOString()
          : null;
      return {
        id,
        name: d.name.trim(),
        ...(d.description.trim() ? { description: d.description.trim() } : {}),
        priceCents: Math.max(0, Math.round(Number(d.priceDollars || 0) * 100)),
        guestPriceCents:
          d.guestPriceDollars.trim() !== ""
            ? Math.max(0, Math.round(Number(d.guestPriceDollars) * 100))
            : null,
        capacity: d.capacity.trim() !== "" ? Math.max(1, Number(d.capacity)) : null,
        startsAt: startIso,
        endsAt: endIso,
        membershipRequired:
          d.membershipMode === "members_only"
            ? true
            : d.membershipMode === "guests_allowed"
              ? false
              : null,
      };
    });
}

function formatGenderLabel(g?: string | null): string {
  if (g === "female") return "Female";
  if (g === "male") return "Male";
  if (g === "non_binary") return "Non-Binary";
  if (g === "prefer_not_to_say") return "Prefer not to say";
  return "";
}

export function AdminView() {
  const [tab, setTab] = useState<
    "members" | "events" | "comms" | "money" | "media" | "charts" | "settings"
  >("members");
  const [commsSection, setCommsSection] = useState<"compose" | "lists" | "aliases">("compose");
  const [moneySection, setMoneySection] = useState<"transactions" | "tiers">("transactions");
  const [mediaPickerTarget, setMediaPickerTarget] = useState<
    null | "create_event" | "edit_event" | "email"
  >(null);
  const [settingsSection, setSettingsSection] = useState<"general" | "backups" | "mcp" | "usage">("general");
  const [backupsInfo, setBackupsInfo] = useState<BackupsListResponse | null>(null);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [selectedBackupKey, setSelectedBackupKey] = useState("");
  const [inspectedBackup, setInspectedBackup] = useState<BackupInspectResponse | null>(null);
  const [inspectingBackup, setInspectingBackup] = useState(false);
  const [restoreConfirmChecked, setRestoreConfirmChecked] = useState(false);
  const [uploadedBackupObj, setUploadedBackupObj] = useState<{
    fileName: string;
    clubName: string;
    createdAt: string;
    counts: Record<string, number>;
    raw: unknown;
  } | null>(null);
  const [uploadRestoreConfirmChecked, setUploadRestoreConfirmChecked] = useState(false);
  const [memberStatusFilter, setMemberStatusFilter] = useState<
    "all" | "active" | "pending" | "expired" | "canceled" | "deleted"
  >("all");
  const [memberTierFilter, setMemberTierFilter] = useState<string>("");
  const [initialLoading, setInitialLoading] = useState(true);
  const [busyKeys, setBusyKeys] = useState<Record<string, boolean>>({});
  const [counts, setCounts] = useState<Record<string, number>>({ active: 0, pending: 0, expired: 0 });
  const [members, setMembers] = useState<AdminMember[]>([]);
  const [clubRoles, setClubRoles] = useState<ClubRoleRecord[]>([]);
  const [memberTypes, setMemberTypes] = useState<MemberTypeRecord[]>([]);
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [pastEvents, setPastEvents] = useState<SessionEvent[]>([]);
  const [sessionsView, setSessionsView] = useState<"upcoming" | "past">("upcoming");
  const [loadingPastEvents, setLoadingPastEvents] = useState(false);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [expandedAnnIds, setExpandedAnnIds] = useState<Record<string, boolean>>({});
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [txSummary, setTxSummary] = useState<TransactionSummary>({
    count: 0,
    succeededCount: 0,
    grossCents: 0,
    estimatedFeeCents: 0,
    estimatedNetCents: 0,
  });
  const [txFrom, setTxFrom] = useState("");
  const [txTo, setTxTo] = useState("");
  const [txType, setTxType] = useState("");
  const [clubName, setClubName] = useState("");
  const [clubDomain, setClubDomain] = useState("yourclub.org");
  const [emailRoutingStatus, setEmailRoutingStatus] = useState<EmailRoutingStatus | null>(null);
  const [loadingEmailRouting, setLoadingEmailRouting] = useState(true);
  const [loadingUsage, setLoadingUsage] = useState(true);
  const [renewalDaysInput, setRenewalDaysInput] = useState("30, 7");
  const [oauthConnections, setOauthConnections] = useState<OAuthConnectionRecord[]>([]);
  const [lists, setLists] = useState<MailingListRecord[]>([]);
  const [settings, setSettings] = useState<FullClubSettings>(DEFAULT_ADMIN_SETTINGS);
  const [usage, setUsage] = useState<UsageReport | null>(null);
  const [monthlyLimitInput, setMonthlyLimitInput] = useState("3000");
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  const isBusy = (key: string) => Boolean(busyKeys[key]);
  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyKeys[key]) return;
    setBusyKeys((prev) => ({ ...prev, [key]: true }));
    try {
      await fn();
    } finally {
      setBusyKeys((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  // Email Alias / Role creation state
  const [aliasSlug, setAliasSlug] = useState("");
  const [aliasSlugEdited, setAliasSlugEdited] = useState(false);
  const [roleTitle, setRoleTitle] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [roleContact, setRoleContact] = useState(true);

  // Quick Add Member state
  const [mEmail, setMEmail] = useState("");
  const [mFirst, setMFirst] = useState("");
  const [mLast, setMLast] = useState("");
  const [mRole, setMRole] = useState("member");
  const [mStatus, setMStatus] = useState("active");
  const [memberSearch, setMemberSearch] = useState("");

  // Edit Member modal state
  const [editingMember, setEditingMember] = useState<AdminMember | null>(null);
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editGender, setEditGender] = useState("");
  const [editRole, setEditRole] = useState<"member" | "coach" | "admin">("member");
  const [editStatus, setEditStatus] = useState<"active" | "pending" | "expired" | "canceled">("active");
  const [editMemberTypeSlug, setEditMemberTypeSlug] = useState("");
  const [editStartsAt, setEditStartsAt] = useState("");
  const [editExpiresAt, setEditExpiresAt] = useState("");
  const [editDirectoryOptIn, setEditDirectoryOptIn] = useState(true);
  const [editEmailBounced, setEditEmailBounced] = useState(false);
  const [editEmailUnsubscribed, setEditEmailUnsubscribed] = useState(false);
  const [editClubRoleSlugs, setEditClubRoleSlugs] = useState<string[]>([]);
  const [editCustomFields, setEditCustomFields] = useState<Record<string, string>>({});
  const [savingMemberEdit, setSavingMemberEdit] = useState(false);
  const [editMemberError, setEditMemberError] = useState("");

  // Create Event state (with optional recurrence)
  const [evTitle, setEvTitle] = useState("");
  const [evCategory, setEvCategory] = useState("swim");
  const [evLocation, setEvLocation] = useState("Civic Aquatics Center");
  const [evStarts, setEvStarts] = useState("");
  const [evEnds, setEvEnds] = useState("");
  const [evCap, setEvCap] = useState("24");
  const [evMaxWaitlist, setEvMaxWaitlist] = useState("0");
  const [evVisibility, setEvVisibility] = useState<"public" | "details_members_only" | "members_only">(
    "details_members_only",
  );
  const [evPrice, setEvPrice] = useState("0");
  const [evGuestPrice, setEvGuestPrice] = useState("");
  const [evAllowMemberGuests, setEvAllowMemberGuests] = useState(false);
  const [evMaxGuests, setEvMaxGuests] = useState("");
  const [evActivities, setEvActivities] = useState<ActivityDraft[]>([]);
  const [evAllowMultiActivities, setEvAllowMultiActivities] = useState(false);
  const [evImages, setEvImages] = useState<EventImageItem[]>([]);
  const [evDesc, setEvDesc] = useState("");
  const [evWorkout, setEvWorkout] = useState("");
  const [evAllowGuests, setEvAllowGuests] = useState(false);
  const [evRequireWaiver, setEvRequireWaiver] = useState(false);
  const [evGuestWaiverText, setEvGuestWaiverText] = useState("");
  const [evGuestWaiverFileName, setEvGuestWaiverFileName] = useState<string | null>(null);
  const [evGuestWaiverFileData, setEvGuestWaiverFileData] = useState<string | null>(null);
  const [evPostToSlack, setEvPostToSlack] = useState(false);
  const [evSlackAutoHours, setEvSlackAutoHours] = useState("");
  const [evRepeat, setEvRepeat] = useState<"none" | "weekly" | "biweekly" | "monthly">("none");
  const [evRepeatCount, setEvRepeatCount] = useState("4");

  // Edit Event modal state
  const [editingEvent, setEditingEvent] = useState<SessionEvent | null>(null);
  const [editEvTitle, setEditEvTitle] = useState("");
  const [editEvCategory, setEditEvCategory] = useState("swim");
  const [editEvLocation, setEditEvLocation] = useState("");
  const [editEvStarts, setEditEvStarts] = useState("");
  const [editEvEnds, setEditEvEnds] = useState("");
  const [editEvCap, setEditEvCap] = useState("");
  const [editEvMaxWaitlist, setEditEvMaxWaitlist] = useState("0");
  const [editEvVisibility, setEditEvVisibility] = useState<
    "public" | "details_members_only" | "members_only"
  >("details_members_only");
  const [editEvPrice, setEditEvPrice] = useState("0");
  const [editEvGuestPrice, setEditEvGuestPrice] = useState("");
  const [editEvAllowMemberGuests, setEditEvAllowMemberGuests] = useState(false);
  const [editEvMaxGuests, setEditEvMaxGuests] = useState("");
  const [editEvActivities, setEditEvActivities] = useState<ActivityDraft[]>([]);
  const [editEvAllowMultiActivities, setEditEvAllowMultiActivities] = useState(false);
  const [editEvImages, setEditEvImages] = useState<EventImageItem[]>([]);
  const [editEvMembershipRequired, setEditEvMembershipRequired] = useState(true);
  const [editEvRequireWaiver, setEditEvRequireWaiver] = useState(false);
  const [editEvWaiverText, setEditEvWaiverText] = useState("");
  const [editEvWaiverFileName, setEditEvWaiverFileName] = useState<string | null>(null);
  const [editEvWaiverFileUrl, setEditEvWaiverFileUrl] = useState<string | null>(null);
  const [editEvWaiverFileData, setEditEvWaiverFileData] = useState<string | null | undefined>(undefined);
  const [editEvSlackAutoHours, setEditEvSlackAutoHours] = useState("");
  const [editEvScope, setEditEvScope] = useState<"single" | "series">("single");
  const [editWorkoutNotes, setEditWorkoutNotes] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSlackTargetId, setEditSlackTargetId] = useState("");
  const [editEventError, setEditEventError] = useState("");
  const [savingEventEdit, setSavingEventEdit] = useState(false);

  // Cancel / Delete Event modal state
  const [eventActionModal, setEventActionModal] = useState<{
    event: SessionEvent;
    mode: "cancel" | "delete";
  } | null>(null);
  const [evActionScope, setEvActionScope] = useState<"single" | "series">("single");
  const [evActionReason, setEvActionReason] = useState("");
  const [evActionNotifyEmail, setEvActionNotifyEmail] = useState(true);
  const [evActionNotifySlack, setEvActionNotifySlack] = useState(false);
  const [evActionRefundPaid, setEvActionRefundPaid] = useState(false);
  const [evActionBusy, setEvActionBusy] = useState(false);
  const [evActionError, setEvActionError] = useState("");

  // Membership Tier form state
  const [mtSlug, setMtSlug] = useState("");
  const [mtName, setMtName] = useState("");
  const [mtPrice, setMtPrice] = useState("95");
  const [mtInterval, setMtInterval] = useState<"year" | "month" | "one_time">("year");
  const [mtFixedExp, setMtFixedExp] = useState("");
  const [mtAvailFrom, setMtAvailFrom] = useState("");
  const [mtAvailUntil, setMtAvailUntil] = useState("");
  const [mtStripePriceId, setMtStripePriceId] = useState("");
  const [mtDesc, setMtDesc] = useState("");

  // Edit Membership Tier modal state
  const [editingTier, setEditingTier] = useState<MemberTypeRecord | null>(null);
  const [editMtName, setEditMtName] = useState("");
  const [editMtPrice, setEditMtPrice] = useState("0");
  const [editMtInterval, setEditMtInterval] = useState<"year" | "month" | "one_time">("year");
  const [editMtFixedExp, setEditMtFixedExp] = useState("");
  const [editMtAvailFrom, setEditMtAvailFrom] = useState("");
  const [editMtAvailUntil, setEditMtAvailUntil] = useState("");
  const [editMtStripePriceId, setEditMtStripePriceId] = useState("");
  const [editMtDesc, setEditMtDesc] = useState("");
  const [editMtActive, setEditMtActive] = useState(true);
  const [savingTierEdit, setSavingTierEdit] = useState(false);
  const [editTierError, setEditTierError] = useState("");

  // Mailing List form state
  const [mlSlug, setMlSlug] = useState("");
  const [mlName, setMlName] = useState("");
  const [mlDesc, setMlDesc] = useState("");
  const [mlDefaultSub, setMlDefaultSub] = useState(true);

  // Email composer state
  const [editingAnnId, setEditingAnnId] = useState<string | null>(null);
  const [annSubject, setAnnSubject] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annAudience, setAnnAudience] = useState("all_active");
  const [annListSlug, setAnnListSlug] = useState("general");
  const [annEventId, setAnnEventId] = useState("");
  const [annEventActivityId, setAnnEventActivityId] = useState("");
  const [annMemberTypeSlug, setAnnMemberTypeSlug] = useState("");
  const [annClubRoleSlug, setAnnClubRoleSlug] = useState("");
  const [annExpiringDays, setAnnExpiringDays] = useState("30");
  const [annScheduledFor, setAnnScheduledFor] = useState("");
  const [annPublicArchive, setAnnPublicArchive] = useState(true);
  const [annIncludeUnsubscribed, setAnnIncludeUnsubscribed] = useState(false);
  const [emailPreviewMode, setEmailPreviewMode] = useState<"edit" | "desktop" | "mobile">("edit");
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const annTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Page visibility rule state
  const [newRulePath, setNewRulePath] = useState("");
  const [newRuleAccess, setNewRuleAccess] = useState<"public" | "signed_in" | "active_member">("active_member");

  // Settings form helpers (adding new category, custom field, contact recipient)
  const [newCatSlug, setNewCatSlug] = useState("");
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newFieldKey, setNewFieldKey] = useState("");
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldType, setNewFieldType] = useState<"text" | "select" | "tel" | "email" | "date">("text");
  const [newFieldOptions, setNewFieldOptions] = useState("");
  const [newFieldPlaceholder, setNewFieldPlaceholder] = useState("");
  const [newFieldRequired, setNewFieldRequired] = useState(false);
  const [newRecipLabel, setNewRecipLabel] = useState("");
  const [newRecipEmail, setNewRecipEmail] = useState("");
  const [newSlackLabel, setNewSlackLabel] = useState("");
  const [newSlackUrl, setNewSlackUrl] = useState("");
  const [newSlackCats, setNewSlackCats] = useState<string[]>([]);
  const [donationAmountsText, setDonationAmountsText] = useState("25, 50, 100, 250");

  const loadTransactions = async (opts?: { from?: string; to?: string; type?: string }) => {
    const qs = new URLSearchParams();
    const fromVal = opts?.from !== undefined ? opts.from : txFrom;
    const toVal = opts?.to !== undefined ? opts.to : txTo;
    const typeVal = opts?.type !== undefined ? opts.type : txType;
    if (fromVal) qs.set("from", fromVal);
    if (toVal) qs.set("to", toVal);
    if (typeVal) qs.set("type", typeVal);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    const tData = await apiFetch<{ transactions: TransactionRecord[]; summary?: TransactionSummary }>(
      `/api/v1/admin/transactions${suffix}`,
    );
    setTransactions(tData.transactions);
    if (tData.summary) setTxSummary(tData.summary);
  };

  const inspectSelectedBackup = async (key: string) => {
    if (!key) {
      setInspectedBackup(null);
      return;
    }
    setInspectingBackup(true);
    try {
      const data = await apiFetch<BackupInspectResponse>(
        `/api/v1/admin/backups/inspect?key=${encodeURIComponent(key)}`,
      );
      setInspectedBackup(data);
    } catch {
      setInspectedBackup(null);
    } finally {
      setInspectingBackup(false);
    }
  };

  const loadBackups = async (preferKey?: string) => {
    setLoadingBackups(true);
    try {
      const data = await apiFetch<BackupsListResponse>("/api/v1/admin/backups");
      setBackupsInfo(data);
      const nextKey =
        preferKey && data.backups.some((b) => b.key === preferKey)
          ? preferKey
          : selectedBackupKey && data.backups.some((b) => b.key === selectedBackupKey)
            ? selectedBackupKey
            : (data.backups[0]?.key ?? "");
      setSelectedBackupKey(nextKey);
      if (nextKey) {
        void inspectSelectedBackup(nextKey);
      } else {
        setInspectedBackup(null);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingBackups(false);
    }
  };

  const handleCreateBackupNow = async () => {
    await runAction("backup:create", async () => {
      try {
        const res = await apiFetch<{
          ok: boolean;
          storageProvider: string;
          backup: BackupObjectMeta;
          counts: Record<string, number>;
        }>("/api/v1/admin/backups", {
          method: "POST",
          body: JSON.stringify({ kind: "manual" }),
        });
        setStatusMsg(
          `Backup saved (${res.counts.users ?? 0} members, ${res.counts.events ?? 0} events, ${formatByteSize(res.backup.sizeBytes)}).`,
        );
        setError("");
        await loadBackups(res.backup.key);
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleRestoreSelectedBackup = async () => {
    if (!selectedBackupKey || !restoreConfirmChecked) return;
    await runAction("backup:restore:stored", async () => {
      try {
        const res = await apiFetch<{
          ok: boolean;
          restoredFrom: string;
          restoredCounts: Record<string, number>;
          preRestoreBackupKey: string | null;
        }>("/api/v1/admin/restore", {
          method: "POST",
          body: JSON.stringify({ key: selectedBackupKey, confirm: true }),
        });
        setRestoreConfirmChecked(false);
        setStatusMsg(
          `Restored ${res.restoredCounts.users ?? 0} members and ${res.restoredCounts.events ?? 0} events.${
            res.preRestoreBackupKey
              ? ` Your previous state was automatically saved as a Pre-Restore Snapshot (${res.preRestoreBackupKey}).`
              : ""
          }`,
        );
        setError("");
        await Promise.all([loadAll(), loadBackups(res.preRestoreBackupKey ?? undefined)]);
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleSelectUploadedBackupFile = async (file: File) => {
    try {
      let jsonText: string;
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
        if (typeof DecompressionStream === "undefined") {
          throw new Error("Your browser cannot decompress .json.gz files. Please decompress to .json first.");
        }
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
        jsonText = await new Response(stream).text();
      } else {
        jsonText = new TextDecoder().decode(bytes);
      }
      const parsed = JSON.parse(jsonText) as {
        format?: string;
        version?: number;
        createdAt?: string;
        clubName?: string;
        tables?: Record<string, unknown[]>;
      };
      if (parsed.format !== "clubroster-backup" || parsed.version !== 1 || !parsed.tables) {
        throw new Error("This file is not a valid ClubRoster backup (.json or .json.gz).");
      }
      const counts: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed.tables)) {
        counts[k] = Array.isArray(v) ? v.length : 0;
      }
      setUploadedBackupObj({
        fileName: file.name,
        clubName: parsed.clubName || "ClubRoster Backup",
        createdAt: parsed.createdAt || "",
        counts,
        raw: parsed,
      });
      setUploadRestoreConfirmChecked(false);
      setError("");
    } catch (err) {
      setUploadedBackupObj(null);
      setError((err as Error).message);
    }
  };

  const handleRestoreUploadedBackup = async () => {
    if (!uploadedBackupObj || !uploadRestoreConfirmChecked) return;
    await runAction("backup:restore:upload", async () => {
      try {
        // If no cloud/local storage is configured, trigger an automatic local browser safety download first
        if (!backupsInfo?.configured) {
          const preRes = await fetch("/api/v1/admin/backup?format=json", {
            credentials: "include",
            cache: "no-store",
          });
          if (preRes.ok) {
            const blob = await preRes.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `clubroster-pre-restore-${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
          }
        }
        const res = await apiFetch<{
          ok: boolean;
          restoredCounts: Record<string, number>;
          preRestoreBackupKey: string | null;
        }>("/api/v1/admin/restore", {
          method: "POST",
          body: JSON.stringify({ backup: uploadedBackupObj.raw, confirm: true }),
        });
        setUploadedBackupObj(null);
        setUploadRestoreConfirmChecked(false);
        setStatusMsg(
          `Restored backup file (${res.restoredCounts.users ?? 0} members, ${res.restoredCounts.events ?? 0} events).${
            res.preRestoreBackupKey
              ? ` Previous state auto-saved to storage (${res.preRestoreBackupKey}).`
              : " A pre-restore snapshot of your previous database was downloaded to your computer."
          }`,
        );
        setError("");
        await Promise.all([loadAll(), loadBackups(res.preRestoreBackupKey ?? undefined)]);
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const loadBackgroundStatuses = () => {
    setLoadingUsage(true);
    void apiFetch<UsageReport>("/api/v1/admin/usage")
      .then((uData) => setUsage(uData))
      .catch(() => null)
      .finally(() => setLoadingUsage(false));

    setLoadingEmailRouting(true);
    void apiFetch<EmailRoutingStatus>("/api/v1/admin/email-routing/status")
      .then((erData) => {
        setEmailRoutingStatus(erData);
        if (erData.clubDomain) setClubDomain(erData.clubDomain);
      })
      .catch(() => null)
      .finally(() => setLoadingEmailRouting(false));
  };

  const loadAll = async () => {
    loadBackgroundStatuses();
    try {
      const [mData, rData, mtData, eData, aData, tData, kData, lData, sData, hData] = await Promise.all([
        apiFetch<{ counts: Record<string, number>; members: AdminMember[] }>(
          "/api/v1/admin/members?includeDeleted=true",
        ),
        apiFetch<{ roles: ClubRoleRecord[] }>("/api/v1/admin/roles"),
        apiFetch<{ memberTypes: MemberTypeRecord[] }>("/api/v1/admin/member-types"),
        apiFetch<{ events: SessionEvent[] }>("/api/v1/events"),
        apiFetch<{ announcements: AnnouncementRecord[] }>(
          "/api/v1/comms/announcements?includeDrafts=true",
        ),
        apiFetch<{ transactions: TransactionRecord[]; summary?: TransactionSummary }>(
          "/api/v1/admin/transactions",
        ),
        apiFetch<{ connections: OAuthConnectionRecord[] }>("/api/v1/admin/oauth/connections").catch(() => ({
          connections: [] as OAuthConnectionRecord[],
        })),
        apiFetch<{ lists: MailingListRecord[] }>("/api/v1/comms/lists"),
        apiFetch<{ settings: FullClubSettings }>("/api/v1/admin/settings"),
        apiFetch<{ clubName?: string; clubDomain?: string }>("/api/v1/health").catch(() => ({
          clubName: "",
          clubDomain: "",
        })),
      ]);
      setCounts(mData.counts);
      setMembers(mData.members);
      setClubRoles(rData.roles);
      setMemberTypes(mtData.memberTypes);
      setEvents(eData.events);
      setAnnouncements(aData.announcements);
      setTransactions(tData.transactions);
      if (tData.summary) setTxSummary(tData.summary);
      if (hData.clubName) setClubName(hData.clubName);
      if (hData.clubDomain) setClubDomain(hData.clubDomain);
      setOauthConnections(kData.connections);
      setLists(lData.lists);
      if (lData.lists.length > 0 && !lData.lists.some((l) => l.slug === annListSlug)) {
        setAnnListSlug(lData.lists[0].slug);
      }
      if (mtData.memberTypes.length > 0 && !annMemberTypeSlug) {
        setAnnMemberTypeSlug(mtData.memberTypes[0].slug);
      }
      if (rData.roles.length > 0 && !annClubRoleSlug) {
        setAnnClubRoleSlug(rData.roles[0].slug);
      }
      if (eData.events.length > 0 && !annEventId) {
        setAnnEventId(eData.events[0].id);
      }
      const mergedRenewal = {
        ...DEFAULT_ADMIN_SETTINGS.renewalReminders,
        ...(sData.settings.renewalReminders ?? {}),
      };
      setSettings({
        ...DEFAULT_ADMIN_SETTINGS,
        ...sData.settings,
        emailTheme: {
          ...DEFAULT_ADMIN_SETTINGS.emailTheme,
          ...(sData.settings.emailTheme ?? {}),
        },
        renewalReminders: mergedRenewal,
      });
      setRenewalDaysInput(mergedRenewal.daysBefore.join(", "));
      setMonthlyLimitInput(String(sData.settings.monthlyEmailLimit ?? 3000));
      setDonationAmountsText(
        sData.settings.donationSuggestedAmountsCents.map((c) => Math.round(c / 100)).join(", "),
      );
      setError("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setInitialLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleUpsertMember = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction("member:upsert", async () => {
      try {
        await apiFetch("/api/v1/admin/members", {
          method: "POST",
          body: JSON.stringify({
            email: mEmail,
            firstName: mFirst,
            lastName: mLast,
            role: mRole,
            status: mStatus,
          }),
        });
        setMEmail("");
        setMFirst("");
        setMLast("");
        setStatusMsg("Member saved.");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const toggleMemberStatus = async (m: AdminMember) => {
    await runAction(`member:status:${m.id}`, async () => {
      try {
        const next = m.membershipStatus === "active" ? "expired" : "active";
        await apiFetch(`/api/v1/admin/members/${m.id}`, {
          method: "PATCH",
          body: JSON.stringify({ status: next }),
        });
        setStatusMsg(`Updated ${m.firstName} ${m.lastName} to ${next}.`);
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const changeMemberAccessRole = async (m: AdminMember, nextRole: "member" | "coach" | "admin") => {
    await runAction(`member:role:${m.id}`, async () => {
      try {
        await apiFetch(`/api/v1/admin/members/${m.id}`, {
          method: "PATCH",
          body: JSON.stringify({ role: nextRole }),
        });
        setStatusMsg(`Updated ${m.firstName} ${m.lastName} to ${nextRole}.`);
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const softDeleteMember = async (m: AdminMember) => {
    await runAction(`member:delete:${m.id}`, async () => {
      try {
        await apiFetch("/api/v1/admin/members/delete", {
          method: "POST",
          body: JSON.stringify({ userIds: [m.id] }),
        });
        setStatusMsg(`Moved ${m.firstName} ${m.lastName} to Deleted. You can restore them anytime.`);
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const restoreMember = async (m: AdminMember) => {
    await runAction(`member:restore:${m.id}`, async () => {
      try {
        await apiFetch("/api/v1/admin/members/restore", {
          method: "POST",
          body: JSON.stringify({ userIds: [m.id] }),
        });
        setStatusMsg(`Restored ${m.firstName} ${m.lastName} back to the club roster.`);
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const loadPastEvents = async () => {
    setLoadingPastEvents(true);
    try {
      const data = await apiFetch<{ events: SessionEvent[] }>("/api/v1/events?onlyPast=true");
      setPastEvents(data.events);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingPastEvents(false);
    }
  };

  const openEditMember = (m: AdminMember) => {
    setEditingMember(m);
    setEditFirstName(m.firstName);
    setEditLastName(m.lastName);
    setEditEmail(m.email);
    setEditPhone(m.phone ?? "");
    setEditGender(m.gender ?? "");
    setEditRole(m.role);
    const statusVal = m.membershipStatus ?? "pending";
    setEditStatus(
      statusVal === "active" || statusVal === "pending" || statusVal === "expired" || statusVal === "canceled"
        ? statusVal
        : "pending",
    );
    setEditMemberTypeSlug(m.memberTypeSlug ?? "");
    setEditStartsAt(m.startsAt ? m.startsAt.slice(0, 10) : "");
    setEditExpiresAt(m.expiresAt ? m.expiresAt.slice(0, 10) : "");
    setEditDirectoryOptIn(m.directoryOptIn ?? true);
    setEditEmailBounced(Boolean(m.emailBounced));
    setEditEmailUnsubscribed(Boolean(m.emailUnsubscribed));
    setEditClubRoleSlugs((m.clubRoles ?? []).map((r) => r.slug));
    const cf: Record<string, string> = {};
    for (const field of settings.customProfileFields) {
      const existingVal = m.customFields?.[field.key];
      cf[field.key] = existingVal == null ? "" : String(existingVal);
    }
    if (m.customFields) {
      for (const [k, v] of Object.entries(m.customFields)) {
        if (!(k in cf)) {
          cf[k] = v == null ? "" : String(v);
        }
      }
    }
    setEditCustomFields(cf);
    setEditMemberError("");
  };

  const handleSaveMemberEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || savingMemberEdit) return;
    setSavingMemberEdit(true);
    setEditMemberError("");
    try {
      const customFieldPayload: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(editCustomFields)) {
        const trimmed = v.trim();
        customFieldPayload[k] = trimmed === "" ? null : trimmed;
      }
      await apiFetch(`/api/v1/admin/members/${editingMember.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          firstName: editFirstName.trim(),
          lastName: editLastName.trim(),
          email: editEmail.trim().toLowerCase(),
          phone: editPhone.trim() || null,
          gender: editGender || null,
          role: editRole,
          status: editStatus,
          memberTypeSlug: editMemberTypeSlug || null,
          startsAt: editStartsAt || null,
          expiresAt: editExpiresAt || null,
          directoryOptIn: editDirectoryOptIn,
          emailBounced: editEmailBounced,
          emailUnsubscribed: editEmailUnsubscribed,
          clubRoles: editClubRoleSlugs,
          ...(Object.keys(customFieldPayload).length > 0 ? { customFields: customFieldPayload } : {}),
        }),
      });
      const updatedLabel = `${editFirstName.trim()} ${editLastName.trim()}`;
      setEditingMember(null);
      setStatusMsg(`Updated ${updatedLabel}.`);
      setError("");
      await loadAll();
    } catch (err) {
      setEditMemberError((err as Error).message);
    } finally {
      setSavingMemberEdit(false);
    }
  };

  const handleCreateClubRole = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction("role:create", async () => {
      try {
        const cleanedSlug = aliasSlug
          .trim()
          .toLowerCase()
          .replace(/@.*$/, "")
          .replace(/[^a-z0-9._-]+/g, "-")
          .replace(/^[-._]+|[-._]+$/g, "");
        await apiFetch("/api/v1/admin/roles", {
          method: "POST",
          body: JSON.stringify({
            ...(cleanedSlug ? { slug: cleanedSlug } : {}),
            title: roleTitle.trim(),
            description: roleDesc.trim(),
            isPublic: false,
            showInContact: roleContact,
          }),
        });
        setAliasSlug("");
        setAliasSlugEdited(false);
        setRoleTitle("");
        setRoleDesc("");
        setStatusMsg(`Created email alias ${cleanedSlug || roleTitle.trim().toLowerCase()}@${clubDomain}.`);
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleSendDestinationVerify = async (email: string) => {
    const normalized = email.trim().toLowerCase();
    await runAction(`alias:verify:${normalized}`, async () => {
      try {
        const res = await apiFetch<{ ok: boolean; status: "verified" | "pending" }>(
          "/api/v1/admin/email-routing/verify-destination",
          {
            method: "POST",
            body: JSON.stringify({ email: normalized }),
          },
        );
        setEmailRoutingStatus((prev) =>
          prev
            ? {
                ...prev,
                cloudflare: {
                  ...prev.cloudflare,
                  destinationsChecked: true,
                  destinations: {
                    ...prev.cloudflare.destinations,
                    [normalized]: res.status,
                  },
                },
              }
            : prev,
        );
        setStatusMsg(
          res.status === "verified"
            ? `${normalized} is already verified in Cloudflare Email Routing.`
            : `Sent Cloudflare verification link to ${normalized}. Ask them to click the confirmation link in their inbox.`,
        );
        setError("");
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const updateRoleMembers = async (
    role: ClubRoleRecord,
    nextUserIds: string[],
    msg: string,
    actionKey = `role:members:${role.id}`,
  ) => {
    await runAction(actionKey, async () => {
      try {
        await apiFetch(`/api/v1/admin/roles/${role.id}`, {
          method: "PATCH",
          body: JSON.stringify({ userIds: nextUserIds }),
        });
        setStatusMsg(msg);
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const patchClubRole = async (
    role: ClubRoleRecord,
    patch: Record<string, unknown>,
    msg: string,
    actionKey: string,
  ) => {
    await runAction(actionKey, async () => {
      try {
        await apiFetch(`/api/v1/admin/roles/${role.id}`, {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
        setStatusMsg(msg);
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleDeleteClubRole = async (role: ClubRoleRecord) => {
    await runAction(`role:delete:${role.id}`, async () => {
      try {
        await apiFetch(`/api/v1/admin/roles/${role.id}`, { method: "DELETE" });
        setStatusMsg(`Removed role "${role.title}".`);
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction("event:create", async () => {
      try {
        const recurrence =
          evRepeat !== "none"
            ? { frequency: evRepeat, count: Math.max(2, Math.min(52, Number(evRepeatCount || 4))) }
            : undefined;
        const res = await apiFetch<{ events?: SessionEvent[] }>("/api/v1/events", {
          method: "POST",
          body: JSON.stringify({
            title: evTitle,
            category: evCategory,
            location: evLocation,
            startsAt: new Date(evStarts).toISOString(),
            endsAt: new Date(evEnds).toISOString(),
            capacity: evCap ? Number(evCap) : null,
            maxWaitlist: Math.max(0, Number(evMaxWaitlist || 0)),
            visibility: evVisibility,
            priceCents: Math.round(Number(evPrice || 0) * 100),
            guestPriceCents: evGuestPrice.trim() !== "" ? Math.round(Number(evGuestPrice) * 100) : null,
            allowMemberGuests: evAllowMemberGuests,
            maxGuestsPerMember: evAllowMemberGuests && evMaxGuests.trim() !== "" ? Number(evMaxGuests) : null,
            activities: serializeActivityDrafts(evActivities),
            allowMultipleActivities: evAllowMultiActivities,
            images: evImages,
            membershipRequired: !evAllowGuests,
            requireEventWaiver: evRequireWaiver,
            ...((evAllowGuests || evRequireWaiver) && evGuestWaiverText.trim()
              ? { guestWaiverText: evGuestWaiverText.trim() }
              : {}),
            ...((evAllowGuests || evRequireWaiver) && evGuestWaiverFileData
              ? {
                  guestWaiverFileName: evGuestWaiverFileName,
                  guestWaiverFileData: evGuestWaiverFileData,
                }
              : {}),
            description: evDesc,
            workoutNotes: evWorkout,
            ...(evSlackAutoHours ? { slackAutoPostHoursBefore: Number(evSlackAutoHours) } : {}),
            ...(evPostToSlack ? { postToSlack: true } : {}),
            ...(recurrence ? { recurrence } : {}),
          }),
        });
        setEvTitle("");
        setEvDesc("");
        setEvWorkout("");
        setEvMaxWaitlist("0");
        setEvVisibility("details_members_only");
        setEvAllowGuests(false);
        setEvAllowMemberGuests(false);
        setEvGuestPrice("");
        setEvMaxGuests("");
        setEvActivities([]);
        setEvAllowMultiActivities(false);
        setEvImages([]);
        setEvRequireWaiver(false);
        setEvGuestWaiverText("");
        setEvGuestWaiverFileName(null);
        setEvGuestWaiverFileData(null);
        setEvPostToSlack(false);
        setEvSlackAutoHours("");
        setEvRepeat("none");
        setStatusMsg(
          res.events && res.events.length > 1
            ? `Created recurring series (${res.events.length} events).`
            : "Event created.",
        );
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const openEditEvent = (ev: SessionEvent) => {
    setEditingEvent(ev);
    setEditEvTitle(ev.title);
    setEditEvCategory(ev.category);
    setEditEvLocation(ev.location);
    setEditEvStarts(toLocalDateTimeInput(ev.startsAt));
    setEditEvEnds(toLocalDateTimeInput(ev.endsAt));
    setEditEvCap(ev.capacity != null ? String(ev.capacity) : "");
    setEditEvMaxWaitlist(String(ev.maxWaitlist ?? 0));
    setEditEvVisibility(
      ev.visibility ?? (ev.membershipRequired ? "details_members_only" : "public"),
    );
    setEditEvPrice(ev.priceCents ? (ev.priceCents / 100).toFixed(2).replace(/\.00$/, "") : "0");
    setEditEvGuestPrice(
      ev.guestPriceCents != null
        ? (ev.guestPriceCents / 100).toFixed(2).replace(/\.00$/, "")
        : "",
    );
    setEditEvAllowMemberGuests(Boolean(ev.allowMemberGuests));
    setEditEvMaxGuests(ev.maxGuestsPerMember != null ? String(ev.maxGuestsPerMember) : "");
    setEditEvActivities(
      (ev.activities ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description ?? "",
        priceDollars: a.priceCents ? (a.priceCents / 100).toFixed(2).replace(/\.00$/, "") : "0",
        guestPriceDollars:
          a.guestPriceCents != null
            ? (a.guestPriceCents / 100).toFixed(2).replace(/\.00$/, "")
            : "",
        capacity: a.capacity != null ? String(a.capacity) : "",
        startsAt: a.startsAt ? toLocalDateTimeInput(a.startsAt) : "",
        endsAt: a.endsAt ? toLocalDateTimeInput(a.endsAt) : "",
        membershipMode:
          a.membershipRequired === true
            ? "members_only"
            : a.membershipRequired === false
              ? "guests_allowed"
              : "inherit",
      })),
    );
    setEditEvAllowMultiActivities(Boolean(ev.allowMultipleActivities));
    setEditEvImages(ev.images ?? []);
    setEditEvMembershipRequired(Boolean(ev.membershipRequired));
    setEditEvRequireWaiver(Boolean(ev.requireEventWaiver));
    setEditEvWaiverText(ev.guestWaiverText ?? "");
    setEditEvWaiverFileName(ev.guestWaiverFileName ?? null);
    setEditEvWaiverFileUrl(ev.guestWaiverFileUrl ?? null);
    setEditEvWaiverFileData(undefined);
    setEditEvSlackAutoHours(
      ev.slackAutoPostHoursBefore != null ? String(ev.slackAutoPostHoursBefore) : "",
    );
    setEditEvScope("single");
    setEditDescription(ev.description ?? "");
    setEditWorkoutNotes(ev.workoutNotes ?? "");
    setEditSlackTargetId("");
    setEditEventError("");
  };

  const duplicateEvent = (ev: SessionEvent) => {
    const startMs = new Date(ev.startsAt).getTime();
    const endMs = new Date(ev.endsAt).getTime();
    const weekMs = 7 * 86_400_000;
    const nextStart = new Date(startMs + weekMs);
    const nextEnd = new Date(endMs + weekMs);
    setEvTitle(ev.title);
    setEvCategory(ev.category);
    setEvLocation(ev.location);
    setEvStarts(toLocalDateTimeInput(nextStart.toISOString()));
    setEvEnds(toLocalDateTimeInput(nextEnd.toISOString()));
    setEvCap(ev.capacity != null ? String(ev.capacity) : "");
    setEvMaxWaitlist(String(ev.maxWaitlist ?? 0));
    setEvVisibility(
      ev.visibility ?? (ev.membershipRequired ? "details_members_only" : "public"),
    );
    setEvPrice(ev.priceCents ? (ev.priceCents / 100).toFixed(2).replace(/\.00$/, "") : "0");
    setEvDesc(ev.description ?? "");
    setEvWorkout(ev.workoutNotes ?? "");
    setEvAllowGuests(!ev.membershipRequired);
    setEvAllowMemberGuests(Boolean(ev.allowMemberGuests));
    setEvGuestPrice(
      ev.guestPriceCents != null
        ? (ev.guestPriceCents / 100).toFixed(2).replace(/\.00$/, "")
        : "",
    );
    setEvMaxGuests(ev.maxGuestsPerMember != null ? String(ev.maxGuestsPerMember) : "");
    setEvActivities(
      (ev.activities ?? []).map((a) => ({
        id: a.id,
        name: a.name,
        description: a.description ?? "",
        priceDollars: a.priceCents ? (a.priceCents / 100).toFixed(2).replace(/\.00$/, "") : "0",
        guestPriceDollars:
          a.guestPriceCents != null
            ? (a.guestPriceCents / 100).toFixed(2).replace(/\.00$/, "")
            : "",
        capacity: a.capacity != null ? String(a.capacity) : "",
        startsAt: a.startsAt
          ? toLocalDateTimeInput(new Date(new Date(a.startsAt).getTime() + weekMs).toISOString())
          : "",
        endsAt: a.endsAt
          ? toLocalDateTimeInput(new Date(new Date(a.endsAt).getTime() + weekMs).toISOString())
          : "",
        membershipMode:
          a.membershipRequired === true
            ? "members_only"
            : a.membershipRequired === false
              ? "guests_allowed"
              : "inherit",
      })),
    );
    setEvAllowMultiActivities(Boolean(ev.allowMultipleActivities));
    setEvImages(ev.images ?? []);
    setEvRequireWaiver(Boolean(ev.requireEventWaiver));
    setEvGuestWaiverText(ev.guestWaiverText ?? "");
    setEvGuestWaiverFileName(null);
    setEvGuestWaiverFileData(null);
    setEvSlackAutoHours(
      ev.slackAutoPostHoursBefore != null ? String(ev.slackAutoPostHoursBefore) : "",
    );
    setEvRepeat("none");
    setStatusMsg(`Copied "${ev.title}" into the Create Event form (shifted +7 days). Adjust and click Create Event.`);
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handlePostEventToSlack = async (ev: SessionEvent) => {
    await runAction(`event:slack:${ev.id}`, async () => {
      try {
        const res = await apiFetch<{
          ok: boolean;
          slack?: { posted: boolean; channels: string[]; error?: string };
        }>(`/api/v1/events/${ev.id}/slack`, {
          method: "POST",
          body: JSON.stringify({}),
        });
        setStatusMsg(
          `Posted "${ev.title}" to Slack (${res.slack?.channels.join(", ") || "channel"}).`,
        );
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const emailEventRegistrants = (ev: SessionEvent) => {
    setEditingAnnId(null);
    setAnnAudience("event_attendees");
    setAnnEventId(ev.id);
    setAnnEventActivityId("");
    setAnnSubject(`Update: ${ev.title}`);
    setAnnBody("");
    setAnnScheduledFor("");
    setAnnPublicArchive(false);
    setEmailPreviewMode("edit");
    setTab("comms");
    setCommsSection("compose");
    setStatusMsg(`Composing email to confirmed registrants of "${ev.title}".`);
    setError("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSaveEventEdit = async (postToSlack: boolean) => {
    if (!editingEvent || savingEventEdit) return;
    if (!editEvTitle.trim() || !editEvLocation.trim() || !editEvStarts || !editEvEnds) {
      setEditEventError("Title, location, start time, and end time are required.");
      return;
    }
    const startsDate = new Date(editEvStarts);
    const endsDate = new Date(editEvEnds);
    if (Number.isNaN(startsDate.getTime()) || Number.isNaN(endsDate.getTime())) {
      setEditEventError("Please enter valid start and end times.");
      return;
    }
    if (endsDate <= startsDate) {
      setEditEventError("End time must be after start time.");
      return;
    }
    setSavingEventEdit(true);
    setEditEventError("");
    try {
      const capTrimmed = editEvCap.trim();
      const parsedCap = capTrimmed === "" ? null : Number(capTrimmed);
      const parsedPriceCents = Math.max(0, Math.round(Number(editEvPrice || 0) * 100));
      const res = await apiFetch<{
        ok: boolean;
        updatedCount?: number;
        slack?: { posted: boolean; channels: string[]; error?: string };
      }>(`/api/v1/events/${editingEvent.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editEvTitle.trim(),
          category: editEvCategory,
          location: editEvLocation.trim(),
          startsAt: startsDate.toISOString(),
          endsAt: endsDate.toISOString(),
          capacity: parsedCap,
          maxWaitlist: Math.max(0, Number(editEvMaxWaitlist || 0)),
          visibility: editEvVisibility,
          priceCents: parsedPriceCents,
          guestPriceCents:
            editEvGuestPrice.trim() !== ""
              ? Math.max(0, Math.round(Number(editEvGuestPrice) * 100))
              : null,
          allowMemberGuests: editEvAllowMemberGuests,
          maxGuestsPerMember:
            editEvAllowMemberGuests && editEvMaxGuests.trim() !== ""
              ? Number(editEvMaxGuests)
              : null,
          activities: serializeActivityDrafts(editEvActivities),
          allowMultipleActivities: editEvAllowMultiActivities,
          images: editEvImages,
          membershipRequired: editEvMembershipRequired,
          requireEventWaiver: editEvRequireWaiver,
          guestWaiverText: editEvWaiverText.trim() || null,
          ...(editEvWaiverFileData !== undefined
            ? {
                guestWaiverFileName: editEvWaiverFileName,
                guestWaiverFileData: editEvWaiverFileData,
              }
            : {}),
          slackAutoPostHoursBefore: editEvSlackAutoHours ? Number(editEvSlackAutoHours) : null,
          description: editDescription,
          workoutNotes: editWorkoutNotes,
          ...(editingEvent.seriesId ? { scope: editEvScope } : {}),
          ...(postToSlack ? { postToSlack: true } : {}),
          ...(postToSlack && editSlackTargetId ? { slackTargetId: editSlackTargetId } : {}),
        }),
      });
      const updatedCount = res.updatedCount ?? 1;
      if (postToSlack) {
        if (res.slack?.posted) {
          setStatusMsg(
            updatedCount > 1
              ? `Updated ${updatedCount} events in series and posted to Slack (${res.slack.channels.join(", ")}).`
              : `Event saved and posted to Slack (${res.slack.channels.join(", ")}).`,
          );
        } else {
          setError(res.slack?.error ?? "Saved event, but Slack delivery failed.");
        }
      } else {
        setStatusMsg(
          updatedCount > 1
            ? `Updated ${updatedCount} upcoming events in "${editEvTitle.trim()}" series.`
            : `Updated "${editEvTitle.trim()}".`,
        );
        setError("");
      }
      setEditingEvent(null);
      await loadAll();
    } catch (err) {
      setEditEventError((err as Error).message);
    } finally {
      setSavingEventEdit(false);
    }
  };

  const handleTestSlack = async (targetId: string) => {
    await runAction(`slack:test:${targetId}`, async () => {
      try {
        const res = await apiFetch<{ ok: boolean; channelLabel: string }>("/api/v1/admin/slack/test", {
          method: "POST",
          body: JSON.stringify({ slackTargetId: targetId }),
        });
        setStatusMsg(`Sent test Slack message to ${res.channelLabel}!`);
        setError("");
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const openEventActionModal = (ev: SessionEvent, mode: "cancel" | "delete") => {
    const isPaid = ev.priceCents > 0 || (ev.guestPriceCents ?? 0) > 0;
    setEventActionModal({ event: ev, mode });
    setEvActionScope("single");
    setEvActionReason(ev.cancelReason ?? "");
    setEvActionNotifyEmail(mode === "cancel");
    setEvActionNotifySlack(mode === "cancel" && settings.slackWebhooks.length > 0);
    setEvActionRefundPaid(isPaid);
    setEvActionError("");
  };

  const handleConfirmEventAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventActionModal || evActionBusy) return;
    const { event: ev, mode } = eventActionModal;
    setEvActionBusy(true);
    setEvActionError("");
    try {
      const payload = {
        scope: ev.seriesId ? evActionScope : "single",
        reason: evActionReason.trim() || undefined,
        notifyEmail: evActionNotifyEmail,
        notifySlack: evActionNotifySlack,
        refundPaid: evActionRefundPaid,
      };
      const res = await apiFetch<{
        ok: boolean;
        canceledCount?: number;
        deletedCount?: number;
        emailedCount?: number;
        refundedCount?: number;
        refundErrors?: string[];
        slack?: { posted: boolean; channels: string[]; error?: string };
      }>(mode === "cancel" ? `/api/v1/events/${ev.id}/cancel` : `/api/v1/events/${ev.id}`, {
        method: mode === "cancel" ? "POST" : "DELETE",
        body: JSON.stringify(payload),
      });
      const count = mode === "cancel" ? (res.canceledCount ?? 1) : (res.deletedCount ?? 1);
      const parts = [
        mode === "cancel"
          ? count > 1
            ? `Canceled ${count} upcoming sessions in "${ev.title}" series.`
            : `Canceled "${ev.title}" (still visible on calendar as Canceled).`
          : count > 1
            ? `Deleted ${count} sessions in "${ev.title}" series.`
            : `Deleted "${ev.title}" from the calendar.`,
      ];
      if (res.emailedCount) parts.push(`Emailed ${res.emailedCount} attendee(s).`);
      if (res.refundedCount) parts.push(`Refunded ${res.refundedCount} payment(s).`);
      if (res.slack?.posted) parts.push(`Posted to Slack (${res.slack.channels.join(", ")}).`);
      setStatusMsg(parts.join(" "));
      if (res.refundErrors && res.refundErrors.length > 0) {
        setError(`Some refunds failed: ${res.refundErrors.join("; ")}`);
      } else if (evActionNotifySlack && res.slack && !res.slack.posted) {
        setError(res.slack.error ?? "Slack notification failed.");
      } else {
        setError("");
      }
      setEventActionModal(null);
      await loadAll();
    } catch (err) {
      setEvActionError((err as Error).message);
    } finally {
      setEvActionBusy(false);
    }
  };

  const handleRestoreEvent = async (ev: SessionEvent) => {
    await runAction(`event:restore:${ev.id}`, async () => {
      try {
        await apiFetch(`/api/v1/events/${ev.id}/restore`, {
          method: "POST",
          body: JSON.stringify({ scope: "single" }),
        });
        setStatusMsg(`Restored "${ev.title}" back to active.`);
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleCreateMemberType = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction("tier:create", async () => {
      try {
        await apiFetch("/api/v1/admin/member-types", {
          method: "POST",
          body: JSON.stringify({
            slug: mtSlug.trim().toLowerCase(),
            name: mtName.trim(),
            description: mtDesc.trim(),
            priceCents: Math.round(Number(mtPrice || 0) * 100),
            billingInterval: mtInterval,
            fixedExpiresAt: mtFixedExp ? new Date(`${mtFixedExp}T23:59:59Z`).toISOString() : null,
            availableFrom: mtAvailFrom ? new Date(`${mtAvailFrom}T00:00:00Z`).toISOString() : null,
            availableUntil: mtAvailUntil ? new Date(`${mtAvailUntil}T23:59:59Z`).toISOString() : null,
            stripePriceId: mtStripePriceId.trim() || null,
            active: true,
          }),
        });
        setMtSlug("");
        setMtName("");
        setMtDesc("");
        setMtFixedExp("");
        setMtAvailFrom("");
        setMtAvailUntil("");
        setMtStripePriceId("");
        setStatusMsg("Membership tier created.");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const openEditTier = (mt: MemberTypeRecord) => {
    setEditingTier(mt);
    setEditMtName(mt.name);
    setEditMtPrice(mt.priceCents ? (mt.priceCents / 100).toFixed(2).replace(/\.00$/, "") : "0");
    setEditMtInterval(mt.billingInterval);
    setEditMtFixedExp(mt.fixedExpiresAt ? mt.fixedExpiresAt.slice(0, 10) : "");
    setEditMtAvailFrom(mt.availableFrom ? mt.availableFrom.slice(0, 10) : "");
    setEditMtAvailUntil(mt.availableUntil ? mt.availableUntil.slice(0, 10) : "");
    setEditMtStripePriceId(mt.stripePriceId ?? "");
    setEditMtDesc(mt.description ?? "");
    setEditMtActive(Boolean(mt.active));
    setEditTierError("");
  };

  const handleSaveTierEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTier || savingTierEdit) return;
    if (!editMtName.trim()) {
      setEditTierError("Tier name is required.");
      return;
    }
    setSavingTierEdit(true);
    setEditTierError("");
    try {
      await apiFetch(`/api/v1/admin/member-types/${editingTier.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editMtName.trim(),
          description: editMtDesc.trim(),
          priceCents: Math.max(0, Math.round(Number(editMtPrice || 0) * 100)),
          billingInterval: editMtInterval,
          fixedExpiresAt: editMtFixedExp ? new Date(`${editMtFixedExp}T23:59:59Z`).toISOString() : null,
          availableFrom: editMtAvailFrom ? new Date(`${editMtAvailFrom}T00:00:00Z`).toISOString() : null,
          availableUntil: editMtAvailUntil ? new Date(`${editMtAvailUntil}T23:59:59Z`).toISOString() : null,
          stripePriceId: editMtStripePriceId.trim() || null,
          active: editMtActive,
        }),
      });
      const updatedName = editMtName.trim();
      setEditingTier(null);
      setStatusMsg(`Updated membership tier "${updatedName}".`);
      setError("");
      await loadAll();
    } catch (err) {
      setEditTierError((err as Error).message);
    } finally {
      setSavingTierEdit(false);
    }
  };

  const toggleMemberTypeActive = async (mt: MemberTypeRecord) => {
    await runAction(`tier:toggle:${mt.id}`, async () => {
      try {
        await apiFetch(`/api/v1/admin/member-types/${mt.id}`, {
          method: "PATCH",
          body: JSON.stringify({ active: !mt.active }),
        });
        setStatusMsg(`${mt.name} ${mt.active ? "hidden" : "activated"}.`);
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleCreateMailingList = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction("list:create", async () => {
      try {
        await apiFetch("/api/v1/admin/mailing-lists", {
          method: "POST",
          body: JSON.stringify({
            slug: mlSlug.trim().toLowerCase(),
            name: mlName.trim(),
            description: mlDesc.trim(),
            defaultSubscribed: mlDefaultSub,
          }),
        });
        setMlSlug("");
        setMlName("");
        setMlDesc("");
        setStatusMsg("Mailing list created.");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleDeleteMailingList = async (id: string) => {
    await runAction(`list:delete:${id}`, async () => {
      try {
        await apiFetch(`/api/v1/admin/mailing-lists/${id}`, { method: "DELETE" });
        setStatusMsg("Mailing list removed.");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const insertEmailSnippet = (before: string, after = "", placeholder = "") => {
    const el = annTextareaRef.current;
    if (!el) {
      setAnnBody((prev) => `${prev}${before}${placeholder}${after}`);
      return;
    }
    const start = el.selectionStart ?? annBody.length;
    const end = el.selectionEnd ?? annBody.length;
    const selected = annBody.slice(start, end) || placeholder;
    const next = `${annBody.slice(0, start)}${before}${selected}${after}${annBody.slice(end)}`;
    setAnnBody(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    }, 0);
  };

  const handleSendTestEmail = async () => {
    if (!annSubject.trim() || !annBody.trim()) {
      setError("Enter a subject and message before sending a test email.");
      return;
    }
    setSendingTestEmail(true);
    setError("");
    try {
      const res = await apiFetch<{ sentTo: string }>("/api/v1/comms/announcements/test", {
        method: "POST",
        body: JSON.stringify({
          subject: annSubject,
          bodyMarkdown: annBody,
        }),
      });
      setStatusMsg(`Test email sent to ${res.sentTo}.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSendingTestEmail(false);
    }
  };

  const resetAnnouncementComposer = () => {
    setEditingAnnId(null);
    setAnnSubject("");
    setAnnBody("");
    setAnnScheduledFor("");
    setAnnPublicArchive(true);
    setAnnIncludeUnsubscribed(false);
    setEmailPreviewMode("edit");
  };

  const openEditAnnouncement = (a: AnnouncementRecord) => {
    setEditingAnnId(a.id);
    setAnnSubject(a.subject);
    setAnnBody(a.bodyMarkdown ?? "");
    setAnnAudience(a.audienceType);
    if (a.mailingListId) {
      const matched = lists.find((l) => l.id === a.mailingListId);
      if (matched) setAnnListSlug(matched.slug);
    }
    if (a.eventId) setAnnEventId(a.eventId);
    setAnnEventActivityId(a.eventActivityId ?? "");
    if (a.memberTypeSlug) setAnnMemberTypeSlug(a.memberTypeSlug);
    if (a.clubRoleSlug) setAnnClubRoleSlug(a.clubRoleSlug);
    if (a.expiringWithinDays) setAnnExpiringDays(String(a.expiringWithinDays));
    setAnnScheduledFor(a.scheduledFor ? toLocalDateTimeInput(a.scheduledFor) : "");
    setAnnPublicArchive(a.isPublicArchive ?? true);
    setAnnIncludeUnsubscribed(Boolean(a.includeUnsubscribed));
    setEmailPreviewMode("edit");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submitAnnouncement = async (mode: "send" | "draft" | "schedule") => {
    if (!annSubject.trim() || !annBody.trim()) {
      setError("Please enter a subject and message body.");
      return;
    }
    if (mode === "schedule" && !annScheduledFor) {
      setError("Choose a date and time to schedule this email.");
      return;
    }
    const payload = {
      subject: annSubject.trim(),
      bodyMarkdown: annBody,
      audienceType: annAudience,
      mailingListSlug: annAudience === "mailing_list" ? annListSlug : undefined,
      eventId: annAudience === "event_attendees" ? annEventId || null : null,
      eventActivityId:
        annAudience === "event_attendees" && annEventActivityId ? annEventActivityId : null,
      memberTypeSlug: annAudience === "member_tier" ? annMemberTypeSlug || null : null,
      clubRoleSlug: annAudience === "club_role" ? annClubRoleSlug || null : null,
      expiringWithinDays:
        annAudience === "expiring_soon"
          ? Math.max(1, Math.min(365, Number(annExpiringDays || 30)))
          : undefined,
      isPublicArchive: annPublicArchive,
      includeUnsubscribed: annAudience === "event_attendees" ? false : annIncludeUnsubscribed,
      ...(mode === "schedule"
        ? { scheduledFor: new Date(annScheduledFor).toISOString(), sendNow: false }
        : mode === "draft"
          ? { scheduledFor: null, sendNow: false }
          : { scheduledFor: null, sendNow: true }),
    };

    await runAction(`comms:${mode}`, async () => {
      try {
        if (editingAnnId) {
          await apiFetch(`/api/v1/comms/announcements/${editingAnnId}`, {
            method: "PATCH",
            body: JSON.stringify(payload),
          });
          if (mode === "send") {
            await apiFetch(`/api/v1/comms/announcements/${editingAnnId}/send`, {
              method: "POST",
            });
          }
        } else {
          await apiFetch("/api/v1/comms/announcements", {
            method: "POST",
            body: JSON.stringify(payload),
          });
        }
        resetAnnouncementComposer();
        setStatusMsg(
          mode === "draft"
            ? "Email saved as draft."
            : mode === "schedule"
              ? "Club email scheduled for delivery!"
              : "Club email queued for delivery!",
        );
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitAnnouncement("send");
  };

  const handleSendDraftNow = async (a: AnnouncementRecord) => {
    await runAction(`comms:send-draft:${a.id}`, async () => {
      try {
        await apiFetch(`/api/v1/comms/announcements/${a.id}/send`, { method: "POST" });
        if (editingAnnId === a.id) resetAnnouncementComposer();
        setStatusMsg(`Sent "${a.subject}"!`);
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleDeleteAnnouncement = async (a: AnnouncementRecord) => {
    await runAction(`comms:delete:${a.id}`, async () => {
      try {
        await apiFetch(`/api/v1/comms/announcements/${a.id}`, { method: "DELETE" });
        if (editingAnnId === a.id) resetAnnouncementComposer();
        setStatusMsg(`Deleted "${a.subject}".`);
        setError("");
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleRunAutomationsNow = async () => {
    await runAction("cron:run", async () => {
      try {
        const res = await apiFetch<{
          slackPosted: number;
          announcementsSent: number;
          renewalRemindersSent: number;
          errors: string[];
        }>("/api/v1/admin/cron/run", { method: "POST" });
        setStatusMsg(
          `Automations ran: ${res.slackPosted} Slack post(s), ${res.announcementsSent} scheduled email(s), ${res.renewalRemindersSent} renewal reminder(s).`,
        );
        if (res.errors.length > 0) {
          setError(res.errors.join("; "));
        } else {
          setError("");
        }
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleRevokeOAuthConnection = async (conn: OAuthConnectionRecord) => {
    await runAction(`oauth:revoke:${conn.id}`, async () => {
      try {
        await apiFetch(`/api/v1/admin/oauth/connections/${conn.id}`, {
          method: "DELETE",
        });
        setStatusMsg(`Revoked ${conn.clientName} (${conn.userEmail}).`);
        await loadAll();
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const saveSettingsPatch = async (
    patch: Partial<FullClubSettings>,
    successMessage: string,
    actionKey = "settings:save",
  ) => {
    await runAction(actionKey, async () => {
      try {
        const res = await apiFetch<{ settings: FullClubSettings }>("/api/v1/admin/settings", {
          method: "PATCH",
          body: JSON.stringify(patch),
        });
        setSettings(res.settings);
        setMonthlyLimitInput(String(res.settings.monthlyEmailLimit ?? 3000));
        setStatusMsg(successMessage);
        setError("");
        if (patch.monthlyEmailLimit !== undefined) {
          const uData = await apiFetch<UsageReport>("/api/v1/admin/usage").catch(() => null);
          if (uData) setUsage(uData);
        }
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  if (initialLoading) {
    return (
      <div className="container grid" style={{ gap: 18 }} aria-busy="true">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="skel" style={{ width: 260, height: 30 }} />
          <div style={{ display: "flex", gap: 8 }}>
            <span className="skel" style={{ width: 100, height: 34 }} />
            <span className="skel" style={{ width: 110, height: 34 }} />
          </div>
        </div>
        <div className="stats-grid">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="stat-card" style={{ display: "grid", gap: 8 }}>
              <span className="skel" style={{ width: 52, height: 30 }} />
              <span className="skel" style={{ width: 110, height: 14 }} />
            </div>
          ))}
        </div>
        <div className="card grid" style={{ gap: 12 }}>
          <span className="skel" style={{ width: 200, height: 22 }} />
          {[0, 1, 2, 3].map((row) => (
            <span key={row} className="skel" style={{ width: "100%", height: 38 }} />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 10 }}>
        <h1 style={{ margin: 0, fontSize: 26 }}>Club Admin Control Panel</h1>
        <div style={{ display: "flex", gap: 8 }}>
          <a href="/api/v1/admin/export/members?format=csv" className="btn btn-outline">Export CSV</a>
          <a href="/api/docs" target="_blank" rel="noreferrer" className="btn btn-outline">OpenAPI Docs</a>
        </div>
      </div>

      <div className="stats-grid" style={{ marginBottom: 18 }}>
        <button
          type="button"
          className={`stat-card stat-card-btn ${tab === "members" && memberStatusFilter === "active" ? "active" : ""}`}
          onClick={() => {
            setTab("members");
            setMemberStatusFilter("active");
            setStatusMsg("");
          }}
        >
          <div className="stat-num" style={{ color: "#059669" }}>{counts.active ?? 0}</div>
          <div className="stat-label">Active Members</div>
        </button>
        <button
          type="button"
          className={`stat-card stat-card-btn ${tab === "members" && memberStatusFilter === "pending" ? "active" : ""}`}
          onClick={() => {
            setTab("members");
            setMemberStatusFilter("pending");
            setStatusMsg("");
          }}
        >
          <div className="stat-num" style={{ color: "#7c3aed" }}>{counts.pending ?? 0}</div>
          <div className="stat-label">Pending</div>
        </button>
        <button
          type="button"
          className={`stat-card stat-card-btn ${tab === "members" && memberStatusFilter === "expired" ? "active" : ""}`}
          onClick={() => {
            setTab("members");
            setMemberStatusFilter("expired");
            setStatusMsg("");
          }}
        >
          <div className="stat-num" style={{ color: "#475569" }}>{counts.expired ?? 0}</div>
          <div className="stat-label">Expired</div>
        </button>
        <button
          type="button"
          className={`stat-card stat-card-btn ${tab === "events" ? "active" : ""}`}
          onClick={() => {
            setTab("events");
            setStatusMsg("");
          }}
        >
          <div className="stat-num" style={{ color: "#0284c7" }}>{events.length}</div>
          <div className="stat-label">Upcoming Sessions</div>
        </button>
      </div>

      {usage?.emailHealth.hasRecentFallback && (
        <div className="alert-warn" style={{ marginBottom: 14, display: "grid", gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <strong>
              External email sending ({usage.emailHealth.provider}) failed on {usage.emailHealth.recentFallbackCount} recent{" "}
              {usage.emailHealth.recentFallbackCount === 1 ? "delivery" : "deliveries"} (fell back to /dev-inbox)
            </strong>
            <a href="/dev-inbox" target="_blank" rel="noreferrer" className="btn" style={{ padding: "5px 12px", fontSize: 12 }}>
              Open /dev-inbox &rarr;
            </a>
          </div>
          {usage.emailHealth.lastFallbackReason && (
            <div style={{ fontSize: 13 }}>{usage.emailHealth.lastFallbackReason}</div>
          )}
          <div style={{ fontSize: 12, opacity: 0.9 }}>
            Once your domain is onboarded onto Cloudflare Email Sending and a real email succeeds, this notice clears automatically.
          </div>
        </div>
      )}

      {error && <div className="alert-err" style={{ marginBottom: 12 }}>{error}</div>}
      {statusMsg && <div className="alert-ok" style={{ marginBottom: 12 }}>{statusMsg}</div>}

      <div className="tabs">
        {(
          [
            ["members", "People"],
            ["events", "Calendar"],
            ["comms", "Emails"],
            ["money", "Money"],
            ["media", "Media"],
            ["charts", "Charts"],
            ["settings", "Settings"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`tab ${tab === id ? "active" : ""}`}
            onClick={() => {
              setTab(id);
              if (id === "members") setMemberStatusFilter("all");
              setStatusMsg("");
            }}
          >
            {label}
            {id === "settings" && (usage?.email.warning || usage?.emailHealth.hasRecentFallback) && (
              <span className="badge badge-amber" style={{ marginLeft: 6 }}>!</span>
            )}
          </button>
        ))}
      </div>

      {tab === "members" && (
        <div className="grid">
          <form className="card" onSubmit={(e) => void handleUpsertMember(e)}>
            <h3 style={{ marginTop: 0 }}>Add or Update Member</h3>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
              <input className="input" type="email" placeholder="Email" value={mEmail} onChange={(e) => setMEmail(e.target.value)} required />
              <input className="input" placeholder="First name" value={mFirst} onChange={(e) => setMFirst(e.target.value)} required />
              <input className="input" placeholder="Last name" value={mLast} onChange={(e) => setMLast(e.target.value)} required />
              <select className="select" value={mRole} onChange={(e) => setMRole(e.target.value)}>
                <option value="member">Member</option>
                <option value="coach">Coach</option>
                <option value="admin">Admin</option>
              </select>
              <select className="select" value={mStatus} onChange={(e) => setMStatus(e.target.value)}>
                <option value="active">Active</option>
                <option value="pending">Pending</option>
                <option value="expired">Expired</option>
              </select>
              <button type="submit" className="btn" disabled={isBusy("member:upsert")}>
                {isBusy("member:upsert") ? (<><BusySpinner /> Saving...</>) : "Save Member"}
              </button>
            </div>
          </form>

          <div className="card table-wrap">
            {(() => {
              const statusFiltered =
                memberStatusFilter === "deleted"
                  ? members.filter((m) => Boolean(m.deletedAt))
                  : memberStatusFilter === "all"
                    ? members.filter((m) => !m.deletedAt)
                    : members.filter(
                        (m) => !m.deletedAt && (m.membershipStatus ?? "pending") === memberStatusFilter,
                      );

              // Compute per-tier counts within the currently selected status tab
              const tierCountMap = new Map<string, { slug: string; name: string; count: number }>();
              for (const mt of memberTypes) {
                tierCountMap.set(mt.slug, { slug: mt.slug, name: mt.name, count: 0 });
              }
              let noTierCount = 0;
              for (const m of statusFiltered) {
                if (m.memberTypeSlug) {
                  const entry = tierCountMap.get(m.memberTypeSlug) ?? {
                    slug: m.memberTypeSlug,
                    name: m.memberTypeName ?? m.memberTypeSlug,
                    count: 0,
                  };
                  entry.count += 1;
                  tierCountMap.set(m.memberTypeSlug, entry);
                } else {
                  noTierCount += 1;
                }
              }
              const tierOptions = Array.from(tierCountMap.values()).sort((a, b) =>
                a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
              );

              const tierFiltered = !memberTierFilter
                ? statusFiltered
                : memberTierFilter === "__none__"
                  ? statusFiltered.filter((m) => !m.memberTypeSlug)
                  : statusFiltered.filter((m) => m.memberTypeSlug === memberTierFilter);

              const q = memberSearch.trim().toLowerCase();
              const visibleMembers = q
                ? tierFiltered.filter((m) => {
                    const fullName = `${m.firstName} ${m.lastName}`.toLowerCase();
                    if (fullName.includes(q)) return true;
                    if (m.email.toLowerCase().includes(q)) return true;
                    if (m.phone && m.phone.toLowerCase().includes(q)) return true;
                    if (m.role.toLowerCase().includes(q)) return true;
                    if (m.memberTypeName && m.memberTypeName.toLowerCase().includes(q)) return true;
                    if (m.memberTypeSlug && m.memberTypeSlug.toLowerCase().includes(q)) return true;
                    if (
                      m.clubRoles &&
                      m.clubRoles.some(
                        (cr) => cr.title.toLowerCase().includes(q) || cr.slug.toLowerCase().includes(q),
                      )
                    ) {
                      return true;
                    }
                    return false;
                  })
                : tierFiltered;

              const selectedTierLabel =
                memberTierFilter === "__none__"
                  ? "No Tier"
                  : tierOptions.find((t) => t.slug === memberTierFilter)?.name ?? memberTierFilter;

              return (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
                    <div className="subtabs">
                      {(
                        [
                          ["all", `All (${members.filter((m) => !m.deletedAt).length})`],
                          ["active", `Active (${counts.active ?? 0})`],
                          ["pending", `Pending (${counts.pending ?? 0})`],
                          ["expired", `Expired (${counts.expired ?? 0})`],
                          ["canceled", `Canceled (${counts.canceled ?? 0})`],
                          ["deleted", `Deleted (${counts.deleted ?? 0})`],
                        ] as const
                      ).map(([statusKey, label]) => (
                        <button
                          key={statusKey}
                          type="button"
                          className={`subtab ${memberStatusFilter === statusKey ? "active" : ""}`}
                          onClick={() => setMemberStatusFilter(statusKey)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", flex: "1 1 320px", justifyContent: "flex-end" }}>
                      <select
                        className="select"
                        aria-label="Filter by membership tier"
                        style={{ width: "auto", minWidth: 185, maxWidth: 260, paddingTop: 7, paddingBottom: 7, fontSize: 13 }}
                        value={memberTierFilter}
                        onChange={(e) => setMemberTierFilter(e.target.value)}
                      >
                        <option value="">All Tiers ({statusFiltered.length})</option>
                        {tierOptions.map((t) => (
                          <option key={t.slug} value={t.slug}>
                            {t.name} ({t.count})
                          </option>
                        ))}
                        {(noTierCount > 0 || memberTierFilter === "__none__") && (
                          <option value="__none__">No Tier ({noTierCount})</option>
                        )}
                      </select>
                      <div className="search-box" style={{ minWidth: 210, maxWidth: 300 }}>
                        <span className="search-box-icon" aria-hidden="true">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="11" cy="11" r="8" />
                            <path d="m21 21-4.3-4.3" />
                          </svg>
                        </span>
                        <input
                          type="search"
                          className="input"
                          placeholder="Search name, email, tier..."
                          aria-label="Search members"
                          value={memberSearch}
                          onChange={(e) => setMemberSearch(e.target.value)}
                        />
                        {memberSearch && (
                          <button
                            type="button"
                            className="search-box-clear"
                            aria-label="Clear search"
                            onClick={() => setMemberSearch("")}
                          >
                            &times;
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {memberStatusFilter === "deleted" && (
                    <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
                      Deleted members cannot sign in or receive club emails, and can be restored anytime.
                    </div>
                  )}
                  {(q || memberTierFilter) && (
                    <div className="muted" style={{ fontSize: 12, marginBottom: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span>
                        Showing {visibleMembers.length} of {statusFiltered.length}{" "}
                        {memberStatusFilter === "all" ? "" : `${memberStatusFilter} `}members
                        {memberTierFilter ? ` in ${selectedTierLabel}` : ""}
                        {q ? ` matching "${memberSearch.trim()}"` : ""}
                      </span>
                      <button
                        type="button"
                        style={{ border: "none", background: "none", padding: 0, color: "var(--accent)", fontWeight: 600, fontSize: 12, cursor: "pointer", textDecoration: "underline" }}
                        onClick={() => {
                          setMemberTierFilter("");
                          setMemberSearch("");
                        }}
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
                  <table>
                    <thead>
                      <tr>
                        <th>Name &amp; Positions</th>
                        <th>Email</th>
                        <th style={{ whiteSpace: "nowrap" }}>Access Level</th>
                        <th style={{ whiteSpace: "nowrap" }}>Status &amp; Tier</th>
                        <th style={{ whiteSpace: "nowrap" }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleMembers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="muted">
                            {q || memberTierFilter
                              ? `No ${memberStatusFilter === "all" ? "" : `${memberStatusFilter} `}members match your current filters.`
                              : `No ${memberStatusFilter === "all" ? "" : `${memberStatusFilter} `}members found.`}
                          </td>
                        </tr>
                      ) : (
                        visibleMembers.map((m) => {
                          const isDeleted = Boolean(m.deletedAt);
                          return (
                            <tr key={m.id}>
                              <td>
                                <strong>{m.firstName} {m.lastName}</strong>
                                {m.clubRoles && m.clubRoles.length > 0 && (
                                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                                    {m.clubRoles.map((cr) => (
                                      <span key={cr.id} className="badge badge-blue">{cr.title}</span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td>
                                {m.email}
                                {m.emailBounced && <span className="badge badge-red" style={{ marginLeft: 6 }}>Bounced</span>}
                                {m.emailUnsubscribed && <span className="badge badge-amber" style={{ marginLeft: 6 }}>Unsubscribed</span>}
                                {(m.gender || m.lastLoginAt) && (
                                  <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                                    {[
                                      m.gender ? formatGenderLabel(m.gender) : "",
                                      m.lastLoginAt
                                        ? `Last login ${new Date(m.lastLoginAt).toLocaleDateString()}`
                                        : "",
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </div>
                                )}
                              </td>
                              <td>
                                {isDeleted ? (
                                  <span className="badge badge-slate">{m.role}</span>
                                ) : (
                                  <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                    <select
                                      className="select select-sm"
                                      value={m.role}
                                      disabled={isBusy(`member:role:${m.id}`)}
                                      aria-label={`Access level for ${m.firstName} ${m.lastName}`}
                                      onChange={(e) =>
                                        void changeMemberAccessRole(m, e.target.value as "member" | "coach" | "admin")
                                      }
                                    >
                                      <option value="member">Member</option>
                                      <option value="coach">Coach</option>
                                      <option value="admin">Admin</option>
                                    </select>
                                    {isBusy(`member:role:${m.id}`) && <BusySpinner />}
                                  </div>
                                )}
                              </td>
                              <td>
                                {isDeleted ? (
                                  <div>
                                    <span className="badge badge-red">Deleted</span>
                                    {m.deletedAt && (
                                      <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                                        {new Date(m.deletedAt).toLocaleDateString()}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div>
                                    <span
                                      className={`badge ${
                                        m.membershipStatus === "active"
                                          ? "badge-green"
                                          : m.membershipStatus === "pending"
                                            ? "badge-amber"
                                            : "badge-slate"
                                      }`}
                                    >
                                      {m.membershipStatus ?? "pending"}
                                    </span>
                                    {m.memberTypeName && (
                                      <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                                        {m.memberTypeName}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td style={{ whiteSpace: "nowrap" }}>
                                {isDeleted ? (
                                  <button
                                    type="button"
                                    className="btn btn-outline"
                                    style={{ padding: "5px 10px", fontSize: 12, color: "#059669" }}
                                    disabled={isBusy(`member:restore:${m.id}`)}
                                    onClick={() => void restoreMember(m)}
                                  >
                                    {isBusy(`member:restore:${m.id}`) ? (<><BusySpinner /> Restoring...</>) : "Restore"}
                                  </button>
                                ) : (
                                  <div style={{ display: "inline-flex", gap: 6, flexWrap: "nowrap", alignItems: "center" }}>
                                    <button
                                      type="button"
                                      className="btn btn-outline btn-icon"
                                      title={`Edit ${m.firstName} ${m.lastName}`}
                                      aria-label={`Edit ${m.firstName} ${m.lastName}`}
                                      onClick={() => openEditMember(m)}
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <path d="M12 20h9" />
                                        <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                                      </svg>
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-outline"
                                      style={{ padding: "5px 10px", fontSize: 12 }}
                                      title={m.membershipStatus === "active" ? "Mark membership expired" : "Activate membership"}
                                      disabled={isBusy(`member:status:${m.id}`)}
                                      onClick={() => void toggleMemberStatus(m)}
                                    >
                                      {isBusy(`member:status:${m.id}`) ? (
                                        <><BusySpinner /> Saving...</>
                                      ) : m.membershipStatus === "active" ? (
                                        "Expire"
                                      ) : (
                                        "Activate"
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-outline btn-icon"
                                      style={{ color: "#b91c1c" }}
                                      title={`Delete ${m.firstName} ${m.lastName}`}
                                      aria-label={`Delete ${m.firstName} ${m.lastName}`}
                                      disabled={isBusy(`member:delete:${m.id}`)}
                                      onClick={() => void softDeleteMember(m)}
                                    >
                                      {isBusy(`member:delete:${m.id}`) ? (
                                        <BusySpinner />
                                      ) : (
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                          <path d="M3 6h18" />
                                          <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                                          <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                                          <line x1="10" x2="10" y1="11" y2="17" />
                                          <line x1="14" x2="14" y1="11" y2="17" />
                                        </svg>
                                      )}
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {tab === "events" && (
        <div className="grid">
          <form className="card grid" onSubmit={(e) => void handleCreateEvent(e)}>
            <h3 style={{ margin: 0 }}>Create Event</h3>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))" }}>
              <input className="input" placeholder="Event title" value={evTitle} onChange={(e) => setEvTitle(e.target.value)} required />
              <select className="select" value={evCategory} onChange={(e) => setEvCategory(e.target.value)}>
                {settings.eventCategories.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.label}</option>
                ))}
              </select>
              <input className="input" placeholder="Location" value={evLocation} onChange={(e) => setEvLocation(e.target.value)} required />
              <input className="input" type="datetime-local" value={evStarts} onChange={(e) => setEvStarts(e.target.value)} required />
              <input className="input" type="datetime-local" value={evEnds} onChange={(e) => setEvEnds(e.target.value)} required />
              <input className="input" type="number" min={1} placeholder="Capacity (blank = unlimited)" value={evCap} onChange={(e) => setEvCap(e.target.value)} />
              <input className="input" type="number" min={0} placeholder="Max Waitlist (0 = none)" title="Max waitlist length (0 = no waitlist; offered spots expire after 24h)" value={evMaxWaitlist} onChange={(e) => setEvMaxWaitlist(e.target.value)} />
              <select
                className="select"
                aria-label="Event visibility"
                value={evVisibility}
                onChange={(e) =>
                  setEvVisibility(
                    e.target.value as "public" | "details_members_only" | "members_only",
                  )
                }
              >
                <option value="public">Visible to everyone</option>
                <option value="details_members_only">Visible to everyone, details to members only</option>
                <option value="members_only">Visible to members only</option>
              </select>
              <input className="input" type="number" step="0.01" placeholder="Price USD (0 = free)" value={evPrice} onChange={(e) => setEvPrice(e.target.value)} />
              <select
                className="select"
                value={evRepeat}
                onChange={(e) => setEvRepeat(e.target.value as "none" | "weekly" | "biweekly" | "monthly")}
              >
                <option value="none">Does not repeat</option>
                <option value="weekly">Repeat weekly</option>
                <option value="biweekly">Repeat every 2 weeks</option>
                <option value="monthly">Repeat monthly</option>
              </select>
              {evRepeat !== "none" && (
                <input
                  className="input"
                  type="number"
                  min={2}
                  max={52}
                  placeholder="Occurrences (2-52)"
                  value={evRepeatCount}
                  onChange={(e) => setEvRepeatCount(e.target.value)}
                />
              )}
            </div>
            <textarea className="textarea" rows={2} placeholder="Event description (meeting spot, pace groups, Zwift event link...)" value={evDesc} onChange={(e) => setEvDesc(e.target.value)} />
            <textarea className="textarea" rows={3} placeholder="Workout notes (optional — coaches can also add or update this weekly from /coach)" value={evWorkout} onChange={(e) => setEvWorkout(e.target.value)} />
            <div style={{ padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, background: "#f8fafc", display: "grid", gap: 10 }}>
              <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={evAllowMemberGuests}
                  onChange={(e) => setEvAllowMemberGuests(e.target.checked)}
                />
                Allow signed-in members to bring guests (+1)
              </label>
              <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={evAllowGuests}
                  onChange={(e) => setEvAllowGuests(e.target.checked)}
                />
                Allow non-member guests to self-register &amp; sign a waiver
              </label>
              {(evAllowMemberGuests || evAllowGuests) && (
                <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))" }}>
                  <div>
                    <label style={{ fontWeight: 700, fontSize: 12, display: "block", marginBottom: 4 }}>
                      Guest Price USD (blank = same as member)
                    </label>
                    <input
                      className="input"
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder={evPrice || "0"}
                      value={evGuestPrice}
                      onChange={(e) => setEvGuestPrice(e.target.value)}
                    />
                  </div>
                  {evAllowMemberGuests && (
                    <div>
                      <label style={{ fontWeight: 700, fontSize: 12, display: "block", marginBottom: 4 }}>
                        Max Guests per Member (optional)
                      </label>
                      <input
                        className="input"
                        type="number"
                        min={1}
                        max={20}
                        placeholder="Unlimited"
                        value={evMaxGuests}
                        onChange={(e) => setEvMaxGuests(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              )}
              <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={evRequireWaiver}
                  onChange={(e) => setEvRequireWaiver(e.target.checked)}
                />
                Require all attendees (including club members) to sign an event-specific waiver
              </label>
              {(evAllowGuests || evRequireWaiver) && (
                <div className="grid" style={{ gap: 8 }}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <label className="btn btn-outline" style={{ padding: "6px 12px", fontSize: 13 }}>
                      Upload Waiver (PDF or TXT)
                      <input
                        type="file"
                        accept=".pdf,.txt,.md,application/pdf,text/plain"
                        style={{ display: "none" }}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          void readEventWaiverFile(file).then((res) => {
                            if (res.kind === "error") {
                              setError(res.message);
                            } else if (res.kind === "pdf") {
                              setEvGuestWaiverFileName(res.fileName);
                              setEvGuestWaiverFileData(res.base64);
                              setError("");
                            } else {
                              setEvGuestWaiverText(res.text);
                              setError("");
                            }
                          });
                        }}
                      />
                    </label>
                    {evGuestWaiverFileName ? (
                      <span className="badge badge-blue" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 10px" }}>
                        PDF: {evGuestWaiverFileName}
                        <button
                          type="button"
                          aria-label="Remove uploaded waiver PDF"
                          style={{ border: "none", background: "none", cursor: "pointer", padding: 0, fontWeight: 700, color: "inherit" }}
                          onClick={() => {
                            setEvGuestWaiverFileName(null);
                            setEvGuestWaiverFileData(null);
                          }}
                        >
                          &times;
                        </button>
                      </span>
                    ) : (
                      <span className="muted" style={{ fontSize: 12 }}>
                        Optional — leave blank to use your club&rsquo;s default waiver from Settings.
                      </span>
                    )}
                  </div>
                  <textarea
                    className="textarea"
                    rows={3}
                    placeholder="Optional event-specific waiver text (shown on the website before registering; falls back to your club waiver if left blank)"
                    value={evGuestWaiverText}
                    onChange={(e) => setEvGuestWaiverText(e.target.value)}
                  />
                </div>
              )}
            </div>
            <div style={{ padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, background: "#f8fafc", display: "grid", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div>
                  <strong style={{ fontSize: 14 }}>Multi-Activity Options (optional — e.g. Race vs. Volunteer)</strong>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Add separate options with their own price and capacity, or leave empty for a standard single-sign-up event.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "5px 10px", fontSize: 12 }}
                  onClick={() =>
                    setEvActivities([
                      ...evActivities,
                      {
                        id: "",
                        name: "",
                        description: "",
                        priceDollars: "0",
                        guestPriceDollars: "",
                        capacity: "",
                        startsAt: "",
                        endsAt: "",
                        membershipMode: "inherit",
                      },
                    ])
                  }
                >
                  + Add Activity
                </button>
              </div>
              {evActivities.length > 0 && (
                <>
                  <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 13, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={evAllowMultiActivities}
                      onChange={(e) => setEvAllowMultiActivities(e.target.checked)}
                    />
                    Allow a member to sign up for multiple activities (e.g., volunteer setup + race)
                  </label>
                  <div className="grid" style={{ gap: 8 }}>
                    {evActivities.map((act, idx) => (
                      <div key={idx} style={{ padding: 10, borderRadius: 8, background: "#fff", border: "1px solid #e2e8f0", display: "grid", gap: 8 }}>
                        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "2fr 1fr 1fr 1fr auto" }}>
                          <input
                            className="input"
                            placeholder="Activity name (e.g. Race or Volunteer)"
                            value={act.name}
                            onChange={(e) => {
                              const next = [...evActivities];
                              next[idx] = { ...next[idx], name: e.target.value };
                              setEvActivities(next);
                            }}
                          />
                          <input
                            className="input"
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="Member $"
                            value={act.priceDollars}
                            onChange={(e) => {
                              const next = [...evActivities];
                              next[idx] = { ...next[idx], priceDollars: e.target.value };
                              setEvActivities(next);
                            }}
                          />
                          <input
                            className="input"
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="Guest $"
                            value={act.guestPriceDollars}
                            onChange={(e) => {
                              const next = [...evActivities];
                              next[idx] = { ...next[idx], guestPriceDollars: e.target.value };
                              setEvActivities(next);
                            }}
                          />
                          <input
                            className="input"
                            type="number"
                            min={1}
                            placeholder="Cap"
                            value={act.capacity}
                            onChange={(e) => {
                              const next = [...evActivities];
                              next[idx] = { ...next[idx], capacity: e.target.value };
                              setEvActivities(next);
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "4px 10px", fontSize: 12, color: "#b91c1c" }}
                            onClick={() => setEvActivities(evActivities.filter((_, i) => i !== idx))}
                          >
                            &times;
                          </button>
                        </div>
                        <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
                          <input
                            className="input"
                            type="datetime-local"
                            aria-label="Activity start time (optional)"
                            title="Optional activity start time (defaults to event start)"
                            value={act.startsAt}
                            onChange={(e) => {
                              const next = [...evActivities];
                              next[idx] = { ...next[idx], startsAt: e.target.value };
                              setEvActivities(next);
                            }}
                          />
                          <input
                            className="input"
                            type="datetime-local"
                            aria-label="Activity end time (optional)"
                            title="Optional activity end time (defaults to event end)"
                            value={act.endsAt}
                            onChange={(e) => {
                              const next = [...evActivities];
                              next[idx] = { ...next[idx], endsAt: e.target.value };
                              setEvActivities(next);
                            }}
                          />
                          <select
                            className="select"
                            aria-label="Activity access requirement"
                            value={act.membershipMode}
                            onChange={(e) => {
                              const next = [...evActivities];
                              next[idx] = {
                                ...next[idx],
                                membershipMode: e.target.value as ActivityDraft["membershipMode"],
                              };
                              setEvActivities(next);
                            }}
                          >
                            <option value="inherit">Access: Inherit event</option>
                            <option value="members_only">Members only</option>
                            <option value="guests_allowed">Open to guests</option>
                          </select>
                        </div>
                        <input
                          className="input"
                          placeholder="Optional note / shift details (e.g. Aid Station setup)"
                          value={act.description}
                          onChange={(e) => {
                            const next = [...evActivities];
                            next[idx] = { ...next[idx], description: e.target.value };
                            setEvActivities(next);
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div style={{ padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, background: "#f8fafc", display: "grid", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <div>
                  <strong style={{ fontSize: 14 }}>Event Photos &amp; Maps (optional)</strong>
                  <div className="muted" style={{ fontSize: 12 }}>
                    Attach route maps, venue photos, or flyers from your Media Library (shown on the event card).
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "5px 10px", fontSize: 12 }}
                  onClick={() => setMediaPickerTarget("create_event")}
                >
                  + Add / Upload Image
                </button>
              </div>
              {evImages.length > 0 && (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  {evImages.map((img, idx) => (
                    <div
                      key={`${img.url}-${idx}`}
                      style={{
                        width: 140,
                        border: "1px solid #e2e8f0",
                        borderRadius: 8,
                        overflow: "hidden",
                        background: "#fff",
                      }}
                    >
                      <img
                        src={img.url}
                        alt={img.alt || "Event image"}
                        style={{ width: "100%", height: 84, objectFit: "cover", display: "block" }}
                      />
                      <div style={{ padding: 6, display: "flex", justifyContent: "space-between", gap: 4 }}>
                        <div style={{ display: "flex", gap: 4 }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "2px 6px", fontSize: 11 }}
                            disabled={idx === 0}
                            title="Move left"
                            onClick={() => {
                              const next = [...evImages];
                              [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                              setEvImages(next);
                            }}
                          >
                            &larr;
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "2px 6px", fontSize: 11 }}
                            disabled={idx === evImages.length - 1}
                            title="Move right"
                            onClick={() => {
                              const next = [...evImages];
                              [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                              setEvImages(next);
                            }}
                          >
                            &rarr;
                          </button>
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "2px 6px", fontSize: 11, color: "#b91c1c" }}
                          title="Remove image"
                          onClick={() => setEvImages(evImages.filter((_, i) => i !== idx))}
                        >
                          &times;
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
              <button type="submit" className="btn" disabled={isBusy("event:create")}>
                {isBusy("event:create") ? (
                  <><BusySpinner /> Creating...</>
                ) : evRepeat === "none" ? (
                  "Create Event"
                ) : (
                  `Create ${evRepeatCount} Recurring Events`
                )}
              </button>
              {settings.slackWebhooks.length > 0 && (
                <>
                  <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: 14, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={evPostToSlack}
                      onChange={(e) => setEvPostToSlack(e.target.checked)}
                    />
                    Post to Slack now
                  </label>
                  <select
                    className="select select-sm"
                    style={{ width: "auto" }}
                    aria-label="Slack auto-post schedule"
                    value={evSlackAutoHours}
                    onChange={(e) => setEvSlackAutoHours(e.target.value)}
                  >
                    <option value="">Auto-post to Slack: Manual only</option>
                    <option value="12">Auto-post 12h before</option>
                    <option value="24">Auto-post 24h before</option>
                    <option value="48">Auto-post 48h before</option>
                  </select>
                </>
              )}
            </div>
          </form>

          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
              <div className="subtabs" style={{ marginBottom: 0 }}>
                <button
                  type="button"
                  className={`subtab ${sessionsView === "upcoming" ? "active" : ""}`}
                  onClick={() => setSessionsView("upcoming")}
                >
                  Upcoming ({events.length})
                </button>
                <button
                  type="button"
                  className={`subtab ${sessionsView === "past" ? "active" : ""}`}
                  onClick={() => {
                    setSessionsView("past");
                    if (pastEvents.length === 0) void loadPastEvents();
                  }}
                >
                  Past Sessions{pastEvents.length > 0 ? ` (${pastEvents.length})` : ""}
                </button>
              </div>
              {sessionsView === "past" && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "5px 10px", fontSize: 12 }}
                  disabled={loadingPastEvents}
                  onClick={() => void loadPastEvents()}
                >
                  {loadingPastEvents ? <><BusySpinner /> Loading...</> : "Refresh Past"}
                </button>
              )}
            </div>
            <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Category</th>
                  <th>When</th>
                  <th>Price</th>
                  <th>Roster</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sessionsView === "past" && loadingPastEvents && pastEvents.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted" style={{ textAlign: "center", padding: 20 }}>
                      <BusySpinner /> Loading past sessions...
                    </td>
                  </tr>
                )}
                {sessionsView === "past" && !loadingPastEvents && pastEvents.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted" style={{ textAlign: "center", padding: 20 }}>
                      No past sessions recorded yet.
                    </td>
                  </tr>
                )}
                {(sessionsView === "upcoming" ? events : pastEvents).map((ev) => {
                  const effGuestPrice = ev.effectiveGuestPriceCents ?? ev.guestPriceCents ?? ev.priceCents;
                  const showGuestPrice = (ev.allowMemberGuests || !ev.membershipRequired) && effGuestPrice !== ev.priceCents;
                  const actList = ev.activities ?? [];
                  return (
                  <tr key={ev.id} style={ev.canceledAt ? { opacity: 0.72, background: "#fef2f2" } : undefined}>
                    <td>
                      <strong style={ev.canceledAt ? { textDecoration: "line-through", color: "#991b1b" } : undefined}>
                        {ev.title}
                      </strong>
                      {ev.canceledAt && <span className="badge badge-red" style={{ marginLeft: 6 }}>Canceled</span>}
                      {actList.length > 0 && (
                        <span className="badge badge-blue" style={{ marginLeft: 6 }}>
                          {actList.length} Activities
                        </span>
                      )}
                      {ev.visibility === "members_only" && (
                        <span className="badge badge-slate" style={{ marginLeft: 6 }}>Members Only</span>
                      )}
                      {ev.visibility === "public" && (
                        <span className="badge badge-green" style={{ marginLeft: 6 }}>Public</span>
                      )}
                      {ev.allowMemberGuests && <span className="badge badge-blue" style={{ marginLeft: 6 }}>+1 Guests</span>}
                      {!ev.membershipRequired && <span className="badge badge-blue" style={{ marginLeft: 6 }}>Open to Guests</span>}
                      {ev.requireEventWaiver ? (
                        <span className="badge badge-amber" style={{ marginLeft: 6 }}>Waiver Required</span>
                      ) : ev.hasCustomWaiver ? (
                        <span className="badge badge-amber" style={{ marginLeft: 6 }}>Custom Waiver</span>
                      ) : null}
                      {ev.seriesId && <span className="badge badge-blue" style={{ marginLeft: 6 }}>Series</span>}
                      {ev.workoutNotes?.trim() && <span className="badge badge-green" style={{ marginLeft: 6 }}>Workout</span>}
                      {ev.slackPostedAt ? (
                        <span className="badge badge-slate" style={{ marginLeft: 6 }}>Slack Posted</span>
                      ) : ev.slackAutoPostHoursBefore ? (
                        <span className="badge badge-blue" style={{ marginLeft: 6 }}>
                          Auto-Slack ({ev.slackAutoPostHoursBefore}h)
                        </span>
                      ) : null}
                      <div className="muted" style={{ fontSize: 12 }}>
                        {ev.location}
                        {ev.canceledAt && ev.cancelReason ? ` · Reason: ${ev.cancelReason}` : ""}
                      </div>
                    </td>
                    <td><span className="badge badge-slate">{ev.category}</span></td>
                    <td>{new Date(ev.startsAt).toLocaleString()}</td>
                    <td>
                      <div>{ev.priceCents === 0 ? "Free" : `$${(ev.priceCents / 100).toFixed(2)}`}</div>
                      {showGuestPrice && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          Guests: {effGuestPrice === 0 ? "Free" : `$${(effGuestPrice / 100).toFixed(2)}`}
                        </div>
                      )}
                    </td>
                    <td>
                      <div>{ev.confirmedCount}{ev.capacity ? ` / ${ev.capacity}` : ""}</div>
                      {((ev.offeredCount ?? 0) > 0 || (ev.waitlistedCount ?? 0) > 0) && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          {(ev.offeredCount ?? 0) > 0 ? `${ev.offeredCount} offered (24h)` : ""}
                          {(ev.offeredCount ?? 0) > 0 && (ev.waitlistedCount ?? 0) > 0 ? " · " : ""}
                          {(ev.waitlistedCount ?? 0) > 0 ? `${ev.waitlistedCount} waitlisted` : ""}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                        {!ev.canceledAt && (
                          <button
                            type="button"
                            className="btn btn-outline btn-icon"
                            title={`Edit ${ev.title}`}
                            aria-label={`Edit ${ev.title}`}
                            onClick={() => openEditEvent(ev)}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M12 20h9" />
                              <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                            </svg>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline btn-icon"
                          title={`Duplicate ${ev.title}`}
                          aria-label={`Duplicate ${ev.title}`}
                          onClick={() => duplicateEvent(ev)}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-icon"
                          title={`Email registrants of ${ev.title}`}
                          aria-label={`Email registrants of ${ev.title}`}
                          onClick={() => emailEventRegistrants(ev)}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="2" y="4" width="20" height="16" rx="2" />
                            <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                          </svg>
                        </button>
                        {!ev.canceledAt && settings.slackWebhooks.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12 }}
                            disabled={isBusy(`event:slack:${ev.id}`)}
                            onClick={() => void handlePostEventToSlack(ev)}
                          >
                            {isBusy(`event:slack:${ev.id}`) ? (
                              <><BusySpinner /> Posting...</>
                            ) : ev.slackPostedAt ? (
                              "Re-post Slack"
                            ) : (
                              "Post to Slack"
                            )}
                          </button>
                        )}
                        <a href={`/coach?eventId=${ev.id}`} className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }}>
                          Roster
                        </a>
                        {ev.canceledAt ? (
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12, color: "#0369a1" }}
                            disabled={isBusy(`event:restore:${ev.id}`)}
                            onClick={() => void handleRestoreEvent(ev)}
                          >
                            {isBusy(`event:restore:${ev.id}`) ? <BusySpinner /> : "Restore"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12 }}
                            onClick={() => openEventActionModal(ev, "cancel")}
                          >
                            Cancel
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline btn-icon"
                          style={{ color: "#b91c1c" }}
                          title={`Delete ${ev.title} from calendar`}
                          aria-label={`Delete ${ev.title}`}
                          onClick={() => openEventActionModal(ev, "delete")}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M3 6h18" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                            <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {tab === "comms" && (
        <div className="grid">
          <div className="subtabs">
            <button
              type="button"
              className={`subtab ${commsSection === "compose" ? "active" : ""}`}
              onClick={() => setCommsSection("compose")}
            >
              Send &amp; Drafts
            </button>
            <button
              type="button"
              className={`subtab ${commsSection === "lists" ? "active" : ""}`}
              onClick={() => setCommsSection("lists")}
            >
              Mailing Lists
            </button>
            <button
              type="button"
              className={`subtab ${commsSection === "aliases" ? "active" : ""}`}
              onClick={() => setCommsSection("aliases")}
            >
              Email Aliases (@{clubDomain})
              {emailRoutingStatus?.cloudflare.configured &&
                (emailRoutingStatus.cloudflare.routingEnabled === false ||
                  Object.values(emailRoutingStatus.cloudflare.destinations).some(
                    (s) => s !== "verified",
                  )) && (
                  <span className="badge badge-amber" style={{ marginLeft: 6 }}>!</span>
                )}
            </button>
          </div>

          {commsSection === "compose" && (
            <>
          <form className="card grid" onSubmit={(e) => void handleSendAnnouncement(e)}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h3 style={{ margin: 0 }}>
                  {editingAnnId ? "Edit Draft / Scheduled Email" : "Send Club Email & Announcement"}
                </h3>
                {editingAnnId && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "3px 9px", fontSize: 12 }}
                    onClick={resetAnnouncementComposer}
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  className="toolbar-btn"
                  onClick={() => {
                    setTab("settings");
                    setSettingsSection("general");
                  }}
                >
                  Customize Theme &amp; Logo
                </button>
                {(["edit", "desktop", "mobile"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`toolbar-btn`}
                    style={emailPreviewMode === m ? { background: "#e0f2fe", color: "#0369a1", borderColor: "#7dd3fc" } : undefined}
                    onClick={() => setEmailPreviewMode(m)}
                  >
                    {m === "edit" ? "Write" : m === "desktop" ? "Desktop Preview" : "Mobile Preview"}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
              <input className="input" placeholder="Email subject line" value={annSubject} onChange={(e) => setAnnSubject(e.target.value)} required />
              <select className="select" value={annAudience} onChange={(e) => setAnnAudience(e.target.value)}>
                <option value="all_active">All Active Members</option>
                <option value="mailing_list">Specific Mailing List</option>
                <option value="expiring_soon">Expiring Soon (Renewal Window)</option>
                <option value="expired">Expired Members (Renewal Campaign)</option>
                <option value="member_tier">Specific Membership Tier</option>
                <option value="club_role">Specific Email Alias / Group</option>
                <option value="event_attendees">Event Registrants</option>
              </select>
              {annAudience === "mailing_list" && (
                <select className="select" value={annListSlug} onChange={(e) => setAnnListSlug(e.target.value)}>
                  {lists.map((l) => (
                    <option key={l.slug} value={l.slug}>{l.name}</option>
                  ))}
                </select>
              )}
              {annAudience === "expiring_soon" && (
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={365}
                  placeholder="Expiring within N days (e.g. 30)"
                  value={annExpiringDays}
                  onChange={(e) => setAnnExpiringDays(e.target.value)}
                />
              )}
              {annAudience === "member_tier" && (
                <select className="select" value={annMemberTypeSlug} onChange={(e) => setAnnMemberTypeSlug(e.target.value)}>
                  {memberTypes.map((mt) => (
                    <option key={mt.slug} value={mt.slug}>{mt.name}</option>
                  ))}
                </select>
              )}
              {annAudience === "club_role" && (
                <select className="select" value={annClubRoleSlug} onChange={(e) => setAnnClubRoleSlug(e.target.value)}>
                  {clubRoles.map((cr) => (
                    <option key={cr.slug} value={cr.slug}>{cr.title}</option>
                  ))}
                </select>
              )}
              {annAudience === "event_attendees" && (() => {
                const allEmailEvents = [
                  ...events,
                  ...pastEvents.filter((pe) => !events.some((e) => e.id === pe.id)),
                ];
                const selectedEv = allEmailEvents.find((e) => e.id === annEventId);
                const acts = selectedEv?.activities ?? [];
                return (
                  <>
                    <select
                      className="select"
                      value={annEventId}
                      onChange={(e) => {
                        setAnnEventId(e.target.value);
                        setAnnEventActivityId("");
                      }}
                    >
                      {allEmailEvents.length === 0 && <option value="">No events</option>}
                      {allEmailEvents.map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          {ev.title} ({new Date(ev.startsAt).toLocaleDateString()})
                        </option>
                      ))}
                    </select>
                    {acts.length > 0 && (
                      <select
                        className="select"
                        value={annEventActivityId}
                        onChange={(e) => setAnnEventActivityId(e.target.value)}
                      >
                        <option value="">All Activities ({selectedEv?.confirmedCount ?? 0})</option>
                        {acts.map((a) => (
                          <option key={a.id} value={a.id}>
                            Only: {a.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </>
                );
              })()}
            </div>

            {emailPreviewMode === "edit" ? (
              <>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button type="button" className="toolbar-btn" onClick={() => insertEmailSnippet("**", "**", "bold text")}>
                    <strong>B</strong>
                  </button>
                  <button type="button" className="toolbar-btn" onClick={() => insertEmailSnippet("*", "*", "italic text")}>
                    <em>I</em>
                  </button>
                  <button type="button" className="toolbar-btn" onClick={() => insertEmailSnippet("\n## ", "\n", "Section Heading")}>
                    Heading
                  </button>
                  <button type="button" className="toolbar-btn" onClick={() => insertEmailSnippet("\n- ", "", "Bullet item")}>
                    Bullet List
                  </button>
                  <button
                    type="button"
                    className="toolbar-btn"
                    onClick={() => {
                      const url = window.prompt("Link URL (https://...):", "https://");
                      if (url) insertEmailSnippet("[", `](${url})`, "Click here");
                    }}
                  >
                    Link
                  </button>
                  <button
                    type="button"
                    className="toolbar-btn"
                    onClick={() => setMediaPickerTarget("email")}
                  >
                    Insert Image
                  </button>
                  <button
                    type="button"
                    className="toolbar-btn"
                    onClick={() => {
                      const url = window.prompt("External Image URL (https://...):", "https://");
                      if (url) insertEmailSnippet("\n![", `](${url})\n`, "Club photo");
                    }}
                  >
                    Image URL
                  </button>
                </div>
                <textarea
                  ref={annTextareaRef}
                  className="textarea"
                  rows={8}
                  placeholder="Write your club email here — use the toolbar above for headings, bold text, bullet lists, links, and images..."
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  required
                />
              </>
            ) : (() => {
              const theme = settings.emailTheme;
              const lightHeader = isLightHexColor(theme.headerBgColor);
              const eyebrowColor = lightHeader
                ? theme.accentColor
                : theme.headerBgColor.toLowerCase() === "#0f172a" && theme.accentColor.toLowerCase() === "#0284c7"
                  ? "#38bdf8"
                  : theme.headerTextColor;
              return (
                <div
                  style={{
                    border: "1px solid #cbd5e1",
                    borderRadius: 12,
                    background: "#f8fafc",
                    padding: 16,
                    display: "flex",
                    justifyContent: "center",
                  }}
                >
                  <div
                    style={{
                      width: "100%",
                      maxWidth: emailPreviewMode === "mobile" ? 360 : 620,
                      background: "#fff",
                      border: "1px solid #e2e8f0",
                      borderRadius: 12,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        background: theme.headerBgColor,
                        color: theme.headerTextColor,
                        padding: "18px 22px",
                        borderBottom: lightHeader ? "1px solid #e2e8f0" : undefined,
                      }}
                    >
                      {theme.logoUrl && theme.logoUrl.startsWith("https://") && (
                        <img
                          src={theme.logoUrl}
                          alt="Club logo"
                          style={{
                            display: "block",
                            maxHeight: theme.logoHeightPx,
                            width: "auto",
                            maxWidth: 220,
                            marginBottom: 10,
                          }}
                        />
                      )}
                      <div
                        style={{
                          fontSize: 11,
                          letterSpacing: "0.08em",
                          textTransform: "uppercase",
                          color: eyebrowColor,
                          opacity: lightHeader ? 1 : 0.88,
                          fontWeight: 700,
                        }}
                      >
                        {clubName || "Your Club"} &middot; {emailPreviewMode} preview
                      </div>
                      <div style={{ fontSize: 19, fontWeight: 700, marginTop: 4, color: theme.headerTextColor }}>
                        {annSubject || "(No subject yet)"}
                      </div>
                    </div>
                    <div
                      style={{ padding: 20, fontSize: 15, color: "#1e293b", lineHeight: 1.6 }}
                      dangerouslySetInnerHTML={{
                        __html:
                          renderSimpleEmailPreviewHtml(annBody, theme.accentColor) ||
                          '<span style="color:#94a3b8;">Start typing to preview your club email...</span>',
                      }}
                    />
                    <div
                      style={{
                        padding: "12px 20px",
                        background: "#f1f5f9",
                        borderTop: "1px solid #e2e8f0",
                        fontSize: 12,
                        color: "#64748b",
                      }}
                    >
                      {theme.footerNote && (
                        <div style={{ marginBottom: 4, color: "#475569" }}>{theme.footerNote}</div>
                      )}
                      <div>Sent via ClubRoster.</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 13, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={annPublicArchive}
                    onChange={(e) => setAnnPublicArchive(e.target.checked)}
                  />
                  Show in club announcements archive after sending
                </label>
                {annAudience !== "event_attendees" && (
                  <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 13, cursor: "pointer", color: annIncludeUnsubscribed ? "#92400e" : undefined }}>
                    <input
                      type="checkbox"
                      checked={annIncludeUnsubscribed}
                      onChange={(e) => setAnnIncludeUnsubscribed(e.target.checked)}
                    />
                    Include unsubscribed members (important club or safety notices only)
                  </label>
                )}
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <label className="muted" style={{ fontSize: 12, fontWeight: 600 }}>Schedule for (optional):</label>
                <input
                  className="input"
                  type="datetime-local"
                  style={{ width: "auto", padding: "6px 10px", fontSize: 13 }}
                  value={annScheduledFor}
                  onChange={(e) => setAnnScheduledFor(e.target.value)}
                />
              </div>
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <button type="submit" className="btn" disabled={isBusy("comms:send")}>
                {isBusy("comms:send") ? (<><BusySpinner /> Sending...</>) : "Send Now"}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isBusy("comms:draft")}
                onClick={() => void submitAnnouncement("draft")}
              >
                {isBusy("comms:draft") ? (<><BusySpinner /> Saving...</>) : editingAnnId ? "Update Draft" : "Save Draft"}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isBusy("comms:schedule") || !annScheduledFor}
                title={!annScheduledFor ? "Pick a date and time above to schedule" : "Schedule this email"}
                onClick={() => void submitAnnouncement("schedule")}
              >
                {isBusy("comms:schedule") ? (<><BusySpinner /> Scheduling...</>) : "Schedule Send"}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={sendingTestEmail}
                onClick={() => void handleSendTestEmail()}
              >
                {sendingTestEmail ? (<><BusySpinner /> Sending Test...</>) : "Send Test Email to Me"}
              </button>
            </div>
          </form>

          {announcements.some((a) => a.status === "draft" || a.status === "scheduled") && (
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Drafts &amp; Scheduled Emails</h3>
              <div className="grid">
                {announcements
                  .filter((a) => a.status === "draft" || a.status === "scheduled")
                  .map((a) => (
                    <div key={a.id} style={{ padding: 12, border: "1px solid #e2e8f0", borderRadius: 10 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <strong>{a.subject}</strong>
                            {a.status === "scheduled" ? (
                              <span className="badge badge-blue">
                                Scheduled &middot; {a.scheduledFor ? new Date(a.scheduledFor).toLocaleString() : ""}
                              </span>
                            ) : (
                              <span className="badge badge-amber">Draft</span>
                            )}
                          </div>
                          <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                            Audience: {a.audienceType}
                            {a.memberTypeSlug ? ` (${a.memberTypeSlug})` : ""}
                            {a.clubRoleSlug ? ` (${a.clubRoleSlug})` : ""}
                            {a.expiringWithinDays ? ` (next ${a.expiringWithinDays}d)` : ""}
                            {a.includeUnsubscribed ? " · Includes unsubscribed" : ""}
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "4px 10px", fontSize: 12 }}
                            onClick={() => openEditAnnouncement(a)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: "4px 10px", fontSize: 12 }}
                            disabled={isBusy(`comms:send-draft:${a.id}`)}
                            onClick={() => void handleSendDraftNow(a)}
                          >
                            {isBusy(`comms:send-draft:${a.id}`) ? (<><BusySpinner /> Sending...</>) : "Send Now"}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "4px 10px", fontSize: 12, color: "#b91c1c" }}
                            disabled={isBusy(`comms:delete:${a.id}`)}
                            onClick={() => void handleDeleteAnnouncement(a)}
                          >
                            {isBusy(`comms:delete:${a.id}`) ? <BusySpinner /> : "Delete"}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Recent Sent Announcements</h3>
            <div className="grid">
              {announcements
                .filter((a) => !a.status || a.status === "sent")
                .map((a) => {
                const isExpanded = Boolean(expandedAnnIds[a.id]);
                const renderedHtml =
                  a.bodyHtml?.trim() ||
                  (a.bodyMarkdown ? renderSimpleEmailPreviewHtml(a.bodyMarkdown) : "");
                return (
                  <div key={a.id} style={{ padding: 12, border: "1px solid #e2e8f0", borderRadius: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <div>
                        <strong>{a.subject}</strong>
                        <div className="muted" style={{ fontSize: 12, marginTop: 3 }}>
                          Audience: {a.audienceType}
                          {a.includeUnsubscribed ? " · Includes unsubscribed" : ""} &middot; {a.sentAt ? new Date(a.sentAt).toLocaleString() : "Queued"}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <span className="badge badge-green">{a.recipientCount} delivered</span>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "4px 10px", fontSize: 12 }}
                          onClick={() =>
                            setExpandedAnnIds((prev) => ({ ...prev, [a.id]: !prev[a.id] }))
                          }
                        >
                          {isExpanded ? "Hide Email" : "Preview Email"}
                        </button>
                      </div>
                    </div>
                    {isExpanded && (
                      <div
                        style={{
                          marginTop: 12,
                          border: "1px solid #cbd5e1",
                          borderRadius: 10,
                          overflow: "hidden",
                          background: "#ffffff",
                        }}
                      >
                        <div style={{ background: "#0f172a", color: "#fff", padding: "12px 16px" }}>
                          <div style={{ fontSize: 11, textTransform: "uppercase", color: "#38bdf8", fontWeight: 700 }}>
                            Sent Email Body
                          </div>
                          <div style={{ fontSize: 16, fontWeight: 700, marginTop: 2 }}>{a.subject}</div>
                        </div>
                        <div
                          style={{ padding: 16, fontSize: 15, lineHeight: 1.6, color: "#1e293b", overflowWrap: "anywhere" }}
                          dangerouslySetInnerHTML={{
                            __html:
                              renderedHtml ||
                              '<span style="color:#94a3b8;">(No email body recorded)</span>',
                          }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
              {announcements.length === 0 && (
                <div className="muted">No announcements sent yet.</div>
              )}
            </div>
          </div>
            </>
          )}

          {commsSection === "aliases" && (
            <div className="grid">
              <form className="card grid" onSubmit={(e) => void handleCreateClubRole(e)}>
                <div>
                  <h3 style={{ margin: 0 }}>Create Email Alias</h3>
                  <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
                    Create an address like <code>president@{clubDomain}</code> or a group alias like <code>board@{clubDomain}</code> and assign one or more club members below.
                  </p>
                </div>
                <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
                  <div>
                    <label style={{ fontWeight: 700, fontSize: 12, display: "block", marginBottom: 4 }}>
                      Email Address
                    </label>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <input
                        className="input"
                        placeholder="president"
                        value={aliasSlug}
                        onChange={(e) => {
                          setAliasSlug(e.target.value);
                          setAliasSlugEdited(true);
                        }}
                        required
                      />
                      <span className="muted" style={{ fontSize: 13, whiteSpace: "nowrap" }}>
                        @{clubDomain}
                      </span>
                    </div>
                  </div>
                  <div>
                    <label style={{ fontWeight: 700, fontSize: 12, display: "block", marginBottom: 4 }}>
                      Display Label
                    </label>
                    <input
                      className="input"
                      placeholder="President"
                      value={roleTitle}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRoleTitle(val);
                        if (!aliasSlugEdited) {
                          setAliasSlug(
                            val
                              .toLowerCase()
                              .replace(/[^a-z0-9]+/g, "-")
                              .replace(/^-|-$/g, "")
                              .slice(0, 48),
                          );
                        }
                      }}
                      required
                    />
                  </div>
                  <div>
                    <label style={{ fontWeight: 700, fontSize: 12, display: "block", marginBottom: 4 }}>
                      Notes (optional)
                    </label>
                    <input
                      className="input"
                      placeholder="e.g. Board inquiries & sponsors"
                      value={roleDesc}
                      onChange={(e) => setRoleDesc(e.target.value)}
                    />
                  </div>
                </div>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 14, cursor: "pointer" }}>
                  <input type="checkbox" checked={roleContact} onChange={(e) => setRoleContact(e.target.checked)} />
                  Also include in website Contact Us dropdown
                </label>
                <div>
                  <button type="submit" className="btn" disabled={isBusy("role:create")}>
                    {isBusy("role:create") ? (<><BusySpinner /> Creating...</>) : "Create Email Alias"}
                  </button>
                </div>
              </form>

              <div className="grid">
                {clubRoles.map((role) => {
                  const assignedIds = new Set(role.members.map((m) => m.id));
                  const unassignedMembers = members.filter((m) => !m.deletedAt && !assignedIds.has(m.id));
                  const fullAddress = `${role.slug}@${clubDomain}`;
                  const destMap = emailRoutingStatus?.cloudflare.destinations ?? {};
                  const destChecked = Boolean(emailRoutingStatus?.cloudflare.destinationsChecked);
                  const canTriggerVerify = Boolean(emailRoutingStatus?.cloudflare.configured);

                  return (
                    <div key={role.id} className="card grid" style={{ gap: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                            <code style={{ fontSize: 15, fontWeight: 700, color: "#0f172a" }}>{fullAddress}</code>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "2px 8px", fontSize: 11 }}
                              onClick={() => {
                                void navigator.clipboard?.writeText(fullAddress).then(() => {
                                  setStatusMsg(`Copied ${fullAddress}`);
                                });
                              }}
                            >
                              Copy
                            </button>
                            <span className="muted" style={{ fontSize: 13 }}>{role.title}</span>
                            {role.showInContact && <span className="badge badge-blue">Contact Form</span>}
                            {role.members.length === 0 && (
                              <span className="badge badge-amber">Vacant (Rejects Mail)</span>
                            )}
                          </div>
                          {role.description && (
                            <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>{role.description}</div>
                          )}
                        </div>
                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12 }}
                            disabled={isBusy(`role:contact:${role.id}`)}
                            onClick={() =>
                              void patchClubRole(
                                role,
                                { showInContact: !role.showInContact },
                                `${fullAddress} ${role.showInContact ? "removed from" : "added to"} Contact Form.`,
                                `role:contact:${role.id}`,
                              )
                            }
                          >
                            {isBusy(`role:contact:${role.id}`) ? (
                              <><BusySpinner /> Updating...</>
                            ) : role.showInContact ? (
                              "Hide from Contact Form"
                            ) : (
                              "Add to Contact Form"
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12, color: "#b91c1c" }}
                            disabled={isBusy(`role:delete:${role.id}`)}
                            onClick={() => void handleDeleteClubRole(role)}
                          >
                            {isBusy(`role:delete:${role.id}`) ? (<><BusySpinner /> Deleting...</>) : "Delete"}
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="muted" style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", marginBottom: 6 }}>
                          Forwards To ({role.members.length} {role.members.length === 1 ? "member" : "members"})
                        </div>
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                          {role.members.length === 0 && (
                            <span className="muted" style={{ fontSize: 13 }}>
                              No members assigned yet — incoming mail to <code>{fullAddress}</code> will be rejected until you assign a member below.
                            </span>
                          )}
                          {role.members.map((holder) => {
                            const emailLower = (holder.email ?? "").toLowerCase();
                            const verifyState = destChecked && emailLower ? destMap[emailLower] : undefined;
                            return (
                              <span
                                key={holder.id}
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: 6,
                                  padding: "5px 10px",
                                  background: "#f1f5f9",
                                  borderRadius: 999,
                                  fontSize: 13,
                                  fontWeight: 600,
                                  flexWrap: "wrap",
                                }}
                              >
                                <span>
                                  {holder.firstName} {holder.lastName}
                                  {holder.email ? (
                                    <span className="muted" style={{ fontWeight: 400, marginLeft: 5, fontSize: 12 }}>
                                      ({holder.email})
                                    </span>
                                  ) : null}
                                </span>
                                {verifyState === "verified" && (
                                  <span className="badge badge-green" style={{ fontSize: 10 }}>Verified</span>
                                )}
                                {verifyState === "pending" && (
                                  <span className="badge badge-amber" style={{ fontSize: 10 }}>Pending Verify</span>
                                )}
                                {verifyState === "unverified" && (
                                  <>
                                    <span className="badge badge-red" style={{ fontSize: 10 }}>Unverified</span>
                                    {canTriggerVerify && holder.email && (
                                      <button
                                        type="button"
                                        className="btn btn-outline"
                                        style={{ padding: "1px 7px", fontSize: 11, borderRadius: 999 }}
                                        disabled={isBusy(`alias:verify:${emailLower}`)}
                                        onClick={() => void handleSendDestinationVerify(holder.email!)}
                                      >
                                        {isBusy(`alias:verify:${emailLower}`) ? <BusySpinner /> : "Send Verify"}
                                      </button>
                                    )}
                                  </>
                                )}
                                {!destChecked && (
                                  <span
                                    className="badge badge-slate"
                                    style={{ fontSize: 10 }}
                                    title="Add CF_ACCOUNT_ID and CF_API_TOKEN Worker secrets to check verification status"
                                  >
                                    Unchecked
                                  </span>
                                )}
                                <button
                                  type="button"
                                  aria-label={`Remove ${holder.firstName} ${holder.lastName} from ${fullAddress}`}
                                  disabled={isBusy(`role:remove:${role.id}:${holder.id}`)}
                                  style={{ border: "none", background: "none", cursor: "pointer", padding: 0, fontWeight: 700, color: "#64748b" }}
                                  onClick={() =>
                                    void updateRoleMembers(
                                      role,
                                      role.members.filter((m) => m.id !== holder.id).map((m) => m.id),
                                      `Removed ${holder.firstName} ${holder.lastName} from ${fullAddress}.`,
                                      `role:remove:${role.id}:${holder.id}`,
                                    )
                                  }
                                >
                                  {isBusy(`role:remove:${role.id}:${holder.id}`) ? <BusySpinner /> : <>&times;</>}
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <MemberAssignPicker
                        candidates={unassignedMembers}
                        roleTitle={fullAddress}
                        busy={isBusy(`role:assign:${role.id}`)}
                        onAssign={(picked) =>
                          void updateRoleMembers(
                            role,
                            [...role.members.map((m) => m.id), picked.id],
                            `Assigned ${picked.firstName} ${picked.lastName} to ${fullAddress}.`,
                            `role:assign:${role.id}`,
                          )
                        }
                      />
                    </div>
                  );
                })}
                {clubRoles.length === 0 && (
                  <div className="card muted">
                    No email aliases created yet. Create one above like <code>president@{clubDomain}</code> or <code>board@{clubDomain}</code>.
                  </div>
                )}
              </div>

              <div className="card grid">
                <div>
                  <h3 style={{ margin: 0 }}>Custom Domain Email Setup (@{clubDomain})</h3>
                  <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                    Unmatched addresses are automatically rejected.
                  </div>
                </div>

                {!emailRoutingStatus && loadingEmailRouting && (
                  <div className="muted" style={{ fontSize: 13, display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <BusySpinner /> Checking Cloudflare &amp; email status...
                  </div>
                )}

                {emailRoutingStatus && (() => {
                  const showOutbound =
                    emailRoutingStatus.outbound.provider === "cloudflare" ||
                    emailRoutingStatus.outbound.provider === "postmark" ||
                    (emailRoutingStatus.outbound.provider === "resend" &&
                      emailRoutingStatus.outbound.resendConfigured);
                  const showCloudflare = emailRoutingStatus.cloudflare.configured;
                  if (!showOutbound && !showCloudflare) return null;
                  return (
                    <div className="stats-grid">
                      {showOutbound && (
                        <div className="stat-card">
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                            <strong style={{ fontSize: 13 }}>Outbound ({emailRoutingStatus.outbound.provider})</strong>
                            {emailRoutingStatus.outbound.provider === "resend" ? (
                              <span
                                className={`badge ${
                                  emailRoutingStatus.outbound.resendDomainStatus === "verified"
                                    ? "badge-green"
                                    : emailRoutingStatus.outbound.resendDomainStatus === "pending"
                                      ? "badge-amber"
                                      : "badge-slate"
                                }`}
                              >
                                {emailRoutingStatus.outbound.resendDomainStatus === "verified"
                                  ? "Verified"
                                  : emailRoutingStatus.outbound.resendDomainStatus === "pending"
                                    ? "Pending DNS"
                                    : "Not Found"}
                              </span>
                            ) : (
                              <span className="badge badge-blue">{emailRoutingStatus.outbound.provider}</span>
                            )}
                          </div>
                          <div className="muted" style={{ fontSize: 12, marginTop: 6, wordBreak: "break-all" }}>
                            From: <code>{emailRoutingStatus.outbound.emailFrom}</code>
                          </div>
                        </div>
                      )}

                      {showCloudflare && (
                        <>
                          <div className="stat-card">
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                              <strong style={{ fontSize: 13 }}>Cloudflare Email Routing</strong>
                              {emailRoutingStatus.cloudflare.routingEnabled ? (
                                <span className="badge badge-green">Enabled</span>
                              ) : emailRoutingStatus.cloudflare.routingEnabled === false ? (
                                <span className="badge badge-red">Disabled</span>
                              ) : (
                                <span className="badge badge-amber">Check Permissions</span>
                              )}
                            </div>
                            <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                              Domain: <code>{emailRoutingStatus.cloudflare.zoneName || clubDomain}</code>
                              {emailRoutingStatus.cloudflare.routingStatus ? ` · ${emailRoutingStatus.cloudflare.routingStatus}` : ""}
                            </div>
                          </div>

                          <div className="stat-card">
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                              <strong style={{ fontSize: 13 }}>Catch-All &rarr; Worker</strong>
                              {emailRoutingStatus.cloudflare.catchAllEnabled &&
                              emailRoutingStatus.cloudflare.catchAllAction === "worker" ? (
                                <span className="badge badge-green">Active</span>
                              ) : (
                                <span className="badge badge-amber">Needs Setup</span>
                              )}
                            </div>
                            <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
                              {emailRoutingStatus.cloudflare.catchAllWorker
                                ? <>Worker: <code>{emailRoutingStatus.cloudflare.catchAllWorker}</code></>
                                : emailRoutingStatus.cloudflare.catchAllAction
                                  ? `Action: ${emailRoutingStatus.cloudflare.catchAllAction}`
                                  : "Point Catch-All to ClubRoster Worker"}
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })()}

                {emailRoutingStatus?.cloudflare.error && (
                  <div className="alert-warn" style={{ fontSize: 13 }}>
                    {emailRoutingStatus.cloudflare.error}
                  </div>
                )}
                {emailRoutingStatus &&
                  (!emailRoutingStatus.cloudflare.configured ||
                    (emailRoutingStatus.outbound.provider === "resend" &&
                      !emailRoutingStatus.outbound.resendConfigured)) && (
                    <div className="alert-warn" style={{ fontSize: 13, lineHeight: 1.55, display: "grid", gap: 8 }}>
                      <div>
                        <strong>Required setup secrets missing:</strong>{" "}
                        Add{" "}
                        {!emailRoutingStatus.cloudflare.configured && (
                          <>
                            <code>CF_ACCOUNT_ID</code> and <code>CF_API_TOKEN</code> (permissions:{" "}
                            <strong>Zone:Read</strong>, <strong>Zone Settings:Read</strong>,{" "}
                            <strong>Email Routing Rules:Read</strong>,{" "}
                            <strong>Email Routing Addresses:Edit</strong>,{" "}
                            <strong>Account Analytics:Read</strong>)
                          </>
                        )}
                        {!emailRoutingStatus.cloudflare.configured &&
                          emailRoutingStatus.outbound.provider === "resend" &&
                          !emailRoutingStatus.outbound.resendConfigured &&
                          " plus "}
                        {emailRoutingStatus.outbound.provider === "resend" &&
                          !emailRoutingStatus.outbound.resendConfigured && (
                            <code>RESEND_API_KEY</code>
                          )}{" "}
                        under your Worker&rsquo;s <strong>Settings &rarr; Variables and Secrets</strong> (or GitHub Actions Secrets).
                      </div>
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {!emailRoutingStatus.cloudflare.configured && (
                          <>
                            <a
                              href="https://dash.cloudflare.com/profile/api-tokens"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-outline"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                            >
                              Create Cloudflare API Token ↗
                            </a>
                            <a
                              href="https://dash.cloudflare.com/?to=/:account/workers-and-pages"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-outline"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                            >
                              Add Worker Secrets in Cloudflare ↗
                            </a>
                          </>
                        )}
                        {emailRoutingStatus.outbound.provider === "resend" &&
                          !emailRoutingStatus.outbound.resendConfigured && (
                            <a
                              href="https://resend.com/api-keys"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-outline"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                            >
                              Get Resend API Key ↗
                            </a>
                          )}
                      </div>
                    </div>
                  )}
              </div>
            </div>
          )}

          {commsSection === "lists" && (
            <>
              <form className="card grid" onSubmit={(e) => void handleCreateMailingList(e)}>
                <h3 style={{ margin: 0 }}>Mailing Lists</h3>
                <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))" }}>
                  <input className="input" placeholder="Slug (e.g. open-water)" value={mlSlug} onChange={(e) => setMlSlug(e.target.value)} required />
                  <input className="input" placeholder="List Name" value={mlName} onChange={(e) => setMlName(e.target.value)} required />
                  <input className="input" placeholder="Description" value={mlDesc} onChange={(e) => setMlDesc(e.target.value)} />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
                  <input type="checkbox" checked={mlDefaultSub} onChange={(e) => setMlDefaultSub(e.target.checked)} />
                  Auto-subscribe new members to this list
                </label>
                <div>
                  <button type="submit" className="btn" disabled={isBusy("list:create")}>
                    {isBusy("list:create") ? (<><BusySpinner /> Adding...</>) : "Add Mailing List"}
                  </button>
                </div>
              </form>

              <div className="card table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Slug</th>
                      <th>Default Subscribe</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lists.map((l) => (
                      <tr key={l.id}>
                        <td><strong>{l.name}</strong><div className="muted" style={{ fontSize: 12 }}>{l.description}</div></td>
                        <td><code>{l.slug}</code></td>
                        <td>{l.defaultSubscribed ? "Yes" : "Opt-in"}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12 }}
                            disabled={isBusy(`list:delete:${l.id}`)}
                            onClick={() => void handleDeleteMailingList(l.id)}
                          >
                            {isBusy(`list:delete:${l.id}`) ? (<><BusySpinner /> Removing...</>) : "Remove"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {tab === "money" && (
        <div className="grid">
          <div className="subtabs">
            <button
              type="button"
              className={`subtab ${moneySection === "transactions" ? "active" : ""}`}
              onClick={() => setMoneySection("transactions")}
            >
              Transactions
            </button>
            <button
              type="button"
              className={`subtab ${moneySection === "tiers" ? "active" : ""}`}
              onClick={() => setMoneySection("tiers")}
            >
              Membership Tiers
            </button>
          </div>

          {moneySection === "tiers" && (
            <>
              <form className="card grid" onSubmit={(e) => void handleCreateMemberType(e)}>
                <h3 style={{ margin: 0 }}>Membership Tiers &amp; Pricing</h3>
                <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
                  <input className="input" placeholder="Slug (e.g. early-bird-2027)" value={mtSlug} onChange={(e) => setMtSlug(e.target.value)} required />
                  <input className="input" placeholder="Tier Name" value={mtName} onChange={(e) => setMtName(e.target.value)} required />
                  <input className="input" type="number" step="0.01" placeholder="Price USD (0 = free)" value={mtPrice} onChange={(e) => setMtPrice(e.target.value)} required />
                  <select className="select" value={mtInterval} onChange={(e) => setMtInterval(e.target.value as "year" | "month" | "one_time")}>
                    <option value="year">Per Year</option>
                    <option value="month">Per Month</option>
                    <option value="one_time">One-Time</option>
                  </select>
                  <input className="input" placeholder="Stripe Price ID (optional)" value={mtStripePriceId} onChange={(e) => setMtStripePriceId(e.target.value)} />
                </div>
                <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))" }}>
                  <div>
                    <label className="muted" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>Sale Starts (optional Early Bird open)</label>
                    <input className="input" type="date" value={mtAvailFrom} onChange={(e) => setMtAvailFrom(e.target.value)} />
                  </div>
                  <div>
                    <label className="muted" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>Sale Ends (optional Early Bird close)</label>
                    <input className="input" type="date" value={mtAvailUntil} onChange={(e) => setMtAvailUntil(e.target.value)} />
                  </div>
                  <div>
                    <label className="muted" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>Fixed Expiry (optional seasonal end date)</label>
                    <input className="input" type="date" value={mtFixedExp} onChange={(e) => setMtFixedExp(e.target.value)} />
                  </div>
                </div>
                <input className="input" placeholder="Short description shown on the Join page" value={mtDesc} onChange={(e) => setMtDesc(e.target.value)} />
                <div>
                  <button type="submit" className="btn" disabled={isBusy("tier:create")}>
                    {isBusy("tier:create") ? (<><BusySpinner /> Adding...</>) : "Add Membership Tier"}
                  </button>
                </div>
              </form>

              <div className="card table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Tier</th>
                      <th>Price / Interval</th>
                      <th>Sale Window</th>
                      <th>Fixed Expiry</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {memberTypes.map((mt) => (
                      <tr key={mt.id}>
                        <td>
                          <strong>{mt.name}</strong> <code className="muted" style={{ fontSize: 11 }}>{mt.slug}</code>
                          <div className="muted" style={{ fontSize: 12 }}>{mt.description}</div>
                        </td>
                        <td>{mt.priceCents === 0 ? "Free" : `$${(mt.priceCents / 100).toFixed(2)}`} / {mt.billingInterval}</td>
                        <td className="muted" style={{ fontSize: 12 }}>
                          {mt.availableFrom || mt.availableUntil
                            ? `${mt.availableFrom ? new Date(mt.availableFrom).toLocaleDateString() : "Now"} – ${mt.availableUntil ? new Date(mt.availableUntil).toLocaleDateString() : "Open"}`
                            : "Always open"}
                        </td>
                        <td>{mt.fixedExpiresAt ? new Date(mt.fixedExpiresAt).toLocaleDateString() : "Rolling"}</td>
                        <td><span className={`badge ${mt.active ? "badge-green" : "badge-slate"}`}>{mt.active ? "Active" : "Hidden"}</span></td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <div style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                            <button
                              type="button"
                              className="btn btn-outline btn-icon"
                              title={`Edit ${mt.name}`}
                              aria-label={`Edit ${mt.name}`}
                              onClick={() => openEditTier(mt)}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M12 20h9" />
                                <path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4Z" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              disabled={isBusy(`tier:toggle:${mt.id}`)}
                              onClick={() => void toggleMemberTypeActive(mt)}
                            >
                              {isBusy(`tier:toggle:${mt.id}`) ? (<><BusySpinner /> Updating...</>) : mt.active ? "Hide" : "Activate"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {moneySection === "transactions" && (
            <>
          <div className="card grid" style={{ gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <div>
                <h3 style={{ margin: 0 }}>Stripe, Session &amp; Donation Transactions</h3>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  Filter by date range or category and export a reconciliation-ready CSV for your club treasurer.
                </div>
              </div>
              {(() => {
                const qs = new URLSearchParams({ format: "csv" });
                if (txFrom) qs.set("from", txFrom);
                if (txTo) qs.set("to", txTo);
                if (txType) qs.set("type", txType);
                return (
                  <a
                    href={`/api/v1/admin/export/transactions?${qs.toString()}`}
                    className="btn"
                    style={{ padding: "8px 14px", fontSize: 13 }}
                  >
                    Export Accounting CSV
                  </a>
                );
              })()}
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div>
                <label className="muted" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>From</label>
                <input
                  className="input"
                  type="date"
                  style={{ width: "auto" }}
                  value={txFrom}
                  onChange={(e) => setTxFrom(e.target.value)}
                />
              </div>
              <div>
                <label className="muted" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>To</label>
                <input
                  className="input"
                  type="date"
                  style={{ width: "auto" }}
                  value={txTo}
                  onChange={(e) => setTxTo(e.target.value)}
                />
              </div>
              <div>
                <label className="muted" style={{ fontSize: 12, display: "block", marginBottom: 4 }}>Type</label>
                <select
                  className="select"
                  style={{ width: "auto", minWidth: 150 }}
                  value={txType}
                  onChange={(e) => setTxType(e.target.value)}
                >
                  <option value="">All Types</option>
                  <option value="membership">Membership Dues</option>
                  <option value="event">Event Registrations</option>
                  <option value="donation">Donations</option>
                </select>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isBusy("tx:filter")}
                onClick={() =>
                  void runAction("tx:filter", async () => {
                    await loadTransactions();
                  })
                }
              >
                {isBusy("tx:filter") ? (<><BusySpinner /> Filtering...</>) : "Apply Filter"}
              </button>
              {(txFrom || txTo || txType) && (
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={isBusy("tx:clear")}
                  onClick={() => {
                    setTxFrom("");
                    setTxTo("");
                    setTxType("");
                    void runAction("tx:clear", async () => {
                      await loadTransactions({ from: "", to: "", type: "" });
                    });
                  }}
                >
                  Clear
                </button>
              )}
            </div>

            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-num" style={{ fontSize: 22, color: "#059669" }}>
                  ${(txSummary.grossCents / 100).toFixed(2)}
                </div>
                <div className="stat-label">
                  Gross Succeeded ({txSummary.succeededCount} of {txSummary.count})
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-num" style={{ fontSize: 22, color: "#475569" }}>
                  ${(txSummary.estimatedFeeCents / 100).toFixed(2)}
                </div>
                <div className="stat-label">Est. Stripe Fees (2.9% + $0.30)</div>
              </div>
              <div className="stat-card">
                <div className="stat-num" style={{ fontSize: 22, color: "#0284c7" }}>
                  ${(txSummary.estimatedNetCents / 100).toFixed(2)}
                </div>
                <div className="stat-label">Est. Net Proceeds</div>
              </div>
            </div>
          </div>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Member</th>
                  <th>Tier / Event</th>
                  <th>Description</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{new Date(tx.createdAt).toLocaleDateString()}</td>
                    <td><span className="badge badge-slate">{tx.type}</span></td>
                    <td>
                      {tx.memberName && <div style={{ fontWeight: 600 }}>{tx.memberName}</div>}
                      <div className="muted" style={{ fontSize: 12 }}>{tx.userEmail ?? "—"}</div>
                    </td>
                    <td className="muted" style={{ fontSize: 13 }}>{tx.tierOrEvent ?? "—"}</td>
                    <td>{tx.description}</td>
                    <td style={{ whiteSpace: "nowrap" }}>${(tx.amountCents / 100).toFixed(2)}</td>
                    <td><span className={`badge ${tx.status === "succeeded" ? "badge-green" : "badge-amber"}`}>{tx.status}</span></td>
                  </tr>
                ))}
                {transactions.length === 0 && (
                  <tr><td colSpan={7} className="muted">No transactions match the selected filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>
            </>
          )}
        </div>
      )}

      {tab === "media" && <AdminMediaTab onNotify={(msg) => setStatusMsg(msg)} />}

      {tab === "charts" && (
        <AdminChartsTab
          categoryColors={Object.fromEntries(
            settings.eventCategories
              .filter((c) => Boolean(c.color))
              .map((c) => [c.slug, c.color!]),
          )}
        />
      )}

      {tab === "settings" && (
        <div className="grid" style={{ maxWidth: 860 }}>
          <div className="subtabs">
            {(
              [
                ["general", "General"],
                ["backups", "Backups"],
                ["mcp", "AI & MCP"],
                ["usage", "Usage & Quotas"],
              ] as const
            ).map(([secId, label]) => (
              <button
                key={secId}
                type="button"
                className={`subtab ${settingsSection === secId ? "active" : ""}`}
                onClick={() => {
                  setSettingsSection(secId);
                  if (secId === "backups" && !backupsInfo && !loadingBackups) {
                    void loadBackups();
                  }
                }}
              >
                {label}
                {secId === "usage" && (usage?.email.warning || usage?.emailHealth.hasRecentFallback) && (
                  <span className="badge badge-amber" style={{ marginLeft: 6 }}>!</span>
                )}
              </button>
            ))}
          </div>

          {settingsSection === "backups" && (
            <div className="grid">
              <div className="card grid">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Portable Club Backups</h3>
                    <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                      Every backup is a portable JSON snapshot of your members, memberships, waivers, events, registrations, email aliases, announcements, transactions, and settings — restorable on Cloudflare or any self-hosted VM.
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <span className={`badge ${backupsInfo?.configured ? "badge-green" : "badge-slate"}`}>
                      {backupsInfo ? formatBackupProviderName(backupsInfo.storageProvider) : "Checking..."}
                    </span>
                    {backupsInfo?.configured && (
                      <span className="badge badge-blue">{backupsInfo.retentionDays}-day daily retention</span>
                    )}
                    {backupsInfo?.githubBackupRepo && (
                      <span className="badge badge-slate">GitHub OIDC: {backupsInfo.githubBackupRepo}</span>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                  {backupsInfo?.configured && (
                    <button
                      type="button"
                      className="btn"
                      disabled={isBusy("backup:create")}
                      onClick={() => void handleCreateBackupNow()}
                    >
                      {isBusy("backup:create") ? <><BusySpinner /> Saving Backup...</> : "Back Up Now"}
                    </button>
                  )}
                  <a
                    href="/api/v1/admin/backup?format=json"
                    className={backupsInfo?.configured ? "btn btn-outline" : "btn"}
                    download
                  >
                    Download Current Snapshot (.json)
                  </a>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={loadingBackups}
                    onClick={() => void loadBackups()}
                  >
                    {loadingBackups ? <><BusySpinner /> Refreshing...</> : "Refresh List"}
                  </button>
                </div>

                {backupsInfo && !backupsInfo.configured && (
                  <div style={{ padding: "10px 12px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 13, color: "#475569" }}>
                    <strong>Want automatic daily cloud backups?</strong> Bind a free Cloudflare R2 bucket (<code>BACKUPS_BUCKET</code>, 10 GB free, zero secrets) in <code>wrangler.jsonc</code>, or configure <code>BACKUP_S3_BUCKET</code> (AWS S3 / Backblaze B2). You can still download and restore snapshots manually below anytime.
                  </div>
                )}
              </div>

              {backupsInfo?.configured && (
                <div className="card grid">
                  <div>
                    <h3 style={{ margin: 0 }}>Browse &amp; Restore Saved Backups</h3>
                    <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                      Choose a backup date from the dropdown to preview its contents, download it to inspect locally, or restore it. Restoring <strong>always saves a Pre-Restore Snapshot</strong> of your current database first.
                    </div>
                  </div>

                  {loadingBackups && !backupsInfo.backups.length ? (
                    <div className="muted" style={{ fontSize: 13 }}>
                      <BusySpinner /> Loading saved backups...
                    </div>
                  ) : backupsInfo.backups.length === 0 ? (
                    <div className="muted" style={{ fontSize: 13 }}>
                      No saved backups yet. Click <strong>Back Up Now</strong> above to create your first snapshot (or wait for the daily automated backup).
                    </div>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="backup-date-select" style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>
                          Select Backup Date ({backupsInfo.backups.length} saved)
                        </label>
                        <select
                          id="backup-date-select"
                          className="select"
                          value={selectedBackupKey}
                          onChange={(e) => {
                            const k = e.target.value;
                            setSelectedBackupKey(k);
                            setRestoreConfirmChecked(false);
                            void inspectSelectedBackup(k);
                          }}
                        >
                          {backupsInfo.backups.map((b) => (
                            <option key={b.key} value={b.key}>
                              {formatBackupOptionLabel(b)}
                            </option>
                          ))}
                        </select>
                      </div>

                      {inspectingBackup ? (
                        <div className="muted" style={{ fontSize: 13 }}>
                          <BusySpinner /> Inspecting selected backup...
                        </div>
                      ) : inspectedBackup && inspectedBackup.key === selectedBackupKey ? (
                        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "10px 12px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 13 }}>
                          <span className="badge badge-blue">{inspectedBackup.counts.users ?? 0} Members</span>
                          <span className="badge badge-slate">{inspectedBackup.counts.events ?? 0} Events</span>
                          <span className="badge badge-slate">{inspectedBackup.counts.eventRegistrations ?? 0} Registrations</span>
                          <span className="badge badge-slate">{inspectedBackup.counts.transactions ?? 0} Transactions</span>
                          <span className="badge badge-slate">{inspectedBackup.counts.announcements ?? 0} Announcements</span>
                          <span className="badge badge-slate">{inspectedBackup.counts.clubRoles ?? 0} Email Aliases</span>
                        </div>
                      ) : null}

                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                        <a
                          href={`/api/v1/admin/backups/download?key=${encodeURIComponent(selectedBackupKey)}&format=json`}
                          className="btn btn-outline"
                          download
                        >
                          Download Selected Date (.json)
                        </a>
                        <a
                          href={`/api/v1/admin/backups/download?key=${encodeURIComponent(selectedBackupKey)}`}
                          className="btn btn-outline"
                          style={{ fontSize: 13 }}
                          download
                        >
                          Download Compressed (.json.gz)
                        </a>
                      </div>

                      <div style={{ padding: "12px 14px", borderRadius: 10, background: "#fffbeb", border: "1px solid #fcd34d", display: "grid", gap: 10 }}>
                        <div style={{ fontSize: 13, color: "#92400e" }}>
                          <strong>Safe Restore:</strong> Before replacing your database with this backup, ClubRoster automatically saves a <strong>Pre-Restore Snapshot</strong> of your current data so you can undo immediately if needed.
                        </div>
                        <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: 600, cursor: "pointer", color: "#78350f" }}>
                          <input
                            type="checkbox"
                            checked={restoreConfirmChecked}
                            onChange={(e) => setRestoreConfirmChecked(e.target.checked)}
                          />
                          I have checked this backup and want to restore it now
                        </label>
                        <div>
                          <button
                            type="button"
                            className="btn"
                            style={{ background: "#b91c1c" }}
                            disabled={!restoreConfirmChecked || isBusy("backup:restore:stored")}
                            onClick={() => void handleRestoreSelectedBackup()}
                          >
                            {isBusy("backup:restore:stored") ? (
                              <><BusySpinner /> Saving Pre-Restore &amp; Restoring...</>
                            ) : (
                              "Restore Selected Backup"
                            )}
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="card grid">
                <div>
                  <h3 style={{ margin: 0 }}>Restore from Local Backup File</h3>
                  <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                    Upload any <code>.json</code> or <code>.json.gz</code> backup downloaded from ClubRoster (including when migrating between Cloudflare and a self-hosted VM).
                  </div>
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <label className="btn btn-outline" style={{ cursor: "pointer" }}>
                    Choose Backup File (.json / .json.gz)
                    <input
                      type="file"
                      accept=".json,.gz,application/json,application/gzip"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void handleSelectUploadedBackupFile(f);
                      }}
                    />
                  </label>
                  {uploadedBackupObj && (
                    <span className="badge badge-blue">Loaded: {uploadedBackupObj.fileName}</span>
                  )}
                </div>

                {uploadedBackupObj && (
                  <div style={{ padding: "12px 14px", borderRadius: 10, background: "#fffbeb", border: "1px solid #fcd34d", display: "grid", gap: 10 }}>
                    <div style={{ fontSize: 13, color: "#0f172a" }}>
                      <strong>{uploadedBackupObj.clubName}</strong>
                      {uploadedBackupObj.createdAt ? ` · Created ${new Date(uploadedBackupObj.createdAt).toLocaleString()}` : ""}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <span className="badge badge-blue">{uploadedBackupObj.counts.users ?? 0} Members</span>
                      <span className="badge badge-slate">{uploadedBackupObj.counts.events ?? 0} Events</span>
                      <span className="badge badge-slate">{uploadedBackupObj.counts.eventRegistrations ?? 0} Registrations</span>
                      <span className="badge badge-slate">{uploadedBackupObj.counts.transactions ?? 0} Transactions</span>
                    </div>
                    <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 13, fontWeight: 600, cursor: "pointer", color: "#78350f" }}>
                      <input
                        type="checkbox"
                        checked={uploadRestoreConfirmChecked}
                        onChange={(e) => setUploadRestoreConfirmChecked(e.target.checked)}
                      />
                      Save a pre-restore snapshot of my current database and restore this uploaded file
                    </label>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ background: "#b91c1c" }}
                        disabled={!uploadRestoreConfirmChecked || isBusy("backup:restore:upload")}
                        onClick={() => void handleRestoreUploadedBackup()}
                      >
                        {isBusy("backup:restore:upload") ? <><BusySpinner /> Restoring...</> : "Restore Uploaded File"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={isBusy("backup:restore:upload")}
                        onClick={() => setUploadedBackupObj(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {settingsSection === "usage" && (
            <div className="grid">
              <div className="card grid">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Monthly Email Quota ({usage?.billingMonth ?? "Current Month"})</h3>
                    <div className="muted" style={{ fontSize: 13 }}>
                      Tracks club announcements plus member sign-in emails sent this UTC calendar month (both Resend Free and Cloudflare $5 Paid include 3,000 emails/mo).
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "6px 12px", fontSize: 12 }}
                    disabled={isBusy("usage:refresh")}
                    onClick={() =>
                      void runAction("usage:refresh", async () => {
                        const uData = await apiFetch<UsageReport>("/api/v1/admin/usage");
                        setUsage(uData);
                        setStatusMsg("Usage stats refreshed.");
                      })
                    }
                  >
                    {isBusy("usage:refresh") ? (<><BusySpinner /> Refreshing...</>) : "Refresh"}
                  </button>
                </div>

                {usage ? (
                  <>
                    {usage.email.warning && (
                      <div className="alert-warn">
                        <strong>Approaching monthly email threshold ({usage.email.percentUsed}%):</strong>{" "}
                        You have sent {usage.email.sentThisMonth.toLocaleString()} of your{" "}
                        {usage.email.monthlyLimit.toLocaleString()} monthly email threshold.
                      </div>
                    )}

                    <div>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 700, marginBottom: 6 }}>
                        <span>
                          {usage.email.sentThisMonth.toLocaleString()} / {usage.email.monthlyLimit.toLocaleString()} emails sent
                        </span>
                        <span>{usage.email.percentUsed}%</span>
                      </div>
                      <div className="progress-track">
                        <div
                          className={`progress-fill ${usage.email.percentUsed >= 95 ? "danger" : usage.email.warning ? "warn" : ""}`}
                          style={{ width: `${Math.min(100, Math.max(0, usage.email.percentUsed))}%` }}
                        />
                      </div>
                    </div>

                    <div className="stats-grid">
                      <div className="stat-card">
                        <div className="stat-num" style={{ fontSize: 22 }}>{usage.email.announcementEmailsThisMonth.toLocaleString()}</div>
                        <div className="stat-label">Club Announcements</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-num" style={{ fontSize: 22 }}>{usage.email.authEmailsThisMonth.toLocaleString()}</div>
                        <div className="stat-label">Sign-In Links / Codes</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-num" style={{ fontSize: 22 }}>{usage.emailHealth.provider}</div>
                        <div className="stat-label">Email Provider</div>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", paddingTop: 4 }}>
                      <label className="muted" style={{ fontSize: 13 }}>Monthly warning threshold:</label>
                      <input
                        className="input"
                        type="number"
                        min={100}
                        max={10000000}
                        style={{ maxWidth: 140 }}
                        value={monthlyLimitInput}
                        onChange={(e) => setMonthlyLimitInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={isBusy("settings:email-limit")}
                        onClick={() => {
                          const nextLimit = Math.floor(Number(monthlyLimitInput));
                          if (!Number.isFinite(nextLimit) || nextLimit < 100) {
                            setError("Monthly email threshold must be at least 100.");
                            return;
                          }
                          void saveSettingsPatch(
                            { monthlyEmailLimit: nextLimit },
                            `Monthly email threshold updated to ${nextLimit.toLocaleString()}.`,
                            "settings:email-limit",
                          );
                        }}
                      >
                        {isBusy("settings:email-limit") ? (<><BusySpinner /> Saving...</>) : "Save Limit"}
                      </button>
                    </div>

                    <div className="muted" style={{ fontSize: 12 }}>
                      Sending from <code>{usage.emailHealth.emailFrom}</code>
                      {usage.emailHealth.lastSuccessAt
                        ? ` · Last live send: ${new Date(usage.emailHealth.lastSuccessAt).toLocaleString()}`
                        : ""}
                      {usage.emailHealth.devInboxEnabled ? (
                        <>
                          {" · "}
                          <a href="/dev-inbox" target="_blank" rel="noreferrer" style={{ color: "#0284c7", fontWeight: 600 }}>
                            /dev-inbox enabled
                          </a>
                        </>
                      ) : null}
                    </div>
                  </>
                ) : loadingUsage ? (
                  <div className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <BusySpinner /> Loading usage stats...
                  </div>
                ) : (
                  <div className="muted">Usage stats are currently unavailable.</div>
                )}
              </div>

              <div className="card grid">
                <h3 style={{ margin: 0 }}>Database Records (D1 / SQLite)</h3>
                {usage ? (
                  <div className="stats-grid">
                    <div className="stat-card">
                      <div className="stat-num" style={{ fontSize: 22 }}>{usage.database.members.toLocaleString()}</div>
                      <div className="stat-label">Total Members ({usage.database.activeMembers.toLocaleString()} active)</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-num" style={{ fontSize: 22 }}>{usage.database.events.toLocaleString()}</div>
                      <div className="stat-label">Events / Sessions</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-num" style={{ fontSize: 22 }}>{usage.database.registrations.toLocaleString()}</div>
                      <div className="stat-label">Event Registrations</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-num" style={{ fontSize: 22 }}>{usage.database.announcements.toLocaleString()}</div>
                      <div className="stat-label">Announcements</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-num" style={{ fontSize: 22 }}>{usage.database.transactions.toLocaleString()}</div>
                      <div className="stat-label">Transactions</div>
                    </div>
                  </div>
                ) : loadingUsage ? (
                  <div className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <BusySpinner /> Loading database counts...
                  </div>
                ) : (
                  <div className="muted">Database counts unavailable.</div>
                )}
              </div>

              <div className="card grid">
                <h3 style={{ margin: 0 }}>Cloudflare Account Headroom</h3>
                {usage?.cloudflare.configured ? (
                  usage.cloudflare.error ? (
                    <div className="alert-warn">{usage.cloudflare.error}</div>
                  ) : (
                    <div className="stats-grid">
                      <div className="stat-card">
                        <div className="stat-num" style={{ fontSize: 22 }}>
                          {(usage.cloudflare.workersRequestsThisMonth ?? 0).toLocaleString()}
                        </div>
                        <div className="stat-label">Workers Requests This Month</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-num" style={{ fontSize: 22 }}>
                          {(usage.cloudflare.d1RowsReadThisMonth ?? 0).toLocaleString()}
                        </div>
                        <div className="stat-label">D1 Rows Read ({(usage.cloudflare.d1ReadQueriesThisMonth ?? 0).toLocaleString()} queries)</div>
                      </div>
                      <div className="stat-card">
                        <div className="stat-num" style={{ fontSize: 22 }}>
                          {(usage.cloudflare.d1RowsWrittenThisMonth ?? 0).toLocaleString()}
                        </div>
                        <div className="stat-label">D1 Rows Written ({(usage.cloudflare.d1WriteQueriesThisMonth ?? 0).toLocaleString()} queries)</div>
                      </div>
                    </div>
                  )
                ) : (
                  <div className="muted" style={{ fontSize: 13, lineHeight: 1.55 }}>
                    Add <code>CF_ACCOUNT_ID</code> and your single{" "}
                    <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener noreferrer" style={{ color: "#0284c7", fontWeight: 600 }}>
                      Cloudflare API Token
                    </a>{" "}
                    (<code>CF_API_TOKEN</code>, with <strong>Account Analytics:Read</strong>) in your{" "}
                    <a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages" target="_blank" rel="noopener noreferrer" style={{ color: "#0284c7", fontWeight: 600 }}>
                      Worker secrets
                    </a>{" "}
                    or GitHub Actions Secrets to see live Workers requests and D1 read/write usage here.
                  </div>
                )}
              </div>
            </div>
          )}

          {settingsSection === "mcp" && (
            <div className="grid">
              <div className="card grid" style={{ background: "#f8fafc" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Connect AI Assistants via OAuth 2.1 (MCP)</h3>
                    <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                      Paste your club&rsquo;s MCP URL into Claude, ChatGPT, Cursor, or Antigravity and sign in with your own Coach or Admin club account (Passkey or 6-digit email code) — no static API keys to copy or leak.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: "8px 14px", fontSize: 13 }}
                    onClick={() => {
                      const mcpUrl = `${window.location.origin}/mcp`;
                      void navigator.clipboard?.writeText(mcpUrl).then(() => {
                        setStatusMsg(`Copied MCP URL: ${mcpUrl}`);
                      });
                    }}
                  >
                    Copy MCP URL
                  </button>
                </div>
                <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))", fontSize: 13 }}>
                  <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px" }}>
                    <div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>MCP Endpoint (OAuth 2.1)</div>
                    <code style={{ fontSize: 12, wordBreak: "break-all" }}>{window.location.origin}/mcp</code>
                  </div>
                  <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px" }}>
                    <div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>Agent Quickstart (llms.txt)</div>
                    <a href="/llms.txt" target="_blank" rel="noopener noreferrer" style={{ fontFamily: "monospace", fontSize: 12, wordBreak: "break-all" }}>
                      {window.location.origin}/llms.txt
                    </a>
                  </div>
                  <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px" }}>
                    <div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>OpenAPI 3.1 Spec &amp; Docs</div>
                    <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <a href="/api/openapi.json" target="_blank" rel="noopener noreferrer" style={{ fontFamily: "monospace", fontSize: 12 }}>
                        /api/openapi.json
                      </a>
                      <a href="/api/docs" target="_blank" rel="noopener noreferrer" style={{ fontFamily: "monospace", fontSize: 12 }}>
                        /api/docs
                      </a>
                    </div>
                  </div>
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  <strong>Per-user permissions:</strong> Admins get full member import, event, Slack, announcement, and usage tools. Coaches can also connect with their own account to update workouts and post to Slack without admin access.
                </div>
              </div>

              <div className="card table-wrap">
                <h3 style={{ marginTop: 0 }}>Connected AI Apps (OAuth 2.1 Sessions)</h3>
                <table>
                  <thead>
                    <tr>
                      <th>Client App</th>
                      <th>Connected By</th>
                      <th>Role</th>
                      <th>Last Used</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {oauthConnections.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="muted">
                          No AI assistants connected yet. Paste <code>{window.location.origin}/mcp</code> into Claude or ChatGPT to connect.
                        </td>
                      </tr>
                    ) : (
                      oauthConnections.map((conn) => (
                        <tr key={conn.id}>
                          <td><strong>{conn.clientName}</strong></td>
                          <td>
                            <div>{conn.userName}</div>
                            <div className="muted" style={{ fontSize: 12 }}>{conn.userEmail}</div>
                          </td>
                          <td><span className="badge badge-slate">{conn.userRole}</span></td>
                          <td>{conn.lastUsedAt ? new Date(conn.lastUsedAt).toLocaleString() : "Never"}</td>
                          <td>
                            <span className={`badge ${conn.revokedAt ? "badge-red" : "badge-green"}`}>
                              {conn.revokedAt ? "Revoked" : "Active"}
                            </span>
                          </td>
                          <td>
                            {!conn.revokedAt && (
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ padding: "4px 10px", fontSize: 12, color: "#b91c1c" }}
                                disabled={isBusy(`oauth:revoke:${conn.id}`)}
                                onClick={() => void handleRevokeOAuthConnection(conn)}
                              >
                                {isBusy(`oauth:revoke:${conn.id}`) ? (<><BusySpinner /> Revoking...</>) : "Revoke"}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {settingsSection === "general" && (
            <div className="grid">
          <div className="card grid">
            <h3 style={{ margin: 0 }}>Privacy Controls (Non-Member Visibility)</h3>
            <div className="muted" style={{ fontSize: 13 }}>
              Choose what visitors who are not signed in can see on club announcements. Event visibility (everyone, details to members only, or members only) is now set per event in the <strong>Sessions</strong> tab.
            </div>
            {(
              [
                ["publicShowAnnouncementTitles", "Show announcement titles to non-members"],
                ["publicShowAnnouncementBodies", "Show announcement message text to non-members"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  padding: "8px 12px",
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  cursor: "pointer",
                  fontSize: 14,
                }}
              >
                <span>{label}</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {isBusy(`settings:privacy:${key}`) && <BusySpinner />}
                  <input
                    type="checkbox"
                    checked={settings.privacy[key]}
                    disabled={isBusy(`settings:privacy:${key}`)}
                    style={{ width: 18, height: 18 }}
                    onChange={(e) =>
                      void saveSettingsPatch(
                        { privacy: { ...settings.privacy, [key]: e.target.checked } },
                        "Privacy settings updated.",
                        `settings:privacy:${key}`,
                      )
                    }
                  />
                </span>
              </label>
            ))}
          </div>

          <div className="card grid">
            <h3 style={{ margin: 0 }}>Page-Level Visibility Rules</h3>
            <div className="muted" style={{ fontSize: 13 }}>
              Restrict specific static pages (e.g., <code>/kit.html</code>, <code>/volunteers.html</code>, or <code>/perks/*</code>) to signed-in or active members at the server edge.
            </div>
            {settings.pageVisibilityRules.map((rule) => (
              <div
                key={rule.path}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  padding: "8px 0",
                  borderBottom: "1px solid #f1f5f9",
                }}
              >
                <div>
                  <code>{rule.path}</code>{" "}
                  <span className="badge badge-blue" style={{ marginLeft: 6 }}>
                    {rule.access === "active_member"
                      ? "Active Members Only"
                      : rule.access === "signed_in"
                        ? "Signed-In Members Only"
                        : "Public"}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  disabled={isBusy(`settings:pagerule:rm:${rule.path}`)}
                  onClick={() =>
                    void saveSettingsPatch(
                      {
                        pageVisibilityRules: settings.pageVisibilityRules.filter(
                          (r) => r.path !== rule.path,
                        ),
                      },
                      `Removed rule for ${rule.path}.`,
                      `settings:pagerule:rm:${rule.path}`,
                    )
                  }
                >
                  {isBusy(`settings:pagerule:rm:${rule.path}`) ? (<><BusySpinner /> Removing...</>) : "Remove"}
                </button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                className="input"
                style={{ maxWidth: 240 }}
                placeholder="/kit.html or /perks/*"
                value={newRulePath}
                onChange={(e) => setNewRulePath(e.target.value)}
              />
              <select
                className="select"
                style={{ maxWidth: 220 }}
                value={newRuleAccess}
                onChange={(e) =>
                  setNewRuleAccess(e.target.value as "public" | "signed_in" | "active_member")
                }
              >
                <option value="active_member">Active Members Only</option>
                <option value="signed_in">Signed-In Members Only</option>
                <option value="public">Everyone (Public)</option>
              </select>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isBusy("settings:pagerule:add")}
                onClick={() => {
                  const p = newRulePath.trim();
                  if (!p.startsWith("/")) {
                    setError("Page rule path must start with / (for example, /kit.html).");
                    return;
                  }
                  const filtered = settings.pageVisibilityRules.filter((r) => r.path !== p);
                  void saveSettingsPatch(
                    { pageVisibilityRules: [...filtered, { path: p, access: newRuleAccess }] },
                    `Saved visibility rule for ${p}.`,
                    "settings:pagerule:add",
                  );
                  setNewRulePath("");
                }}
              >
                {isBusy("settings:pagerule:add") ? (<><BusySpinner /> Saving...</>) : "Add Page Rule"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <div>
              <h3 style={{ margin: 0 }}>Email Branding &amp; Theme</h3>
              <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
                Customize the club logo, header colors, link accent, and footer used across club announcements, test emails, and sign-in emails.
              </p>
            </div>

            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", marginBottom: 6 }}>
                Quick Presets
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {EMAIL_THEME_PRESETS.map((preset) => {
                  const active =
                    settings.emailTheme.headerBgColor.toLowerCase() === preset.headerBgColor.toLowerCase() &&
                    settings.emailTheme.headerTextColor.toLowerCase() === preset.headerTextColor.toLowerCase() &&
                    settings.emailTheme.accentColor.toLowerCase() === preset.accentColor.toLowerCase();
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      className="btn btn-outline"
                      style={{
                        padding: "6px 12px",
                        fontSize: 13,
                        borderColor: active ? "var(--accent)" : undefined,
                        background: active ? "#f0f9ff" : undefined,
                      }}
                      onClick={() =>
                        setSettings({
                          ...settings,
                          emailTheme: {
                            ...settings.emailTheme,
                            headerBgColor: preset.headerBgColor,
                            headerTextColor: preset.headerTextColor,
                            accentColor: preset.accentColor,
                          },
                        })
                      }
                    >
                      <span
                        aria-hidden="true"
                        style={{
                          display: "inline-block",
                          width: 12,
                          height: 12,
                          borderRadius: 999,
                          background: preset.headerBgColor,
                          border: "1px solid #cbd5e1",
                        }}
                      />
                      {preset.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "2fr 1fr" }}>
              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>
                  Club Logo URL (HTTPS PNG or JPG)
                </label>
                <input
                  className="input"
                  type="url"
                  placeholder="https://yourclub.org/images/logo.png"
                  value={settings.emailTheme.logoUrl}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      emailTheme: { ...settings.emailTheme, logoUrl: e.target.value },
                    })
                  }
                />
                <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                  Host a PNG or JPG on your website — Gmail and Outlook strip SVG images.
                </div>
              </div>
              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>
                  Logo Height (px)
                </label>
                <input
                  className="input"
                  type="number"
                  min={20}
                  max={120}
                  value={settings.emailTheme.logoHeightPx}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      emailTheme: {
                        ...settings.emailTheme,
                        logoHeightPx: Math.min(120, Math.max(20, Number(e.target.value) || 44)),
                      },
                    })
                  }
                />
              </div>
            </div>

            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))" }}>
              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Header Background</label>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(settings.emailTheme.headerBgColor) ? settings.emailTheme.headerBgColor : "#0f172a"}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        emailTheme: { ...settings.emailTheme, headerBgColor: e.target.value },
                      })
                    }
                    style={{ width: 40, height: 38, border: "1px solid #cbd5e1", borderRadius: 6, padding: 2, background: "#fff", cursor: "pointer" }}
                  />
                  <input
                    className="input"
                    value={settings.emailTheme.headerBgColor}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        emailTheme: { ...settings.emailTheme, headerBgColor: e.target.value },
                      })
                    }
                  />
                </div>
              </div>
              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Header Text</label>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(settings.emailTheme.headerTextColor) ? settings.emailTheme.headerTextColor : "#ffffff"}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        emailTheme: { ...settings.emailTheme, headerTextColor: e.target.value },
                      })
                    }
                    style={{ width: 40, height: 38, border: "1px solid #cbd5e1", borderRadius: 6, padding: 2, background: "#fff", cursor: "pointer" }}
                  />
                  <input
                    className="input"
                    value={settings.emailTheme.headerTextColor}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        emailTheme: { ...settings.emailTheme, headerTextColor: e.target.value },
                      })
                    }
                  />
                </div>
              </div>
              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Accent &amp; Links</label>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(settings.emailTheme.accentColor) ? settings.emailTheme.accentColor : "#0284c7"}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        emailTheme: { ...settings.emailTheme, accentColor: e.target.value },
                      })
                    }
                    style={{ width: 40, height: 38, border: "1px solid #cbd5e1", borderRadius: 6, padding: 2, background: "#fff", cursor: "pointer" }}
                  />
                  <input
                    className="input"
                    value={settings.emailTheme.accentColor}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        emailTheme: { ...settings.emailTheme, accentColor: e.target.value },
                      })
                    }
                  />
                </div>
              </div>
            </div>

            <div>
              <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>
                Email Footer Note (optional)
              </label>
              <input
                className="input"
                maxLength={300}
                placeholder="e.g. Silicon Valley Triathlon Club · 501(c)(3) Nonprofit · svtc.org"
                value={settings.emailTheme.footerNote}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    emailTheme: { ...settings.emailTheme, footerNote: e.target.value },
                  })
                }
              />
            </div>

            {(() => {
              const t = settings.emailTheme;
              const light = isLightHexColor(t.headerBgColor);
              const eyebrow = light
                ? t.accentColor
                : t.headerBgColor.toLowerCase() === "#0f172a" && t.accentColor.toLowerCase() === "#0284c7"
                  ? "#38bdf8"
                  : t.headerTextColor;
              return (
                <div style={{ border: "1px solid #cbd5e1", borderRadius: 10, background: "#f8fafc", padding: 12 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", color: "var(--muted)", marginBottom: 8 }}>
                    Live Preview
                  </div>
                  <div style={{ maxWidth: 460, margin: "0 auto", background: "#fff", border: "1px solid #e2e8f0", borderRadius: 10, overflow: "hidden" }}>
                    <div
                      style={{
                        background: t.headerBgColor,
                        color: t.headerTextColor,
                        padding: "14px 18px",
                        borderBottom: light ? "1px solid #e2e8f0" : undefined,
                      }}
                    >
                      {t.logoUrl && t.logoUrl.startsWith("https://") && (
                        <img
                          src={t.logoUrl}
                          alt="Club logo preview"
                          style={{ display: "block", maxHeight: t.logoHeightPx, width: "auto", maxWidth: 200, marginBottom: 8 }}
                        />
                      )}
                      <div style={{ fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", color: eyebrow, opacity: light ? 1 : 0.88, fontWeight: 700 }}>
                        {clubName || "Your Club Name"}
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 700, marginTop: 3, color: t.headerTextColor }}>
                        Weekly Training &amp; Club Update
                      </div>
                    </div>
                    <div style={{ padding: "14px 18px", fontSize: 13, color: "#1e293b", lineHeight: 1.55 }}>
                      Join us this weekend for our group ride and track workout.{" "}
                      <span style={{ color: t.accentColor, textDecoration: "underline" }}>View full schedule</span>
                    </div>
                    <div style={{ padding: "10px 18px", background: "#f1f5f9", borderTop: "1px solid #e2e8f0", fontSize: 11, color: "#64748b" }}>
                      {t.footerNote && <div style={{ marginBottom: 3, color: "#475569" }}>{t.footerNote}</div>}
                      <div>Sent via ClubRoster.</div>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div>
              <button
                type="button"
                className="btn"
                disabled={isBusy("settings:email-theme")}
                onClick={() => {
                  const t = settings.emailTheme;
                  if (t.logoUrl.trim() && !t.logoUrl.trim().startsWith("https://")) {
                    setError("Club logo URL must start with https://");
                    return;
                  }
                  if (
                    !/^#[0-9a-fA-F]{6}$/.test(t.headerBgColor.trim()) ||
                    !/^#[0-9a-fA-F]{6}$/.test(t.headerTextColor.trim()) ||
                    !/^#[0-9a-fA-F]{6}$/.test(t.accentColor.trim())
                  ) {
                    setError("Theme colors must be 6-digit hex values like #0f172a.");
                    return;
                  }
                  void saveSettingsPatch(
                    {
                      emailTheme: {
                        logoUrl: t.logoUrl.trim(),
                        logoHeightPx: t.logoHeightPx,
                        headerBgColor: t.headerBgColor.trim(),
                        headerTextColor: t.headerTextColor.trim(),
                        accentColor: t.accentColor.trim(),
                        footerNote: t.footerNote.trim(),
                      },
                    },
                    "Email branding & theme saved.",
                    "settings:email-theme",
                  );
                }}
              >
                {isBusy("settings:email-theme") ? (<><BusySpinner /> Saving...</>) : "Save Email Theme"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <div>
              <h3 style={{ margin: 0 }}>Automated Membership Renewal Reminders &amp; Schedules</h3>
              <p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>
                Automatically email members before (and right after) their membership expires with a direct link to renew. Each milestone is tracked so members are never double-emailed.
              </p>
            </div>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, cursor: "pointer" }}>
              <div>
                <strong>Enable Automated Renewal Reminder Emails</strong>
                <div className="muted" style={{ fontSize: 13 }}>Uses your club&rsquo;s Email Branding &amp; Theme above.</div>
              </div>
              <input
                type="checkbox"
                checked={settings.renewalReminders.enabled}
                style={{ width: 20, height: 20 }}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    renewalReminders: {
                      ...settings.renewalReminders,
                      enabled: e.target.checked,
                    },
                  })
                }
              />
            </label>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>
                  Remind Before Expiry (days, comma-separated)
                </label>
                <input
                  className="input"
                  placeholder="30, 7"
                  value={renewalDaysInput}
                  onChange={(e) => setRenewalDaysInput(e.target.value)}
                />
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, paddingTop: 22, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={settings.renewalReminders.sendPostExpiry}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      renewalReminders: {
                        ...settings.renewalReminders,
                        sendPostExpiry: e.target.checked,
                      },
                    })
                  }
                />
                Also send 1 post-expiry reminder after expiration
              </label>
            </div>
            <div className="muted" style={{ fontSize: 12, lineHeight: 1.55 }}>
              <strong>Background schedule:</strong> To run scheduled emails, Slack auto-posts, and renewal reminders automatically, uncomment the optional <code>triggers.crons</code> block (e.g. <code>*/15 * * * *</code>) in your <code>wrangler.jsonc</code> (included free on Cloudflare Workers Free tier). You can also run due tasks manually anytime below.
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                disabled={isBusy("settings:renewal")}
                onClick={() => {
                  const days = Array.from(
                    new Set(
                      renewalDaysInput
                        .split(",")
                        .map((s) => Math.floor(Number(s.trim())))
                        .filter((n) => Number.isFinite(n) && n >= 1 && n <= 180),
                    ),
                  ).sort((a, b) => b - a);
                  void saveSettingsPatch(
                    {
                      renewalReminders: {
                        enabled: settings.renewalReminders.enabled,
                        daysBefore: days.length > 0 ? days : [30, 7],
                        sendPostExpiry: settings.renewalReminders.sendPostExpiry,
                      },
                    },
                    "Renewal reminder settings saved.",
                    "settings:renewal",
                  );
                }}
              >
                {isBusy("settings:renewal") ? (<><BusySpinner /> Saving...</>) : "Save Renewal Settings"}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isBusy("cron:run")}
                onClick={() => void handleRunAutomationsNow()}
              >
                {isBusy("cron:run") ? (<><BusySpinner /> Running...</>) : "Run Due Automations Now"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <h3 style={{ margin: 0 }}>Coach Deck &amp; Donations</h3>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, cursor: "pointer" }}>
              <div>
                <strong>Enable Coach Deck Check-In</strong>
                <div className="muted" style={{ fontSize: 13 }}>Show check-in buttons on <code>/coach</code>.</div>
              </div>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                {isBusy("settings:checkin") && <BusySpinner />}
                <input
                  type="checkbox"
                  checked={settings.enableCoachCheckin}
                  disabled={isBusy("settings:checkin")}
                  style={{ width: 20, height: 20 }}
                  onChange={(e) =>
                    void saveSettingsPatch(
                      { enableCoachCheckin: e.target.checked },
                      "Coach check-in setting saved.",
                      "settings:checkin",
                    )
                  }
                />
              </span>
            </label>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, cursor: "pointer" }}>
              <div>
                <strong>Enable Nonprofit Donations Widget</strong>
                <div className="muted" style={{ fontSize: 13 }}>Allow donations via <code>&lt;cr-donate&gt;</code>.</div>
              </div>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                {isBusy("settings:donations-toggle") && <BusySpinner />}
                <input
                  type="checkbox"
                  checked={settings.donationsEnabled}
                  disabled={isBusy("settings:donations-toggle")}
                  style={{ width: 20, height: 20 }}
                  onChange={(e) =>
                    void saveSettingsPatch(
                      { donationsEnabled: e.target.checked },
                      "Donation setting saved.",
                      "settings:donations-toggle",
                    )
                  }
                />
              </span>
            </label>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 2fr" }}>
              <input
                className="input"
                placeholder="Suggested amounts (USD): 25, 50, 100"
                value={donationAmountsText}
                onChange={(e) => setDonationAmountsText(e.target.value)}
              />
              <input
                className="input"
                placeholder="Donation note / tax-deductible statement"
                value={settings.donationNote}
                onChange={(e) => setSettings({ ...settings, donationNote: e.target.value })}
              />
            </div>
            <div>
              <button
                type="button"
                className="btn"
                disabled={isBusy("settings:donations")}
                onClick={() => {
                  const amounts = donationAmountsText
                    .split(",")
                    .map((s) => Math.round(Number(s.trim()) * 100))
                    .filter((n) => Number.isFinite(n) && n >= 100);
                  void saveSettingsPatch(
                    {
                      donationNote: settings.donationNote,
                      ...(amounts.length > 0 ? { donationSuggestedAmountsCents: amounts } : {}),
                    },
                    "Donation details saved.",
                    "settings:donations",
                  );
                }}
              >
                {isBusy("settings:donations") ? (<><BusySpinner /> Saving...</>) : "Save Donation Details"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <h3 style={{ margin: 0 }}>Liability Waiver (Join Form)</h3>
            <input
              className="input"
              placeholder="Waiver version (e.g. 2026-v1)"
              value={settings.waiverVersion}
              onChange={(e) => setSettings({ ...settings, waiverVersion: e.target.value })}
            />
            <textarea
              className="textarea"
              rows={3}
              value={settings.waiverText}
              onChange={(e) => setSettings({ ...settings, waiverText: e.target.value })}
            />
            <div>
              <button
                type="button"
                className="btn"
                disabled={isBusy("settings:waiver")}
                onClick={() =>
                  void saveSettingsPatch(
                    { waiverVersion: settings.waiverVersion, waiverText: settings.waiverText },
                    "Waiver updated.",
                    "settings:waiver",
                  )
                }
              >
                {isBusy("settings:waiver") ? (<><BusySpinner /> Saving...</>) : "Save Waiver"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <h3 style={{ margin: 0 }}>Calendar Categories</h3>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {settings.eventCategories.map((c) => (
                <span key={c.slug} className="badge badge-slate" style={{ display: "inline-flex", gap: 6, alignItems: "center", padding: "5px 10px" }}>
                  {c.label} (<code>{c.slug}</code>)
                  {settings.eventCategories.length > 1 && (
                    <button
                      type="button"
                      style={{ border: "none", background: "none", cursor: "pointer", padding: 0, fontWeight: 700 }}
                      onClick={() =>
                        void saveSettingsPatch(
                          { eventCategories: settings.eventCategories.filter((x) => x.slug !== c.slug) },
                          "Category removed.",
                        )
                      }
                    >
                      &times;
                    </button>
                  )}
                </span>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input className="input" style={{ maxWidth: 160 }} placeholder="slug (e.g. yoga)" value={newCatSlug} onChange={(e) => setNewCatSlug(e.target.value)} />
              <input className="input" style={{ maxWidth: 200 }} placeholder="Label (e.g. Yoga)" value={newCatLabel} onChange={(e) => setNewCatLabel(e.target.value)} />
              <button
                type="button"
                className="btn btn-outline"
                disabled={isBusy("settings:cat:add")}
                onClick={() => {
                  const slug = newCatSlug.trim().toLowerCase();
                  const label = newCatLabel.trim();
                  if (!slug || !label) return;
                  void saveSettingsPatch(
                    { eventCategories: [...settings.eventCategories, { slug, label }] },
                    "Category added.",
                    "settings:cat:add",
                  );
                  setNewCatSlug("");
                  setNewCatLabel("");
                }}
              >
                {isBusy("settings:cat:add") ? (<><BusySpinner /> Adding...</>) : "Add Category"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <div>
              <h3 style={{ margin: 0 }}>Custom Member Profile Fields</h3>
              <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                First Name, Last Name, Email, Phone, and Gender are built-in. Add any extra text or dropdown fields your club wants collected on Join &amp; Member Profile (up to 30).
              </div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span className="muted" style={{ fontSize: 12, fontWeight: 600 }}>Quick-add presets:</span>
              {[
                {
                  label: "+ Mailing Address",
                  key: "preset:address",
                  fields: [
                    { key: "address1", label: "Street Address", type: "text" as const, placeholder: "123 Main St" },
                    { key: "address2", label: "Apt / Suite", type: "text" as const, placeholder: "Optional" },
                    { key: "city", label: "City", type: "text" as const },
                    { key: "state", label: "State / Province", type: "text" as const },
                    { key: "zip", label: "Postal / ZIP Code", type: "text" as const },
                    { key: "country", label: "Country", type: "text" as const, placeholder: "United States" },
                  ],
                },
                {
                  label: "+ Structured Emergency Contact",
                  key: "preset:emergency",
                  fields: [
                    { key: "emergencyContactName", label: "Emergency Contact Name", type: "text" as const },
                    { key: "emergencyContactRelationship", label: "Emergency Contact Relationship", type: "text" as const, placeholder: "Spouse, Parent, Friend..." },
                    { key: "emergencyContactPhone", label: "Emergency Contact Phone", type: "tel" as const },
                    { key: "emergencyContactEmail", label: "Emergency Contact Email", type: "email" as const },
                  ],
                },
                {
                  label: "+ Nickname",
                  key: "preset:nickname",
                  fields: [{ key: "nickname", label: "Preferred Name / Nickname", type: "text" as const, placeholder: "Optional" }],
                },
                {
                  label: "+ Shirt / Kit Size",
                  key: "preset:shirtsize",
                  fields: [
                    {
                      key: "kitSize",
                      label: "Shirt / Kit Size",
                      type: "select" as const,
                      options: ["XS", "S", "M", "L", "XL", "XXL"],
                    },
                  ],
                },
              ].map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  disabled={isBusy(`settings:${preset.key}`)}
                  onClick={() => {
                    const existingKeys = new Set(settings.customProfileFields.map((x) => x.key));
                    const toAdd = preset.fields.filter((pf) => !existingKeys.has(pf.key));
                    if (toAdd.length === 0) {
                      setStatusMsg("All fields in that preset are already added.");
                      return;
                    }
                    void saveSettingsPatch(
                      { customProfileFields: [...settings.customProfileFields, ...toAdd].slice(0, 30) },
                      `Added ${toAdd.length} field(s).`,
                      `settings:${preset.key}`,
                    );
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            {settings.customProfileFields.map((f) => (
              <div key={f.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid #f1f5f9", flexWrap: "wrap" }}>
                <div>
                  <strong>{f.label}</strong> <code className="muted">({f.key})</code>
                  {f.type && f.type !== "text" && (
                    <span className="badge badge-slate" style={{ marginLeft: 6 }}>{f.type}</span>
                  )}
                  {f.required && (
                    <span className="badge badge-amber" style={{ marginLeft: 6 }}>Required</span>
                  )}
                  {f.type === "select" && f.options && f.options.length > 0 && (
                    <div className="muted" style={{ fontSize: 12 }}>Options: {f.options.join(", ")}</div>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  disabled={isBusy(`settings:field:rm:${f.key}`)}
                  onClick={() =>
                    void saveSettingsPatch(
                      { customProfileFields: settings.customProfileFields.filter((x) => x.key !== f.key) },
                      "Profile field removed.",
                      `settings:field:rm:${f.key}`,
                    )
                  }
                >
                  {isBusy(`settings:field:rm:${f.key}`) ? (<><BusySpinner /> Removing...</>) : "Remove"}
                </button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input className="input" style={{ maxWidth: 140 }} placeholder="key (e.g. shirtSize)" value={newFieldKey} onChange={(e) => setNewFieldKey(e.target.value)} />
              <input className="input" style={{ maxWidth: 165 }} placeholder="Label (e.g. Shirt Size)" value={newFieldLabel} onChange={(e) => setNewFieldLabel(e.target.value)} />
              <select
                className="select"
                style={{ width: "auto" }}
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value as "text" | "select" | "tel" | "email" | "date")}
              >
                <option value="text">Text</option>
                <option value="select">Dropdown</option>
                <option value="tel">Phone</option>
                <option value="email">Email</option>
                <option value="date">Date</option>
              </select>
              {newFieldType === "select" ? (
                <input
                  className="input"
                  style={{ maxWidth: 220 }}
                  placeholder="Options (comma-separated: S, M, L, XL)"
                  value={newFieldOptions}
                  onChange={(e) => setNewFieldOptions(e.target.value)}
                />
              ) : (
                <input className="input" style={{ maxWidth: 165 }} placeholder="Placeholder" value={newFieldPlaceholder} onChange={(e) => setNewFieldPlaceholder(e.target.value)} />
              )}
              <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 13, cursor: "pointer" }}>
                <input type="checkbox" checked={newFieldRequired} onChange={(e) => setNewFieldRequired(e.target.checked)} />
                Required
              </label>
              <button
                type="button"
                className="btn btn-outline"
                disabled={isBusy("settings:field:add")}
                onClick={() => {
                  const key = newFieldKey.trim();
                  const label = newFieldLabel.trim();
                  if (!key || !label) return;
                  const parsedOptions =
                    newFieldType === "select"
                      ? newFieldOptions
                          .split(",")
                          .map((o) => o.trim())
                          .filter(Boolean)
                      : undefined;
                  void saveSettingsPatch(
                    {
                      customProfileFields: [
                        ...settings.customProfileFields,
                        {
                          key,
                          label,
                          type: newFieldType,
                          ...(parsedOptions && parsedOptions.length > 0 ? { options: parsedOptions } : {}),
                          ...(newFieldType !== "select" && newFieldPlaceholder.trim()
                            ? { placeholder: newFieldPlaceholder.trim() }
                            : {}),
                          ...(newFieldRequired ? { required: true } : {}),
                        },
                      ],
                    },
                    "Profile field added.",
                    "settings:field:add",
                  );
                  setNewFieldKey("");
                  setNewFieldLabel("");
                  setNewFieldType("text");
                  setNewFieldOptions("");
                  setNewFieldPlaceholder("");
                  setNewFieldRequired(false);
                }}
              >
                {isBusy("settings:field:add") ? (<><BusySpinner /> Adding...</>) : "Add Field"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <h3 style={{ margin: 0 }}>Contact Form Recipients (Departments)</h3>
            <div className="muted" style={{ fontSize: 13 }}>
              When configured, <code>&lt;cr-contact&gt;</code> shows a department dropdown and routes messages server-side without exposing board emails publicly.
            </div>
            {settings.contactRecipients.map((r) => (
              <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid #f1f5f9" }}>
                <div><strong>{r.label}</strong> &rarr; <code>{r.email}</code></div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  disabled={isBusy(`settings:recip:rm:${r.id}`)}
                  onClick={() =>
                    void saveSettingsPatch(
                      { contactRecipients: settings.contactRecipients.filter((x) => x.id !== r.id) },
                      "Contact recipient removed.",
                      `settings:recip:rm:${r.id}`,
                    )
                  }
                >
                  {isBusy(`settings:recip:rm:${r.id}`) ? (<><BusySpinner /> Removing...</>) : "Remove"}
                </button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input className="input" style={{ maxWidth: 200 }} placeholder="Label (e.g. Swim Director)" value={newRecipLabel} onChange={(e) => setNewRecipLabel(e.target.value)} />
              <input className="input" style={{ maxWidth: 240 }} type="email" placeholder="swim@yourclub.org" value={newRecipEmail} onChange={(e) => setNewRecipEmail(e.target.value)} />
              <button
                type="button"
                className="btn btn-outline"
                disabled={isBusy("settings:recip:add")}
                onClick={() => {
                  const label = newRecipLabel.trim();
                  const email = newRecipEmail.trim().toLowerCase();
                  if (!label || !email) return;
                  const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || `dept-${Date.now()}`;
                  void saveSettingsPatch(
                    { contactRecipients: [...settings.contactRecipients, { id, label, email }] },
                    "Contact recipient added.",
                    "settings:recip:add",
                  );
                  setNewRecipLabel("");
                  setNewRecipEmail("");
                }}
              >
                {isBusy("settings:recip:add") ? (<><BusySpinner /> Adding...</>) : "Add Recipient"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <h3 style={{ margin: 0 }}>Members Area Community Buttons (Slack &amp; Strava)</h3>
            <div className="muted" style={{ fontSize: 13 }}>
              Show quick-join buttons for your club&rsquo;s Slack workspace and Strava club inside the Members Area (<code>&lt;cr-member-profile&gt;</code>). Links are only shown to signed-in active members, coaches, and admins — never exposed publicly.
            </div>
            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, display: "grid", gap: 8 }}>
                <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, cursor: "pointer" }}>
                  <div>
                    <strong>Show &ldquo;Join Club Slack&rdquo; button in Members Area</strong>
                    <div className="muted" style={{ fontSize: 12 }}>
                      In Slack, click your workspace name &rarr; <strong>Invite people</strong> &rarr; <strong>Copy invite link</strong>.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    style={{ width: 20, height: 20 }}
                    checked={settings.memberCommunityLinks.slackEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        memberCommunityLinks: {
                          ...settings.memberCommunityLinks,
                          slackEnabled: e.target.checked,
                        },
                      })
                    }
                  />
                </label>
                <input
                  className="input"
                  type="url"
                  placeholder="https://join.slack.com/t/your-club/shared_invite/..."
                  value={settings.memberCommunityLinks.slackInviteUrl}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      memberCommunityLinks: {
                        ...settings.memberCommunityLinks,
                        slackInviteUrl: e.target.value,
                      },
                    })
                  }
                />
              </div>

              <div style={{ padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, display: "grid", gap: 8 }}>
                <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, cursor: "pointer" }}>
                  <div>
                    <strong>Show &ldquo;Join Club on Strava&rdquo; button in Members Area</strong>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Paste your club&rsquo;s Strava page URL (for example, <code>https://www.strava.com/clubs/YourClub</code>).
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    style={{ width: 20, height: 20 }}
                    checked={settings.memberCommunityLinks.stravaEnabled}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        memberCommunityLinks: {
                          ...settings.memberCommunityLinks,
                          stravaEnabled: e.target.checked,
                        },
                      })
                    }
                  />
                </label>
                <input
                  className="input"
                  type="url"
                  placeholder="https://www.strava.com/clubs/yourclub"
                  value={settings.memberCommunityLinks.stravaClubUrl}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      memberCommunityLinks: {
                        ...settings.memberCommunityLinks,
                        stravaClubUrl: e.target.value,
                      },
                    })
                  }
                />
              </div>
            </div>
            <div>
              <button
                type="button"
                className="btn"
                disabled={isBusy("settings:community")}
                onClick={() => {
                  const links = settings.memberCommunityLinks;
                  const slackUrl = links.slackInviteUrl.trim();
                  const stravaUrl = links.stravaClubUrl.trim();
                  if (slackUrl && !slackUrl.startsWith("https://")) {
                    setError("Slack invite URL must start with https://");
                    return;
                  }
                  if (stravaUrl && !stravaUrl.startsWith("https://")) {
                    setError("Strava club URL must start with https://");
                    return;
                  }
                  if (links.slackEnabled && !slackUrl) {
                    setError("Enter a Slack invite URL before enabling the Slack button.");
                    return;
                  }
                  if (links.stravaEnabled && !stravaUrl) {
                    setError("Enter a Strava club URL before enabling the Strava button.");
                    return;
                  }
                  void saveSettingsPatch(
                    {
                      memberCommunityLinks: {
                        slackEnabled: links.slackEnabled,
                        slackInviteUrl: slackUrl,
                        stravaEnabled: links.stravaEnabled,
                        stravaClubUrl: stravaUrl,
                      },
                    },
                    "Members Area community buttons saved.",
                    "settings:community",
                  );
                }}
              >
                {isBusy("settings:community") ? (<><BusySpinner /> Saving...</>) : "Save Community Buttons"}
              </button>
            </div>
          </div>

          <div className="card grid">
            <h3 style={{ margin: 0 }}>Slack Workout Posting (Free Plan Compatible)</h3>
            <div className="muted" style={{ fontSize: 13 }}>
              Add Slack Incoming Webhooks so coaches can post session workouts directly to Slack from <code>/coach</code>. Leave categories unchecked to use a webhook as the default fallback channel, or pick specific categories (e.g., <code>run</code> &rarr; <code>#track</code>). Webhook URLs are stored server-side and never exposed publicly.
            </div>
            <details style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 14px", fontSize: 13 }}>
              <summary style={{ cursor: "pointer", fontWeight: 700, color: "#0f172a" }}>
                How to get a Free Slack Webhook URL (takes ~60 seconds)
              </summary>
              <ol style={{ margin: "10px 0 4px", paddingLeft: 20, lineHeight: 1.6, color: "#334155" }}>
                <li>
                  Open{" "}
                  <a href="https://api.slack.com/apps" target="_blank" rel="noopener noreferrer" style={{ color: "#0284c7", fontWeight: 600 }}>
                    api.slack.com/apps
                  </a>{" "}
                  &rarr; click <strong>Create New App</strong> &rarr; <strong>From scratch</strong>.
                </li>
                <li>
                  Name it (e.g. <code>ClubRoster</code>), select your club&rsquo;s Slack workspace, and click <strong>Create App</strong>.
                  <span className="muted"> (Works on the Free Slack plan — uses only 1 of your 10 app slots, even if you add webhooks for multiple channels.)</span>
                </li>
                <li>
                  In the left sidebar, click <strong>Incoming Webhooks</strong> and toggle <strong>Activate Incoming Webhooks</strong> to <strong>On</strong>.
                </li>
                <li>
                  Click <strong>Add New Webhook to Workspace</strong>, pick your channel (e.g. <code>#track</code>), click <strong>Allow</strong>, then copy the <code>https://hooks.slack.com/services/...</code> URL and paste it below.
                </li>
                <li>
                  Click <strong>Add Slack Webhook</strong>, then tap <strong>Send Test</strong> to confirm it posts to your channel. Repeat step 4 if you want separate webhooks for other channels like <code>#zwift</code> or <code>#swim</code>.
                </li>
              </ol>
            </details>
            {settings.slackWebhooks.map((w) => (
              <div key={w.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: "1px solid #f1f5f9", flexWrap: "wrap" }}>
                <div>
                  <strong>{w.label}</strong>{" "}
                  <span className="muted" style={{ fontSize: 12 }}>
                    ({w.categories.length > 0 ? w.categories.join(", ") : "Default — all categories"})
                  </span>
                  <div className="muted" style={{ fontSize: 12 }}>
                    <code>{w.webhookUrl.slice(0, 38)}…</code>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "4px 10px", fontSize: 12 }}
                    disabled={isBusy(`slack:test:${w.id}`)}
                    onClick={() => void handleTestSlack(w.id)}
                  >
                    {isBusy(`slack:test:${w.id}`) ? (<><BusySpinner /> Testing...</>) : "Send Test"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "4px 10px", fontSize: 12 }}
                    disabled={isBusy(`settings:slack:rm:${w.id}`)}
                    onClick={() =>
                      void saveSettingsPatch(
                        { slackWebhooks: settings.slackWebhooks.filter((x) => x.id !== w.id) },
                        "Slack webhook removed.",
                        `settings:slack:rm:${w.id}`,
                      )
                    }
                  >
                    {isBusy(`settings:slack:rm:${w.id}`) ? (<><BusySpinner /> Removing...</>) : "Remove"}
                  </button>
                </div>
              </div>
            ))}
            <div className="grid" style={{ gap: 8 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <input
                  className="input"
                  style={{ maxWidth: 210 }}
                  placeholder="Channel label (e.g. #track)"
                  value={newSlackLabel}
                  onChange={(e) => setNewSlackLabel(e.target.value)}
                />
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 240 }}
                  type="url"
                  placeholder="https://hooks.slack.com/services/T.../B.../..."
                  value={newSlackUrl}
                  onChange={(e) => setNewSlackUrl(e.target.value)}
                />
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", fontSize: 13 }}>
                <span className="muted">Route categories (optional):</span>
                {settings.eventCategories.map((c) => (
                  <label key={c.slug} style={{ display: "inline-flex", gap: 4, alignItems: "center", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={newSlackCats.includes(c.slug)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setNewSlackCats([...newSlackCats, c.slug]);
                        } else {
                          setNewSlackCats(newSlackCats.filter((x) => x !== c.slug));
                        }
                      }}
                    />
                    {c.label}
                  </label>
                ))}
              </div>
              <div>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={isBusy("settings:slack:add")}
                  onClick={() => {
                    const label = newSlackLabel.trim();
                    const webhookUrl = newSlackUrl.trim();
                    if (!label || !webhookUrl) return;
                    if (
                      !webhookUrl.startsWith("https://hooks.slack.com/") &&
                      !webhookUrl.startsWith("https://hooks.slack-gov.com/")
                    ) {
                      setError("Webhook URL must start with https://hooks.slack.com/");
                      return;
                    }
                    const id =
                      label
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, "-")
                        .replace(/^-|-$/g, "")
                        .slice(0, 32) || `slack-${Date.now()}`;
                    const uniqueId = settings.slackWebhooks.some((x) => x.id === id)
                      ? `${id.slice(0, 26)}-${Date.now().toString(36).slice(-4)}`
                      : id;
                    void saveSettingsPatch(
                      {
                        slackWebhooks: [
                          ...settings.slackWebhooks,
                          { id: uniqueId, label, webhookUrl, categories: newSlackCats },
                        ],
                      },
                      `Slack webhook "${label}" added.`,
                      "settings:slack:add",
                    );
                    setNewSlackLabel("");
                    setNewSlackUrl("");
                    setNewSlackCats([]);
                  }}
                >
                  {isBusy("settings:slack:add") ? (<><BusySpinner /> Adding...</>) : "Add Slack Webhook"}
                </button>
              </div>
            </div>
          </div>
            </div>
          )}
        </div>
      )}

      {editingMember && (
        <div
          className="modal-bg"
          onClick={(e) => e.target === e.currentTarget && !savingMemberEdit && setEditingMember(null)}
        >
          <div className="modal-panel" style={{ maxWidth: 560 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Edit Member: {editingMember.firstName} {editingMember.lastName}</h3>
              <button
                type="button"
                className="btn btn-outline"
                disabled={savingMemberEdit}
                onClick={() => setEditingMember(null)}
              >
                Close
              </button>
            </div>
            {editMemberError && (
              <div className="alert-err" style={{ marginBottom: 12 }}>{editMemberError}</div>
            )}
            <form className="grid" onSubmit={(e) => void handleSaveMemberEdit(e)}>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>First Name</label>
                  <input
                    className="input"
                    value={editFirstName}
                    onChange={(e) => setEditFirstName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Last Name</label>
                  <input
                    className="input"
                    value={editLastName}
                    onChange={(e) => setEditLastName(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Email</label>
                  <input
                    className="input"
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Phone</label>
                  <input
                    className="input"
                    type="tel"
                    placeholder="Optional"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Gender</label>
                  <select
                    className="select"
                    value={editGender}
                    onChange={(e) => setEditGender(e.target.value)}
                  >
                    <option value="">Not specified</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="non_binary">Non-Binary</option>
                    <option value="prefer_not_to_say">Prefer not to say</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Last Sign-In</label>
                  <div className="muted" style={{ fontSize: 13, padding: "9px 10px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8 }}>
                    {editingMember.lastLoginAt
                      ? new Date(editingMember.lastLoginAt).toLocaleString()
                      : "Never signed in"}
                  </div>
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Access Level</label>
                  <select
                    className="select"
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as "member" | "coach" | "admin")}
                  >
                    <option value="member">Member</option>
                    <option value="coach">Coach</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Membership Status</label>
                  <select
                    className="select"
                    value={editStatus}
                    onChange={(e) =>
                      setEditStatus(e.target.value as "active" | "pending" | "expired" | "canceled")
                    }
                  >
                    <option value="active">Active</option>
                    <option value="pending">Pending</option>
                    <option value="expired">Expired</option>
                    <option value="canceled">Canceled</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Membership Tier</label>
                  <select
                    className="select"
                    value={editMemberTypeSlug}
                    onChange={(e) => setEditMemberTypeSlug(e.target.value)}
                  >
                    <option value="">None</option>
                    {memberTypes.map((mt) => (
                      <option key={mt.id} value={mt.slug}>{mt.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Start Date</label>
                  <input
                    className="input"
                    type="date"
                    value={editStartsAt}
                    onChange={(e) => setEditStartsAt(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Expires On</label>
                  <input
                    className="input"
                    type="date"
                    value={editExpiresAt}
                    onChange={(e) => setEditExpiresAt(e.target.value)}
                  />
                </div>
              </div>

              {clubRoles.length > 0 && (
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 6 }}>
                    Email Aliases &amp; Groups
                  </label>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 13 }}>
                    {clubRoles.map((cr) => {
                      const checked = editClubRoleSlugs.includes(cr.slug);
                      return (
                        <label
                          key={cr.id}
                          style={{ display: "inline-flex", alignItems: "center", gap: 5, cursor: "pointer" }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setEditClubRoleSlugs([...editClubRoleSlugs, cr.slug]);
                              } else {
                                setEditClubRoleSlugs(editClubRoleSlugs.filter((s) => s !== cr.slug));
                              }
                            }}
                          />
                          {cr.title}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {Object.keys(editCustomFields).length > 0 && (
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 6 }}>
                    Profile Fields
                  </label>
                  <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))" }}>
                    {Object.entries(editCustomFields).map(([key, val]) => {
                      const def = settings.customProfileFields.find((f) => f.key === key);
                      return (
                        <div key={key}>
                          <label style={{ fontSize: 12, color: "var(--muted)", display: "block", marginBottom: 2 }}>
                            {def?.label ?? key}
                          </label>
                          {def?.type === "select" && def.options && def.options.length > 0 ? (
                            <select
                              className="select"
                              value={val}
                              onChange={(e) =>
                                setEditCustomFields({ ...editCustomFields, [key]: e.target.value })
                              }
                            >
                              <option value="">Select...</option>
                              {def.options.map((opt) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              className="input"
                              type={def?.type === "tel" || def?.type === "email" || def?.type === "date" ? def.type : "text"}
                              placeholder={def?.placeholder ?? ""}
                              value={val}
                              onChange={(e) =>
                                setEditCustomFields({ ...editCustomFields, [key]: e.target.value })
                              }
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", gap: 18, flexWrap: "wrap", fontSize: 13 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={editDirectoryOptIn}
                    onChange={(e) => setEditDirectoryOptIn(e.target.checked)}
                  />
                  Show in member directory
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={editEmailBounced}
                    onChange={(e) => setEditEmailBounced(e.target.checked)}
                  />
                  Email bounced (skip announcements)
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={editEmailUnsubscribed}
                    onChange={(e) => setEditEmailUnsubscribed(e.target.checked)}
                  />
                  Unsubscribed from club emails
                </label>
              </div>

              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={savingMemberEdit}
                  onClick={() => setEditingMember(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn" disabled={savingMemberEdit}>
                  {savingMemberEdit ? (<><BusySpinner /> Saving...</>) : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editingEvent && (
        <div
          className="modal-bg"
          onClick={(e) => e.target === e.currentTarget && !savingEventEdit && setEditingEvent(null)}
        >
          <div className="modal-panel" style={{ maxWidth: 580 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Edit Event: {editingEvent.title}</h3>
              <button
                type="button"
                className="btn btn-outline"
                disabled={savingEventEdit}
                onClick={() => setEditingEvent(null)}
              >
                Close
              </button>
            </div>
            {editEventError && (
              <div className="alert-err" style={{ marginBottom: 12 }}>{editEventError}</div>
            )}
            <div className="grid">
              {editingEvent.seriesId && (
                <div style={{ padding: "10px 12px", border: "1px solid #bae6fd", background: "#f0f9ff", borderRadius: 10, display: "grid", gap: 6 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#0369a1" }}>
                    Recurring Event Series — Apply changes to:
                  </div>
                  <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13 }}>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                      <input
                        type="radio"
                        name="editEvScope"
                        checked={editEvScope === "single"}
                        onChange={() => setEditEvScope("single")}
                      />
                      This event only
                    </label>
                    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                      <input
                        type="radio"
                        name="editEvScope"
                        checked={editEvScope === "series"}
                        onChange={() => setEditEvScope("series")}
                      />
                      This &amp; all future events in series
                    </label>
                  </div>
                  {editEvScope === "series" && (
                    <div className="muted" style={{ fontSize: 12 }}>
                      Any start/end time change will shift all future occurrences by the same offset and duration.
                    </div>
                  )}
                </div>
              )}
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "2fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Event Title</label>
                  <input
                    className="input"
                    value={editEvTitle}
                    onChange={(e) => setEditEvTitle(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Category</label>
                  <select
                    className="select"
                    value={editEvCategory}
                    onChange={(e) => setEditEvCategory(e.target.value)}
                  >
                    {settings.eventCategories.map((c) => (
                      <option key={c.slug} value={c.slug}>{c.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Location</label>
                <input
                  className="input"
                  value={editEvLocation}
                  onChange={(e) => setEditEvLocation(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Starts</label>
                  <input
                    className="input"
                    type="datetime-local"
                    value={editEvStarts}
                    onChange={(e) => setEditEvStarts(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Ends</label>
                  <input
                    className="input"
                    type="datetime-local"
                    value={editEvEnds}
                    onChange={(e) => setEditEvEnds(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Capacity (blank = unlimited)</label>
                  <input
                    className="input"
                    type="number"
                    min={1}
                    placeholder="Unlimited"
                    value={editEvCap}
                    onChange={(e) => setEditEvCap(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Max Waitlist (0 = none)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    placeholder="0"
                    value={editEvMaxWaitlist}
                    onChange={(e) => setEditEvMaxWaitlist(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Price USD (0 = free)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    step="0.01"
                    value={editEvPrice}
                    onChange={(e) => setEditEvPrice(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Visibility</label>
                <select
                  className="select"
                  value={editEvVisibility}
                  onChange={(e) =>
                    setEditEvVisibility(
                      e.target.value as "public" | "details_members_only" | "members_only",
                    )
                  }
                >
                  <option value="public">Visible to everyone</option>
                  <option value="details_members_only">Visible to everyone, details to members only</option>
                  <option value="members_only">Visible to members only</option>
                </select>
              </div>

              <div style={{ padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, background: "#f8fafc", display: "grid", gap: 10 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={editEvAllowMemberGuests}
                    onChange={(e) => setEditEvAllowMemberGuests(e.target.checked)}
                  />
                  Allow signed-in members to bring guests (+1)
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={!editEvMembershipRequired}
                    onChange={(e) => setEditEvMembershipRequired(!e.target.checked)}
                  />
                  Allow non-member guests to self-register &amp; sign a waiver
                </label>
                {(editEvAllowMemberGuests || !editEvMembershipRequired) && (
                  <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr" }}>
                    <div>
                      <label style={{ fontWeight: 700, fontSize: 12, display: "block", marginBottom: 4 }}>
                        Guest Price USD (blank = same as member)
                      </label>
                      <input
                        className="input"
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder={editEvPrice || "0"}
                        value={editEvGuestPrice}
                        onChange={(e) => setEditEvGuestPrice(e.target.value)}
                      />
                    </div>
                    {editEvAllowMemberGuests && (
                      <div>
                        <label style={{ fontWeight: 700, fontSize: 12, display: "block", marginBottom: 4 }}>
                          Max Guests per Member
                        </label>
                        <input
                          className="input"
                          type="number"
                          min={1}
                          max={20}
                          placeholder="Unlimited"
                          value={editEvMaxGuests}
                          onChange={(e) => setEditEvMaxGuests(e.target.value)}
                        />
                      </div>
                    )}
                  </div>
                )}
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={editEvRequireWaiver}
                    onChange={(e) => setEditEvRequireWaiver(e.target.checked)}
                  />
                  Require all attendees (including club members) to sign an event-specific waiver
                </label>
                {(!editEvMembershipRequired || editEvRequireWaiver) && (
                  <div className="grid" style={{ gap: 8 }}>
                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <label className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }}>
                        {editEvWaiverFileName ? "Replace Waiver File" : "Upload Waiver (PDF or TXT)"}
                        <input
                          type="file"
                          accept=".pdf,.txt,.md,application/pdf,text/plain"
                          style={{ display: "none" }}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (!file) return;
                            void readEventWaiverFile(file).then((res) => {
                              if (res.kind === "error") {
                                setEditEventError(res.message);
                              } else if (res.kind === "pdf") {
                                setEditEvWaiverFileName(res.fileName);
                                setEditEvWaiverFileData(res.base64);
                                setEditEvWaiverFileUrl(null);
                                setEditEventError("");
                              } else {
                                setEditEvWaiverText(res.text);
                                setEditEventError("");
                              }
                            });
                          }}
                        />
                      </label>
                      {editEvWaiverFileName && (
                        <span className="badge badge-blue" style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 8px" }}>
                          {editEvWaiverFileUrl ? (
                            <a href={editEvWaiverFileUrl} target="_blank" rel="noreferrer" style={{ color: "inherit" }}>
                              {editEvWaiverFileName}
                            </a>
                          ) : (
                            editEvWaiverFileName
                          )}
                          <button
                            type="button"
                            aria-label="Remove waiver PDF"
                            style={{ border: "none", background: "none", cursor: "pointer", padding: 0, fontWeight: 700, color: "inherit" }}
                            onClick={() => {
                              setEditEvWaiverFileName(null);
                              setEditEvWaiverFileUrl(null);
                              setEditEvWaiverFileData(null);
                            }}
                          >
                            &times;
                          </button>
                        </span>
                      )}
                    </div>
                    <textarea
                      className="textarea"
                      rows={3}
                      placeholder="Optional event-specific waiver text (falls back to club default waiver if blank)"
                      value={editEvWaiverText}
                      onChange={(e) => setEditEvWaiverText(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div style={{ padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, background: "#f8fafc", display: "grid", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 13 }}>Multi-Activity Options (e.g. Race vs. Volunteer)</strong>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "4px 10px", fontSize: 12 }}
                    onClick={() =>
                      setEditEvActivities([
                        ...editEvActivities,
                        {
                          id: "",
                          name: "",
                          description: "",
                          priceDollars: "0",
                          guestPriceDollars: "",
                          capacity: "",
                          startsAt: "",
                          endsAt: "",
                          membershipMode: "inherit",
                        },
                      ])
                    }
                  >
                    + Add Activity
                  </button>
                </div>
                {editEvActivities.length > 0 && (
                  <>
                    <label style={{ display: "inline-flex", gap: 8, alignItems: "center", fontSize: 12, cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={editEvAllowMultiActivities}
                        onChange={(e) => setEditEvAllowMultiActivities(e.target.checked)}
                      />
                      Allow signing up for multiple activities
                    </label>
                    <div className="grid" style={{ gap: 8 }}>
                      {editEvActivities.map((act, idx) => (
                        <div key={idx} style={{ padding: 8, borderRadius: 8, background: "#fff", border: "1px solid #e2e8f0", display: "grid", gap: 6 }}>
                          <div style={{ display: "grid", gap: 6, gridTemplateColumns: "2fr 1fr 1fr 1fr auto" }}>
                            <input
                              className="input"
                              placeholder="Activity name"
                              value={act.name}
                              onChange={(e) => {
                                const next = [...editEvActivities];
                                next[idx] = { ...next[idx], name: e.target.value };
                                setEditEvActivities(next);
                              }}
                            />
                            <input
                              className="input"
                              type="number"
                              min={0}
                              step="0.01"
                              placeholder="Member $"
                              value={act.priceDollars}
                              onChange={(e) => {
                                const next = [...editEvActivities];
                                next[idx] = { ...next[idx], priceDollars: e.target.value };
                                setEditEvActivities(next);
                              }}
                            />
                            <input
                              className="input"
                              type="number"
                              min={0}
                              step="0.01"
                              placeholder="Guest $"
                              value={act.guestPriceDollars}
                              onChange={(e) => {
                                const next = [...editEvActivities];
                                next[idx] = { ...next[idx], guestPriceDollars: e.target.value };
                                setEditEvActivities(next);
                              }}
                            />
                            <input
                              className="input"
                              type="number"
                              min={1}
                              placeholder="Cap"
                              value={act.capacity}
                              onChange={(e) => {
                                const next = [...editEvActivities];
                                next[idx] = { ...next[idx], capacity: e.target.value };
                                setEditEvActivities(next);
                              }}
                            />
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "3px 8px", fontSize: 12, color: "#b91c1c" }}
                              onClick={() => setEditEvActivities(editEvActivities.filter((_, i) => i !== idx))}
                            >
                              &times;
                            </button>
                          </div>
                          <div style={{ display: "grid", gap: 6, gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))" }}>
                            <input
                              className="input"
                              type="datetime-local"
                              aria-label="Activity start time"
                              title="Optional activity start time"
                              value={act.startsAt}
                              onChange={(e) => {
                                const next = [...editEvActivities];
                                next[idx] = { ...next[idx], startsAt: e.target.value };
                                setEditEvActivities(next);
                              }}
                            />
                            <input
                              className="input"
                              type="datetime-local"
                              aria-label="Activity end time"
                              title="Optional activity end time"
                              value={act.endsAt}
                              onChange={(e) => {
                                const next = [...editEvActivities];
                                next[idx] = { ...next[idx], endsAt: e.target.value };
                                setEditEvActivities(next);
                              }}
                            />
                            <select
                              className="select"
                              aria-label="Activity access requirement"
                              value={act.membershipMode}
                              onChange={(e) => {
                                const next = [...editEvActivities];
                                next[idx] = {
                                  ...next[idx],
                                  membershipMode: e.target.value as ActivityDraft["membershipMode"],
                                };
                                setEditEvActivities(next);
                              }}
                            >
                              <option value="inherit">Access: Inherit</option>
                              <option value="members_only">Members only</option>
                              <option value="guests_allowed">Open to guests</option>
                            </select>
                          </div>
                          <input
                            className="input"
                            placeholder="Optional note / shift details"
                            value={act.description}
                            onChange={(e) => {
                              const next = [...editEvActivities];
                              next[idx] = { ...next[idx], description: e.target.value };
                              setEditEvActivities(next);
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <div style={{ padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, background: "#f8fafc", display: "grid", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 13 }}>Event Photos &amp; Maps</strong>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "4px 10px", fontSize: 12 }}
                    onClick={() => setMediaPickerTarget("edit_event")}
                  >
                    + Add / Upload Image
                  </button>
                </div>
                {editEvImages.length > 0 && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {editEvImages.map((img, idx) => (
                      <div
                        key={`${img.url}-${idx}`}
                        style={{
                          width: 126,
                          border: "1px solid #e2e8f0",
                          borderRadius: 8,
                          overflow: "hidden",
                          background: "#fff",
                        }}
                      >
                        <img
                          src={img.url}
                          alt={img.alt || "Event image"}
                          style={{ width: "100%", height: 74, objectFit: "cover", display: "block" }}
                        />
                        <div style={{ padding: 5, display: "flex", justifyContent: "space-between", gap: 4 }}>
                          <div style={{ display: "flex", gap: 3 }}>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "2px 5px", fontSize: 11 }}
                              disabled={idx === 0}
                              onClick={() => {
                                const next = [...editEvImages];
                                [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                setEditEvImages(next);
                              }}
                            >
                              &larr;
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: "2px 5px", fontSize: 11 }}
                              disabled={idx === editEvImages.length - 1}
                              onClick={() => {
                                const next = [...editEvImages];
                                [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
                                setEditEvImages(next);
                              }}
                            >
                              &rarr;
                            </button>
                          </div>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "2px 5px", fontSize: 11, color: "#b91c1c" }}
                            onClick={() => setEditEvImages(editEvImages.filter((_, i) => i !== idx))}
                          >
                            &times;
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Description</label>
                <textarea
                  className="textarea"
                  rows={2}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                />
              </div>
              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Workout Notes</label>
                <textarea
                  className="textarea"
                  rows={4}
                  placeholder="Warmup, Main Set, Cooldown..."
                  value={editWorkoutNotes}
                  onChange={(e) => setEditWorkoutNotes(e.target.value)}
                />
              </div>
              {settings.slackWebhooks.length > 0 && (
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>
                    Automated Slack Reminder (requires Cron Trigger)
                  </label>
                  <select
                    className="select"
                    value={editEvSlackAutoHours}
                    onChange={(e) => setEditEvSlackAutoHours(e.target.value)}
                  >
                    <option value="">Manual only</option>
                    <option value="12">Auto-post 12 hours before start</option>
                    <option value="24">Auto-post 24 hours before start</option>
                    <option value="48">Auto-post 48 hours before start</option>
                  </select>
                </div>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={savingEventEdit}
                  onClick={() => setEditingEvent(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={settings.slackWebhooks.length > 0 ? "btn btn-outline" : "btn"}
                  disabled={savingEventEdit}
                  onClick={() => void handleSaveEventEdit(false)}
                >
                  {savingEventEdit ? (<><BusySpinner /> Saving...</>) : "Save Changes"}
                </button>
                {settings.slackWebhooks.length > 0 && (
                  <>
                    {settings.slackWebhooks.length > 1 && (
                      <select
                        className="select"
                        style={{ width: "auto" }}
                        value={editSlackTargetId}
                        onChange={(e) => setEditSlackTargetId(e.target.value)}
                      >
                        <option value="">Auto channel (by category)</option>
                        {settings.slackWebhooks.map((w) => (
                          <option key={w.id} value={w.id}>{w.label}</option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      className="btn"
                      disabled={savingEventEdit}
                      onClick={() => void handleSaveEventEdit(true)}
                    >
                      {savingEventEdit ? (
                        <><BusySpinner /> Posting...</>
                      ) : editingEvent.slackPostedAt ? (
                        "Save & Re-post to Slack"
                      ) : (
                        "Save & Post to Slack"
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {editingTier && (
        <div
          className="modal-bg"
          onClick={(e) => e.target === e.currentTarget && !savingTierEdit && setEditingTier(null)}
        >
          <div className="modal-panel" style={{ maxWidth: 540 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Edit Membership Tier: {editingTier.name}</h3>
              <button
                type="button"
                className="btn btn-outline"
                disabled={savingTierEdit}
                onClick={() => setEditingTier(null)}
              >
                Close
              </button>
            </div>
            {editTierError && (
              <div className="alert-err" style={{ marginBottom: 12 }}>{editTierError}</div>
            )}
            <form className="grid" onSubmit={(e) => void handleSaveTierEdit(e)}>
              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "2fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Tier Name</label>
                  <input
                    className="input"
                    value={editMtName}
                    onChange={(e) => setEditMtName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Slug (read-only)</label>
                  <input className="input" value={editingTier.slug} disabled />
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Price (USD)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    step="0.01"
                    value={editMtPrice}
                    onChange={(e) => setEditMtPrice(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Billing Interval</label>
                  <select
                    className="select"
                    value={editMtInterval}
                    onChange={(e) => setEditMtInterval(e.target.value as "year" | "month" | "one_time")}
                  >
                    <option value="year">Annual (1 year)</option>
                    <option value="month">Monthly</option>
                    <option value="one_time">One-Time / Seasonal</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Stripe Price ID</label>
                  <input
                    className="input"
                    placeholder="Optional"
                    value={editMtStripePriceId}
                    onChange={(e) => setEditMtStripePriceId(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: "grid", gap: 10, gridTemplateColumns: "1fr 1fr 1fr" }}>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Sale Starts</label>
                  <input
                    className="input"
                    type="date"
                    value={editMtAvailFrom}
                    onChange={(e) => setEditMtAvailFrom(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Sale Ends</label>
                  <input
                    className="input"
                    type="date"
                    value={editMtAvailUntil}
                    onChange={(e) => setEditMtAvailUntil(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Fixed Expiry</label>
                  <input
                    className="input"
                    type="date"
                    value={editMtFixedExp}
                    onChange={(e) => setEditMtFixedExp(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>Description</label>
                <input
                  className="input"
                  placeholder="Shown on the Join page"
                  value={editMtDesc}
                  onChange={(e) => setEditMtDesc(e.target.value)}
                />
              </div>

              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={editMtActive}
                  onChange={(e) => setEditMtActive(e.target.checked)}
                />
                Active (visible on the public Join page)
              </label>

              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={savingTierEdit}
                  onClick={() => setEditingTier(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn" disabled={savingTierEdit}>
                  {savingTierEdit ? (<><BusySpinner /> Saving...</>) : "Save Tier"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {eventActionModal && (
        <div
          className="modal-bg"
          onClick={(e) => e.target === e.currentTarget && !evActionBusy && setEventActionModal(null)}
        >
          <div className="modal" style={{ maxWidth: 500 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  {eventActionModal.mode === "cancel" ? "Cancel Event" : "Delete Event from Calendar"}
                </h3>
                <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                  {eventActionModal.event.title} &middot;{" "}
                  {new Date(eventActionModal.event.startsAt).toLocaleString()}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                disabled={evActionBusy}
                onClick={() => setEventActionModal(null)}
                style={{ border: "none", background: "none", fontSize: 22, lineHeight: 1, cursor: "pointer", color: "#64748b" }}
              >
                &times;
              </button>
            </div>

            <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
              {eventActionModal.mode === "cancel"
                ? "The event will remain visible on the club calendar marked as CANCELED so members see the update. You can restore it later if needed."
                : "This permanently removes the event from the calendar and deletes its registrations (past payment transactions are preserved for accounting)."}
            </div>

            {evActionError && (
              <div className="alert-err" style={{ marginBottom: 12 }}>{evActionError}</div>
            )}

            <form className="grid" onSubmit={(e) => void handleConfirmEventAction(e)}>
              {eventActionModal.event.seriesId && (
                <div style={{ padding: "10px 12px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0", display: "grid", gap: 6 }}>
                  <label style={{ fontWeight: 700, fontSize: 12 }}>Recurring Series Scope</label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="evActionScope"
                      checked={evActionScope === "single"}
                      onChange={() => setEvActionScope("single")}
                    />
                    Only this session
                  </label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="evActionScope"
                      checked={evActionScope === "series"}
                      onChange={() => setEvActionScope("series")}
                    />
                    This &amp; all future sessions in this series
                  </label>
                </div>
              )}

              <div>
                <label style={{ fontWeight: 700, fontSize: 13, display: "block", marginBottom: 4 }}>
                  Cancellation Reason (optional — shown on calendar &amp; notifications)
                </label>
                <input
                  className="input"
                  placeholder="e.g. Pool closed for lightning, coach sick, weather..."
                  value={evActionReason}
                  onChange={(e) => setEvActionReason(e.target.value)}
                />
              </div>

              <div style={{ display: "grid", gap: 8, padding: "10px 12px", background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 8 }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={evActionNotifyEmail}
                    onChange={(e) => setEvActionNotifyEmail(e.target.checked)}
                  />
                  Email all registered attendees ({eventActionModal.event.confirmedCount} confirmed)
                </label>
                {settings.slackWebhooks.length > 0 && (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={evActionNotifySlack}
                      onChange={(e) => setEvActionNotifySlack(e.target.checked)}
                    />
                    Post cancellation notice to Slack
                  </label>
                )}
                {(eventActionModal.event.priceCents > 0 || (eventActionModal.event.guestPriceCents ?? 0) > 0) && (
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, color: "#065f46", cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={evActionRefundPaid}
                      onChange={(e) => setEvActionRefundPaid(e.target.checked)}
                    />
                    Automatically refund all paid attendees via Stripe
                  </label>
                )}
              </div>

              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={evActionBusy}
                  onClick={() => setEventActionModal(null)}
                >
                  Keep Event
                </button>
                <button
                  type="submit"
                  className="btn"
                  style={{ background: "#dc2626" }}
                  disabled={evActionBusy}
                >
                  {evActionBusy ? (
                    <><BusySpinner /> Working...</>
                  ) : eventActionModal.mode === "cancel" ? (
                    "Cancel Event"
                  ) : (
                    "Delete Permanently"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <MediaPickerModal
        open={mediaPickerTarget !== null}
        defaultTag={mediaPickerTarget === "email" ? "emails" : "events"}
        title={
          mediaPickerTarget === "email"
            ? "Insert Image into Email"
            : "Attach Image to Event"
        }
        alreadySelectedIds={
          mediaPickerTarget === "create_event"
            ? new Set(evImages.map((i) => i.mediaId).filter((x): x is string => Boolean(x)))
            : mediaPickerTarget === "edit_event"
              ? new Set(editEvImages.map((i) => i.mediaId).filter((x): x is string => Boolean(x)))
              : undefined
        }
        onClose={() => setMediaPickerTarget(null)}
        onSelect={(asset: MediaAssetItem) => {
          if (mediaPickerTarget === "create_event") {
            setEvImages((prev) =>
              prev.some((i) => i.mediaId === asset.id || i.url === asset.url)
                ? prev
                : [...prev, { mediaId: asset.id, url: asset.url, alt: asset.alt || asset.fileName }],
            );
          } else if (mediaPickerTarget === "edit_event") {
            setEditEvImages((prev) =>
              prev.some((i) => i.mediaId === asset.id || i.url === asset.url)
                ? prev
                : [...prev, { mediaId: asset.id, url: asset.url, alt: asset.alt || asset.fileName }],
            );
          } else if (mediaPickerTarget === "email") {
            const fullUrl = `${window.location.origin}${asset.url}`;
            insertEmailSnippet("\n![", `](${fullUrl})\n`, asset.alt || "Club photo");
          }
          setMediaPickerTarget(null);
        }}
      />
    </div>
  );
}
