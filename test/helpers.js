/* Test harness: a real HTTP server around the API handler, a fresh in-memory Postgres (PGlite),
   and clients with their own cookie jars (separate sponsor / contributor / admin sessions). */
import http from 'node:http';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { freshDb } from '../server/db.js';
import { handle } from '../server/app.js';

export async function startServer({ demo = true } = {}) {
  const db = await freshDb({ demo });
  const server = http.createServer((req, res) => { if (req.url.startsWith('/api')) handle(req, res); else { res.statusCode = 404; res.end(); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { db, base, close: () => new Promise((r) => server.close(r)) };
}

export function client(base) {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(`${base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-BNTY-CSRF': '1', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) { const m = /bnty_sid=([^;]*)/.exec(sc); if (m) cookie = m[1] ? `bnty_sid=${m[1]}` : ''; }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  };
  return {
    get: (p, h) => call('GET', p, undefined, h), post: (p, b = {}, h) => call('POST', p, b, h), patch: (p, b = {}, h) => call('PATCH', p, b, h), del: (p, h) => call('DELETE', p, undefined, h),
    raw: call, get cookie() { return cookie; },
    demo: async (account) => call('POST', '/auth/demo', { account }),
  };
}

/* a real ed25519 wallet, signing like the Xeris Wallet's signMessage */
export function wallet() {
  const kp = nacl.sign.keyPair();
  const address = bs58.encode(kp.publicKey);
  return { address, sign: (msg) => bs58.encode(nacl.sign.detached(new TextEncoder().encode(msg), kp.secretKey)) };
}

export async function walletLogin(c, w) {
  const n = await c.post('/auth/nonce', { wallet: w.address });
  return c.post('/auth/verify', { wallet: w.address, nonce: n.data.nonce, signature: w.sign(n.data.message) });
}

export const days = (n) => new Date(Date.now() + n * 864e5).toISOString();

export function bountyBody(over = {}) {
  return {
    title: 'Build a tiny test widget for QA', description: 'A description that is long enough to pass the forty character minimum for bounties.',
    category: 'development', skills: ['js'], currency: 'XRS', amount: '100', positions: 1, deadline: days(10), claimMode: 'apply',
    submissionRequirements: 'Link to the repository and a short demo.', acceptance: ['Works', 'Has tests'], referenceLinks: [],
    eligibility: 'Anyone', contact: 'test@example.com', sponsorName: 'Test Sponsor', ...over,
  };
}
