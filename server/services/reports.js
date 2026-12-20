/* Private security reports (spec section 8). Visible only to the researcher, the program owner (sponsor)
   and reviewers the owner designated. Admins see metadata only. Denied access attempts are logged. */
import { v, check } from '../lib/validate.js';
import { badRequest, forbidden, conflict, notFound } from '../lib/http.js';
import { assertMove, ACTIVE } from '../lib/states.js';
import { ref, audit, notify, rateLimit } from '../lib/util.js';
import { toUnits, U } from '../lib/money.js';
import { bountyByRef, bountyById, canReview, currencyMap, money, userLite } from './common.js';
import { createPayoutObligation } from './payments.js';

const SEV = ['critical', 'high', 'medium', 'low', 'informational'];
const SPEC = {
  title: v.str({ min: 8, max: 160, label: 'Title' }),
  asset: v.str({ min: 3, max: 200, label: 'Affected asset' }),
  component: v.str({ max: 200, label: 'Component' }),
  version: v.str({ max: 80, label: 'Version' }),
  vulnCategory: v.str({ min: 3, max: 80, label: 'Vulnerability category' }),
  suggestedSeverity: v.oneOf(SEV, { label: 'Suggested severity' }),
  description: v.str({ min: 40, max: 10000, label: 'Description' }),
  impact: v.str({ min: 20, max: 4000, label: 'Impact' }),
  expected: v.str({ max: 2000, label: 'Expected behaviour' }),
  observed: v.str({ max: 2000, label: 'Observed behaviour' }),
  reproSteps: v.str({ min: 20, max: 10000, label: 'Reproduction steps' }),
  remediation: v.str({ max: 4000, label: 'Suggested remediation' }),
  contact: v.str({ max: 200, label: 'Contact method' }),
  fileIds: v.arr(v.str({ max: 40 }), { max: 5 }),
  acknowledge: v.bool(),
};

