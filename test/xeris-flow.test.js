/* Wallet-signed XRS funding end to end, with the Xeris node and explorer mocked:
   the server accepts only an exact, validly signed transfer from the sponsor to the treasury, records it,
   submits it, and marks the bounty funded only once the explorer shows it confirmed. A refused or failed
   transfer never counts and the sponsor can fund again. */
import test from 'node:test';
import assert from 'node:assert/strict';
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { ENV } from '../server/env.js';
import { startServer, client, bountyBody } from './helpers.js';
import { buildUnsignedTransfer } from '../server/services/xeriswire.js';

const keypair = () => { const kp = nacl.sign.keyPair(); return { kp, address: bs58.encode(kp.publicKey) }; };
const TREASURY = keypair().address;
const BH = '0646ef9b887983684d0a0d3a5ec07ef2fc08c06725fb844ff2c260839c6e9fd4';

let bhCounter = 0;
function signTransfer(w, to, lamports) {
  const blockhash = (BigInt('0x' + BH) + BigInt(bhCounter++)).toString(16).padStart(64, '0');   // a fresh blockhash per transfer, like the real network
  const wire = Buffer.from(buildUnsignedTransfer({ from: w.address, to, lamports, blockhash }), 'base64');
  const sig = nacl.sign.detached(wire.subarray(65), w.kp.secretKey); wire.set(sig, 1);
  return { signature: bs58.encode(sig), signedTransaction: wire.toString('base64') };
}

/* fake node + explorer */
const chain = { submitted: [], txs: [], rpcAnswer: null, slot: 1000 };
const realFetch = globalThis.fetch;
function fakeFetch(url, opts = {}) {
  const u = String(url);
  const reply = (obj, status = 200) => Promise.resolve(new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } }));
  if (u.startsWith('http://rpc.test')) {
    const body = JSON.parse(opts.body || '{}');
    if (u.endsWith('/submit')) { chain.submitted.push(body.tx_base64); return reply(chain.rpcAnswer || { status: 'ok' }); }
    return reply({ jsonrpc: '2.0', id: 1, result: { value: { blockhash: BH } } });
  }
  if (u.startsWith('http://explorer.test')) {
    if (u.includes('/v2/stats')) return reply({ success: true, data: { current_slot: chain.slot } });
    const addr = decodeURIComponent(/\/v2\/account\/([^/]+)\//.exec(u)[1]);
    return reply({ success: true, data: chain.txs.filter((t) => t.to === addr || t.from === addr) });
  }
  return realFetch(url, opts);
}

async function login(c, w) {
  const n = await c.post('/auth/nonce', { wallet: w.address });
  return c.post('/auth/verify', { wallet: w.address, nonce: n.data.nonce, signature: bs58.encode(nacl.sign.detached(new TextEncoder().encode(n.data.message), w.kp.secretKey)) });
}

