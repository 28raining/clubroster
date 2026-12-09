import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { SceneKicker, Stage } from "../ui";

export const HookScene: React.FC = () => {
  const frame = useCurrentFrame();

  // Frame 0 is fully visible and poster-ready so GitHub's README preview looks crisp immediately!
  const heroScale = interpolate(frame, [0, 120], [1, 1.035], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const glowShift = interpolate(frame, [0, 120], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const badges = [
    "Open Source (MIT)",
    "Built-In MCP Server",
    "Start Free ($0/mo)",
    "You Own Your Data",
  ];

  return (
    <Stage
      accent={`rgba(14, 165, 233, ${0.26 + glowShift * 0.08})`}
      secondaryAccent={`rgba(16, 185, 129, ${0.18 + glowShift * 0.08})`}
    >
      {/* Subtle futuristic grid backdrop */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          backgroundImage:
            "linear-gradient(rgba(148, 163, 184, 0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(148, 163, 184, 0.06) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage: "radial-gradient(circle at 50% 48%, black 25%, transparent 80%)",
          WebkitMaskImage: "radial-gradient(circle at 50% 48%, black 25%, transparent 80%)",
          pointerEvents: "none",
        }}
      />

      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "0 120px",
          textAlign: "center",
          gap: 28,
          transform: `scale(${heroScale})`,
          position: "relative",
        }}
      >
        <SceneKicker label="The Modern Open-Source Club Platform" color="#38bdf8" />

        <div
          style={{
            fontSize: 118,
            fontWeight: 800,
            letterSpacing: "-0.045em",
            lineHeight: 1.0,
            background: "linear-gradient(95deg, #ffffff 0%, #7dd3fc 52%, #34d399 100%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          ClubRoster
        </div>

        <div
          style={{
            fontSize: 38,
            color: "#e2e8f0",
            maxWidth: 1180,
            lineHeight: 1.38,
            fontWeight: 600,
            letterSpacing: "-0.015em",
          }}
        >
          Built for the AI era. Run your sports club from the browser — or straight from your AI
          assistant.
        </div>

        <div
          style={{
            display: "flex",
            gap: 16,
            flexWrap: "wrap",
            justifyContent: "center",
            marginTop: 14,
          }}
        >
          {badges.map((label, idx) => {
            const highlight = interpolate(
              frame,
              [12 + idx * 14, 24 + idx * 14, 42 + idx * 14],
              [0, 1, 0],
              { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
            );
            return (
              <span
                key={label}
                style={{
                  padding: "12px 24px",
                  borderRadius: 999,
                  background: `rgba(56, 189, 248, ${0.12 + highlight * 0.14})`,
                  border: `1.5px solid rgba(56, 189, 248, ${0.32 + highlight * 0.45})`,
                  color: "#f0f9ff",
                  fontSize: 21,
                  fontWeight: 700,
                  boxShadow:
                    highlight > 0.1
                      ? `0 0 ${24 * highlight}px rgba(56, 189, 248, ${0.35 * highlight})`
                      : "none",
                }}
              >
                {label}
              </span>
            );
          })}
        </div>
      </div>
    </Stage>
  );
};
