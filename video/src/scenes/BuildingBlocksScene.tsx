import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { BottomCaption, SceneKicker, Stage } from "../ui";

const WE_BRING = [
  {
    title: "Ready-to-Use Club Components",
    desc: "Passwordless sign-in, join forms, member area, directory, donations & board roster.",
  },
  {
    title: "Member Database & Digital Waivers",
    desc: "Active/expired tracking, custom profile fields, automatic backups & instant exports.",
  },
  {
    title: "Training Calendar & Waitlists",
    desc: "Recurring series, sport filters, monthly grid view, paid clinics & Apple/Google feeds.",
  },
  {
    title: "Club Emails, Slack & Built-In MCP",
    desc: "Newsletters with preview, poolside Coach Deck, Slack workouts & AI control via MCP.",
  },
];

const YOU_BRING = [
  {
    title: "Your Brand, Design & Story",
    desc: "Make your homepage, colors, photos, and sponsors look unmistakably like your club.",
  },
  {
    title: "Build It Any Way You Like",
    desc: "Write plain static pages, use your favorite framework, or let an AI assistant design it.",
  },
  {
    title: "Your Domain & Community",
    desc: "Keep your existing web address, training culture, coaches, and volunteer board.",
  },
  {
    title: "100% Ownership",
    desc: "Your code, your member list, your hosting account — zero lock-in, starting at $0/mo.",
  },
];

export const BuildingBlocksScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 16 } });
  const leftCardIn = spring({ frame: frame - 8, fps, config: { damping: 16 } });
  const plusIn = spring({ frame: frame - 18, fps, config: { damping: 14 } });
  const rightCardIn = spring({ frame: frame - 22, fps, config: { damping: 16 } });

  return (
    <Stage accent="rgba(56, 189, 248, 0.24)" secondaryAccent="rgba(16, 185, 129, 0.2)">
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "42px 84px 38px",
        }}
      >
        <div
          style={{
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 14,
            opacity: headerIn,
            transform: `translateY(${interpolate(headerIn, [0, 1], [18, 0])}px)`,
          }}
        >
          <SceneKicker label="Modular by Design" color="#38bdf8" />
          <div style={{ fontSize: 60, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.08 }}>
            We Bring the Building Blocks. You Bring Your Club.
          </div>
        </div>

        {/* Two balanced columns with glowing "+" connector */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 72px 1fr",
            alignItems: "center",
            width: 1640,
            gap: 8,
          }}
        >
          {/* Left: We Bring */}
          <div
            style={{
              background: "rgba(15, 23, 42, 0.9)",
              border: "1.5px solid rgba(56, 189, 248, 0.38)",
              borderRadius: 22,
              padding: "28px 32px",
              boxShadow: "0 28px 70px rgba(0, 0, 0, 0.45)",
              display: "grid",
              gap: 18,
              opacity: leftCardIn,
              transform: `translateX(${interpolate(leftCardIn, [0, 1], [-28, 0])}px)`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 28, fontWeight: 800, color: "#7dd3fc" }}>
                We Bring the Engine
              </span>
              <span
                style={{
                  background: "rgba(56, 189, 248, 0.16)",
                  color: "#7dd3fc",
                  padding: "4px 12px",
                  borderRadius: 99,
                  fontSize: 13,
                  fontWeight: 800,
                  textTransform: "uppercase",
                }}
              >
                ClubRoster
              </span>
            </div>

            {WE_BRING.map((item, idx) => {
              const rowIn = spring({ frame: frame - (16 + idx * 8), fps, config: { damping: 16 } });
              return (
                <div
                  key={item.title}
                  style={{
                    background: "rgba(30, 41, 59, 0.65)",
                    border: "1px solid rgba(148, 163, 184, 0.16)",
                    borderRadius: 14,
                    padding: "14px 18px",
                    opacity: rowIn,
                    transform: `translateY(${interpolate(rowIn, [0, 1], [12, 0])}px)`,
                  }}
                >
                  <div style={{ fontSize: 20, fontWeight: 700, color: "#f8fafc" }}>
                    <span style={{ color: "#38bdf8", marginRight: 10 }}>&#9670;</span>
                    {item.title}
                  </div>
                  <div style={{ fontSize: 15, color: "#94a3b8", marginTop: 4, lineHeight: 1.45 }}>
                    {item.desc}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Center "+" Connector */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              opacity: plusIn,
              transform: `scale(${interpolate(plusIn, [0, 1], [0.5, 1])})`,
            }}
          >
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: 999,
                background: "linear-gradient(135deg, #0284c7, #10b981)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 34,
                fontWeight: 800,
                color: "#ffffff",
                boxShadow: "0 0 36px rgba(56, 189, 248, 0.45)",
              }}
            >
              +
            </div>
          </div>

          {/* Right: You Bring */}
          <div
            style={{
              background: "rgba(15, 23, 42, 0.9)",
              border: "1.5px solid rgba(52, 211, 153, 0.38)",
              borderRadius: 22,
              padding: "28px 32px",
              boxShadow: "0 28px 70px rgba(0, 0, 0, 0.45)",
              display: "grid",
              gap: 18,
              opacity: rightCardIn,
              transform: `translateX(${interpolate(rightCardIn, [0, 1], [28, 0])}px)`,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 28, fontWeight: 800, color: "#34d399" }}>
                You Bring Everything Else
              </span>
              <span
                style={{
                  background: "rgba(52, 211, 153, 0.16)",
                  color: "#34d399",
                  padding: "4px 12px",
                  borderRadius: 99,
                  fontSize: 13,
                  fontWeight: 800,
                  textTransform: "uppercase",
                }}
              >
                Your Site
              </span>
            </div>

            {YOU_BRING.map((item, idx) => {
              const rowIn = spring({ frame: frame - (28 + idx * 8), fps, config: { damping: 16 } });
              return (
                <div
                  key={item.title}
                  style={{
                    background: "rgba(30, 41, 59, 0.65)",
                    border: "1px solid rgba(148, 163, 184, 0.16)",
                    borderRadius: 14,
                    padding: "14px 18px",
                    opacity: rowIn,
                    transform: `translateY(${interpolate(rowIn, [0, 1], [12, 0])}px)`,
                  }}
                >
                  <div style={{ fontSize: 20, fontWeight: 700, color: "#f8fafc" }}>
                    <span style={{ color: "#34d399", marginRight: 10 }}>&#10003;</span>
                    {item.title}
                  </div>
                  <div style={{ fontSize: 15, color: "#94a3b8", marginTop: 4, lineHeight: 1.45 }}>
                    {item.desc}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <BottomCaption
          items={[
            "Drop-In Components",
            "Member Database & Waivers",
            "Calendar, Emails & Slack",
            "Design Your Website Any Way You Want",
          ]}
        />
      </div>
    </Stage>
  );
};
