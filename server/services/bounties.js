/* Bounties: create, edit, fund gate, publish, pause, cancel, complete, browse. */
import { v, check } from '../lib/validate.js';
import { badRequest, forbidden, conflict, notFound } from '../lib/http.js';
import { toUnits, quote, U } from '../lib/money.js';
import { assertMove, ACTIVE } from '../lib/states.js';
import { ref, audit, notify } from '../lib/util.js';
import { getSettings, getCurrency, currencyMap, money, bountyByRef, setBountyStatus, canReview, isReviewer, userLite } from './common.js';

const SEC_SPEC = {
  assets: v.arr(v.obj({
    asset: v.str({ min: 3, max: 200, label: 'Asset' }),
    type: v.oneOf(['web', 'api', 'smart_contract', 'mobile', 'testnet', 'source_code', 'other'], { label: 'Asset type' }),
    notes: v.str({ max: 400 }),
  }), { min: 1, max: 20, label: 'In-scope assets' }),
  exclusions: v.str({ min: 10, max: 4000, label: 'Exclusions' }),
  testingPermissions: v.str({ min: 10, max: 4000, label: 'Permitted testing methods' }),
  testAccounts: v.str({ max: 2000, label: 'Test accounts' }),
  dataHandling: v.str({ min: 10, max: 2000, label: 'Data-handling rules' }),
  reportingInstructions: v.str({ min: 10, max: 4000, label: 'Reporting instructions' }),
  severityCriteria: v.str({ min: 10, max: 4000, label: 'Severity criteria' }),
  safeHarbor: v.str({ min: 10, max: 4000, label: 'Safe-harbor terms' }),
  disclosure: v.str({ min: 10, max: 2000, label: 'Disclosure expectations' }),
  authorization: v.obj({
    ownerName: v.str({ min: 2, max: 120, label: 'Asset owner' }),
    reference: v.str({ min: 3, max: 300, label: 'Written authorization reference' }),
    confirmed: v.bool(),
  }),
};

const SPEC = {
  title: v.str({ min: 10, max: 120, label: 'Title' }),
  description: v.str({ min: 40, max: 8000, label: 'Description' }),
  category: v.str({ min: 2, max: 31, label: 'Category' }),
  skills: v.arr(v.str({ max: 30 }), { max: 12, label: 'Skills' }),
  currency: v.str({ min: 2, max: 10, label: 'Currency' }),
  amount: v.str({ min: 1, max: 40, label: 'Amount' }),
  positions: v.int({ min: 1, max: 50, label: 'Positions' }),
  deadline: v.str({ min: 10, max: 40, label: 'Deadline' }),
  claimMode: v.oneOf(['apply', 'claim'], { label: 'Claim mode' }),
  submissionRequirements: v.str({ min: 10, max: 4000, label: 'Submission requirements' }),
  acceptance: v.arr(v.str({ min: 3, max: 200 }), { min: 1, max: 20, label: 'Acceptance checklist' }),
  referenceLinks: v.arr(v.url(), { max: 10, label: 'Reference links' }),
  eligibility: v.str({ max: 400, label: 'Eligibility' }),
  contact: v.str({ min: 3, max: 200, label: 'Contact path' }),
  sponsorName: v.str({ min: 2, max: 60, label: 'Sponsor name' }),
  security: v.obj(SEC_SPEC, { optional: true }),
};

function parseDeadline(s, { minDays = 2 } = {}) {
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) throw badRequest('Deadline is not a valid date.', { field: 'deadline' });
  const days = (d.getTime() - Date.now()) / 864e5;
  if (days < minDays - 0.01) throw badRequest(`Deadline must be at least ${minDays} days from now.`, { field: 'deadline' });
  if (days > 366) throw badRequest('Deadline must be within one year.', { field: 'deadline' });
  return d;
}

async function category(q, id) {
  const { rows } = await q.query('SELECT * FROM categories WHERE id = $1', [id]);
  if (!rows.length || !rows[0].active) throw badRequest('Choose an active category.', { field: 'category' });
  return rows[0];
}

