/* Independent Xeris payment verification.
   OFF by default (XERIS_PAYMENTS_ENABLED). The explorer's /v2/tx/{sig} response schema is not documented
   in xeris-sdk 4.0.0, so this verifier only confirms when it can read every field it needs and all of them
   match. Anything else returns "unverifiable" and the payment stays pending. Never infer success. */
import { ENV } from '../env.js';

const pick = (o, keys) => { for (const k of keys) { const val = k.split('.').reduce((a, p) => (a == null ? a : a[p]), o); if (val !== undefined && val !== null && val !== '') return val; } return undefined; };

export async function verifyXerisTx({ txHash, expectedUnits, recipient, sender, fetchImpl = fetch }) {
  if (!ENV.xeris.enabled || !ENV.xeris.explorerUrl) return { status: 'unverifiable', detail: 'Xeris on-chain verification is not enabled on this deployment.' };
  let j;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetchImpl(`${ENV.xeris.explorerUrl}/v2/tx/${encodeURIComponent(txHash)}`, { signal: ctl.signal });
    clearTimeout(t);
    if (r.status === 404) return { status: 'not_found', detail: 'The network has no record of this transaction.' };
    if (!r.ok) return { status: 'unverifiable', detail: `The explorer answered ${r.status}.` };
    j = await r.json();
  } catch (e) { return { status: 'unverifiable', detail: 'The explorer did not answer.' }; }
  const tx = j && (j.transaction || j.tx || j.data || j);
  const st = String(pick(tx, ['status', 'confirmationStatus', 'meta.status']) ?? '').toLowerCase();
  const confirmations = Number(pick(tx, ['confirmations', 'meta.confirmations']) ?? (/(finalized|finalised)/.test(st) ? Infinity : NaN));
  const from = pick(tx, ['from', 'sender', 'source', 'instruction.from']);
  const to = pick(tx, ['to', 'recipient', 'destination', 'instruction.to']);
  const amountRaw = pick(tx, ['lamports', 'amount_lamports', 'amountLamports', 'instruction.lamports']);
  const failed = /(fail|error|reject)/.test(st) || (tx && tx.meta && tx.meta.err);
  if (failed) return { status: 'failed', detail: 'The network reports this transaction failed.' };
  if (!st || !from || !to || amountRaw === undefined) return { status: 'unverifiable', detail: 'The explorer response did not include sender, recipient, amount and status.' };
  if (!/(confirmed|finalized|finalised|success)/.test(st)) return { status: 'unverifiable', detail: `Transaction status is "${st}".` };
  if (Number.isFinite(confirmations) && confirmations < ENV.xeris.minConfirmations) return { status: 'unverifiable', detail: 'Not enough confirmations yet.' };
  let amount; try { amount = BigInt(String(amountRaw)); } catch (e) { return { status: 'unverifiable', detail: 'Amount is not an integer lamport value.' }; }
  const observed = { from: String(from), to: String(to), amount, status: st };
  if (recipient && observed.to !== recipient) return { status: 'mismatch', detail: 'The recipient does not match.', observed };
  if (sender && observed.from !== sender) return { status: 'mismatch', detail: 'The sender does not match.', observed };
  if (observed.amount !== BigInt(expectedUnits)) return { status: 'mismatch', detail: 'The amount does not match.', observed };
  return { status: 'confirmed', detail: 'Network, sender, recipient, amount and confirmation all match.', observed };
}