export async function createReport(db, user, bref, body, ip) {
  const d = check(body, SPEC);
  if (!d.acknowledge) throw badRequest('Confirm that you followed the program rules and responsible testing rules.', { field: 'acknowledge' });
  if (!(await rateLimit(db, `report:${user.id}`, 10, 3600))) throw badRequest('You have filed many reports in the last hour. Try again later.');
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (!b.security || b.hidden || !ACTIVE.includes(b.status)) throw conflict('This program is not accepting reports.');
    if (!b.security_verified_at) throw conflict('This program has no verified authorization yet.');
    if (await canReview(q, b, user)) throw forbidden('Program owners and reviewers cannot file reports on their own program.');
    const scope = (b.security.assets || []).map((a) => a.asset);
    if (!scope.includes(d.asset)) throw badRequest('Choose an asset that is explicitly in scope. Out-of-scope testing is not authorized.', { field: 'asset' });
    const files = [];
    for (const fid of d.fileIds) {
      const { rows } = await q.query("SELECT id FROM files WHERE id = $1 AND owner_id = $2 AND purpose = 'report' AND parent_id IS NULL", [fid, user.id]);
      if (!rows.length) throw badRequest('One of the files is missing or already attached.', { field: 'fileIds' });
      files.push(rows[0].id);
    }
    const { rows } = await q.query(
      `INSERT INTO security_reports (ref, bounty_id, researcher_id, title, asset, component, version, vuln_category, suggested_severity, description,
        impact, expected, observed, repro_steps, remediation, contact) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [ref('sr'), b.id, user.id, d.title, d.asset, d.component, d.version, d.vulnCategory, d.suggestedSeverity, d.description, d.impact, d.expected, d.observed, d.reproSteps, d.remediation, d.contact]);
    for (const f of files) await q.query('UPDATE files SET parent_id = $2 WHERE id = $1', [f, rows[0].id]);
    const { rows: revs } = await q.query('SELECT user_id FROM bounty_reviewers WHERE bounty_id = $1', [b.id]);
    for (const r of [b.sponsor_id, ...revs.map((x) => x.user_id)]) await notify(q, r, { kind: 'report.new', title: `New private security report: ${b.title}`, body: `Suggested severity: ${d.suggestedSeverity}.`, link: `./report.html?id=${rows[0].ref}` });
    // audit keeps metadata only, never the report body
    await audit(q, { actor: user.id, action: 'report.created', type: 'security_report', id: rows[0].ref, ip, meta: { bounty: b.ref, severity: d.suggestedSeverity } });
    return rows[0];
  });
}

async function loadWithAccess(q, rref, user, ip) {
  const { rows } = await q.query('SELECT * FROM security_reports WHERE ref = $1', [String(rref)]);
  if (!rows.length) throw notFound('Report not found.');
  const r = rows[0];
  const b = await bountyById(q, r.bounty_id);
  const isResearcher = r.researcher_id === user.id;
  const reviewer = await canReview(q, b, user);
  if (!isResearcher && !reviewer) {
    const e = notFound('Report not found.');
    e.audit = { actor: user.id, action: 'report.access_denied', type: 'security_report', id: r.ref, ip }; // written by the handler, survives rollback
    throw e;
  }
  return { r, b, isResearcher, reviewer };
}

export async function getReport(db, user, rref, ip) {
  const { r, b, isResearcher, reviewer } = await loadWithAccess(db, rref, user, ip);
  const cur = (await currencyMap(db))[b.currency];
  const { rows: comments } = await db.query('SELECT c.*, u.display_name FROM report_comments c JOIN users u ON u.id = c.author_id WHERE c.report_id = $1 ORDER BY c.id', [r.id]);
  const { rows: files } = await db.query("SELECT id, original_name, mime, size FROM files WHERE purpose = 'report' AND parent_id = $1", [r.id]);
  const { rows: res } = await db.query('SELECT id, display_name, wallet, is_demo FROM users WHERE id = $1', [r.researcher_id]);
  const { rows: pay } = await db.query("SELECT ref, status, method, expected_units FROM payments WHERE report_id = $1 AND kind = 'payout' ORDER BY id DESC LIMIT 1", [r.id]);
  let dupes = [];
  if (reviewer) ({ rows: dupes } = await db.query('SELECT ref, title, status, created_at FROM security_reports WHERE bounty_id = $1 AND id <> $2 ORDER BY id', [b.id, r.id]));
  return {
    ...reportView(r), bounty: { ref: b.ref, title: b.title, currency: b.currency, maxReward: money(b.reward_units, cur), funded: b.funding_status === 'funded', isTest: b.is_test, severityCriteria: b.security?.severityCriteria },
    researcher: userLite(res[0]), comments: comments.map((c) => ({ id: c.id, author: c.display_name, mine: c.author_id === user.id, body: c.body, createdAt: c.created_at })),
    files: files.map((f) => ({ id: f.id, name: f.original_name, mime: f.mime, size: f.size })),
    payout: pay[0] ? { ref: pay[0].ref, status: pay[0].status, method: pay[0].method, amount: money(pay[0].expected_units, cur) } : null,
    reward: r.reward_units ? money(r.reward_units, cur) : null,
    viewer: { isResearcher, isReviewer: reviewer }, otherReports: dupes,
  };
}

export function reportView(r) {
  return {
    ref: r.ref, title: r.title, asset: r.asset, component: r.component, version: r.version, vulnCategory: r.vuln_category,
    suggestedSeverity: r.suggested_severity, description: r.description, impact: r.impact, expected: r.expected, observed: r.observed,
    reproSteps: r.repro_steps, remediation: r.remediation, contact: r.contact, status: r.status, finalSeverity: r.final_severity,
    severityRationale: r.severity_rationale, disclosure: r.disclosure, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

export async function commentReport(db, user, rref, body, ip) {
  const d = check(body, { body: v.str({ min: 2, max: 4000, label: 'Message' }) });
  return db.tx(async (q) => {
    const { r, b, isResearcher } = await loadWithAccess(q, rref, user, ip);
    await q.query('INSERT INTO report_comments (report_id, author_id, body) VALUES ($1,$2,$3)', [r.id, user.id, d.body]);
    if (isResearcher) {
      if (r.status === 'needs_info') await q.query("UPDATE security_reports SET status = 'triaging', updated_at = now() WHERE id = $1", [r.id]);
      await notify(q, b.sponsor_id, { kind: 'report.comment', title: `Researcher replied on ${r.ref}`, link: `./report.html?id=${r.ref}` });
    } else {
      await notify(q, r.researcher_id, { kind: 'report.comment', title: `Reviewer message on ${r.ref}`, link: `./report.html?id=${r.ref}` });
    }
  });
}

export async function triageReport(db, user, rref, body, ip) {
  const d = check(body, {
    status: v.oneOf(['triaging', 'needs_info', 'accepted', 'duplicate', 'out_of_scope', 'rejected', 'resolved']),
    finalSeverity: v.oneOf(SEV, { optional: true }),
    rationale: v.str({ max: 4000 }),
    duplicateOf: v.str({ max: 40 }),
    disclosure: v.oneOf(['private', 'coordinating', 'disclosed'], { optional: true }),
  });
  return db.tx(async (q) => {
    const { r, b, reviewer } = await loadWithAccess(q, rref, user, ip);
    if (!reviewer) throw forbidden('Only the program owner and reviewers triage reports.');
    if (r.researcher_id === user.id) throw forbidden('You cannot triage your own report.');
    let dupId = null;
    if (d.status !== r.status) assertMove('report', r.status, d.status);
    if (d.status === 'accepted' && (!d.finalSeverity || d.rationale.length < 10)) throw badRequest('Set the final severity and record your rationale (at least 10 characters).', { field: 'rationale' });
    if (['rejected', 'out_of_scope', 'needs_info'].includes(d.status) && d.status !== r.status && d.rationale.length < 10) throw badRequest('Tell the researcher why, in at least 10 characters.', { field: 'rationale' });
    if (d.status === 'duplicate') {
      const { rows } = await q.query('SELECT id, created_at FROM security_reports WHERE ref = $1 AND bounty_id = $2 AND id <> $3', [d.duplicateOf, b.id, r.id]);
      if (!rows.length || new Date(rows[0].created_at) > new Date(r.created_at)) throw badRequest('Choose an earlier report on this program as the original.', { field: 'duplicateOf' });
      dupId = rows[0].id;
    }
    if (d.disclosure && d.disclosure !== r.disclosure) {
      if (b.sponsor_id !== user.id) throw forbidden('Only the program owner changes disclosure.');
      if (d.disclosure === 'disclosed' && r.status !== 'resolved') throw conflict('Disclose only after the issue is resolved and the asset owner agrees.');
    }
    const { rows } = await q.query(
      `UPDATE security_reports SET status = $2, final_severity = COALESCE($3, final_severity), severity_rationale = CASE WHEN $4 = '' THEN severity_rationale ELSE $4 END,
        duplicate_of = COALESCE($5, duplicate_of), reviewer_id = $6, disclosure = COALESCE($7, disclosure), updated_at = now() WHERE id = $1 RETURNING *`,
      [r.id, d.status, d.finalSeverity || null, d.rationale, dupId, user.id, d.disclosure || null]);
    if (d.rationale && d.status !== r.status) await q.query('INSERT INTO report_comments (report_id, author_id, body) VALUES ($1,$2,$3)', [r.id, user.id, `Status changed to ${d.status.replace(/_/g, ' ')}: ${d.rationale}`]);
    await notify(q, r.researcher_id, { kind: 'report.status', title: `Report ${r.ref}: ${d.status.replace(/_/g, ' ')}`, link: `./report.html?id=${r.ref}` });
    await audit(q, { actor: user.id, action: 'report.triaged', type: 'security_report', id: r.ref, ip, meta: { from: r.status, to: d.status, severity: d.finalSeverity } });
    return rows[0];
  });
}

/* reward an accepted report: only when the program is funded; capped by the per-report maximum and the pool */
export async function rewardReport(db, user, rref, body, ip) {
  const d = check(body, { amount: v.str({ min: 1, max: 40, label: 'Reward amount' }) });
  return db.tx(async (q) => {
    const { r, reviewer } = await loadWithAccess(q, rref, user, ip);
    const b = await bountyById(q, r.bounty_id, { lock: true });
    if (!reviewer || b.sponsor_id !== user.id) throw forbidden('Only the program owner approves rewards.');
    if (!['accepted', 'resolved'].includes(r.status)) throw conflict('Only accepted reports can be rewarded.');
    if (b.funding_status !== 'funded') throw conflict('The program must be funded before rewards are approved.');
    if (r.reward_units) throw conflict('This report already has a reward.');
    const cur = (await currencyMap(q))[b.currency];
    const amount = toUnits(d.amount, cur.decimals, 'Reward amount');
    if (amount > U(b.reward_units)) throw badRequest(`The maximum reward per report is ${money(b.reward_units, cur).display} ${cur.code}.`, { field: 'amount' });
    const p = await createPayoutObligation(q, { bounty: b, report: r, recipientId: r.researcher_id, amountUnits: amount, actor: user, ip });
    await q.query('UPDATE security_reports SET reward_units = $2, updated_at = now() WHERE id = $1', [r.id, amount.toString()]);
    await notify(q, r.researcher_id, { kind: 'report.reward', title: `Reward approved for ${r.ref}: payout pending`, link: `./report.html?id=${r.ref}` });
    return p;
  });
}

export async function listMyReports(db, user) {
  const { rows } = await db.query(`SELECT r.ref, r.title, r.status, r.suggested_severity, r.final_severity, r.created_at, b.title AS bounty_title, b.ref AS bounty_ref
    FROM security_reports r JOIN bounties b ON b.id = r.bounty_id WHERE r.researcher_id = $1 ORDER BY r.id DESC`, [user.id]);
  return rows;
}

export async function listProgramReports(db, user) {
  const { rows } = await db.query(`SELECT r.ref, r.title, r.status, r.suggested_severity, r.final_severity, r.created_at, b.title AS bounty_title, b.ref AS bounty_ref
    FROM security_reports r JOIN bounties b ON b.id = r.bounty_id
    WHERE b.sponsor_id = $1 OR EXISTS (SELECT 1 FROM bounty_reviewers br WHERE br.bounty_id = b.id AND br.user_id = $1) ORDER BY r.id DESC`, [user.id]);
  return rows;
}
