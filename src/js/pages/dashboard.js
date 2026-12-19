import { boot } from '../core/site.js';
import { $, $$, esc, toast, shake, cubeTabs, dustDelete, iconSwap, copyText, swapTo } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { store } from '../core/store.js';
import { chip, CAT } from '../core/ui.js';
import { onWallet, walletState, connect, disconnect, refreshBalance, verifyTx, explorerLink, shortAddr } from '../core/wallet.js';
import { CONFIG } from '../config.js';
import { SAMPLE_BOUNTIES } from '../data.js';
import { holoScene } from '../three/holo.js';

const st = holoScene($('#holo-stage'));

const hostOf = (u) => { try { return u ? new URL(u).host : 'Reported by wallet'; } catch (e) { return String(u); } };

/* ---------- wallet panel: every state from the blueprint ---------- */
const STATE = {
  checking: ['neutral', 'Checking for wallet'], unavailable: ['bad', 'Wallet not found'], disconnected: ['neutral', 'Disconnected'],
  connecting: ['pilot', 'Waiting for approval'], connected: ['live', 'Connected'], 'wrong-network': ['pilot', 'Wrong network'],
};
function walletPanel(s) {
  const [cls, label] = STATE[s.status] || STATE.disconnected;
  let body = '';
  if (s.status === 'unavailable') {
    body = `<p class="muted" style="margin:14px 0">The Xeris Wallet extension was not detected in this browser.</p>
      <a class="btn btn-primary" href="${esc(CONFIG.walletInstallUrl)}" target="_blank" rel="noopener">${icon('external')} Get the Xeris Wallet</a>
      <p class="muted" style="font-size:13px;margin-top:12px">Install it, refresh this page, then connect. Check that the publisher is Xeris Technologies LLC.</p>`;
  } else if (s.status === 'connected' || s.status === 'wrong-network') {
    const bal = s.balance;
    const balTxt = bal.status === 'loading' ? '<span class="skel" style="display:inline-block;width:90px;height:16px;vertical-align:middle"></span>'
      : bal.status === 'ok' ? `<b class="num">${bal.xrs.toLocaleString('en-US', { maximumFractionDigits: 4 })} XRS</b>`
      : `<span class="muted">Unavailable</span>`;
    body = `<div class="state-row"><span>Address</span><span style="display:flex;gap:8px;align-items:center"><span class="addr">${esc(shortAddr(s.address))}</span><button class="like" type="button" id="copy-addr" aria-label="Copy address">${icon('copy')}</button></span></div>
      <div class="state-row"><span>Network</span><span>${s.status === 'wrong-network' ? chip('pilot', 'Switch network in wallet') : esc(hostOf(s.rpcUrl))}</span></div>
      <div class="state-row"><span>XRS balance</span><span>${balTxt}</span></div>
      <div class="state-row"><span>BNTY balance</span><span>${chip('planned', 'Token not created')}</span></div>
      ${bal.status === 'unavailable' && bal.reason ? `<p class="muted" style="font-size:13px;margin:10px 0 0">${esc(bal.reason)}</p>` : ''}
      <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap"><button class="btn sm" type="button" id="w-refresh">${icon('refresh')} Refresh</button><button class="btn sm btn-ghost" type="button" id="w-disc">${icon('power')} Disconnect</button></div>`;
  } else {
    body = `<p class="muted" style="margin:14px 0">${s.status === 'connecting' ? 'Approve the connection in the Xeris Wallet popup.' : 'Connect to see your address, network and balance.'}</p>
      <button class="btn btn-primary" type="button" id="w-conn" ${s.status === 'connecting' || s.status === 'checking' ? 'disabled' : ''}>${icon('wallet')}<span class="swap"><span class="${s.status === 'connecting' ? '' : 'on'}">Connect Xeris Wallet</span><span class="${s.status === 'connecting' ? 'on' : ''}">Connecting…</span></span></button>
      ${s.error ? `<p style="color:var(--bad);font-size:14px;margin:12px 0 0">${esc(s.error)}</p>` : ''}`;
  }
  $('#wallet-panel').innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px"><h3>Wallet</h3>${chip(cls, label)}</div>${body}`;
  $('#w-conn')?.addEventListener('click', async (e) => { try { await connect(); toast('Wallet connected.', 'ok'); } catch (err) { shake(e.currentTarget); } });
  $('#w-disc')?.addEventListener('click', async () => { await disconnect(); toast('Wallet disconnected.', 'info'); });
  $('#w-refresh')?.addEventListener('click', (e) => { iconSwap(e.currentTarget, 'refresh'); refreshBalance(); });
  $('#copy-addr')?.addEventListener('click', (e) => copyText(s.address, e.currentTarget));
}

