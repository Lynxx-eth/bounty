/* BOUNTY API. One handler for Vercel (api/index.js) and the Vite dev server (vite.config.js). */
import { getDb } from './db.js';
import { ENV } from './env.js';
import { router, send, readJson, clientIp, HttpError, forbidden, badRequest } from './lib/http.js';
import { createNonce, walletLogin, demoLogin, stepUp, loadSession, logout, requireUser, requireAdmin, requireStepUp, DEMO_ACCOUNTS } from './auth.js';
import * as B from './services/bounties.js';
import * as W from './services/work.js';
import * as P from './services/payments.js';
import * as R from './services/reports.js';
import * as D from './services/disputes.js';
import * as F from './services/files.js';
import * as A from './services/admin.js';
import * as M from './services/me.js';
import { getSettings, currencyMap, bountyByRef } from './services/common.js';
import { audit } from './lib/util.js';

/* public Xeris endpoints, from the official explorer (explorer.xerisweb.com/network.mjs).
   A wallet on one network must not pay a deployment that verifies on the other. */
const KNOWN_XERIS = [
  { network: 'mainnet', hosts: ['explorer-api.xerisweb.com', 'mainnetrpc.xerisweb.com'] },
  { network: 'testnet', hosts: ['138.197.116.81', 'rpc.xerisweb.com'] },
];

const r = router();
const ok = (data = {}) => ({ ok: true, ...data });

/* ---------- public ---------- */
r.get('/health', async ({ db }) => ok({ db: db.kind }));
r.get('/config', async ({ db }) => {
  const s = await getSettings(db);
  const { rows: cats } = await db.query('SELECT id, name, description, hue, icon, is_security, active, sort FROM categories ORDER BY sort, name');
  const { rows: curs } = await db.query('SELECT code, name, decimals, enabled, note FROM currencies ORDER BY code');
  return ok({
    demo: ENV.demo, demoAccounts: ENV.demo ? Object.keys(DEMO_ACCOUNTS) : [], testPayments: ENV.testPayments,
    xerisPayments: ENV.xeris.enabled && !!ENV.xeris.explorerUrl, xerisNetwork: ENV.xeris.network,
    xerisExplorerHost: (() => { try { return ENV.xeris.explorerUrl ? new URL(ENV.xeris.explorerUrl).hostname : null; } catch (e) { return null; } })(),
    xerisOtherNetworkHosts: (() => { let h = null; try { h = new URL(ENV.xeris.explorerUrl).hostname; } catch (e) { /* none */ } return KNOWN_XERIS.filter((k) => k.hosts.every((x) => x !== h)).flatMap((k) => k.hosts); })(),
    persistent: db.persistent, dbKind: db.kind,
    feeBps: Number(s.fee_bps), feePolicy: s.fee_policy, treasuryWallet: await P.treasuryWallet(db) || null,
    categories: cats.map((c) => ({ id: c.id, name: c.name, description: c.description, hue: c.hue, icon: c.icon, isSecurity: c.is_security, active: c.active })),
    currencies: curs, methodLabels: P.METHOD_LABEL, allowedUploads: F.ALLOWED_EXT, maxUploadMb: ENV.maxUploadBytes / 1024 / 1024,
  });
});
r.get('/xeris/blockhash', async ({ db, ip }) => {
  if (!ENV.xeris.enabled || !ENV.xeris.explorerUrl) throw new HttpError(409, 'xeris_disabled', 'Xeris payments are not enabled on this deployment.');
  const { rateLimit } = await import('./lib/util.js');
  if (!(await rateLimit(db, `bh:${ip}`, 30, 60))) throw new HttpError(429, 'rate_limited', 'Too many requests. Wait a moment.');
  const W = await import('./services/xeriswire.js');
  for (const attempt of [() => W.latestBlockhash(), () => W.latestBlockhash(fetch, ENV.xeris.explorerUrl), () => W.latestBlockhash()]) {
    try { return ok({ blockhash: await attempt(), network: ENV.xeris.network }); } catch (e) { /* try the next */ }
  }
  throw new HttpError(502, 'xeris_unreachable', 'The Xeris network did not answer. Try again in a moment.');
});
r.get('/categories', async ({ db }) => ok({ categories: (await db.query('SELECT * FROM categories WHERE active ORDER BY sort, name')).rows }));
r.post('/quote', async ({ db, body }) => { const qt = await B.quoteFor(db, await body()); const { raw, cur, settings, ...view } = qt; return ok({ quote: view }); });

