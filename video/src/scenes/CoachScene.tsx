import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SceneKicker, Stage } from "../ui";

const ATHLETES = [
  { name: "Maya Chen", status: "Active Member", waiver: "Waiver OK", initialChecked: true },
  { name: "Owen Kim", status: "Active Member", waiver: "Waiver OK", checkAt: 42 },
  { name: "Taylor Walkup", status: "Walk-Up Guest", waiver: "Waiver OK", checkAt: 76, walkup: true },
  { name: "Sam Patel", status: "Active Member", waiver: "Waiver OK", initialChecked: true },
  { name: "Priya Nair", status: "Active Member", waiver: "Waiver OK", initialChecked: true },
];

export const CoachScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftIn = spring({ frame, fps, config: { damping: 16 } });
  const phoneIn = spring({ frame: frame - 8, fps, config: { damping: 14 } });
  const slackCardIn = spring({ frame: frame - 96, fps, config: { damping: 14 } });

  const checkedCount = 10 + (frame >= 42 ? 1 : 0) + (frame >= 76 ? 1 : 0);
  const postedToSlack = frame >= 92;

  return (
    <Stage accent="rgba(16, 185, 129, 0.22)" secondaryAccent="rgba(74, 21, 75, 0.28)">
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "46px 96px",
          gap: 56,
        }}
      >
        {/* Left Side: Coach Deck + Prominent Slack Integration Card */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 20,
            opacity: leftIn,
            transform: `translateX(${interpolate(leftIn, [0, 1], [-24, 0])}px)`,
          }}
        >
          <SceneKicker label="Coach Deck (/coach) + Slack Integration" color="#34d399" />
          <div
            style={{
              fontSize: 56,
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
            }}
          >
            Mobile Poolside Check-In &amp; Automatic Slack Workouts
          </div>
          <div style={{ fontSize: 22, color: "#94a3b8", lineHeight: 1.48, maxWidth: 680 }}>
            Check athletes in, add walk-ups in two taps, and post weekly workouts straight into
            your club&apos;s Slack channels — routed automatically by sport (works on Slack&apos;s
            Free plan!).
          </div>

          {/* Dedicated Slack Channel Preview Card */}
          <div
            style={{
              width: "100%",
              maxWidth: 690,
              background: "#1a1d21",
              border: "1px solid rgba(255, 255, 255, 0.16)",
              borderRadius: 16,
              overflow: "hidden",
              boxShadow: "0 24px 60px rgba(0, 0, 0, 0.45)",
              opacity: slackCardIn,
              transform: `translateY(${interpolate(slackCardIn, [0, 1], [24, 0])}px)`,
              marginTop: 6,
            }}
          >
            {/* Slack Header */}
            <div
              style={{
                background: "#350d36",
                padding: "12px 18px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    background: "linear-gradient(135deg, #36c5f0 0%, #2eb67d 45%, #ecb22e 75%, #e01e5a 100%)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 900,
                    fontSize: 15,
                    color: "#fff",
                  }}
                >
                  #
                </span>
                <strong style={{ fontSize: 16, color: "#fff" }}>Slack &middot; #swim-workouts</strong>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                {["#swim", "#track", "#bike"].map((ch) => (
                  <span
                    key={ch}
                    style={{
                      background: ch === "#swim" ? "rgba(54, 197, 240, 0.25)" : "rgba(255,255,255,0.1)",
                      color: ch === "#swim" ? "#7dd3fc" : "#cbd5e1",
                      padding: "2px 8px",
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {ch}
                  </span>
                ))}
              </div>
            </div>

            {/* Slack Message Body */}
            <div style={{ padding: "16px 20px", display: "grid", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    background: "#0284c7",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 800,
                    fontSize: 15,
                    color: "#fff",
                  }}
                >
                  CR
                </span>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <strong style={{ fontSize: 15, color: "#f8fafc" }}>ClubRoster</strong>
                    <span
                      style={{
                        background: "rgba(255,255,255,0.12)",
                        color: "#cbd5e1",
                        fontSize: 10,
                        fontWeight: 800,
                        padding: "2px 6px",
                        borderRadius: 4,
                      }}
                    >
                      APP
                    </span>
                    <span style={{ fontSize: 12, color: "#94a3b8" }}>Just now</span>
                  </div>
                </div>
              </div>

              <div
                style={{
                  borderLeft: "4px solid #36c5f0",
                  paddingLeft: 14,
                  display: "grid",
                  gap: 6,
                }}
              >
                <div style={{ fontSize: 16, fontWeight: 800, color: "#ffffff" }}>
                  Thursday Masters Swim &middot; Thu 6:00 AM @ Civic Aquatics
                </div>
                <div style={{ fontSize: 14, color: "#cbd5e1", lineHeight: 1.5 }}>
                  <strong>Warmup:</strong> 400 easy &middot; <strong>Main Set:</strong> 10&times;100m @ 1:45 &middot;{" "}
                  <strong>Cooldown:</strong> 200
                </div>
                <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
                  <span style={{ color: "#36c5f0", fontSize: 13, fontWeight: 700 }}>
                    Register on Club Calendar &rarr;
                  </span>
                  <span style={{ color: "#94a3b8", fontSize: 13 }}>
                    &middot; Works on Slack Free Plan (Incoming Webhooks)
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 16, fontWeight: 600, color: "#cbd5e1" }}>
            <span>&#10003; Free Slack Plan Webhooks</span>
            <span>&#10003; Auto-routed by Sport Category</span>
            <span>&#10003; Member-Only &ldquo;Join Club Slack&rdquo; Button</span>
          </div>
        </div>

        {/* Right iPhone Frame */}
        <div
          style={{
            width: 440,
            height: 860,
            borderRadius: 52,
            background: "#0f172a",
            padding: 14,
            boxShadow: "0 40px 100px rgba(0,0,0,0.6), 0 0 0 2px rgba(255,255,255,0.14)",
            transform: `translateY(${interpolate(phoneIn, [0, 1], [40, 0])}px)`,
            opacity: phoneIn,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              width: "100%",
              height: "100%",
              borderRadius: 40,
              background: "#f8fafc",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              color: "#0f172a",
            }}
          >
            {/* Mobile Header */}
            <div
              style={{
                background: "#0f172a",
                color: "#fff",
                padding: "20px 20px 14px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ fontSize: 11, color: "#38bdf8", fontWeight: 700, textTransform: "uppercase" }}>
                  Coach Poolside Deck
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>
                  Thu Masters Swim
                </div>
              </div>
              <div
                style={{
                  background: "#0284c7",
                  color: "#fff",
                  padding: "7px 12px",
                  borderRadius: 8,
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                + Walk-Up
              </div>
            </div>

            {/* Session Stats */}
            <div
              style={{
                background: "#fff",
                padding: "11px 18px",
                borderBottom: "1px solid #e2e8f0",
                display: "flex",
                justifyContent: "space-between",
                fontSize: 14,
                fontWeight: 700,
              }}
            >
              <span>Civic Aquatics</span>
              <span style={{ color: "#059669" }}>Checked In: {checkedCount} / 14</span>
            </div>

            {/* Workout Card + Post to Slack button */}
            <div style={{ padding: "12px 16px 4px" }}>
              <div
                style={{
                  background: "#fff",
                  border: "1px solid #e2e8f0",
                  borderLeft: "4px solid #0284c7",
                  borderRadius: 12,
                  padding: "11px 13px",
                  display: "grid",
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12, lineHeight: 1.4, color: "#1e293b" }}>
                  <strong>Workout:</strong> 400 easy &middot; 10&times;100m @ 1:45 &middot; 200 cd
                </div>
                <div
                  style={{
                    background: postedToSlack ? "#059669" : "#4a154b",
                    color: "#fff",
                    padding: "7px 12px",
                    borderRadius: 8,
                    fontSize: 12,
                    fontWeight: 700,
                    textAlign: "center",
                  }}
                >
                  {postedToSlack ? "✓ Posted to Slack (#swim-workouts)" : "Save & Post to Slack (#swim)"}
                </div>
              </div>
            </div>

            {/* Roster Rows */}
            <div style={{ padding: "10px 16px", display: "grid", gap: 9 }}>
              {ATHLETES.map((a) => {
                const isChecked =
                  Boolean(a.initialChecked) || (a.checkAt !== undefined && frame >= a.checkAt);
                const pulse =
                  a.checkAt !== undefined && frame >= a.checkAt
                    ? spring({ frame: frame - a.checkAt, fps, config: { damping: 12 } })
                    : 1;
                return (
                  <div
                    key={a.name}
                    style={{
                      background: isChecked ? "#f0fdf4" : "#ffffff",
                      border: `1.5px solid ${isChecked ? "#86efac" : "#e2e8f0"}`,
                      borderRadius: 12,
                      padding: "11px 13px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      transform: `scale(${interpolate(pulse, [0, 1], [0.96, 1])})`,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{a.name}</div>
                      <div style={{ display: "flex", gap: 5, marginTop: 4 }}>
                        <span
                          style={{
                            background: a.walkup ? "#e0f2fe" : "#dcfce7",
                            color: a.walkup ? "#0369a1" : "#166534",
                            padding: "2px 7px",
                            borderRadius: 99,
                            fontSize: 10,
                            fontWeight: 700,
                            textTransform: "uppercase",
                          }}
                        >
                          {a.status}
                        </span>
                        <span
                          style={{
                            background: "#dcfce7",
                            color: "#166534",
                            padding: "2px 7px",
                            borderRadius: 99,
                            fontSize: 10,
                            fontWeight: 700,
                            textTransform: "uppercase",
                          }}
                        >
                          {a.waiver}
                        </span>
                      </div>
                    </div>
                    <div
                      style={{
                        background: isChecked ? "#059669" : "#ffffff",
                        color: isChecked ? "#ffffff" : "#0f172a",
                        border: isChecked ? "none" : "1px solid #cbd5e1",
                        padding: "8px 12px",
                        borderRadius: 8,
                        fontSize: 12,
                        fontWeight: 700,
                      }}
                    >
                      {isChecked ? "Checked In" : "Check In"}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </Stage>
  );
};
