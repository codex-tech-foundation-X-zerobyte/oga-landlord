// Dex code exchange — server side only.
// Holds DEX_CLIENT_SECRET (Vercel sensitive env, never in browser code),
// exchanges the authorization code at Dex with PKCE, verifies the ID token
// with @adithid/dex-client (signature, issuer, audience, nonce, expiry),
// requires a verified Dex email, records a user.signed_in event to the Dex
// Console (DEX_CONSOLE_API_KEY), and returns only the ID token so the browser
// can open its normal Supabase session via the custom:dex OIDC provider
// (signInWithIdToken). Supabase links the Dex identity to the existing
// account with that verified email; login alone grants nothing — profiles,
// memberships and role grants work exactly as for email sign-in.
// Scopes are openid profile email only; no DOB/profile extras are requested.
import { createDexClient } from '@adithid/dex-client';

const ISSUER = process.env.DEX_ISSUER || 'https://adith-id.onrender.com';
const CLIENT_ID = process.env.DEX_CLIENT_ID || '';
const CLIENT_SECRET = process.env.DEX_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.DEX_REDIRECT_URI || '';
const CONSOLE_API_KEY = process.env.DEX_CONSOLE_API_KEY || '';
const CONSOLE_EVENTS_URL =
  process.env.DEX_CONSOLE_EVENTS_URL || 'https://adith-console-kremz.vercel.app/api/v1/events';

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw new Error('too_large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { message: 'Method not allowed.' });
  if (!CLIENT_ID || !CLIENT_SECRET || !REDIRECT_URI) {
    return send(res, 503, { message: 'Dex sign-in is not configured on this deployment yet. Please use email sign-in.' });
  }
  let body;
  try {
    body = await readJson(req);
  } catch {
    return send(res, 400, { message: 'Bad sign-in request. Please start again from Sign in with Dex.' });
  }
  const code = typeof body.code === 'string' ? body.code : '';
  const verifier = typeof body.code_verifier === 'string' ? body.code_verifier : '';
  const nonceHash = typeof body.nonce_hash === 'string' ? body.nonce_hash : '';
  if (!code || !verifier || !/^[0-9a-f]{64}$/.test(nonceHash)) {
    return send(res, 400, { message: 'This Dex sign-in is incomplete. Please start again from Sign in with Dex.' });
  }
  try {
    const tokenRes = await fetch(`${ISSUER}/token`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        authorization: `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        code_verifier: verifier,
      }),
    });
    const tokens = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokens.id_token) {
      console.error('dex token exchange failed', tokenRes.status, tokens.error || 'no_id_token');
      return send(res, 401, { message: 'Dex could not verify this sign-in. Please try again or use email sign-in.' });
    }
    const dex = createDexClient({
      issuer: ISSUER,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
      redirectUri: REDIRECT_URI,
    });
    const identity = await dex.verifyIdToken(tokens.id_token, { nonce: nonceHash });
    if (!identity.email || identity.emailVerified !== true) {
      return send(res, 403, {
        message: 'Your Dex account email is not verified yet. Verify it in Dex, then try Sign in with Dex again — or use email sign-in.',
      });
    }
    if (CONSOLE_API_KEY) {
      // Console chart event; user_ref is the pairwise Dex subject for this
      // app only — no email, no DOB, nothing cross-app.
      // Awaited (best-effort): a fire-and-forget fetch is killed when the
      // serverless function returns, so the event never reached the console.
      try {
        await fetch(CONSOLE_EVENTS_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${CONSOLE_API_KEY}` },
          body: JSON.stringify({
            event: 'user.signed_in',
            user_ref: identity.sub,
            metadata: { method: 'dex', email_verified: true },
          }),
          signal: AbortSignal.timeout(5000),
        });
      } catch { /* charts must never break sign-in */ }
    }
    return send(res, 200, { id_token: tokens.id_token });
  } catch (err) {
    console.error('dex exchange error', err && err.code ? err.code : 'unknown');
    return send(res, 401, { message: 'Dex sign-in could not be verified. Please try again or use email sign-in.' });
  }
}
