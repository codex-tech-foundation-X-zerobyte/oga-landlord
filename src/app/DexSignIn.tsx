import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { finishDexSignIn, isDexConfigured, startDexSignIn } from "./dex";

/** Black "Sign in with Dex" button (exact wording). Renders nothing until Dex is configured. */
export function DexSignInButton({ returnPath = "/app" }: { returnPath?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!isDexConfigured) return null;
  async function onClick() {
    setBusy(true);
    setError("");
    const result = await startDexSignIn(returnPath);
    if (!result.ok) {
      setError(result.message);
      setBusy(false);
    }
  }
  return (
    <div style={{ marginTop: 18 }}>
      <p className="muted" style={{ textAlign: "center", margin: "0 0 10px" }}>or</p>
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={busy}
        style={{
          display: "flex", alignItems: "center", justifyContent: "center", gap: 10,
          width: "100%", minHeight: 48, borderRadius: 10, border: "1px solid #000",
          background: "#000", color: "#fff", fontSize: "1rem", fontWeight: 600, cursor: "pointer",
        }}
      >
        <span aria-hidden="true" style={{ fontWeight: 800, fontSize: "1.15rem", lineHeight: 1 }}>D</span>
        {busy ? "Connecting to Dex…" : "Sign in with Dex"}
      </button>
      {busy && <p className="muted" style={{ textAlign: "center" }}>Connecting to Dex — this can take a moment.</p>}
      {error && <p className="msg" role="alert">{error}</p>}
    </div>
  );
}

/** /auth/callback — finishes the Dex flow, then opens the app. */
export function DexCallback() {
  const navigate = useNavigate();
  const started = useRef(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void finishDexSignIn().then((result) => {
      if (result.ok) navigate(result.returnPath, { replace: true });
      else setError(result.message);
    });
  }, [navigate]);
  return (
    <div className="ap authwrap">
      <div className="card auth">
        <h1>{error ? "Dex sign-in did not finish" : "Signing you in with Dex…"}</h1>
        {error ? (
          <>
            <p className="msg" role="alert">{error}</p>
            <p className="alt"><Link to="/login">Back to log in</Link></p>
          </>
        ) : (
          <p className="muted" role="status">One moment while we confirm your Dex account.</p>
        )}
      </div>
    </div>
  );
}
