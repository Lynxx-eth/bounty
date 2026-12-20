/* Xeris Wallet connection.
   Follows the official xeris-sdk XerisDApp flow: the Xeris Wallet injects window.xeris,
   connect() opens the wallet's approval popup, and signing always happens inside the wallet.
   This site never asks for, reads or stores a seed phrase or private key. */
import { CONFIG } from '../config.js';

const DEFAULT_RPC_PORT = '56001';      // from xeris-sdk
const DEFAULT_EXPLORER_PORT = '50008'; // from xeris-sdk
const REMEMBER = 'bnty-wallet-trusted';

const listeners = new Set();
const state = {
  status: 'checking',   // checking | unavailable | disconnected | connecting | connected | wrong-network | error
  address: null,
  rpcUrl: null,
  explorerUrl: null,
  balance: { status: 'idle', xrs: null, reason: '' }, // idle | loading | ok | unavailable
  error: '',
};
let provider = null;

function emit() { listeners.forEach((fn) => { try { fn({ ...state, balance: { ...state.balance } }); } catch (e) { console.error(e); } }); }
function set(patch) { Object.assign(state, patch); emit(); }

export function onWallet(fn) { listeners.add(fn); fn({ ...state, balance: { ...state.balance } }); return () => listeners.delete(fn); }
export function walletState() { return { ...state }; }

/* Only the Xeris Wallet. A generic Solana wallet is not accepted, to avoid signing on the wrong chain. */
function detect() {
  if (typeof window === 'undefined') return null;
  if (window.xeris) return window.xeris;
  if (window.solana && window.solana.isXeris) return window.solana;
  return null;
}
function waitForProvider(ms = 2500) {
  return new Promise((resolve) => {
    const p = detect();
    if (p) return resolve(p);
    const t0 = Date.now();
    const iv = setInterval(() => {
      const q = detect();
      if (q || Date.now() - t0 > ms) { clearInterval(iv); resolve(q); }
    }, 120);
  });
}

export const shortAddr = (a) => (a ? `${a.slice(0, 4)}…${a.slice(-4)}` : '');

function deriveExplorer(rpc) {
  if (!rpc) return null;
  return rpc.includes(`:${DEFAULT_RPC_PORT}`) ? rpc.replace(`:${DEFAULT_RPC_PORT}`, `:${DEFAULT_EXPLORER_PORT}`) : rpc;
}
function blockedByMixedContent(url) { return location.protocol === 'https:' && /^http:\/\//i.test(url || ''); }

async function afterConnect(result) {
  const address = result && result.publicKey ? result.publicKey.toString() : null;
  if (!address) throw new Error('The wallet did not return an address.');
  let rpcUrl = null;
  if (provider.getRpcUrl) { try { rpcUrl = await provider.getRpcUrl(); } catch (e) { rpcUrl = null; } }
  const exp = CONFIG.network.expectedRpcIncludes;
  const wrong = !!(exp && rpcUrl && !rpcUrl.includes(exp));
  try { localStorage.setItem(REMEMBER, '1'); } catch (e) { /* ignore */ }
  set({ status: wrong ? 'wrong-network' : 'connected', address, rpcUrl, explorerUrl: deriveExplorer(rpcUrl), error: '' });
  bindEvents();
  refreshBalance();
}

let bound = false;
function bindEvents() {
  if (bound || !provider || !provider.on) return;
  bound = true;
  provider.on('disconnect', () => set({ status: 'disconnected', address: null, balance: { status: 'idle', xrs: null, reason: '' } }));
  provider.on('accountChanged', (pk) => {
    if (!pk) { set({ status: 'disconnected', address: null }); return; }
    set({ address: pk.toString() });
    refreshBalance();
  });
}

export async function initWallet() {
  provider = await waitForProvider();
  if (!provider) { set({ status: 'unavailable' }); return; }
  set({ status: 'disconnected' });
  let remembered = false;
  try { remembered = localStorage.getItem(REMEMBER) === '1'; } catch (e) { /* ignore */ }
  if (remembered) {
    try { await afterConnect(await provider.connect({ onlyIfTrusted: true })); } catch (e) { set({ status: 'disconnected' }); }
  }
}

export async function connect() {
  if (!provider) provider = await waitForProvider(1500);
  if (!provider) { set({ status: 'unavailable' }); throw new Error('Xeris Wallet not found'); }
  set({ status: 'connecting', error: '' });
  try {
    await afterConnect(await provider.connect({ onlyIfTrusted: false }));
  } catch (e) {
    const msg = /reject|denied|cancel/i.test(String(e && e.message)) ? 'Connection was cancelled in the wallet.' : (e && e.message) || 'Connection failed.';
    set({ status: 'disconnected', error: msg });
    throw e;
  }
}

export async function disconnect() {
  try { if (provider && provider.disconnect) await provider.disconnect(); } catch (e) { /* ignore */ }
  try { localStorage.removeItem(REMEMBER); } catch (e) { /* ignore */ }
  set({ status: 'disconnected', address: null, rpcUrl: null, explorerUrl: null, balance: { status: 'idle', xrs: null, reason: '' } });
}

/* XRS balance through the wallet's own network endpoint (JSON-RPC getBalance, lamports). */
export async function refreshBalance() {
  if (!state.address) return;
  const url = state.explorerUrl;
  if (!url) { set({ balance: { status: 'unavailable', xrs: null, reason: 'The wallet did not report a network endpoint.' } }); return; }
  if (blockedByMixedContent(url)) { set({ balance: { status: 'unavailable', xrs: null, reason: 'The network endpoint is not served over HTTPS, so the browser blocks it on this page. Your balance is shown inside the wallet.' } }); return; }
  set({ balance: { status: 'loading', xrs: null, reason: '' } });
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [state.address] }) });
    const j = await r.json();
    if (j.error) throw new Error(JSON.stringify(j.error));
    const lamports = Number(j.result && j.result.value);
    if (!Number.isFinite(lamports)) throw new Error('Unexpected response');
    set({ balance: { status: 'ok', xrs: lamports / CONFIG.network.lamportsPerXrs, reason: '' } });
  } catch (e) {
    set({ balance: { status: 'unavailable', xrs: null, reason: 'The network did not answer the balance request.' } });
  }
}

