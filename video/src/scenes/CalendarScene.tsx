import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { AnimatedCursor, BottomCaption, BrowserWindow, SceneKicker, Stage } from "../ui";

const PILLS = [
  { slug: "swim", label: "Swim", color: "#0284c7" },
  { slug: "bike", label: "Bike", color: "#15803d" },
  { slug: "run", label: "Run", color: "#ea580c" },
  { slug: "clinic", label: "Clinic", color: "#7c3aed" },
];

const GRID_DAYS: Array<{
  day: number;
  outside?: boolean;
  events: Array<{ title: string; color: string; registered?: boolean }>;
}> = [
  { day: 31, outside: true, events: [] },
  { day: 1, events: [] },
  { day: 2, events: [{ title: "Tue Track 6×800m", color: "#ea580c" }] },
  { day: 3, events: [] },
  { day: 4, events: [{ title: "✓ Thu Masters Swim", color: "#0284c7", registered: true }] },
  { day: 5, events: [] },
  { day: 6, events: [{ title: "✓ Sat Coastal Ride", color: "#15803d" }] },
  { day: 7, events: [{ title: "Sun Open Water", color: "#0284c7" }] },
  { day: 8, events: [] },
  { day: 9, events: [{ title: "Tue Track Night", color: "#ea580c" }] },
  { day: 10, events: [{ title: "Transition Clinic", color: "#7c3aed" }] },
  { day: 11, events: [{ title: "Thu Masters Swim", color: "#0284c7" }] },
  { day: 12, events: [] },
  { day: 13, events: [{ title: "Sat Hill Climb", color: "#15803d" }] },
  { day: 14, events: [{ title: "Sun Trail Run", color: "#ea580c" }] },
  { day: 15, events: [] },
  { day: 16, events: [{ title: "Tue Track Night", color: "#ea580c" }] },
  { day: 17, events: [] },
  { day: 18, events: [{ title: "Thu Masters Swim", color: "#0284c7" }] },
  { day: 19, events: [] },
  { day: 20, events: [{ title: "Sat Coffee Spin", color: "#15803d" }] },
];

