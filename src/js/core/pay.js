/* One-click Xeris payments from the user's own wallet, plus automatic confirmation.
   Flow: wallet signs and sends -> the signature is recorded -> the server checks the Xeris network
   (sender, recipient, exact amount, confirmed) and moves the payment forward on an exact match only. */
import { get, post } from './api.js';
import { session } from './session.js';
import { sendXrs } from './wallet.js';

const KEY = 'bnty-pending-tx';
const readPending = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
const writePending = (o) => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* storage blocked */ } };

/* a sent-but-unrecorded transaction, so a dropped connection never loses a real payment */
export const pendingTx = (slot) => readPending()[slot] || null;
export const clearPendingTx = (slot) => { const o = readPending(); delete o[slot]; writePending(o); };

export function xerisReady() {
  const c = session().config || {};
  return !!c.xerisPayments;
}

/* send `units` base units of XRS to `to` from the connected wallet; remembers the signature under `slot` */
export async function payWithWallet({ slot, to, units, expectFrom = null }) {
  const cfg = session().config || {};
  if (!cfg.xerisPayments) throw new Error('Xeris wallet payments are not enabled on this deployment.');
  const r = await sendXrs({
    to, lamports: BigInt(units), expectFrom, otherNetworkHosts: cfg.xerisOtherNetworkHosts || [],
    blockhashFn: async () => (await get('/xeris/blockhash')).blockhash,
  });
  const o = readPending(); o[slot] = { ...r, to, units: String(units), at: Date.now() }; writePending(o);
  return r;
}

/* keep re-checking a pending Xeris payment until it confirms (or we give up for now) */
export function watchPayment(ref, { every = 15000, tries = 16, onDone } = {}) {
  let n = 0, stopped = false;
  const tick = async () => {
    if (stopped) return;
    n++;
    try {
      const r = await post(`/payments/${encodeURIComponent(ref)}/recheck`);
      if (!['funding_pending', 'payout_pending'].includes(r.payment.status)) { onDone && onDone(r.payment); return; }
    } catch (e) { if (e.status === 409 || e.status === 404) return; }
    if (n < tries) setTimeout(tick, every);
  };
  setTimeout(tick, 3000);
  return () => { stopped = true; };
}
