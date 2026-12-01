import { useEffect, useState } from "react";
import { apiFetch, type AuthUser } from "./api";
import { CoachView } from "./pages/CoachView";
import { AdminView } from "./pages/AdminView";

function getInitialRoute(): "coach" | "admin" {
  const injected = (window as unknown as { __CR_INITIAL_ROUTE__?: string }).__CR_INITIAL_ROUTE__;
  if (injected === "admin" || injected === "coach") return injected;
  if (/(^|\/)admin(\/|$)/.test(window.location.pathname)) return "admin";
  return "coach";
}

export function App() {
  const [route, setRoute] = useState<"coach" | "admin">(getInitialRoute);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Magic-link / 6-digit code login state
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");

  const loadAuth = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ authenticated: boolean; user: AuthUser | null }>("/api/v1/auth/me");
      setUser(data.authenticated ? data.user : null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAuth();
    const onPop = () => setRoute(getInitialRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const navigate = (next: "coach" | "admin") => {
    setRoute(next);
    const nextPath = window.location.pathname.replace(/(^|\/)(admin|coach)(\/.*)?$/, `$1${next}`);
    try {
      window.history.pushState({}, "", nextPath !== window.location.pathname ? nextPath : `/${next}`);
    } catch {
      // ignore if sandboxed history restricts pushState
    }
  };

  const requestMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    try {
      await apiFetch("/api/v1/auth/magic-link", {
        method: "POST",
        body: JSON.stringify({ email, redirectTo: window.location.pathname }),
      });
      setStep("code");
      setAuthNotice("Check your email for the magic link or 6-digit code.");
    } catch (err) {
      setAuthError((err as Error).message);
    }
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    try {
      await apiFetch("/api/v1/auth/verify-code", {
        method: "POST",
        body: JSON.stringify({ email, code }),
      });
      await loadAuth();
    } catch (err) {
      setAuthError((err as Error).message);
    }
  };

  const logout = async () => {
    await apiFetch("/api/v1/auth/logout", { method: "POST" });
    setUser(null);
  };

  return (
    <div>
      <header className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <strong style={{ fontSize: 17, letterSpacing: "0.02em" }}>ClubRoster Console</strong>
          <a href="/" style={{ fontSize: 13 }}>&#8592; Club Website</a>
          {user && (user.role === "coach" || user.role === "admin") && (
            <a
              href="/coach"
              className={route === "coach" ? "active" : ""}
              onClick={(e) => {
                e.preventDefault();
                navigate("coach");
              }}
            >
              Coach Deck
            </a>
          )}
          {user && user.role === "admin" && (
            <a
              href="/admin"
              className={route === "admin" ? "active" : ""}
              onClick={(e) => {
                e.preventDefault();
                navigate("admin");
              }}
            >
              Admin Panel
            </a>
          )}
        </div>
        {user && (
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span style={{ fontSize: 13, color: "#e2e8f0" }}>
              {user.firstName} ({user.role})
            </span>
            <button type="button" className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }} onClick={() => void logout()}>
              Sign Out
            </button>
          </div>
        )}
      </header>

      {loading ? (
        <div className="container muted">Loading...</div>
      ) : !user ? (
        <div className="container" style={{ maxWidth: 440, marginTop: 40 }}>
          <div className="card grid">
            <h2 style={{ margin: 0 }}>Coach &amp; Admin Sign In</h2>
            {step === "email" ? (
              <form className="grid" onSubmit={(e) => void requestMagicLink(e)}>
                <div className="muted">Enter your coach or board email to receive a magic link and 6-digit code.</div>
                <input
                  className="input"
                  type="email"
                  placeholder="coach@thedemoclub.org"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
                <button type="submit" className="btn btn-lg">Send Magic Link &amp; Code</button>
              </form>
            ) : (
              <form className="grid" onSubmit={(e) => void verifyCode(e)}>
                <div className="muted">Enter the 6-digit code sent to <strong>{email}</strong>:</div>
                <input
                  className="input"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  style={{ fontSize: 22, letterSpacing: "0.25em", textAlign: "center" }}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                />
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" className="btn btn-outline" onClick={() => setStep("email")}>Back</button>
                  <button type="submit" className="btn" style={{ flex: 1 }}>Verify &amp; Sign In</button>
                </div>
              </form>
            )}
            {authNotice && <div className="alert-ok">{authNotice}</div>}
            {authError && <div className="alert-err">{authError}</div>}
          </div>
        </div>
      ) : user.role === "member" ? (
        <div className="container" style={{ maxWidth: 520, marginTop: 40 }}>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Coach or Admin Access Required</h2>
            <p className="muted">
              You&apos;re signed in as <strong>{user.email}</strong> (member). Visit the{" "}
              <a href="/calendar.html">Club Calendar</a> to register for sessions, or ask an admin to grant coach access.
            </p>
          </div>
        </div>
      ) : route === "admin" && user.role === "admin" ? (
        <AdminView />
      ) : (
        <CoachView />
      )}
    </div>
  );
}