export async function quoteFor(q, { amount, currency, positions = 1 }) {
  const cur = await getCurrency(q, currency);
  if (!cur.enabled) throw badRequest(`${cur.code} is not available yet. ${cur.note}`.trim(), { field: 'currency' });
  const s = await getSettings(q);
  const units = toUnits(amount, cur.decimals);
  const n = Math.max(1, Math.min(50, Number(positions) || 1));
  const r = quote(units, s.fee_bps, s.fee_policy, n);
  return {
    currency: cur.code, decimals: cur.decimals, feeBps: Number(s.fee_bps), feePolicy: s.fee_policy, positions: n,
    perPosition: { gross: money(r.gross, cur), reward: money(r.reward, cur), fee: money(r.fee, cur) },
    total: { gross: money(r.totalGross, cur), reward: money(r.totalReward, cur), fee: money(r.totalFee, cur) },
    raw: r, cur, settings: s,
  };
}

async function normalise(q, body) {
  const d = check(body, SPEC);
  const cat = await category(q, d.category);
  if (cat.is_security) {
    if (!d.security) throw badRequest('Security bounties need an authorized scope, exclusions, testing permissions, reporting instructions, severity criteria and safe-harbor terms.', { field: 'security' });
    if (!d.security.authorization.confirmed) throw badRequest('Confirm that the asset owner has given explicit written authorization for this scope.', { field: 'security.authorization.confirmed' });
  } else { d.security = null; }
  const qt = await quoteFor(q, { amount: d.amount, currency: d.currency, positions: d.positions });
  const deadline = parseDeadline(d.deadline);
  return { d, cat, qt, deadline };
}

export async function createBounty(db, user, body, ip) {
  return db.tx(async (q) => {
    const { d, qt, deadline } = await normalise(q, body);
    const r = qt.raw;
    const { rows } = await q.query(
      `INSERT INTO bounties (ref, sponsor_id, sponsor_name, title, description, category_id, skills, currency, positions,
        gross_units, reward_units, fee_units, fee_bps, fee_policy, deadline, claim_mode, submission_requirements, acceptance,
        reference_links, eligibility, contact, security)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22) RETURNING *`,
      [ref('b'), user.id, d.sponsorName, d.title, d.description, d.category, JSON.stringify(d.skills), qt.currency, d.positions,
        r.gross.toString(), r.reward.toString(), r.fee.toString(), qt.feeBps, qt.feePolicy, deadline, d.claimMode, d.submissionRequirements,
        JSON.stringify(d.acceptance), JSON.stringify(d.referenceLinks), d.eligibility, d.contact, d.security ? JSON.stringify(d.security) : null]);
    const b = rows[0];
    await q.query('INSERT INTO bounty_events (bounty_id, actor_id, from_status, to_status, note) VALUES ($1,$2,NULL,$3,$4)', [b.id, user.id, 'draft', 'Created']);
    await audit(q, { actor: user.id, action: 'bounty.created', type: 'bounty', id: b.ref, ip, meta: { gross: r.gross.toString(), fee: r.fee.toString(), bps: qt.feeBps } });
    return b;
  });
}

/* Editing is allowed only before funding. The fee snapshot is re-quoted, never silently changed after confirmation. */
export async function updateBounty(db, user, bref, body, ip) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor can edit this bounty.');
    if (!['draft', 'awaiting_funding'].includes(b.status)) throw conflict('A bounty can be edited only before it is funded and published.');
    if (b.funding_status !== 'unfunded') throw conflict('Funding has started for this bounty, so its terms are locked.');
    const { d, qt, deadline } = await normalise(q, body);
    const r = qt.raw;
    const { rows } = await q.query(
      `UPDATE bounties SET sponsor_name=$2, title=$3, description=$4, category_id=$5, skills=$6, currency=$7, positions=$8, gross_units=$9,
        reward_units=$10, fee_units=$11, fee_bps=$12, fee_policy=$13, deadline=$14, claim_mode=$15, submission_requirements=$16, acceptance=$17,
        reference_links=$18, eligibility=$19, contact=$20, security=$21, security_verified_by=NULL, security_verified_at=NULL, status='draft', updated_at=now()
       WHERE id=$1 RETURNING *`,
      [b.id, d.sponsorName, d.title, d.description, d.category, JSON.stringify(d.skills), qt.currency, d.positions, r.gross.toString(), r.reward.toString(),
        r.fee.toString(), qt.feeBps, qt.feePolicy, deadline, d.claimMode, d.submissionRequirements, JSON.stringify(d.acceptance),
        JSON.stringify(d.referenceLinks), d.eligibility, d.contact, d.security ? JSON.stringify(d.security) : null]);
    if (b.status !== 'draft') await q.query('INSERT INTO bounty_events (bounty_id, actor_id, from_status, to_status, note) VALUES ($1,$2,$3,$4,$5)', [b.id, user.id, b.status, 'draft', 'Edited']);
    await audit(q, { actor: user.id, action: 'bounty.updated', type: 'bounty', id: b.ref, ip });
    return rows[0];
  });
}