function profile(s) {
  const d = store.all();
  $('#hp-addr').textContent = s.address ? shortAddr(s.address) : 'Not connected';
  $('#hp-status').textContent = s.status === 'connected' ? 'Contributor' : 'Guest';
  $('#hp-claims').textContent = d.claims.length; $('#hp-subs').textContent = d.submissions.length; $('#hp-saved').textContent = d.saved.length;
}

/* holo profile card: foil follows the pointer */
const hp = $('#holo-profile');
hp.addEventListener('pointermove', (e) => { const r = hp.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; hp.style.setProperty('--hx', `${x * 100}%`); hp.style.setProperty('--hy', `${y * 100}%`); });

/* ---------- panels ---------- */
const empty = (t, href, cta) => `<div class="empty">${esc(t)}${href ? `<br><a class="more" href="${href}" style="margin-top:14px">${cta}<span class="arr">${icon('arrow')}${icon('arrow')}</span></a>` : ''}</div>`;
function overview(s) {
  const d = store.all();
  $('#p-overview').innerHTML = `<h3 style="margin-bottom:16px">Overview</h3>
    <div class="kv" style="grid-template-columns:repeat(4,minmax(0,1fr))"><div><small>Saved</small><b>${d.saved.length}</b></div><div><small>Claims</small><b>${d.claims.length}</b></div><div><small>Submitted</small><b>${d.submissions.length}</b></div><div><small>Drafts</small><b>${d.drafts.length}</b></div></div>
    <div class="d-sec"><h4>Your drafts</h4>${d.drafts.length ? d.drafts.map((x) => item(x.id, x.title, `${x.reward} ${x.asset} · ${x.status}`, 'drafts')).join('') : empty('No saved listings yet.', './post.html', 'Post a bounty')}</div>
    <p class="muted" style="font-size:13px;margin:18px 0 0">During the pilot, this dashboard keeps your records on this device only. ${s.status === 'connected' ? '' : 'Connect your wallet to tag new records with your address.'}</p>`;
  bindDelete('#p-overview');
}
function item(id, title, sub, list) {
  return `<div class="ditem" data-id="${esc(id)}" data-list="${list}"><div class="grow"><b>${esc(title)}</b><small>${esc(sub)}</small></div><button class="icon-btn" type="button" aria-label="Delete ${esc(title)}">${icon('trash')}</button></div>`;
}
function bindDelete(scope) {
  $$(`${scope} .ditem button.icon-btn`).forEach((b) => b.addEventListener('click', async () => {
    const row = b.closest('.ditem');
    await dustDelete(row);
    if (row.dataset.list === 'saved') store.toggleSaved(row.dataset.id); else store.remove(row.dataset.list, row.dataset.id);
    toast('Removed from this device.', 'info', 2000); renderAll();
  }));
}
function saved() {
  const ids = store.all().saved, l = SAMPLE_BOUNTIES.filter((b) => ids.includes(b.id));
  $('#p-saved').innerHTML = `<h3 style="margin-bottom:16px">Saved bounties</h3>${l.length ? l.map((b) => item(b.id, b.title, `${CAT[b.category].name} · ${b.reward} ${b.asset} · sample`, 'saved')).join('') : empty('Save bounties from the board to keep them here.', './bounties.html', 'Browse bounties')}`;
  bindDelete('#p-saved');
}
function work() {
  const d = store.all();
  $('#p-work').innerHTML = `<h3 style="margin-bottom:16px">Claims & submissions</h3>
    <div class="d-sec" style="margin-top:0"><h4>Claims</h4>${d.claims.length ? d.claims.map((c) => item(c.id, c.title, `Claimed ${new Date(c.createdAt).toLocaleDateString()} with ${shortAddr(c.address)}`, 'claims')).join('') : empty('No claims yet.', './bounties.html', 'Find a bounty')}</div>
    <div class="d-sec"><h4>Submissions</h4>${d.submissions.length ? d.submissions.map((x) => item(x.id, x.title, `Submitted ${new Date(x.createdAt).toLocaleDateString()} · waiting for sponsor review`, 'submissions')).join('') : empty('Nothing submitted yet.')}</div>`;
  bindDelete('#p-work');
}
const PAY = { confirmed: ['live', 'Confirmed on network'], 'not-found': ['bad', 'Not found'], unverifiable: ['pilot', 'Unverified'], invalid: ['bad', 'Invalid'], pending: ['pilot', 'Checking…'] };
function payments() {
  const d = store.all();
  $('#p-pay').innerHTML = `<h3 style="margin-bottom:8px">Payment references</h3>
    <p class="muted" style="font-size:14px">Record the transaction signature a sponsor sends you. It shows as confirmed only after the network returns a record for it.</p>
    <form id="pay-form" class="grid" novalidate style="margin:16px 0 22px">
      <div class="field" id="pf"><label for="sig">Transaction signature</label><div class="input"><input id="sig" placeholder="Paste the signature" autocomplete="off" spellcheck="false"></div><span class="err">That does not look like a transaction signature.</span></div>
      <button class="btn btn-primary" type="submit" style="justify-self:start">${icon('check')}<span class="swap"><span class="on">Record and verify</span><span>Checking network…</span></span></button>
    </form>
    ${d.payments.length ? d.payments.map((p) => { const [c, l] = PAY[p.status] || PAY.unverifiable; const link = explorerLink(p.sig);
      return `<div class="ditem" data-id="${esc(p.id)}" data-list="payments"><div class="grow"><b class="mono" style="font-size:14px">${esc(p.sig.slice(0, 10))}…${esc(p.sig.slice(-8))}</b><small>${esc(p.detail || '')}</small></div>${chip(c, l)}${link && p.status === 'confirmed' ? `<a class="icon-btn" href="${esc(link)}" target="_blank" rel="noopener" aria-label="Open in explorer">${icon('external')}</a>` : ''}<button class="icon-btn" type="button" aria-label="Delete reference">${icon('trash')}</button></div>`; }).join('') : empty('No payment references recorded.')}`;
  bindDelete('#p-pay');
  $('#pay-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sig = $('#sig').value.trim(), btn = e.currentTarget.querySelector('button'), sw = btn.querySelector('.swap');
    if (!sig) { $('#pf').classList.add('invalid'); shake($('#pf')); return; }
    swapTo(sw, 1); btn.disabled = true;
    const r = await verifyTx(sig);
    swapTo(sw, 0); btn.disabled = false;
    if (r.status === 'invalid') { $('#pf').classList.add('invalid'); shake($('#pf')); toast(r.detail, 'bad'); return; }
    store.add('payments', { sig, status: r.status, detail: r.detail });
    toast(r.status === 'confirmed' ? 'Payment confirmed on the network.' : `Recorded as ${PAY[r.status][1].toLowerCase()}. ${r.detail}`, r.status === 'confirmed' ? 'ok' : 'info', 5000);
    renderAll();
  });
}

let last = walletState();
function renderAll() { overview(last); saved(); work(); payments(); profile(last); }
onWallet((s) => { last = s; walletPanel(s); profile(s); overview(s); st && st.setWallet(s); });
renderAll();
cubeTabs($('#tabs'), $$('#panels .panel'));
boot();
