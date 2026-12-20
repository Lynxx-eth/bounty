/* Applications, claims, submissions and review. */
import { v, check } from '../lib/validate.js';
import { badRequest, forbidden, conflict, notFound } from '../lib/http.js';
import { assertMove, ACTIVE } from '../lib/states.js';
import { audit, notify, sha256, rateLimit } from '../lib/util.js';
import { bountyByRef, bountyById, setBountyStatus, canReview, isReviewer } from './common.js';
import { createPayoutObligation } from './payments.js';

/* Open / In Progress / Under Review are derived from applications and submissions. */
export async function syncWorkStatus(q, bountyId, actorId) {
  const b = await bountyById(q, bountyId, { lock: true });
  if (!ACTIVE.includes(b.status)) return b;
  const { rows } = await q.query(
    `SELECT (SELECT count(*)::int FROM submissions WHERE bounty_id = $1 AND status IN ('submitted','under_review')) AS review,
            (SELECT count(*)::int FROM applications WHERE bounty_id = $1 AND status = 'accepted') AS accepted`, [b.id]);
  const to = rows[0].review > 0 ? 'under_review' : rows[0].accepted >= b.positions ? 'in_progress' : 'open';
  if (to === b.status) return b;
  return setBountyStatus(q, b, to, actorId, 'Updated by workflow');
}

async function reviewersOf(q, b) {
  const { rows } = await q.query('SELECT user_id FROM bounty_reviewers WHERE bounty_id = $1', [b.id]);
  return [b.sponsor_id, ...rows.map((r) => r.user_id)];
}

export async function apply(db, user, bref, body, ip) {
  const d = check(body, { proposal: v.str({ max: 3000, label: 'Proposal' }) });
  if (!(await rateLimit(db, `apply:${user.id}`, 30, 3600))) throw badRequest('You have applied to many bounties in the last hour. Try again later.');
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });   // row lock: concurrent claims on the last position are serialised
    if (b.hidden || !ACTIVE.includes(b.status)) throw conflict('This bounty is not accepting applications.');
    if (b.security) throw conflict('Security programs take private reports, not applications.');
    if (b.sponsor_id === user.id) throw forbidden('Sponsors cannot apply to their own bounty.');
    if (await isReviewer(q, b.id, user.id)) throw forbidden('Reviewers of this bounty cannot apply to it.');
    if (new Date(b.deadline).getTime() < Date.now()) throw conflict('The deadline for this bounty has passed.');
    if (b.claim_mode === 'apply' && d.proposal.length < 20) throw badRequest('Write a short proposal of at least 20 characters.', { field: 'proposal' });
    const { rows: ex } = await q.query('SELECT status FROM applications WHERE bounty_id = $1 AND contributor_id = $2', [b.id, user.id]);
    if (ex.length) throw conflict(`You already ${ex[0].status === 'withdrawn' ? 'withdrew from' : 'applied to'} this bounty.`);
    const { rows: cnt } = await q.query("SELECT count(*)::int AS n FROM applications WHERE bounty_id = $1 AND status = 'accepted'", [b.id]);
    if (cnt[0].n >= b.positions) throw conflict('All positions on this bounty are taken.');
    const status = b.claim_mode === 'claim' ? 'accepted' : 'pending';
    const { rows } = await q.query(
      `INSERT INTO applications (bounty_id, contributor_id, proposal, status, decided_at, decision_note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [b.id, user.id, d.proposal, status, status === 'accepted' ? new Date() : null, status === 'accepted' ? 'Claimed (first come, first served)' : null]);
    await notify(q, b.sponsor_id, { kind: status === 'accepted' ? 'application.claimed' : 'application.new', title: `${status === 'accepted' ? 'New claim' : 'New application'}: ${b.title}`, body: `${user.display_name} ${status === 'accepted' ? 'claimed a position' : 'applied'}.`, link: `./bounty.html?id=${b.ref}#applications` });
    await audit(q, { actor: user.id, action: status === 'accepted' ? 'application.claimed' : 'application.created', type: 'bounty', id: b.ref, ip, meta: { application: rows[0].id } });
    await syncWorkStatus(q, b.id, user.id);
    return rows[0];
  });
}

