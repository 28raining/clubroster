import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SceneKicker, Stage } from "../ui";

const ATHLETES = [
  { name: "Maya Chen", status: "Active Member", waiver: "Waiver OK", initialChecked: true },
  { name: "Owen Kim", status: "Active Member", waiver: "Waiver OK", checkAt: 52 },
  { name: "Taylor Walkup", status: "Walk-Up Guest", waiver: "Waiver OK", checkAt: 96, walkup: true },
  { name: "Sam Patel", status: "Active Member", waiver: "Waiver OK", initialChecked: true },
  { name: "Priya Nair", status: "Active Member", waiver: "Waiver OK", initialChecked: true },
  { name: "Marcus Bell", status: "Active Member", waiver: "Waiver OK", initialChecked: false },
];

export const CoachScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const leftIn = spring({ frame, fps, config: { damping: 16 } });
  const phoneIn = spring({ frame: frame - 8, fps, config: { damping: 14 } });
  const slackPop = spring({ frame: frame - 130, fps, config: { damping: 14 } });

  const checkedCount =
    10 + (frame >= 52 ? 1 : 0) + (frame >= 96 ? 1 : 0);

  return (
    <Stage accent="rgba(16, 185, 129, 0.22)" secondaryAccent="rgba(2, 132, 199, 0.18)">
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "56px 120px",
          gap: 80,
        }}
      >
        {/* Left Copy */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            gap: 24,
            opacity: leftIn,
            transform: `translateX(${interpolate(leftIn, [0, 1], [-28, 0])}px)`,
          }}
        >
          <SceneKicker label="For Coaches · /coach" color="#34d399" />
          <div
            style={{
              fontSize: 64,
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
            }}
          >
            Built for the pool deck, track &amp; trailhead.
          </div>
          <div style={{ fontSize: 26, color: "#94a3b8", lineHeight: 1.5, maxWidth: 680 }}>
            Open on any phone — no app store download needed. Check membership &amp; waiver badges
            at a glance, tap to check in, add walk-ups in two taps, and post the week&apos;s workout
            straight to Slack.
          </div>

          <div style={{ display: "grid", gap: 14, marginTop: 8 }}>
            {[
              "Instant active / expired & waiver status badges",
              "Add walk-up club members or guests mid-session",
              "Write session workouts & post directly to Slack (Free plan)",
            ].map((point) => (
              <div
                key={point}
                style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 22, fontWeight: 600 }}
              >
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 999,
                    background: "rgba(52, 211, 153, 0.18)",
                    color: "#34d399",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 16,
                    fontWeight: 800,
                  }}
                >
                  &#10003;
                </span>
                <span>{point}</span>
              </div>
            ))}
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
            transform: `translateY(${interpolate(phoneIn, [0, 1], [44, 0])}px)`,
            opacity: phoneIn,
            position: "relative",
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
                padding: "22px 20px 16px",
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
                padding: "12px 18px",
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

            {/* Workout Card */}
            <div style={{ padding: "14px 16px 6px" }}>
              <div
                style={{
                  background: "#fff",
                  border: "1px solid #e2e8f0",
                  borderLeft: "4px solid #0284c7",
                  borderRadius: 12,
                  padding: "12px 14px",
                  fontSize: 13,
                  lineHeight: 1.45,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                  <strong style={{ fontSize: 12, textTransform: "uppercase", color: "#475569" }}>
                    Session Workout
                  </strong>
                  <span
                    style={{
                      background: "#dcfce7",
                      color: "#166534",
                      padding: "2px 8px",
                      borderRadius: 99,
                      fontSize: 11,
                      fontWeight: 700,
                      opacity: slackPop,
                    }}
                  >
                    Posted to #swim
                  </span>
                </div>
                Warmup: 400 easy &middot; Main: 10&times;100 @ 1:45 &middot; Cooldown: 200
              </div>
            </div>

            {/* Roster Rows */}
            <div style={{ padding: "10px 16px", display: "grid", gap: 10 }}>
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
                      padding: "12px 14px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      transform: `scale(${interpolate(pulse, [0, 1], [0.96, 1])})`,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 16, fontWeight: 700 }}>{a.name}</div>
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
                        padding: "9px 14px",
                        borderRadius: 9,
                        fontSize: 13,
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

          {/* Floating Slack Toast */}
          <div
            style={{
              position: "absolute",
              left: -120,
              bottom: 58,
              background: "#0f172a",
              border: "1px solid rgba(52, 211, 153, 0.45)",
              color: "#fff",
              padding: "14px 18px",
              borderRadius: 14,
              boxShadow: "0 20px 50px rgba(0,0,0,0.45)",
              display: "flex",
              alignItems: "center",
              gap: 12,
              opacity: slackPop,
              transform: `translateY(${interpolate(slackPop, [0, 1], [24, 0])}px)`,
              width: 340,
            }}
          >
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                background: "#059669",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontWeight: 800,
                fontSize: 18,
                flexShrink: 0,
              }}
            >
              #
            </div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700 }}>Posted to Slack (#swim)</div>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>
                Thu Masters Swim workout shared!
              </div>
            </div>
          </div>
        </div>
      </div>
    </Stage>
  );
};
