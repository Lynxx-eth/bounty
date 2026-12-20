/* Authentication: wallet sign-in by signed nonce (ed25519, verified here), httpOnly session cookie.
   The server never sees, requests or stores a seed phrase or private key. */
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { ENV } from './env.js';
import { cookie, parseCookies, unauthorized, forbidden, badRequest, tooMany, HttpError } from './lib/http.js';
import { token, sha256, audit, rateLimit } from './lib/util.js';
import { BASE58 } from './lib/validate.js';

const COOKIE = 'bnty_sid';
const STEP_UP_MINUTES = 10;

/* Standard sign-in text (EIP-4361 style, "Xeris Sign-In v1"). The official Xeris Wallet signs it only
   when the first line names the requesting page's host and every URI line is that page's origin, so a
   phishing site cannot relay a BOUNTY challenge. Sensitive-action confirmations use the wallet's
   "<host> asks you to confirm an admin action:" form, bound the same way. Printable ASCII only. */
export function buildMessage({ wallet, host, origin, nonce, issued, expires, purpose }) {
  const head = purpose === 'step_up'
    ? `${host} asks you to confirm an admin action:`
    : `${host} wants you to sign in with your Xeris account:`;
  return [
    head,
    wallet,
    '',
    purpose === 'step_up'
      ? 'Confirm a sensitive action on BOUNTY. This proves you control this address.'
      : 'Sign in to BOUNTY. This proves you control this address.',
    'It does not authorise any transaction, transfer or token approval.',
    '',
    `URI: ${origin}`,
    'Version: 1',
    `Nonce: ${nonce}`,
    `Issued At: ${issued}`,
    `Expiration Time: ${expires}`,
  ].join('\n');
}

export async function createNonce(db, { wallet, host, origin, purpose = 'login', ip }) {
  if (!BASE58.test(wallet || '')) throw badRequest('That is not a valid Xeris address.', { field: 'wallet' });
  if (!(await rateLimit(db, `nonce:${ip}`, 20, 60))) throw tooMany();
  const nonce = token(16);
  const issued = new Date(); const exp = new Date(issued.getTime() + 5 * 60 * 1000);
  const message = buildMessage({ wallet, host, origin: origin || `https://${host}`, nonce, issued: issued.toISOString(), expires: exp.toISOString(), purpose });
  await db.query('INSERT INTO auth_nonces (nonce, wallet, message, purpose, expires_at) VALUES ($1,$2,$3,$4,$5)', [nonce, wallet, message, purpose, exp]);
  await db.query("DELETE FROM auth_nonces WHERE expires_at < now() - interval '1 hour'");
  return { nonce, message, expiresAt: exp.toISOString() };
}

export function verifySignature(wallet, message, signatureB58) {
  try {
    const pk = bs58.decode(wallet); const sig = bs58.decode(signatureB58);
    if (pk.length !== 32 || sig.length !== 64) return false;
    return nacl.sign.detached.verify(new TextEncoder().encode(message), sig, pk);
  } catch (e) { return false; }
}

/* consume a nonce exactly once and check its signature */
async function consumeNonce(db, { nonce, wallet, signature, purpose, ip }) {
  if (!(await rateLimit(db, `verify:${ip}`, 20, 60))) throw tooMany();
  const { rows } = await db.query(
    `UPDATE auth_nonces SET used_at = now() WHERE nonce = $1 AND used_at IS NULL AND expires_at > now() AND purpose = $2 RETURNING wallet, message`, [String(nonce || ''), purpose]);
  if (!rows.length) throw unauthorized('This sign-in request expired or was already used. Try again.');
  if (rows[0].wallet !== wallet) throw unauthorized('The address does not match the sign-in request.');
  if (!verifySignature(wallet, rows[0].message, String(signature || ''))) {
    await audit(db, { action: 'auth.bad_signature', type: 'wallet', id: wallet, ip });
    throw unauthorized('The wallet signature could not be verified.');
  }
  return rows[0];
}

async function startSession(db, res, user, req, ip, { stepUp = false } = {}) {
  const t = token(32);
  const exp = new Date(Date.now() + ENV.sessionDays * 864e5);
  await db.query('INSERT INTO sessions (id, user_id, expires_at, step_up_at, ip, user_agent) VALUES ($1,$2,$3,$4,$5,$6)',
    [sha256(t), user.id, exp, stepUp ? new Date() : null, ip, String(req.headers['user-agent'] || '').slice(0, 200)]);
  res.setHeader('Set-Cookie', cookie(COOKIE, t, { maxAge: ENV.sessionDays * 86400, secure: ENV.production }));
}

function defaultName(wallet) { return `Builder ${wallet.slice(0, 4)}…${wallet.slice(-4)}`; }

