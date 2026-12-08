import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { AnimatedCursor, BottomCaption, BrowserWindow, SceneKicker, Stage } from "../ui";

const PILLS = [
  { slug: "swim", label: "Swim", color: "#0284c7" },
  { slug: "bike", label: "Bike", color: "#15803d" },
  { slug: "run", label: "Run", color: "#ea580c" },
  { slug: "clinic", label: "Clinic", color: "#7c3aed" },
];

export const CalendarScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 16 } });

  // Cursor moves to Bike pill (click at frame 68), then to Register button (click at frame 145)
  const bikeToggledOff = frame >= 70 && frame < 116;
  const registered = frame >= 148;

  const cursorX =
    frame < 85
      ? interpolate(frame, [28, 65], [1100, 146], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : interpolate(frame, [95, 142], [146, 1365], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const cursorY =
    frame < 85
      ? interpolate(frame, [28, 65], [460, 44], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
      : interpolate(frame, [95, 142], [44, 152], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  const clicking = (frame >= 66 && frame <= 73) || (frame >= 144 && frame <= 151);
  const cursorOpacity = interpolate(frame, [22, 32, 200, 215], [0, 1, 1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const regBounce = registered
    ? spring({ frame: frame - 148, fps, config: { damping: 12 } })
    : 0;

  return (
    <Stage accent="rgba(2, 132, 199, 0.22)" secondaryAccent="rgba(21, 128, 61, 0.16)">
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
            <SceneKicker label="For Members" />
            <span style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-0.02em" }}>
              Your Custom Website + Instant Calendar &amp; Passkeys
            </span>
          </div>
          <div style={{ fontSize: 18, color: "#94a3b8", fontWeight: 600 }}>
            &lt;cr-auth&gt; &middot; &lt;cr-calendar&gt;
          </div>
        </div>

        <div
          style={{
            transform: `translateY(${interpolate(enter, [0, 1], [32, 0])}px) scale(${interpolate(
              enter,
              [0, 1],
              [0.97, 1],
            )})`,
            opacity: enter,
          }}
        >
          <BrowserWindow url="https://yourclub.org/calendar.html" width={1520} height={730}>
            {/* Club Navbar */}
            <div
              style={{
                background: "#ffffff",
                borderBottom: "1px solid #e2e8f0",
                padding: "16px 32px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
                <span style={{ fontSize: 22, fontWeight: 800, color: "#0f172a" }}>
                  The Demo Club
                </span>
                <span style={{ fontSize: 16, color: "#64748b", fontWeight: 600 }}>Home</span>
                <span style={{ fontSize: 16, color: "#0284c7", fontWeight: 700 }}>Calendar</span>
                <span style={{ fontSize: 16, color: "#64748b", fontWeight: 600 }}>Members</span>
                <span style={{ fontSize: 16, color: "#64748b", fontWeight: 600 }}>Join</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 15, fontWeight: 700 }}>Jordan</span>
                <span
                  style={{
                    background: "#dcfce7",
                    color: "#166534",
                    padding: "4px 10px",
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    textTransform: "uppercase",
                  }}
                >
                  Active
                </span>
                <span
                  style={{
                    border: "1px solid #cbd5e1",
                    padding: "6px 12px",
                    borderRadius: 8,
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                >
                  Coach Deck
                </span>
                <span
                  style={{
                    border: "1px solid #cbd5e1",
                    padding: "6px 12px",
                    borderRadius: 8,
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                >
                  Admin
                </span>
              </div>
            </div>

            {/* Calendar Content */}
            <div style={{ padding: "26px 36px", position: "relative" }}>
              {/* Filter Bar */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 22,
                }}
              >
                <div style={{ display: "flex", gap: 10 }}>
                  {PILLS.map((pill) => {
                    const selected = !(pill.slug === "bike" && bikeToggledOff);
                    return (
                      <div
                        key={pill.slug}
                        style={{
                          padding: "8px 18px",
                          borderRadius: 999,
                          fontSize: 15,
                          fontWeight: 700,
                          border: `2px solid ${pill.color}`,
                          background: selected ? pill.color : "transparent",
                          color: selected ? "#ffffff" : pill.color,
                          opacity: selected ? 1 : 0.78,
                        }}
                      >
                        {pill.label}
                      </div>
                    );
                  })}
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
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
                        padding: "7px 14px",
                        background: "#0284c7",
                        color: "#fff",
                        fontSize: 14,
                        fontWeight: 700,
                      }}
                    >
                      All Events
                    </span>
                    <span style={{ padding: "7px 14px", color: "#475569", fontSize: 14, fontWeight: 600 }}>
                      My Registered ({registered ? 2 : 1})
                    </span>
                  </div>
                  <div
                    style={{
                      padding: "7px 14px",
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      background: "#fff",
                      fontSize: 14,
                      fontWeight: 600,
                    }}
                  >
                    Add to Calendar &#9662;
                  </div>
                </div>
              </div>

              {/* Event Cards */}
              <div style={{ display: "grid", gap: 16 }}>
                {/* Card 1: Masters Swim */}
                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 14,
                    padding: "20px 24px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    boxShadow: "0 2px 6px rgba(15,23,42,0.04)",
                  }}
                >
                  <div style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", gap: 8 }}>
                      <span
                        style={{
                          background: "rgba(2,132,199,0.14)",
                          color: "#0284c7",
                          padding: "3px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                          textTransform: "uppercase",
                        }}
                      >
                        Swim
                      </span>
                      <span
                        style={{
                          background: "#dcfce7",
                          color: "#166534",
                          padding: "3px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        FREE FOR MEMBERS
                      </span>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 800 }}>Thursday Masters Swim</div>
                    <div style={{ fontSize: 15, color: "#64748b" }}>
                      <strong>When:</strong> Thu, 6:00 AM &nbsp;&middot;&nbsp;{" "}
                      <strong>Where:</strong> Civic Aquatics Center &nbsp;&middot;&nbsp;{" "}
                      <strong>Roster:</strong> {registered ? "15" : "14"} registered (
                      {registered ? "9" : "10"} of 24 spots left)
                    </div>
                  </div>
                  <div>
                    {registered ? (
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          transform: `scale(${interpolate(regBounce, [0, 1], [0.85, 1])})`,
                        }}
                      >
                        <span
                          style={{
                            background: "#dcfce7",
                            color: "#166534",
                            padding: "9px 16px",
                            borderRadius: 999,
                            fontSize: 15,
                            fontWeight: 800,
                          }}
                        >
                          &#10003; Registered
                        </span>
                        <span
                          style={{
                            border: "1px solid #cbd5e1",
                            padding: "8px 14px",
                            borderRadius: 8,
                            fontSize: 14,
                            fontWeight: 600,
                          }}
                        >
                          Unregister
                        </span>
                      </div>
                    ) : (
                      <div
                        style={{
                          background: "#0284c7",
                          color: "#ffffff",
                          padding: "11px 24px",
                          borderRadius: 10,
                          fontSize: 16,
                          fontWeight: 700,
                        }}
                      >
                        Register
                      </div>
                    )}
                  </div>
                </div>

                {/* Card 2: Saturday Group Ride (fades smoothly when Bike toggled off!) */}
                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 14,
                    padding: "20px 24px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    opacity: bikeToggledOff ? 0.16 : 1,
                    transform: bikeToggledOff ? "scale(0.985)" : "scale(1)",
                  }}
                >
                  <div style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", gap: 8 }}>
                      <span
                        style={{
                          background: "rgba(21,128,61,0.14)",
                          color: "#15803d",
                          padding: "3px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                          textTransform: "uppercase",
                        }}
                      >
                        Bike
                      </span>
                      <span
                        style={{
                          background: "#dcfce7",
                          color: "#166534",
                          padding: "3px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        FREE FOR MEMBERS
                      </span>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 800 }}>Saturday Coastal Group Ride (42 mi)</div>
                    <div style={{ fontSize: 15, color: "#64748b" }}>
                      <strong>When:</strong> Sat, 7:30 AM &nbsp;&middot;&nbsp;{" "}
                      <strong>Where:</strong> Coffee Roasters Trailhead &nbsp;&middot;&nbsp;{" "}
                      <strong>Roster:</strong> 19 going (A / B / C pace groups)
                    </div>
                  </div>
                  <div
                    style={{
                      background: "#dcfce7",
                      color: "#166534",
                      padding: "9px 16px",
                      borderRadius: 999,
                      fontSize: 15,
                      fontWeight: 800,
                    }}
                  >
                    &#10003; Registered
                  </div>
                </div>

                {/* Card 3: Track Intervals */}
                <div
                  style={{
                    background: "#ffffff",
                    border: "1px solid #e2e8f0",
                    borderRadius: 14,
                    padding: "20px 24px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div style={{ display: "grid", gap: 6 }}>
                    <div style={{ display: "flex", gap: 8 }}>
                      <span
                        style={{
                          background: "rgba(234,88,12,0.14)",
                          color: "#ea580c",
                          padding: "3px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                          textTransform: "uppercase",
                        }}
                      >
                        Run
                      </span>
                      <span
                        style={{
                          background: "#fef3c7",
                          color: "#92400e",
                          padding: "3px 10px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        $15 CLINIC
                      </span>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 800 }}>
                      Tuesday Track Night — 6&times;800m Threshold Intervals
                    </div>
                    <div style={{ fontSize: 15, color: "#64748b" }}>
                      <strong>When:</strong> Tue, 6:15 PM &nbsp;&middot;&nbsp;{" "}
                      <strong>Where:</strong> Community Track &nbsp;&middot;&nbsp;{" "}
                      <strong>Roster:</strong> 22 registered (Waitlist automatic when full)
                    </div>
                  </div>
                  <div
                    style={{
                      background: "#0284c7",
                      color: "#ffffff",
                      padding: "11px 22px",
                      borderRadius: 10,
                      fontSize: 15,
                      fontWeight: 700,
                    }}
                  >
                    Register &amp; Pay ($15)
                  </div>
                </div>
              </div>

              <AnimatedCursor
                x={cursorX}
                y={cursorY}
                clicking={clicking}
                opacity={cursorOpacity}
              />
            </div>
          </BrowserWindow>
        </div>

        <BottomCaption
          items={[
            "Passwordless Magic Links & Passkeys",
            "Automatic Waitlists",
            "Private Apple & Google Calendar Feeds",
            "Stripe Event Payments",
          ]}
        />
      </div>
    </Stage>
  );
};
