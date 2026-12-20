/* Dashboard: wallet panel and holo card, plus the signed-in account from the API:
   applications and submissions, earnings (pending / approved / paid, test kept apart), sponsored bounties,
   payments with receipt confirmation, notifications, profile, and admin-invite acceptance. */
import { boot } from '../core/site.js';
import { $, $$, esc, toast, shake, cubeTabs, iconSwap, copyText, swapTo, confetti } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { get, post, patch } from '../core/api.js';
import { store } from '../core/store.js';
import { chip, pill, money, testChip, when, day, bountyUrl, STATE_LABEL } from '../core/ui.js';
import { loadSession, reloadSession, onSession, requireSignIn, signOut } from '../core/session.js';
import { act, modalForm, field, disputeModal } from '../core/widgets.js';
import { onWallet, walletState, connect, disconnect, refreshBalance, verifyTx, shortAddr } from '../core/wallet.js';
import { CONFIG } from '../config.js';
import { watchPayment } from '../core/pay.js';
import { holoScene } from '../three/holo.js';

const st = holoScene($('#holo-stage'));
const hostOf = (u) => { try { return u ? new URL(u).host : 'Reported by wallet'; } catch (e) { return String(u); } };
let SS = null, D = null, N = null;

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
      <p class="muted" style="font-size:13px;margin-top:12px">Install it, refresh this page, then connect. Check that the publisher is Xeris Technologies LLC.${SS?.config?.demo ? ' You can also try a demo account from the Sign in button.' : ''}</p>`;
  } else if (s.status === 'connected' || s.status === 'wrong-network') {
    const bal = s.balance;
    const balTxt = bal.status === 'loading' ? '<span class="skel" style="display:inline-block;width:90px;height:16px;vertical-align:middle"></span>'
      : bal.status === 'ok' ? `<b class="num">${bal.xrs.toLocaleString('en-US', { maximumFractionDigits: 4 })} XRS</b>` : '<span class="muted">Unavailable</span>';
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

/* holo profile card: foil follows the pointer */
const hp = $('#holo-profile');
hp.addEventListener('pointermove', (e) => { const r = hp.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; hp.style.setProperty('--hx', `${x * 100}%`); hp.style.setProperty('--hy', `${y * 100}%`); });

/* ---------- account data ---------- */
const PANELS = ['#p-overview', '#p-work', '#p-sponsor', '#p-pay', '#p-inbox', '#p-profile'];
const empty = (t, href, cta) => `<div class="empty" style="padding:34px 16px">${esc(t)}${href ? `<br><a class="more" href="${href}" style="margin-top:14px">${cta}<span class="arr">${icon('arrow')}${icon('arrow')}</span></a>` : ''}</div>`;
const link = (ref, title) => `<a href="${bountyUrl(ref)}" style="color:inherit">${esc(title)}</a>`;

function gate() {
  const g = `<div class="gate"><div class="m-ic">${icon('wallet')}</div><h3>Sign in to see your dashboard</h3><p class="muted">Sign in with your Xeris Wallet. You sign a message that proves you own the address. It is not a transaction and costs nothing.</p><button class="btn btn-primary" type="button" data-signin>${icon('wallet')} Sign in</button></div>`;
  PANELS.forEach((id) => { $(id).innerHTML = g; });
  $$('[data-signin]').forEach((b) => { b.onclick = () => requireSignIn(); });
  $('#hp-status').textContent = 'Guest'; $('#hp-addr').textContent = 'Not signed in';
  ['#hp-claims', '#hp-subs', '#hp-saved'].forEach((id) => { $(id).textContent = '0'; });
  const tb = $$('#tabs button')[4]; tb.querySelector('.n')?.remove();
}

async function load() {
  SS = await loadSession();
  if (!SS.user) {
    if (SS.status === 'offline') PANELS.forEach((id) => { $(id).innerHTML = empty(SS.error || 'The marketplace server is not reachable.'); });
    else gate();
    return;
  }
  try {
    [D, N] = await Promise.all([get('/me/dashboard'), get('/me/notifications')]);
    render();
  } catch (e) { $('#p-overview').innerHTML = empty(e.message); }
}

function render() {
  const u = SS.user, c = D.contributor, s = D.sponsor;
  $('#hp-status').textContent = u.role === 'admin' ? 'Admin' : u.isDemo ? 'Demo account' : 'Member';
  $('#hp-addr').textContent = `${u.name} · ${shortAddr(u.wallet)}`;
  $('#hp-claims').textContent = c.applications.filter((a) => a.status === 'accepted').length;
  $('#hp-subs').textContent = c.applications.filter((a) => a.lastSubmission === 'approved').length;
  $('#hp-saved').textContent = s.bounties.filter((b) => b.iAmSponsor).length;
  overview(); work(); sponsor(); payments(); inbox(); profile();
  const tb = $$('#tabs button')[4]; tb.querySelector('.n')?.remove();
  if (N.unread) tb.insertAdjacentHTML('beforeend', `<span class="n">${N.unread}</span>`);
}

function earningsTiles(list) {
  if (!list.length) return '<p class="muted">No earnings yet. Approved work creates a payout; it shows as paid once verified.</p>';
  return list.map((e) => `<div style="margin-bottom:12px"><div class="b-meta" style="margin-bottom:8px"><b>${esc(e.currency)}</b>${e.test ? testChip() : '<span class="chip live">Real</span>'}</div>
    <div class="stats"><div class="stat"><small>Pending review</small><b>${money(e.pending)}</b></div><div class="stat warn"><small>Approved, unpaid</small><b>${money(e.approved)}</b></div><div class="stat"><small>Paid (verified)</small><b>${money(e.paid)}</b></div></div></div>`).join('');
}

function overview() {
  const c = D.contributor, s = D.sponsor;
  const toReview = s.bounties.reduce((n, b) => n + (b.toReview || 0) + (b.pendingApps || 0), 0);
  const openReports = s.bounties.reduce((n, b) => n + (b.openReports || 0), 0);
  $('#p-overview').innerHTML = `<div class="adm-head"><h3>Hello, ${esc(SS.user.name)}</h3><div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm" href="./bounties.html">${icon('search')} Find work</a><a class="btn sm btn-primary" href="./post.html">${icon('plus')} Post a bounty</a></div></div>
    ${D.adminInvite ? `<div class="notice info" style="margin-bottom:16px">${icon('lock')}<p><b>You have been invited to become an administrator.</b> Accepting requires a fresh wallet signature. Admin actions are logged.<br><button class="btn sm btn-primary" type="button" id="accept-invite" style="margin-top:10px">Accept invitation</button></p></div>` : ''}
    ${SS.user.isDemo ? `<div class="notice" style="margin-bottom:16px">${icon('info')}<p><b>Demo account.</b> Data and payments here are test data with no real value${SS.config?.persistent ? '' : ', and this preview may reset'}.</p></div>` : ''}
    <div class="stats" style="margin-bottom:22px"><div class="stat"><small>Active work</small><b>${c.applications.filter((a) => a.status === 'accepted').length}</b></div><div class="stat"><small>Applications pending</small><b>${c.applications.filter((a) => a.status === 'pending').length}</b></div>
      <div class="stat ${toReview ? 'warn' : ''}"><small>Waiting on you</small><b>${toReview}</b></div><div class="stat ${openReports ? 'warn' : ''}"><small>Open reports</small><b>${openReports}</b></div></div>
    <div class="d-sec" style="margin-top:0"><h4>Earnings</h4>${earningsTiles(c.earnings)}</div>
    ${D.disputes.length ? `<div class="d-sec"><h4>Disputes</h4>${D.disputes.map((d) => `<div class="rowcard"><div class="top"><div class="who">${icon('flag')}<b>${link(d.bounty.ref, d.bounty.title)}</b></div>${pill(d.status === 'open' ? 'disputed' : 'resolved')}</div><div class="meta"><span class="mono-s">${esc(d.ref)}</span><span>${when(d.createdAt)}</span>${d.outcome ? `<span>Outcome: ${esc(d.outcome.replace(/_/g, ' '))}</span>` : ''}</div>${d.resolution ? `<div class="note">${esc(d.resolution)}</div>` : ''}</div>`).join('')}</div>` : ''}`;
  const ai = $('#accept-invite');
  if (ai) ai.onclick = async () => { if (await act(ai, () => post('/me/admin-invite/accept'), 'You are now an administrator.')) { confetti(); await reloadSession(); load(); } };
}

function work() {
  const c = D.contributor;
  const saved = store.all().saved.filter((r) => /^[a-z]+_[A-Za-z0-9]+$/.test(r)).slice(0, 12);
  $('#p-work').innerHTML = `<h3 style="margin-bottom:16px">My work</h3>
    <div class="d-sec" style="margin-top:0"><h4>Applications and claims</h4>${c.applications.length ? c.applications.map((a) => `<div class="rowcard"><div class="top"><div class="who"><b>${link(a.bounty.ref, a.bounty.title)}</b>${a.bounty.isTest ? testChip() : ''}</div>${pill(a.status)}</div>
      <div class="meta"><span>${money(a.bounty.reward)}</span><span>Bounty ${esc(STATE_LABEL[a.bounty.status] || a.bounty.status)}</span>${a.lastSubmission ? `<span>Latest submission v${a.lastVersion}: ${esc(STATE_LABEL[a.lastSubmission] || a.lastSubmission)}</span>` : ''}<span>${day(a.createdAt)}</span></div>
      ${a.decisionNote ? `<div class="note ${a.status === 'rejected' ? 'bad' : ''}">${esc(a.decisionNote)}</div>` : ''}
      ${a.status === 'accepted' && (!a.lastSubmission || a.lastSubmission === 'revision_requested') ? `<div class="acts"><a class="btn sm btn-primary" href="${bountyUrl(a.bounty.ref)}">${icon('send')} ${a.lastSubmission ? 'Submit revision' : 'Submit work'}</a></div>` : ''}</div>`).join('') : empty('You have not applied to anything yet.', './bounties.html', 'Browse bounties')}</div>
    <div class="d-sec"><h4>Security reports</h4>${c.reports.length ? c.reports.map((r) => `<a class="rowcard" href="./report.html?id=${encodeURIComponent(r.ref)}" style="color:inherit;text-decoration:none"><div class="top"><div class="who">${icon('bug')}<b>${esc(r.title)}</b></div>${pill(r.status)}</div><div class="meta"><span>${esc(r.bounty_title)}</span><span class="mono-s">${esc(r.ref)}</span><span>${day(r.created_at)}</span></div></a>`).join('') : '<p class="muted">No reports. Security programs accept private reports from researchers.</p>'}</div>
    <div class="d-sec"><h4>Saved on this device</h4><div id="saved-list">${saved.length ? '<div class="loading-line"></div>' : '<p class="muted">Tap the heart on a bounty card to save it here.</p>'}</div></div>`;
  if (saved.length) Promise.all(saved.map((r) => get(`/bounties/${encodeURIComponent(r)}`).then((x) => x.bounty).catch(() => null))).then((list) => {
    const l = list.filter(Boolean);
    $('#saved-list').innerHTML = l.length ? l.map((b) => `<div class="ditem"><div class="grow"><b>${link(b.ref, b.title)}</b><small>${money(b.perPosition.reward)} · ${esc(STATE_LABEL[b.status])}</small></div><button class="icon-btn" type="button" data-unsave="${esc(b.ref)}" aria-label="Remove ${esc(b.title)} from saved">${icon('trash')}</button></div>`).join('') : '<p class="muted">Saved bounties are no longer available.</p>';
    $$('[data-unsave]').forEach((b) => { b.onclick = () => { store.toggleSaved(b.dataset.unsave); b.closest('.ditem').remove(); toast('Removed from saved.', 'info', 2000); }; });
  });
}

function sponsor() {
  const s = D.sponsor;
  $('#p-sponsor').innerHTML = `<div class="adm-head"><h3>Sponsoring</h3><a class="btn sm btn-primary" href="./post.html">${icon('plus')} New bounty</a></div>
    ${s.spending.length ? `<div class="d-sec" style="margin-top:0"><h4>Funds</h4>${s.spending.map((x) => `<div style="margin-bottom:12px"><div class="b-meta" style="margin-bottom:8px"><b>${esc(x.currency)}</b>${x.test ? testChip() : '<span class="chip live">Real</span>'}</div><div class="stats"><div class="stat"><small>Funded</small><b>${money(x.gross)}</b></div><div class="stat"><small>Fees</small><b>${money(x.fees)}</b></div><div class="stat"><small>Paid out</small><b>${money(x.payouts)}</b></div><div class="stat ${Number(x.owed.display) ? 'warn' : ''}"><small>Owed</small><b>${money(x.owed)}</b></div><div class="stat"><small>Remaining</small><b>${money(x.balance)}</b></div></div></div>`).join('')}</div>` : ''}
    <div class="d-sec" ${s.spending.length ? '' : 'style="margin-top:0"'}><h4>Your bounties</h4>${s.bounties.length ? s.bounties.map((b) => `<div class="rowcard"><div class="top"><div class="who"><b>${link(b.ref, b.title)}</b>${b.isTest ? testChip() : ''}${b.security ? '<span class="chip sec">Security</span>' : ''}${b.iAmSponsor ? '' : '<span class="chip neutral">Reviewer</span>'}</div>${pill(b.status)}</div>
      <div class="meta"><span>${money(b.total.gross)} total</span><span>Funding ${esc(STATE_LABEL[b.fundingStatus] || b.fundingStatus)}</span><span>Due ${day(b.deadline)}</span></div>
      <div class="acts">${b.status === 'draft' && b.iAmSponsor ? `<a class="btn sm" href="./post.html?edit=${encodeURIComponent(b.ref)}">${icon('pen')} Edit</a><a class="btn sm btn-primary" href="${bountyUrl(b.ref)}">${icon('check')} Confirm and fund</a>` : b.status === 'awaiting_funding' ? `<a class="btn sm btn-primary" href="${bountyUrl(b.ref)}">${icon('coin')} ${b.fundingStatus === 'funded' ? 'Publish' : b.fundingStatus === 'funding_pending' ? 'Funding pending' : 'Fund'}</a>` : `<a class="btn sm" href="${bountyUrl(b.ref)}">${icon('grid')} Manage</a>`}
      ${b.pendingApps ? `<span class="chip pilot">${b.pendingApps} application${b.pendingApps === 1 ? '' : 's'}</span>` : ''}${b.toReview ? `<span class="chip pilot">${b.toReview} to review</span>` : ''}${b.openReports ? `<span class="chip pilot">${b.openReports} open report${b.openReports === 1 ? '' : 's'}</span>` : ''}</div></div>`).join('') : empty('You are not sponsoring anything yet.', './post.html', 'Post your first bounty')}</div>`;
}

function payRow(p, { recipient }) {
  const canConfirm = recipient && p.status === 'payout_pending' && p.txHash && p.method !== 'test';
  const chain = p.method === 'xeris' && p.txHash && ['funding_pending', 'payout_pending'].includes(p.status);
  return `<div class="rowcard"><div class="top"><div class="who">${icon(p.kind === 'funding' ? 'wallet' : p.kind === 'refund' ? 'refresh' : 'coin')}<b>${esc(p.kind[0].toUpperCase() + p.kind.slice(1))} · ${money(p.expected)}</b></div>${pill(p.status)}</div>
    <div class="meta"><span>${link(p.bounty.ref, p.bounty.title)}</span>${p.recipientName ? `<span>to ${esc(p.recipientName)}</span>` : ''}<span class="mono-s">${esc(p.ref)}</span><span>${when(p.createdAt)}</span></div>
    <span class="label-line ${p.isTest ? 'test' : ''}">${esc(p.label)}</span>${p.txHash ? `<span class="mono-s">tx ${esc(p.txHash)}</span>` : ''}${chain ? '<span class="chip live">Checking the Xeris network automatically</span>' : ''}
    ${recipient && p.status === 'payout_pending' ? `<div class="acts">${canConfirm ? `<button class="btn sm btn-primary" type="button" data-confirm="${esc(p.ref)}">${icon('check')} Confirm receipt</button>` : ''}<button class="btn sm btn-ghost" type="button" data-dispute="${esc(p.ref)}" data-b="${esc(p.bounty.ref)}">${icon('flag')} Dispute</button></div>` : ''}</div>`;
}

function payments() {
  const c = D.contributor, s = D.sponsor;
  $('#p-pay').innerHTML = `<h3 style="margin-bottom:8px">Payments</h3>
    <p class="muted" style="font-size:14px">A payment shows as paid only after it is verified. Test payments are labelled and never count as real earnings.</p>
    <div class="d-sec" style="margin-top:14px"><h4>Paid to you</h4>${c.payments.length ? c.payments.map((p) => payRow(p, { recipient: true })).join('') : '<p class="muted">No payouts yet.</p>'}</div>
    ${s.payments.length ? `<div class="d-sec"><h4>Your bounties' ledger</h4>${s.payments.map((p) => payRow(p, { recipient: false })).join('')}</div>` : ''}
    <div class="d-sec"><h4>Look up a transaction on Xeris</h4><p class="muted" style="font-size:13.5px">This lookup is informational only and does not change any payment status.</p>
      <form id="pay-form" class="grid" novalidate style="margin:10px 0 0">
        <div class="field" id="pf"><label for="sig">Transaction signature</label><div class="input"><input id="sig" placeholder="Paste the signature" autocomplete="off" spellcheck="false"></div><span class="err">That does not look like a transaction signature.</span></div>
        <button class="btn" type="submit" style="justify-self:start">${icon('search')}<span class="swap"><span class="on">Check network</span><span>Checking…</span></span></button>
        <p class="muted" id="sig-out" style="font-size:14px;margin:0" aria-live="polite"></p>
      </form></div>`;
  $$('[data-confirm]', $('#p-pay')).forEach((b) => { b.onclick = async () => {
    const d = await modalForm({ title: 'Confirm receipt', ic: 'check', cta: 'Confirm', intro: 'Check your wallet and enter the exact amount you received. A mismatch is flagged for an administrator.',
      fields: field('actualAmount', 'Amount received', { req: true, ph: 'e.g. 90' }), submit: (x) => post(`/payments/${encodeURIComponent(b.dataset.confirm)}/confirm-receipt`, x) });
    if (d) { toast('Receipt recorded.', 'ok'); load(); }
  }; });
  /* pending Xeris transfers confirm on their own: poll the server's network check a few times */
  const watched = payments.watched || (payments.watched = new Set());
  [...c.payments, ...s.payments].filter((p) => p.method === 'xeris' && p.txHash && ['funding_pending', 'payout_pending'].includes(p.status) && !watched.has(p.ref)).slice(0, 3)
    .forEach((p) => { watched.add(p.ref); watchPayment(p.ref, { tries: 6, onDone: (np) => { watched.delete(p.ref); toast(np.status === 'paid' || np.status === 'funded' ? 'A Xeris payment was confirmed on the network.' : `A payment is now ${np.status}.`, np.status === 'failed' ? 'bad' : 'ok', 6000); load(); } }); });
  $$('[data-dispute]', $('#p-pay')).forEach((b) => { b.onclick = async () => { if (await disputeModal({ bounty: b.dataset.b, payment: b.dataset.dispute })) load(); }; });
  $('#pay-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sig = $('#sig').value.trim(), btn = e.currentTarget.querySelector('button'), sw = btn.querySelector('.swap');
    if (!sig) { $('#pf').classList.add('invalid'); shake($('#pf')); return; }
    swapTo(sw, 1); btn.disabled = true;
    const r = await verifyTx(sig);
    swapTo(sw, 0); btn.disabled = false;
    if (r.status === 'invalid') { $('#pf').classList.add('invalid'); shake($('#pf')); } else $('#pf').classList.remove('invalid');
    $('#sig-out').textContent = `${{ confirmed: 'Found on the network.', 'not-found': 'Not found.', unverifiable: 'Could not verify.', invalid: 'Invalid.' }[r.status] || ''} ${r.detail || ''}`;
  });
}

function inbox() {
  $('#p-inbox').innerHTML = `<div class="adm-head"><h3>Inbox</h3>${N.unread ? `<button class="btn sm" type="button" id="read-all">${icon('check')} Mark all read</button>` : ''}</div>
    ${N.items.length ? N.items.map((n) => `<a class="ditem" href="${esc(/^\.\/[a-z]+\.html/.test(n.link || '') ? n.link : '#')}" data-nid="${n.id}" style="color:inherit;text-decoration:none;${n.read_at ? 'opacity:.6' : ''}"><div class="grow"><b>${esc(n.title)}</b><small>${esc(n.body || '')}${n.body ? ' · ' : ''}${when(n.created_at)}</small></div>${n.read_at ? '' : '<span class="chip live">New</span>'}</a>`).join('') : empty('No notifications yet.')}`;
  const ra = $('#read-all');
  if (ra) ra.onclick = async () => { if (await act(ra, () => post('/me/notifications/read', { ids: 'all' }))) { N = await get('/me/notifications'); render(); } };
  $$('[data-nid]', $('#p-inbox')).forEach((a) => a.addEventListener('click', () => { post('/me/notifications/read', { ids: [Number(a.dataset.nid)] }).catch(() => {}); }));
}

function profile() {
  const u = SS.user;
  $('#p-profile').innerHTML = `<h3 style="margin-bottom:16px">Profile</h3>
    <div class="kv" style="margin-bottom:18px"><div><small>Wallet</small><b class="mono-s">${esc(u.wallet)}</b></div><div><small>Role</small><b>${esc(u.role)}${u.isDemo ? ' · demo' : ''}</b></div><div><small>Member since</small><b>${day(u.createdAt)}</b></div><div><small>Status</small><b>${esc(u.status)}</b></div></div>
    <form class="inline-form" id="prof" novalidate>
      ${field('name', 'Display name', { req: true, value: u.name || '', attrs: 'maxlength="40"' })}
      ${field('bio', 'Bio', { area: true, value: u.bio || '', ph: 'What you work on', attrs: 'maxlength="400"' })}
      ${field('skills', 'Skills (comma separated)', { value: (u.skills || []).join(', '), ph: 'e.g. Rust, QA, Design' })}
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" type="submit">${icon('check')} Save profile</button><button class="btn btn-ghost" type="button" id="so">${icon('logout')} Sign out</button></div>
    </form>
    <p class="muted" style="font-size:13px;margin-top:16px">Your wallet address is your identity. A wallet never becomes an administrator automatically; admin access is granted by invitation and every admin action is logged.</p>`;
  const f = $('#prof');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const body = { name: f.elements.name.value.trim(), bio: f.elements.bio.value.trim(), skills: f.elements.skills.value.split(',').map((x) => x.trim()).filter(Boolean) };
    if (await act($('button[type="submit"]', f), () => patch('/me', body), 'Profile saved.')) { await reloadSession(); load(); }
  };
  $('#so').onclick = async () => { await signOut(); toast('Signed out.', 'info'); };
}

/* ---------- init ---------- */
onWallet((s) => { walletPanel(s); st && st.setWallet(s); });
const tabs = cubeTabs($('#tabs'), $$('#panels .panel'));
const TAB = { overview: 0, work: 1, sponsor: 2, payments: 3, earnings: 0, inbox: 4, profile: 5 };
const h = location.hash.slice(1);
if (TAB[h]) setTimeout(() => tabs.go(TAB[h]), 500);
let who;
onSession((x) => { const id = x.user?.id || null; if (who !== undefined && id !== who) load(); who = id; });
load();
boot();