/* sponsor confirms the terms, including the fee, and moves the draft to Awaiting Funding */
export async function submitForFunding(db, user, bref, { acceptFee }, ip) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor can do this.');
    assertMove('bounty', b.status, 'awaiting_funding');
    if (acceptFee !== true) throw badRequest('Review and accept the reward and fee breakdown first.', { field: 'acceptFee' });
    parseDeadline(b.deadline, { minDays: 1 });
    const nb = await setBountyStatus(q, b, 'awaiting_funding', user.id, 'Terms and fee confirmed by sponsor');
    await audit(q, { actor: user.id, action: 'bounty.terms_confirmed', type: 'bounty', id: b.ref, ip, meta: { gross: String(b.gross_units), reward: String(b.reward_units), fee: String(b.fee_units), bps: b.fee_bps } });
    return nb;
  });
}

export async function backToDraft(db, user, bref, ip) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor can do this.');
    if (b.funding_status !== 'unfunded') throw conflict('Funding has started, so the bounty cannot go back to draft.');
    assertMove('bounty', b.status, 'draft');
    const nb = await setBountyStatus(q, b, 'draft', user.id, 'Returned to draft');
    await audit(q, { actor: user.id, action: 'bounty.back_to_draft', type: 'bounty', id: b.ref, ip });
    return nb;
  });
}

export async function publish(db, user, bref, ip) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor can publish this bounty.');
    assertMove('bounty', b.status, 'open');
    if (b.funding_status !== 'funded') throw conflict('Funding must be verified before the bounty is published as funded.');
    if (b.hidden) throw conflict('This bounty was hidden by a moderator and cannot be published.');
    if (b.security && !b.security_verified_at) throw conflict('An admin must verify the written security authorization before this program is published.');
    if (new Date(b.deadline).getTime() < Date.now() + 864e5) throw conflict('The deadline is less than a day away. Edit is locked after funding, so cancel and repost with a new deadline.');
    const nb = await setBountyStatus(q, b, 'open', user.id, 'Published', { published_at: new Date() });
    await audit(q, { actor: user.id, action: 'bounty.published', type: 'bounty', id: b.ref, ip });
    return nb;
  });
}

async function countAccepted(q, bountyId) {
  const { rows } = await q.query("SELECT count(*)::int AS n FROM applications WHERE bounty_id = $1 AND status = 'accepted'", [bountyId]);
  return rows[0].n;
}

export async function pause(db, user, bref, { reason = '' } = {}, ip, { asAdmin = false } = {}) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (!asAdmin && b.sponsor_id !== user.id) throw forbidden('Only the sponsor can pause this bounty.');
    assertMove('bounty', b.status, 'paused');
    const nb = await setBountyStatus(q, b, 'paused', user.id, reason || 'Paused', { status_before: b.status });
    await audit(q, { actor: user.id, action: asAdmin ? 'admin.bounty_paused' : 'bounty.paused', type: 'bounty', id: b.ref, ip, meta: { reason } });
    return nb;
  });
}

