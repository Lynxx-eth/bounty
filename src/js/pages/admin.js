/* Admin console. The server checks the admin role on every call and asks for a fresh wallet
   signature (step-up) on sensitive actions; withStepUp handles that prompt and retries.
   Separation of duties: an admin cannot verify a payment they submitted evidence for, received,
   or created, and cannot resolve a dispute they are party to. The server enforces all of it. */
import { boot } from '../core/site.js';
import { $, $$, esc, toast, cubeTabs } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { get, post, qs } from '../core/api.js';
import { loadSession, onSession, requireSignIn, session, withStepUp } from '../core/session.js';
import { payWithWallet, pendingTx, clearPendingTx } from '../core/pay.js';
import { pill, money, testChip, when, day, bountyUrl, STATE_LABEL } from '../core/ui.js';
import { act, modalForm, field, noteModal, eventsList, shortAddr } from '../core/widgets.js';
import { towerScene } from '../three/tower.js';

const scene = towerScene($('#tower-stage'));
let ME = null, tabs = null;
const loaded = new Set();
const err = (e) => `<p class="notice">${icon('alert')} ${esc(e.message)}</p>`;
const busy = '<div class="loading-line"></div>';

/* ---------- gate ---------- */
async function start() {
  const S = await loadSession();
  ME = S.user;
  if (!ME || ME.role !== 'admin') {
    $('#a-app').hidden = true;
    $('#a-gate').innerHTML = `<div class="card b-card"><div class="gate"><div class="m-ic">${icon('lock')}</div><h3>${ME ? 'Administrators only' : 'Sign in'}</h3>
      <p class="muted">${ME ? 'Your account is not an administrator. Admin access is granted by invitation from an existing administrator, never by wallet address alone.' : 'Sign in with an administrator wallet to open the console.'}</p>
      ${ME ? `<a class="btn" href="./dashboard.html">${icon('arrow')} Back to dashboard</a>` : `<button class="btn btn-primary" type="button" id="si">${icon('wallet')} Sign in</button>`}</div></div>`;
    $('#si')?.addEventListener('click', () => requireSignIn('Sign in with an administrator wallet.'));
    scene && scene.setBars([1, 1, 1, 1, 1, 1, 1, 1]);
    return;
  }
  $('#a-gate').innerHTML = '';
  $('#a-app').hidden = false;
  if (!tabs) {
    tabs = cubeTabs($('#atabs'), $$('#apanels .panel'), (i) => open(i));
    const h = { overview: 0, listings: 1, payments: 2, disputes: 3, users: 4, settings: 5, audit: 6 }[location.hash.slice(1)];
    if (h) setTimeout(() => tabs.go(h), 400);
  }
  loaded.clear();
  open(0);
}

const LOADERS = [overview, listings, payments, disputes, users, settings, audit];
function open(i) { if (loaded.has(i)) return; loaded.add(i); LOADERS[i](); }
const reload = (i) => { loaded.delete(i); open(i); };
function count(i, n) { const b = $$('#atabs button')[i]; b.querySelector('.n')?.remove(); if (n) b.insertAdjacentHTML('beforeend', `<span class="n">${n}</span>`); }

/* ---------- overview ---------- */
async function overview() {
  const el = $('#t-overview'); el.innerHTML = busy;
  try {
    const { metrics: m, finance } = await get('/admin/overview');
    const tile = (label, v, warn) => `<div class="stat ${warn && v ? 'warn' : ''}"><small>${label}</small><b>${v}</b></div>`;
    el.innerHTML = `<div class="adm-head"><h3>Overview</h3><button class="btn sm" type="button" id="ov-r">${icon('refresh')} Refresh</button></div>
      <div class="stats">${tile('Payments to verify', m.to_verify, true)}${tile('Payouts to send', m.to_send, true)}${tile('Open disputes', m.open_disputes, true)}${tile('Security auth to verify', m.security_unverified, true)}
      ${tile('Active bounties', m.active_bounties)}${tile('Awaiting funding', m.awaiting_funding)}${tile('Hidden listings', m.hidden)}${tile('Users', m.users)}${tile('Suspended', m.suspended)}${tile('Security reports', m.reports)}</div>
      <div class="d-sec"><h4>Treasury ledger</h4>${finance.length ? finance.map((f) => `<div style="margin-bottom:14px"><div class="b-meta" style="margin-bottom:8px"><b>${esc(f.currency)}</b>${f.test ? testChip() : '<span class="chip live">Real</span>'}</div>
        <div class="stats">${[['Funded', f.funded], ['Funding pending', f.fundingPending], ['Held', f.held], ['Payouts paid', f.payoutsPaid], ['Payouts owed', f.payoutsPending], ['Refunded', f.refunded], ['Fees collected', f.feesCollected], ['Fees earned', f.feesEarned]].map(([l, v]) => `<div class="stat"><small>${l}</small><b>${money(v)}</b></div>`).join('')}
        ${f.failed ? `<div class="stat warn"><small>Failed</small><b>${f.failed}</b></div>` : ''}${f.disputed ? `<div class="stat warn"><small>Disputed</small><b>${f.disputed}</b></div>` : ''}</div></div>`).join('') : '<p class="muted">No payments yet.</p>'}
        <p class="muted" style="font-size:12.5px">“Held” is funded minus paid out and refunded. Fees are earned when the reward they belong to is paid. Test amounts are kept separate and have no real value.</p></div>`;
    $('#ov-r').onclick = () => reload(0);
    count(2, m.to_verify + m.to_send); count(3, m.open_disputes); count(1, m.security_unverified);
    scene && scene.setBars([m.to_verify, m.to_send, m.open_disputes, m.security_unverified, m.active_bounties, m.awaiting_funding, m.hidden, m.reports], [m.to_verify, m.to_send, m.open_disputes, m.security_unverified].map(Boolean));
  } catch (e) { el.innerHTML = err(e); }
}