export async function walletLogin(db, req, res, { wallet, nonce, signature, ip }) {
  if (!BASE58.test(wallet || '')) throw badRequest('That is not a valid Xeris address.');
  await consumeNonce(db, { nonce, wallet, signature, purpose: 'login', ip });
  const user = await db.tx(async (q) => {
    let { rows } = await q.query('SELECT * FROM users WHERE wallet = $1 FOR UPDATE', [wallet]);
    let u = rows[0];
    if (!u) {
      ({ rows } = await q.query('INSERT INTO users (wallet, display_name) VALUES ($1,$2) RETURNING *', [wallet, defaultName(wallet)]));
      u = rows[0];
      await audit(q, { actor: u.id, action: 'user.created', type: 'user', id: u.id, ip });
    }
    if (u.status === 'suspended') throw forbidden('This account is suspended. Contact support to appeal.');
    // Bootstrap allowlist, controlled by whoever deploys. A wallet alone never grants admin.
    if (u.role !== 'admin' && ENV.adminWallets.includes(wallet)) {
      ({ rows } = await q.query("UPDATE users SET role = 'admin', updated_at = now() WHERE id = $1 RETURNING *", [u.id]));
      u = rows[0];
      await audit(q, { actor: u.id, action: 'admin.bootstrap_allowlist', type: 'user', id: u.id, ip });
    }
    await audit(q, { actor: u.id, action: 'auth.login', type: 'user', id: u.id, ip, meta: { method: 'wallet' } });
    return u;
  });
  await startSession(db, res, user, req, ip, { stepUp: true });
  return user;
}

/* Demo accounts exist only in demo mode, are labelled everywhere, and handle no real value. */
export const DEMO_ACCOUNTS = {
  sponsor: { wallet: 'DemoSponsor1111111111111111111111111111111', name: 'Demo Sponsor' },
  contributor: { wallet: 'DemoContributor111111111111111111111111111', name: 'Demo Contributor' },
  contributor2: { wallet: 'DemoContributorTwo11111111111111111111111', name: 'Demo Contributor 2' },
  admin: { wallet: 'DemoAdmin11111111111111111111111111111111', name: 'Demo Admin' },
  admin2: { wallet: 'DemoAdminTwo111111111111111111111111111111', name: 'Demo Admin 2' },
};

export async function demoLogin(db, req, res, { account, ip }) {
  if (!ENV.demo) throw forbidden('Demo accounts are disabled on this deployment.');
  const d = DEMO_ACCOUNTS[account]; if (!d) throw badRequest('Unknown demo account.');
  const { rows } = await db.query('SELECT * FROM users WHERE wallet = $1 AND is_demo = true', [d.wallet]);
  if (!rows.length) throw new HttpError(500, 'demo_missing', 'Demo data is not seeded.');
  if (rows[0].status === 'suspended') throw forbidden('This demo account is suspended. An admin can reactivate it.');
  await audit(db, { actor: rows[0].id, action: 'auth.login', type: 'user', id: rows[0].id, ip, meta: { method: 'demo' } });
  await startSession(db, res, rows[0], req, ip, { stepUp: true });
  return rows[0];
}

export async function stepUp(db, ctx, { nonce, signature, demo }) {
  const u = ctx.user;
  if (demo) {
    if (!u.is_demo) throw forbidden('Confirm with your wallet signature.');
  } else {
    await consumeNonce(db, { nonce, wallet: u.wallet, signature, purpose: 'step_up', ip: ctx.ip });
  }
  await db.query('UPDATE sessions SET step_up_at = now() WHERE id = $1', [ctx.session.id]);
  await audit(db, { actor: u.id, action: 'auth.step_up', type: 'user', id: u.id, ip: ctx.ip });
}

export async function loadSession(db, req) {
  const t = parseCookies(req)[COOKIE]; if (!t || t.length > 100) return null;
  const { rows } = await db.query(
    `SELECT s.id AS sid, s.step_up_at, s.last_seen_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1 AND s.revoked_at IS NULL AND s.expires_at > now()`, [sha256(t)]);
  if (!rows.length) return null;
  const r = rows[0];
  if (Date.now() - new Date(r.last_seen_at).getTime() > 5 * 60 * 1000) await db.query('UPDATE sessions SET last_seen_at = now() WHERE id = $1', [r.sid]);
  const { sid, step_up_at, last_seen_at, ...user } = r;
  return { session: { id: sid, stepUpAt: step_up_at }, user };
}

export async function logout(db, ctx) {
  if (ctx.session) await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [ctx.session.id]);
  ctx.res.setHeader('Set-Cookie', cookie(COOKIE, '', { maxAge: 0, secure: ENV.production }));
}

/* guards */
export function requireUser(ctx) {
  if (!ctx.user) throw unauthorized();
  if (ctx.user.status === 'suspended') throw forbidden('This account is suspended.');
  return ctx.user;
}
export function requireAdmin(ctx) {
  const u = requireUser(ctx);
  if (u.role !== 'admin') throw forbidden('Admin access only.');
  return u;
}
export function requireStepUp(ctx) {
  const at = ctx.session && ctx.session.stepUpAt ? new Date(ctx.session.stepUpAt).getTime() : 0;
  if (Date.now() - at > STEP_UP_MINUTES * 60 * 1000) throw new HttpError(403, 'step_up_required', 'Confirm this sensitive action with your wallet signature first.');
}