export async function resume(db, user, bref, ip, { asAdmin = false } = {}) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (!asAdmin && b.sponsor_id !== user.id) throw forbidden('Only the sponsor can resume this bounty.');
    if (b.status !== 'paused') throw conflict('This bounty is not paused.');
    if (b.hidden) throw conflict('A moderator hid this bounty. It must be unhidden first.');
    const to = b.status_before && ACTIVE.includes(b.status_before) ? b.status_before : 'open';
    assertMove('bounty', 'paused', to);
    const nb = await setBountyStatus(q, b, to, user.id, 'Resumed', { status_before: null });
    await audit(q, { actor: user.id, action: 'bounty.resumed', type: 'bounty', id: b.ref, ip });
    return nb;
  });
}

export async function cancel(db, user, bref, { reason = '' } = {}, ip, { asAdmin = false } = {}) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (!asAdmin && b.sponsor_id !== user.id) throw forbidden('Only the sponsor can cancel this bounty.');
    assertMove('bounty', b.status, 'cancelled');
    const { rows: owed } = await q.query("SELECT count(*)::int AS n FROM payments WHERE bounty_id = $1 AND kind = 'payout' AND status IN ('payout_pending','disputed')", [b.id]);
    if (owed[0].n) throw conflict('Approved rewards are still owed. Pay them or resolve the dispute before cancelling.');
    const { rows: subs } = await q.query("SELECT count(*)::int AS n FROM submissions WHERE bounty_id = $1 AND status IN ('submitted','under_review')", [b.id]);
    if (subs[0].n && !asAdmin) throw conflict('Review the submitted work before cancelling.');
    const nb = await setBountyStatus(q, b, 'cancelled', user.id, reason || 'Cancelled');
    await q.query("UPDATE applications SET status = 'withdrawn', decision_note = 'Bounty cancelled', decided_at = now() WHERE bounty_id = $1 AND status IN ('pending','accepted')", [b.id]);
    const { rows: people } = await q.query('SELECT DISTINCT contributor_id FROM applications WHERE bounty_id = $1', [b.id]);
    for (const p of people) await notify(q, p.contributor_id, { kind: 'bounty.cancelled', title: `Bounty cancelled: ${b.title}`, body: reason, link: `./bounty.html?id=${b.ref}` });
    await audit(q, { actor: user.id, action: asAdmin ? 'admin.bounty_cancelled' : 'bounty.cancelled', type: 'bounty', id: b.ref, ip, meta: { reason } });
    return nb;
  });
}

export async function complete(db, user, bref, ip) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor can close this bounty.');
    assertMove('bounty', b.status, 'completed');
    const { rows: open } = await q.query("SELECT count(*)::int AS n FROM submissions WHERE bounty_id = $1 AND status IN ('submitted','under_review','disputed')", [b.id]);
    if (open[0].n) throw conflict('Some submissions still need a decision.');
    const { rows: owed } = await q.query("SELECT count(*)::int AS n FROM payments WHERE bounty_id = $1 AND kind = 'payout' AND status IN ('payout_pending','disputed')", [b.id]);
    if (owed[0].n) throw conflict('Approved rewards are still awaiting verified payment.');
    const { rows: rep } = await q.query("SELECT count(*)::int AS n FROM security_reports WHERE bounty_id = $1 AND status IN ('submitted','triaging','needs_info')", [b.id]);
    if (rep[0].n) throw conflict('Some security reports still need triage.');
    const nb = await setBountyStatus(q, b, 'completed', user.id, 'Completed', { completed_at: new Date() });
    await audit(q, { actor: user.id, action: 'bounty.completed', type: 'bounty', id: b.ref, ip });
    return nb;
  });
}

export async function addReviewer(db, user, bref, wallet, ip) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor can add reviewers.');
    const { rows } = await q.query("SELECT * FROM users WHERE wallet = $1 AND status = 'active'", [String(wallet || '').trim()]);
    if (!rows.length) throw notFound('No active account uses that address. They must sign in once first.');
    if (rows[0].id === user.id) throw badRequest('You are already the sponsor.');
    await q.query('INSERT INTO bounty_reviewers (bounty_id, user_id, added_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [b.id, rows[0].id, user.id]);
    await notify(q, rows[0].id, { kind: 'reviewer.added', title: `You are a reviewer for ${b.title}`, link: `./bounty.html?id=${b.ref}` });
    await audit(q, { actor: user.id, action: 'bounty.reviewer_added', type: 'bounty', id: b.ref, ip, meta: { reviewer: rows[0].id } });
    return rows[0];
  });
}

