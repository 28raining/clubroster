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

export function AdminView() {
  const [tab, setTab] = useState<"members" | "events" | "comms" | "money" | "apikeys" | "settings">("members");
  const [counts, setCounts] = useState<Record<string, number>>({ active: 0, pending: 0, expired: 0 });
  const [members, setMembers] = useState<AdminMember[]>([]);
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [lists, setLists] = useState<Array<{ slug: string; name: string }>>([]);
  const [enableCoachCheckin, setEnableCoachCheckin] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");

  // Quick Add Member state
  const [mEmail, setMEmail] = useState("");
  const [mFirst, setMFirst] = useState("");
  const [mLast, setMLast] = useState("");
  const [mRole, setMRole] = useState("member");
  const [mStatus, setMStatus] = useState("active");

  // Create Event state
  const [evTitle, setEvTitle] = useState("");
  const [evCategory, setEvCategory] = useState("swim");
  const [evLocation, setEvLocation] = useState("Civic Aquatics Center");
  const [evStarts, setEvStarts] = useState("");
  const [evEnds, setEvEnds] = useState("");
  const [evCap, setEvCap] = useState("24");
  const [evPrice, setEvPrice] = useState("0");
  const [evDesc, setEvDesc] = useState("");

  // Announcement composer state
  const [annSubject, setAnnSubject] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annAudience, setAnnAudience] = useState("all_active");
  const [annListSlug, setAnnListSlug] = useState("general");

  // API key creation state
  const [newKeyName, setNewKeyName] = useState("");
  const [createdKeySecret, setCreatedKeySecret] = useState("");

  const loadAll = async () => {
    try {
      const [mData, eData, aData, tData, kData, lData, sData] = await Promise.all([
        apiFetch<{ counts: Record<string, number>; members: AdminMember[] }>("/api/v1/admin/members"),
        apiFetch<{ events: SessionEvent[] }>("/api/v1/events"),
        apiFetch<{ announcements: AnnouncementRecord[] }>("/api/v1/comms/announcements"),
        apiFetch<{ transactions: TransactionRecord[] }>("/api/v1/admin/transactions"),
        apiFetch<{ apiKeys: ApiKeyRecord[] }>("/api/v1/auth/api-keys"),
        apiFetch<{ lists: Array<{ slug: string; name: string }> }>("/api/v1/comms/lists"),
        apiFetch<{ settings: { enableCoachCheckin: boolean } }>("/api/v1/settings"),
      ]);
      setCounts(mData.counts);
      setMembers(mData.members);
      setEvents(eData.events);
      setAnnouncements(aData.announcements);
      setTransactions(tData.transactions);
      setApiKeys(kData.apiKeys);
      setLists(lData.lists);
      setEnableCoachCheckin(sData.settings.enableCoachCheckin);
      setError("");
    } catch (err) {
      setError((err as Error).message);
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
      await apiFetch("/api/v1/events", {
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
        }),
      });
      setEvTitle("");
      setEvDesc("");
      setStatusMsg("Session created.");
      await loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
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

  const handleToggleCoachCheckin = async (next: boolean) => {
    try {
      const res = await apiFetch<{ settings: { enableCoachCheckin: boolean } }>("/api/v1/admin/settings", {
        method: "PATCH",
        body: JSON.stringify({ enableCoachCheckin: next }),
      });
      setEnableCoachCheckin(res.settings.enableCoachCheckin);
      setStatusMsg(
        res.settings.enableCoachCheckin
          ? "Coach check-in buttons enabled on Coach Deck."
          : "Coach check-in buttons disabled on Coach Deck.",
      );
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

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
            ["money", "Money"],
            ["apikeys", "API Keys (LLM / Scripts)"],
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
                <option value="swim">Swim</option>
                <option value="bike">Bike</option>
                <option value="run">Run</option>
                <option value="clinic">Clinic</option>
                <option value="social">Social</option>
              </select>
              <input className="input" placeholder="Location" value={evLocation} onChange={(e) => setEvLocation(e.target.value)} required />
              <input className="input" type="datetime-local" value={evStarts} onChange={(e) => setEvStarts(e.target.value)} required />
              <input className="input" type="datetime-local" value={evEnds} onChange={(e) => setEvEnds(e.target.value)} required />
              <input className="input" type="number" placeholder="Capacity" value={evCap} onChange={(e) => setEvCap(e.target.value)} />
              <input className="input" type="number" step="0.01" placeholder="Price USD (0 = free)" value={evPrice} onChange={(e) => setEvPrice(e.target.value)} />
            </div>
            <textarea className="textarea" rows={2} placeholder="Session details / workout notes..." value={evDesc} onChange={(e) => setEvDesc(e.target.value)} />
            <div><button type="submit" className="btn">Create Session</button></div>
          </form>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Session</th>
                  <th>When</th>
                  <th>Price</th>
                  <th>Roster</th>
                  <th>Coach Deck</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <td><strong>{ev.title}</strong><div className="muted" style={{ fontSize: 12 }}>{ev.location}</div></td>
                    <td>{new Date(ev.startsAt).toLocaleString()}</td>
                    <td>{ev.priceCents === 0 ? "Free" : `$${(ev.priceCents / 100).toFixed(2)}`}</td>
                    <td>{ev.confirmedCount}{ev.capacity ? ` / ${ev.capacity}` : ""}</td>
                    <td>
                      <a href={`/coach?eventId=${ev.id}`} className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }}>
                        Open Roster
                      </a>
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

      {tab === "money" && (
        <div className="card table-wrap">
          <h3 style={{ marginTop: 0 }}>Stripe &amp; Session Transactions</h3>
          <table>
            <thead>
              <tr>
                <th>Date</th>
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
                  <td>{tx.userEmail ?? "—"}</td>
                  <td>{tx.description}</td>
                  <td>${(tx.amountCents / 100).toFixed(2)}</td>
                  <td><span className={`badge ${tx.status === "succeeded" ? "badge-green" : "badge-amber"}`}>{tx.status}</span></td>
                </tr>
              ))}
              {transactions.length === 0 && (
                <tr><td colSpan={5} className="muted">No transactions recorded yet.</td></tr>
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
        <div className="card grid" style={{ maxWidth: 640 }}>
          <h3 style={{ margin: 0 }}>Site Settings</h3>
          <label
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 16,
              padding: "14px 16px",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              cursor: "pointer",
            }}
          >
            <div>
              <strong>Enable Coach Deck Check-In</strong>
              <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
                Show check-in buttons and checked-in counts on <code>/coach</code>. When turned off, coaches can still view rosters and add walk-up athletes mid-session.
              </div>
            </div>
            <input
              type="checkbox"
              checked={enableCoachCheckin}
              style={{ width: 20, height: 20, flexShrink: 0 }}
              onChange={(e) => void handleToggleCoachCheckin(e.target.checked)}
            />
          </label>
        </div>
      )}
    </div>
  );
}
