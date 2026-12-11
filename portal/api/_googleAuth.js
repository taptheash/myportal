// Google service-account access token, signed with Web Crypto (RS256 JWT -> OAuth token).
// Replaces google-auth-library so the same code runs on Cloudflare Workers and on Node 18+
// (both provide globalThis.crypto.subtle and fetch).

const subtle = (globalThis.crypto && globalThis.crypto.subtle) || require('crypto').webcrypto.subtle;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
let cached = null; // { token, exp } reused while the isolate/process stays warm

function b64url(bytes) {
  let s = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const b64urlJson = (obj) => b64url(new TextEncoder().encode(JSON.stringify(obj)));

function pemToPkcs8(pem) {
  const body = pem
    .replace(/\\n/g, '\n') // env vars often store newlines as literal \n
    .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s+/g, '');
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function getServiceAccountToken({ email, privateKey, scopes }) {
  const now = Math.floor(Date.now() / 1000);
  if (cached && cached.exp - 60 > now) return cached.token;

  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = { iss: email, scope: scopes.join(' '), aud: TOKEN_URL, iat: now, exp: now + 3600 };
  const unsigned = `${b64urlJson(header)}.${b64urlJson(claims)}`;

  const key = await subtle.importKey(
    'pkcs8', pemToPkcs8(privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const assertion = `${unsigned}.${b64url(sig)}`;

  const resp = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.access_token) {
    throw new Error(`Google token request failed: ${data.error_description || data.error || resp.status}`);
  }
  cached = { token: data.access_token, exp: now + (data.expires_in || 3600) };
  return cached.token;
}

module.exports = { getServiceAccountToken };
