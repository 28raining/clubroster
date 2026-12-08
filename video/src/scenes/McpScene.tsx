import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { BottomCaption, MONO_STACK, SceneKicker, Stage } from "../ui";

const PROMPT_1 = "Create 4 weekly Thursday Masters Swims, add the 10x100m set, and post to #swim.";
const PROMPT_2 = "Export all expired members to CSV and check our monthly email quota.";

export const McpScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 16 } });
  const isExportBeat = frame >= 170;

  // Beat 1: Modify club items via MCP (frames 0..170)
  const typed1 = Math.floor(
    interpolate(frame, [10, 56], [0, PROMPT_1.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }),
  );
  const tool1In = spring({ frame: frame - 60, fps, config: { damping: 15 } });
  const tool2In = spring({ frame: frame - 88, fps, config: { damping: 15 } });
  const cardPop = spring({ frame: frame - 96, fps, config: { damping: 13 } });
  const slackBadgeIn = spring({ frame: frame - 116, fps, config: { damping: 14 } });

  // Beat 2: Export data via MCP (frames 170..330)
  const beat2Frame = frame - 170;
  const typed2 = Math.floor(
    interpolate(beat2Frame, [6, 46], [0, PROMPT_2.length], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    }),
  );
  const exportTool1In = spring({ frame: beat2Frame - 50, fps, config: { damping: 15 } });
  const exportTool2In = spring({ frame: beat2Frame - 76, fps, config: { damping: 15 } });
  const csvPop = spring({ frame: beat2Frame - 84, fps, config: { damping: 14 } });

  const csvRows = [
    ["email", "first_name", "last_name", "status", "expires_at"],
    ["alex.lee@example.com", "Alex", "Lee", "expired", "2026-10-31"],
    ["nina.gomez@example.com", "Nina", "Gomez", "expired", "2026-11-15"],
    ["chris.park@example.com", "Chris", "Park", "expired", "2026-11-30"],
    ["dana.wright@example.com", "Dana", "Wright", "expired", "2026-12-01"],
  ];

  return (
    <Stage accent="rgba(56, 189, 248, 0.24)" secondaryAccent="rgba(168, 85, 247, 0.22)">
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "34px 64px 32px",
        }}
      >
        {/* Top Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: 1680,
            opacity: enter,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <SceneKicker label="Built-In MCP Server · /mcp" color="#38bdf8" />
            <span style={{ fontSize: 34, fontWeight: 800, letterSpacing: "-0.02em" }}>
              {isExportBeat
                ? "Export Rosters & Query Club Data Straight From AI"
                : "Or Modify Anything via MCP — Synced Live to Your Site"}
            </span>
          </div>
          <div
            style={{
              fontFamily: MONO_STACK,
              fontSize: 16,
              color: "#7dd3fc",
              background: "rgba(15, 23, 42, 0.85)",
              border: "1px solid rgba(56, 189, 248, 0.3)",
              padding: "7px 14px",
              borderRadius: 10,
              fontWeight: 700,
            }}
          >
            POST https://yourclub.org/mcp
          </div>
        </div>

        {/* Split Stage: Left AI + MCP Tool Calls | Right Live Website / Export Output */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1.08fr",
            gap: 28,
            width: 1680,
            height: 730,
            opacity: enter,
            transform: `translateY(${interpolate(enter, [0, 1], [24, 0])}px)`,
          }}
        >
          {/* Left Panel: AI Client connected to ClubRoster MCP */}
          <div
            style={{
              background: "#0f172a",
              borderRadius: 20,
              border: "1px solid rgba(148, 163, 184, 0.24)",
              boxShadow: "0 30px 80px rgba(0, 0, 0, 0.5)",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "16px 22px",
                background: "#111c33",
                borderBottom: "1px solid rgba(255,255,255,0.08)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 99,
                    background: "#34d399",
                    boxShadow: "0 0 10px #34d399",
                  }}
                />
                <strong style={{ fontSize: 17, color: "#f8fafc" }}>
                  AI Assistant (Claude / Codex / Antigravity)
                </strong>
              </div>
              <span
                style={{
                  fontFamily: MONO_STACK,
                  fontSize: 12,
                  color: "#34d399",
                  background: "rgba(52, 211, 153, 0.14)",
                  padding: "4px 10px",
                  borderRadius: 99,
                  fontWeight: 700,
                }}
              >
                clubroster-mcp connected
              </span>
            </div>

            <div style={{ padding: 24, display: "grid", gap: 16, alignContent: "start" }}>
              {!isExportBeat ? (
                <>
                  {/* User prompt 1 */}
                  <div
                    style={{
                      background: "rgba(56, 189, 248, 0.14)",
                      border: "1px solid rgba(56, 189, 248, 0.3)",
                      borderRadius: 14,
                      padding: "16px 18px",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 800,
                        color: "#38bdf8",
                        textTransform: "uppercase",
                        marginBottom: 6,
                      }}
                    >
                      Board Admin Prompt
                    </div>
                    <div style={{ fontSize: 21, lineHeight: 1.45, color: "#f8fafc", fontWeight: 600 }}>
                      &ldquo;{PROMPT_1.slice(0, typed1)}
                      <span style={{ opacity: frame % 16 < 8 ? 1 : 0, color: "#38bdf8" }}>|</span>&rdquo;
                    </div>
                  </div>

                  {/* Tool call 1: create_event */}
                  <div
                    style={{
                      opacity: tool1In,
                      transform: `translateY(${interpolate(tool1In, [0, 1], [16, 0])}px)`,
                      background: "#16223a",
                      border: "1px solid rgba(148, 163, 184, 0.22)",
                      borderRadius: 14,
                      padding: "15px 18px",
                      fontFamily: MONO_STACK,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ color: "#7dd3fc", fontSize: 15, fontWeight: 700 }}>
                        &#9654; MCP: create_event
                      </span>
                      <span
                        style={{
                          color: "#34d399",
                          fontSize: 13,
                          fontWeight: 700,
                          background: "rgba(52,211,153,0.14)",
                          padding: "2px 10px",
                          borderRadius: 99,
                        }}
                      >
                        &#10003; 201 Created
                      </span>
                    </div>
                    <div style={{ marginTop: 8, fontSize: 13, color: "#cbd5e1", lineHeight: 1.5 }}>
                      {`{ title: "Thursday Masters Swim", category: "swim",`}
                      <br />
                      {`  recurrence: { frequency: "weekly", count: 4 } }`}
                    </div>
                  </div>

                  {/* Tool call 2: update_event_workout */}
                  <div
                    style={{
                      opacity: tool2In,
                      transform: `translateY(${interpolate(tool2In, [0, 1], [16, 0])}px)`,
                      background: "#16223a",
                      border: "1px solid rgba(148, 163, 184, 0.22)",
                      borderRadius: 14,
                      padding: "15px 18px",
                      fontFamily: MONO_STACK,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ color: "#c4b5fd", fontSize: 15, fontWeight: 700 }}>
                        &#9654; MCP: update_event_workout
                      </span>
                      <span
                        style={{
                          color: "#34d399",
                          fontSize: 13,
                          fontWeight: 700,
                          background: "rgba(52,211,153,0.14)",
                          padding: "2px 10px",
                          borderRadius: 99,
                        }}
                      >
                        &#10003; Posted to #swim
                      </span>
                    </div>
                    <div style={{ marginTop: 8, fontSize: 13, color: "#cbd5e1", lineHeight: 1.5 }}>
                      {`{ workoutNotes: "Warmup 400 · Main 10x100m @ 1:45",`}
                      <br />
                      {`  postToSlack: true }`}
                    </div>
                  </div>

                  {/* Reply */}
                  <div
                    style={{
                      opacity: slackBadgeIn,
                      background: "rgba(16, 185, 129, 0.12)",
                      border: "1px solid rgba(52, 211, 153, 0.3)",
                      borderRadius: 14,
                      padding: "14px 18px",
                      fontSize: 17,
                      color: "#d1fae5",
                      lineHeight: 1.5,
                    }}
                  >
                    Done! Created <strong>4 weekly sessions</strong> on your club calendar, saved
                    the workout set, and shared it to <strong>#swim</strong> on Slack.
                  </div>
                </>
              ) : (
                <>
                  {/* User prompt 2: Export data */}
                  <div
                    style={{
                      background: "rgba(168, 85, 247, 0.16)",
                      border: "1px solid rgba(192, 132, 252, 0.35)",
                      borderRadius: 14,
                      padding: "16px 18px",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 800,
                        color: "#c4b5fd",
                        textTransform: "uppercase",
                        marginBottom: 6,
                      }}
                    >
                      Board Treasurer Prompt
                    </div>
                    <div style={{ fontSize: 21, lineHeight: 1.45, color: "#f8fafc", fontWeight: 600 }}>
                      &ldquo;{PROMPT_2.slice(0, typed2)}
                      <span style={{ opacity: frame % 16 < 8 ? 1 : 0, color: "#c4b5fd" }}>|</span>&rdquo;
                    </div>
                  </div>

                  {/* Tool call: list_members */}
                  <div
                    style={{
                      opacity: exportTool1In,
                      transform: `translateY(${interpolate(exportTool1In, [0, 1], [16, 0])}px)`,
                      background: "#16223a",
                      border: "1px solid rgba(148, 163, 184, 0.22)",
                      borderRadius: 14,
                      padding: "15px 18px",
                      fontFamily: MONO_STACK,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ color: "#7dd3fc", fontSize: 15, fontWeight: 700 }}>
                        &#9654; MCP: list_members
                      </span>
                      <span
                        style={{
                          color: "#34d399",
                          fontSize: 13,
                          fontWeight: 700,
                          background: "rgba(52,211,153,0.14)",
                          padding: "2px 10px",
                          borderRadius: 99,
                        }}
                      >
                        &#10003; 14 members
                      </span>
                    </div>
                    <div style={{ marginTop: 8, fontSize: 13, color: "#cbd5e1" }}>
                      {`{ status: "expired" } -> structured JSON + CSV ready`}
                    </div>
                  </div>

                  {/* Tool call: get_usage */}
                  <div
                    style={{
                      opacity: exportTool2In,
                      transform: `translateY(${interpolate(exportTool2In, [0, 1], [16, 0])}px)`,
                      background: "#16223a",
                      border: "1px solid rgba(148, 163, 184, 0.22)",
                      borderRadius: 14,
                      padding: "15px 18px",
                      fontFamily: MONO_STACK,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <span style={{ color: "#fbbf24", fontSize: 15, fontWeight: 700 }}>
                        &#9654; MCP: get_usage
                      </span>
                      <span
                        style={{
                          color: "#34d399",
                          fontSize: 13,
                          fontWeight: 700,
                          background: "rgba(52,211,153,0.14)",
                          padding: "2px 10px",
                          borderRadius: 99,
                        }}
                      >
                        &#10003; 420 / 3,000
                      </span>
                    </div>
                    <div style={{ marginTop: 8, fontSize: 13, color: "#cbd5e1" }}>
                      {`{ sentThisMonth: 420, monthlyLimit: 3000, activeMembers: 312 }`}
                    </div>
                  </div>

                  <div
                    style={{
                      opacity: csvPop,
                      background: "rgba(16, 185, 129, 0.12)",
                      border: "1px solid rgba(52, 211, 153, 0.3)",
                      borderRadius: 14,
                      padding: "14px 18px",
                      fontSize: 17,
                      color: "#d1fae5",
                      lineHeight: 1.5,
                    }}
                  >
                    Exported <strong>expired-members-2026.csv</strong> (14 rows). Email quota is at{" "}
                    <strong>14%</strong> — want me to send them a renewal reminder via{" "}
                    <code style={{ fontFamily: MONO_STACK }}>send_announcement</code>?
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right Panel: Live Website Sync (Beat 1) -> Exported CSV / Data Preview (Beat 2) */}
          <div
            style={{
              background: "#f8fafc",
              borderRadius: 20,
              boxShadow: "0 30px 80px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255,255,255,0.12)",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
              color: "#0f172a",
            }}
          >
            <div
              style={{
                height: 46,
                background: "#0f172a",
                padding: "0 18px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", gap: 8 }}>
                <span style={{ width: 11, height: 11, borderRadius: 99, background: "#f87171" }} />
                <span style={{ width: 11, height: 11, borderRadius: 99, background: "#fbbf24" }} />
                <span style={{ width: 11, height: 11, borderRadius: 99, background: "#34d399" }} />
              </div>
              <span style={{ fontFamily: MONO_STACK, fontSize: 14, color: "#cbd5e1" }}>
                {isExportBeat ? "expired-members-2026.csv (MCP Data Export)" : "https://yourclub.org/calendar.html"}
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 800,
                  color: "#34d399",
                  background: "rgba(52, 211, 153, 0.16)",
                  padding: "3px 9px",
                  borderRadius: 99,
                  textTransform: "uppercase",
                }}
              >
                Live Sync
              </span>
            </div>

            <div style={{ padding: 26, flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
              {!isExportBeat ? (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong style={{ fontSize: 22 }}>Upcoming Club Sessions</strong>
                    <span style={{ fontSize: 14, color: "#64748b", fontWeight: 600 }}>
                      Web UI &amp; MCP share the exact same API + audit log
                    </span>
                  </div>

                  {/* Newly Created MCP Event Card pops in! */}
                  <div
                    style={{
                      opacity: cardPop,
                      transform: `translateY(${interpolate(cardPop, [0, 1], [-22, 0])}px) scale(${interpolate(
                        cardPop,
                        [0, 1],
                        [0.95, 1],
                      )})`,
                      background: "#ffffff",
                      border: "2px solid #0284c7",
                      borderRadius: 16,
                      padding: "20px 22px",
                      boxShadow: "0 12px 30px rgba(2, 132, 199, 0.14)",
                      display: "grid",
                      gap: 10,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div style={{ display: "flex", gap: 8 }}>
                        <span
                          style={{
                            background: "rgba(2,132,199,0.14)",
                            color: "#0284c7",
                            padding: "3px 10px",
                            borderRadius: 99,
                            fontSize: 12,
                            fontWeight: 800,
                          }}
                        >
                          SWIM
                        </span>
                        <span
                          style={{
                            background: "#e0f2fe",
                            color: "#0369a1",
                            padding: "3px 10px",
                            borderRadius: 99,
                            fontSize: 12,
                            fontWeight: 800,
                          }}
                        >
                          4-WEEK SERIES
                        </span>
                        <span
                          style={{
                            opacity: slackBadgeIn,
                            background: "#dcfce7",
                            color: "#166534",
                            padding: "3px 10px",
                            borderRadius: 99,
                            fontSize: 12,
                            fontWeight: 800,
                          }}
                        >
                          &#10003; CREATED VIA MCP
                        </span>
                      </div>
                      <span
                        style={{
                          background: "#0284c7",
                          color: "#fff",
                          padding: "8px 18px",
                          borderRadius: 8,
                          fontSize: 14,
                          fontWeight: 700,
                        }}
                      >
                        Register
                      </span>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 800 }}>Thursday Masters Swim</div>
                    <div style={{ fontSize: 14, color: "#64748b" }}>
                      <strong>When:</strong> Thu, 6:00 AM &middot; <strong>Where:</strong> Civic Aquatics Center &middot;{" "}
                      <strong>Capacity:</strong> 24 spots
                    </div>
                    <div
                      style={{
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        borderLeft: "4px solid #0284c7",
                        borderRadius: 10,
                        padding: "12px 14px",
                        fontSize: 14,
                        color: "#1e293b",
                      }}
                    >
                      <div style={{ fontSize: 11, fontWeight: 800, color: "#475569", textTransform: "uppercase", marginBottom: 4 }}>
                        Workout Notes (Also Posted to #swim)
                      </div>
                      Warmup: 400 easy &middot; Main Set: 10&times;100m @ 1:45 &middot; Cooldown: 200
                    </div>
                  </div>

                  {/* Existing card below */}
                  <div
                    style={{
                      background: "#ffffff",
                      border: "1px solid #e2e8f0",
                      borderRadius: 14,
                      padding: "16px 20px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", gap: 8, marginBottom: 4 }}>
                        <span
                          style={{
                            background: "rgba(21,128,61,0.14)",
                            color: "#15803d",
                            padding: "2px 9px",
                            borderRadius: 99,
                            fontSize: 11,
                            fontWeight: 800,
                          }}
                        >
                          BIKE
                        </span>
                      </div>
                      <strong style={{ fontSize: 18 }}>Saturday Coastal Group Ride</strong>
                      <div style={{ fontSize: 13, color: "#64748b", marginTop: 2 }}>
                        Sat, 7:30 AM &middot; 19 going
                      </div>
                    </div>
                    <span
                      style={{
                        border: "1px solid #cbd5e1",
                        padding: "7px 14px",
                        borderRadius: 8,
                        fontSize: 13,
                        fontWeight: 600,
                      }}
                    >
                      Edit in /admin or MCP
                    </span>
                  </div>
                </>
              ) : (
                <div
                  style={{
                    opacity: csvPop,
                    transform: `translateY(${interpolate(csvPop, [0, 1], [18, 0])}px)`,
                    display: "grid",
                    gap: 16,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div>
                      <strong style={{ fontSize: 22 }}>Structured Roster Export</strong>
                      <div style={{ fontSize: 14, color: "#64748b", marginTop: 2 }}>
                        No brittle vendor lock-in — pull CSV or JSON anytime via MCP or <code>/admin</code>
                      </div>
                    </div>
                    <span
                      style={{
                        background: "#dcfce7",
                        color: "#166534",
                        padding: "6px 14px",
                        borderRadius: 99,
                        fontSize: 13,
                        fontWeight: 800,
                      }}
                    >
                      14 Expired Members
                    </span>
                  </div>

                  {/* Clean CSV / Table Preview */}
                  <div
                    style={{
                      background: "#ffffff",
                      border: "1px solid #cbd5e1",
                      borderRadius: 14,
                      overflow: "hidden",
                    }}
                  >
                    {csvRows.map((cols, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1.9fr 0.8fr 0.8fr 0.8fr 1fr",
                          padding: "12px 16px",
                          background: idx === 0 ? "#f1f5f9" : idx % 2 === 0 ? "#ffffff" : "#f8fafc",
                          borderBottom: idx < csvRows.length - 1 ? "1px solid #e2e8f0" : "none",
                          fontFamily: idx === 0 ? FONT_STACK_INLINE : MONO_STACK,
                          fontSize: idx === 0 ? 12 : 13,
                          fontWeight: idx === 0 ? 800 : 500,
                          color: idx === 0 ? "#475569" : "#0f172a",
                          textTransform: idx === 0 ? "uppercase" : "none",
                          alignItems: "center",
                        }}
                      >
                        {cols.map((cell, ci) => (
                          <span key={ci}>
                            {idx > 0 && ci === 3 ? (
                              <span
                                style={{
                                  background: "#fef3c7",
                                  color: "#92400e",
                                  padding: "2px 8px",
                                  borderRadius: 99,
                                  fontSize: 11,
                                  fontWeight: 700,
                                }}
                              >
                                {cell}
                              </span>
                            ) : (
                              cell
                            )}
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>

                  {/* Extra export capabilities row */}
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                    <div
                      style={{
                        background: "#fff",
                        border: "1px solid #e2e8f0",
                        borderRadius: 12,
                        padding: "14px 16px",
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#0284c7" }}>
                        BULK MIGRATE &amp; SYNC
                      </div>
                      <div style={{ fontSize: 14, color: "#475569", marginTop: 4 }}>
                        Use <code>upsert_members</code> to import up to 500 members/call from any CSV.
                      </div>
                    </div>
                    <div
                      style={{
                        background: "#fff",
                        border: "1px solid #e2e8f0",
                        borderRadius: 12,
                        padding: "14px 16px",
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 800, color: "#059669" }}>
                        100% YOUR DATA
                      </div>
                      <div style={{ fontSize: 14, color: "#475569", marginTop: 4 }}>
                        Export filtered members, event attendance, and monthly quota reports on demand.
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <BottomCaption
          items={[
            "Edit in Web UI or via MCP",
            "Create Sessions & Post Workouts to Slack",
            "Bulk Import & Export CSV/JSON",
            "Scoped Admin API Keys + Audit Logs",
          ]}
        />
      </div>
    </Stage>
  );
};

const FONT_STACK_INLINE =
  '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Segoe UI", Roboto, sans-serif';
