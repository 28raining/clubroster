import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export const FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Segoe UI", Roboto, sans-serif';
export const MONO_STACK =
  'ui-monospace, "SF Mono", SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export const Stage: React.FC<{
  children: React.ReactNode;
  accent?: string;
  secondaryAccent?: string;
}> = ({
  children,
  accent = "rgba(14, 165, 233, 0.22)",
  secondaryAccent = "rgba(16, 185, 129, 0.14)",
}) => {
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        background: "#070d19",
        backgroundImage: `radial-gradient(circle at 18% 18%, ${accent}, transparent 48%), radial-gradient(circle at 84% 82%, ${secondaryAccent}, transparent 50%)`,
        fontFamily: FONT_STACK,
        color: "#f8fafc",
        position: "relative",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
      }}
    >
      {children}
    </div>
  );
};

export const SceneKicker: React.FC<{ label: string; color?: string }> = ({
  label,
  color = "#38bdf8",
}) => (
  <div
    style={{
      display: "inline-flex",
      alignItems: "center",
      gap: 8,
      padding: "6px 14px",
      borderRadius: 999,
      background: "rgba(56, 189, 248, 0.12)",
      border: "1px solid rgba(56, 189, 248, 0.28)",
      color,
      fontSize: 16,
      fontWeight: 700,
      letterSpacing: "0.06em",
      textTransform: "uppercase",
    }}
  >
    <span
      style={{
        width: 8,
        height: 8,
        borderRadius: 999,
        background: color,
        display: "inline-block",
      }}
    />
    {label}
  </div>
);

export const BrowserWindow: React.FC<{
  url: string;
  children: React.ReactNode;
  width?: number;
  height?: number;
}> = ({ url, children, width = 1520, height = 740 }) => (
  <div
    style={{
      width,
      height,
      background: "#f8fafc",
      borderRadius: 20,
      overflow: "hidden",
      boxShadow: "0 34px 90px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255,255,255,0.12)",
      display: "flex",
      flexDirection: "column",
      color: "#0f172a",
    }}
  >
    <div
      style={{
        height: 46,
        background: "#0f172a",
        display: "flex",
        alignItems: "center",
        padding: "0 18px",
        gap: 14,
        borderBottom: "1px solid rgba(255,255,255,0.08)",
        flexShrink: 0,
      }}
    >
      <div style={{ display: "flex", gap: 8 }}>
        <span style={{ width: 12, height: 12, borderRadius: 99, background: "#f87171" }} />
        <span style={{ width: 12, height: 12, borderRadius: 99, background: "#fbbf24" }} />
        <span style={{ width: 12, height: 12, borderRadius: 99, background: "#34d399" }} />
      </div>
      <div
        style={{
          flex: 1,
          maxWidth: 520,
          margin: "0 auto",
          background: "rgba(255,255,255,0.08)",
          color: "#cbd5e1",
          fontSize: 15,
          fontFamily: MONO_STACK,
          padding: "5px 14px",
          borderRadius: 8,
          textAlign: "center",
        }}
      >
        {url}
      </div>
      <div style={{ width: 52 }} />
    </div>
    <div style={{ flex: 1, overflow: "hidden", position: "relative" }}>{children}</div>
  </div>
);

export const AnimatedCursor: React.FC<{
  x: number;
  y: number;
  clicking?: boolean;
  opacity?: number;
}> = ({ x, y, clicking = false, opacity = 1 }) => {
  const scale = clicking ? 0.85 : 1;
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        opacity,
        transform: `scale(${scale})`,
        transformOrigin: "top left",
        pointerEvents: "none",
        zIndex: 40,
      }}
    >
      {clicking && (
        <div
          style={{
            position: "absolute",
            left: -14,
            top: -14,
            width: 34,
            height: 34,
            borderRadius: 999,
            border: "3px solid #0284c7",
            background: "rgba(2, 132, 199, 0.2)",
          }}
        />
      )}
      <svg width="28" height="32" viewBox="0 0 28 32" fill="none">
        <path
          d="M3 2L24 16.5L14.8 18.2L19 28.5L14.7 30.2L10.5 20L3.5 26.2L3 2Z"
          fill="#0f172a"
          stroke="#ffffff"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};

export const BottomCaption: React.FC<{ items: string[] }> = ({ items }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const prog = spring({ frame: frame - 12, fps, config: { damping: 18 } });
  const y = interpolate(prog, [0, 1], [18, 0]);
  return (
    <div
      style={{
        display: "flex",
        gap: 14,
        justifyContent: "center",
        alignItems: "center",
        flexWrap: "wrap",
        opacity: prog,
        transform: `translateY(${y}px)`,
      }}
    >
      {items.map((txt) => (
        <span
          key={txt}
          style={{
            padding: "8px 16px",
            borderRadius: 999,
            background: "rgba(15, 23, 42, 0.82)",
            border: "1px solid rgba(148, 163, 184, 0.25)",
            color: "#e2e8f0",
            fontSize: 18,
            fontWeight: 600,
          }}
        >
          {txt}
        </span>
      ))}
    </div>
  );
};
