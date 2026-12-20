/* Administration: moderation, users and roles, categories, settings, finance and audit history.
   Sensitive actions (roles, suspensions, settings, payment verification, security authorization) require a
   fresh wallet signature (step-up) and are audit-logged. */
import { v, check, BASE58 } from '../lib/validate.js';
import { badRequest, forbidden, conflict, notFound } from '../lib/http.js';
import { audit, notify } from '../lib/util.js';
import { U } from '../lib/money.js';
import { bountyByRef, currencyMap, money, getSettings } from './common.js';
import { bountyView } from './bounties.js';
import { paymentView, paymentEvents } from './payments.js';

export async function listUsers(db, { q = '' } = {}) {
  const vals = []; let where = '';
  if (q) { vals.push(`%${String(q).slice(0, 60).replace(/[%_\\]/g, '\\$&')}%`); where = 'WHERE display_name ILIKE $1 OR wallet ILIKE $1'; }
  const { rows } = await db.query(`SELECT u.id, u.wallet, u.display_name, u.role, u.status, u.suspended_reason, u.is_demo, u.created_at,
      (SELECT count(*)::int FROM bounties b WHERE b.sponsor_id = u.id) AS bounties,
      (SELECT count(*)::int FROM applications a WHERE a.contributor_id = u.id) AS applications
    FROM users u ${where} ORDER BY u.id DESC LIMIT 200`, vals);
  return rows;
}

export async function setUserStatus(db, admin, userId, body, ip) {
  const d = check(body, { status: v.oneOf(['active', 'suspended']), reason: v.str({ max: 500 }) });
  return db.tx(async (q) => {
    const { rows } = await q.query('SELECT * FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (!rows.length) throw notFound('User not found.');
    const u = rows[0];
    if (u.id === admin.id) throw forbidden('You cannot change your own account status.');
    if (d.status === 'suspended' && d.reason.length < 5) throw badRequest('Give a reason for the suspension.', { field: 'reason' });
    if (u.role === 'admin' && d.status === 'suspended') throw conflict('Revoke admin access before suspending this account.');
    await q.query('UPDATE users SET status = $2, suspended_reason = $3, updated_at = now() WHERE id = $1', [u.id, d.status, d.status === 'suspended' ? d.reason : null]);
    if (d.status === 'suspended') await q.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [u.id]);
    await audit(q, { actor: admin.id, action: d.status === 'suspended' ? 'admin.user_suspended' : 'admin.user_reactivated', type: 'user', id: u.id, ip, meta: { reason: d.reason } });
  });
}

/* admin access is granted only by invitation; the invitee accepts after signing in */
export async function inviteAdmin(db, admin, body, ip) {
  const d = check(body, { wallet: v.str({ min: 32, max: 44, pattern: BASE58, label: 'Wallet address' }) });
  return db.tx(async (q) => {
    const { rows: u } = await q.query("SELECT id, role FROM users WHERE wallet = $1", [d.wallet]);
    if (u[0]?.role === 'admin') throw conflict('That account is already an admin.');
    const { rows } = await q.query('INSERT INTO admin_invites (wallet, invited_by) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING *', [d.wallet, admin.id]);
    if (!rows.length) throw conflict('An invitation is already pending for that address.');
    if (u[0]) await notify(q, u[0].id, { kind: 'admin.invite', title: 'You were invited to be a BOUNTY admin', body: 'Accept from your dashboard. You will confirm with a wallet signature.', link: './dashboard.html' });
    await audit(q, { actor: admin.id, action: 'admin.invite_created', type: 'admin_invite', id: rows[0].id, ip, meta: { wallet: d.wallet } });
    return rows[0];
  });
}

export async function acceptAdminInvite(db, user, ip) {
  return db.tx(async (q) => {
    const { rows } = await q.query("SELECT * FROM admin_invites WHERE wallet = $1 AND status = 'pending' FOR UPDATE", [user.wallet]);
    if (!rows.length) throw notFound('No pending invitation for this account.');
    await q.query("UPDATE admin_invites SET status = 'accepted', decided_at = now() WHERE id = $1", [rows[0].id]);
    await q.query("UPDATE users SET role = 'admin', updated_at = now() WHERE id = $1", [user.id]);
    await audit(q, { actor: user.id, action: 'admin.invite_accepted', type: 'user', id: user.id, ip, meta: { invitedBy: rows[0].invited_by } });
  });
}

