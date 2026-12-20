/* Disputes: opened by a party to the work or payment, resolved by an admin. */
import { v, check } from '../lib/validate.js';
import { badRequest, forbidden, conflict, notFound } from '../lib/http.js';
import { assertMove, ACTIVE } from '../lib/states.js';
import { ref, audit, notify } from '../lib/util.js';
import { bountyByRef, bountyById, setBountyStatus, canReview } from './common.js';
import { createPayoutObligation, paymentByRef } from './payments.js';
import { syncWorkStatus } from './work.js';

export async function openDispute(db, user, body, ip) {
  const d = check(body, { bounty: v.str({ min: 3, max: 40 }), submissionId: v.int({ optional: true, min: 1 }), payment: v.str({ max: 40 }), reason: v.str({ min: 20, max: 4000, label: 'Reason' }) });
  try {
    return await db.tx(async (q) => {
      const b = await bountyByRef(q, d.bounty, { lock: true });
      const sponsorSide = await canReview(q, b, user);
      let sub = null, pay = null;
      if (d.submissionId) {
        const { rows } = await q.query('SELECT * FROM submissions WHERE id = $1 AND bounty_id = $2 FOR UPDATE', [d.submissionId, b.id]);
        if (!rows.length) throw notFound('Submission not found.');
        sub = rows[0];
        if (!sponsorSide && sub.contributor_id !== user.id) throw forbidden('Only the parties to this work can open a dispute.');
        if (!['rejected', 'revision_requested', 'approved', 'submitted', 'under_review'].includes(sub.status)) throw conflict('This submission cannot be disputed.');
      }
      if (d.payment) {
        pay = await paymentByRef(q, d.payment, { lock: true });
        if (pay.bounty_id !== b.id) throw notFound('Payment not found.');
        if (pay.recipient_id !== user.id && b.sponsor_id !== user.id) throw forbidden('Only the payer side or recipient can dispute this payment.');
      }
      if (!sub && !pay) {
        if (b.sponsor_id !== user.id) {
          const { rows } = await q.query("SELECT 1 FROM applications WHERE bounty_id = $1 AND contributor_id = $2 AND status = 'accepted'", [b.id, user.id]);
          if (!rows.length) throw forbidden('Only the sponsor or a selected contributor can dispute this bounty.');
        }
        if (!ACTIVE.includes(b.status)) throw conflict('Only active bounties can be disputed.');
      }
      const { rows } = await q.query('INSERT INTO disputes (ref, bounty_id, opener_id, submission_id, payment_id, reason) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
        [ref('dsp'), b.id, user.id, sub?.id ?? null, pay?.id ?? null, d.reason]);
      if (sub) { assertMove('submission', sub.status, 'disputed'); await q.query("UPDATE submissions SET status = 'disputed' WHERE id = $1", [sub.id]); }
      if (pay) {
        assertMove('payment', pay.status, 'disputed');
        await q.query("UPDATE payments SET status = 'disputed', status_before = $2, updated_at = now() WHERE id = $1", [pay.id, pay.status]);
        await q.query('INSERT INTO payment_events (payment_id, from_status, to_status, actor_id, note) VALUES ($1,$2,$3,$4,$5)', [pay.id, pay.status, 'disputed', user.id, 'Dispute opened']);
      }
      if (!sub && !pay) await setBountyStatus(q, b, 'disputed', user.id, 'Dispute opened', { status_before: b.status });
      else if (sub) await syncWorkStatus(q, b.id, user.id);
      const { rows: ad } = await q.query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
      for (const a of ad) await notify(q, a.id, { kind: 'dispute.new', title: `Dispute opened: ${b.title}`, link: './admin.html#disputes' });
      const other = sub ? (user.id === sub.contributor_id ? b.sponsor_id : sub.contributor_id) : (pay ? (user.id === pay.recipient_id ? b.sponsor_id : pay.recipient_id) : null);
      if (other) await notify(q, other, { kind: 'dispute.new', title: `A dispute was opened on ${b.title}`, link: `./bounty.html?id=${b.ref}` });
      await audit(q, { actor: user.id, action: 'dispute.opened', type: 'dispute', id: rows[0].ref, ip, meta: { bounty: b.ref, submission: sub?.id, payment: pay?.ref } });
      return rows[0];
    });
  } catch (e) {
    if (e && e.code === '23505') throw conflict('A dispute is already open for this item.');
    throw e;
  }
}