/* Check a payment reference (transaction signature) against the network.
   Returns { status: 'confirmed' | 'not-found' | 'unverifiable', detail } and never assumes success. */
export async function verifyTx(signature) {
  const sig = String(signature || '').trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,100}$|^[0-9a-f]{64}$/i.test(sig)) return { status: 'invalid', detail: 'That does not look like a transaction signature.' };
  const url = state.explorerUrl;
  if (!url) return { status: 'unverifiable', detail: 'Connect the Xeris Wallet so the site can use its network endpoint.' };
  if (blockedByMixedContent(url)) return { status: 'unverifiable', detail: 'The network endpoint is not served over HTTPS, so it cannot be checked from this page.' };
  try {
    const r = await fetch(`${url.replace(/\/$/, '')}/v2/tx/${encodeURIComponent(sig)}`);
    if (!r.ok) return { status: 'not-found', detail: `The network returned ${r.status}.` };
    const j = await r.json();
    if (!j || j.error || (typeof j === 'object' && Object.keys(j).length === 0)) return { status: 'not-found', detail: 'The network has no record of this signature.' };
    return { status: 'confirmed', detail: 'The network returned a record for this signature.' };
  } catch (e) {
    return { status: 'unverifiable', detail: 'The network did not answer.' };
  }
}

/* Sign a plain-text message inside the Xeris Wallet (xeris-sdk: provider.signMessage(bytes) -> { signature }).
   Used only for sign-in and to confirm sensitive actions. Returns the signature as base58. */
export async function signMessage(text) {
  if (!provider) provider = await waitForProvider(1500);
  if (!provider || !provider.signMessage) throw new Error('This wallet cannot sign messages. Update the Xeris Wallet.');
  if (state.status !== 'connected' && state.status !== 'wrong-network') await connect();
  const out = await provider.signMessage(new TextEncoder().encode(text), 'utf8');
  let sig = out && (out.signature ?? out);
  if (typeof sig === 'string') return /^[1-9A-HJ-NP-Za-km-z]+$/.test(sig) ? sig : b58(Uint8Array.from(atob(sig), (c) => c.charCodeAt(0)));
  if (sig && sig.data) sig = sig.data;
  return b58(Uint8Array.from(sig));
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58(bytes) {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let s = ''; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b === 0) s = '1' + s; else break; }
  return s;
}

export function explorerLink(sig) {
  const t = CONFIG.network.explorerTxUrl;
  return t ? t.replace('{sig}', encodeURIComponent(sig)) : null;
}

/* Sign a native XRS transfer in the connected Xeris Wallet (signTransaction). The wallet shows the
   sender, recipient and exact amount in its own approval window and returns the signed transfer; it does
   not submit it. BOUNTY's server checks it (sender, recipient, exact amount, signature) and submits it, so a
   transfer is never on the network without being recorded. A wallet on the other Xeris network
   (`otherNetworkHosts`) is stopped first. Returns { signature, signedTransaction, from }. */
export async function signXrsTransfer({ to, lamports, expectFrom = null, otherNetworkHosts = [], blockhashFn }) {
  if (!provider) provider = await waitForProvider(1500);
  if (!provider) throw new Error('Xeris Wallet not found. Install it, refresh, and try again.');
  if (!provider.signTransaction) throw new Error('This wallet cannot sign transfers. Update the Xeris Wallet.');
  if (state.status !== 'connected' && state.status !== 'wrong-network') await connect();
  const from = state.address;
  if (!from) throw new Error('Connect your Xeris Wallet first.');
  if (expectFrom && from !== expectFrom) throw new Error(`Your Xeris Wallet is on ${shortAddr(from)}. Switch it to ${shortAddr(expectFrom)} (the account you are signed in with) and try again.`);
  if (otherNetworkHosts.length && provider.getRpcUrl) {
    let host = null; try { host = new URL(await provider.getRpcUrl()).hostname; } catch (e) { host = null; }
    if (host && otherNetworkHosts.includes(host)) throw new Error(`Your Xeris Wallet is on a different network (${host}). Switch it to Mainnet, then try again.`);
  }
  const { buildTransferTx } = await import('./xeristx.js');
  const unsigned = buildTransferTx({ from, to, lamports, blockhash: await blockhashFn() });
  const out = await provider.signTransaction(unsigned);
  const signature = out && out.signature, signedTransaction = out && out.signedTransaction;
  if (typeof signature !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{43,100}$/.test(signature) || typeof signedTransaction !== 'string') throw new Error('The wallet did not return a signed transfer.');
  return { signature, signedTransaction, from };
}
