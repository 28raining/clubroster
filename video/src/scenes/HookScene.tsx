import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { SceneKicker, Stage } from "../ui";

export const HookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const titleIn = spring({ frame, fps, config: { damping: 16 } });
  const strikeProgress = interpolate(frame, [26, 46], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const revealBrand = spring({ frame: frame - 52, fps, config: { damping: 15 } });
  const revealSub = spring({ frame: frame - 68, fps, config: { damping: 16 } });

  return (
    <Stage accent="rgba(14, 165, 233, 0.26)" secondaryAccent="rgba(99, 102, 241, 0.2)">
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "0 120px",
          textAlign: "center",
          gap: 32,
        }}
      >
        <div
          style={{
            opacity: titleIn,
            transform: `translateY(${interpolate(titleIn, [0, 1], [26, 0])}px)`,
          }}
        >
          <div
            style={{
              fontSize: 54,
              fontWeight: 700,
              color: "#cbd5e1",
              letterSpacing: "-0.02em",
              lineHeight: 1.25,
            }}
          >
            Your sports club shouldn&apos;t pay{" "}
            <span style={{ position: "relative", color: "#f87171", display: "inline-block" }}>
              $1,500+/yr
              <span
                style={{
                  position: "absolute",
                  left: -6,
                  right: -6,
                  top: "52%",
                  height: 6,
                  borderRadius: 4,
                  background: "#ef4444",
                  transform: `scaleX(${strikeProgress}) rotate(-2deg)`,
                  transformOrigin: "left center",
                }}
              />
            </span>
            <br />
            for clunky, outdated club software.
          </div>
        </div>

        <div
          style={{
            opacity: revealBrand,
            transform: `scale(${interpolate(revealBrand, [0, 1], [0.9, 1])}) translateY(${interpolate(
              revealBrand,
              [0, 1],
              [24, 0],
            )}px)`,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 18,
            marginTop: 12,
          }}
        >
          <SceneKicker label="Meet ClubRoster" />
          <div
            style={{
              fontSize: 96,
              fontWeight: 800,
              letterSpacing: "-0.04em",
              lineHeight: 1.02,
              background: "linear-gradient(90deg, #ffffff 0%, #7dd3fc 55%, #34d399 100%)",
              WebkitBackgroundClip: "text",
              WebkitTextFillColor: "transparent",
            }}
          >
            ClubRoster
          </div>
        </div>

        <div
          style={{
            opacity: revealSub,
            transform: `translateY(${interpolate(revealSub, [0, 1], [16, 0])}px)`,
            fontSize: 31,
            color: "#94a3b8",
            maxWidth: 1120,
            lineHeight: 1.42,
            fontWeight: 500,
          }}
        >
          Free, open-source club platform.{" "}
          <strong style={{ color: "#ffffff" }}>Manage in the browser or via built-in MCP</strong> —
          starting at <strong style={{ color: "#34d399" }}>$0/month</strong> on Cloudflare.
        </div>
      </div>
    </Stage>
  );
};
