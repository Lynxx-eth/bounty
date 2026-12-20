/* Payment ledger behind a method abstraction (manual | test | xeris).
   Rules (spec section 6): amounts are computed here, never taken from the browser; nothing is marked
   funded or paid until it is verified; every status change is appended to payment_events; idempotency
   keys and unique transaction hashes block duplicates and replays. */
import { v, check, TXHASH, BASE58 } from '../lib/validate.js';
import { badRequest, forbidden, conflict, notFound, HttpError } from '../lib/http.js';
import { assertMove } from '../lib/states.js';
import { ref, audit, notify, token, rateLimit } from '../lib/util.js';
import { U, toUnits } from '../lib/money.js';
import { ENV } from '../env.js';
import { getSettings, currencyMap, money, bountyByRef, bountyById, canReview } from './common.js';
import { verifyXerisTx } from './xeris.js';
import { decodeSignedTransfer, submitSigned } from './xeriswire.js';

/* a wallet-signed XRS transfer must be exactly what BOUNTY expects before anything is stored or sent */
function checkSignedTransfer(signedTx, { from, to, units }) {
  let t;
  try { t = decodeSignedTransfer(signedTx); } catch (e) { throw badRequest(`The wallet returned an unexpected transaction: ${e.message}`); }
  if (!t.validSig) throw badRequest('The wallet signature on this transfer is not valid.');
  if (from && t.from !== from) throw badRequest(`This transfer is signed by ${t.from.slice(0, 4)}…${t.from.slice(-4)}, not the expected wallet ${from.slice(0, 4)}…${from.slice(-4)}. Switch wallets and try again.`);
  if (t.to !== to) throw badRequest('This transfer does not go to the expected address. Nothing was sent.');
  if (t.lamports !== BigInt(units)) throw badRequest('This transfer is not for the exact amount. Nothing was sent.');
  return t;
}

export const METHOD_LABEL = {
  manual: 'Manually verified — not automated escrow.',
  test: 'Test transaction — no real value.',
  xeris: 'Pending until independently confirmed.',
};

const networkFor = (method) => (method === 'test' ? 'simulated' : ENV.xeris.network);

async function event(q, p, from, to, actor, note, data = null) {
  await q.query('INSERT INTO payment_events (payment_id, from_status, to_status, actor_id, note, data) VALUES ($1,$2,$3,$4,$5,$6)',
    [p.id, from, to, actor ?? null, note, data ? JSON.stringify(data) : null]);
}

