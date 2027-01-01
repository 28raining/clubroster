import { useEffect, useState } from "react";
import { apiFetch } from "../api";

export type AnalyticsRange = "6m" | "12m" | "all";

export interface ClubAnalyticsResponse {
  range: AnalyticsRange;
  generatedAt: string;
  membershipHistory: Array<{
    month: string;
    label: string;
    activeCount: number;
    newJoins: number;
  }>;
  renewalForecast: Array<{
    month: string;
    label: string;
    expiringCount: number;
  }>;
  revenueHistory: Array<{
    month: string;
    label: string;
    membershipCents: number;
    eventCents: number;
    donationCents: number;
    totalCents: number;
  }>;
  revenueTotals: {
    membershipCents: number;
    eventCents: number;
    donationCents: number;
    totalCents: number;
  };
  attendanceHistory: Array<{
    month: string;
    label: string;
    eventsCount: number;
    registrationsCount: number;
    checkedInCount: number;
  }>;
  attendanceByCategory: Array<{
    category: string;
    eventsCount: number;
    registrationsCount: number;
    checkedInCount: number;
    avgPerEvent: number;
  }>;
  attendanceSummary: {
    eventsCount: number;
    registrationsCount: number;
    checkedInCount: number;
  };
  rosterBreakdown: {
    totalMembers: number;
    activeCount: number;
    expiringNext30Days: number;
    expiredCount: number;
    pendingCount: number;
    canceledCount: number;
    byTier: Array<{ slug: string; name: string; activeCount: number; totalCount: number }>;
    byGender: Array<{ key: string; label: string; activeCount: number; totalCount: number }>;
    engagement: {
      signedIn30d: number;
      signedIn90d: number;
      neverSignedIn: number;
      emailOptInCount: number;
      emailUnsubscribedCount: number;
      emailBouncedCount: number;
    };
  };
}

const TIER_COLORS = ["#0284c7", "#10b981", "#8b5cf6", "#f59e0b", "#ef4444", "#ec4899", "#64748b"];
const CATEGORY_COLORS: Record<string, string> = {
  swim: "#0284c7",
  bike: "#16a34a",
  run: "#ea580c",
  clinic: "#7c3aed",
  social: "#db2777",
  race: "#dc2626",
  volunteer: "#0d9488",
  board: "#475569",
  program: "#ca8a04",
};

