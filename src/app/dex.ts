import { supabase } from './supabase';

/**
 * Dex sign-in — "Sign in with Dex" (exact wording, Samuel 2026-12-15).
 *
 * Real flow (2026-12-28): browser PKCE (S256) against Dex as the Oga Landlord
 * confidential console client, code exchanged server-side by
 * /api/dex-exchange (holds DEX_CLIENT_SECRET, verifies the ID token with
 * @adithid/dex-client), then the ID token is exchanged for a normal Oga Landlord
 * Supabase session via the `custom:dex` OIDC provider (signInWithIdToken).
 * Profile/role still comes only from the profiles row — login alone grants
 * nothing. Supabase links the Dex identity to an existing account when the
 * verified email matches, so landlords/agents/tenants keep their profile. A
 * brand-new Dex account has no profile and lands on the tenant invite-code
 * screen, exactly like a plain email sign-up with no role.
 *
 * Nonce: Supabase SHA-256-hashes the raw nonce we pass to signInWithIdToken
 * and compares it with the ID token's nonce claim, so the authorize request
 * carries nonce = sha256hex(rawNonce) and the raw value stays in
 * sessionStorage until the callback. Scopes are openid profile email only.
 *
 * Env (names only): VITE_DEX_ENABLED, VITE_DEX_ISSUER, VITE_DEX_CLIENT_ID,
 * VITE_DEX_REDIRECT_URI. The client secret lives only in Vercel server env
 * (DEX_CLIENT_SECRET) and the Supabase provider config — never here.
 */

const enabled = import.meta.env.VITE_DEX_ENABLED === 'true';
const issuer = import.meta.env.VITE_DEX_ISSUER || 'https://adith-id.onrender.com';
const clientId = import.meta.env.VITE_DEX_CLIENT_ID || '';
const redirectUri =
  import.meta.env.VITE_DEX_REDIRECT_URI || `${window.location.origin}/auth/callback`;

export const isDexConfigured = enabled && Boolean(clientId);

export type DexStartResult = { ok: true } | { ok: false; message: string };

const TX_KEY = 'oga-dex-tx';

interface DexTx {
  state: string;
  verifier: string;
  rawNonce: string;
  returnPath: string;
  createdAt: number;
}

function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256B64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/** Begin "Sign in with Dex". Redirects to Dex (account chooser / sign-in). */
export async function startDexSignIn(returnPath = '/app'): Promise<DexStartResult> {
  if (!isDexConfigured) {
    return {
      ok: false,
      message: 'Sign in with Dex is being connected. For now, please use the log in form below.',
    };
  }
  try {
    const tx: DexTx = {
      state: randomToken(24),
      verifier: randomToken(48),
      rawNonce: randomToken(32),
      returnPath,
      createdAt: Date.now(),
    };
    sessionStorage.setItem(TX_KEY, JSON.stringify(tx));
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid profile email',
      state: tx.state,
      nonce: await sha256Hex(tx.rawNonce),
      code_challenge: await sha256B64Url(tx.verifier),
      code_challenge_method: 'S256',
    });
    window.location.assign(`${issuer}/auth?${params.toString()}`);
    return { ok: true };
  } catch {
    return { ok: false, message: 'Dex sign-in could not start just now. Please use the log in form below.' };
  }
}

export type DexCallbackResult =
  | { ok: true; returnPath: string }
  | { ok: false; message: string };

/** Finish Dex sign-in on /auth/callback. */
export async function finishDexSignIn(): Promise<DexCallbackResult> {
  const fail = (message: string): DexCallbackResult => ({ ok: false, message });
  const query = new URLSearchParams(window.location.search);
  const dexError = query.get('error');
  if (dexError) {
    sessionStorage.removeItem(TX_KEY);
    return fail(
      dexError === 'access_denied'
        ? 'Dex sign-in was cancelled. You can try again or use the log in form.'
        : 'Dex could not complete sign-in. Please try again or use the log in form.',
    );
  }
  const code = query.get('code');
  const state = query.get('state');
  let tx: DexTx | null = null;
  try {
    tx = JSON.parse(sessionStorage.getItem(TX_KEY) || 'null') as DexTx | null;
  } catch {
    tx = null;
  }
  sessionStorage.removeItem(TX_KEY);
  if (!code || !tx || !state || state !== tx.state || Date.now() - tx.createdAt > 10 * 60_000) {
    return fail('This Dex sign-in link has expired or does not match this browser. Please start again from Sign in with Dex.');
  }
  try {
    const res = await fetch('/api/dex-exchange', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        code,
        code_verifier: tx.verifier,
        nonce_hash: await sha256Hex(tx.rawNonce),
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { id_token?: string; message?: string };
    if (!res.ok || !body.id_token) {
      return fail(body.message || 'Dex sign-in could not be verified. Please try again or use the log in form.');
    }
    const { error } = await supabase.auth.signInWithIdToken({
      provider: 'custom:dex' as never,
      token: body.id_token,
      nonce: tx.rawNonce,
    });
    if (error) {
      return fail(
        `Dex verified you, but Oga Landlord could not open your session (${error.message}). ` +
          'If you already have a Oga Landlord account with a different email, log in with that first.',
      );
    }
    return { ok: true, returnPath: tx.returnPath || '/app' };
  } catch {
    return fail('Network trouble while finishing Dex sign-in. Please check your connection and try again.');
  }
}
