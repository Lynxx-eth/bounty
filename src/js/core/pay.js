/* One-click Xeris payments from the user's own wallet, plus automatic confirmation.
   Flow: the wallet signs the exact transfer -> BOUNTY's server checks it (sender, recipient, exact amount,
   signature), records it and only then submits it to the Xeris network -> the server watches the network
   and marks it funded or paid on an exact, confirmed match. If recording fails, nothing was sent. */
import { get, post } from './api.js';
import { session } from './session.js';
import { signXrsTransfer } from './wallet.js';

export function xerisReady() {
  const c = session().config || {};
  return !!c.xerisPayments;
}

/* ask the wallet to sign `units` base units of XRS to `to`; returns { signature, signedTransaction, from } */
export async function payWithWallet({ to, units, expectFrom = null }) {
  const cfg = session().config || {};
  if (!cfg.xerisPayments) throw new Error('Xeris wallet payments are not enabled on this deployment.');
  return signXrsTransfer({
    to, lamports: BigInt(units), expectFrom, otherNetworkHosts: cfg.xerisOtherNetworkHosts || [],
    blockhashFn: async () => (await get('/xeris/blockhash')).blockhash,
  });
}

export const walletCancelled = (e) => /reject|denied|cancel|closed|expired/i.test(String(e && e.message));

/* keep re-checking a pending Xeris payment until it confirms (or we give up for now) */
export function watchPayment(ref, { every = 15000, tries = 24, onDone } = {}) {
  let n = 0, stopped = false;
  const tick = async () => {
    if (stopped) return;
    n++;
    try {
      const r = await post(`/payments/${encodeURIComponent(ref)}/recheck`);
      if (!['funding_pending', 'payout_pending'].includes(r.payment.status) || !r.payment.txHash) { onDone && onDone(r.payment); return; }
    } catch (e) { if (e.status === 409 || e.status === 404) return; }
    if (n < tries) setTimeout(tick, every);
  };
  setTimeout(tick, 5000);
  return () => { stopped = true; };
}
