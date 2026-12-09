import { useEffect, useState } from "react";
import { supabase } from "./client";

// Read-only identity for the admin who is signed in: their email, their
// role (every admin here is simply "Admin" — Oga Landlord has one admin
// role), and whether two-step sign-in is set up on their account.
//
// Two-step status is read from the sign-in itself (listFactors + the
// assurance level), the same way Zerøbyte's AdminTwoFactorCard reads it.
// Nothing here changes it: enrolment happens at sign-in, in AdminApp.

export default function AdminProfile() {
  const [email, setEmail] = useState("");
  const [createdAt, setCreatedAt] = useState("");
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const [{ data: userData }, { data: factors }, { data: aal }] = await Promise.all([
        supabase.auth.getUser(),
        supabase.auth.mfa.listFactors(),
        supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      ]);
      const user = userData.user;
      if (!user) return setError("Couldn’t load your details. Sign out and in again.");
      setEmail(user.email ?? "");
      setCreatedAt(user.created_at ?? "");
      setEnrolled((factors?.totp.length ?? 0) > 0);
      setVerified(aal?.currentLevel === "aal2");
    })();
  }, []);

  return (
    <>
      <p className="adm-note">Your admin identity. It is read-only here — your email and role are set when your account is made an admin.</p>
      <p className="msg" role="alert">{error}</p>
      <div className="adm-card">
        <div className="adm-head"><h2>Your details</h2></div>
        <p><b>Email:</b> {email || "—"}</p>
        <p><b>Role:</b> <span className="tag">Admin</span></p>
        <p><b>Account created:</b> {createdAt ? new Date(createdAt).toLocaleDateString("en-NG", { dateStyle: "medium" }) : "—"}</p>
        <p>
          <b>Two-step sign-in:</b>{" "}
          {enrolled === null ? "Checking…" : enrolled ? (
            <span className="tag">Set up</span>
          ) : (
            <span className="tag no">Not set up</span>
          )}
          {enrolled && verified !== null && (
            <> {verified ? <span className="tag adm-gap">Verified this sign-in</span> : <span className="tag no adm-gap">Not verified this sign-in</span>}</>
          )}
        </p>
        {!enrolled && (
          <p className="adm-note">Two-step sign-in is set up when you sign in — Admin asks for an authenticator code before it lets you in.</p>
        )}
      </div>
    </>
  );
}
