/* The automatic Xeris check: only an exact, confirmed native transfer to the expected address counts. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ENV } from '../server/env.js';
import { verifyXerisTx } from '../server/services/xeris.js';

const TREASURY = 'H2sWyZLijxGxvoGya9LxMuc8jwSgSRxQChqNAjXwZ6Cg';
const PAYER = '8evPjjozSHNcoGRcv7zzxwan9sf3ubJ8q9CFzms6AK97';
const SIG = '39m3EqqVhVkdzye3Gz7NjtirBEuZN3HnAEhne5xhBAofEjTjbEmefJSLh5AZdbJHexV7g6Gobw2xB7jZK3iXu2D7';
const BIG = '123456789012345678';   // beyond Number precision: must stay exact

const explorer = (txs, { status = 200, slot = '1000' } = {}) => async (url) => ({
  status,
  text: async () => url.includes('/v2/stats')
    ? `{"success":true,"data":{"current_slot":${slot}}}`
    : `{"success":true,"data":[${txs.map((t) => `{"signature":"${t.signature}","block_slot":${t.slot ?? 990},"from":"${t.from}","to":"${t.to}","amount":${t.amount},"status":"${t.status ?? 'confirmed'}","tx_type":"${t.type ?? 'received:native_transfer'}"}`).join(',')}]}`,
});
const tx = (o = {}) => ({ signature: SIG, from: PAYER, to: TREASURY, amount: BIG, ...o });
const run = (txs, o = {}, opts) => verifyXerisTx({ txHash: SIG, expectedUnits: BigInt(BIG), recipient: TREASURY, sender: PAYER, fetchImpl: explorer(txs, opts), ...o });

test('xeris: exact confirmed transfers pass; anything else stays unpaid', async () => {
  const saved = { ...ENV.xeris };
  Object.assign(ENV.xeris, { enabled: true, explorerUrl: 'http://explorer.test', minConfirmations: 1 });
  try {
    const ok = await run([tx()]);
    assert.equal(ok.status, 'confirmed');
    assert.equal(ok.observed.amount, BigInt(BIG));
    assert.equal((await run([tx({ amount: '123456789012345679' })])).status, 'mismatch', 'off by one base unit');
    assert.equal((await run([tx({ from: 'Someone11111111111111111111111111111111111' })])).status, 'mismatch', 'wrong sender');
    assert.equal((await run([tx({ to: 'Elsewhere1111111111111111111111111111111111' })])).status, 'mismatch', 'wrong recipient');
    assert.equal((await run([tx({ type: 'sent:attestation' })])).status, 'mismatch', 'not a transfer');
    assert.equal((await run([tx({ status: 'failed' })])).status, 'failed');
    assert.equal((await run([tx({ status: 'processed' })])).status, 'unverifiable', 'not confirmed yet');
    assert.equal((await run([tx({ signature: 'other' })])).status, 'not_found');
    assert.equal((await run([], {}, { status: 503 })).status, 'unverifiable', 'explorer down');
    assert.equal((await run([tx()], { recipient: '' })).status, 'unverifiable');
    ENV.xeris.minConfirmations = 32;
    assert.equal((await run([tx({ slot: 990 })], {}, { slot: '1000' })).status, 'unverifiable', 'too few confirmations');
    assert.equal((await run([tx({ slot: 900 })], {}, { slot: '1000' })).status, 'confirmed');
    ENV.xeris.enabled = false;
    assert.equal((await run([tx()])).status, 'unverifiable', 'disabled deployments never confirm');
  } finally { Object.assign(ENV.xeris, saved); }
});