export async function removeReviewer(db, user, bref, userId, ip) {
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor can remove reviewers.');
    await q.query('DELETE FROM bounty_reviewers WHERE bounty_id = $1 AND user_id = $2', [b.id, userId]);
    await audit(q, { actor: user.id, action: 'bounty.reviewer_removed', type: 'bounty', id: b.ref, ip, meta: { reviewer: userId } });
  });
}

/* ---------- views ---------- */
export const PUBLIC_STATES = ['open', 'in_progress', 'under_review', 'completed', 'paused', 'disputed'];

export function bountyView(b, cur, extra = {}) {
  const n = BigInt(b.positions);
  const sec = b.security ? { ...b.security, authorization: { ownerName: b.security.authorization?.ownerName, verified: !!b.security_verified_at, verifiedAt: b.security_verified_at } } : null;
  return {
    ref: b.ref, title: b.title, description: b.description, category: b.category_id, skills: b.skills, sponsorName: b.sponsor_name,
    sponsorId: b.sponsor_id, status: b.status, fundingStatus: b.funding_status, isTest: b.is_test, hidden: b.hidden, hiddenReason: b.hidden_reason,
    positions: b.positions, claimMode: b.claim_mode, deadline: b.deadline, createdAt: b.created_at, publishedAt: b.published_at, completedAt: b.completed_at,
    currency: b.currency, feeBps: b.fee_bps, feePolicy: b.fee_policy,
    perPosition: { gross: money(b.gross_units, cur), reward: money(b.reward_units, cur), fee: money(b.fee_units, cur) },
    total: { gross: money(U(b.gross_units) * n, cur), reward: money(U(b.reward_units) * n, cur), fee: money(U(b.fee_units) * n, cur) },
    submissionRequirements: b.submission_requirements, acceptance: b.acceptance, referenceLinks: b.reference_links,
    eligibility: b.eligibility, contact: b.contact, security: sec, ...extra,
  };
}

export async function listBounties(db, { q: text = '', category = '', status = '', sort = 'new', minReward = '', skill = '', mine = null, limit = 60, offset = 0 } = {}) {
  const where = ['hidden = false']; const vals = [];
  const add = (sql, val) => { vals.push(val); where.push(sql.replace('$?', `$${vals.length}`)); };
  if (mine) { where.length = 0; add('sponsor_id = $?', mine); }
  else if (status && PUBLIC_STATES.includes(status)) add('status = $?', status);
  else where.push(`status IN (${PUBLIC_STATES.map((s) => `'${s}'`).join(',')})`);
  if (category) add('category_id = $?', String(category));
  if (text) add("(title ILIKE $? OR description ILIKE $? OR sponsor_name ILIKE $? OR skills::text ILIKE $?)".replace(/\$\?/g, `$${vals.length + 1}`), `%${String(text).slice(0, 80).replace(/[%_\\]/g, '\\$&')}%`);
  if (skill) add('skills::text ILIKE $?', `%${String(skill).slice(0, 30).replace(/[%_\\"]/g, '')}%`);
  const order = { reward: 'reward_units DESC', deadline: "CASE WHEN status IN ('open','in_progress') THEN 0 ELSE 1 END, deadline ASC", new: 'COALESCE(published_at, created_at) DESC' }[sort] || 'COALESCE(published_at, created_at) DESC';
  const { rows } = await db.query(
    `SELECT b.*, (SELECT count(*)::int FROM applications a WHERE a.bounty_id = b.id AND a.status IN ('pending','accepted')) AS applicants,
            (SELECT count(*)::int FROM applications a WHERE a.bounty_id = b.id AND a.status = 'accepted') AS accepted
     FROM bounties b WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${Math.min(100, Number(limit) || 60)} OFFSET ${Math.max(0, Number(offset) || 0)}`, vals);
  const curs = await currencyMap(db);
  let list = rows.map((b) => bountyView(b, curs[b.currency], { applicants: b.applicants, accepted: b.accepted }));
  if (minReward) {
    // minimum reward is compared in base units of each bounty's own currency
    list = list.filter((b) => { try { const d = curs[b.currency].decimals; const [w, f = ''] = String(minReward).split('.'); const min = BigInt(w || 0) * 10n ** BigInt(d) + BigInt((f + '0'.repeat(d)).slice(0, d) || 0); return BigInt(b.perPosition.reward.units) >= min; } catch (e) { return true; } });
  }
  return list;
}

