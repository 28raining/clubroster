import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { MONO_STACK, SceneKicker, Stage } from "../ui";

const PROMPT_TEXT = "Build and deploy a website for my club using github.com/28raining/clubroster";

export const DeployScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 16 } });
  const typedCount = Math.floor(
    interpolate(frame, [16, 76], [0, PROMPT_TEXT.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }),
  );

  const cards = [
    {
      title: "Cloudflare Free",
      price: "$0/mo",
      badgeColor: "#38bdf8",
      desc: "Fast global hosting + 5 GB member database + 100k daily visits. Holds tens of thousands of members.",
      delay: 68,
    },
    {
      title: "Resend Free",
      price: "$0/mo",
      badgeColor: "#34d399",
      desc: "3,000 emails/mo (up to 100/day) default — or upgrade to Cloudflare $5/mo all-in-one for no daily cap.",
      delay: 82,
    },
    {
      title: "Stripe Billing",
      price: "Pay-as-you-go",
      badgeColor: "#a78bfa",
      desc: "Memberships, Early Bird tiers, paid clinics, nonprofit donations & self-serve card updates.",
      delay: 96,
    },
  ];

  return (
    <Stage accent="rgba(14, 165, 233, 0.22)" secondaryAccent="rgba(52, 211, 153, 0.16)">
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: "48px 110px",
          gap: 34,
        }}
      >
        <div
          style={{
            textAlign: "center",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 16,
            opacity: headerIn,
          }}
        >
          <SceneKicker label="Launch in Minutes" />
          <div style={{ fontSize: 60, fontWeight: 800, letterSpacing: "-0.03em" }}>
            Design It Yourself — or Let AI Launch It for You
          </div>
        </div>

        {/* AI Prompt Box */}
        <div
          style={{
            width: 1360,
            background: "rgba(15, 23, 42, 0.9)",
            border: "1px solid rgba(56, 189, 248, 0.35)",
            borderRadius: 18,
            padding: "24px 30px",
            boxShadow: "0 24px 60px rgba(0,0,0,0.45)",
          }}
        >
          <div style={{ fontSize: 15, color: "#94a3b8", fontWeight: 700, marginBottom: 10 }}>
            CLAUDE CODE &middot; CODEX &middot; ANTIGRAVITY
          </div>
          <div
            style={{
              fontFamily: MONO_STACK,
              fontSize: 24,
              color: "#f8fafc",
              lineHeight: 1.45,
            }}
          >
            <span style={{ color: "#38bdf8" }}>&gt; </span>
            &ldquo;{PROMPT_TEXT.slice(0, typedCount)}
            <span style={{ opacity: frame % 18 < 9 ? 1 : 0, color: "#38bdf8" }}>|</span>&rdquo;
          </div>
        </div>

        {/* 3 Stack Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24, width: 1360 }}>
          {cards.map((c) => {
            const prog = spring({ frame: frame - c.delay, fps, config: { damping: 16 } });
            return (
              <div
                key={c.title}
                style={{
                  background: "rgba(15, 23, 42, 0.85)",
                  border: "1px solid rgba(148, 163, 184, 0.22)",
                  borderRadius: 18,
                  padding: "26px 26px",
                  display: "grid",
                  gap: 12,
                  opacity: prog,
                  transform: `translateY(${interpolate(prog, [0, 1], [28, 0])}px)`,
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: 24 }}>{c.title}</strong>
                  <span
                    style={{
                      padding: "4px 12px",
                      borderRadius: 99,
                      background: "rgba(255,255,255,0.08)",
                      color: c.badgeColor,
                      fontSize: 16,
                      fontWeight: 800,
                    }}
                  >
                    {c.price}
                  </span>
                </div>
                <div style={{ fontSize: 18, color: "#94a3b8", lineHeight: 1.5 }}>{c.desc}</div>
              </div>
            );
          })}
        </div>
      </div>
    </Stage>
  );
};
