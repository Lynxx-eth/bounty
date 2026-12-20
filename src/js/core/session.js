/* Session: who is signed in, site config, sign-in (Xeris Wallet signature or demo account),
   step-up confirmation for sensitive actions, and the nav account menu + notification bell. */
import { get, post, ApiError } from './api.js';
import { walletState, connect, signMessage, shortAddr } from './wallet.js';
import { $, $$, esc, toast, swapTo, shake } from './fx.js';
import { icon } from './icons.js';
import { CONFIG } from '../config.js';

const listeners = new Set();
const S = { status: 'loading', user: null, config: null, stepUpFresh: false, error: null };
const emit = () => listeners.forEach((fn) => { try { fn({ ...S }); } catch (e) { console.error(e); } });

export function onSession(fn) { listeners.add(fn); if (S.status !== 'loading') fn({ ...S }); return () => listeners.delete(fn); }
export const session = () => ({ ...S });
let loading = null;

export function loadSession() {
  if (!loading) {
    loading = Promise.all([get('/me'), get('/config')]).then(([me, cfg]) => {
      Object.assign(S, { status: me.user ? 'user' : 'guest', user: me.user, config: cfg, stepUpFresh: me.stepUpFresh, error: null });
    }).catch((e) => {
      Object.assign(S, { status: 'offline', user: null, config: null, error: e.message });
    }).then(() => { emit(); return { ...S }; });
  }
  return loading;
}
export async function reloadSession() { loading = null; return loadSession(); }
export const ready = () => loadSession();

/* ---------- sign in ---------- */
export async function signInWithWallet() {
  let w = walletState();
  if (w.status === 'unavailable') throw new Error('The Xeris Wallet was not found in this browser.');
  if (w.status !== 'connected' && w.status !== 'wrong-network') { await connect(); w = walletState(); }
  if (!w.address) throw new Error('The wallet did not share an address.');
  const n = await post('/auth/nonce', { wallet: w.address });
  const signature = await signMessage(n.message);
  await post('/auth/verify', { wallet: w.address, nonce: n.nonce, signature });
  await reloadSession();
  return S.user;
}
export async function signInDemo(account) {
  await post('/auth/demo', { account });
  await reloadSession();
  return S.user;
}
export async function signOut() {
  await post('/auth/logout').catch(() => {});
  await reloadSession();
}

/* sensitive actions: re-confirm with a fresh wallet signature (demo accounts confirm with a click) */
export async function stepUp() {
  if (!S.user) throw new Error('Sign in first.');
  if (S.user.isDemo) { await post('/auth/step-up', { demo: true }); return; }
  const n = await post('/auth/nonce', { wallet: S.user.wallet, purpose: 'step_up' });
  const signature = await signMessage(n.message);
  await post('/auth/step-up', { nonce: n.nonce, signature });
}
export async function withStepUp(fn) {
  try { return await fn(); } catch (e) {
    if (!(e instanceof ApiError) || e.code !== 'step_up_required') throw e;
    const okay = await confirmModal({ title: 'Confirm with your wallet', body: 'This is a sensitive action. Your Xeris Wallet will ask you to sign a message. It does not authorise any transaction.', cta: 'Sign to confirm', icon: 'lock' });
    if (!okay) throw new Error('Cancelled.');
    await stepUp();
    return fn();
  }
}

/* require a signed-in user, opening the sign-in modal if needed */
export async function requireSignIn(reason = 'Sign in to continue.') {
  await loadSession();
  if (S.user) return S.user;
  return signInModal(reason);
}

/* ---------- modals ---------- */
function modalShell(inner, { wide = false } = {}) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal${wide ? ' wide' : ''}" role="dialog" aria-modal="true">${inner}<button class="x" type="button" aria-label="Close">${icon('close')}</button></div>`;
  document.body.appendChild(bg);
  const lenis = window.__bntyLenis; lenis && lenis.stop();
  const last = document.activeElement;
  requestAnimationFrame(() => bg.classList.add('open'));
  const close = () => { bg.classList.remove('open'); lenis && lenis.start(); setTimeout(() => bg.remove(), 350); last && last.focus && last.focus(); };
  bg.addEventListener('click', (e) => { if (e.target === bg) bg.__cancel(); });
  bg.querySelector('.x').addEventListener('click', () => bg.__cancel());
  const onKey = (e) => { if (e.key === 'Escape') { bg.__cancel(); } };
  document.addEventListener('keydown', onKey);
  bg.__close = () => { document.removeEventListener('keydown', onKey); close(); };
  bg.__cancel = () => bg.__close();
  setTimeout(() => { const f = bg.querySelector('button.btn, input, textarea, select'); f && f.focus(); }, 60);
  return bg;
}