/* ---------- auth ---------- */
r.post('/auth/nonce', async ({ db, body, req, ip }) => {
  const b = await body();
  // the wallet checks that the message names the page asking for it: use the page's own origin
  let host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  let origin = `https://${host}`;
  try { const o = new URL(String(req.headers.origin || '')); if (o.host === host || !req.headers['x-forwarded-host']) { host = o.host; origin = o.origin; } } catch (e) { /* no Origin header */ }
  return ok(await createNonce(db, { wallet: String(b.wallet || '').trim(), host, origin, purpose: b.purpose === 'step_up' ? 'step_up' : 'login', ip }));
});
r.post('/auth/verify', async ({ db, body, req, res, ip }) => { const b = await body(); const u = await walletLogin(db, req, res, { wallet: String(b.wallet || '').trim(), nonce: b.nonce, signature: b.signature, ip }); return ok({ user: M.meView(u) }); });
r.post('/auth/demo', async ({ db, body, req, res, ip }) => { const b = await body(); const u = await demoLogin(db, req, res, { account: String(b.account || ''), ip }); return ok({ user: M.meView(u) }); });
r.post('/auth/step-up', async (ctx) => { requireUser(ctx); const b = await ctx.body(); await stepUp(ctx.db, ctx, { nonce: b.nonce, signature: b.signature, demo: b.demo === true }); return ok(); });
r.post('/auth/logout', async (ctx) => { await logout(ctx.db, ctx); return ok(); });

/* ---------- me ---------- */
r.get('/me', async (ctx) => ok({ user: ctx.user ? M.meView(ctx.user) : null, stepUpFresh: !!(ctx.session?.stepUpAt && Date.now() - new Date(ctx.session.stepUpAt).getTime() < 10 * 60 * 1000) }));
r.patch('/me', async (ctx) => ok({ user: await M.updateProfile(ctx.db, requireUser(ctx), await ctx.body(), ctx.ip) }));
r.get('/me/dashboard', async (ctx) => ok(await M.dashboard(ctx.db, requireUser(ctx))));
r.get('/me/notifications', async (ctx) => ok(await M.notifications(ctx.db, requireUser(ctx))));
r.post('/me/notifications/read', async (ctx) => { const b = await ctx.body(); await M.markRead(ctx.db, requireUser(ctx), b.ids); return ok(); });
r.post('/me/admin-invite/accept', async (ctx) => { const u = requireUser(ctx); requireStepUp(ctx); await A.acceptAdminInvite(ctx.db, u, ctx.ip); return ok(); });

