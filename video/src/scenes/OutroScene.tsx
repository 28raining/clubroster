import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { MONO_STACK, Stage } from "../ui";

export const OutroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const logoIn = spring({ frame, fps, config: { damping: 15 } });
  const subIn = spring({ frame: frame - 14, fps, config: { damping: 16 } });
  const pillsIn = spring({ frame: frame - 28, fps, config: { damping: 16 } });

  return (
    <Stage accent="rgba(14, 165, 233, 0.28)" secondaryAccent="rgba(16, 185, 129, 0.22)">
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          gap: 28,
          padding: "0 120px",
        }}
      >
        <div
          style={{
            opacity: logoIn,
            transform: `scale(${interpolate(logoIn, [0, 1], [0.92, 1])})`,
            fontSize: 102,
            fontWeight: 800,
            letterSpacing: "-0.04em",
            background: "linear-gradient(90deg, #ffffff 0%, #7dd3fc 52%, #34d399 100%)",
            WebkitBackgroundClip: "text",
            WebkitTextFillColor: "transparent",
          }}
        >
          ClubRoster
        </div>

        <div
          style={{
            opacity: subIn,
            transform: `translateY(${interpolate(subIn, [0, 1], [18, 0])}px)`,
            fontSize: 36,
            color: "#e2e8f0",
            fontWeight: 600,
            maxWidth: 1040,
            lineHeight: 1.35,
          }}
        >
          Own your website. Own your member list. Keep your club&apos;s budget.
        </div>

        <div
          style={{
            display: "flex",
            gap: 16,
            marginTop: 8,
            opacity: pillsIn,
            transform: `translateY(${interpolate(pillsIn, [0, 1], [16, 0])}px)`,
          }}
        >
          {[
            "MIT Open Source",
            "Start Free ($0/mo)",
            "1-Command Upgrades",
            "Automatic Backups",
          ].map((label) => (
            <span
              key={label}
              style={{
                padding: "10px 20px",
                borderRadius: 999,
                background: "rgba(56, 189, 248, 0.14)",
                border: "1px solid rgba(56, 189, 248, 0.35)",
                color: "#e0f2fe",
                fontSize: 20,
                fontWeight: 700,
              }}
            >
              {label}
            </span>
          ))}
        </div>

        <div
          style={{
            marginTop: 20,
            fontFamily: MONO_STACK,
            fontSize: 26,
            color: "#7dd3fc",
            fontWeight: 700,
            opacity: pillsIn,
          }}
        >
          github.com/28raining/clubroster
        </div>
      </div>
    </Stage>
  );
};
