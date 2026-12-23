import { useEffect, useState } from "react";
import {
  apiFetch,
  type PublicSlackTarget,
  type RosterItem,
  type SearchMember,
  type SessionEvent,
} from "../api";

function formatMembershipBadge(status: string): string {
  if (status === "active") return "Active Member";
  if (status === "guest") return "Walk-Up Guest";
  if (status === "expired") return "Expired Member";
  return `Membership: ${status}`;
}

export function CoachView() {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [showPastEvents, setShowPastEvents] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string>("");
  const [roster, setRoster] = useState<RosterItem[]>([]);
  const [activityFilter, setActivityFilter] = useState<string>("all");
  const [slackTargets, setSlackTargets] = useState<PublicSlackTarget[]>([]);
  const [workoutDraft, setWorkoutDraft] = useState("");
  const [slackTargetId, setSlackTargetId] = useState("");
  const [savingWorkout, setSavingWorkout] = useState(false);
  const [workoutNotice, setWorkoutNotice] = useState("");
  const [enableCheckin, setEnableCheckin] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [walkupOpen, setWalkupOpen] = useState(false);
  const [walkupTab, setWalkupTab] = useState<"member" | "guest">("member");

  // Search existing members
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<SearchMember[]>([]);
  const [guestFirst, setGuestFirst] = useState("");
  const [guestLast, setGuestLast] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestWaiver, setGuestWaiver] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyCheckins, setBusyCheckins] = useState<Record<string, boolean>>({});

  const loadEvents = async (includePast = showPastEvents) => {
    setLoading(true);
    try {
      const urlEvent = new URLSearchParams(window.location.search).get("eventId");
      const query = includePast || urlEvent ? "?includePast=true" : "";
      const [eventsData, settingsData] = await Promise.all([
        apiFetch<{ events: SessionEvent[] }>(`/api/v1/events${query}`),
        apiFetch<{ settings: { enableCoachCheckin: boolean } }>("/api/v1/settings").catch(() => ({
          settings: { enableCoachCheckin: true },
        })),
      ]);
      const nowStart = new Date();
      nowStart.setHours(0, 0, 0, 0);
      const visibleList = includePast
        ? eventsData.events
        : eventsData.events.filter(
            (e) => new Date(e.endsAt).getTime() >= nowStart.getTime() || e.id === urlEvent,
          );
      setEvents(visibleList);
      setEnableCheckin(settingsData.settings.enableCoachCheckin);
      if (urlEvent && visibleList.some((e) => e.id === urlEvent)) {
        setSelectedEventId(urlEvent);
      } else if (!selectedEventId && visibleList.length > 0) {
        setSelectedEventId(visibleList[0].id);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const loadRoster = async (eventId: string) => {
    if (!eventId) return;
    try {
      const data = await apiFetch<{
        event: { workoutNotes?: string; slackPostedAt?: string | null };
        roster: RosterItem[];
        slackTargets?: PublicSlackTarget[];
      }>(`/api/v1/events/${eventId}/roster`);
      setRoster(data.roster);
      setWorkoutDraft(data.event.workoutNotes ?? "");
      setSlackTargets(data.slackTargets ?? []);
      setWorkoutNotice("");
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const saveWorkout = async (postToSlack: boolean) => {
    if (!selectedEventId) return;
    setSavingWorkout(true);
    setWorkoutNotice("");
    setError("");
    try {
      const res = await apiFetch<{
        ok: boolean;
        event: SessionEvent;
        slack?: { posted: boolean; channels: string[]; error?: string };
      }>(`/api/v1/events/${selectedEventId}`, {
        method: "PATCH",
        body: JSON.stringify({
          workoutNotes: workoutDraft,
          ...(postToSlack ? { postToSlack: true } : {}),
          ...(postToSlack && slackTargetId ? { slackTargetId } : {}),
        }),
      });
      setEvents((prev) =>
        prev.map((ev) =>
          ev.id === selectedEventId
            ? {
                ...ev,
                workoutNotes: res.event.workoutNotes ?? workoutDraft,
                slackPostedAt: res.event.slackPostedAt ?? ev.slackPostedAt,
              }
            : ev,
        ),
      );
      if (postToSlack) {
        if (res.slack?.posted) {
          setWorkoutNotice(
            `Workout saved and posted to Slack (${res.slack.channels.join(", ")}).`,
          );
        } else {
          setWorkoutNotice("Workout saved, but Slack delivery failed.");
          setError(res.slack?.error ?? "Slack webhook delivery failed.");
        }
      } else {
        setWorkoutNotice("Workout saved to session.");
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingWorkout(false);
    }
  };

  useEffect(() => {
    void loadEvents();
  }, []);

  useEffect(() => {
    if (selectedEventId) {
      setActivityFilter("all");
      void loadRoster(selectedEventId);
    }
  }, [selectedEventId]);

  useEffect(() => {
    if (!walkupOpen || walkupTab !== "member") return;
    const timer = setTimeout(() => {
      void apiFetch<{ members: SearchMember[] }>(
        `/api/v1/members/search?q=${encodeURIComponent(searchQ)}`,
      )
        .then((d) => setSearchResults(d.members))
        .catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, [walkupOpen, walkupTab, searchQ]);

  const toggleCheckIn = async (item: RosterItem) => {
    if (busyCheckins[item.registrationId]) return;
    setBusyCheckins((prev) => ({ ...prev, [item.registrationId]: true }));
    try {
      await apiFetch(`/api/v1/events/${selectedEventId}/roster/${item.registrationId}/checkin`, {
        method: "PATCH",
        body: JSON.stringify({ checkedIn: !item.checkedIn }),
      });
      await loadRoster(selectedEventId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyCheckins((prev) => {
        const next = { ...prev };
        delete next[item.registrationId];
        return next;
      });
    }
  };

  const addExistingMember = async (member: SearchMember) => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/events/${selectedEventId}/roster/walkup`, {
        method: "POST",
        body: JSON.stringify({ userId: member.id, compPayment: true }),
      });
      setWalkupOpen(false);
      setSearchQ("");
      await loadRoster(selectedEventId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const addWalkupGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/events/${selectedEventId}/roster/walkup`, {
        method: "POST",
        body: JSON.stringify({
          firstName: guestFirst,
          lastName: guestLast,
          ...(guestEmail.trim() ? { email: guestEmail.trim() } : {}),
          guestWaiverSigned: guestWaiver,
          compPayment: true,
        }),
      });
      setGuestFirst("");
      setGuestLast("");
      setGuestEmail("");
      setGuestWaiver(false);
      setWalkupOpen(false);
      await loadRoster(selectedEventId);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const selectedEvent = events.find((e) => e.id === selectedEventId);
  const checkedInCount = roster.filter((r) => r.checkedIn).length;
  const matchedSlackLabels = selectedEvent
    ? (() => {
        const catMatches = slackTargets.filter((t) => t.categories.includes(selectedEvent.category));
        if (catMatches.length > 0) return catMatches.map((t) => t.label);
        return slackTargets.filter((t) => t.categories.length === 0).map((t) => t.label);
      })()
    : [];

  return (
    <div className="container" style={{ maxWidth: 720 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 24 }}>Coach Poolside Deck</h1>
          <div className="muted">
            {enableCheckin
              ? "Tap athletes to check in, or add walk-ups mid-session."
              : "View registered athletes or add walk-ups mid-session."}
          </div>
        </div>
        <button
          type="button"
          className="btn btn-lg"
          disabled={!selectedEventId || Boolean(selectedEvent?.canceledAt)}
          onClick={() => setWalkupOpen(true)}
        >
          + Add Athlete
        </button>
      </div>

      {error && <div className="alert-err" style={{ marginBottom: 14 }}>{error}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
          <label style={{ fontWeight: 700, fontSize: 13 }}>
            Active Session
          </label>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, cursor: "pointer" }} className="muted">
            <input
              type="checkbox"
              checked={showPastEvents}
              onChange={(e) => {
                const next = e.target.checked;
                setShowPastEvents(next);
                void loadEvents(next);
              }}
            />
            Include past sessions
          </label>
        </div>
        {loading ? (
          <div className="grid" style={{ gap: 10 }}>
            <span className="skel" style={{ width: "100%", height: 40 }} />
            <span className="skel" style={{ width: "60%", height: 18 }} />
          </div>
        ) : (
          <select
            className="select"
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.canceledAt ? "[CANCELED] " : ""}{ev.title} — {new Date(ev.startsAt).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </option>
            ))}
          </select>
        )}
        {selectedEvent && (
          <>
            {selectedEvent.canceledAt && (
              <div className="alert-err" style={{ marginTop: 10, marginBottom: 0 }}>
                <strong>Session Canceled</strong>
                {selectedEvent.cancelReason ? ` — ${selectedEvent.cancelReason}` : ""}
              </div>
            )}
            <div style={{ display: "flex", gap: 14, marginTop: 10, flexWrap: "wrap", fontSize: 14 }}>
              <span><strong>Location:</strong> {selectedEvent.location}</span>
              <span><strong>Registered:</strong> {roster.length}</span>
              {enableCheckin && <span><strong>Checked In:</strong> {checkedInCount} / {roster.length}</span>}
              {selectedEvent.priceCents > 0 && (
                <span className="badge badge-amber">Paid: ${(selectedEvent.priceCents / 100).toFixed(0)}</span>
              )}
              {selectedEvent.allowMemberGuests && (
                <span className="badge badge-blue">
                  Guests: {(selectedEvent.effectiveGuestPriceCents ?? selectedEvent.priceCents) > 0
                    ? `$${((selectedEvent.effectiveGuestPriceCents ?? selectedEvent.priceCents) / 100).toFixed(0)}`
                    : "Free"}
                </span>
              )}
            </div>
          </>
        )}
      </div>

      {selectedEvent && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
            <label htmlFor="coach-workout-notes" style={{ fontWeight: 700, fontSize: 14 }}>
              Session Workout
            </label>
            {selectedEvent.slackPostedAt && (
              <span className="badge badge-green">
                Posted to Slack {new Date(selectedEvent.slackPostedAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </span>
            )}
          </div>
          <textarea
            id="coach-workout-notes"
            className="textarea"
            rows={4}
            placeholder="Add this week's workout (e.g., Warmup: 2mi easy + strides, Main Set: 6x800m @ 5K pace, Cooldown: 1mi easy)..."
            value={workoutDraft}
            onChange={(e) => setWorkoutDraft(e.target.value)}
          />
          {workoutNotice && (
            <div className="alert-ok" style={{ marginTop: 10, marginBottom: 0 }}>
              {workoutNotice}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className="btn btn-outline"
              disabled={savingWorkout}
              onClick={() => void saveWorkout(false)}
            >
              {savingWorkout ? "Saving..." : "Save Workout"}
            </button>
            {slackTargets.length > 0 ? (
              <>
                {slackTargets.length > 1 && (
                  <select
                    className="select"
                    style={{ width: "auto", minWidth: 165 }}
                    value={slackTargetId}
                    onChange={(e) => setSlackTargetId(e.target.value)}
                    aria-label="Slack channel"
                  >
                    <option value="">
                      Auto ({matchedSlackLabels.length > 0 ? matchedSlackLabels.join(", ") : "no match"})
                    </option>
                    {slackTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className="btn"
                  disabled={savingWorkout || (!slackTargetId && matchedSlackLabels.length === 0)}
                  onClick={() => void saveWorkout(true)}
                >
                  {savingWorkout
                    ? "Posting..."
                    : selectedEvent.slackPostedAt
                      ? "Save & Re-post to Slack"
                      : "Save & Post to Slack"}
                </button>
              </>
            ) : (
              <span className="muted" style={{ fontSize: 12 }}>
                Connect a Slack webhook in <code>/admin &rarr; Settings</code> to post workouts to Slack.
              </span>
            )}
          </div>
        </div>
      )}

      {selectedEvent && selectedEvent.activities && selectedEvent.activities.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 12 }}>
          <button
            type="button"
            className={activityFilter === "all" ? "btn" : "btn btn-outline"}
            style={{ padding: "5px 12px", fontSize: 12 }}
            onClick={() => setActivityFilter("all")}
          >
            All ({roster.length})
          </button>
          {selectedEvent.activities.map((act) => {
            const count = roster.filter((r) => r.activityId === act.id).length;
            return (
              <button
                key={act.id}
                type="button"
                className={activityFilter === act.id ? "btn" : "btn btn-outline"}
                style={{ padding: "5px 12px", fontSize: 12 }}
                onClick={() => setActivityFilter(act.id)}
              >
                {act.name} ({count})
              </button>
            );
          })}
        </div>
      )}

      <div className="grid">
        {(activityFilter === "all" ? roster : roster.filter((r) => r.activityId === activityFilter)).length === 0 ? (
          <div className="card muted">No athletes on this roster yet. Tap &ldquo;+ Add Athlete&rdquo; to add walk-ups.</div>
        ) : (
          (activityFilter === "all" ? roster : roster.filter((r) => r.activityId === activityFilter)).map((item) => (
            <div key={item.registrationId} className={`roster-row ${enableCheckin && item.checkedIn ? "checked" : ""}`}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{item.name}</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 5 }}>
                  {item.activityName && (
                    <span className="badge badge-slate" style={{ fontWeight: 700 }}>{item.activityName}</span>
                  )}
                  <span
                    className={`badge ${
                      item.membershipStatus === "active"
                        ? "badge-green"
                        : item.membershipStatus === "guest"
                          ? "badge-blue"
                          : "badge-red"
                    }`}
                  >
                    {item.invitedByName
                      ? `Guest of ${item.invitedByName}`
                      : formatMembershipBadge(item.membershipStatus)}
                  </span>
                  <span className={`badge ${item.hasWaiver ? "badge-green" : "badge-amber"}`}>
                    {item.hasWaiver ? "Waiver OK" : "Needs Waiver"}
                  </span>
                  {item.status === "waitlist_offered" && (
                    <span className="badge badge-blue">
                      Spot Offered{item.waitlistOfferExpiresAt ? ` (until ${new Date(item.waitlistOfferExpiresAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })})` : ""}
                    </span>
                  )}
                  {item.status === "waitlisted" && (
                    <span className="badge badge-amber">Waitlisted</span>
                  )}
                  {item.addedByCoach && <span className="badge badge-slate">Walk-up</span>}
                  {item.paymentStatus !== "free" && (
                    <span className="badge badge-amber">{item.paymentStatus}</span>
                  )}
                </div>
              </div>
              {enableCheckin && (
                <button
                  type="button"
                  className={`btn ${item.checkedIn ? "btn-green" : "btn-outline"}`}
                  style={{ minWidth: 124, padding: "11px 14px" }}
                  disabled={Boolean(busyCheckins[item.registrationId])}
                  onClick={() => void toggleCheckIn(item)}
                >
                  {busyCheckins[item.registrationId] ? (
                    <>
                      <span className="spinner" aria-hidden="true" /> Updating...
                    </>
                  ) : item.checkedIn ? (
                    "Checked In"
                  ) : (
                    "Check In"
                  )}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {walkupOpen && (
        <div className="modal-bg" onClick={(e) => e.target === e.currentTarget && setWalkupOpen(false)}>
          <div className="modal-panel">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>Add Athlete to Session</h2>
              <button type="button" className="btn btn-outline" onClick={() => setWalkupOpen(false)}>Close</button>
            </div>

            <div className="tabs">
              <button
                type="button"
                className={`tab ${walkupTab === "member" ? "active" : ""}`}
                onClick={() => setWalkupTab("member")}
              >
                Club Member
              </button>
              <button
                type="button"
                className={`tab ${walkupTab === "guest" ? "active" : ""}`}
                onClick={() => setWalkupTab("guest")}
              >
                Walk-Up Guest
              </button>
            </div>

            {walkupTab === "member" ? (
              <div className="grid">
                <input
                  className="input"
                  placeholder="Type athlete name or email..."
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  autoFocus
                />
                <div className="grid" style={{ maxHeight: 300, overflowY: "auto" }}>
                  {searchResults.map((m) => (
                    <div
                      key={m.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: 10,
                        border: "1px solid #e2e8f0",
                        borderRadius: 8,
                        gap: 8,
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700 }}>{m.firstName} {m.lastName}</div>
                        <div className="muted" style={{ fontSize: 12 }}>{m.email}</div>
                        <span
                          className={`badge ${m.membershipStatus === "active" ? "badge-green" : "badge-red"}`}
                          style={{ marginTop: 4 }}
                        >
                          {formatMembershipBadge(m.membershipStatus)}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="btn"
                        disabled={submitting}
                        onClick={() => void addExistingMember(m)}
                      >
                        {submitting ? (
                          <>
                            <span className="spinner" aria-hidden="true" /> Adding...
                          </>
                        ) : enableCheckin ? (
                          "Add & Check In"
                        ) : (
                          "Add to Roster"
                        )}
                      </button>
                    </div>
                  ))}
                  {searchResults.length === 0 && (
                    <div className="muted">No matching club members found.</div>
                  )}
                </div>
              </div>
            ) : (
              <form className="grid" onSubmit={(e) => void addWalkupGuest(e)}>
                <input
                  className="input"
                  placeholder="First name"
                  value={guestFirst}
                  onChange={(e) => setGuestFirst(e.target.value)}
                  required
                />
                <input
                  className="input"
                  placeholder="Last name"
                  value={guestLast}
                  onChange={(e) => setGuestLast(e.target.value)}
                  required
                />
                <input
                  className="input"
                  type="email"
                  placeholder="Email address (optional)"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                />
                <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 14 }}>
                  <input
                    type="checkbox"
                    checked={guestWaiver}
                    onChange={(e) => setGuestWaiver(e.target.checked)}
                  />
                  Guest signed poolside waiver (optional)
                </label>
                <button type="submit" className="btn btn-lg" disabled={submitting}>
                  {submitting ? (
                    <>
                      <span className="spinner" aria-hidden="true" /> Adding...
                    </>
                  ) : enableCheckin ? (
                    "Add Guest & Check In"
                  ) : (
                    "Add Guest to Roster"
                  )}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