export async function decide(db, user, appId, body, ip) {
  const d = check(body, { decision: v.oneOf(['accept', 'reject']), note: v.str({ max: 1000 }) });
  return db.tx(async (q) => {
    const { rows } = await q.query('SELECT * FROM applications WHERE id = $1 FOR UPDATE', [appId]);
    if (!rows.length) throw notFound('Application not found.');
    const a = rows[0];
    const b = await bountyById(q, a.bounty_id, { lock: true });
    if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor selects contributors.');
    if (!ACTIVE.includes(b.status)) throw conflict('The bounty is not active.');
    const to = d.decision === 'accept' ? 'accepted' : 'rejected';
    assertMove('application', a.status, to);
    if (to === 'accepted') {
      const { rows: cnt } = await q.query("SELECT count(*)::int AS n FROM applications WHERE bounty_id = $1 AND status = 'accepted'", [b.id]);
      if (cnt[0].n >= b.positions) throw conflict('All positions are already filled.');
    }
    if (to === 'rejected' && d.note.length < 5) throw badRequest('Give the applicant a short reason.', { field: 'note' });
    const { rows: up } = await q.query('UPDATE applications SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1 RETURNING *', [a.id, to, user.id, d.note || null]);
    await notify(q, a.contributor_id, { kind: `application.${to}`, title: to === 'accepted' ? `You were selected: ${b.title}` : `Application not selected: ${b.title}`, body: d.note, link: `./bounty.html?id=${b.ref}` });
    await audit(q, { actor: user.id, action: `application.${to}`, type: 'application', id: a.id, ip, meta: { bounty: b.ref } });
    await syncWorkStatus(q, b.id, user.id);
    return up[0];
  });
}

export async function withdraw(db, user, appId, ip) {
  return db.tx(async (q) => {
    const { rows } = await q.query('SELECT * FROM applications WHERE id = $1 FOR UPDATE', [appId]);
    if (!rows.length || rows[0].contributor_id !== user.id) throw notFound('Application not found.');
    const a = rows[0];
    assertMove('application', a.status, 'withdrawn');
    const { rows: subs } = await q.query("SELECT count(*)::int AS n FROM submissions WHERE application_id = $1 AND status IN ('submitted','under_review','approved','disputed')", [a.id]);
    if (subs[0].n) throw conflict('You have work under review or approved on this bounty, so you cannot withdraw.');
    const b = await bountyById(q, a.bounty_id, { lock: true });
    const { rows: up } = await q.query("UPDATE applications SET status = 'withdrawn', decided_at = now() WHERE id = $1 RETURNING *", [a.id]);
    await notify(q, b.sponsor_id, { kind: 'application.withdrawn', title: `A contributor withdrew: ${b.title}`, link: `./bounty.html?id=${b.ref}#applications` });
    await audit(q, { actor: user.id, action: 'application.withdrawn', type: 'application', id: a.id, ip });
    await syncWorkStatus(q, b.id, user.id);
    return up[0];
  });
}

export async function listApplications(db, user, bref) {
  const b = await bountyByRef(db, bref);
  if (!(await canReview(db, b, user)) && user.role !== 'admin') throw forbidden('Only the sponsor and reviewers can see applications.');
  const { rows } = await db.query(
    `SELECT a.*, u.display_name, u.wallet, u.skills, u.is_demo,
       (SELECT count(*)::int FROM submissions s WHERE s.contributor_id = u.id AND s.status = 'approved') AS approved_count
     FROM applications a JOIN users u ON u.id = a.contributor_id WHERE a.bounty_id = $1 ORDER BY a.created_at`, [b.id]);
  return rows.map((a) => ({ id: a.id, status: a.status, proposal: a.proposal, decisionNote: a.decision_note, createdAt: a.created_at, decidedAt: a.decided_at,
    contributor: { id: a.contributor_id, name: a.display_name, wallet: a.wallet, skills: a.skills, isDemo: a.is_demo, approvedCount: a.approved_count } }));
}

/* ---------- submissions ---------- */
const SUB_SPEC = {
  description: v.str({ min: 20, max: 6000, label: 'Explanation' }),
  links: v.arr(v.url(), { max: 10, label: 'Links' }),
  fileIds: v.arr(v.str({ max: 40 }), { max: 5, label: 'Files' }),
};