/* ---------- listings ---------- */
async function listings() {
  const el = $('#t-listings'); el.innerHTML = busy;
  try {
    const { bounties } = await get('/admin/bounties');
    el.innerHTML = `<div class="adm-head"><h3>Listings</h3><span class="muted" style="font-size:13px">Unverified security programs first, then hidden listings.</span></div>
      ${bounties.length ? bounties.map((b) => `<div class="rowcard"><div class="top"><div class="who"><b><a href="${bountyUrl(b.ref)}" style="color:inherit">${esc(b.title)}</a></b>${b.isTest ? testChip() : ''}${b.security ? `<span class="chip sec">Security${b.security.authorization?.verified ? ' · verified' : ' · unverified'}</span>` : ''}${b.hidden ? '<span class="chip planned">Hidden</span>' : ''}</div>${pill(b.status)}</div>
        <div class="meta"><span>${esc(b.sponsorName)} (${esc(b.sponsorDisplay)})</span><span>${money(b.total.gross)}</span><span>Funding ${esc(STATE_LABEL[b.fundingStatus] || b.fundingStatus)}</span><span class="mono-s">${esc(b.ref)}</span></div>
        ${b.hidden && b.hiddenReason ? `<div class="note warn">Hidden: ${esc(b.hiddenReason)}</div>` : ''}
        ${b.security && !b.security.authorization?.verified ? `<div class="note warn"><b>Authorization to verify.</b> Owner: ${esc(b.securityOwner || '—')} · Reference: ${esc(b.securityReference || '—')}<br>Check the reference with the asset owner before approving. The sponsor cannot verify their own program.</div>` : ''}
        <div class="acts">
          ${b.security && !b.security.authorization?.verified && b.status !== 'cancelled' ? `<button class="btn sm btn-primary" type="button" data-verify="${esc(b.ref)}">${icon('shield')} Verify authorization</button>` : ''}
          <button class="btn sm" type="button" data-hide="${esc(b.ref)}" data-h="${b.hidden ? '0' : '1'}">${icon(b.hidden ? 'eye' : 'close')} ${b.hidden ? 'Unhide' : 'Hide'}</button>
          ${['open', 'in_progress', 'under_review'].includes(b.status) ? `<button class="btn sm" type="button" data-adm="pause" data-ref="${esc(b.ref)}">${icon('pause')} Pause</button>` : ''}
          ${b.status === 'paused' ? `<button class="btn sm" type="button" data-adm="resume" data-ref="${esc(b.ref)}">${icon('play')} Resume</button>` : ''}
          ${!['completed', 'cancelled'].includes(b.status) ? `<button class="btn sm btn-danger" type="button" data-adm="cancel" data-ref="${esc(b.ref)}">${icon('alert')} Cancel</button>` : ''}
          ${['cancelled', 'completed'].includes(b.status) && b.fundingStatus === 'funded' ? `<button class="btn sm" type="button" data-refund="${esc(b.ref)}">${icon('refresh')} Refund unspent</button>` : ''}
        </div></div>`).join('') : '<p class="muted">No listings.</p>'}`;
    $$('[data-verify]', el).forEach((b) => { b.onclick = async () => {
      const d = await modalForm({ title: 'Verify security authorization', ic: 'shield', cta: 'Save decision',
        intro: 'Confirm you checked the written authorization with the asset owner. Approving lets the program publish. Rejecting keeps it unpublished.',
        fields: `<div class="field"><label for="mf-v">Decision</label><div class="input"><select id="mf-v" name="verified"><option value="yes">Authorization verified</option><option value="no">Not verified</option></select></div></div>${field('note', 'Note for the audit log', { area: true, req: true, ph: 'How you verified it' })}`,
        submit: (x) => post(`/admin/bounties/${encodeURIComponent(b.dataset.verify)}/verify-security`, { verified: x.verified === 'yes', note: x.note }) });
      if (d) { toast('Decision saved.', 'ok'); reload(1); reload(0); }
    }; });
    $$('[data-hide]', el).forEach((b) => { b.onclick = async () => {
      const hide = b.dataset.h === '1';
      const reason = hide ? await noteModal({ title: 'Hide listing', label: 'Reason (shown to the sponsor)', cta: 'Hide', danger: true, min: 5, ic: 'close' }) : '';
      if (reason === null) return;
      if (await act(b, () => post(`/admin/bounties/${encodeURIComponent(b.dataset.hide)}/hide`, { hidden: hide, reason }), hide ? 'Listing hidden.' : 'Listing visible again.')) reload(1);
    }; });
    $$('[data-adm]', el).forEach((b) => { b.onclick = async () => {
      const a = b.dataset.adm;
      let reason = '';
      if (a !== 'resume') { reason = await noteModal({ title: a === 'pause' ? 'Pause listing' : 'Cancel listing', label: 'Reason', cta: a === 'pause' ? 'Pause' : 'Cancel listing', danger: a === 'cancel', min: 5, ic: a === 'pause' ? 'pause' : 'alert', intro: a === 'cancel' ? 'Cancelling cannot be undone. Approved payouts are still owed. Refund unspent funds afterwards.' : '' }); if (reason === null) return; }
      if (await act(b, () => post(`/admin/bounties/${encodeURIComponent(b.dataset.ref)}/${a}`, { reason }), 'Done.')) reload(1);
    }; });
    $$('[data-refund]', el).forEach((b) => { b.onclick = async () => {
      const reason = await noteModal({ title: 'Refund unspent funds', label: 'Reason', cta: 'Create refund', min: 5, ic: 'refresh', intro: 'Creates a refund obligation for the unspent pool. Approved payouts are kept. The refund is sent and verified like a payout.' });
      if (reason === null) return;
      if (await act(b, () => post(`/admin/bounties/${encodeURIComponent(b.dataset.refund)}/refund`, { reason }), 'Refund created. Record the transfer in Payments.')) { reload(1); reload(2); }
    }; });
  } catch (e) { el.innerHTML = err(e); }
}

