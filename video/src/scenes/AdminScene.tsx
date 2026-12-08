import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { BottomCaption, BrowserWindow, SceneKicker, Stage } from "../ui";

export const AdminScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 16 } });

  // Cycle smoothly across 3 Admin sub-views: Board & Roles (0-66), Club Emails (66-134), Privacy & Quotas (134-200)
  const activePanel: "roles" | "emails" | "quotas" =
    frame < 66 ? "roles" : frame < 134 ? "emails" : "quotas";

  const panelFade = spring({
    frame: activePanel === "roles" ? frame : activePanel === "emails" ? frame - 66 : frame - 134,
    fps,
    config: { damping: 18 },
  });

  const tabs = [
    { id: "members", label: "People" },
    { id: "roles", label: "Board & Roles" },
    { id: "events", label: "Sessions" },
    { id: "emails", label: "Club Emails" },
    { id: "tiers", label: "Tiers & Lists" },
    { id: "quotas", label: "Usage & Quotas" },
    { id: "settings", label: "Privacy & Settings" },
  ];

  return (
    <Stage accent="rgba(124, 58, 237, 0.22)" secondaryAccent="rgba(2, 132, 199, 0.18)">
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "36px 60px 34px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: 1520,
            opacity: enter,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <SceneKicker label="Manage in Web UI · /admin" color="#a78bfa" />
            <span style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-0.02em" }}>
              Edit Roles, Club Emails &amp; Privacy Right in the Browser
            </span>
          </div>
        </div>

        <div
          style={{
            opacity: enter,
            transform: `translateY(${interpolate(enter, [0, 1], [26, 0])}px)`,
          }}
        >
          <BrowserWindow url="https://yourclub.org/admin" width={1520} height={730}>
            <div style={{ padding: "22px 34px", display: "grid", gap: 18 }}>
              {/* Top Stats */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 14 }}>
                {[
                  { num: "312", label: "Active Members", color: "#059669" },
                  { num: "18", label: "Upcoming Sessions", color: "#0284c7" },
                  { num: "7", label: "Board Positions", color: "#7c3aed" },
                  { num: "420 / 3,000", label: "Emails This Month (14%)", color: "#0f172a" },
                ].map((s) => (
                  <div
                    key={s.label}
                    style={{
                      background: "#ffffff",
                      border: "1px solid #e2e8f0",
                      borderRadius: 12,
                      padding: "14px 18px",
                    }}
                  >
                    <div style={{ fontSize: 28, fontWeight: 800, color: s.color }}>{s.num}</div>
                    <div style={{ fontSize: 13, color: "#64748b", fontWeight: 600, marginTop: 2 }}>
                      {s.label}
                    </div>
                  </div>
                ))}
              </div>

              {/* Tabs */}
              <div style={{ display: "flex", gap: 8, borderBottom: "1px solid #e2e8f0", paddingBottom: 10 }}>
                {tabs.map((t) => {
                  const isActive = t.id === activePanel;
                  return (
                    <div
                      key={t.id}
                      style={{
                        padding: "8px 16px",
                        borderRadius: 8,
                        fontSize: 15,
                        fontWeight: 700,
                        background: isActive ? "#e0f2fe" : "transparent",
                        color: isActive ? "#0369a1" : "#64748b",
                      }}
                    >
                      {t.label}
                    </div>
                  );
                })}
              </div>

              {/* Active Panel */}
              <div
                style={{
                  opacity: panelFade,
                  transform: `translateY(${interpolate(panelFade, [0, 1], [14, 0])}px)`,
                }}
              >
                {activePanel === "roles" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    {[
                      {
                        title: "President",
                        members: ["Jordan Rivera"],
                        desc: "Oversees club strategy & board meetings",
                      },
                      {
                        title: "Treasurer",
                        members: ["Priya Nair"],
                        desc: "Manages dues, Stripe payouts & nonprofit filings",
                      },
                      {
                        title: "Swim Director",
                        members: ["Elena Vasquez", "Marcus Bell"],
                        desc: "Coordinates pool lanes & coached masters sessions",
                      },
                      {
                        title: "Membership Director",
                        members: ["Hannah Brooks"],
                        desc: "Welcomes new athletes & handles renewals",
                      },
                    ].map((r) => (
                      <div
                        key={r.title}
                        style={{
                          background: "#fff",
                          border: "1px solid #e2e8f0",
                          borderRadius: 12,
                          padding: "18px 20px",
                          display: "grid",
                          gap: 10,
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <strong style={{ fontSize: 19 }}>{r.title}</strong>
                          <div style={{ display: "flex", gap: 6 }}>
                            <span
                              style={{
                                background: "#dcfce7",
                                color: "#166534",
                                padding: "3px 9px",
                                borderRadius: 99,
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              PUBLIC
                            </span>
                            <span
                              style={{
                                background: "#e0f2fe",
                                color: "#0369a1",
                                padding: "3px 9px",
                                borderRadius: 99,
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              CONTACT FORM
                            </span>
                          </div>
                        </div>
                        <div style={{ fontSize: 14, color: "#64748b" }}>{r.desc}</div>
                        <div style={{ display: "flex", gap: 8 }}>
                          {r.members.map((m) => (
                            <span
                              key={m}
                              style={{
                                background: "#f1f5f9",
                                padding: "5px 12px",
                                borderRadius: 999,
                                fontSize: 14,
                                fontWeight: 700,
                              }}
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activePanel === "emails" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1.2fr 0.8fr", gap: 20 }}>
                    <div
                      style={{
                        background: "#fff",
                        border: "1px solid #e2e8f0",
                        borderRadius: 14,
                        padding: 20,
                        display: "grid",
                        gap: 12,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <strong style={{ fontSize: 18 }}>Send Club Email &amp; Announcement</strong>
                        <span
                          style={{
                            background: "#e0f2fe",
                            color: "#0369a1",
                            padding: "4px 12px",
                            borderRadius: 99,
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        >
                          All Active Members (312)
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 8 }}>
                        {["B", "I", "Heading", "Bullet List", "Link", "Insert Image"].map((b) => (
                          <span
                            key={b}
                            style={{
                              border: "1px solid #cbd5e1",
                              padding: "5px 11px",
                              borderRadius: 6,
                              fontSize: 13,
                              fontWeight: 700,
                              background: "#f8fafc",
                            }}
                          >
                            {b}
                          </span>
                        ))}
                      </div>
                      <div
                        style={{
                          border: "1px solid #cbd5e1",
                          borderRadius: 10,
                          padding: 16,
                          fontSize: 15,
                          lineHeight: 1.6,
                          color: "#1e293b",
                          background: "#f8fafc",
                          minHeight: 190,
                        }}
                      >
                        <strong>Spring Open-Water Swims Start Saturday!</strong>
                        <br />
                        <br />
                        Bring your bright swim cap &amp; wetsuit — safety kayaks launch at 7:00 AM.
                        Register in one click on the Club Calendar.
                      </div>
                      <div style={{ display: "flex", gap: 10 }}>
                        <span
                          style={{
                            background: "#0284c7",
                            color: "#fff",
                            padding: "9px 18px",
                            borderRadius: 8,
                            fontSize: 14,
                            fontWeight: 700,
                          }}
                        >
                          Send Club Email
                        </span>
                        <span
                          style={{
                            border: "1px solid #cbd5e1",
                            padding: "9px 16px",
                            borderRadius: 8,
                            fontSize: 14,
                            fontWeight: 600,
                          }}
                        >
                          Send Test Email to Me
                        </span>
                      </div>
                    </div>

                    {/* Live Mobile Preview */}
                    <div
                      style={{
                        background: "#f1f5f9",
                        border: "1px solid #cbd5e1",
                        borderRadius: 14,
                        padding: 16,
                        display: "flex",
                        justifyContent: "center",
                        alignItems: "center",
                      }}
                    >
                      <div
                        style={{
                          width: 340,
                          background: "#fff",
                          borderRadius: 14,
                          border: "1px solid #e2e8f0",
                          overflow: "hidden",
                          boxShadow: "0 10px 26px rgba(15,23,42,0.08)",
                        }}
                      >
                        <div style={{ background: "#0f172a", color: "#fff", padding: "14px 18px" }}>
                          <div style={{ fontSize: 11, color: "#38bdf8", fontWeight: 700, textTransform: "uppercase" }}>
                            Mobile Email Preview
                          </div>
                          <div style={{ fontSize: 17, fontWeight: 800, marginTop: 4 }}>
                            Spring Open-Water Swims
                          </div>
                        </div>
                        <div style={{ padding: 18, fontSize: 14, lineHeight: 1.55, color: "#334155" }}>
                          Bring your bright swim cap &amp; wetsuit — safety kayaks launch at 7:00 AM.
                          <div
                            style={{
                              marginTop: 14,
                              background: "#0284c7",
                              color: "#fff",
                              padding: "8px 14px",
                              borderRadius: 8,
                              fontWeight: 700,
                              textAlign: "center",
                            }}
                          >
                            View Club Calendar &rarr;
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activePanel === "quotas" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
                    <div
                      style={{
                        background: "#fff",
                        border: "1px solid #e2e8f0",
                        borderRadius: 14,
                        padding: 22,
                        display: "grid",
                        gap: 14,
                      }}
                    >
                      <strong style={{ fontSize: 19 }}>Monthly Email Quota (Free Tier)</strong>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15, fontWeight: 700 }}>
                        <span>420 / 3,000 emails sent</span>
                        <span style={{ color: "#059669" }}>14% used</span>
                      </div>
                      <div style={{ height: 14, borderRadius: 99, background: "#e2e8f0", overflow: "hidden" }}>
                        <div style={{ width: "14%", height: "100%", background: "#0284c7", borderRadius: 99 }} />
                      </div>
                      <div style={{ fontSize: 14, color: "#64748b", lineHeight: 1.5 }}>
                        Tracks both club announcements and passwordless sign-in emails, with automatic
                        alerts at 80%+.
                      </div>
                    </div>

                    <div
                      style={{
                        background: "#fff",
                        border: "1px solid #e2e8f0",
                        borderRadius: 14,
                        padding: 22,
                        display: "grid",
                        gap: 10,
                      }}
                    >
                      <strong style={{ fontSize: 19 }}>Granular Privacy Controls</strong>
                      {[
                        { label: "Show upcoming activities list to visitors", on: true },
                        { label: "Hide session time & exact meeting spot until signed in", on: true },
                        { label: "Gate /kit.html & /perks/* to Active Members Only", on: true },
                        { label: "Private per-member iCal feed tokens", on: true },
                      ].map((row) => (
                        <div
                          key={row.label}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            fontSize: 14,
                            padding: "6px 0",
                            borderBottom: "1px solid #f1f5f9",
                          }}
                        >
                          <span>{row.label}</span>
                          <span
                            style={{
                              background: "#dcfce7",
                              color: "#166534",
                              padding: "2px 9px",
                              borderRadius: 99,
                              fontSize: 11,
                              fontWeight: 800,
                            }}
                          >
                            ON
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </BrowserWindow>
        </div>

        <BottomCaption
          items={[
            "Multiple Admins & Custom Board Roles",
            "Rich Club Emails + Preview",
            "Granular Member Privacy",
            "Live Usage & Quotas",
          ]}
        />
      </div>
    </Stage>
  );
};
