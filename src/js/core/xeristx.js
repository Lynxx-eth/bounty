/* Xeris native XRS transfer, built exactly like xeris-sdk 4.0.0 (XerisDApp.transferXrs):
   bincode instruction = u32 LE variant (NativeTransfer = 11) + string(from) + string(to) + u64 LE lamports,
   strings as u64 LE length + UTF-8 bytes. Wrapped in a legacy transaction with the all-zero program id,
   the wallet as fee payer and sole signer. The wallet signs and submits; no keys ever touch this site. */
import { Buffer } from 'buffer';

const NATIVE_TRANSFER = 11;
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return b; };
const str = (s) => { const bytes = Buffer.from(String(s), 'utf8'); return Buffer.concat([u64(bytes.length), bytes]); };

export function encodeNativeTransfer(from, to, lamports) {
  const n = BigInt(lamports);
  if (n <= 0n || n >= 2n ** 64n) throw new Error('Invalid amount.');
  return Buffer.concat([u32(NATIVE_TRANSFER), str(from), str(to), u64(n)]);
}

/* blockhash from the node may be hex or base58 */
export async function normaliseBlockhash(raw) {
  const { PublicKey } = await import('@solana/web3.js');
  if (/^[0-9a-f]{64}$/i.test(raw)) return new PublicKey(Buffer.from(raw, 'hex')).toBase58();
  return new PublicKey(raw).toBase58();
}

export async function buildTransferTx({ from, to, lamports, blockhash }) {
  const { Transaction, TransactionInstruction, PublicKey } = await import('@solana/web3.js');
  const payer = new PublicKey(from);
  new PublicKey(to);   // throws on an invalid recipient address
  const ix = new TransactionInstruction({ keys: [{ pubkey: payer, isSigner: true, isWritable: true }], programId: new PublicKey(Buffer.alloc(32)), data: encodeNativeTransfer(from, to, lamports) });
  const tx = new Transaction();
  tx.recentBlockhash = await normaliseBlockhash(blockhash);
  tx.feePayer = payer;
  tx.add(ix);
  return tx;
}