export function confirmModal({ title, body, cta = 'Confirm', icon: ic = 'info', danger = false, input = null }) {
  return new Promise((resolve) => {
    const bg = modalShell(`<div class="m-ic${danger ? ' danger' : ''}">${icon(ic)}</div><h3>${esc(title)}</h3><p class="muted">${esc(body)}</p>
      ${input ? `<div class="field" style="margin-top:14px"><label for="m-in">${esc(input.label)}</label><div class="input"><textarea id="m-in" placeholder="${esc(input.placeholder || '')}" style="min-height:90px"></textarea></div><span class="err">${esc(input.error || 'Required')}</span></div>` : ''}
      <div class="m-actions"><button class="btn btn-ghost" type="button" data-no>Cancel</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-yes>${esc(cta)}</button></div>`);
    bg.__cancel = () => { bg.__close(); resolve(false); };
    bg.querySelector('[data-no]').onclick = () => bg.__cancel();
    bg.querySelector('[data-yes]').onclick = () => {
      if (input) {
        const v = bg.querySelector('#m-in').value.trim();
        if (v.length < (input.min || 1)) { const f = bg.querySelector('.field'); f.classList.add('invalid'); shake(f); return; }
        bg.__close(); resolve(v); return;
      }
      bg.__close(); resolve(true);
    };
  });
}

const DEMO_LABEL = { sponsor: ['Sponsor', 'Posts, funds and reviews bounties', 'coin'], contributor: ['Contributor', 'Applies, submits work, earns', 'target'], contributor2: ['Contributor 2', 'Researcher with a private report', 'shield'], admin: ['Admin', 'Moderation, finance, audit', 'lock'], admin2: ['Admin 2', 'Second admin for separate approvals', 'users'] };

export function signInModal(reason = '') {
  return new Promise((resolve) => {
    const cfg = S.config || {};
    const w = walletState();
    const demo = cfg.demo ? `<div class="m-sep"><span>or try a demo account</span></div>
      <p class="muted" style="font-size:13px;margin:0 0 10px">Demo accounts use test data and test payments. Nothing has real value.</p>
      <div class="demo-grid">${(cfg.demoAccounts || []).map((a) => { const [t, d, ic] = DEMO_LABEL[a] || [a, '', 'user']; return `<button class="demo-acct" type="button" data-demo="${a}">${icon(ic)}<span><b>${esc(t)}</b><small>${esc(d)}</small></span></button>`; }).join('')}</div>` : '';
    const bg = modalShell(`<div class="m-ic">${icon('wallet')}</div><h3>Sign in to BOUNTY</h3>
      <p class="muted">${esc(reason || 'Sign in with your Xeris Wallet. You sign a message that proves you own the address. It is not a transaction and costs nothing.')}</p>
      <button class="btn btn-primary lg" type="button" data-wallet style="width:100%;margin-top:8px">${icon('wallet')}<span class="swap"><span class="on">${w.status === 'unavailable' ? 'Get the Xeris Wallet' : 'Sign in with Xeris Wallet'}</span><span>Check your wallet…</span></span></button>
      <p class="m-err" role="alert"></p>
      ${demo}
      <p class="muted" style="font-size:12px;margin:16px 0 0;text-align:center">${icon('shield')} BOUNTY never asks for your seed phrase or private key.</p>`);
    bg.__cancel = () => { bg.__close(); resolve(null); };
    const err = bg.querySelector('.m-err');
    const btn = bg.querySelector('[data-wallet]');
    btn.onclick = async () => {
      if (walletState().status === 'unavailable') { window.open(CONFIG.walletInstallUrl, '_blank', 'noopener'); return; }
      swapTo(btn.querySelector('.swap'), 1); btn.disabled = true; err.textContent = '';
      try { const u = await signInWithWallet(); bg.__close(); toast(`Signed in as ${u.name}.`, 'ok'); resolve(u); }
      catch (e) { swapTo(btn.querySelector('.swap'), 0); btn.disabled = false; err.textContent = /reject|denied|cancel/i.test(e.message) ? 'The request was cancelled in the wallet.' : e.message; shake(btn); }
    };
    $$('[data-demo]', bg).forEach((b) => { b.onclick = async () => {
      b.classList.add('busy'); err.textContent = '';
      try { const u = await signInDemo(b.dataset.demo); bg.__close(); toast(`Signed in as ${u.name} (demo).`, 'ok'); resolve(u); }
      catch (e) { b.classList.remove('busy'); err.textContent = e.message; shake(b); }
    }; });
  });
}

export function formModal(inner, { wide = true } = {}) { return modalShell(inner, { wide }); }