/* ---------- payments ---------- */
let payFilter = '', bgChecked = false;
/* once per visit: ask the server to re-check pending Xeris transfers, reload if anything moved */
async function backgroundRecheck() {
  if (bgChecked) return; bgChecked = true;
  try {
    const { checked } = await post('/admin/payments/recheck-all');
    if (checked.some((c) => !['funding_pending', 'payout_pending'].includes(c.status))) { toast('A Xeris transfer was confirmed on the network.', 'ok'); reload(2); reload(0); }
  } catch (e) { /* not enabled or rate limited: the manual buttons still work */ }
}
async function payments() {
  const el = $('#t-payments'); el.innerHTML = busy;
  const cfg = session().config || {};
  try {
    const { payments: list } = await get(`/admin/payments${qs({ status: payFilter })}`);
    el.innerHTML = `<div class="adm-head"><h3>Payments</h3><div class="seg" id="pf">${[['', 'Needs action'], ['funded', 'Funded'], ['paid', 'Paid'], ['failed', 'Failed'], ['refunded', 'Refunded']].map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${payFilter === k}">${t}</button>`).join('')}</div></div>
      <p class="muted" style="font-size:13.5px">Never mark a payment paid until the transfer is confirmed. Check network, sender, recipient, asset and the exact amount. You cannot verify a payment you submitted evidence for, created, or receive.</p>
      ${list.length ? list.map((p) => {
        const mine = p.evidenceBy === ME.id || p.createdBy === ME.id || p.recipientId === ME.id;
        const verify = ['funding_pending', 'payout_pending'].includes(p.status) && p.txHash && p.method === 'manual';
        const send = ['payout', 'refund'].includes(p.kind) && p.status === 'payout_pending' && p.method !== 'test' && !p.txHash;
        const walletPay = send && cfg.xerisPayments && p.expected.currency === 'XRS' && p.recipientWallet;
        const chainWait = p.method === 'xeris' && p.txHash && ['funding_pending', 'payout_pending'].includes(p.status);
        const unrec = send && pendingTx(`payout:${p.ref}`);
        return `<div class="rowcard"><div class="top"><div class="who">${icon(p.kind === 'funding' ? 'wallet' : p.kind === 'refund' ? 'refresh' : 'coin')}<b>${esc(p.kind)} · ${money(p.expected)}</b>${p.isTest ? testChip() : ''}</div>${pill(p.status)}</div>
          <div class="meta"><span><a href="${bountyUrl(p.bounty.ref)}" style="color:inherit">${esc(p.bounty.title)}</a></span>${p.recipientName ? `<span>to ${esc(p.recipientName)}</span>` : ''}${p.payerName ? `<span>from ${esc(p.payerName)}</span>` : ''}<span class="mono-s">${esc(p.ref)}</span><span>${when(p.updatedAt)}</span></div>
          <span class="label-line ${p.isTest ? 'test' : ''}">${esc(p.label)}</span>
          ${p.txHash ? `<div class="mono-s">tx ${esc(p.txHash)}<br>from ${esc(p.payerWallet || '—')} → ${esc(p.recipientWallet || '—')}</div>` : ''}
          ${p.evidence ? `<div class="note">Evidence${p.evidenceName ? ` from ${esc(p.evidenceName)}` : ''}: ${esc(p.evidence)}</div>` : ''}
          <details><summary class="muted" style="cursor:pointer;font-size:13px">History</summary>${eventsList(p.events)}</details>
          ${unrec ? `<div class="note warn"><b>Sent from this browser but not recorded yet.</b> Signature <span class="mono-s">${esc(unrec.signature)}</span>. Do not send again: press "Record sent transfer".</div>` : ''}
          <div class="acts">${chainWait ? `<span class="chip live">Checking the Xeris network automatically</span><button class="btn sm" type="button" data-rc="${esc(p.ref)}">${icon('refresh')} Recheck now</button>` : ''}
            ${unrec ? `<button class="btn sm btn-primary" type="button" data-unrec="${esc(p.ref)}">${icon('check')} Record sent transfer</button>` : walletPay ? `<button class="btn sm btn-primary" type="button" data-wp="${esc(p.ref)}" data-units="${esc(p.expected.units)}" data-amt="${esc(p.expected.display)} ${esc(p.expected.currency)}" data-to="${esc(p.recipientWallet)}">${icon('wallet')} Pay with Xeris Wallet</button>` : ''}
            ${verify ? (mine ? '<span class="chip planned">Another admin must verify this</span>' : `<button class="btn sm btn-primary" type="button" data-pv="${esc(p.ref)}" data-amt="${esc(p.expected.display)}" data-cur="${esc(p.expected.currency)}">${icon('check')} Verify</button>`) : ''}
            ${send ? `<button class="btn sm btn-primary" type="button" data-send="${esc(p.ref)}" data-amt="${esc(p.expected.display)} ${esc(p.expected.currency)}" data-to="${esc(p.recipientWallet || '')}">${icon('send')} ${walletPay ? 'Record manually' : 'Record transfer'}</button>` : ''}
            ${p.status === 'payout_pending' && p.method === 'test' ? `<button class="btn sm" type="button" data-test="${esc(p.ref)}">${icon('coin')} Release test payment</button>` : ''}</div></div>`;
      }).join('') : '<p class="muted">Nothing here.</p>'}`;
    $$('#pf button', el).forEach((b) => { b.onclick = () => { payFilter = b.dataset.k; reload(2); }; });
    $$('[data-pv]', el).forEach((b) => { b.onclick = async () => {
      const box = (k, t) => `<label class="cbx"><input type="checkbox" name="c_${k}"><span>${t}</span></label>`;
      const d = await modalForm({ title: 'Verify manual payment', ic: 'check', cta: 'Save verification',
        intro: `Expected: <b>${esc(b.dataset.amt)} ${esc(b.dataset.cur)}</b>. Look the transaction up yourself on the network. Tick only what you confirmed.`,
        fields: `<div class="field"><label for="mf-dec">Decision</label><div class="input"><select id="mf-dec" name="decision"><option value="verify">Confirmed: mark as received</option><option value="fail">Not confirmed: mark failed</option></select></div></div>
          ${box('network', 'Correct network')}${box('sender', 'Sender address matches')}${box('recipient', 'Recipient address matches')}${box('asset', 'Correct asset')}${box('amount', 'Exact amount')}
          ${field('actualAmount', `Amount you observed (${b.dataset.cur})`, { ph: b.dataset.amt })}${field('note', 'Note', { area: true })}`,
        submit: (x) => post(`/admin/payments/${encodeURIComponent(b.dataset.pv)}/verify`, { decision: x.decision, checks: { network: x.c_network, sender: x.c_sender, recipient: x.c_recipient, asset: x.c_asset, amount: x.c_amount }, actualAmount: x.actualAmount, note: x.note }) });
      if (d) { toast('Verification saved.', 'ok'); reload(2); reload(0); }
    }; });
    $$('[data-send]', el).forEach((b) => { b.onclick = async () => {
      const d = await modalForm({ title: 'Record treasury transfer', ic: 'send', cta: 'Record transfer',
        intro: `Send exactly <b>${esc(b.dataset.amt)}</b> to <span class="mono-s">${esc(b.dataset.to || 'the recipient wallet')}</span> from the treasury, then paste the transaction hash. A different admin, or the recipient, then confirms it. It is not marked paid until then.`,
        fields: `<div class="field"><label for="mf-m">Method</label><div class="input"><select id="mf-m" name="method"><option value="manual">Manual verification</option><option value="xeris">Xeris on-chain verification</option></select></div></div>${field('txHash', 'Transaction hash', { req: true })}${field('payerWallet', 'Treasury address used', { ph: 'Defaults to the configured treasury' })}${field('evidence', 'Notes', { area: true })}`,
        submit: (x) => post(`/admin/payments/${encodeURIComponent(b.dataset.send)}/record`, x) });
      if (d) { toast('Transfer recorded. Waiting for independent verification.', 'ok'); reload(2); }
    }; });
    const record = (ref, sig) => withStepUp(() => post(`/admin/payments/${encodeURIComponent(ref)}/record`, { method: 'xeris', txHash: sig.signature, payerWallet: sig.from }));
    $$('[data-wp]', el).forEach((b) => { b.onclick = async () => {
      const ref = b.dataset.wp;
      const ok = await modalForm({ title: 'Pay with Xeris Wallet', ic: 'wallet', cta: 'Open wallet',
        intro: `Your Xeris Wallet will ask you to approve sending exactly <b>${esc(b.dataset.amt)}</b> to <span class="mono-s">${esc(b.dataset.to)}</span>${cfg.treasuryWallet ? ` from the treasury <span class="mono-s">${esc(shortAddr(cfg.treasuryWallet))}</span>` : ''}. Once it is sent, BOUNTY checks the Xeris network and marks it paid only on an exact match. No key ever leaves your wallet.`,
        fields: '', submit: () => withStepUp(() => post(`/admin/payments/${encodeURIComponent(ref)}/record`, { method: 'xeris', dryRun: true })) });
      if (!ok) return;
      b.disabled = true; b.setAttribute('aria-busy', 'true');
      let sig;
      try { sig = await payWithWallet({ slot: `payout:${ref}`, to: b.dataset.to, units: b.dataset.units, expectFrom: cfg.treasuryWallet || null }); }
      catch (e) { toast(e.message || 'The wallet did not send the transfer.', 'bad', 8000); b.disabled = false; b.removeAttribute('aria-busy'); return; }
      try { await record(ref, sig); clearPendingTx(`payout:${ref}`); toast('Sent. Checking the Xeris network now.', 'ok'); }
      catch (e) { toast(`Sent, but recording failed: ${e.message}. Press "Record sent transfer" to retry. Do not send again.`, 'bad', 8000); }
      reload(2); reload(0);
    }; });
    $$('[data-unrec]', el).forEach((b) => { b.onclick = async () => {
      const ref = b.dataset.unrec, sig = pendingTx(`payout:${ref}`);
      if (await act(b, () => record(ref, sig), 'Recorded. Checking the Xeris network now.')) { clearPendingTx(`payout:${ref}`); reload(2); reload(0); }
    }; });
    $$('[data-rc]', el).forEach((b) => { b.onclick = async () => {
      if (await act(b, async () => { const r = await post(`/payments/${encodeURIComponent(b.dataset.rc)}/recheck`); if (['funding_pending', 'payout_pending'].includes(r.payment.status)) throw new Error('Not confirmed yet. See History for the latest check.'); return r; }, 'Confirmed on the Xeris network.')) { reload(2); reload(0); }
      else reload(2);
    }; });
    backgroundRecheck();
    $$('[data-test]', el).forEach((b) => { b.onclick = async () => { if (await act(b, () => post(`/payments/${encodeURIComponent(b.dataset.test)}/record`, { method: 'test' }), 'Test payment released.')) reload(2); }; });
  } catch (e) { el.innerHTML = err(e); }
}

/* ---------- disputes ---------- */
const OUTCOMES = [['approve_work', 'Approve the work (creates payout)'], ['reject_work', 'Reject the work'], ['request_revision', 'Request a revision'], ['mark_paid', 'Mark payment paid (verified)'], ['mark_failed', 'Mark payment failed'], ['restore', 'Restore previous state'], ['cancel_bounty', 'Cancel the bounty'], ['reject_dispute', 'Reject the dispute']];
async function disputes() {
  const el = $('#t-disputes'); el.innerHTML = busy;
  try {
    const { disputes: list } = await get('/admin/disputes');
    el.innerHTML = `<div class="adm-head"><h3>Disputes</h3></div>
      ${list.length ? list.map((d) => `<div class="rowcard"><div class="top"><div class="who">${icon('flag')}<b><a href="${bountyUrl(d.bounty.ref)}" style="color:inherit">${esc(d.bounty.title)}</a></b><span class="chip neutral">${esc(d.target)}</span></div>${pill(d.status === 'resolved' ? 'resolved' : d.status === 'rejected' ? 'rejected' : 'disputed')}</div>
        <div class="meta"><span>Opened by ${esc(d.opener)}</span><span class="mono-s">${esc(d.ref)}</span>${d.payment ? `<span class="mono-s">payment ${esc(d.payment)}</span>` : ''}${d.submissionId ? `<span>submission #${d.submissionId}</span>` : ''}<span>${when(d.createdAt)}</span></div>
        <div class="note">${esc(d.reason)}</div>${d.resolution ? `<div class="note">Resolution (${esc((d.outcome || '').replace(/_/g, ' '))}): ${esc(d.resolution)}</div>` : ''}
        ${['open', 'under_review'].includes(d.status) ? `<div class="acts"><button class="btn sm btn-primary" type="button" data-res="${esc(d.ref)}">${icon('check')} Resolve</button></div>` : ''}</div>`).join('') : '<p class="muted">No disputes.</p>'}`;
    $$('[data-res]', el).forEach((b) => { b.onclick = async () => {
      const d = await modalForm({ title: 'Resolve dispute', ic: 'flag', cta: 'Resolve',
        intro: 'Review the evidence from both sides on the bounty page first. You cannot resolve a dispute you are party to. “Mark paid” requires that you verified the transfer.',
        fields: `<div class="field"><label for="mf-o">Outcome</label><div class="input"><select id="mf-o" name="outcome">${OUTCOMES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></div></div>${field('resolution', 'Resolution (both parties see this)', { area: true, req: true })}`,
        submit: (x) => post(`/admin/disputes/${encodeURIComponent(b.dataset.res)}/resolve`, x) });
      if (d) { toast('Dispute resolved.', 'ok'); reload(3); reload(0); }
    }; });
  } catch (e) { el.innerHTML = err(e); }
}