const OUTCOMES = ['approve_work', 'reject_work', 'request_revision', 'mark_paid', 'mark_failed', 'restore', 'cancel_bounty', 'reject_dispute'];

export async function resolveDispute(db, admin, dref, body, ip) {
  const d = check(body, { outcome: v.oneOf(OUTCOMES), resolution: v.str({ min: 10, max: 4000, label: 'Resolution' }) });
  return db.tx(async (q) => {
    const { rows } = await q.query('SELECT * FROM disputes WHERE ref = $1 FOR UPDATE', [dref]);
    if (!rows.length) throw notFound('Dispute not found.');
    const ds = rows[0];
    if (!['open', 'under_review'].includes(ds.status)) throw conflict('This dispute is already closed.');
    const b = await bountyById(q, ds.bounty_id, { lock: true });
    if (b.sponsor_id === admin.id || ds.opener_id === admin.id) throw forbidden('You are a party to this dispute. Another admin must resolve it.');
    let sub = null, pay = null;
    if (ds.submission_id) sub = (await q.query('SELECT * FROM submissions WHERE id = $1 FOR UPDATE', [ds.submission_id])).rows[0];
    if (ds.payment_id) pay = (await q.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [ds.payment_id])).rows[0];
    if (sub?.contributor_id === admin.id || pay?.recipient_id === admin.id) throw forbidden('You are a party to this dispute. Another admin must resolve it.');
    const o = d.outcome;
    const restoreBounty = async () => {
      if (b.status === 'disputed') { const to = b.status_before && ACTIVE.includes(b.status_before) ? b.status_before : 'open'; await setBountyStatus(q, b, to, admin.id, 'Dispute resolved', { status_before: null }); }
    };
    if (sub) {
      if (o === 'approve_work') {
        if (b.funding_status !== 'funded') throw conflict('The bounty is not funded, so the work cannot be approved for payment.');
        await q.query("UPDATE submissions SET status = 'approved', review_note = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1", [sub.id, `Dispute resolution: ${d.resolution}`, admin.id]);
        const { rows: ex } = await q.query("SELECT 1 FROM payments WHERE submission_id = $1 AND kind = 'payout' AND status <> 'failed'", [sub.id]);
        if (!ex.length) await createPayoutObligation(q, { bounty: b, submission: sub, actor: admin, ip });
      } else if (o === 'reject_work') await q.query("UPDATE submissions SET status = 'rejected', review_note = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1", [sub.id, `Dispute resolution: ${d.resolution}`, admin.id]);
      else if (o === 'request_revision') await q.query("UPDATE submissions SET status = 'revision_requested', review_note = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1", [sub.id, `Dispute resolution: ${d.resolution}`, admin.id]);
      else if (o === 'reject_dispute') {
        // restore the decision the sponsor made before the dispute
        const prev = sub.reviewed_at ? (sub.review_note && /revision/i.test(sub.review_note) ? 'revision_requested' : 'rejected') : 'submitted';
        const { rows: paid } = await q.query("SELECT 1 FROM payments WHERE submission_id = $1 AND kind = 'payout' AND status <> 'failed'", [sub.id]);
        await q.query('UPDATE submissions SET status = $2 WHERE id = $1', [sub.id, paid.length ? 'approved' : prev]);
      } else throw badRequest('That outcome does not apply to a work dispute.');
      await syncWorkStatus(q, b.id, admin.id);
    } else if (pay) {
      const map = { mark_paid: pay.kind === 'funding' ? 'funded' : pay.kind === 'refund' ? 'refunded' : 'paid', mark_failed: 'failed', restore: pay.status_before, reject_dispute: pay.status_before };
      const to = map[o];
      if (!to) throw badRequest('That outcome does not apply to a payment dispute.');
      if (['paid', 'funded', 'refunded'].includes(to) && !pay.tx_hash) throw conflict('No transaction is recorded, so the payment cannot be marked settled.');
      await q.query('UPDATE payments SET status = $2, status_before = NULL, verified_by = CASE WHEN $2 IN (\'paid\',\'funded\',\'refunded\') THEN $3 ELSE verified_by END, verified_at = CASE WHEN $2 IN (\'paid\',\'funded\',\'refunded\') THEN now() ELSE verified_at END, updated_at = now() WHERE id = $1', [pay.id, to, admin.id]);
      await q.query('INSERT INTO payment_events (payment_id, from_status, to_status, actor_id, note) VALUES ($1,$2,$3,$4,$5)', [pay.id, 'disputed', to, admin.id, `Dispute resolution: ${d.resolution}`]);
      if (pay.kind === 'funding' || pay.kind === 'refund') { const { recomputeFunding } = await import('./payments.js'); await recomputeFunding(q, b.id); }
      if (to === 'failed' && pay.kind === 'payout') await createPayoutObligation(q, { bounty: b, submission: pay.submission_id ? { id: pay.submission_id, contributor_id: pay.recipient_id } : null, report: pay.report_id ? { id: pay.report_id } : null, recipientId: pay.recipient_id, amountUnits: pay.expected_units, actor: admin, ip });
    } else {
      if (o === 'cancel_bounty') {
        const { rows: owed } = await q.query("SELECT count(*)::int AS n FROM payments WHERE bounty_id = $1 AND kind = 'payout' AND status IN ('payout_pending','disputed')", [b.id]);
        if (owed[0].n) throw conflict('Rewards are still owed on this bounty.');
        await setBountyStatus(q, b, 'cancelled', admin.id, `Cancelled by dispute resolution: ${d.resolution}`);
      } else if (o === 'restore' || o === 'reject_dispute') await restoreBounty();
      else throw badRequest('That outcome does not apply to a bounty dispute.');
    }
    const { rows: up } = await q.query('UPDATE disputes SET status = $2, outcome = $3, resolution = $4, resolved_by = $5, resolved_at = now() WHERE id = $1 RETURNING *',
      [ds.id, o === 'reject_dispute' ? 'rejected' : 'resolved', o, d.resolution, admin.id]);
    const parties = new Set([ds.opener_id, b.sponsor_id, sub?.contributor_id, pay?.recipient_id].filter(Boolean));
    for (const p of parties) await notify(q, p, { kind: 'dispute.resolved', title: `Dispute ${o === 'reject_dispute' ? 'rejected' : 'resolved'}: ${b.title}`, body: d.resolution, link: `./bounty.html?id=${b.ref}` });
    await audit(q, { actor: admin.id, action: 'dispute.resolved', type: 'dispute', id: ds.ref, ip, meta: { outcome: o } });
    return up[0];
  });
}

