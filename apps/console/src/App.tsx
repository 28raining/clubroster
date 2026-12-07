import { useEffect, useRef, useState } from "react";
import { apiFetch, type AuthUser } from "./api";
import { isPasskeySupported, isPlatformPasskeyAvailable, loginWithPasskey, registerPasskey } from "./passkey";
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

  // Magic-link / 6-digit code / Passkey login state
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [devInboxNotice, setDevInboxNotice] = useState<{ text: string; url: string; isFallback: boolean } | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyCount, setPasskeyCount] = useState<number | null>(null);
  const [platformPasskeyReady, setPlatformPasskeyReady] = useState(false);
  const [showPasskeyOffer, setShowPasskeyOffer] = useState(false);
  const [bannerMsg, setBannerMsg] = useState("");
  const passkeyAbortRef = useRef<AbortController | null>(null);
  const passkeysSupported = isPasskeySupported();

  const loadAuth = async () => {
    setLoading(true);
    try {
      const [data, platformAvail] = await Promise.all([
        apiFetch<{ authenticated: boolean; user: AuthUser | null }>("/api/v1/auth/me"),
        isPlatformPasskeyAvailable().catch(() => false),
      ]);
      setPlatformPasskeyReady(platformAvail);
      const nextUser = data.authenticated ? data.user : null;
      setUser(nextUser);
      if (nextUser && platformAvail) {
        apiFetch<{ passkeys: Array<{ id: string }> }>("/api/v1/auth/passkeys")
          .then((res) => setPasskeyCount(res.passkeys.length))
          .catch(() => setPasskeyCount(null));
      } else {
        setPasskeyCount(null);
      }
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
    setAuthNotice("");
    setDevInboxNotice(null);
    setAuthBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message: string;
        fallbackToDevInbox?: boolean;
        devInboxAvailable?: boolean;
        devInboxUrl?: string;
      }>("/api/v1/auth/magic-link", {
        method: "POST",
        body: JSON.stringify({ email, redirectTo: window.location.pathname }),
      });
      setStep("code");
      if (res.fallbackToDevInbox && res.devInboxUrl) {
        setDevInboxNotice({ text: res.message, url: res.devInboxUrl, isFallback: true });
      } else if (res.devInboxAvailable && res.devInboxUrl) {
        setDevInboxNotice({
          text: "Emails on this site go to the built-in test inbox instead of external email.",
          url: res.devInboxUrl,
          isFallback: false,
        });
        setAuthNotice("Magic link & 6-digit code sent.");
      } else {
        setAuthNotice("Check your email for the magic link or 6-digit code.");
      }
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const verifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthBusy(true);
    try {
      await apiFetch("/api/v1/auth/verify-code", {
        method: "POST",
        body: JSON.stringify({ email, code }),
      });
      await loadAuth();
      const dismissed = (() => {
        try {
          return localStorage.getItem("cr_passkey_prompt_dismissed") === "1";
        } catch {
          return false;
        }
      })();
      if (!dismissed) {
        const platformAvail = await isPlatformPasskeyAvailable().catch(() => false);
        if (platformAvail) {
          const pkRes = await apiFetch<{ passkeys: Array<{ id: string }> }>("/api/v1/auth/passkeys").catch(() => null);
          if (pkRes && pkRes.passkeys.length === 0) {
            setShowPasskeyOffer(true);
          }
        }
      }
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  };

  const signInWithPasskey = async () => {
    setAuthError("");
    setAuthNotice("");
    setPasskeyBusy(true);
    const controller = new AbortController();
    passkeyAbortRef.current = controller;
    try {
      await loginWithPasskey(email || undefined, controller.signal);
      await loadAuth();
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      passkeyAbortRef.current = null;
      setPasskeyBusy(false);
    }
  };

  const addPasskey = async () => {
    setBannerMsg("");
    setPasskeyBusy(true);
    const controller = new AbortController();
    passkeyAbortRef.current = controller;
    try {
      await registerPasskey(controller.signal);
      setPasskeyCount((c) => (c ?? 0) + 1);
      setBannerMsg("Passkey saved! Next time you can sign in with Face ID / Touch ID.");
    } catch (err) {
      setBannerMsg((err as Error).message);
    } finally {
      passkeyAbortRef.current = null;
      setPasskeyBusy(false);
    }
  };

  const cancelPasskey = () => {
    passkeyAbortRef.current?.abort();
  };

  const logout = async () => {
    await apiFetch("/api/v1/auth/logout", { method: "POST" });
    setUser(null);
    setPasskeyCount(null);
    setBannerMsg("");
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
            {platformPasskeyReady && passkeyCount === 0 && (
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ padding: "5px 10px", fontSize: 12 }}
                  disabled={passkeyBusy}
                  onClick={() => void addPasskey()}
                >
                  {passkeyBusy ? "Setting up..." : "Add Passkey"}
                </button>
                {passkeyBusy && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: "5px 10px", fontSize: 12 }}
                    onClick={cancelPasskey}
                  >
                    Cancel
                  </button>
                )}
              </>
            )}
            <button type="button" className="btn btn-outline" style={{ padding: "5px 10px", fontSize: 12 }} onClick={() => void logout()}>
              Sign Out
            </button>
          </div>
        )}
      </header>

      {bannerMsg && user && (
        <div className="container" style={{ paddingBottom: 0 }}>
          <div className="alert-ok" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span>{bannerMsg}</span>
            <button
              type="button"
              onClick={() => setBannerMsg("")}
              style={{ background: "none", border: "none", cursor: "pointer", fontWeight: 700, color: "inherit" }}
            >
              &times;
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="container">
          <div className="card grid" style={{ padding: 24 }}>
            <span className="skel" style={{ width: 220, height: 24 }} />
            <span className="skel" style={{ width: "100%", height: 56 }} />
            <span className="skel" style={{ width: "75%", height: 20 }} />
          </div>
        </div>
      ) : !user ? (
        <div className="container" style={{ maxWidth: 440, marginTop: 40 }}>
          <div className="card grid">
            <h2 style={{ margin: 0 }}>Coach &amp; Admin Sign In</h2>
            {step === "email" ? (
              <div className="grid">
                {passkeysSupported && (
                  <>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-lg"
                        style={{ background: "#0f172a", flex: 1 }}
                        disabled={passkeyBusy}
                        onClick={() => void signInWithPasskey()}
                      >
                        {passkeyBusy ? "Waiting for passkey..." : "Sign in with Passkey (Face ID / Touch ID)"}
                      </button>
                      {passkeyBusy && (
                        <button type="button" className="btn btn-outline" onClick={cancelPasskey}>
                          Cancel
                        </button>
                      )}
                    </div>
                    <div className="muted" style={{ textAlign: "center", fontSize: 12 }}>
                      — or sign in with an email link —
                    </div>
                  </>
                )}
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
                  <button type="submit" className="btn btn-lg" disabled={passkeyBusy || authBusy}>
                    {authBusy ? (<><span className="spinner" aria-hidden="true" /> Sending...</>) : "Send Magic Link & Code"}
                  </button>
                </form>
              </div>
            ) : (
              <form className="grid" onSubmit={(e) => void verifyCode(e)}>
                {devInboxNotice ? (
                  <div className={devInboxNotice.isFallback ? "alert-warn" : "alert-ok"} style={{ display: "grid", gap: 8 }}>
                    <div>
                      <strong>{devInboxNotice.isFallback ? "Email Delivery Fallback Active" : "Local / Demo Inbox Active"}:</strong>{" "}
                      {devInboxNotice.text}
                    </div>
                    <div>
                      <a href={devInboxNotice.url} target="_blank" rel="noreferrer" className="btn" style={{ padding: "6px 12px", fontSize: 12 }}>
                        Open {devInboxNotice.url} &rarr;
                      </a>
                    </div>
                  </div>
                ) : (
                  <div className="muted">Enter the 6-digit code sent to <strong>{email}</strong>:</div>
                )}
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
                  <button type="button" className="btn btn-outline" disabled={authBusy} onClick={() => { setStep("email"); setDevInboxNotice(null); }}>Back</button>
                  <button type="submit" className="btn" disabled={authBusy} style={{ flex: 1 }}>
                    {authBusy ? (<><span className="spinner" aria-hidden="true" /> Verifying...</>) : "Verify & Sign In"}
                  </button>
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

      {showPasskeyOffer && user && (
        <div
          className="modal-bg"
          onClick={(e) => {
            if (e.target === e.currentTarget && !passkeyBusy) setShowPasskeyOffer(false);
          }}
        >
          <div className="modal-panel grid" style={{ gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0 }}>You&rsquo;re signed in!</h3>
              <button
                type="button"
                style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: "#64748b" }}
                onClick={() => {
                  passkeyAbortRef.current?.abort();
                  setShowPasskeyOffer(false);
                }}
              >
                &times;
              </button>
            </div>
            <p className="muted" style={{ margin: 0, lineHeight: 1.55 }}>
              Save a <strong>Passkey (Face ID / Touch ID)</strong> on this device for 1-tap sign-in next time?
            </p>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="btn"
                style={{ flex: 1, background: "#0f172a" }}
                disabled={passkeyBusy}
                onClick={async () => {
                  await addPasskey();
                  setShowPasskeyOffer(false);
                }}
              >
                {passkeyBusy ? (<><span className="spinner" aria-hidden="true" /> Waiting for passkey...</>) : "Save Passkey"}
              </button>
              {passkeyBusy ? (
                <button type="button" className="btn btn-outline" onClick={cancelPasskey}>
                  Cancel
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    try {
                      localStorage.setItem("cr_passkey_prompt_dismissed", "1");
                    } catch {
                      // ignore
                    }
                    setShowPasskeyOffer(false);
                  }}
                >
                  Skip
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
