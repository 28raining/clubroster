import { useEffect, useState } from "react";
import { apiFetch, type SessionEvent } from "../api";

interface AdminMember {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  membershipStatus: string | null;
  expiresAt: string | null;
  emailBounced: boolean;
}

interface MemberTypeRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  priceCents: number;
  billingInterval: "year" | "month" | "one_time";
  fixedExpiresAt: string | null;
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
  bodyHtml: string;
  audienceType: string;
  recipientCount: number;
  sentAt: string | null;
}

interface TransactionRecord {
  id: string;
  type: string;
  amountCents: number;
  status: string;
  description: string;
  userEmail: string | null;
  createdAt: string;
}

interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface FullClubSettings {
  enableCoachCheckin: boolean;
  eventCategories: Array<{ slug: string; label: string; color?: string }>;
  waiverVersion: string;
  waiverText: string;
  customProfileFields: Array<{ key: string; label: string; placeholder?: string; required?: boolean }>;
  contactRecipients: Array<{ id: string; label: string; email: string }>;
  donationsEnabled: boolean;
  donationSuggestedAmountsCents: number[];
  donationNote: string;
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
  donationsEnabled: true,
  donationSuggestedAmountsCents: [2500, 5000, 10000, 25000],
  donationNote: "Thank you for supporting our community club.",
};