export async function listDisputes(db, { status = '' } = {}) {
  const { rows } = await db.query(`SELECT d.*, b.title AS bounty_title, b.ref AS bounty_ref, u.display_name AS opener_name, p.ref AS payment_ref
    FROM disputes d JOIN bounties b ON b.id = d.bounty_id JOIN users u ON u.id = d.opener_id LEFT JOIN payments p ON p.id = d.payment_id
    ${status ? 'WHERE d.status = $1' : ''} ORDER BY d.id DESC LIMIT 200`, status ? [status] : []);
  return rows.map((r) => ({ ref: r.ref, bounty: { ref: r.bounty_ref, title: r.bounty_title }, opener: r.opener_name, submissionId: r.submission_id, payment: r.payment_ref,
    reason: r.reason, status: r.status, outcome: r.outcome, resolution: r.resolution, createdAt: r.created_at, resolvedAt: r.resolved_at,
    target: r.submission_id ? 'submission' : r.payment_id ? 'payment' : 'bounty' }));
}

export async function myDisputes(db, user) {
  const { rows } = await db.query(`SELECT d.*, b.title AS bounty_title, b.ref AS bounty_ref FROM disputes d JOIN bounties b ON b.id = d.bounty_id
    LEFT JOIN submissions s ON s.id = d.submission_id LEFT JOIN payments p ON p.id = d.payment_id
    WHERE d.opener_id = $1 OR b.sponsor_id = $1 OR s.contributor_id = $1 OR p.recipient_id = $1 ORDER BY d.id DESC`, [user.id]);
  return rows.map((r) => ({ ref: r.ref, bounty: { ref: r.bounty_ref, title: r.bounty_title }, status: r.status, outcome: r.outcome, reason: r.reason, resolution: r.resolution, createdAt: r.created_at }));
}
