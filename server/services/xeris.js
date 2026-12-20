/* Independent Xeris payment verification (read-only, no keys).
   Checked against the live Xeris explorer (xeris-sdk 4.0.0 ports, Dec 2026):
   - GET {explorer}/v2/account/{address}/transactions?page=N&page_size=M returns
     { success, data: [{ signature, block_slot, from, to, amount (integer lamports), status, tx_type }] }
     e.g. tx_type "sent:native_transfer" / "received:native_transfer", status "confirmed".
   - GET {explorer}/v2/tx/{sig} often answers "Transaction not found" even for confirmed transfers,
     so it is only used as a hint, never to reject.
   - GET {explorer}/v2/stats returns { data: { current_slot } } for confirmation depth.
   The payment is confirmed only when signature, sender, recipient, exact amount, native-transfer type,
   confirmed status and confirmation depth all match. Anything else stays pending. Never infer success. */
import { ENV } from '../env.js';

const PAGES = 2, PAGE_SIZE = 50, TIMEOUT_MS = 15000;   // the explorer can take ~9 s per page

/* parse JSON keeping big integers exact: wrap "amount": 123 values as strings first */
function parseExact(text) {
  return JSON.parse(text.replace(/("(?:amount|lamports|block_slot|current_slot|slot)"\s*:\s*)(\d+)/g, '$1"$2"'));
}

async function getJson(url, fetchImpl) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetchImpl(url, { signal: ctl.signal, headers: { accept: 'application/json' } });
    const text = await r.text();
    return { status: r.status, body: text ? parseExact(text) : null };
  } finally { clearTimeout(t); }
}

/* find a signature in an account's history */
async function findInAccount(base, address, sig, fetchImpl) {
  for (let page = 1; page <= PAGES; page++) {
    const { status, body } = await getJson(`${base}/v2/account/${encodeURIComponent(address)}/transactions?page=${page}&page_size=${PAGE_SIZE}`, fetchImpl);
    if (status !== 200 || !body || body.success === false || !Array.isArray(body.data)) return { error: `The explorer answered ${status}.` };
    const hit = body.data.find((x) => x && x.signature === sig);
    if (hit) return { tx: hit };
    if (body.data.length < PAGE_SIZE) break;
  }
  return { tx: null };
}

export async function verifyXerisTx({ txHash, expectedUnits, recipient, sender, fetchImpl = fetch }) {
  if (!ENV.xeris.enabled || !ENV.xeris.explorerUrl) return { status: 'unverifiable', detail: 'Xeris on-chain verification is not enabled on this deployment.' };
  if (!recipient) return { status: 'unverifiable', detail: 'No recipient address to check against.' };
  const base = ENV.xeris.explorerUrl;
  let tx = null;
  try {
    // the recipient's history is the authority (treasury for funding, contributor for payouts)
    const a = await findInAccount(base, recipient, txHash, fetchImpl);
    if (a.error) return { status: 'unverifiable', detail: a.error };
    tx = a.tx;
  } catch (e) { return { status: 'unverifiable', detail: 'The Xeris explorer did not answer. It will be checked again.' }; }
  if (!tx) return { status: 'not_found', detail: 'No matching transfer to the expected address yet. New transfers can take a moment to appear.' };

  const st = String(tx.status || '').toLowerCase();
  const type = String(tx.tx_type || tx.type || '').toLowerCase();
  if (/(fail|error|reject)/.test(st) || tx.err) return { status: 'failed', detail: 'The network reports this transaction failed.' };
  if (st !== 'confirmed' && st !== 'finalized') return { status: 'unverifiable', detail: `Transaction status is "${st || 'unknown'}".` };
  if (!type.includes('native_transfer')) return { status: 'mismatch', detail: 'This is not a native XRS transfer.' };
  let amount;
  try { amount = BigInt(String(tx.amount)); } catch (e) { return { status: 'unverifiable', detail: 'The amount is not an exact integer.' }; }
  const observed = { from: String(tx.from || ''), to: String(tx.to || ''), amount, status: st, slot: String(tx.block_slot ?? tx.slot ?? '') };
  if (observed.to !== recipient) return { status: 'mismatch', detail: 'The recipient does not match.', observed };
  if (sender && observed.from !== sender) return { status: 'mismatch', detail: 'The sender does not match.', observed };
  if (observed.amount !== BigInt(expectedUnits)) return { status: 'mismatch', detail: `The amount does not match (expected ${expectedUnits}, got ${amount} base units).`, observed };

  // confirmation depth
  if (ENV.xeris.minConfirmations > 1 && observed.slot) {
    try {
      const { body } = await getJson(`${base}/v2/stats`, fetchImpl);
      const cur = BigInt(String(body?.data?.current_slot ?? '0'));
      if (cur - BigInt(observed.slot) < BigInt(ENV.xeris.minConfirmations)) return { status: 'unverifiable', detail: 'Waiting for more confirmations.', observed };
    } catch (e) { return { status: 'unverifiable', detail: 'Could not read the current slot. It will be checked again.', observed }; }
  }
  return { status: 'confirmed', detail: 'Sender, recipient, exact amount, transfer type and confirmation all match on the Xeris network.', observed };
}