export async function revokeAdmin(db, admin, userId, ip) {
  return db.tx(async (q) => {
    if (Number(userId) === admin.id) throw forbidden('Ask another admin to remove your access.');
    const { rows } = await q.query("SELECT * FROM users WHERE id = $1 AND role = 'admin' FOR UPDATE", [userId]);
    if (!rows.length) throw notFound('That account is not an admin.');
    await q.query("UPDATE users SET role = 'user', updated_at = now() WHERE id = $1", [userId]);
    await q.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
    await audit(q, { actor: admin.id, action: 'admin.role_revoked', type: 'user', id: userId, ip });
  });
}

export async function listInvites(db) {
  const { rows } = await db.query("SELECT i.*, u.display_name AS invited_by_name FROM admin_invites i JOIN users u ON u.id = i.invited_by ORDER BY i.id DESC LIMIT 50");
  return rows;
}

export async function revokeInvite(db, admin, id, ip) {
  const { rows } = await db.query("UPDATE admin_invites SET status = 'revoked', decided_at = now() WHERE id = $1 AND status = 'pending' RETURNING *", [id]);
  if (!rows.length) throw notFound('No pending invitation.');
  await audit(db, { actor: admin.id, action: 'admin.invite_revoked', type: 'admin_invite', id, ip });
}

/* ---------- categories ---------- */
const CAT_SPEC = {
  id: v.str({ min: 2, max: 31, pattern: /^[a-z][a-z0-9-]{1,30}$/, label: 'Category id' }),
  name: v.str({ min: 2, max: 40, label: 'Name' }),
  description: v.str({ max: 300 }),
  hue: v.str({ min: 7, max: 7, pattern: /^#[0-9a-fA-F]{6}$/, label: 'Colour' }),
  icon: v.oneOf(['code', 'shield', 'pen', 'flask', 'users', 'book', 'bug', 'grid', 'target', 'rocket', 'star', 'layers'], { label: 'Icon' }),
  isSecurity: v.bool(),
  active: v.bool(),
  sort: v.int({ min: 0, max: 1000, optional: true }),
};
export async function upsertCategory(db, admin, body, ip) {
  const d = check(body, CAT_SPEC);
  await db.query(`INSERT INTO categories (id, name, description, hue, icon, is_security, active, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
    ON CONFLICT (id) DO UPDATE SET name = $2, description = $3, hue = $4, icon = $5, is_security = $6, active = $7, sort = $8`,
  [d.id, d.name, d.description, d.hue, d.icon, d.isSecurity, d.active, d.sort ?? 100]);
  await audit(db, { actor: admin.id, action: 'admin.category_saved', type: 'category', id: d.id, ip, meta: d });
}

/* ---------- moderation ---------- */
export async function setHidden(db, admin, bref, body, ip) {
  const d = check(body, { hidden: v.bool(), reason: v.str({ max: 500 }) });
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (d.hidden && d.reason.length < 5) throw badRequest('Give a moderation reason.', { field: 'reason' });
    await q.query('UPDATE bounties SET hidden = $2, hidden_reason = $3, updated_at = now() WHERE id = $1', [b.id, d.hidden, d.hidden ? d.reason : null]);
    await notify(q, b.sponsor_id, { kind: 'moderation', title: d.hidden ? `Your bounty was hidden: ${b.title}` : `Your bounty is visible again: ${b.title}`, body: d.reason, link: `./bounty.html?id=${b.ref}` });
    await audit(q, { actor: admin.id, action: d.hidden ? 'admin.bounty_hidden' : 'admin.bounty_unhidden', type: 'bounty', id: b.ref, ip, meta: { reason: d.reason } });
  });
}

export async function verifySecurityAuthorization(db, admin, bref, body, ip) {
  const d = check(body, { verified: v.bool(), note: v.str({ max: 1000 }) });
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (!b.security) throw conflict('This is not a security program.');
    if (b.sponsor_id === admin.id) throw forbidden('You sponsor this program. Another admin must verify its authorization.');
    if (d.verified && d.note.length < 10) throw badRequest('Record how the written authorization was checked (at least 10 characters).', { field: 'note' });
    await q.query('UPDATE bounties SET security_verified_by = $2, security_verified_at = $3, updated_at = now() WHERE id = $1', [b.id, d.verified ? admin.id : null, d.verified ? new Date() : null]);
    await notify(q, b.sponsor_id, { kind: 'security.authorization', title: d.verified ? `Authorization verified: ${b.title}` : `Authorization not verified: ${b.title}`, body: d.note, link: `./bounty.html?id=${b.ref}` });
    await audit(q, { actor: admin.id, action: d.verified ? 'admin.security_authorization_verified' : 'admin.security_authorization_unverified', type: 'bounty', id: b.ref, ip, meta: { note: d.note, reference: b.security.authorization?.reference } });
  });
}