/* ---------- bounties ---------- */
r.get('/bounties', async ({ db, query }) => ok({ bounties: await B.listBounties(db, query) }));
r.post('/bounties', async (ctx) => ok({ bounty: { ref: (await B.createBounty(ctx.db, requireUser(ctx), await ctx.body(), ctx.ip)).ref } }));
r.get('/bounties/:ref', async (ctx) => ok({ bounty: await B.getBountyDetail(ctx.db, ctx.params.ref, ctx.user) }));
r.patch('/bounties/:ref', async (ctx) => ok({ bounty: { ref: (await B.updateBounty(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip)).ref } }));
r.post('/bounties/:ref/confirm-terms', async (ctx) => { await B.submitForFunding(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok(); });
r.post('/bounties/:ref/back-to-draft', async (ctx) => { await B.backToDraft(ctx.db, requireUser(ctx), ctx.params.ref, ctx.ip); return ok(); });
r.post('/bounties/:ref/fund', async (ctx) => {
  const b = await ctx.body();
  const key = String(ctx.req.headers['idempotency-key'] || b.idempotencyKey || '');
  let p = await P.fundBounty(ctx.db, requireUser(ctx), ctx.params.ref, { ...b, idempotencyKey: key }, ctx.ip);
  if (p.method === 'xeris' && p.signed_tx) p = await P.submitPending(ctx.db, p.ref).catch(() => p);
  else if (p.method === 'xeris') p = await P.autoCheck(ctx.db, p.ref, ctx.user.id).catch(() => p);
  return ok({ payment: { ref: p.ref, status: p.status, submitted: !!p.submitted_at, txHash: p.tx_hash } });
});
r.post('/bounties/:ref/publish', async (ctx) => { await B.publish(ctx.db, requireUser(ctx), ctx.params.ref, ctx.ip); return ok(); });
r.post('/bounties/:ref/pause', async (ctx) => { await B.pause(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok(); });
r.post('/bounties/:ref/resume', async (ctx) => { await B.resume(ctx.db, requireUser(ctx), ctx.params.ref, ctx.ip); return ok(); });
r.post('/bounties/:ref/cancel', async (ctx) => { await B.cancel(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok(); });
r.post('/bounties/:ref/complete', async (ctx) => { await B.complete(ctx.db, requireUser(ctx), ctx.params.ref, ctx.ip); return ok(); });
r.post('/bounties/:ref/reviewers', async (ctx) => { const b = await ctx.body(); const u = await B.addReviewer(ctx.db, requireUser(ctx), ctx.params.ref, b.wallet, ctx.ip); return ok({ reviewer: { id: u.id, name: u.display_name } }); });
r.del('/bounties/:ref/reviewers/:userId', async (ctx) => { await B.removeReviewer(ctx.db, requireUser(ctx), ctx.params.ref, Number(ctx.params.userId), ctx.ip); return ok(); });
r.get('/bounties/:ref/reviewers', async (ctx) => {
  const u = requireUser(ctx); const b = await bountyByRef(ctx.db, ctx.params.ref);
  if (b.sponsor_id !== u.id) throw forbidden();
  const { rows } = await ctx.db.query('SELECT u.id, u.display_name, u.wallet FROM bounty_reviewers r JOIN users u ON u.id = r.user_id WHERE r.bounty_id = $1', [b.id]);
  return ok({ reviewers: rows.map((x) => ({ id: x.id, name: x.display_name, wallet: x.wallet })) });
});

/* ---------- applications & submissions ---------- */
r.get('/bounties/:ref/applications', async (ctx) => ok({ applications: await W.listApplications(ctx.db, requireUser(ctx), ctx.params.ref) }));
r.post('/bounties/:ref/applications', async (ctx) => { const a = await W.apply(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok({ application: { id: a.id, status: a.status } }); });
r.post('/applications/:id/decision', async (ctx) => { const a = await W.decide(ctx.db, requireUser(ctx), Number(ctx.params.id), await ctx.body(), ctx.ip); return ok({ application: { id: a.id, status: a.status } }); });
r.post('/applications/:id/withdraw', async (ctx) => { await W.withdraw(ctx.db, requireUser(ctx), Number(ctx.params.id), ctx.ip); return ok(); });
r.post('/bounties/:ref/submissions', async (ctx) => { const s = await W.submitWork(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok({ submission: { id: s.id, version: s.version, receipt: s.receipt, createdAt: s.created_at } }); });
r.get('/bounties/:ref/submissions', async (ctx) => {
  const u = requireUser(ctx);
  const rows = await W.listSubmissions(ctx.db, u, ctx.params.ref);
  const b = await bountyByRef(ctx.db, ctx.params.ref); const cur = (await currencyMap(ctx.db))[b.currency];
  const out = [];
  for (const s of rows) out.push({ ...(await B.submissionView(ctx.db, s, cur)), contributor: { id: s.contributor_id, name: s.display_name, wallet: s.wallet }, applicationId: s.application_id });
  return ok({ submissions: out });
});
r.post('/submissions/:id/review', async (ctx) => { const x = await W.reviewSubmission(ctx.db, requireUser(ctx), Number(ctx.params.id), await ctx.body(), ctx.ip); return ok({ status: x.submission.status, payout: x.payout ? { ref: x.payout.ref, status: x.payout.status } : null }); });

/* ---------- payments ---------- */
r.get('/bounties/:ref/payments', async (ctx) => ok({ payments: await P.bountyPayments(ctx.db, requireUser(ctx), ctx.params.ref) }));
r.post('/payments/:ref/record', async (ctx) => { const p = await P.recordPayout(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok({ payment: { ref: p.ref, status: p.status } }); });
r.post('/payments/:ref/confirm-receipt', async (ctx) => { const p = await P.confirmReceipt(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok({ payment: { ref: p.ref, status: p.status } }); });
r.post('/payments/:ref/recheck', async (ctx) => { const p = await P.recheckChain(ctx.db, requireUser(ctx), ctx.params.ref); return ok({ payment: { ref: p.ref, status: p.status, txHash: p.tx_hash || null } }); });

/* ---------- files ---------- */
r.post('/files', async (ctx) => ok({ file: await F.upload(ctx.db, requireUser(ctx), await ctx.body(), ctx.ip) }));
r.get('/files/:id', async (ctx) => { const f = await F.download(ctx.db, requireUser(ctx), ctx.params.id, ctx.ip); return { __raw: f }; });

/* ---------- security reports ---------- */
r.post('/bounties/:ref/reports', async (ctx) => { const x = await R.createReport(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok({ report: { ref: x.ref } }); });
r.get('/reports/:ref', async (ctx) => ok({ report: await R.getReport(ctx.db, requireUser(ctx), ctx.params.ref, ctx.ip) }));
r.post('/reports/:ref/comments', async (ctx) => { await R.commentReport(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok(); });
r.post('/reports/:ref/triage', async (ctx) => { const x = await R.triageReport(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok({ status: x.status }); });
r.post('/reports/:ref/reward', async (ctx) => { const p = await R.rewardReport(ctx.db, requireUser(ctx), ctx.params.ref, await ctx.body(), ctx.ip); return ok({ payment: { ref: p.ref, status: p.status } }); });

/* ---------- disputes ---------- */
r.post('/disputes', async (ctx) => { const d = await D.openDispute(ctx.db, requireUser(ctx), await ctx.body(), ctx.ip); return ok({ dispute: { ref: d.ref } }); });

/* ---------- admin ---------- */
const admin = (fn, { stepUp: su = false } = {}) => async (ctx) => { const a = requireAdmin(ctx); if (su) requireStepUp(ctx); return fn(ctx, a); };
r.get('/admin/overview', admin(async ({ db }) => ok({ metrics: await A.metrics(db), finance: await A.financeOverview(db) })));
r.get('/admin/bounties', admin(async ({ db }) => ok({ bounties: await A.moderationQueue(db) })));
r.post('/admin/bounties/:ref/hide', admin(async (ctx, a) => { await A.setHidden(ctx.db, a, ctx.params.ref, await ctx.body(), ctx.ip); return ok(); }));
r.post('/admin/bounties/:ref/pause', admin(async (ctx, a) => { await B.pause(ctx.db, a, ctx.params.ref, await ctx.body(), ctx.ip, { asAdmin: true }); return ok(); }));
r.post('/admin/bounties/:ref/resume', admin(async (ctx, a) => { await B.resume(ctx.db, a, ctx.params.ref, ctx.ip, { asAdmin: true }); return ok(); }));
r.post('/admin/bounties/:ref/cancel', admin(async (ctx, a) => { await B.cancel(ctx.db, a, ctx.params.ref, await ctx.body(), ctx.ip, { asAdmin: true }); return ok(); }, { stepUp: true }));
r.post('/admin/bounties/:ref/verify-security', admin(async (ctx, a) => { await A.verifySecurityAuthorization(ctx.db, a, ctx.params.ref, await ctx.body(), ctx.ip); return ok(); }, { stepUp: true }));
r.post('/admin/bounties/:ref/refund', admin(async (ctx, a) => { const p = await P.createRefund(ctx.db, a, ctx.params.ref, await ctx.body(), ctx.ip); return ok({ payment: { ref: p.ref, status: p.status } }); }, { stepUp: true }));
r.get('/admin/users', admin(async ({ db, query }) => ok({ users: await A.listUsers(db, query) })));
r.post('/admin/users/:id/status', admin(async (ctx, a) => { await A.setUserStatus(ctx.db, a, Number(ctx.params.id), await ctx.body(), ctx.ip); return ok(); }, { stepUp: true }));
r.post('/admin/users/:id/revoke-admin', admin(async (ctx, a) => { await A.revokeAdmin(ctx.db, a, Number(ctx.params.id), ctx.ip); return ok(); }, { stepUp: true }));
r.get('/admin/invites', admin(async ({ db }) => ok({ invites: await A.listInvites(db) })));
r.post('/admin/invites', admin(async (ctx, a) => { await A.inviteAdmin(ctx.db, a, await ctx.body(), ctx.ip); return ok(); }, { stepUp: true }));
r.post('/admin/invites/:id/revoke', admin(async (ctx, a) => { await A.revokeInvite(ctx.db, a, Number(ctx.params.id), ctx.ip); return ok(); }, { stepUp: true }));
r.get('/admin/categories', admin(async ({ db }) => ok({ categories: (await db.query('SELECT * FROM categories ORDER BY sort, name')).rows })));
r.post('/admin/categories', admin(async (ctx, a) => { await A.upsertCategory(ctx.db, a, await ctx.body(), ctx.ip); return ok(); }));
r.get('/admin/payments', admin(async ({ db, query }) => ok({ payments: await A.paymentQueue(db, query) })));
r.post('/admin/payments/:ref/verify', admin(async (ctx, a) => { const p = await P.verifyManual(ctx.db, a, ctx.params.ref, await ctx.body(), ctx.ip); return ok({ payment: { ref: p.ref, status: p.status } }); }, { stepUp: true }));
r.post('/admin/payments/:ref/record', admin(async (ctx, a) => {
  let p = await P.recordPayout(ctx.db, a, ctx.params.ref, await ctx.body(), ctx.ip);
  if (p.method === 'xeris' && p.signed_tx) p = await P.submitPending(ctx.db, p.ref).catch(() => p);
  else if (p.method === 'xeris' && p.tx_hash) p = await P.autoCheck(ctx.db, p.ref, a.id).catch(() => p);
  return ok({ payment: { ref: p.ref, status: p.status } });
}, { stepUp: true }));
r.post('/admin/payments/recheck-all', admin(async ({ db }, a) => {
  const out = [];
  for (const pref of await P.pendingChainRefs(db)) { const p = await P.autoCheck(db, pref, a.id).catch(() => null); if (p) out.push({ ref: p.ref, status: p.status }); }
  return ok({ checked: out });
}));
r.get('/admin/disputes', admin(async ({ db, query }) => ok({ disputes: await D.listDisputes(db, query) })));
r.post('/admin/disputes/:ref/resolve', admin(async (ctx, a) => { await D.resolveDispute(ctx.db, a, ctx.params.ref, await ctx.body(), ctx.ip); return ok(); }, { stepUp: true }));
r.get('/admin/settings', admin(async ({ db }) => { const s = await getSettings(db); return ok({ settings: { feeBps: Number(s.fee_bps), feePolicy: s.fee_policy, treasuryWallet: s.treasury_wallet || '' } }); }));
r.post('/admin/settings', admin(async (ctx, a) => { await A.updateSettings(ctx.db, a, await ctx.body(), ctx.ip); return ok(); }, { stepUp: true }));
r.get('/admin/audit', admin(async ({ db, query }) => ok({ entries: await A.auditLog(db, query) })));

/* ---------- handler ---------- */
function pathOf(req) {
  const u = new URL(req.url, 'http://x');
  let p = u.searchParams.get('__path');
  if (p === null) p = u.pathname.replace(/^\/api/, '');
  p = `/${String(p).replace(/^\/+/, '')}`;
  const query = Object.fromEntries([...u.searchParams.entries()].filter(([k]) => k !== '__path'));
  return { path: p === '/' ? '/' : p.replace(/\/+$/, ''), query };
}

function csrfOk(req) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return true;
  if (req.headers['x-bnty-csrf'] !== '1') return false;   // custom header: cross-site forms cannot send it without CORS, which we never allow
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  try { return new URL(origin).host === host; } catch (e) { return false; }
}

export async function handle(req, res) {
  let db = null;
  try {
    const { path, query } = pathOf(req);
    const m = r.match(req.method, path);
    if (!m) throw new HttpError(404, 'not_found', 'Unknown API route.');
    if (m.methodNotAllowed) throw new HttpError(405, 'method_not_allowed', 'Method not allowed.');
    if (!csrfOk(req)) throw forbidden('Request blocked by cross-site protection. Reload the page and try again.');
    db = await getDb();
    const sess = await loadSession(db, req);
    let bodyCache;
    const ctx = { req, res, db, query, params: m.params, ip: clientIp(req), user: sess?.user || null, session: sess?.session || null,
      body: async () => (bodyCache === undefined ? (bodyCache = await readJson(req)) : bodyCache) };
    const out = await m.handler(ctx);
    if (out && out.__raw) return send(res, 200, out.__raw.body, out.__raw.headers);
    send(res, 200, out ?? ok());
  } catch (e) {
    if (e && e.audit && db) { try { await audit(db, e.audit); } catch (e2) { console.error('[audit]', e2); } }
    if (e instanceof HttpError) return send(res, e.status, { ok: false, error: e.code, message: e.message, ...(e.extra || {}) });
    if (e && e.code === '23505') return send(res, 409, { ok: false, error: 'conflict', message: 'That would create a duplicate record.' });
    if (e && (e.code === '23514' || e.code === '22P02' || e.code === '22003')) return send(res, 400, { ok: false, error: 'bad_request', message: 'Some values are not valid.' });
    console.error('[api]', e);
    send(res, 500, { ok: false, error: 'server_error', message: 'Something went wrong on our side. Nothing was changed.' });
  }
}

export { badRequest };