export const CalendarScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 16 } });

  // Beat 1 (frames 0..92): Passkey / Magic Link sign-in modal over calendar
  const passkeyClicked = frame >= 52;
  const signedIn = frame >= 76;
  const modalOut = signedIn
    ? interpolate(frame, [76, 90], [1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
    : 1;

  // Beat 2 (frames 90..255): Full calendar list + monthly grid, cursor clicks Register at frame 162
  const registered = frame >= 166;
  const regBounce = registered
    ? spring({ frame: frame - 166, fps, config: { damping: 12 } })
    : 0;

  const cursorX =
    frame < 88
      ? interpolate(frame, [16, 48], [980, 745], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : interpolate(frame, [118, 158], [745, 706], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const cursorY =
    frame < 88
      ? interpolate(frame, [16, 48], [560, 272], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : interpolate(frame, [118, 158], [272, 178], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const clicking = (frame >= 49 && frame <= 56) || (frame >= 161 && frame <= 168);
  const cursorOpacity = interpolate(frame, [12, 20, 225, 240], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const gridReveal = spring({ frame: frame - 86, fps, config: { damping: 16 } });

  return (
    <Stage accent="rgba(2, 132, 199, 0.22)" secondaryAccent="rgba(21, 128, 61, 0.16)">
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "34px 60px 32px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: 1560,
            opacity: enter,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <SceneKicker label="For Members" />
            <span style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-0.02em" }}>
              {signedIn
                ? "List + Monthly Grid Calendar & 1-Click Registration"
                : "Passwordless Sign-In with Passkeys or Magic Links"}
            </span>
          </div>
          <div style={{ fontSize: 17, color: "#7dd3fc", fontWeight: 700 }}>
            &lt;cr-auth&gt; &middot; &lt;cr-calendar&gt;
          </div>
        </div>

        <div
          style={{
            transform: `translateY(${interpolate(enter, [0, 1], [28, 0])}px)`,
            opacity: enter,
          }}
        >
          <BrowserWindow url="https://yourclub.org/calendar.html" width={1560} height={740}>
            {/* Club Navbar */}
            <div
              style={{
                background: "#ffffff",
                borderBottom: "1px solid #e2e8f0",
                padding: "13px 30px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 26 }}>
                <span style={{ fontSize: 21, fontWeight: 800, color: "#0f172a" }}>
                  The Demo Club
                </span>
                <span style={{ fontSize: 15, color: "#64748b", fontWeight: 600 }}>Home</span>
                <span style={{ fontSize: 15, color: "#0284c7", fontWeight: 700 }}>Calendar</span>
                <span style={{ fontSize: 15, color: "#64748b", fontWeight: 600 }}>Members</span>
                <span style={{ fontSize: 15, color: "#64748b", fontWeight: 600 }}>Join</span>
              </div>
              {signedIn ? (
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                  <span style={{ fontSize: 14, fontWeight: 700 }}>Jordan</span>
                  <span
                    style={{
                      background: "#dcfce7",
                      color: "#166534",
                      padding: "3px 9px",
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 700,
                      textTransform: "uppercase",
                    }}
                  >
                    Active
                  </span>
                  <span
                    style={{
                      border: "1px solid #cbd5e1",
                      padding: "5px 11px",
                      borderRadius: 8,
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    Coach Deck
                  </span>
                  <span
                    style={{
                      border: "1px solid #cbd5e1",
                      padding: "5px 11px",
                      borderRadius: 8,
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    Admin
                  </span>
                </div>
              ) : (
                <div
                  style={{
                    background: "#0284c7",
                    color: "#fff",
                    padding: "7px 14px",
                    borderRadius: 8,
                    fontSize: 14,
                    fontWeight: 700,
                  }}
                >
                  Member Sign In
                </div>
              )}
            </div>

            {/* Calendar Page Content (List + Monthly Grid) */}
            <div style={{ padding: "18px 32px", display: "grid", gap: 14, position: "relative" }}>
              {/* Filter Pills + Add to Calendar */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div style={{ display: "flex", gap: 8 }}>
                  {PILLS.map((pill) => (
                    <div
                      key={pill.slug}
                      style={{
                        padding: "6px 15px",
                        borderRadius: 999,
                        fontSize: 13,
                        fontWeight: 700,
                        border: `1.5px solid ${pill.color}`,
                        background: pill.color,
                        color: "#ffffff",
                      }}
                    >
                      {pill.label}
                    </div>
                  ))}
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <div
                    style={{
                      display: "inline-flex",
                      border: "1px solid #cbd5e1",
                      borderRadius: 8,
                      overflow: "hidden",
                      background: "#fff",
                    }}
                  >
                    <span
                      style={{
                        padding: "6px 12px",
                        background: "#0284c7",
                        color: "#fff",
                        fontSize: 13,
                        fontWeight: 700,
                      }}
                    >
                      All Events
                    </span>
                    <span style={{ padding: "6px 12px", color: "#475569", fontSize: 13, fontWeight: 600 }}>
                      My Registered ({registered ? 2 : 1})
                    </span>
                  </div>
                  <div
                    style={{
                      padding: "6px 12px",
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      background: "#fff",
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    Add to Calendar &#9662;
                  </div>
                </div>
              </div>

              {/* Compact Upcoming Cards (2 cards so Grid Calendar fits cleanly below!) */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 12,
                    padding: "14px 18px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div style={{ display: "grid", gap: 4 }}>
                    <div style={{ display: "flex", gap: 6 }}>
                      <span
                        style={{
                          background: "rgba(2,132,199,0.14)",
                          color: "#0284c7",
                          padding: "2px 8px",
                          borderRadius: 99,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        SWIM
                      </span>
                      <span
                        style={{
                          background: "#dcfce7",
                          color: "#166534",
                          padding: "2px 8px",
                          borderRadius: 99,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        FREE FOR MEMBERS
                      </span>
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 800 }}>Thursday Masters Swim</div>
                    <div style={{ fontSize: 13, color: "#64748b" }}>
                      Thu 6:00 AM &middot; Civic Aquatics &middot; {registered ? "15" : "14"}/24 spots
                    </div>
                  </div>
                  {registered ? (
                    <span
                      style={{
                        background: "#dcfce7",
                        color: "#166534",
                        padding: "7px 14px",
                        borderRadius: 99,
                        fontSize: 13,
                        fontWeight: 800,
                        transform: `scale(${interpolate(regBounce, [0, 1], [0.85, 1])})`,
                      }}
                    >
                      &#10003; Registered
                    </span>
                  ) : (
                    <span
                      style={{
                        background: "#0284c7",
                        color: "#fff",
                        padding: "8px 18px",
                        borderRadius: 8,
                        fontSize: 14,
                        fontWeight: 700,
                      }}
                    >
                      Register
                    </span>
                  )}
                </div>

                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 12,
                    padding: "14px 18px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div style={{ display: "grid", gap: 4 }}>
                    <div style={{ display: "flex", gap: 6 }}>
                      <span
                        style={{
                          background: "rgba(21,128,61,0.14)",
                          color: "#15803d",
                          padding: "2px 8px",
                          borderRadius: 99,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        BIKE
                      </span>
                      <span
                        style={{
                          background: "#fef3c7",
                          color: "#92400e",
                          padding: "2px 8px",
                          borderRadius: 99,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        $15 CLINIC
                      </span>
                    </div>
                    <div style={{ fontSize: 18, fontWeight: 800 }}>Saturday Coastal Group Ride</div>
                    <div style={{ fontSize: 13, color: "#64748b" }}>
                      Sat 7:30 AM &middot; Coffee Roasters Trailhead &middot; 19 going
                    </div>
                  </div>
                  <span
                    style={{
                      background: "#dcfce7",
                      color: "#166534",
                      padding: "7px 14px",
                      borderRadius: 99,
                      fontSize: 13,
                      fontWeight: 800,
                    }}
                  >
                    &#10003; Registered
                  </span>
                </div>
              </div>

              {/* Monthly Grid Calendar */}
              <div
                style={{
                  opacity: signedIn ? gridReveal : 0.35,
                  transform: `translateY(${interpolate(signedIn ? gridReveal : 1, [0, 1], [14, 0])}px)`,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 8,
                  }}
                >
                  <strong style={{ fontSize: 19 }}>Monthly Calendar Grid — April 2026</strong>
                  <div style={{ display: "flex", gap: 6 }}>
                    <span style={{ border: "1px solid #cbd5e1", background: "#fff", padding: "4px 10px", borderRadius: 6, fontSize: 12, fontWeight: 600 }}>
                      &larr; Prev
                    </span>
                    <span style={{ border: "1px solid #cbd5e1", background: "#fff", padding: "4px 10px", borderRadius: 6, fontSize: 12, fontWeight: 600 }}>
                      Next &rarr;
                    </span>
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
                    borderTop: "1px solid #e2e8f0",
                    borderLeft: "1px solid #e2e8f0",
                    borderRadius: 10,
                    overflow: "hidden",
                    background: "#ffffff",
                  }}
                >
                  {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((dow) => (
                    <div
                      key={dow}
                      style={{
                        padding: "7px 6px",
                        textAlign: "center",
                        fontSize: 12,
                        fontWeight: 700,
                        color: "#64748b",
                        background: "#f8fafc",
                        borderRight: "1px solid #e2e8f0",
                        borderBottom: "1px solid #e2e8f0",
                      }}
                    >
                      {dow}
                    </div>
                  ))}
                  {GRID_DAYS.map((cell) => {
                    const isToday = cell.day === 4;
                    return (
                      <div
                        key={cell.day}
                        style={{
                          minHeight: 112,
                          padding: "7px 8px",
                          background: cell.outside ? "#f8fafc" : isToday ? "#f0f9ff" : "#ffffff",
                          borderRight: "1px solid #e2e8f0",
                          borderBottom: "1px solid #e2e8f0",
                          display: "flex",
                          flexDirection: "column",
                          gap: 5,
                        }}
                      >
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 800,
                            color: cell.outside ? "#94a3b8" : isToday ? "#0284c7" : "#334155",
                          }}
                        >
                          {cell.day}
                        </div>
                        {cell.events.map((ev) => (
                          <div
                            key={ev.title}
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              padding: "4px 7px",
                              borderRadius: 6,
                              background: `${ev.color}22`,
                              color: ev.color,
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                            }}
                          >
                            {ev.registered && !registered ? "Thu Masters Swim" : ev.title}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Beat 1 Overlay: Passkey + Magic Link Sign-In Modal */}
            {modalOut > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: `rgba(15, 23, 42, ${0.58 * modalOut})`,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: modalOut,
                  zIndex: 25,
                }}
              >
                <div
                  style={{
                    width: 470,
                    background: "#ffffff",
                    borderRadius: 18,
                    padding: "26px 28px",
                    boxShadow: "0 24px 60px rgba(15, 23, 42, 0.35)",
                    display: "grid",
                    gap: 14,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 22 }}>Member Sign In — No Passwords</strong>
                    <span style={{ color: "#94a3b8", fontSize: 22 }}>&times;</span>
                  </div>

                  {/* Primary Passkey CTA */}
                  <div
                    style={{
                      background: passkeyClicked ? "#059669" : "#0f172a",
                      color: "#ffffff",
                      padding: "14px 18px",
                      borderRadius: 11,
                      fontSize: 16,
                      fontWeight: 700,
                      textAlign: "center",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 10,
                    }}
                  >
                    {passkeyClicked ? (
                      <>&#10003; Verified with Passkey (Face ID) — Signing In!</>
                    ) : (
                      <>&#128273; Sign in with Passkey (Face ID / Touch ID)</>
                    )}
                  </div>

                  <div style={{ textAlign: "center", fontSize: 13, color: "#64748b", fontWeight: 600 }}>
                    &mdash; or sign in with an email magic link / 6-digit code &mdash;
                  </div>

                  <div
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 9,
                      padding: "11px 14px",
                      fontSize: 15,
                      color: "#475569",
                      background: "#f8fafc",
                    }}
                  >
                    jordan@yourclub.org
                  </div>

                  <div
                    style={{
                      background: "#0284c7",
                      color: "#ffffff",
                      padding: "12px 16px",
                      borderRadius: 10,
                      fontSize: 15,
                      fontWeight: 700,
                      textAlign: "center",
                    }}
                  >
                    Send Magic Link &amp; 6-Digit Code
                  </div>

                  <div style={{ fontSize: 12, color: "#64748b", textAlign: "center" }}>
                    Stay signed in for 90 days &middot; Zero passwords to reset or forget
                  </div>
                </div>
              </div>
            )}

            <AnimatedCursor
              x={cursorX}
              y={cursorY}
              clicking={clicking}
              opacity={cursorOpacity}
            />
          </BrowserWindow>
        </div>

        <BottomCaption
          items={[
            "Passkey (Face ID / Touch ID) & Magic Link Login",
            "Upcoming List + Monthly Grid View",
            "Automatic Waitlists & Paid Clinics",
            "Private Apple & Google Calendar Feeds",
          ]}
        />
      </div>
    </Stage>
  );
};