export async function moderationQueue(db) {
  const { rows } = await db.query(`SELECT b.*, u.display_name AS sponsor_display FROM bounties b JOIN users u ON u.id = b.sponsor_id ORDER BY
    CASE WHEN b.security IS NOT NULL AND b.security_verified_at IS NULL AND b.status <> 'cancelled' THEN 0 WHEN b.hidden THEN 1 ELSE 2 END, b.updated_at DESC LIMIT 200`);
  const curs = await currencyMap(db);
  return rows.map((b) => bountyView(b, curs[b.currency], { sponsorDisplay: b.sponsor_display, securityReference: b.security?.authorization?.reference || null, securityOwner: b.security?.authorization?.ownerName || null }));
}

/* ---------- settings ---------- */
export async function updateSettings(db, admin, body, ip) {
  const d = check(body, {
    feeBps: v.int({ min: 0, max: 5000, optional: true, label: 'Fee (basis points)' }),
    feePolicy: v.oneOf(['deducted', 'on_top'], { optional: true }),
    treasuryWallet: v.str({ max: 44 }),
    updateTreasury: v.bool(),
  });
  if (d.updateTreasury && d.treasuryWallet && !BASE58.test(d.treasuryWallet)) throw badRequest('The treasury address is not valid.', { field: 'treasuryWallet' });
  return db.tx(async (q) => {
    const before = await getSettings(q);
    const set = async (k, val) => q.query('INSERT INTO settings (key, value, updated_by, updated_at) VALUES ($1,$2,$3, now()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_by = $3, updated_at = now()', [k, JSON.stringify(val), admin.id]);
    if (d.feeBps !== undefined) await set('fee_bps', d.feeBps);
    if (d.feePolicy) await set('fee_policy', d.feePolicy);
    if (d.updateTreasury) await set('treasury_wallet', d.treasuryWallet || '');
    const after = await getSettings(q);
    await audit(q, { actor: admin.id, action: 'admin.settings_changed', type: 'settings', id: null, ip, meta: { before: { fee_bps: before.fee_bps, fee_policy: before.fee_policy, treasury_wallet: before.treasury_wallet }, after: { fee_bps: after.fee_bps, fee_policy: after.fee_policy, treasury_wallet: after.treasury_wallet } } });
    return after;
  });
}

/* ---------- finance ---------- */
export async function financeOverview(db) {
  const curs = await currencyMap(db);
  const { rows } = await db.query(`SELECT currency, method = 'test' AS test, kind, status, COALESCE(SUM(expected_units),0)::text AS total, COALESCE(SUM(fee_units),0)::text AS fees, count(*)::int AS n
    FROM payments GROUP BY currency, method = 'test', kind, status`);
  const out = {};
  for (const r of rows) {
    const key = `${r.currency}${r.test ? ':test' : ''}`;
    const cur = curs[r.currency];
    out[key] = out[key] || { currency: r.currency, test: r.test, funded: 0n, fundingPending: 0n, payoutsPaid: 0n, payoutsPending: 0n, refunded: 0n, refundsPending: 0n, feesCollected: 0n, failed: 0, disputed: 0, cur };
    const o = out[key]; const t = U(r.total);
    if (r.kind === 'funding' && r.status === 'funded') { o.funded += t; o.feesCollected += U(r.fees); }
    if (r.kind === 'funding' && r.status === 'funding_pending') o.fundingPending += t;
    if (r.kind === 'payout' && r.status === 'paid') o.payoutsPaid += t;
    if (r.kind === 'payout' && r.status === 'payout_pending') o.payoutsPending += t;
    if (r.kind === 'refund' && r.status === 'refunded') o.refunded += t;
    if (r.kind === 'refund' && r.status === 'payout_pending') o.refundsPending += t;
    if (r.status === 'failed') o.failed += r.n;
    if (r.status === 'disputed') o.disputed += r.n;
  }
  // fees earned = fee on positions whose reward was actually paid
  const { rows: earned } = await db.query(`SELECT b.currency, b.is_test, COALESCE(SUM(b.fee_units),0)::text AS fees FROM payments p JOIN bounties b ON b.id = p.bounty_id
    WHERE p.kind = 'payout' AND p.status = 'paid' AND p.submission_id IS NOT NULL GROUP BY b.currency, b.is_test`);
  for (const e of earned) { const key = `${e.currency}${e.is_test ? ':test' : ''}`; if (out[key]) out[key].feesEarned = U(e.fees); }
  return Object.values(out).map((o) => {
    const m = (x) => money(x || 0n, o.cur);
    return { currency: o.currency, test: o.test, funded: m(o.funded), fundingPending: m(o.fundingPending), payoutsPaid: m(o.payoutsPaid), payoutsPending: m(o.payoutsPending),
      refunded: m(o.refunded), refundsPending: m(o.refundsPending), feesCollected: m(o.feesCollected), feesEarned: m(o.feesEarned), failed: o.failed, disputed: o.disputed,
      held: m(o.funded - o.payoutsPaid - o.refunded) };
  });
}