test('xeris funding: exact signed transfer is checked, submitted, and funded only once confirmed', async () => {
  const saved = { xeris: { ...ENV.xeris }, treasury: ENV.treasuryWallet };
  Object.assign(ENV.xeris, { enabled: true, explorerUrl: 'http://explorer.test', rpcUrl: 'http://rpc.test', minConfirmations: 1 });
  ENV.treasuryWallet = TREASURY;
  globalThis.fetch = fakeFetch;
  const srv = await startServer({ demo: false });
  try {
    const sponsorW = keypair(), otherW = keypair();
    const sponsor = client(srv.base);
    assert.equal((await login(sponsor, sponsorW)).status, 200);
    const draft = async (amount = '9') => {
      const c = await sponsor.post('/bounties', bountyBody({ amount }));
      assert.equal(c.status, 200, JSON.stringify(c.data));
      const ref = c.data.bounty.ref;
      assert.equal((await sponsor.post(`/bounties/${ref}/confirm-terms`, { acceptFee: true })).status, 200);
      const b = await sponsor.get(`/bounties/${ref}`);
      return { ref, units: BigInt(b.data.bounty.total.gross.units) };
    };
    const fund = (ref, t, key) => sponsor.post(`/bounties/${ref}/fund`, { method: 'xeris', signedTransaction: t.signedTransaction, txHash: t.signature, idempotencyKey: key || `k-${t.signature.slice(0, 30)}` });

    // the blockhash endpoint hands out the wallet's hex format
    const bh = await sponsor.get('/xeris/blockhash');
    assert.equal(bh.data.blockhash, BH);

    const one = await draft();
    assert.equal(one.units, 9000000000n);
    // wrong amount, wrong recipient, someone else's wallet: refused, nothing submitted
    assert.equal((await fund(one.ref, signTransfer(sponsorW, TREASURY, one.units - 1n))).status, 400);
    assert.equal((await fund(one.ref, signTransfer(sponsorW, otherW.address, one.units))).status, 400);
    assert.equal((await fund(one.ref, signTransfer(otherW, TREASURY, one.units))).status, 400);
    const forged = signTransfer(sponsorW, TREASURY, one.units);
    const bad = Buffer.from(forged.signedTransaction, 'base64'); bad[70] ^= 1;   // tamper with the signed message
    assert.equal((await fund(one.ref, { ...forged, signedTransaction: bad.toString('base64') })).status, 400);
    assert.equal(chain.submitted.length, 0, 'nothing may be submitted for a refused transfer');

    // the exact transfer: recorded and submitted, still pending
    const good = signTransfer(sponsorW, TREASURY, one.units);
    const r = await fund(one.ref, good);
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.payment.status, 'funding_pending');
    assert.equal(r.data.payment.submitted, true);
    assert.deepEqual(chain.submitted, [good.signedTransaction]);
    // not on chain yet: stays pending
    let rc = await sponsor.post(`/payments/${r.data.payment.ref}/recheck`);
    assert.equal(rc.data.payment.status, 'funding_pending');
    // confirmed on chain with the exact amount: funded
    chain.txs.push({ signature: good.signature, block_slot: 1001, from: sponsorW.address, to: TREASURY, amount: one.units.toString(), status: 'confirmed', tx_type: 'received:native_transfer' });
    chain.slot = 1010;
    rc = await sponsor.post(`/payments/${r.data.payment.ref}/recheck`);
    assert.equal(rc.data.payment.status, 'funded');
    assert.equal((await sponsor.get(`/bounties/${one.ref}`)).data.bounty.fundingStatus, 'funded');

    // a transfer that fails on chain never counts; the sponsor can fund again
    const two = await draft('7');
    // the first bounty's transfer can never fund a second bounty
    assert.equal((await fund(two.ref, good)).status, 409);
    const t2 = signTransfer(sponsorW, TREASURY, two.units);
    const r2 = await fund(two.ref, t2);
    chain.txs.push({ signature: t2.signature, block_slot: 1011, from: sponsorW.address, to: TREASURY, amount: two.units.toString(), status: 'failed', tx_type: 'received:native_transfer' });
    const rc2 = await sponsor.post(`/payments/${r2.data.payment.ref}/recheck`);
    assert.equal(rc2.data.payment.status, 'failed');
    assert.equal((await sponsor.get(`/bounties/${two.ref}`)).data.bounty.fundingStatus, 'unfunded');

    // the node refuses the transfer outright: nothing moved, the funding is cleared at once
    chain.rpcAnswer = { error: 'Insufficient funds' };
    const t3 = signTransfer(sponsorW, TREASURY, two.units);
    const r3 = await fund(two.ref, t3);
    assert.equal(r3.data.payment.status, 'failed');
    assert.equal((await sponsor.get(`/bounties/${two.ref}`)).data.bounty.fundingStatus, 'unfunded');
    chain.rpcAnswer = null;

    // accepted by the node but never confirmed: expires after the validity window
    const t4 = signTransfer(sponsorW, TREASURY, two.units);
    const r4 = await fund(two.ref, t4);
    assert.equal(r4.data.payment.status, 'funding_pending');
    chain.slot = 5000;
    const rc4 = await sponsor.post(`/payments/${r4.data.payment.ref}/recheck`);
    assert.equal(rc4.data.payment.status, 'failed');
    assert.equal((await sponsor.get(`/bounties/${two.ref}`)).data.bounty.fundingStatus, 'unfunded');
  } finally {
    globalThis.fetch = realFetch;
    Object.assign(ENV.xeris, saved.xeris); ENV.treasuryWallet = saved.treasury;
    await srv.close();
  }
});