export async function submitWork(db, user, bref, body, ip) {
  const d = check(body, SUB_SPEC);
  if (!d.links.length && !d.fileIds.length) throw badRequest('Add at least one link or file as evidence.', { field: 'links' });
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    const { rows: apps } = await q.query('SELECT * FROM applications WHERE bounty_id = $1 AND contributor_id = $2 FOR UPDATE', [b.id, user.id]);
    const a = apps[0];
    if (!a || a.status !== 'accepted') throw forbidden('Only a selected contributor can submit work for this bounty.');
    if (!ACTIVE.includes(b.status)) throw conflict(`This bounty is ${b.status.replace(/_/g, ' ')}, so submissions are closed.`);
    const { rows: prev } = await q.query('SELECT * FROM submissions WHERE application_id = $1 ORDER BY version DESC LIMIT 1', [a.id]);
    const last = prev[0];
    if (last && ['submitted', 'under_review'].includes(last.status)) throw conflict('Your previous submission is still waiting for review.');
    if (last && ['approved', 'rejected', 'disputed'].includes(last.status)) throw conflict(`Your submission was ${last.status}. No further submissions are accepted.`);
    if (!last && new Date(b.deadline).getTime() < Date.now()) throw conflict('The deadline has passed.');
    // files must be the contributor's own, unattached uploads
    const files = [];
    for (const fid of d.fileIds) {
      const { rows } = await q.query("SELECT id, sha256 FROM files WHERE id = $1 AND owner_id = $2 AND purpose = 'submission' AND parent_id IS NULL", [fid, user.id]);
      if (!rows.length) throw badRequest('One of the files is missing or already attached.', { field: 'fileIds' });
      files.push(rows[0]);
    }
    const version = last ? last.version + 1 : 1;
    const ts = new Date().toISOString();
    const receipt = `rcpt_${sha256([b.ref, a.id, version, d.description, JSON.stringify(d.links), files.map((f) => f.sha256).join(','), ts].join('|')).slice(0, 32)}`;
    const { rows } = await q.query(
      'INSERT INTO submissions (bounty_id, application_id, contributor_id, version, description, links, receipt) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [b.id, a.id, user.id, version, d.description, JSON.stringify(d.links), receipt]);
    for (const f of files) await q.query('UPDATE files SET parent_id = $2 WHERE id = $1', [f.id, rows[0].id]);
    for (const r of await reviewersOf(q, b)) await notify(q, r, { kind: 'submission.new', title: `${version > 1 ? 'Revised work' : 'New work'} submitted: ${b.title}`, body: `${user.display_name} submitted version ${version}.`, link: `./bounty.html?id=${b.ref}#review` });
    await audit(q, { actor: user.id, action: 'submission.created', type: 'submission', id: rows[0].id, ip, meta: { bounty: b.ref, version, receipt } });
    await syncWorkStatus(q, b.id, user.id);
    return rows[0];
  });
}

export async function reviewSubmission(db, user, subId, body, ip) {
  const d = check(body, { action: v.oneOf(['start_review', 'approve', 'reject', 'revision']), note: v.str({ max: 2000 }) });
  return db.tx(async (q) => {
    const { rows } = await q.query('SELECT * FROM submissions WHERE id = $1 FOR UPDATE', [subId]);
    if (!rows.length) throw notFound('Submission not found.');
    const s = rows[0];
    const b = await bountyById(q, s.bounty_id, { lock: true });
    if (!(await canReview(q, b, user))) throw forbidden('Only the sponsor and designated reviewers can review work.');
    if (s.contributor_id === user.id) throw forbidden('You cannot review your own work.');
    if (!ACTIVE.includes(b.status)) throw conflict(`This bounty is ${b.status.replace(/_/g, ' ')}. Reviews resume when it is active again.`);
    const to = { start_review: 'under_review', approve: 'approved', reject: 'rejected', revision: 'revision_requested' }[d.action];
    assertMove('submission', s.status, to);
    if ((to === 'rejected' || to === 'revision_requested') && d.note.length < 10) throw badRequest('Explain the reason in at least 10 characters.', { field: 'note' });
    let payout = null;
    if (to === 'approved') {
      if (b.funding_status !== 'funded') throw conflict('The bounty must be funded before work is approved.');
      payout = await createPayoutObligation(q, { bounty: b, submission: s, actor: user, ip });
    }
    const { rows: up } = await q.query('UPDATE submissions SET status = $2, review_note = COALESCE($3, review_note), reviewed_by = $4, reviewed_at = now() WHERE id = $1 RETURNING *', [s.id, to, d.note || null, user.id]);
    const titles = { under_review: 'Your work is being reviewed', approved: 'Work approved: reward is payout pending', rejected: 'Work rejected', revision_requested: 'Revision requested' };
    await notify(q, s.contributor_id, { kind: `submission.${to}`, title: `${titles[to]}: ${b.title}`, body: d.note, link: `./bounty.html?id=${b.ref}` });
    await audit(q, { actor: user.id, action: `submission.${to}`, type: 'submission', id: s.id, ip, meta: { bounty: b.ref, payout: payout?.ref } });
    await syncWorkStatus(q, b.id, user.id);
    return { submission: up[0], payout };
  });
}

export async function listSubmissions(db, user, bref) {
  const b = await bountyByRef(db, bref);
  if (!(await canReview(db, b, user))) throw forbidden('Only the sponsor and reviewers can see all submissions.');
  const { rows } = await db.query(
    `SELECT s.*, u.display_name, u.wallet FROM submissions s JOIN users u ON u.id = s.contributor_id WHERE s.bounty_id = $1 ORDER BY s.created_at DESC`, [b.id]);
  return rows;
}