export async function getBountyDetail(db, bref, viewer) {
  const b = await bountyByRef(db, bref);
  const isAdmin = viewer?.role === 'admin';
  const isSponsor = viewer && b.sponsor_id === viewer.id;
  const reviewer = viewer ? await isReviewer(db, b.id, viewer.id) : false;
  const visible = !b.hidden && PUBLIC_STATES.includes(b.status);
  if (!visible && !isSponsor && !isAdmin && !reviewer) throw notFound('Bounty not found.');
  const cur = (await currencyMap(db))[b.currency];
  const { rows: counts } = await db.query(
    `SELECT (SELECT count(*)::int FROM applications WHERE bounty_id = $1 AND status IN ('pending','accepted')) AS applicants,
            (SELECT count(*)::int FROM applications WHERE bounty_id = $1 AND status = 'accepted') AS accepted,
            (SELECT count(*)::int FROM submissions WHERE bounty_id = $1 AND status = 'approved') AS approved`, [b.id]);
  const { rows: events } = await db.query('SELECT from_status, to_status, note, created_at FROM bounty_events WHERE bounty_id = $1 ORDER BY id', [b.id]);
  let mine = null;
  if (viewer) {
    const { rows } = await db.query('SELECT * FROM applications WHERE bounty_id = $1 AND contributor_id = $2', [b.id, viewer.id]);
    if (rows.length) {
      const a = rows[0];
      const { rows: subs } = await db.query('SELECT * FROM submissions WHERE application_id = $1 ORDER BY version', [a.id]);
      mine = { application: appView(a), submissions: await Promise.all(subs.map((s) => submissionView(db, s, cur))) };
    }
  }
  const { rows: sp } = await db.query('SELECT id, display_name, wallet, is_demo, created_at FROM users WHERE id = $1', [b.sponsor_id]);
  const view = bountyView(b, cur, { ...counts[0], events, sponsor: userLite(sp[0]) });
  view.viewer = {
    signedIn: !!viewer, isSponsor: !!isSponsor, isReviewer: reviewer, isAdmin, canReview: !!(isSponsor || reviewer),
    canApply: !!viewer && !isSponsor && b.status === 'open' && !mine && counts[0].accepted < b.positions && !b.security,
    mine,
  };
  return view;
}

export function appView(a) {
  return { id: a.id, status: a.status, proposal: a.proposal, decisionNote: a.decision_note, decidedAt: a.decided_at, createdAt: a.created_at };
}

export async function submissionView(q, s, cur) {
  const { rows: files } = await q.query("SELECT id, original_name, mime, size FROM files WHERE purpose = 'submission' AND parent_id = $1", [s.id]);
  const { rows: pay } = await q.query("SELECT ref, status, method, expected_units, tx_hash FROM payments WHERE submission_id = $1 AND kind = 'payout' ORDER BY id DESC LIMIT 1", [s.id]);
  return {
    id: s.id, version: s.version, status: s.status, description: s.description, links: s.links, reviewNote: s.review_note,
    reviewedAt: s.reviewed_at, receipt: s.receipt, createdAt: s.created_at,
    files: files.map((f) => ({ id: f.id, name: f.original_name, mime: f.mime, size: f.size })),
    payout: pay[0] ? { ref: pay[0].ref, status: pay[0].status, method: pay[0].method, amount: cur ? money(pay[0].expected_units, cur) : null, txHash: pay[0].tx_hash } : null,
  };
}

export { canReview };