function formatDollars(cents: number): string {
  const d = cents / 100;
  if (d >= 1000) {
    return `$${d.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
  }
  return `$${d.toLocaleString(undefined, { minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

function niceMax(val: number): number {
  if (val <= 0) return 4;
  if (val <= 4) return 4;
  const mag = Math.pow(10, Math.floor(Math.log10(val)));
  const norm = val / mag;
  const step = norm <= 1.5 ? 1.5 : norm <= 2 ? 2 : norm <= 3 ? 3 : norm <= 5 ? 5 : 10;
  return Math.ceil(step * mag);
}

function MembershipLineChart({
  data,
}: {
  data: ClubAnalyticsResponse["membershipHistory"];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 720;
  const h = 230;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxActive = niceMax(Math.max(...data.map((d) => Math.max(d.activeCount, d.newJoins)), 1));
  const stepX = data.length > 1 ? plotW / (data.length - 1) : plotW;
  const barW = Math.max(6, Math.min(20, (plotW / Math.max(1, data.length)) * 0.36));

  const xOf = (i: number) => (data.length === 1 ? padL + plotW / 2 : padL + i * stepX);
  const yOf = (v: number) => padT + plotH - (v / maxActive) * plotH;

  const linePts = data.map((d, i) => `${xOf(i).toFixed(1)},${yOf(d.activeCount).toFixed(1)}`).join(" ");
  const areaPath =
    data.length > 0
      ? `M ${xOf(0).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${data
          .map((d, i) => `${xOf(i).toFixed(1)} ${yOf(d.activeCount).toFixed(1)}`)
          .join(" L ")} L ${xOf(data.length - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : "";

  const labelEvery = data.length > 18 ? 3 : data.length > 12 ? 2 : 1;
  const hovered = hoverIdx != null ? data[hoverIdx] : null;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ display: "flex", gap: 14, fontSize: 12, color: "#475569", flexWrap: "wrap" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 12, height: 3, background: "#0284c7", borderRadius: 2, display: "inline-block" }} />
            Active Members
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, background: "#a7f3d0", border: "1px solid #10b981", borderRadius: 2, display: "inline-block" }} />
            New Joins
          </span>
        </div>
        <div style={{ fontSize: 12, color: "#0f172a", fontWeight: 600, minHeight: 18 }}>
          {hovered
            ? `${hovered.label}: ${hovered.activeCount} active · +${hovered.newJoins} new`
            : "Hover any month for details"}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: "100%", height: "auto", display: "block", overflow: "visible" }}
        role="img"
        aria-label="Active members over time chart"
      >
        <defs>
          <linearGradient id="cr-active-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0284c7" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0284c7" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const val = Math.round(maxActive * frac);
          const y = yOf(val);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#e2e8f0" strokeDasharray={frac === 0 ? undefined : "3,3"} />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#64748b">
                {val}
              </text>
            </g>
          );
        })}

        {data.map((d, i) => {
          const bh = (d.newJoins / maxActive) * plotH;
          if (bh <= 0) return null;
          return (
            <rect
              key={`join-${d.month}`}
              x={xOf(i) - barW / 2}
              y={padT + plotH - bh}
              width={barW}
              height={bh}
              rx={2}
              fill="#a7f3d0"
              stroke="#10b981"
              strokeWidth={0.8}
            />
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#cr-active-grad)" />}
        {linePts && (
          <polyline
            fill="none"
            stroke="#0284c7"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={linePts}
          />
        )}

        {data.map((d, i) => {
          const cx = xOf(i);
          const cy = yOf(d.activeCount);
          const isHover = hoverIdx === i;
          return (
            <g
              key={d.month}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              <rect
                x={cx - Math.max(12, stepX / 2)}
                y={padT}
                width={Math.max(24, stepX)}
                height={plotH + padB}
                fill="transparent"
              />
              {isHover && (
                <line x1={cx} y1={padT} x2={cx} y2={padT + plotH} stroke="#94a3b8" strokeDasharray="3,3" />
              )}
              <circle
                cx={cx}
                cy={cy}
                r={isHover ? 5.5 : 3.5}
                fill="#ffffff"
                stroke="#0284c7"
                strokeWidth={2.2}
              />
              {(i % labelEvery === 0 || i === data.length - 1) && (
                <text
                  x={cx}
                  y={h - 10}
                  textAnchor="middle"
                  fontSize="11"
                  fill={isHover ? "#0f172a" : "#64748b"}
                  fontWeight={isHover ? 700 : 400}
                >
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function RevenueStackedChart({
  data,
  totals,
}: {
  data: ClubAnalyticsResponse["revenueHistory"];
  totals: ClubAnalyticsResponse["revenueTotals"];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 440;
  const h = 215;
  const padL = 50;
  const padR = 12;
  const padT = 16;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxCents = niceMax(Math.max(...data.map((d) => d.totalCents), 100));
  const slotW = plotW / Math.max(1, data.length);
  const barW = Math.max(8, Math.min(28, slotW * 0.62));
  const yOf = (c: number) => padT + plotH - (c / maxCents) * plotH;
  const labelEvery = data.length > 12 ? 3 : data.length > 6 ? 2 : 1;
  const hovered = hoverIdx != null ? data[hoverIdx] : null;

  return (
    <div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 12, color: "#475569", marginBottom: 8 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "#0284c7", display: "inline-block" }} />
          Memberships ({formatDollars(totals.membershipCents)})
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "#8b5cf6", display: "inline-block" }} />
          Events ({formatDollars(totals.eventCents)})
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "#10b981", display: "inline-block" }} />
          Donations ({formatDollars(totals.donationCents)})
        </span>
      </div>
      <div style={{ fontSize: 12, fontWeight: 600, color: "#0f172a", minHeight: 18, marginBottom: 4 }}>
        {hovered
          ? `${hovered.label}: ${formatDollars(hovered.totalCents)} total (Mem ${formatDollars(hovered.membershipCents)} · Ev ${formatDollars(hovered.eventCents)} · Don ${formatDollars(hovered.donationCents)})`
          : `Period Total: ${formatDollars(totals.totalCents)}`}
      </div>

      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Revenue over time chart">
        {[0, 0.5, 1].map((frac) => {
          const val = Math.round(maxCents * frac);
          const y = yOf(val);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#e2e8f0" strokeDasharray={frac === 0 ? undefined : "3,3"} />
              <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10.5" fill="#64748b">
                {formatDollars(val)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const x = cx - barW / 2;
          const hMem = (d.membershipCents / maxCents) * plotH;
          const hEv = (d.eventCents / maxCents) * plotH;
          const hDon = (d.donationCents / maxCents) * plotH;
          const baseY = padT + plotH;
          const isHover = hoverIdx === i;
          return (
            <g
              key={d.month}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              <rect x={padL + i * slotW} y={padT} width={slotW} height={plotH + padB} fill={isHover ? "#f8fafc" : "transparent"} />
              {hMem > 0 && <rect x={x} y={baseY - hMem} width={barW} height={hMem} fill="#0284c7" rx={1} />}
              {hEv > 0 && <rect x={x} y={baseY - hMem - hEv} width={barW} height={hEv} fill="#8b5cf6" rx={1} />}
              {hDon > 0 && <rect x={x} y={baseY - hMem - hEv - hDon} width={barW} height={hDon} fill="#10b981" rx={1} />}
              {(i % labelEvery === 0 || i === data.length - 1) && (
                <text x={cx} y={h - 10} textAnchor="middle" fontSize="10.5" fill={isHover ? "#0f172a" : "#64748b"} fontWeight={isHover ? 700 : 400}>
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function RenewalForecastChart({
  data,
}: {
  data: ClubAnalyticsResponse["renewalForecast"];
}) {
  const w = 440;
  const h = 215;
  const padL = 36;
  const padR = 12;
  const padT = 22;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxVal = niceMax(Math.max(...data.map((d) => d.expiringCount), 1));
  const totalExpiring6m = data.reduce((s, d) => s + d.expiringCount, 0);
  const slotW = plotW / Math.max(1, data.length);
  const barW = Math.max(18, Math.min(40, slotW * 0.56));
  const yOf = (v: number) => padT + plotH - (v / maxVal) * plotH;

  return (
    <div>
      <div style={{ fontSize: 12, color: "#475569", marginBottom: 12 }}>
        <strong>{totalExpiring6m}</strong> active membership{totalExpiring6m === 1 ? "" : "s"} scheduled to expire over the next 6 months.
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Upcoming renewal forecast chart">
        {[0, 0.5, 1].map((frac) => {
          const val = Math.round(maxVal * frac);
          const y = yOf(val);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#e2e8f0" strokeDasharray={frac === 0 ? undefined : "3,3"} />
              <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10.5" fill="#64748b">
                {val}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const bh = (d.expiringCount / maxVal) * plotH;
          const y = padT + plotH - bh;
          return (
            <g key={d.month}>
              {bh > 0 && (
                <rect
                  x={cx - barW / 2}
                  y={y}
                  width={barW}
                  height={bh}
                  rx={4}
                  fill={i === 0 ? "#ea580c" : "#f59e0b"}
                />
              )}
              {d.expiringCount > 0 && (
                <text x={cx} y={y - 6} textAnchor="middle" fontSize="11.5" fontWeight={700} fill="#92400e">
                  {d.expiringCount}
                </text>
              )}
              <text x={cx} y={h - 10} textAnchor="middle" fontSize="10.5" fill="#64748b">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function AttendanceMonthlyChart({
  data,
}: {
  data: ClubAnalyticsResponse["attendanceHistory"];
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 440;
  const h = 215;
  const padL = 36;
  const padR = 12;
  const padT = 16;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const maxVal = niceMax(Math.max(...data.map((d) => d.registrationsCount), 1));
  const slotW = plotW / Math.max(1, data.length);
  const barW = Math.max(8, Math.min(26, slotW * 0.58));
  const yOf = (v: number) => padT + plotH - (v / maxVal) * plotH;
  const labelEvery = data.length > 12 ? 3 : data.length > 6 ? 2 : 1;
  const hovered = hoverIdx != null ? data[hoverIdx] : null;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <div style={{ display: "flex", gap: 12, fontSize: 12, color: "#475569" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: "#bae6fd", border: "1px solid #0284c7", display: "inline-block" }} />
            Registered
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: "#16a34a", display: "inline-block" }} />
            Checked In
          </span>
        </div>
        <div style={{ fontSize: 12, fontWeight: 600, color: "#0f172a", minHeight: 18 }}>
          {hovered
            ? `${hovered.label}: ${hovered.registrationsCount} reg · ${hovered.checkedInCount} checked in (${hovered.eventsCount} sessions)`
            : "Hover a month for totals"}
        </div>
      </div>

      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Monthly session attendance chart">
        {[0, 0.5, 1].map((frac) => {
          const val = Math.round(maxVal * frac);
          const y = yOf(val);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#e2e8f0" strokeDasharray={frac === 0 ? undefined : "3,3"} />
              <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10.5" fill="#64748b">
                {val}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const cx = padL + i * slotW + slotW / 2;
          const x = cx - barW / 2;
          const hReg = (d.registrationsCount / maxVal) * plotH;
          const hChk = (d.checkedInCount / maxVal) * plotH;
          const baseY = padT + plotH;
          const isHover = hoverIdx === i;
          return (
            <g
              key={d.month}
              onMouseEnter={() => setHoverIdx(i)}
              onMouseLeave={() => setHoverIdx(null)}
              style={{ cursor: "pointer" }}
            >
              <rect x={padL + i * slotW} y={padT} width={slotW} height={plotH + padB} fill={isHover ? "#f8fafc" : "transparent"} />
              {hReg > 0 && (
                <rect x={x} y={baseY - hReg} width={barW} height={hReg} rx={3} fill="#bae6fd" stroke="#0284c7" strokeWidth={0.8} />
              )}
              {hChk > 0 && (
                <rect x={x + 2} y={baseY - hChk} width={Math.max(4, barW - 4)} height={hChk} rx={2} fill="#16a34a" />
              )}
              {(i % labelEvery === 0 || i === data.length - 1) && (
                <text x={cx} y={h - 10} textAnchor="middle" fontSize="10.5" fill={isHover ? "#0f172a" : "#64748b"} fontWeight={isHover ? 700 : 400}>
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function TierDonut({
  tiers,
}: {
  tiers: ClubAnalyticsResponse["rosterBreakdown"]["byTier"];
}) {
  const activeTiers = tiers.filter((t) => t.activeCount > 0);
  const total = activeTiers.reduce((s, t) => s + t.activeCount, 0);
  const r = 46;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
      <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label="Active members by tier">
        <circle cx="60" cy="60" r={r} fill="none" stroke="#e2e8f0" strokeWidth="16" />
        {total > 0 &&
          activeTiers.map((t, idx) => {
            const frac = t.activeCount / total;
            const segLen = frac * circ;
            const dashOffset = -offset;
            offset += segLen;
            return (
              <circle
                key={t.slug}
                cx="60"
                cy="60"
                r={r}
                fill="none"
                stroke={TIER_COLORS[idx % TIER_COLORS.length]}
                strokeWidth="16"
                strokeDasharray={`${segLen} ${circ - segLen}`}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 60 60)"
              />
            );
          })}
        <text x="60" y="57" textAnchor="middle" fontSize="20" fontWeight="800" fill="#0f172a">
          {total}
        </text>
        <text x="60" y="72" textAnchor="middle" fontSize="10.5" fill="#64748b">
          active
        </text>
      </svg>

      <div style={{ flex: 1, minWidth: 140, display: "grid", gap: 6, fontSize: 13 }}>
        {tiers.length === 0 ? (
          <div className="muted">No members yet.</div>
        ) : (
          tiers.map((t, idx) => {
            const pct = total > 0 ? Math.round((t.activeCount / total) * 100) : 0;
            return (
              <div key={t.slug} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 999,
                      background: TIER_COLORS[idx % TIER_COLORS.length],
                      display: "inline-block",
                    }}
                  />
                  <span>{t.name}</span>
                </span>
                <span style={{ fontWeight: 700 }}>
                  {t.activeCount} <span className="muted" style={{ fontWeight: 400, fontSize: 11 }}>({pct}%)</span>
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function AdminChartsTab({
  categoryColors,
}: {
  categoryColors?: Record<string, string>;
}) {
  const [range, setRange] = useState<AnalyticsRange>("12m");
  const [data, setData] = useState<ClubAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadAnalytics = async (targetRange: AnalyticsRange) => {
    setLoading(true);
    setError("");
    try {
      const res = await apiFetch<ClubAnalyticsResponse>(
        `/api/v1/admin/analytics?range=${encodeURIComponent(targetRange)}`,
      );
      setData(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAnalytics(range);
  }, [range]);

  const firstActive = data?.membershipHistory[0]?.activeCount ?? 0;
  const latestActive = data?.membershipHistory[data.membershipHistory.length - 1]?.activeCount ?? 0;
  const netDelta = latestActive - firstActive;
  const checkinPct =
    data && data.attendanceSummary.registrationsCount > 0
      ? Math.round(
          (data.attendanceSummary.checkedInCount / data.attendanceSummary.registrationsCount) * 100,
        )
      : 0;

  return (
    <div className="grid">
      <div
        className="card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          padding: "12px 16px",
        }}
      >
        <div>
          <h3 style={{ margin: 0 }}>Club Charts &amp; Insights</h3>
          <div className="muted" style={{ fontSize: 13 }}>
            Live membership growth, renewal outlook, revenue, session attendance, and roster demographics.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <div className="subtabs" style={{ marginBottom: 0 }}>
            {(
              [
                ["6m", "6 Months"],
                ["12m", "12 Months"],
                ["all", "All Time"],
              ] as const
            ).map(([r, label]) => (
              <button
                key={r}
                type="button"
                className={`subtab ${range === r ? "active" : ""}`}
                onClick={() => setRange(r)}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-outline"
            style={{ padding: "6px 12px", fontSize: 13 }}
            disabled={loading}
            onClick={() => void loadAnalytics(range)}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
        </div>
      </div>

      {error && <div className="alert-err">{error}</div>}

      {loading && !data ? (
        <div className="card muted" style={{ padding: 28, textAlign: "center" }}>
          Loading club analytics...
        </div>
      ) : data ? (
        <>
          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-num">{data.rosterBreakdown.activeCount}</div>
              <div className="stat-label">
                Active Members{" "}
                <span
                  style={{
                    color: netDelta >= 0 ? "#16a34a" : "#dc2626",
                    fontWeight: 700,
                    marginLeft: 4,
                  }}
                >
                  ({netDelta >= 0 ? `+${netDelta}` : netDelta} in period)
                </span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-num">{formatDollars(data.revenueTotals.totalCents)}</div>
              <div className="stat-label">Gross Revenue ({range.toUpperCase()})</div>
            </div>
            <div className="stat-card">
              <div className="stat-num">{data.attendanceSummary.registrationsCount}</div>
              <div className="stat-label">
                Session Signups ({data.attendanceSummary.eventsCount} sessions
                {data.attendanceSummary.checkedInCount > 0 ? ` · ${checkinPct}% checked in` : ""})
              </div>
            </div>
            <div className="stat-card">
              <div
                className="stat-num"
                style={{
                  color: data.rosterBreakdown.expiringNext30Days > 0 ? "#d97706" : undefined,
                }}
              >
                {data.rosterBreakdown.expiringNext30Days}
              </div>
              <div className="stat-label">Expiring in Next 30 Days</div>
            </div>
          </div>

          <div className="card">
            <h3 style={{ marginTop: 0, marginBottom: 8 }}>Active Members Over Time</h3>
            <MembershipLineChart data={data.membershipHistory} />
          </div>

          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
            <div className="card">
              <h3 style={{ marginTop: 0, marginBottom: 8 }}>Revenue Over Time</h3>
              <RevenueStackedChart data={data.revenueHistory} totals={data.revenueTotals} />
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0, marginBottom: 8 }}>Upcoming Renewal Forecast</h3>
              <RenewalForecastChart data={data.renewalForecast} />
            </div>
          </div>

          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
            <div className="card">
              <h3 style={{ marginTop: 0, marginBottom: 8 }}>Session Attendance by Month</h3>
              <AttendanceMonthlyChart data={data.attendanceHistory} />
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0, marginBottom: 8 }}>Attendance by Sport / Category</h3>
              {data.attendanceByCategory.length === 0 ? (
                <div className="muted" style={{ fontSize: 13 }}>No sessions recorded in this period.</div>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  {data.attendanceByCategory.map((cat) => {
                    const maxReg = Math.max(1, ...data.attendanceByCategory.map((c) => c.registrationsCount));
                    const pct = Math.max(4, Math.round((cat.registrationsCount / maxReg) * 100));
                    const color =
                      categoryColors?.[cat.category] ??
                      CATEGORY_COLORS[cat.category.toLowerCase()] ??
                      "#0284c7";
                    return (
                      <div key={cat.category} style={{ display: "grid", gap: 4 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, gap: 8 }}>
                          <strong style={{ textTransform: "capitalize" }}>{cat.category}</strong>
                          <span>
                            <strong>{cat.registrationsCount}</strong> signups{" "}
                            <span className="muted" style={{ fontSize: 12 }}>
                              ({cat.eventsCount} session{cat.eventsCount === 1 ? "" : "s"} · {cat.avgPerEvent} avg)
                            </span>
                          </span>
                        </div>
                        <div style={{ height: 8, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
                          <div
                            style={{
                              width: `${cat.registrationsCount > 0 ? pct : 0}%`,
                              height: "100%",
                              background: color,
                              borderRadius: 999,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
            <div className="card">
              <h3 style={{ marginTop: 0, marginBottom: 12 }}>Active Members by Tier</h3>
              <TierDonut tiers={data.rosterBreakdown.byTier} />
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0, marginBottom: 12 }}>Active Members by Gender</h3>
              {data.rosterBreakdown.byGender.length === 0 ? (
                <div className="muted" style={{ fontSize: 13 }}>No roster data yet.</div>
              ) : (
                <div style={{ display: "grid", gap: 10 }}>
                  {data.rosterBreakdown.byGender.map((g, idx) => {
                    const totalActive = Math.max(1, data.rosterBreakdown.activeCount);
                    const pct = Math.round((g.activeCount / totalActive) * 100);
                    return (
                      <div key={g.key} style={{ display: "grid", gap: 4 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                          <span>{g.label}</span>
                          <span>
                            <strong>{g.activeCount}</strong>{" "}
                            <span className="muted" style={{ fontSize: 12 }}>({pct}%)</span>
                          </span>
                        </div>
                        <div style={{ height: 8, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
                          <div
                            style={{
                              width: `${pct}%`,
                              height: "100%",
                              background: TIER_COLORS[idx % TIER_COLORS.length],
                              borderRadius: 999,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0, marginBottom: 12 }}>Member Engagement &amp; Reach</h3>
              <div style={{ display: "grid", gap: 10, fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Signed in (last 30 days)</span>
                  <strong>{data.rosterBreakdown.engagement.signedIn30d}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Signed in (last 90 days)</span>
                  <strong>{data.rosterBreakdown.engagement.signedIn90d}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Never signed in yet</span>
                  <strong>{data.rosterBreakdown.engagement.neverSignedIn}</strong>
                </div>
                <hr style={{ border: 0, borderTop: "1px solid #e2e8f0", margin: "2px 0" }} />
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Email reachable (opted in)</span>
                  <strong style={{ color: "#16a34a" }}>{data.rosterBreakdown.engagement.emailOptInCount}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Unsubscribed from blasts</span>
                  <strong>{data.rosterBreakdown.engagement.emailUnsubscribedCount}</strong>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Bounced emails</span>
                  <strong style={{ color: data.rosterBreakdown.engagement.emailBouncedCount > 0 ? "#dc2626" : undefined }}>
                    {data.rosterBreakdown.engagement.emailBouncedCount}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