/* ---------- nav: account button, menu, bell, preview banner ---------- */
export function initAccountUI() {
  const btn = $('[data-account-btn]'), menu = $('.acct-menu'), bell = $('[data-bell]'), panel = $('.notif-panel'), bar = $('.preview-bar');
  if (!btn) return;
  const setMenu = (open) => { menu.hidden = !open; btn.setAttribute('aria-expanded', open); };
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (S.status === 'offline') { toast(S.error || 'The marketplace server is unavailable.', 'bad'); return; }
    if (!S.user) { swapTo(btn.querySelector('.swap'), 1); await signInModal(); if (!S.user) swapTo(btn.querySelector('.swap'), 0); return; }
    setMenu(menu.hidden);
  });
  document.addEventListener('click', (e) => { if (!menu.contains(e.target)) setMenu(false); if (panel && !panel.contains(e.target) && !bell.contains(e.target)) { panel.hidden = true; bell.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { setMenu(false); if (panel) panel.hidden = true; } });

  onSession((s) => {
    const sw = btn.querySelector('.swap');
    $$('[data-admin-only]').forEach((el) => { el.hidden = !(s.user && s.user.role === 'admin'); });
    if (s.user) {
      sw.children[2].textContent = s.user.name.length > 16 ? `${s.user.name.slice(0, 15)}…` : s.user.name;
      swapTo(sw, 2); btn.classList.remove('btn-primary'); btn.setAttribute('aria-label', `Account: ${s.user.name}`);
      menu.innerHTML = `<div class="who"><b>${esc(s.user.name)}</b><small class="mono">${esc(shortAddr(s.user.wallet))}${s.user.isDemo ? ' · demo' : ''}${s.user.role === 'admin' ? ' · admin' : ''}</small></div>
        <a role="menuitem" href="./dashboard.html">${icon('grid')}Dashboard</a>
        <a role="menuitem" href="./post.html">${icon('plus')}Post a bounty</a>
        <a role="menuitem" href="./report.html">${icon('shield')}Security reports</a>
        ${s.user.role === 'admin' ? `<a role="menuitem" href="./admin.html">${icon('lock')}Admin console</a>` : ''}
        <button role="menuitem" type="button" data-signout>${icon('logout')}Sign out</button>`;
      menu.querySelector('[data-signout]').onclick = async () => { await signOut(); toast('Signed out.', 'info'); setMenu(false); if (/dashboard|admin|report/.test(location.pathname)) location.reload(); };
      bell.hidden = false; refreshBell();
    } else {
      swapTo(sw, 0); btn.classList.add('btn-primary'); btn.setAttribute('aria-label', 'Sign in'); bell.hidden = true; setMenu(false);
    }
    if (bar && s.config) {
      const notes = [];
      if (s.config.demo) notes.push('<b>Preview mode</b> · demo accounts and test payments, no real value');
      if (!s.config.persistent) notes.push('data on this preview may reset');
      bar.innerHTML = notes.length ? `${icon('info')}<span>${notes.join(' · ')}</span>` : '';
      bar.hidden = !notes.length;
      document.body.classList.toggle('has-preview-bar', !!notes.length);
    }
  });

  bell?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const open = panel.hidden; panel.hidden = !open; bell.setAttribute('aria-expanded', open);
    if (open) await renderPanel();
  });
  document.addEventListener('bnty:slow', () => toast('Waking up the marketplace server. The first request can take a few seconds.', 'info', 5000));
  setInterval(() => { if (S.user && !document.hidden) refreshBell(); }, 60000);
}

async function refreshBell() {
  const bell = $('[data-bell]'); if (!bell || !S.user) return;
  try {
    const n = await get('/me/notifications');
    const b = bell.querySelector('.badge'); b.textContent = n.unread > 9 ? '9+' : n.unread; b.hidden = !n.unread;
    bell.__items = n.items;
  } catch (e) { /* ignore */ }
}
async function renderPanel() {
  const panel = $('.notif-panel');
  panel.innerHTML = '<div class="np-head"><b>Notifications</b></div><div class="skel" style="height:60px;margin:12px"></div>';
  await refreshBell();
  const items = $('[data-bell]').__items || [];
  panel.innerHTML = `<div class="np-head"><b>Notifications</b>${items.some((i) => !i.read_at) ? '<button type="button" data-readall>Mark all read</button>' : ''}</div>
    ${items.length ? items.map((n) => `<a class="np-item${n.read_at ? '' : ' unread'}" href="${esc(n.link || './dashboard.html')}" data-id="${n.id}"><b>${esc(n.title)}</b>${n.body ? `<small>${esc(n.body)}</small>` : ''}<time>${new Date(n.created_at).toLocaleString()}</time></a>`).join('') : '<p class="muted" style="padding:18px;margin:0">Nothing yet. Updates on your bounties, work and payments appear here.</p>'}`;
  panel.querySelector('[data-readall]')?.addEventListener('click', async () => { await post('/me/notifications/read', { ids: 'all' }); renderPanel(); });
  $$('.np-item', panel).forEach((a) => a.addEventListener('click', () => { post('/me/notifications/read', { ids: [Number(a.dataset.id)] }).catch(() => {}); }));
}