/* ---------- users ---------- */
let userQ = '';
async function users() {
  const el = $('#t-users'); el.innerHTML = busy;
  try {
    const [{ users: list }, { invites }] = await Promise.all([get(`/admin/users${qs({ q: userQ })}`), get('/admin/invites')]);
    el.innerHTML = `<div class="adm-head"><h3>Users</h3><form id="uq" style="display:flex;gap:8px"><div class="input search">${icon('search')}<input name="q" value="${esc(userQ)}" placeholder="Name or wallet" aria-label="Search users"></div></form></div>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>User</th><th>Role</th><th>Status</th><th>Activity</th><th>Joined</th><th></th></tr></thead><tbody>
      ${list.map((u) => `<tr><td><b>${esc(u.display_name)}</b>${u.is_demo ? ' <span class="chip test">Demo</span>' : ''}<br><span class="mono-s muted">${esc(shortAddr(u.wallet))}</span></td><td>${esc(u.role)}</td><td>${u.status === 'suspended' ? `<span class="chip bad">Suspended</span>${u.suspended_reason ? `<br><small class="muted">${esc(u.suspended_reason)}</small>` : ''}` : '<span class="chip live">Active</span>'}</td>
        <td>${u.bounties} bounties · ${u.applications} applications</td><td>${day(u.created_at)}</td>
        <td><div class="acts">${u.id === ME.id ? '<span class="muted">You</span>' : `${u.status === 'active' ? `<button class="btn sm" type="button" data-us="suspended" data-id="${u.id}">Suspend</button>` : `<button class="btn sm" type="button" data-us="active" data-id="${u.id}">Reactivate</button>`}${u.role === 'admin' ? `<button class="btn sm btn-danger" type="button" data-revoke="${u.id}">Revoke admin</button>` : ''}`}</div></td></tr>`).join('')}
      </tbody></table></div>
      <div class="d-sec"><h4>Admin invitations</h4><p class="muted" style="font-size:13.5px">The invited wallet must sign in and accept with a fresh signature. Invitations are logged.</p>
        <form class="inline-form" id="inv" novalidate><div class="row">${field('wallet', 'Wallet address to invite', { req: true })}</div><button class="btn sm btn-primary" type="submit" style="justify-self:start">${icon('plus')} Send invitation</button></form>
        ${invites.length ? invites.map((i) => `<div class="rowcard"><div class="top"><div class="who"><span class="mono-s">${esc(i.wallet)}</span></div>${pill(i.status === 'pending' ? 'pending' : i.status === 'accepted' ? 'accepted' : 'withdrawn')}</div><div class="meta"><span>Invited by ${esc(i.invited_by_name)}</span><span>${when(i.created_at)}</span></div>${i.status === 'pending' ? `<div class="acts"><button class="btn sm btn-ghost" type="button" data-rinv="${i.id}">Revoke</button></div>` : ''}</div>`).join('') : ''}
      </div>`;
    $('#uq').onsubmit = (e) => { e.preventDefault(); userQ = e.target.q.value.trim(); reload(4); };
    $$('[data-us]', el).forEach((b) => { b.onclick = async () => {
      const s = b.dataset.us;
      const reason = s === 'suspended' ? await noteModal({ title: 'Suspend user', label: 'Reason', cta: 'Suspend', danger: true, min: 5, ic: 'alert', intro: 'Suspended users are signed out and cannot sign in, post, apply or submit. Owed payments are unaffected.' }) : '';
      if (reason === null) return;
      if (await act(b, () => post(`/admin/users/${b.dataset.id}/status`, { status: s, reason }), s === 'suspended' ? 'User suspended.' : 'User reactivated.')) reload(4);
    }; });
    $$('[data-revoke]', el).forEach((b) => { b.onclick = async () => { if (await act(b, () => post(`/admin/users/${b.dataset.revoke}/revoke-admin`), 'Admin access revoked.')) reload(4); }; });
    $('#inv').onsubmit = async (e) => { e.preventDefault(); if (await act($('button', e.target), () => post('/admin/invites', { wallet: e.target.elements.wallet.value.trim() }), 'Invitation sent.')) reload(4); };
    $$('[data-rinv]', el).forEach((b) => { b.onclick = async () => { if (await act(b, () => post(`/admin/invites/${b.dataset.rinv}/revoke`), 'Invitation revoked.')) reload(4); }; });
  } catch (e) { el.innerHTML = err(e); }
}