async function move(q, p, to, actor, note, patch = {}) {
  assertMove('payment', p.status, to);
  const sets = ['status = $2', 'updated_at = now()']; const vals = [p.id, to];
  for (const [k, val] of Object.entries(patch)) { vals.push(val); sets.push(`${k} = $${vals.length}`); }
  const { rows } = await q.query(`UPDATE payments SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals);
  await event(q, p, p.status, to, actor, note, patch.verification ? (typeof patch.verification === 'string' ? JSON.parse(patch.verification) : patch.verification) : null);
  return rows[0];
}

async function admins(q) { const { rows } = await q.query("SELECT id FROM users WHERE role = 'admin' AND status = 'active'"); return rows.map((r) => r.id); }

async function byIdempotency(q, key) {
  const { rows } = await q.query('SELECT * FROM payments WHERE idempotency_key = $1', [key]);
  return rows[0] || null;
}

function txUniqueError(e) {
  if (e && e.code === '23505' && /payments_tx_unique/.test(e.constraint || e.message || '')) return conflict('This transaction hash is already recorded for another payment. Each transaction can be used once.');
  if (e && e.code === '23505' && /idempotency/.test(e.constraint || e.message || '')) return conflict('This request was already processed.');
  return e;
}

/* bounty funding status from verified ledger rows */
export async function recomputeFunding(q, bountyId) {
  const b = await bountyById(q, bountyId, { lock: true });
  const required = U(b.gross_units) * BigInt(b.positions);
  const { rows } = await q.query(
    `SELECT COALESCE(SUM(CASE WHEN kind = 'funding' AND status = 'funded' THEN expected_units END), 0)::text AS funded,
            COALESCE(SUM(CASE WHEN kind = 'refund' AND status = 'refunded' THEN expected_units END), 0)::text AS refunded,
            count(*) FILTER (WHERE kind = 'funding' AND status IN ('funding_pending','disputed'))::int AS pending
     FROM payments WHERE bounty_id = $1`, [b.id]);
  const funded = U(rows[0].funded), refunded = U(rows[0].refunded);
  let fs = 'unfunded';
  if (refunded > 0n && refunded >= funded) fs = 'refunded';
  else if (funded >= required) fs = 'funded';
  else if (rows[0].pending > 0) fs = 'funding_pending';
  if (fs !== b.funding_status) await q.query('UPDATE bounties SET funding_status = $2, updated_at = now() WHERE id = $1', [b.id, fs]);
  return fs;
}

async function treasury(q) {
  const s = await getSettings(q);
  return (s.treasury_wallet || ENV.treasuryWallet || '').trim();
}

/* ---------- funding ---------- */
const FUND_SPEC = {
  method: v.oneOf(['manual', 'test', 'xeris'], { label: 'Payment method' }),
  txHash: v.str({ max: 120, label: 'Transaction hash' }),
  payerWallet: v.str({ max: 60, label: 'Sending address' }),
  evidence: v.str({ max: 2000, label: 'Evidence' }),
  idempotencyKey: v.str({ min: 8, max: 80, label: 'Idempotency key' }),
  signedTransaction: v.str({ max: 8192, label: 'Signed transaction' }),
};

export async function fundBounty(db, user, bref, body, ip) {
  const d = check(body, FUND_SPEC);
  try {
    return await db.tx(async (q) => {
      const b = await bountyByRef(q, bref, { lock: true });
      const existing = await byIdempotency(q, `fund:${d.idempotencyKey}`);
      if (existing) {
        // a repeated request returns its own result, and only for the same bounty and person
        if (existing.created_by !== user.id || existing.bounty_id !== b.id) throw conflict('This payment was already used for another request. Each transfer can be used once.');
        return existing;
      }
      if (b.sponsor_id !== user.id) throw forbidden('Only the sponsor can fund this bounty.');
      if (b.status !== 'awaiting_funding') throw conflict('Confirm the bounty terms and fee before funding.');
      if (!['unfunded'].includes(b.funding_status)) throw conflict(b.funding_status === 'funding_pending' ? 'A funding payment is already waiting for verification.' : 'This bounty is already funded.');
      const amount = U(b.gross_units) * BigInt(b.positions);   // computed here, never from the browser
      const fee = U(b.fee_units) * BigInt(b.positions);
      const base = { ref: ref('pay'), bounty_id: b.id, kind: 'funding', method: d.method, network: networkFor(d.method), currency: b.currency,
        expected_units: amount.toString(), fee_units: fee.toString(), payer_id: user.id, idempotency_key: `fund:${d.idempotencyKey}`, created_by: user.id };
      let p;
      if (d.method === 'test') {
        if (!ENV.testPayments) throw conflict('Test payments are disabled on this deployment.');
        p = await insert(q, { ...base, status: 'funding_pending', tx_hash: `TEST-${token(12)}`, payer_wallet: user.wallet, evidence: 'Simulated funding' });
        await event(q, p, null, 'funding_pending', user.id, 'Test funding recorded');
        p = await move(q, p, 'funded', null, METHOD_LABEL.test, { actual_units: amount.toString(), verified_at: new Date(), verification: JSON.stringify({ mode: 'test', label: METHOD_LABEL.test }) });
        await q.query('UPDATE bounties SET is_test = true WHERE id = $1', [b.id]);
      } else {
        if (b.is_test) throw conflict('This bounty uses test payments. Real payments cannot be mixed in.');
        const to = await treasury(q);
        if (!to) throw conflict('The BOUNTY treasury address is not published yet, so real funding is not open. Use test mode or try later.');
        if (d.method === 'xeris' && !ENV.xeris.enabled) throw conflict('Xeris on-chain verification is not enabled yet. Use manual verification.');
        if (d.method === 'xeris' && b.currency !== 'XRS') throw conflict('Xeris wallet payments are for XRS bounties. Use manual verification.');
        let signed = null;
        if (d.method === 'xeris' && d.signedTransaction) {
          // wallet-signed transfer: checked here, then submitted by the server after this is saved
          signed = checkSignedTransfer(d.signedTransaction, { from: user.wallet, to, units: amount });
          d.txHash = signed.signature; d.payerWallet = signed.from;
        }
        if (!TXHASH.test(d.txHash)) throw badRequest('Enter the transaction hash of your payment.', { field: 'txHash' });
        if (d.payerWallet && !BASE58.test(d.payerWallet)) throw badRequest('The sending address is not valid.', { field: 'payerWallet' });
        p = await insert(q, { ...base, status: 'funding_pending', tx_hash: d.txHash, payer_wallet: d.payerWallet || user.wallet, recipient_wallet: to, evidence: d.evidence || null, evidence_by: user.id, ...(signed ? { signed_tx: signed.base64 } : {}) });
        await event(q, p, null, 'funding_pending', user.id, d.method === 'manual' ? 'Evidence submitted for manual verification' : `${METHOD_LABEL.xeris} Checking the Xeris network automatically.`);
        for (const a of await admins(q)) await notify(q, a, { kind: 'payment.verify', title: `Funding to verify: ${b.title}`, link: './admin.html#payments' });
      }
      await audit(q, { actor: user.id, action: 'payment.funding_recorded', type: 'payment', id: p.ref, ip, meta: { bounty: b.ref, method: d.method, amount: amount.toString() } });
      await recomputeFunding(q, b.id);
      return p;
    });
  } catch (e) { throw txUniqueError(e); }
}

async function insert(q, row) {
  const keys = Object.keys(row);
  const { rows } = await q.query(`INSERT INTO payments (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, keys.map((k) => row[k]));
  return rows[0];
}


/* ---------- payout obligations ---------- */
export async function createPayoutObligation(q, { bounty, submission = null, report = null, amountUnits = null, recipientId, actor, ip }) {
  const recipient = submission ? submission.contributor_id : recipientId;
  const amount = amountUnits !== null ? U(amountUnits) : U(bounty.reward_units);
  // remaining reward pool: no more than positions x reward can ever be owed
  const { rows } = await q.query("SELECT COALESCE(SUM(expected_units), 0)::text AS owed FROM payments WHERE bounty_id = $1 AND kind = 'payout' AND status NOT IN ('failed','refunded')", [bounty.id]);
  const pool = U(bounty.reward_units) * BigInt(bounty.positions);
  if (U(rows[0].owed) + amount > pool) throw conflict('The reward pool for this bounty is fully allocated.');
  const { rows: ru } = await q.query('SELECT wallet FROM users WHERE id = $1', [recipient]);
  const key = submission ? `payout:sub:${submission.id}` : `payout:rep:${report.id}`;
  const existing = await byIdempotency(q, key);
  if (existing && existing.status !== 'failed') throw conflict('A reward obligation already exists for this work.');
  const p = await insert(q, {
    ref: ref('pay'), bounty_id: bounty.id, kind: 'payout', method: bounty.is_test ? 'test' : 'manual', network: bounty.is_test ? 'simulated' : ENV.xeris.network,
    currency: bounty.currency, expected_units: amount.toString(), payer_id: null, recipient_id: recipient, recipient_wallet: ru[0]?.wallet || null,
    submission_id: submission ? submission.id : null, report_id: report ? report.id : null, status: 'payout_pending',
    idempotency_key: existing ? `${key}:retry:${token(6)}` : key, created_by: actor.id,
  });
  await event(q, p, null, 'payout_pending', actor.id, 'Approved reward obligation created. Not paid.');
  await audit(q, { actor: actor.id, action: 'payment.obligation_created', type: 'payment', id: p.ref, ip, meta: { bounty: bounty.ref, amount: amount.toString() } });
  return p;
}

/* release / record a payout transfer */
export async function recordPayout(db, user, pref, body, ip) {
  const d = check(body, { method: v.oneOf(['manual', 'test', 'xeris']), txHash: v.str({ max: 120 }), payerWallet: v.str({ max: 60 }), evidence: v.str({ max: 2000 }), dryRun: v.bool(), signedTransaction: v.str({ max: 8192 }) });
  try {
    return await db.tx(async (q) => {
      const p = await paymentByRef(q, pref, { lock: true });
      if (p.kind !== 'payout' && p.kind !== 'refund') throw conflict('Only payouts and refunds are released here.');
      if (!['payout_pending'].includes(p.status)) throw conflict(`This payment is ${p.status.replace(/_/g, ' ')}.`);
      const b = await bountyById(q, p.bounty_id, { lock: true });
      if ((p.method === 'test' || d.method === 'test') && d.method !== p.method) throw conflict(`This ${p.kind} must be recorded with the ${p.method} method.`);
      if (p.method === 'test') {
        // test money: the sponsor (or an admin) releases a simulated transfer instantly
        if (b.sponsor_id !== user.id && user.role !== 'admin') throw forbidden('Only the sponsor or an admin can release this payment.');
        if (!ENV.testPayments) throw conflict('Test payments are disabled on this deployment.');
        const to = p.kind === 'refund' ? 'refunded' : 'paid';
        const np = await move(q, p, to, user.id, METHOD_LABEL.test, { tx_hash: `TEST-${token(12)}`, actual_units: p.expected_units, payer_id: user.id, verified_at: new Date(), verification: JSON.stringify({ mode: 'test', label: METHOD_LABEL.test }) });
        await afterSettled(q, np, b, user, ip);
        return np;
      }
      // real money leaves the treasury: recorded by an admin, verified by someone else
      if (user.role !== 'admin') throw forbidden('Treasury payouts are recorded by an admin.');
      if (p.recipient_id === user.id) throw forbidden('Another admin must send a payment you receive.');
      if (p.tx_hash) throw conflict('A transaction is already recorded. Verify it or mark it failed first.');
      if (d.method === 'xeris' && !ENV.xeris.enabled) throw conflict('Xeris on-chain verification is not enabled yet.');
      if (d.method === 'xeris' && p.currency !== 'XRS') throw conflict('Xeris on-chain confirmation is for XRS payments. Use manual verification.');
      if (!p.recipient_wallet) throw conflict('The recipient has no wallet address on record.');
      if (d.dryRun) return p;   // pre-flight before the admin's wallet signs anything
      let signed = null;
      if (d.method === 'xeris' && d.signedTransaction) {
        const tw = await treasury(q);
        signed = checkSignedTransfer(d.signedTransaction, { from: tw || null, to: p.recipient_wallet, units: U(p.expected_units) });
        d.txHash = signed.signature; d.payerWallet = signed.from;
      }
      if (!TXHASH.test(d.txHash)) throw badRequest('Enter the transaction hash.', { field: 'txHash' });
      let np = await q.query('UPDATE payments SET tx_hash = $2, payer_wallet = $3, evidence = $4, evidence_by = $5, payer_id = $5, method = $6, signed_tx = $7, submitted_at = NULL, updated_at = now() WHERE id = $1 RETURNING *',
        [p.id, d.txHash, d.payerWallet || (await treasury(q)) || null, d.evidence || null, user.id, d.method, signed ? signed.base64 : null]).then((r) => r.rows[0]);
      await event(q, np, p.status, np.status, user.id, 'Transfer recorded. Waiting for independent verification.', { txHash: d.txHash });
      if (np.recipient_id) await notify(q, np.recipient_id, { kind: 'payment.sent', title: `Payment sent: confirm receipt for ${b.title}`, body: 'Check your wallet, then confirm the amount you received.', link: './dashboard.html#payments' });
      if (['paid', 'refunded'].includes(np.status)) await afterSettled(q, np, b, user, ip);
      await audit(q, { actor: user.id, action: 'payment.transfer_recorded', type: 'payment', id: p.ref, ip, meta: { txHash: d.txHash } });
      return np;
    });
  } catch (e) { throw txUniqueError(e); }
}

/* an admin verifies a manual payment; never the person who submitted the evidence */
export async function verifyManual(db, user, pref, body, ip) {
  const d = check(body, {
    decision: v.oneOf(['verify', 'fail']),
    checks: v.obj({ network: v.bool(), sender: v.bool(), recipient: v.bool(), asset: v.bool(), amount: v.bool() }, { optional: true }),
    actualAmount: v.str({ max: 40 }),
    note: v.str({ max: 1000 }),
  });
  return db.tx(async (q) => {
    const p = await paymentByRef(q, pref, { lock: true });
    if (p.method !== 'manual') throw conflict('Only manual payments are verified by hand.');
    if (!['funding_pending', 'payout_pending'].includes(p.status)) throw conflict(`This payment is ${p.status.replace(/_/g, ' ')}.`);
    if (!p.tx_hash) throw conflict('No transaction is recorded yet.');
    if (p.evidence_by === user.id || p.recipient_id === user.id || (p.created_by === user.id && p.kind === 'funding')) {
      const e = forbidden('You recorded or receive this payment, so someone else must verify it.');
      e.audit = { actor: user.id, action: 'payment.self_verify_blocked', type: 'payment', id: p.ref, ip }; // written after rollback
      throw e;
    }
    const b = await bountyById(q, p.bounty_id, { lock: true });
    const cur = (await currencyMap(q))[p.currency];
    if (d.decision === 'fail') {
      if (d.note.length < 5) throw badRequest('Say why the payment failed verification.', { field: 'note' });
      const np = await move(q, p, 'failed', user.id, d.note, { verified_by: user.id, verified_at: new Date(), verification: JSON.stringify({ mode: 'manual', result: 'failed', note: d.note }) });
      await afterFailed(q, np, b, user);
      await audit(q, { actor: user.id, action: 'payment.verification_failed', type: 'payment', id: p.ref, ip, meta: { note: d.note } });
      return np;
    }
    const c = d.checks || {};
    if (!(c.network && c.sender && c.recipient && c.asset && c.amount)) throw badRequest('Confirm network, sender, recipient, asset and amount before verifying.', { field: 'checks' });
    const actual = toUnits(d.actualAmount, cur.decimals, 'Observed amount');
    if (actual !== U(p.expected_units)) throw badRequest(`The observed amount must equal the expected ${money(p.expected_units, cur).display} ${cur.code}. Otherwise mark the payment failed.`, { field: 'actualAmount' });
    const to = p.kind === 'funding' ? 'funded' : p.kind === 'refund' ? 'refunded' : 'paid';
    const np = await move(q, p, to, user.id, METHOD_LABEL.manual, { actual_units: actual.toString(), verified_by: user.id, verified_at: new Date(), verification: JSON.stringify({ mode: 'manual', by: 'admin', checks: c, note: d.note, label: METHOD_LABEL.manual }) });
    await afterSettled(q, np, b, user, ip);
    await audit(q, { actor: user.id, action: 'payment.verified', type: 'payment', id: p.ref, ip, meta: { to, actual: actual.toString() } });
    return np;
  });
}

/* the recipient independently confirms a manual payout arrived */
export async function confirmReceipt(db, user, pref, body, ip) {
  const d = check(body, { actualAmount: v.str({ min: 1, max: 40, label: 'Amount received' }) });
  return db.tx(async (q) => {
    const p = await paymentByRef(q, pref, { lock: true });
    if (p.recipient_id !== user.id) throw notFound('Payment not found.');
    if (p.kind !== 'payout' || p.method !== 'manual' || p.status !== 'payout_pending' || !p.tx_hash) throw conflict('There is no recorded transfer to confirm.');
    const cur = (await currencyMap(q))[p.currency];
    const actual = toUnits(d.actualAmount, cur.decimals, 'Amount received');
    if (actual !== U(p.expected_units)) throw badRequest(`You entered a different amount from the ${money(p.expected_units, cur).display} ${cur.code} owed. Open a dispute instead.`, { field: 'actualAmount' });
    const b = await bountyById(q, p.bounty_id, { lock: true });
    const np = await move(q, p, 'paid', user.id, 'Receipt confirmed by recipient. ' + METHOD_LABEL.manual, { actual_units: actual.toString(), verified_by: user.id, verified_at: new Date(), verification: JSON.stringify({ mode: 'manual', by: 'recipient', label: METHOD_LABEL.manual }) });
    await afterSettled(q, np, b, user, ip);
    await audit(q, { actor: user.id, action: 'payment.receipt_confirmed', type: 'payment', id: p.ref, ip });
    return np;
  });
}

/* re-run the chain check on a pending xeris payment */
export async function recheckChain(db, user, pref) {
  const p = await paymentByRef(db, pref);
  const b = await bountyById(db, p.bounty_id);
  if (user && user.role !== 'admin' && b.sponsor_id !== user.id && p.recipient_id !== user.id) throw notFound('Payment not found.');
  return autoCheck(db, pref, user ? user.id : null);
}

/* Automatic confirmation: read the chain outside any transaction, then apply the result atomically.
   Safe to call often; rate limited per payment. Only an exact match moves the payment forward. */
/* hand a checked, signed transfer to the Xeris network (safe to repeat: the node dedupes by signature) */
export async function submitPending(db, pref) {
  const p = await paymentByRef(db, pref);
  if (p.method !== 'xeris' || !p.signed_tx || p.submitted_at || !['funding_pending', 'payout_pending'].includes(p.status)) return p;
  const r = await submitSigned(p.signed_tx, p.tx_hash);
  let slot = null;
  try { const s = await fetch(`${ENV.xeris.explorerUrl}/v2/stats`).then((x) => x.text()); slot = (/"current_slot"\s*:\s*(\d+)/.exec(s) || [])[1] || null; } catch (e) { /* unknown */ }
  return db.tx(async (q) => {
    const cur = await paymentByRef(q, pref, { lock: true });
    if (cur.tx_hash !== p.tx_hash || cur.submitted_at) return cur;
    if (r.ok || r.unknown) {
      const { rows } = await q.query('UPDATE payments SET submitted_at = now(), submit_slot = $2, updated_at = now() WHERE id = $1 RETURNING *', [cur.id, slot]);
      await event(q, cur, cur.status, cur.status, null, r.ok ? 'Sent to the Xeris network. Waiting for confirmation.' : r.detail, { mode: 'xeris', submit: r.ok ? 'ok' : 'unknown' });
      return rows[0];
    }
    // the node refused it: nothing moved. Clear it so the payer can sign again.
    await event(q, cur, cur.status, cur.status, null, `The Xeris network refused this transfer (${r.detail}). Nothing was sent. Please try again.`, { mode: 'xeris', submit: 'rejected' });
    return expireSigned(q, cur, null);
  });
}

/* a signed transfer that can no longer land: funding fails (sponsor may fund again), payouts return to "send" */
async function expireSigned(q, cur, actorId) {
  if (cur.kind === 'funding') {
    const np = await move(q, cur, 'failed', actorId, 'Not confirmed on the Xeris network in time. Nothing was received. You can fund again.', { signed_tx: null });
    await recomputeFunding(q, cur.bounty_id);
    return np;
  }
  const { rows } = await q.query('UPDATE payments SET tx_hash = NULL, signed_tx = NULL, submitted_at = NULL, submit_slot = NULL, payer_wallet = NULL, updated_at = now() WHERE id = $1 RETURNING *', [cur.id]);
  await event(q, cur, cur.status, cur.status, actorId, 'Not confirmed on the Xeris network in time. Nothing was sent. Send it again.');
  return rows[0];
}

const EXPIRE_SLOTS = 600n;   // a blockhash is valid for ~150 slots; allow generous slack before giving up

export async function autoCheck(db, pref, actorId = null) {
  let p = await paymentByRef(db, pref);
  if (p.method !== 'xeris' || !p.tx_hash || !['funding_pending', 'payout_pending'].includes(p.status)) return p;
  if (!(await rateLimit(db, `chain:${p.ref}`, 6, 60))) return p;
  if (p.signed_tx && !p.submitted_at) { p = await submitPending(db, pref); if (!p.tx_hash || !['funding_pending', 'payout_pending'].includes(p.status)) return p; }
  const r = await verifyXerisTx({ txHash: p.tx_hash, expectedUnits: U(p.expected_units), recipient: p.recipient_wallet, sender: p.payer_wallet });
  let nowSlot = null;
  if (r.status === 'not_found' && p.signed_tx && p.submit_slot) {
    try { const s = await fetch(`${ENV.xeris.explorerUrl}/v2/stats`).then((x) => x.text()); nowSlot = (/"current_slot"\s*:\s*(\d+)/.exec(s) || [])[1] || null; } catch (e) { /* unknown */ }
  }
  return db.tx(async (q) => {
    const cur = await paymentByRef(q, pref, { lock: true });
    if (cur.status !== p.status || cur.tx_hash !== p.tx_hash) return cur;   // changed meanwhile
    const b = await bountyById(q, cur.bounty_id, { lock: true });
    const stale = (nowSlot && cur.submit_slot && BigInt(nowSlot) > BigInt(cur.submit_slot) + EXPIRE_SLOTS) ||
      (!cur.submit_slot && cur.submitted_at && Date.now() - new Date(cur.submitted_at).getTime() > 30 * 60 * 1000);
    if (r.status === 'not_found' && cur.signed_tx && stale) return expireSigned(q, cur, actorId);
    if (r.status === 'failed' && cur.signed_tx) {
      await event(q, cur, cur.status, cur.status, actorId, `Chain check: ${r.detail} Nothing was transferred.`, { mode: 'xeris', status: r.status });
      return expireSigned(q, cur, actorId);
    }
    if (r.status === 'confirmed') {
      const to = cur.kind === 'funding' ? 'funded' : cur.kind === 'refund' ? 'refunded' : 'paid';
      const np = await move(q, cur, to, actorId, 'Independently confirmed on the Xeris network', { actual_units: r.observed.amount.toString(), verified_at: new Date(),
        verification: JSON.stringify({ mode: 'xeris', status: r.status, detail: r.detail, observed: { ...r.observed, amount: r.observed.amount.toString() } }) });
      await audit(q, { actor: actorId, action: 'payment.chain_confirmed', type: 'payment', id: cur.ref, meta: { txHash: cur.tx_hash } });
      await afterSettled(q, np, b, { id: actorId }, null);
      return np;
    }
    // record what we saw (no state change); repeated identical results are not spammed
    const { rows } = await q.query('SELECT note FROM payment_events WHERE payment_id = $1 ORDER BY id DESC LIMIT 1', [cur.id]);
    const note = `Chain check: ${r.detail}`;
    if (!rows[0] || rows[0].note !== note) await event(q, cur, cur.status, cur.status, actorId, note, { mode: 'xeris', status: r.status });
    if (r.status === 'mismatch' || r.status === 'failed') for (const a of await admins(q)) await notify(q, a, { kind: 'payment.mismatch', title: `Payment needs attention: ${b.title}`, body: r.detail, link: './admin.html#payments' });
    return cur;
  });
}

/* re-check every pending Xeris payment (admin button / page loads) */
export async function pendingChainRefs(db) {
  const { rows } = await db.query("SELECT ref FROM payments WHERE method = 'xeris' AND tx_hash IS NOT NULL AND status IN ('funding_pending','payout_pending') ORDER BY (submitted_at IS NULL AND signed_tx IS NOT NULL) DESC, updated_at LIMIT 3");
  return rows.map((x) => x.ref);
}

async function afterSettled(q, p, b, actor, ip) {
  if (p.kind === 'funding' || p.kind === 'refund') {
    await recomputeFunding(q, b.id);
    await notify(q, b.sponsor_id, { kind: `payment.${p.status}`, title: p.kind === 'funding' ? `Funding verified: ${b.title}` : `Refund verified: ${b.title}`, body: p.kind === 'funding' ? 'You can now publish the bounty.' : '', link: `./bounty.html?id=${b.ref}` });
  } else if (p.recipient_id) {
    await notify(q, p.recipient_id, { kind: 'payment.paid', title: `Reward paid: ${b.title}`, body: p.method === 'test' ? METHOD_LABEL.test : 'Verified.', link: './dashboard.html#earnings' });
    await notify(q, b.sponsor_id, { kind: 'payment.paid', title: `Payout verified: ${b.title}`, link: `./bounty.html?id=${b.ref}` });
  }
}
async function afterFailed(q, p, b) {
  if (p.kind === 'funding') { await recomputeFunding(q, b.id); await notify(q, b.sponsor_id, { kind: 'payment.failed', title: `Funding could not be verified: ${b.title}`, link: `./bounty.html?id=${b.ref}` }); }
  else if (p.kind === 'payout') {
    // a failed transfer re-opens the obligation so the reward is still owed
    await createPayoutObligation(q, { bounty: b, submission: p.submission_id ? { id: p.submission_id, contributor_id: p.recipient_id } : null, report: p.report_id ? { id: p.report_id } : null, recipientId: p.recipient_id, amountUnits: p.expected_units, actor: { id: p.verified_by }, ip: null })
      .catch((e) => { if (!(e instanceof HttpError)) throw e; });
  }
}

/* ---------- refunds (admin) ---------- */
export async function createRefund(db, user, bref, body, ip) {
  const d = check(body, { reason: v.str({ min: 5, max: 1000, label: 'Reason' }) });
  return db.tx(async (q) => {
    const b = await bountyByRef(q, bref, { lock: true });
    if (!['cancelled', 'completed'].includes(b.status)) throw conflict('Refunds are issued after a bounty is cancelled or completed.');
    const { rows } = await q.query(
      `SELECT COALESCE(SUM(CASE WHEN kind = 'funding' AND status = 'funded' THEN expected_units END), 0)::text AS funded,
              COALESCE(SUM(CASE WHEN kind = 'refund' AND status NOT IN ('failed') THEN expected_units END), 0)::text AS refunds,
              count(*) FILTER (WHERE kind = 'payout' AND status NOT IN ('failed','refunded'))::int AS used,
              COALESCE(SUM(CASE WHEN kind = 'payout' AND status NOT IN ('failed','refunded') THEN expected_units END), 0)::text AS payouts
       FROM payments WHERE bounty_id = $1`, [b.id]);
    const r = rows[0];
    // keep paid/owed rewards plus the fee on positions that were used; return the rest
    const keep = U(r.payouts) + U(b.fee_units) * BigInt(r.used);
    const refundable = U(r.funded) - keep - U(r.refunds);
    if (refundable <= 0n) throw conflict('Nothing is left to refund.');
    const { rows: sp } = await q.query('SELECT wallet FROM users WHERE id = $1', [b.sponsor_id]);
    const p = await insert(q, { ref: ref('pay'), bounty_id: b.id, kind: 'refund', method: b.is_test ? 'test' : 'manual', network: b.is_test ? 'simulated' : ENV.xeris.network,
      currency: b.currency, expected_units: refundable.toString(), recipient_id: b.sponsor_id, recipient_wallet: sp[0].wallet, status: 'payout_pending',
      idempotency_key: `refund:${b.id}:${token(6)}`, created_by: user.id, evidence: d.reason });
    await event(q, p, null, 'payout_pending', user.id, `Refund created: ${d.reason}`);
    await audit(q, { actor: user.id, action: 'payment.refund_created', type: 'payment', id: p.ref, ip, meta: { bounty: b.ref, amount: refundable.toString() } });
    await notify(q, b.sponsor_id, { kind: 'payment.refund', title: `Refund pending: ${b.title}`, link: `./bounty.html?id=${b.ref}` });
    return p;
  });
}

/* ---------- reads ---------- */
export async function paymentByRef(q, pref, { lock = false } = {}) {
  const { rows } = await q.query(`SELECT * FROM payments WHERE ref = $1${lock ? ' FOR UPDATE' : ''}`, [String(pref)]);
  if (!rows.length) throw notFound('Payment not found.');
  return rows[0];
}

export function paymentView(p, cur, extra = {}) {
  return {
    ref: p.ref, kind: p.kind, method: p.method, label: METHOD_LABEL[p.method], network: p.network, status: p.status,
    expected: money(p.expected_units, cur), actual: money(p.actual_units, cur), fee: money(p.fee_units, cur),
    txHash: p.tx_hash, payerWallet: p.payer_wallet, recipientWallet: p.recipient_wallet, evidence: p.evidence,
    submissionId: p.submission_id, reportId: p.report_id, verifiedAt: p.verified_at, verification: p.verification,
    createdAt: p.created_at, updatedAt: p.updated_at, isTest: p.method === 'test', ...extra,
  };
}

export async function paymentEvents(q, paymentId) {
  const { rows } = await q.query('SELECT from_status, to_status, note, created_at FROM payment_events WHERE payment_id = $1 ORDER BY id', [paymentId]);
  return rows;
}

export async function bountyPayments(db, user, bref) {
  const b = await bountyByRef(db, bref);
  const isParty = user.role === 'admin' || (await canReview(db, b, user));
  const { rows } = await db.query(`SELECT p.*, u.display_name AS recipient_name FROM payments p LEFT JOIN users u ON u.id = p.recipient_id WHERE p.bounty_id = $1 ${isParty ? '' : 'AND p.recipient_id = $2'} ORDER BY p.id`, isParty ? [b.id] : [b.id, user.id]);
  const curs = await currencyMap(db);
  const out = [];
  for (const p of rows) out.push(paymentView(p, curs[p.currency], { recipientName: p.recipient_name, events: await paymentEvents(db, p.id) }));
  return out;
}

export async function treasuryWallet(q) { return treasury(q); }