export async function paymentQueue(db, { status = '' } = {}) {
  const where = status ? 'WHERE p.status = $1' : "WHERE p.status IN ('funding_pending','payout_pending','disputed')";
  const { rows } = await db.query(`SELECT p.*, b.title AS bounty_title, b.ref AS bounty_ref, r.display_name AS recipient_name, pa.display_name AS payer_name, e.display_name AS evidence_name
    FROM payments p JOIN bounties b ON b.id = p.bounty_id LEFT JOIN users r ON r.id = p.recipient_id LEFT JOIN users pa ON pa.id = p.payer_id LEFT JOIN users e ON e.id = p.evidence_by
    ${where} ORDER BY p.updated_at DESC LIMIT 200`, status ? [status] : []);
  const curs = await currencyMap(db);
  const out = [];
  for (const p of rows) out.push(paymentView(p, curs[p.currency], { bounty: { ref: p.bounty_ref, title: p.bounty_title }, recipientName: p.recipient_name, payerName: p.payer_name, evidenceBy: p.evidence_by, evidenceName: p.evidence_name, createdBy: p.created_by, recipientId: p.recipient_id, events: await paymentEvents(db, p.id) }));
  return out;
}

export async function auditLog(db, { action = '', type = '', limit = 200 } = {}) {
  const vals = []; const where = [];
  if (action) { vals.push(`${String(action).slice(0, 60)}%`); where.push(`a.action LIKE $${vals.length}`); }
  if (type) { vals.push(String(type).slice(0, 40)); where.push(`a.resource_type = $${vals.length}`); }
  const { rows } = await db.query(`SELECT a.*, u.display_name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY a.id DESC LIMIT ${Math.min(500, Number(limit) || 200)}`, vals);
  return rows.map((r) => ({ id: r.id, actor: r.actor_name, actorId: r.actor_id, action: r.action, type: r.resource_type, resource: r.resource_id, meta: r.metadata, ip: r.ip ? r.ip.replace(/(\d+)\.(\d+)$/, 'x.x') : null, at: r.created_at }));
}

export async function metrics(db) {
  const { rows } = await db.query(`SELECT
    (SELECT count(*)::int FROM users) AS users,
    (SELECT count(*)::int FROM users WHERE status = 'suspended') AS suspended,
    (SELECT count(*)::int FROM bounties WHERE status IN ('open','in_progress','under_review')) AS active_bounties,
    (SELECT count(*)::int FROM bounties WHERE status = 'awaiting_funding') AS awaiting_funding,
    (SELECT count(*)::int FROM bounties WHERE security IS NOT NULL AND security_verified_at IS NULL AND status NOT IN ('cancelled','completed')) AS security_unverified,
    (SELECT count(*)::int FROM bounties WHERE hidden) AS hidden,
    (SELECT count(*)::int FROM disputes WHERE status IN ('open','under_review')) AS open_disputes,
    (SELECT count(*)::int FROM payments WHERE status IN ('funding_pending','payout_pending') AND method = 'manual' AND tx_hash IS NOT NULL) AS to_verify,
    (SELECT count(*)::int FROM payments WHERE kind IN ('payout','refund') AND status = 'payout_pending' AND method <> 'test' AND tx_hash IS NULL) AS to_send,
    (SELECT count(*)::int FROM security_reports) AS reports`);
  return rows[0];
}