/* ---------- settings ---------- */
const ICONS = ['code', 'shield', 'pen', 'flask', 'users', 'book', 'bug', 'grid', 'target', 'rocket', 'star', 'layers'];
async function settings() {
  const el = $('#t-settings'); el.innerHTML = busy;
  try {
    const [{ settings: s }, { categories }] = await Promise.all([get('/admin/settings'), get('/admin/categories')]);
    el.innerHTML = `<div class="adm-head"><h3>Settings</h3></div>
      <form class="inline-form" id="sf" novalidate>
        <div class="row2">${field('feeBps', 'Platform fee (basis points, 1000 = 10%)', { req: true, type: 'number', value: s.feeBps, help: 'Applies to bounties confirmed after the change. Existing bounties keep the fee they were confirmed with.' })}
        <div class="field"><label for="mf-fp">Fee policy</label><div class="input"><select id="mf-fp" name="feePolicy"><option value="deducted" ${s.feePolicy === 'deducted' ? 'selected' : ''}>Deducted from the budget</option><option value="on_top" ${s.feePolicy === 'on_top' ? 'selected' : ''}>Added on top of the reward</option></select></div></div></div>
        ${field('treasuryWallet', 'Treasury wallet (receives funding, sends payouts)', { value: s.treasuryWallet, help: 'Publish a treasury address only when it is controlled by the BOUNTY team. Real funding stays closed until it is set.' })}
        <label class="cbx"><input type="checkbox" name="updateTreasury"><span>Change the treasury address (logged, requires a fresh signature)</span></label>
        <button class="btn btn-primary" type="submit" style="justify-self:start">${icon('check')} Save settings</button></form>
      <div class="d-sec"><h4>Categories</h4><div class="tbl-wrap"><table class="tbl"><thead><tr><th>Category</th><th>Type</th><th>Active</th><th></th></tr></thead><tbody>
        ${categories.map((c) => `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${esc(c.hue)};margin-right:8px"></span><b>${esc(c.name)}</b> <span class="mono-s muted">${esc(c.id)}</span><br><small class="muted">${esc(c.description || '')}</small></td><td>${c.is_security ? 'Security (private reports)' : 'Work'}</td><td>${c.active ? 'Yes' : 'No'}</td><td><button class="btn sm" type="button" data-cat='${esc(JSON.stringify(c))}'>${icon('pen')} Edit</button></td></tr>`).join('')}
      </tbody></table></div><button class="btn sm" type="button" id="newcat" style="margin-top:12px">${icon('plus')} New category</button></div>`;
    $('#sf').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target.elements;
      const body = { feeBps: Number(f.feeBps.value), feePolicy: f.feePolicy.value, treasuryWallet: f.treasuryWallet.value.trim(), updateTreasury: f.updateTreasury.checked };
      if (await act($('button[type="submit"]', e.target), () => post('/admin/settings', body), 'Settings saved.')) reload(5);
    };
    const edit = async (c = {}) => {
      const d = await modalForm({ title: c.id ? `Edit ${c.name}` : 'New category', ic: 'grid', cta: 'Save category',
        fields: `${field('id', 'Id (lowercase, no spaces)', { req: true, value: c.id || '', attrs: c.id ? 'readonly' : '' })}${field('name', 'Name', { req: true, value: c.name || '' })}${field('description', 'Description', { value: c.description || '' })}
          <div class="row2">${field('hue', 'Colour', { req: true, type: 'color', value: c.hue || '#2f8cff' })}<div class="field"><label for="mf-ic">Icon</label><div class="input"><select id="mf-ic" name="icon">${ICONS.map((i) => `<option ${c.icon === i ? 'selected' : ''}>${i}</option>`).join('')}</select></div></div></div>
          ${field('sort', 'Sort order', { type: 'number', value: c.sort ?? 100 })}
          <label class="cbx"><input type="checkbox" name="isSecurity" ${c.is_security ? 'checked' : ''}><span>Security category (private reports, authorization required)</span></label>
          <label class="cbx"><input type="checkbox" name="active" ${c.active !== false ? 'checked' : ''}><span>Active</span></label>`,
        submit: (x) => post('/admin/categories', { ...x, sort: Number(x.sort) || 100 }) });
      if (d) { toast('Category saved.', 'ok'); reload(5); }
    };
    $$('[data-cat]', el).forEach((b) => { b.onclick = () => edit(JSON.parse(b.dataset.cat)); });
    $('#newcat').onclick = () => edit();
  } catch (e) { el.innerHTML = err(e); }
}

/* ---------- audit ---------- */
let auditQ = '';
async function audit() {
  const el = $('#t-audit'); el.innerHTML = busy;
  try {
    const { entries } = await get(`/admin/audit${qs({ action: auditQ })}`);
    el.innerHTML = `<div class="adm-head"><h3>Audit log</h3><form id="aq" style="display:flex;gap:8px"><div class="input search">${icon('search')}<input name="q" value="${esc(auditQ)}" placeholder="Action prefix, e.g. payment." aria-label="Filter by action"></div></form></div>
      <p class="muted" style="font-size:13px">Append-only record of security-relevant actions. IP addresses are partially masked.</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Resource</th><th>Details</th></tr></thead><tbody>
      ${entries.map((a) => `<tr><td style="white-space:nowrap">${when(a.at)}</td><td>${esc(a.actor || 'system')}</td><td><span class="mono-s">${esc(a.action)}</span></td><td><span class="mono-s">${esc(a.type || '')} ${esc(a.resource || '')}</span></td><td><details><summary class="muted" style="cursor:pointer">View</summary><pre class="mono-s" style="white-space:pre-wrap;max-width:360px;margin:6px 0 0">${esc(JSON.stringify(a.meta || {}, null, 2))}</pre>${a.ip ? `<small class="muted">IP ${esc(a.ip)}</small>` : ''}</details></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No entries.</td></tr>'}
      </tbody></table></div>`;
    $('#aq').onsubmit = (e) => { e.preventDefault(); auditQ = e.target.q.value.trim(); reload(6); };
  } catch (e) { el.innerHTML = err(e); }
}

/* ---------- init ---------- */
start();
let who;
onSession((x) => { const id = x.user?.id || null; if (who !== undefined && id !== who) start(); who = id; });
boot();
