/* Unsigned native XRS transfer, byte-for-byte what the official Xeris Wallet 1.2.1 builds itself
   (lib/transaction.mjs buildNativeTransfer). The wallet decodes it, shows the sender, recipient and exact
   amount in its own approval window, and returns { signature, signedTransaction }. Nothing is sent until
   BOUNTY's server has checked the signed transfer and submits it. */
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function b58decode(str) {
  let n = 0n;
  for (const c of str) { const i = B58.indexOf(c); if (i < 0) throw new Error('Invalid address.'); n = n * 58n + BigInt(i); }
  const out = [];
  while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of str) { if (c === '1') out.unshift(0); else break; }
  return Uint8Array.from(out);
}

const concat = (...parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const u64 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
const str = (v) => { const b = new TextEncoder().encode(v); return concat(u64(b.length), b); };
const compact = (n) => (n < 128 ? Uint8Array.of(n) : Uint8Array.of(128 | (n & 127), n >> 7));
const toB64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };

export function buildTransferTx({ from, to, lamports, blockhash }) {
  if (!/^[0-9a-f]{64}$/.test(blockhash)) throw new Error('The network returned an invalid blockhash. Try again.');
  if (from === to) throw new Error('The sender and recipient are the same address.');
  const amount = BigInt(lamports);
  if (amount <= 0n) throw new Error('Invalid amount.');
  const signer = b58decode(from);
  if (signer.length !== 32) throw new Error('Invalid sender address.');
  if (b58decode(to).length !== 32) throw new Error('Invalid recipient address.');
  const data = concat(Uint8Array.of(11, 0, 0, 0), str(from), str(to), u64(amount));
  const hash = Uint8Array.from(blockhash.match(/../g), (h) => parseInt(h, 16));
  const wire = concat(Uint8Array.of(1), new Uint8Array(64), Uint8Array.of(1, 0, 1, 2), signer, new Uint8Array(32), hash,
    Uint8Array.of(1, 1, 0), compact(data.length), data);
  return toB64(wire);
}
