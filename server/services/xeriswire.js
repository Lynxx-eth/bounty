/* Xeris native XRS transfers on the wire, matched byte-for-byte to the official Xeris Wallet 1.2.1
   (lib/transaction.mjs buildNativeTransfer):
     [1 signature count][64-byte signature][header 1,0,1][2 accounts][signer 32][program 32 zero bytes]
     [blockhash 32][1 instruction][program index 1][0 accounts][data length][data]
     (the xeris-sdk form with one account, index 0, is also accepted when decoding)
     data = u32 LE 11 | u64 LE len + from (utf8) | u64 LE len + to (utf8) | u64 LE lamports
   The wallet only signs (signTransaction -> { signature, signedTransaction }); it does not submit.
   BOUNTY checks the signed transfer here (sender, recipient, exact amount, valid signature) before it is
   recorded and submitted to the node's POST /submit { tx_base64 }. No key ever reaches the server. */
import nacl from 'tweetnacl';
import bs58 from 'bs58';
import { ENV } from '../env.js';

const HEAD = Buffer.from([1, 0, 1, 2]);
const ZERO32 = Buffer.alloc(32);

function compactLen(buf, at) {
  let value = 0;
  for (let i = 0; i < 3; i++) {
    const b = buf[at + i]; if (b === undefined) throw new Error('Truncated transaction.');
    value |= (b & 127) << (7 * i);
    if (!(b & 128)) return { value, size: i + 1 };
  }
  throw new Error('Invalid length.');
}

/* decode a signed native transfer; throws on anything that is not exactly that */
export function decodeSignedTransfer(base64) {
  if (typeof base64 !== 'string' || base64.length > 8192 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw new Error('Not a signed transaction.');
  const w = Buffer.from(base64, 'base64');
  if (w.length < 1 + 64 + 4 + 96 + 3 || w[0] !== 1) throw new Error('Not a single-signer transaction.');
  const signature = w.subarray(1, 65), message = w.subarray(65);
  let at = 65;
  if (!w.subarray(at, at + 4).equals(HEAD)) throw new Error('Unexpected transaction header.'); at += 4;
  const signer = w.subarray(at, at + 32); at += 32;
  if (!w.subarray(at, at + 32).equals(ZERO32)) throw new Error('Not the Xeris native program.'); at += 32;
  const blockhash = w.subarray(at, at + 32).toString('hex'); at += 32;
  if (w[at] !== 1 || w[at + 1] !== 1) throw new Error('Unexpected instruction layout.'); at += 2;
  if (w[at] === 0) at += 1;                                  // wallet form: no accounts
  else if (w[at] === 1 && w[at + 1] === 0) at += 2;          // sdk form: the signer, index 0
  else throw new Error('Unexpected instruction accounts.');
  const len = compactLen(w, at); at += len.size;
  const data = w.subarray(at, at + len.value); at += len.value;
  if (at !== w.length || data.length !== len.value) throw new Error('Unexpected transaction bytes.');
  let d = 0;
  if (data.readUInt32LE(d) !== 11) throw new Error('Not a native XRS transfer.'); d += 4;
  const str = () => { const n = Number(data.readBigUInt64LE(d)); d += 8; if (n > 64) throw new Error('Bad address.'); const s = data.subarray(d, d + n).toString('utf8'); d += n; return s; };
  const from = str(), to = str();
  const lamports = data.readBigUInt64LE(d); d += 8;
  if (d !== data.length) throw new Error('Unexpected transfer data.');
  const signerB58 = bs58.encode(signer);
  if (signerB58 !== from) throw new Error('The signer is not the sender.');
  const validSig = nacl.sign.detached.verify(message, signature, signer);
  return { from, to, lamports, blockhash, signature: bs58.encode(signature), validSig, base64 };
}

/* the unsigned transfer the wallet is asked to sign (same bytes the wallet builds itself) */
export function buildUnsignedTransfer({ from, to, lamports, blockhash }) {
  if (!/^[0-9a-f]{64}$/.test(blockhash)) throw new Error('Invalid blockhash.');
  const u64 = (v) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v)); return b; };
  const s = (v) => { const b = Buffer.from(v, 'utf8'); return Buffer.concat([u64(b.length), b]); };
  const data = Buffer.concat([Buffer.from([11, 0, 0, 0]), s(from), s(to), u64(lamports)]);
  const compact = (n) => (n < 128 ? Buffer.from([n]) : Buffer.from([128 | (n & 127), n >> 7]));
  return Buffer.concat([Buffer.from([1]), Buffer.alloc(64), HEAD, Buffer.from(bs58.decode(from)), ZERO32,
    Buffer.from(blockhash, 'hex'), Buffer.from([1, 1, 0]), compact(data.length), data]).toString('base64');
}

/* the node that accepts submissions; the official wallet submits to https://mainnetrpc.xerisweb.com */
export function rpcUrl() {
  if (ENV.xeris.rpcUrl) return ENV.xeris.rpcUrl;
  try { if (new URL(ENV.xeris.explorerUrl).hostname === 'explorer-api.xerisweb.com') return 'https://mainnetrpc.xerisweb.com'; } catch (e) { /* none */ }
  return ENV.xeris.explorerUrl;
}

/* submit a checked, signed transfer. Returns { ok, duplicate, detail } and never throws on a node answer. */
export async function submitSigned(base64, expectedSig, fetchImpl = fetch) {
  // the node is sometimes slow to accept connections: one retry when it did not answer at all
  const first = await submitOnce(base64, expectedSig, fetchImpl);
  return first.unknown ? submitOnce(base64, expectedSig, fetchImpl) : first;
}
async function submitOnce(base64, expectedSig, fetchImpl) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetchImpl(`${rpcUrl()}/submit`, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ tx_base64: base64 }) });
    let j = null; try { j = JSON.parse(await r.text()); } catch (e) { j = null; }
    const err = j && (j.error?.message || j.error || (j.success === false && (j.message || 'rejected')) || (j.status === 'rejected' && (j.reason || 'rejected')));
    if (err && /already (processed|in mempool)/i.test(String(err))) return { ok: true, duplicate: true, detail: String(err) };
    if (!r.ok || err) return { ok: false, detail: String(err || `The node answered ${r.status}.`).slice(0, 160) };
    if (j && j.signature && j.signature !== expectedSig) return { ok: false, detail: 'The node returned a different signature.' };
    return { ok: true, detail: 'Submitted to the Xeris network.' };
  } catch (e) {
    return { ok: false, unknown: true, detail: 'The Xeris network did not answer. It may still have been received; it will be checked.' };
  } finally { clearTimeout(t); }
}

/* latest blockhash as 64 lowercase hex characters (the wallet's format) */
export async function latestBlockhash(fetchImpl = fetch, url = rpcUrl()) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetchImpl(url, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestBlockhash', params: [] }) });
    const bh = (await r.json())?.result?.value?.blockhash;
    if (typeof bh !== 'string') throw new Error('no blockhash');
    if (/^[0-9a-fA-F]{64}$/.test(bh)) return bh.toLowerCase();
    const raw = bs58.decode(bh); if (raw.length !== 32) throw new Error('bad blockhash');
    return Buffer.from(raw).toString('hex');
  } finally { clearTimeout(t); }
}
