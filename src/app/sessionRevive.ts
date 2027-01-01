/**
 * Session revive (2027-01-01 zombie-session fix).
 * Leaving a PWA/phone browser suspends timers, so the hourly access token
 * can expire while the inside UI stays on screen. On return
 * (visibility/focus/pageshow/online) silently refresh a near/past-expiry
 * session. If the refresh token itself is truly dead, sign out locally so
 * the app gate shows sign-in instead of a dead inside screen. A network
 * failure keeps the session (offline is not signed out) and retries on the
 * next return.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function installSessionRevive(client: any): () => void {
  if (!client?.auth || typeof window === 'undefined') return () => {};
  let busy = false;
  let last = 0;
  const dead = (e: unknown) => {
    const err = e as { status?: number; message?: string } | null;
    return err?.status === 400 || err?.status === 401 ||
      /invalid|refresh token|session.*(expired|not found)|revoked|jwt expired/i.test(String(err?.message ?? ''));
  };
  const revive = async () => {
    if (document.visibilityState === 'hidden' || busy || Date.now() - last < 5000) return;
    busy = true; last = Date.now();
    try {
      const { data, error } = await client.auth.getSession();
      if (error && dead(error)) { await client.auth.signOut({ scope: 'local' }).catch(() => {}); return; }
      const s = data?.session;
      if (!s) return;
      const expMs = (s.expires_at ?? 0) * 1000;
      if (expMs && expMs - Date.now() > 120_000) return;
      const r = await client.auth.refreshSession();
      if ((r.error && dead(r.error)) || (!r.error && !r.data?.session)) {
        await client.auth.signOut({ scope: 'local' }).catch(() => {});
      }
    } catch { /* offline: keep session, retry on next return */ }
    finally { busy = false; }
  };
  const onVis = () => { if (document.visibilityState === 'visible') void revive(); };
  const onReturn = () => void revive();
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('focus', onReturn);
  window.addEventListener('pageshow', onReturn);
  window.addEventListener('online', onReturn);
  void revive();
  return () => {
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('focus', onReturn);
    window.removeEventListener('pageshow', onReturn);
    window.removeEventListener('online', onReturn);
  };
}
