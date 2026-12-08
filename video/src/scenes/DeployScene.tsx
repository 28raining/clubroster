import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { MONO_STACK, SceneKicker, Stage } from "../ui";

const PROMPT_TEXT = "Build and deploy a website for my club using github.com/28raining/clubroster";

export const DeployScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const headerIn = spring({ frame, fps, config: { damping: 16 } });
  const leftIn = spring({ frame: frame - 10, fps, config: { damping: 16 } });
  const rightIn = spring({ frame: frame - 20, fps, config: { damping: 16 } });

  const typedCount = Math.floor(
    interpolate(frame, [24, 82], [0, PROMPT_TEXT.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }),
  );

  const stackCards = [
    {
      title: "Cloudflare Free",
      price: "$0/mo",
      color: "#38bdf8",
      desc: "Workers + 5 GB D1 DB + 100k daily visits",
      delay: 72,
    },
    {
      title: "Resend Free",
      price: "$0/mo",
      color: "#34d399",
      desc: "3,000 emails/mo (or Cloudflare $5/mo all-in-one)",
      delay: 86,
    },
    {
      title: "Stripe",
      price: "Pay-as-you-go",
      color: "#a78bfa",
      desc: "Dues, clinics, donations & self-serve card portal",
      delay: 100,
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
          padding: "42px 84px",
          gap: 30,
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
          }}
        >
          <SceneKicker label="Zero Lock-In · Drop-In Web Components" />
          <div style={{ fontSize: 56, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.1 }}>
            Build Your Website Any Way You Like
          </div>
          <div style={{ fontSize: 24, color: "#94a3b8", maxWidth: 1120 }}>
            ClubRoster is just drop-in HTML components — use your own CSS, any framework, or let AI
            design a brand-new site while ClubRoster powers auth, calendar, payments &amp; MCP behind
            the scenes.
          </div>
        </div>

        {/* Split: Left Drop-In HTML Components | Right AI Prompt + $0/mo Stack */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1.02fr 0.98fr",
            gap: 28,
            width: 1640,
            alignItems: "stretch",
          }}
        >
          {/* Left: Drop-in HTML Component Code Card */}
          <div
            style={{
              background: "#0f172a",
              border: "1px solid rgba(56, 189, 248, 0.32)",
              borderRadius: 20,
              overflow: "hidden",
              boxShadow: "0 28px 70px rgba(0,0,0,0.45)",
              display: "flex",
              flexDirection: "column",
              opacity: leftIn,
              transform: `translateY(${interpolate(leftIn, [0, 1], [24, 0])}px)`,
            }}
          >
            <div
              style={{
                background: "#111c33",
                padding: "14px 20px",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span style={{ fontFamily: MONO_STACK, fontSize: 15, color: "#cbd5e1", fontWeight: 700 }}>
                site/calendar.html &mdash; Pure Static HTML + CSS
              </span>
              <span
                style={{
                  background: "rgba(56, 189, 248, 0.16)",
                  color: "#7dd3fc",
                  padding: "3px 10px",
                  borderRadius: 99,
                  fontSize: 12,
                  fontWeight: 800,
                }}
              >
                Zero Framework Lock-In
              </span>
            </div>

            <div
              style={{
                padding: "22px 26px",
                fontFamily: MONO_STACK,
                fontSize: 18,
                lineHeight: 1.7,
                color: "#e2e8f0",
                flex: 1,
              }}
            >
              <div>
                <span style={{ color: "#64748b" }}>&lt;!-- 1. Include the zero-dependency SDK --&gt;</span>
              </div>
              <div>
                <span style={{ color: "#38bdf8" }}>&lt;script</span>{" "}
                <span style={{ color: "#a78bfa" }}>src</span>=
                <span style={{ color: "#34d399" }}>&quot;/sdk/clubroster.js&quot;</span>{" "}
                <span style={{ color: "#a78bfa" }}>defer</span>
                <span style={{ color: "#38bdf8" }}>&gt;&lt;/script&gt;</span>
              </div>
              <div style={{ height: 14 }} />
              <div>
                <span style={{ color: "#64748b" }}>&lt;!-- 2. Drop components anywhere in YOUR design --&gt;</span>
              </div>
              <div>
                <span style={{ color: "#38bdf8" }}>&lt;nav&gt;</span>
                <span style={{ color: "#fbbf24" }}>&lt;cr-auth&gt;&lt;/cr-auth&gt;</span>
                <span style={{ color: "#38bdf8" }}>&lt;/nav&gt;</span>
              </div>
              <div>
                <span style={{ color: "#fbbf24" }}>&lt;cr-calendar&gt;&lt;/cr-calendar&gt;</span>
              </div>
              <div>
                <span style={{ color: "#fbbf24" }}>&lt;cr-join&gt;&lt;/cr-join&gt;</span>
              </div>
              <div>
                <span style={{ color: "#fbbf24" }}>&lt;cr-members-only&gt;</span>
                <span style={{ color: "#cbd5e1" }}>...your perks HTML...</span>
                <span style={{ color: "#fbbf24" }}>&lt;/cr-members-only&gt;</span>
              </div>
              <div>
                <span style={{ color: "#fbbf24" }}>&lt;cr-board&gt;&lt;/cr-board&gt;</span>{" "}
                <span style={{ color: "#fbbf24" }}>&lt;cr-contact&gt;&lt;/cr-contact&gt;</span>
              </div>
              <div style={{ height: 14 }} />
              <div>
                <span style={{ color: "#64748b" }}>&lt;!-- 3. Theme with CSS variables --&gt;</span>
              </div>
              <div>
                <span style={{ color: "#a78bfa" }}>:root</span> &#123;{" "}
                <span style={{ color: "#38bdf8" }}>--cr-accent</span>:{" "}
                <span style={{ color: "#34d399" }}>#0284c7</span>; &#125;
              </div>
            </div>
          </div>

          {/* Right: AI Prompt + $0/mo Stack */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 18,
              opacity: rightIn,
              transform: `translateY(${interpolate(rightIn, [0, 1], [24, 0])}px)`,
            }}
          >
            <div
              style={{
                background: "rgba(15, 23, 42, 0.92)",
                border: "1px solid rgba(148, 163, 184, 0.25)",
                borderRadius: 18,
                padding: "20px 24px",
              }}
            >
              <div style={{ fontSize: 13, color: "#94a3b8", fontWeight: 800, marginBottom: 8 }}>
                OR ASK CLAUDE CODE &middot; CODEX &middot; ANTIGRAVITY
              </div>
              <div style={{ fontFamily: MONO_STACK, fontSize: 19, color: "#f8fafc", lineHeight: 1.5 }}>
                <span style={{ color: "#38bdf8" }}>&gt; </span>
                &ldquo;{PROMPT_TEXT.slice(0, typedCount)}
                <span style={{ opacity: frame % 16 < 8 ? 1 : 0, color: "#38bdf8" }}>|</span>&rdquo;
              </div>
            </div>

            <div style={{ display: "grid", gap: 14, flex: 1 }}>
              {stackCards.map((c) => {
                const prog = spring({ frame: frame - c.delay, fps, config: { damping: 16 } });
                return (
                  <div
                    key={c.title}
                    style={{
                      background: "rgba(15, 23, 42, 0.85)",
                      border: "1px solid rgba(148, 163, 184, 0.22)",
                      borderRadius: 16,
                      padding: "18px 22px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 16,
                      opacity: prog,
                      transform: `translateY(${interpolate(prog, [0, 1], [18, 0])}px)`,
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 21 }}>{c.title}</strong>
                      <div style={{ fontSize: 16, color: "#94a3b8", marginTop: 4 }}>{c.desc}</div>
                    </div>
                    <span
                      style={{
                        padding: "6px 14px",
                        borderRadius: 99,
                        background: "rgba(255,255,255,0.08)",
                        color: c.color,
                        fontSize: 16,
                        fontWeight: 800,
                        whiteSpace: "nowrap",
                      }}
                    >
                      {c.price}
                    </span>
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