export function AdminView() {
  const [tab, setTab] = useState<
    "members" | "events" | "comms" | "tiers" | "money" | "apikeys" | "settings"
  >("members");
  const [initialLoading, setInitialLoading] = useState(true);
  const [counts, setCounts] = useState<Record<string, number>>({ active: 0, pending: 0, expired: 0 });
  const [members, setMembers] = useState<AdminMember[]>([]);
  const [memberTypes, setMemberTypes] = useState<MemberTypeRecord[]>([]);
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [lists, setLists] = useState<MailingListRecord[]>([]);
  const [settings, setSettings] = useState<FullClubSettings>(DEFAULT_ADMIN_SETTINGS);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  // Quick Add Member state
  const [mEmail, setMEmail] = useState("");
  const [mFirst, setMFirst] = useState("");
  const [mLast, setMLast] = useState("");
  const [mRole, setMRole] = useState("member");
  const [mStatus, setMStatus] = useState("active");

  // Create Event state (with optional recurrence)
  const [evTitle, setEvTitle] = useState("");
  const [evCategory, setEvCategory] = useState("swim");
  const [evLocation, setEvLocation] = useState("Civic Aquatics Center");
  const [evStarts, setEvStarts] = useState("");
  const [evEnds, setEvEnds] = useState("");
  const [evCap, setEvCap] = useState("24");
  const [evPrice, setEvPrice] = useState("0");
  const [evDesc, setEvDesc] = useState("");
  const [evRepeat, setEvRepeat] = useState<"none" | "weekly" | "biweekly" | "monthly">("none");
  const [evRepeatCount, setEvRepeatCount] = useState("4");

  // Membership Tier form state
  const [mtSlug, setMtSlug] = useState("");
  const [mtName, setMtName] = useState("");
  const [mtPrice, setMtPrice] = useState("95");
  const [mtInterval, setMtInterval] = useState<"year" | "month" | "one_time">("year");
  const [mtFixedExp, setMtFixedExp] = useState("");
  const [mtDesc, setMtDesc] = useState("");

  // Mailing List form state
  const [mlSlug, setMlSlug] = useState("");
  const [mlName, setMlName] = useState("");
  const [mlDesc, setMlDesc] = useState("");
  const [mlDefaultSub, setMlDefaultSub] = useState(true);

  // Announcement composer state
  const [annSubject, setAnnSubject] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annAudience, setAnnAudience] = useState("all_active");
  const [annListSlug, setAnnListSlug] = useState("general");

  // API key creation state
  const [newKeyName, setNewKeyName] = useState("");
  const [createdKeySecret, setCreatedKeySecret] = useState("");

  // Settings form helpers (adding new category, custom field, contact recipient)
  const [newCatSlug, setNewCatSlug] = useState("");
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newFieldKey, setNewFieldKey] = useState("");
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldPlaceholder, setNewFieldPlaceholder] = useState("");
  const [newRecipLabel, setNewRecipLabel] = useState("");
  const [newRecipEmail, setNewRecipEmail] = useState("");
  const [donationAmountsText, setDonationAmountsText] = useState("25, 50, 100, 250");

  const loadAll = async () => {
    try {
      const [mData, mtData, eData, aData, tData, kData, lData, sData] = await Promise.all([
        apiFetch<{ counts: Record<string, number>; members: AdminMember[] }>("/api/v1/admin/members"),
        apiFetch<{ memberTypes: MemberTypeRecord[] }>("/api/v1/admin/member-types"),
        apiFetch<{ events: SessionEvent[] }>("/api/v1/events"),
        apiFetch<{ announcements: AnnouncementRecord[] }>("/api/v1/comms/announcements"),
        apiFetch<{ transactions: TransactionRecord[] }>("/api/v1/admin/transactions"),
        apiFetch<{ apiKeys: ApiKeyRecord[] }>("/api/v1/auth/api-keys"),
        apiFetch<{ lists: MailingListRecord[] }>("/api/v1/comms/lists"),
        apiFetch<{ settings: FullClubSettings }>("/api/v1/admin/settings"),
      ]);
      setCounts(mData.counts);
      setMembers(mData.members);
      setMemberTypes(mtData.memberTypes);
      setEvents(eData.events);
      setAnnouncements(aData.announcements);
      setTransactions(tData.transactions);
      setApiKeys(kData.apiKeys);
      setLists(lData.lists);
      if (lData.lists.length > 0 && !lData.lists.some((l) => l.slug === annListSlug)) {
        setAnnListSlug(lData.lists[0].slug);
      }
      setSettings(sData.settings);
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
  };

  const toggleMemberStatus = async (m: AdminMember) => {
    const next = m.membershipStatus === "active" ? "expired" : "active";
    await apiFetch(`/api/v1/admin/members/${m.id}`, {
      method: "PATCH",
      body: JSON.stringify({ status: next }),
    });
    await loadAll();
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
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
          priceCents: Math.round(Number(evPrice || 0) * 100),
          membershipRequired: true,
          description: evDesc,
          ...(recurrence ? { recurrence } : {}),
        }),
      });
      setEvTitle("");
      setEvDesc("");
      setEvRepeat("none");
      setStatusMsg(
        res.events && res.events.length > 1
          ? `Created recurring series (${res.events.length} sessions).`
          : "Session created.",
      );
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCancelEvent = async (ev: SessionEvent, scope: "single" | "series") => {
    const qs = scope === "series" ? "?scope=series" : "";
    try {
      const res = await apiFetch<{ canceledCount?: number }>(`/api/v1/events/${ev.id}${qs}`, {
        method: "DELETE",
      });
      setStatusMsg(
        scope === "series"
          ? `Canceled ${res.canceledCount ?? 1} upcoming sessions in series.`
          : `Canceled "${ev.title}".`,
      );
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateMemberType = async (e: React.FormEvent) => {
    e.preventDefault();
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
          active: true,
        }),
      });
      setMtSlug("");
      setMtName("");
      setMtDesc("");
      setMtFixedExp("");
      setStatusMsg("Membership tier created.");
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleMemberTypeActive = async (mt: MemberTypeRecord) => {
    await apiFetch(`/api/v1/admin/member-types/${mt.id}`, {
      method: "PATCH",
      body: JSON.stringify({ active: !mt.active }),
    });
    await loadAll();
  };

  const handleCreateMailingList = async (e: React.FormEvent) => {
    e.preventDefault();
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
  };

  const handleDeleteMailingList = async (id: string) => {
    await apiFetch(`/api/v1/admin/mailing-lists/${id}`, { method: "DELETE" });
    setStatusMsg("Mailing list removed.");
    await loadAll();
  };

  const handleSendAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/v1/comms/announcements", {
        method: "POST",
        body: JSON.stringify({
          subject: annSubject,
          bodyMarkdown: annBody,
          audienceType: annAudience,
          mailingListSlug: annAudience === "mailing_list" ? annListSlug : undefined,
          isPublicArchive: true,
          sendNow: true,
        }),
      });
      setAnnSubject("");
      setAnnBody("");
      setStatusMsg("Full-body announcement queued for delivery!");
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ apiKey: string }>("/api/v1/auth/api-keys", {
        method: "POST",
        body: JSON.stringify({ name: newKeyName }),
      });
      setCreatedKeySecret(res.apiKey);
      setNewKeyName("");
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const saveSettingsPatch = async (patch: Partial<FullClubSettings>, successMessage: string) => {
    try {
      const res = await apiFetch<{ settings: FullClubSettings }>("/api/v1/admin/settings", {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setSettings(res.settings);
      setStatusMsg(successMessage);
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (initialLoading) {
    return (
      <div className="container">
        <div className="card" style={{ padding: 28, textAlign: "center" }}>
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>Loading Club Admin Panel...</div>
          <div className="muted">Fetching live member counts, upcoming sessions, and club settings.</div>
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
        <div className="stat-card">
          <div className="stat-num" style={{ color: "#059669" }}>{counts.active ?? 0}</div>
          <div className="stat-label">Active Members</div>
        </div>
        <div className="stat-card">
          <div className="stat-num" style={{ color: "#7c3aed" }}>{counts.pending ?? 0}</div>
          <div className="stat-label">Pending</div>
        </div>
        <div className="stat-card">
          <div className="stat-num" style={{ color: "#475569" }}>{counts.expired ?? 0}</div>
          <div className="stat-label">Expired</div>
        </div>
        <div className="stat-card">
          <div className="stat-num" style={{ color: "#0284c7" }}>{events.length}</div>
          <div className="stat-label">Upcoming Sessions</div>
        </div>
      </div>

      {error && <div className="alert-err" style={{ marginBottom: 12 }}>{error}</div>}
      {statusMsg && <div className="alert-ok" style={{ marginBottom: 12 }}>{statusMsg}</div>}

      <div className="tabs">
        {(
          [
            ["members", "People"],
            ["events", "Sessions & Calendar"],
            ["comms", "Full-Body Announcements"],
            ["tiers", "Tiers & Lists"],
            ["money", "Money"],
            ["apikeys", "API Keys"],
            ["settings", "Site Settings"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`tab ${tab === id ? "active" : ""}`}
            onClick={() => {
              setTab(id);
              setStatusMsg("");
            }}
          >
            {label}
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
              <button type="submit" className="btn">Save Member</button>
            </div>
          </form>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td><strong>{m.firstName} {m.lastName}</strong></td>
                    <td>
                      {m.email}
                      {m.emailBounced && <span className="badge badge-red" style={{ marginLeft: 6 }}>Bounced</span>}
                    </td>
                    <td><span className="badge badge-blue">{m.role}</span></td>
                    <td>
                      <span className={`badge ${m.membershipStatus === "active" ? "badge-green" : "badge-slate"}`}>
                        {m.membershipStatus ?? "pending"}
                      </span>
                    </td>
                    <td>
                      <button type="button" className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }} onClick={() => void toggleMemberStatus(m)}>
                        Toggle Active
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "events" && (
        <div className="grid">
          <form className="card grid" onSubmit={(e) => void handleCreateEvent(e)}>
            <h3 style={{ margin: 0 }}>Create Membership-Gated Session</h3>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))" }}>
              <input className="input" placeholder="Session title" value={evTitle} onChange={(e) => setEvTitle(e.target.value)} required />
              <select className="select" value={evCategory} onChange={(e) => setEvCategory(e.target.value)}>
                {settings.eventCategories.map((c) => (
                  <option key={c.slug} value={c.slug}>{c.label}</option>
                ))}
              </select>
              <input className="input" placeholder="Location" value={evLocation} onChange={(e) => setEvLocation(e.target.value)} required />
              <input className="input" type="datetime-local" value={evStarts} onChange={(e) => setEvStarts(e.target.value)} required />
              <input className="input" type="datetime-local" value={evEnds} onChange={(e) => setEvEnds(e.target.value)} required />
              <input className="input" type="number" placeholder="Capacity" value={evCap} onChange={(e) => setEvCap(e.target.value)} />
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
            <textarea className="textarea" rows={2} placeholder="Session details / workout notes..." value={evDesc} onChange={(e) => setEvDesc(e.target.value)} />
            <div><button type="submit" className="btn">{evRepeat === "none" ? "Create Session" : `Create ${evRepeatCount} Recurring Sessions`}</button></div>
          </form>

          <div className="card table-wrap">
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
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td>
                      <strong>{ev.title}</strong>
                      {ev.seriesId && <span className="badge badge-blue" style={{ marginLeft: 6 }}>Series</span>}
                      <div className="muted" style={{ fontSize: 12 }}>{ev.location}</div>
                    </td>
                    <td><span className="badge badge-slate">{ev.category}</span></td>
                    <td>{new Date(ev.startsAt).toLocaleString()}</td>
                    <td>{ev.priceCents === 0 ? "Free" : `$${(ev.priceCents / 100).toFixed(2)}`}</td>
                    <td>{ev.confirmedCount}{ev.capacity ? ` / ${ev.capacity}` : ""}</td>
                    <td>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <a href={`/coach?eventId=${ev.id}`} className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }}>
                          Roster
                        </a>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: "5px 10px", fontSize: 12 }}
                          onClick={() => void handleCancelEvent(ev, "single")}
                        >
                          Cancel
                        </button>
                        {ev.seriesId && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: "5px 10px", fontSize: 12, color: "#b91c1c" }}
                            onClick={() => void handleCancelEvent(ev, "series")}
                          >
                            Cancel Series
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "comms" && (
        <div className="grid">
          <form className="card grid" onSubmit={(e) => void handleSendAnnouncement(e)}>
            <h3 style={{ margin: 0 }}>Send Full-Body Announcement Email</h3>
            <div className="muted">
              Members receive the <strong>entire message body</strong> directly inside their email — no link-out required.
            </div>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))" }}>
              <input className="input" placeholder="Email subject line" value={annSubject} onChange={(e) => setAnnSubject(e.target.value)} required />
              <select className="select" value={annAudience} onChange={(e) => setAnnAudience(e.target.value)}>
                <option value="all_active">All Active Members</option>
                <option value="mailing_list">Specific Mailing List</option>
                <option value="expired">Expired Members (Renewal Campaign)</option>
              </select>
              {annAudience === "mailing_list" && (
                <select className="select" value={annListSlug} onChange={(e) => setAnnListSlug(e.target.value)}>
                  {lists.map((l) => (
                    <option key={l.slug} value={l.slug}>{l.name}</option>
                  ))}
                </select>
              )}
            </div>
            <textarea
              className="textarea"
              rows={7}
              placeholder="Write your announcement in Markdown (**bold**, bullet lists, links)..."
              value={annBody}
              onChange={(e) => setAnnBody(e.target.value)}
              required
            />
            <div><button type="submit" className="btn">Send Full-Body Email Now</button></div>
          </form>

          <div className="card">
            <h3 style={{ marginTop: 0 }}>Recent Sent Announcements</h3>
            <div className="grid">
              {announcements.map((a) => (
                <div key={a.id} style={{ padding: 12, border: "1px solid #e2e8f0", borderRadius: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <strong>{a.subject}</strong>
                    <span className="badge badge-green">{a.recipientCount} delivered</span>
                  </div>
                  <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
                    Audience: {a.audienceType} &middot; {a.sentAt ? new Date(a.sentAt).toLocaleString() : "Queued"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "tiers" && (
        <div className="grid">
          <form className="card grid" onSubmit={(e) => void handleCreateMemberType(e)}>
            <h3 style={{ margin: 0 }}>Membership Tiers</h3>
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))" }}>
              <input className="input" placeholder="Slug (e.g. trial-month)" value={mtSlug} onChange={(e) => setMtSlug(e.target.value)} required />
              <input className="input" placeholder="Tier Name" value={mtName} onChange={(e) => setMtName(e.target.value)} required />
              <input className="input" type="number" step="0.01" placeholder="Price USD (0 = free)" value={mtPrice} onChange={(e) => setMtPrice(e.target.value)} required />
              <select className="select" value={mtInterval} onChange={(e) => setMtInterval(e.target.value as "year" | "month" | "one_time")}>
                <option value="year">Per Year</option>
                <option value="month">Per Month</option>
                <option value="one_time">One-Time</option>
              </select>
              <input className="input" type="date" title="Optional fixed expiration date (for calendar-year or seasonal tiers)" value={mtFixedExp} onChange={(e) => setMtFixedExp(e.target.value)} />
            </div>
            <input className="input" placeholder="Short description shown on the Join page" value={mtDesc} onChange={(e) => setMtDesc(e.target.value)} />
            <div><button type="submit" className="btn">Add Membership Tier</button></div>
          </form>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Slug</th>
                  <th>Price / Interval</th>
                  <th>Fixed Expiry</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {memberTypes.map((mt) => (
                  <tr key={mt.id}>
                    <td><strong>{mt.name}</strong><div className="muted" style={{ fontSize: 12 }}>{mt.description}</div></td>
                    <td><code>{mt.slug}</code></td>
                    <td>{mt.priceCents === 0 ? "Free" : `$${(mt.priceCents / 100).toFixed(2)}`} / {mt.billingInterval}</td>
                    <td>{mt.fixedExpiresAt ? new Date(mt.fixedExpiresAt).toLocaleDateString() : "Rolling"}</td>
                    <td><span className={`badge ${mt.active ? "badge-green" : "badge-slate"}`}>{mt.active ? "Active" : "Hidden"}</span></td>
                    <td>
                      <button type="button" className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }} onClick={() => void toggleMemberTypeActive(mt)}>
                        {mt.active ? "Hide" : "Activate"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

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
            <div><button type="submit" className="btn">Add Mailing List</button></div>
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
                      <button type="button" className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }} onClick={() => void handleDeleteMailingList(l.id)}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "money" && (
        <div className="card table-wrap">
          <h3 style={{ marginTop: 0 }}>Stripe, Session &amp; Donation Transactions</h3>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Member</th>
                <th>Description</th>
                <th>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((tx) => (
                <tr key={tx.id}>
                  <td>{new Date(tx.createdAt).toLocaleDateString()}</td>
                  <td><span className="badge badge-slate">{tx.type}</span></td>
                  <td>{tx.userEmail ?? "—"}</td>
                  <td>{tx.description}</td>
                  <td>${(tx.amountCents / 100).toFixed(2)}</td>
                  <td><span className={`badge ${tx.status === "succeeded" ? "badge-green" : "badge-amber"}`}>{tx.status}</span></td>
                </tr>
              ))}
              {transactions.length === 0 && (
                <tr><td colSpan={6} className="muted">No transactions recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "apikeys" && (
        <div className="grid">
          <form className="card" onSubmit={(e) => void handleCreateApiKey(e)}>
            <h3 style={{ marginTop: 0 }}>Admin API Keys</h3>
            <p className="muted" style={{ marginTop: 0 }}>
              Use an Admin API key with an LLM or script (e.g., migrating an exported member CSV into <code>POST /api/v1/admin/members</code>).
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <input
                className="input"
                style={{ maxWidth: 320 }}
                placeholder="Key name (e.g., Member Migration Script)"
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                required
              />
              <button type="submit" className="btn">Generate API Key</button>
            </div>
            {createdKeySecret && (
              <div className="alert-ok" style={{ marginTop: 12 }}>
                <strong>Copy this key now (shown once):</strong>{" "}
                <code style={{ wordBreak: "break-all" }}>{createdKeySecret}</code>
              </div>
            )}
          </form>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Prefix</th>
                  <th>Last Used</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {apiKeys.map((k) => (
                  <tr key={k.id}>
                    <td><strong>{k.name}</strong></td>
                    <td><code>{k.keyPrefix}...</code></td>
                    <td>{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}</td>
                    <td>
                      <span className={`badge ${k.revokedAt ? "badge-red" : "badge-green"}`}>
                        {k.revokedAt ? "Revoked" : "Active"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "settings" && (
        <div className="grid" style={{ maxWidth: 780 }}>
          <div className="card grid">
            <h3 style={{ margin: 0 }}>Coach Deck &amp; Donations</h3>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, cursor: "pointer" }}>
              <div>
                <strong>Enable Coach Deck Check-In</strong>
                <div className="muted" style={{ fontSize: 13 }}>Show check-in buttons on <code>/coach</code>.</div>
              </div>
              <input
                type="checkbox"
                checked={settings.enableCoachCheckin}
                style={{ width: 20, height: 20 }}
                onChange={(e) => void saveSettingsPatch({ enableCoachCheckin: e.target.checked }, "Coach check-in setting saved.")}
              />
            </label>
            <label style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "12px 14px", border: "1px solid #e2e8f0", borderRadius: 10, cursor: "pointer" }}>
              <div>
                <strong>Enable Nonprofit Donations Widget</strong>
                <div className="muted" style={{ fontSize: 13 }}>Allow donations via <code>&lt;cr-donate&gt;</code>.</div>
              </div>
              <input
                type="checkbox"
                checked={settings.donationsEnabled}
                style={{ width: 20, height: 20 }}
                onChange={(e) => void saveSettingsPatch({ donationsEnabled: e.target.checked }, "Donation setting saved.")}
              />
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
                  );
                }}
              >
                Save Donation Details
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
                onClick={() =>
                  void saveSettingsPatch(
                    { waiverVersion: settings.waiverVersion, waiverText: settings.waiverText },
                    "Waiver updated.",
                  )
                }
              >
                Save Waiver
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
                onClick={() => {
                  const slug = newCatSlug.trim().toLowerCase();
                  const label = newCatLabel.trim();
                  if (!slug || !label) return;
                  void saveSettingsPatch(
                    { eventCategories: [...settings.eventCategories, { slug, label }] },
                    "Category added.",
                  );
                  setNewCatSlug("");
                  setNewCatLabel("");
                }}
              >
                Add Category
              </button>
            </div>
          </div>

          <div className="card grid">
            <h3 style={{ margin: 0 }}>Custom Member Profile Fields</h3>
            {settings.customProfileFields.map((f) => (
              <div key={f.key} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: "1px solid #f1f5f9" }}>
                <div><strong>{f.label}</strong> <code className="muted">({f.key})</code></div>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "4px 10px", fontSize: 12 }}
                  onClick={() =>
                    void saveSettingsPatch(
                      { customProfileFields: settings.customProfileFields.filter((x) => x.key !== f.key) },
                      "Profile field removed.",
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input className="input" style={{ maxWidth: 150 }} placeholder="key (e.g. shirtSize)" value={newFieldKey} onChange={(e) => setNewFieldKey(e.target.value)} />
              <input className="input" style={{ maxWidth: 180 }} placeholder="Label (e.g. Shirt Size)" value={newFieldLabel} onChange={(e) => setNewFieldLabel(e.target.value)} />
              <input className="input" style={{ maxWidth: 180 }} placeholder="Placeholder" value={newFieldPlaceholder} onChange={(e) => setNewFieldPlaceholder(e.target.value)} />
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  const key = newFieldKey.trim();
                  const label = newFieldLabel.trim();
                  if (!key || !label) return;
                  void saveSettingsPatch(
                    {
                      customProfileFields: [
                        ...settings.customProfileFields,
                        { key, label, ...(newFieldPlaceholder.trim() ? { placeholder: newFieldPlaceholder.trim() } : {}) },
                      ],
                    },
                    "Profile field added.",
                  );
                  setNewFieldKey("");
                  setNewFieldLabel("");
                  setNewFieldPlaceholder("");
                }}
              >
                Add Field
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
                  onClick={() =>
                    void saveSettingsPatch(
                      { contactRecipients: settings.contactRecipients.filter((x) => x.id !== r.id) },
                      "Contact recipient removed.",
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input className="input" style={{ maxWidth: 200 }} placeholder="Label (e.g. Swim Director)" value={newRecipLabel} onChange={(e) => setNewRecipLabel(e.target.value)} />
              <input className="input" style={{ maxWidth: 240 }} type="email" placeholder="swim@yourclub.org" value={newRecipEmail} onChange={(e) => setNewRecipEmail(e.target.value)} />
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  const label = newRecipLabel.trim();
                  const email = newRecipEmail.trim().toLowerCase();
                  if (!label || !email) return;
                  const id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || `dept-${Date.now()}`;
                  void saveSettingsPatch(
                    { contactRecipients: [...settings.contactRecipients, { id, label, email }] },
                    "Contact recipient added.",
                  );
                  setNewRecipLabel("");
                  setNewRecipEmail("");
                }}
              >
                Add Recipient
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
