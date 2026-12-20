/* Bounty detail: the whole lifecycle in one page.
   Sponsor: confirm terms and fee, fund (test / manual / Xeris), publish, review applications and
   submissions, release test payouts, pause / resume / cancel / complete, manage reviewers.
   Contributor: apply or claim, submit work with files, track receipts and payouts, confirm receipt, dispute.
   The server decides what is allowed; this page only shows what the server says. */
import { boot, gsap, lenis } from '../core/site.js';
import { $, $$, RM, esc, toast, confetti, copyText, cubeTabs } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { get, post, del, idemKey } from '../core/api.js';
import { loadSession, reloadSession, onSession, requireSignIn, confirmModal } from '../core/session.js';
import { catOf, pill, money, testChip, ava, when, day, daysLeft, STATE_LABEL } from '../core/ui.js';
import { payWithWallet, pendingTx, clearPendingTx, watchPayment } from '../core/pay.js';
import { act, uploader, fileLinks, modalForm, field, disputeModal, noteModal, shortAddr, eventsList, fieldError } from '../core/widgets.js';
import { sealScene } from '../three/seal.js';

const ref = new URLSearchParams(location.search).get('id') || location.hash.slice(1);
let B = null, S = null, cats = null, scene = null;
let sponsorTab = 0;

const STEPS = [['draft', 'Draft'], ['awaiting_funding', 'Funding'], ['open', 'Open'], ['in_progress', 'In progress'], ['under_review', 'Review'], ['completed', 'Completed']];
const stepIndex = (s) => STEPS.findIndex(([k]) => k === s);

/* ---------- load ---------- */
async function load({ quiet = false } = {}) {
  try {
    S = await loadSession();
    cats = S.config?.categories;
    const r = await get(`/bounties/${encodeURIComponent(ref)}`);
    B = r.bounty;
    render(quiet);
  } catch (e) {
    notFound(e);
  }
}
const refresh = async () => { await reloadSession(); await load({ quiet: true }); };

function notFound(e) {
  document.title = 'Bounty not found · BOUNTY ($BNTY)';
  $('#b-meta').innerHTML = '';
  $('#b-title').textContent = e?.status === 404 || !ref ? 'Bounty not found.' : 'Could not load this bounty.';
  $('#b-lead').textContent = e?.status === 404 || !ref ? 'It may be a draft, hidden by moderation, or the link may be wrong.' : e.message;
  $('#b-ctas').innerHTML = `<a class="btn btn-primary lg" href="./bounties.html">${icon('arrow')} Browse open bounties</a>`;
  $('#lc').innerHTML = ''; $('#b-side').innerHTML = '';
  $('#b-main').innerHTML = '';
  if (!scene) scene = sealScene($('#seal-stage'));
}

/* ---------- render ---------- */
function render(quiet) {
  const c = catOf(B.category, cats);
  const V = B.viewer;
  document.title = `${B.title} · BOUNTY ($BNTY)`;
  $('#b-meta').innerHTML = `<span class="chip" style="--c:${esc(c.hue)}"><i style="width:8px;height:8px;border-radius:50%;background:${esc(c.hue)};display:inline-block;margin-right:6px"></i>${esc(c.name)}</span>
    ${pill(B.status)} ${B.isTest ? testChip() : ''} ${B.security ? `<span class="chip sec">${icon('shield')} Private reports</span>` : ''} ${B.hidden ? '<span class="chip planned">Hidden by moderation</span>' : ''}`;
  $('#b-title').textContent = B.title;
  $('#b-reward').innerHTML = `<b>${Number(B.perPosition.reward.display).toLocaleString('en-US', { maximumFractionDigits: 9 })}</b><small>${esc(B.currency)} ${B.security ? 'MAX PER REPORT' : B.positions > 1 ? `× ${B.positions} POSITIONS` : 'REWARD'}</small>`;
  $('#b-lead').innerHTML = `Sponsored by <b>${esc(B.sponsorName)}</b> · ${B.status === 'completed' ? `completed ${day(B.completedAt)}` : `${daysLeft(B.deadline)} (deadline ${day(B.deadline)})`} · ${B.claimMode === 'claim' && !B.security ? 'first come, first claimed' : B.security ? 'private reports only' : 'apply to work on it'}`;
  $('#b-ctas').innerHTML = `<a class="btn btn-primary lg" href="#detail">${icon('target')} ${V.isSponsor ? 'Manage bounty' : B.security ? 'Program rules' : 'Scope and actions'}</a><button class="btn btn-ghost lg" type="button" id="share">${icon('link')} Copy link</button>`;
  $('#share').onclick = (e) => copyText(location.href, e.currentTarget);

  // lifecycle
  let idx = stepIndex(B.status), halted = false;
  if (idx < 0) {
    const last = [...(B.events || [])].reverse().find((e) => e.to_status === B.status);
    idx = Math.max(0, stepIndex(last?.from_status || 'open'));
    halted = true;
  }
  const done = B.status === 'completed';
  $('#lc').innerHTML = STEPS.map(([k, label], i) => `<li class="${done || i < idx ? 'done' : i === idx ? (halted ? 'now off' : 'now') : ''}">${esc(i === idx && halted ? STATE_LABEL[B.status] : label)}</li>`).join('');
  if (B.status === 'cancelled') $$('#lc li').forEach((li) => li.classList.add('off'));

  if (!scene) scene = sealScene($('#seal-stage'));
  if (scene) { scene.setColor(c.hue); scene.setStage(done ? 6 : idx, { halted }); }

  $('#b-main').innerHTML = mainHtml();
  $('#b-side').innerHTML = sideHtml();
  wireMain(); wireSide();
  if (V.canReview) loadSponsorPanels();
  if (!quiet && !RM) gsap.from(['#b-main > *', '#b-side > *'], { y: 40, opacity: 0, duration: 0.8, ease: 'expo.out', stagger: 0.06 });
}

/* ---------- main column ---------- */
function mainHtml() {
  const V = B.viewer;
  const sec = B.security;
  return `
  ${V.isSponsor || V.canReview ? `<div class="card b-card" id="manage"><div class="adm-head"><h3>${icon('grid')} Manage</h3>
      <div class="tabs scroll" id="mtabs">${B.security
        ? `<button type="button">Reports</button><button type="button">Payments</button>${V.isSponsor ? '<button type="button">Reviewers</button>' : ''}`
        : `<button type="button">Applications</button><button type="button">Submissions</button><button type="button">Payments</button>${V.isSponsor ? '<button type="button">Reviewers</button>' : ''}`}</div></div>
      <div class="panel-host cube-wrap tab-panels" id="mpanels" style="min-height:160px">${B.security
        ? `<div id="p-reports"><div class="loading-line"></div></div><div id="p-payments"></div>${V.isSponsor ? '<div id="p-reviewers"></div>' : ''}`
        : `<div id="p-apps"><div class="loading-line"></div></div><div id="p-subs"></div><div id="p-payments"></div>${V.isSponsor ? '<div id="p-reviewers"></div>' : ''}`}</div></div>` : ''}

  ${V.mine ? myWorkHtml() : ''}

  <div class="card b-card"><h3>Description</h3><p class="prose">${esc(B.description)}</p>
    ${B.skills?.length ? `<div class="sec-block"><h4>Skills</h4><div class="tags">${B.skills.map((s) => `<span class="tag">${esc(s)}</span>`).join('')}</div></div>` : ''}
    ${B.referenceLinks?.length ? `<div class="sec-block"><h4>Reference links</h4><div class="link-list">${B.referenceLinks.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener nofollow ugc">${icon('external')}${esc(u)}</a>`).join('')}</div></div>` : ''}
  </div>

  ${sec ? securityHtml(sec) : ''}

  <div class="card b-card"><h3>${sec ? 'How reports are judged' : 'What done looks like'}</h3>
    <ul class="checks-list">${(B.acceptance || []).map((a) => `<li>${icon('check')}<span>${esc(a)}</span></li>`).join('')}</ul>
    <div class="sec-block"><h4>How to submit</h4><p class="prose">${esc(B.submissionRequirements)}</p></div>
    ${B.eligibility ? `<div class="sec-block"><h4>Eligibility</h4><p class="prose">${esc(B.eligibility)}</p></div>` : ''}
    <div class="sec-block"><h4>Contact</h4><p class="prose">${esc(B.contact)}</p></div>
  </div>

  <div class="card b-card"><h3>Activity</h3>${eventsList(B.events) || '<p class="muted">No activity yet.</p>'}</div>`;
}

function securityHtml(s) {
  const a = s.authorization || {};
  return `<div class="card b-card"><h3>${icon('shield')} Security program scope</h3>
    <div class="notice info" style="margin-bottom:16px">${icon('lock')}<p><b>Test only what is listed.</b> Anything not listed is out of scope. Reports stay private between you, the program owner and the reviewers they named. Do not access other people's data, degrade service, or disclose before the program allows it.</p></div>
    <div class="sec-block" style="margin-top:0"><h4>In-scope assets</h4><div class="scope-list">${(s.assets || []).map((x) => `<div class="scope-item">${icon('target')}<span><b>${esc(x.asset)}</b><small>${esc(String(x.type).replace(/_/g, ' '))}${x.notes ? ` · ${esc(x.notes)}` : ''}</small></span></div>`).join('')}</div></div>
    ${[['Out of scope and exclusions', s.exclusions], ['Permitted testing', s.testingPermissions], ['Test accounts', s.testAccounts], ['Data handling', s.dataHandling], ['How to report', s.reportingInstructions], ['Severity criteria', s.severityCriteria], ['Safe harbor', s.safeHarbor], ['Disclosure', s.disclosure]]
      .filter(([, v]) => v).map(([t, v]) => `<div class="sec-block"><h4>${t}</h4><p class="prose">${esc(v)}</p></div>`).join('')}
    <div class="sec-block"><h4>Authorization</h4><p class="prose">Asset owner: <b>${esc(a.ownerName || '—')}</b>. ${a.verified ? `Written authorization verified by a BOUNTY administrator on ${day(a.verifiedAt)}.` : 'Written authorization is waiting for administrator verification. The program cannot publish until it is verified.'} BOUNTY does not grant permission to test; the asset owner does.</p></div>
  </div>`;
}

function myWorkHtml() {
  const { application: a, submissions: subs } = B.viewer.mine;
  const latest = subs[subs.length - 1];
  const canSubmit = a.status === 'accepted' && ['open', 'in_progress', 'under_review'].includes(B.status) && (!latest || latest.status === 'revision_requested');
  return `<div class="card b-card" id="mywork"><div class="adm-head"><h3>${icon('target')} Your work</h3>${pill(a.status)}</div>
    ${a.proposal ? `<div class="rowcard"><div class="meta"><span>Your ${B.claimMode === 'claim' ? 'claim' : 'application'} · ${when(a.createdAt)}</span></div><div class="note">${esc(a.proposal)}</div>${a.decisionNote ? `<div class="note ${a.status === 'rejected' ? 'bad' : ''}">Sponsor: ${esc(a.decisionNote)}</div>` : ''}</div>` : ''}
    ${a.status === 'pending' ? '<p class="muted">The sponsor reviews applications and accepts contributors up to the number of positions. You will get a notification when they decide.</p>' : ''}
    ${subs.length ? `<div class="sec-block"><h4>Submissions</h4>${subs.slice().reverse().map((s) => submissionCard(s, { mine: true })).join('')}</div>` : ''}
    ${canSubmit ? `<div class="sec-block"><h4>${latest ? `Submit revision ${latest.version + 1}` : 'Submit your work'}</h4>
      <form class="inline-form" id="subform" novalidate>
        ${field('description', 'Explain what you did and how it meets each acceptance check', { area: true, req: true, ph: 'Walk the sponsor through your work. Reference each acceptance check.' })}
        ${field('links', 'Links (one per line)', { area: true, ph: 'https://github.com/…\nhttps://…', help: 'Repository, pull request, document, video. Up to 10.' })}
        <div class="field"><label>Files</label><div id="sub-files"></div></div>
        <button class="btn btn-primary" type="submit">${icon('send')} Submit for review</button>
      </form></div>` : ''}
    ${a.status === 'pending' || (a.status === 'accepted' && !subs.length) ? `<div class="row-btns" style="margin-top:12px"><button class="btn btn-ghost sm" type="button" id="withdraw">Withdraw ${a.status === 'pending' ? 'application' : 'from this bounty'}</button></div>` : ''}
  </div>`;
}

function payoutLine(p, { mine }) {
  if (!p) return '';
  const label = p.method === 'test' ? 'Test transaction — no real value.' : p.method === 'manual' ? 'Manually verified — not automated escrow.' : 'Pending until independently confirmed.';
  const canConfirm = mine && p.status === 'payout_pending' && p.txHash && p.method !== 'test';
  return `<div class="note ${p.status === 'paid' ? '' : 'warn'}"><b>Payout ${esc(p.ref)}</b> · ${pill(p.status)} · ${money(p.amount)}
    <br><span class="label-line ${p.method === 'test' ? 'test' : ''}">${esc(label)}</span>${p.txHash ? `<br><span class="mono-s">tx ${esc(p.txHash)}</span>` : ''}
    ${canConfirm ? `<div class="row-btns" style="margin-top:10px"><button class="btn sm btn-primary" type="button" data-confirm-receipt="${esc(p.ref)}">${icon('check')} Confirm I received it</button></div>` : ''}</div>`;
}

function submissionCard(s, { mine = false, review = false } = {}) {
  const canDispute = (mine && ['rejected', 'revision_requested'].includes(s.status)) || (mine && s.payout && ['payout_pending'].includes(s.payout.status));
  return `<div class="rowcard" data-sub="${s.id}">
    <div class="top"><div class="who">${review ? ava(s.contributor?.name) : ''}<b>${review ? esc(s.contributor?.name) : 'Version'} ${review ? `· v${s.version}` : s.version}</b></div>${pill(s.status)}</div>
    <div class="meta"><span>${when(s.createdAt)}</span><span class="receipt" title="Submission receipt">${icon('doc')} ${esc(s.receipt)}</span></div>
    <div class="note">${esc(s.description)}</div>
    ${s.links?.length ? `<div class="link-list">${s.links.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener nofollow ugc">${icon('external')}${esc(u)}</a>`).join('')}</div>` : ''}
    ${fileLinks(s.files)}
    ${s.reviewNote ? `<div class="note ${s.status === 'rejected' ? 'bad' : 'warn'}">Review: ${esc(s.reviewNote)}</div>` : ''}
    ${payoutLine(s.payout, { mine })}
    ${review ? reviewActs(s) : ''}
    ${canDispute ? `<div class="acts"><button class="btn sm btn-ghost" type="button" data-dispute-sub="${s.id}" data-pay="${esc(s.payout?.ref || '')}">${icon('flag')} Dispute</button></div>` : ''}
  </div>`;
}

function reviewActs(s) {
  const out = [];
  if (s.status === 'submitted') out.push(`<button class="btn sm" type="button" data-rev="start_review" data-id="${s.id}">${icon('eye')} Start review</button>`);
  if (['submitted', 'under_review'].includes(s.status)) {
    out.push(`<button class="btn sm btn-primary" type="button" data-rev="approve" data-id="${s.id}">${icon('check')} Approve</button>`);
    out.push(`<button class="btn sm" type="button" data-rev="revision" data-id="${s.id}">${icon('refresh')} Request revision</button>`);
    out.push(`<button class="btn sm btn-danger" type="button" data-rev="reject" data-id="${s.id}">${icon('close')} Reject</button>`);
  }
  if (s.payout && s.payout.status === 'payout_pending' && s.payout.method === 'test' && B.viewer.isSponsor) out.push(`<button class="btn sm btn-primary" type="button" data-release="${esc(s.payout.ref)}">${icon('coin')} Release test payment</button>`);
  if (s.payout && s.payout.status === 'payout_pending' && s.payout.method !== 'test') out.push('<span class="muted" style="font-size:13px">A BOUNTY admin sends this payout from the treasury and a second person verifies it.</span>');
  return out.length ? `<div class="acts">${out.join('')}</div>` : '';
}

/* ---------- side: role-specific action card ---------- */
function moneyTable() {
  const fee = (B.feeBps / 100).toLocaleString('en-US');
  const n = B.positions;
  return `<table class="money-table" aria-label="Fee breakdown">
    <tr><td>Budget per ${B.security ? 'report (max)' : 'position'}</td><td>${money(B.perPosition.gross)}</td></tr>
    <tr><td>Platform fee (${fee}%${B.feePolicy === 'on_top' ? ', added on top' : ', deducted'})</td><td>${money(B.perPosition.fee)}</td></tr>
    <tr><td>Contributor receives</td><td>${money(B.perPosition.reward)}</td></tr>
    ${n > 1 ? `<tr><td>Positions</td><td>× ${n}</td></tr>` : ''}
    <tr class="total"><td>Sponsor funds</td><td>${money(B.total.gross)}</td></tr>
  </table>`;
}

function sideHtml() {
  const V = B.viewer;
  const parts = [];
  if (V.isSponsor) parts.push(sponsorCard());
  else if (V.isAdmin && !V.canReview) parts.push(`<div class="card side-card"><h3>Admin view</h3><p class="muted">You are viewing this as an administrator. Moderation actions are in the console.</p><div class="stack"><a class="btn" href="./admin.html#listings">${icon('lock')} Open admin console</a></div></div>`);
  if (!V.isSponsor) parts.push(contributorCard());
  parts.push(`<div class="card side-card"><h3>Reward and fee</h3><p class="muted" style="font-size:13.5px">The fee is fixed when the sponsor confirms the terms. Amounts are exact; no rounding.</p>${moneyTable()}
    <p class="label-line ${B.isTest ? 'test' : ''}" style="margin-top:12px">${B.isTest ? 'Test bounty: test transaction — no real value.' : 'Funds are held by the BOUNTY treasury and released after approval. Not automated escrow.'}</p></div>`);
  parts.push(`<div class="card side-card"><h3>Details</h3><div class="kv" style="grid-template-columns:1fr 1fr">
    <div><small>Status</small><b>${esc(STATE_LABEL[B.status] || B.status)}</b></div><div><small>Funding</small><b>${esc(STATE_LABEL[B.fundingStatus] || B.fundingStatus)}</b></div>
    <div><small>Deadline</small><b>${day(B.deadline)}</b></div><div><small>${B.security ? 'Reports' : 'Positions'}</small><b>${B.security ? '—' : `${B.accepted || 0} / ${B.positions}`}</b></div>
    <div><small>Applicants</small><b>${B.applicants || 0}</b></div><div><small>Approved</small><b>${B.approved || 0}</b></div></div>
    <p class="muted" style="font-size:12.5px;margin:12px 0 0">Ref <span class="mono-s">${esc(B.ref)}</span> · posted ${day(B.publishedAt || B.createdAt)}</p></div>`);
  return parts.join('');
}

function sponsorCard() {
  const s = B.status, cfg = S.config || {};
  const head = (t, p) => `<h3>${t}</h3><p class="muted" style="font-size:14px">${p}</p>`;
  if (s === 'draft') return `<div class="card side-card">${head('Draft', 'Only you can see this. Edit anything, then confirm the reward and fee to move to funding.')}
    <div class="stack"><button class="btn btn-primary" type="button" id="confirm-terms">${icon('check')} Confirm terms and fee</button><a class="btn" href="./post.html?edit=${encodeURIComponent(B.ref)}">${icon('pen')} Edit listing</a><button class="btn btn-ghost" type="button" data-sp="cancel">${icon('trash')} Delete draft</button></div></div>`;
  if (s === 'awaiting_funding') {
    if (B.fundingStatus === 'funding_pending') return `<div class="card side-card" id="fund-wait">${head('Funding submitted', 'Checking the payment: sender, recipient, exact amount and confirmation. Xeris wallet payments are confirmed automatically, usually within a minute. Manual transfers are checked by an administrator who did not submit them.')}<div class="loading-line" style="margin-top:10px"></div><p class="muted" id="fund-wait-note" style="font-size:13px;margin:10px 0 0"></p></div>`;
    if (B.fundingStatus === 'funded') {
      const secWait = B.security && !B.security.authorization?.verified;
      return `<div class="card side-card">${head('Funded', secWait ? 'Funding is verified. An administrator still has to verify the written security-testing authorization before this program can publish.' : 'Funding is verified. Publish to open the bounty to contributors.')}
        <div class="stack"><button class="btn btn-primary" type="button" data-sp="publish" ${secWait ? 'disabled' : ''}>${icon('rocket')} Publish now</button><button class="btn btn-ghost" type="button" data-sp="cancel">${icon('close')} Cancel and request refund</button></div></div>`;
    }
    const tw = cfg.treasuryWallet;
    const methods = [
      ['test', 'Test payment', 'Test transaction — no real value. For trying the full flow.', cfg.testPayments],
      ['xeris', 'Pay with Xeris Wallet', `Pending until independently confirmed. Your wallet asks you to approve sending ${money(B.total.gross)} to the BOUNTY treasury; the network confirmation is checked automatically.`, cfg.xerisPayments && !!tw && B.total.gross.currency === 'XRS'],
      ['manual', 'Manual transfer', `Manually verified — not automated escrow. Send ${money(B.total.gross)} to the treasury yourself, then paste the transaction hash.`, !!tw],
    ];
    const first = methods.find((m) => m[3] && m[0] === 'xeris') || methods.find((m) => m[3]);
    return `<div class="card side-card">${head('Fund this bounty', `Fund the full ${money(B.total.gross)} before publishing. BOUNTY never asks for your seed phrase or private key and never moves funds from your wallet.`)}
      <form class="inline-form" id="fundform" novalidate>
        <div class="method-pick" role="radiogroup" aria-label="Payment method">${methods.map(([k, t, d, on]) => `<label class="method${on ? '' : ' disabled'}${first && first[0] === k ? ' on' : ''}"><input type="radio" name="method" value="${k}" ${on ? '' : 'disabled'} ${first && first[0] === k ? 'checked' : ''}><span><b>${t}${on ? '' : ' · unavailable'}</b><small>${esc(d)}</small></span></label>`).join('')}</div>
        <div id="manual-fields" ${first && first[0] === 'manual' ? '' : 'hidden'}>
          ${tw ? `<div class="field"><label>Treasury address</label><div class="addr-box"><span>${esc(tw)}</span><button class="btn sm btn-ghost" type="button" id="copy-tw" aria-label="Copy treasury address">${icon('copy')}</button></div><span class="help">Send exactly ${money(B.total.gross)}. Check the address in your wallet before you confirm.</span></div>` : ''}
          ${field('txHash', 'Transaction hash', { req: true, ph: 'Paste the signature of your transfer' })}
          ${field('payerWallet', 'Sending address', { ph: 'Defaults to your signed-in wallet' })}
          ${field('evidence', 'Notes for the verifier', { area: true, ph: 'Anything that helps verify the payment' })}
        </div>
        ${first ? `<button class="btn btn-primary" type="submit">${icon('coin')} ${first[0] === 'test' ? 'Fund with test payment' : 'Submit funding'}</button>` : '<p class="notice">No payment method is available on this deployment yet.</p>'}
      </form>
      <div class="stack"><button class="btn btn-ghost" type="button" id="to-draft">${icon('pen')} Back to draft to edit</button></div></div>`;
  }
  const live = ['open', 'in_progress', 'under_review'].includes(s);
  if (live || s === 'paused' || s === 'disputed') return `<div class="card side-card">${head(STATE_LABEL[s], s === 'paused' ? 'New applications and submissions are paused. Work already approved still gets paid.' : s === 'disputed' ? 'An administrator is reviewing a dispute on this bounty.' : 'Review applications and submissions in the Manage panel. Approving work creates a payout obligation from the funded pool.')}
    <div class="stack">${live ? `<a class="btn btn-primary" href="#manage">${icon('grid')} Review work</a>` : ''}
    <div class="row-btns">${live ? `<button class="btn" type="button" data-sp="pause">${icon('pause')} Pause</button>` : ''}${s === 'paused' ? `<button class="btn btn-primary" type="button" data-sp="resume">${icon('play')} Resume</button>` : ''}
    ${live ? `<button class="btn" type="button" data-sp="complete">${icon('check')} Complete</button>` : ''}</div>
    ${s !== 'disputed' ? `<button class="btn btn-ghost" type="button" data-sp="cancel">${icon('close')} Cancel bounty</button>` : ''}</div></div>`;
  if (s === 'completed') return `<div class="card side-card">${head('Completed', 'This bounty is closed. Payment records stay in the ledger below.')}</div>`;
  return `<div class="card side-card">${head('Cancelled', 'This bounty was cancelled. Any unspent funding is refunded by an administrator after review.')}</div>`;
}

function contributorCard() {
  const V = B.viewer;
  if (B.security) {
    const open = B.status === 'open' || B.status === 'in_progress' || B.status === 'under_review';
    return `<div class="card side-card"><h3>${icon('shield')} Report a vulnerability</h3><p class="muted" style="font-size:14px">Reports are private. Only the program owner and their reviewers can read them. Test only the listed assets and follow the rules.</p>
      <div class="stack">${open ? `<a class="btn btn-primary" href="./report.html?bounty=${encodeURIComponent(B.ref)}">${icon('lock')} Submit a private report</a>` : `<p class="notice">This program is ${esc(STATE_LABEL[B.status])}.</p>`}<a class="btn btn-ghost" href="./report.html">${icon('doc')} My reports</a></div></div>`;
  }
  if (!V.signedIn) return `<div class="card side-card"><h3>Work on this bounty</h3><p class="muted" style="font-size:14px">Sign in with your Xeris Wallet to ${B.claimMode === 'claim' ? 'claim' : 'apply for'} this bounty. Signing in is a message, not a transaction.</p><div class="stack"><button class="btn btn-primary" type="button" id="signin">${icon('wallet')} Sign in to ${B.claimMode === 'claim' ? 'claim' : 'apply'}</button></div></div>`;
  if (V.mine) {
    const a = V.mine.application;
    const t = { pending: 'Application sent', accepted: 'You are on this bounty', rejected: 'Not selected', withdrawn: 'Withdrawn' }[a.status];
    return `<div class="card side-card"><h3>${t}</h3><p class="muted" style="font-size:14px">${a.status === 'accepted' ? 'Submit your work in the Your work panel. You can revise if the sponsor asks.' : a.status === 'pending' ? 'The sponsor will review your application.' : 'You can still browse other open bounties.'}</p><div class="stack"><a class="btn" href="#mywork">${icon('target')} Your work</a></div></div>`;
  }
  if (V.canApply) return `<div class="card side-card"><h3>${B.claimMode === 'claim' ? 'Claim this bounty' : 'Apply'}</h3><p class="muted" style="font-size:14px">${B.claimMode === 'claim' ? 'Claims are accepted immediately while positions are free.' : 'Tell the sponsor why you are a good fit. They accept contributors up to the number of positions.'}</p>
    <form class="inline-form" id="applyform" novalidate>${field('proposal', B.claimMode === 'claim' ? 'Short plan' : 'Your proposal', { area: true, req: B.claimMode !== 'claim', ph: 'Your approach, relevant experience, and when you can deliver.' })}
    <button class="btn btn-primary" type="submit">${icon('send')} ${B.claimMode === 'claim' ? 'Claim it' : 'Send application'}</button></form></div>`;
  const why = B.status !== 'open' ? `This bounty is ${esc(STATE_LABEL[B.status] || B.status).toLowerCase()}.` : (B.accepted >= B.positions ? 'All positions are filled.' : 'Applications are not available for your account.');
  return `<div class="card side-card"><h3>Not accepting applications</h3><p class="muted" style="font-size:14px">${why}</p><div class="stack"><a class="btn" href="./bounties.html">${icon('search')} Find open bounties</a></div></div>`;
}

/* ---------- wiring ---------- */
function wireMain() {
  const V = B.viewer;
  if (V.isSponsor || V.canReview) {
    const tabs = $('#mtabs'), panels = [...$('#mpanels').children];
    const keep = sponsorTab;
    const t = cubeTabs(tabs, panels, (i) => { sponsorTab = i; });
    if (keep && keep < panels.length) t.go(keep);
  }
  const sf = $('#subform');
  if (sf) {
    const up = uploader($('#sub-files'), 'submission');
    sf.onsubmit = async (e) => {
      e.preventDefault();
      if (up.busy()) { toast('Wait for uploads to finish.', 'info'); return; }
      const d = Object.fromEntries(new FormData(sf));
      const links = String(d.links || '').split(/\s+/).map((x) => x.trim()).filter(Boolean);
      const btn = $('button[type="submit"]', sf);
      const r = await act(btn, async () => {
        try { return await post(`/bounties/${encodeURIComponent(B.ref)}/submissions`, { description: d.description, links, fileIds: up.ids() }); }
        catch (ex) { fieldError(sf, ex); throw ex; }
      });
      if (r) { confetti(innerWidth / 2, innerHeight / 3, 90); toast(`Submitted. Receipt ${r.submission.receipt}`, 'ok', 7000); refresh(); }
    };
  }
  const wd = $('#withdraw');
  if (wd) wd.onclick = async () => {
    if (!(await confirmModal({ title: 'Withdraw?', body: 'Your place is released for someone else. This cannot be undone.', cta: 'Withdraw', danger: true, icon: 'alert' }))) return;
    if (await act(wd, () => post(`/applications/${B.viewer.mine.application.id}/withdraw`), 'Withdrawn.')) refresh();
  };
  wireRowActions($('#b-main'));
}

function wireRowActions(root) {
  $$('[data-confirm-receipt]', root).forEach((b) => { b.onclick = async () => {
    const d = await modalForm({ title: 'Confirm receipt', ic: 'check', cta: 'Confirm', intro: 'Check your wallet and enter the exact amount you received. A mismatch is flagged for an administrator.',
      fields: field('actualAmount', 'Amount received', { req: true, ph: 'e.g. 90' }),
      submit: (x) => post(`/payments/${encodeURIComponent(b.dataset.confirmReceipt)}/confirm-receipt`, x) });
    if (d) { toast('Thanks. Receipt recorded.', 'ok'); refresh(); }
  }; });
  $$('[data-dispute-sub]', root).forEach((b) => { b.onclick = async () => { if (await disputeModal({ bounty: B.ref, submissionId: Number(b.dataset.disputeSub), payment: b.dataset.pay || '' })) refresh(); }; });
  $$('[data-dispute-pay]', root).forEach((b) => { b.onclick = async () => { if (await disputeModal({ bounty: B.ref, payment: b.dataset.disputePay })) refresh(); }; });
  $$('[data-rev]', root).forEach((b) => { b.onclick = async () => {
    const action = b.dataset.rev, id = b.dataset.id;
    let note = '';
    if (action === 'reject' || action === 'revision') {
      note = await noteModal({ title: action === 'reject' ? 'Reject submission' : 'Request a revision', label: action === 'reject' ? 'Reason' : 'What needs to change', cta: action === 'reject' ? 'Reject' : 'Request revision', danger: action === 'reject', min: 10, ic: action === 'reject' ? 'close' : 'refresh', intro: 'The contributor sees this note. Be specific and reference the acceptance checklist.' });
      if (!note) return;
    }
    if (action === 'approve' && !(await confirmModal({ title: 'Approve this work?', body: `Approving creates a payout obligation of ${money(B.perPosition.reward)} for this contributor from the funded pool.`, cta: 'Approve', icon: 'check' }))) return;
    const r = await act(b, () => post(`/submissions/${id}/review`, { action, note }), { start_review: 'Marked under review.', approve: 'Approved. Payout created.', reject: 'Submission rejected.', revision: 'Revision requested.' }[action]);
    if (r) { if (action === 'approve') confetti(innerWidth / 2, innerHeight / 3, 120); refresh(); }
  }; });
  $$('[data-release]', root).forEach((b) => { b.onclick = async () => {
    if (!(await confirmModal({ title: 'Release test payment?', body: 'Test transaction — no real value. The payout is marked paid immediately.', cta: 'Release', icon: 'coin' }))) return;
    if (await act(b, () => post(`/payments/${encodeURIComponent(b.dataset.release)}/record`, { method: 'test' }), 'Test payment released.')) { confetti(); refresh(); }
  }; });
  $$('[data-app]', root).forEach((b) => { b.onclick = async () => {
    const decision = b.dataset.app;
    let note = '';
    if (decision === 'reject') { note = await noteModal({ title: 'Decline application', label: 'Note to the applicant', cta: 'Decline', danger: true, ic: 'close' }); if (note === null) return; }
    if (await act(b, () => post(`/applications/${b.dataset.id}/decision`, { decision, note }), decision === 'accept' ? 'Contributor accepted.' : 'Application declined.')) refresh();
  }; });
}

function wireSide() {
  const si = $('#signin');
  if (si) si.onclick = async () => { if (await requireSignIn('Sign in to apply for bounties.')) refresh(); };
  const af = $('#applyform');
  if (af) af.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('button[type="submit"]', af);
    const r = await act(btn, async () => { try { return await post(`/bounties/${encodeURIComponent(B.ref)}/applications`, { proposal: af.proposal.value.trim() }); } catch (ex) { fieldError(af, ex); throw ex; } });
    if (r) { toast(r.application.status === 'accepted' ? 'Claimed. Submit your work when it is ready.' : 'Application sent.', 'ok'); confetti(innerWidth / 2, innerHeight / 3, 80); refresh(); }
  };
  const ct = $('#confirm-terms');
  if (ct) ct.onclick = async () => {
    const d = await modalForm({ title: 'Confirm reward and fee', ic: 'coin', cta: 'Confirm and continue to funding',
      intro: 'These amounts are locked once you confirm. You can go back to draft before funding if something is wrong.',
      fields: `${moneyTable()}<label class="cbx" style="margin-top:10px"><input type="checkbox" name="acceptFee"><span>I accept the ${(B.feeBps / 100).toLocaleString('en-US')}% platform fee and understand rewards are paid after approval. This is not automated escrow.</span></label>`,
      submit: (x) => { if (!x.acceptFee) throw new Error('Tick the box to accept the fee.'); return post(`/bounties/${encodeURIComponent(B.ref)}/confirm-terms`, { acceptFee: true }); } });
    if (d) { toast('Terms confirmed. Fund the bounty to publish it.', 'ok'); refresh(); }
  };
  if ($('#fund-wait') && B.viewer.isSponsor) {
    get(`/bounties/${encodeURIComponent(B.ref)}/payments`).then((r) => {
      const p = r.payments.find((x) => x.kind === 'funding' && x.status === 'funding_pending');
      if (!p) return;
      $('#fund-wait-note').textContent = p.method === 'xeris' ? `Transaction ${p.txHash.slice(0, 10)}… · checking the Xeris network` : 'Waiting for an administrator to verify the transfer.';
      if (p.method === 'xeris') watchPayment(p.ref, { onDone: (np) => { toast(np.status === 'funded' ? 'Funding confirmed on the Xeris network. You can publish now.' : `Funding is ${np.status}.`, np.status === 'funded' ? 'ok' : 'bad', 7000); refresh(); } });
    }).catch(() => {});
  }
  const td = $('#to-draft');
  if (td) td.onclick = async () => { if (await act(td, () => post(`/bounties/${encodeURIComponent(B.ref)}/back-to-draft`), 'Back to draft.')) refresh(); };
  const cw = $('#copy-tw');
  if (cw) cw.onclick = (e) => copyText(S.config.treasuryWallet, e.currentTarget);
  const ff = $('#fundform');
  if (ff) {
    const key = idemKey();
    const sync = () => {
      const m = ff.querySelector('input[name="method"]:checked')?.value;
      $$('.method', ff).forEach((l) => l.classList.toggle('on', l.querySelector('input').checked));
      const mf = $('#manual-fields'); if (mf) mf.hidden = m !== 'manual';
      const sb = $('button[type="submit"]', ff); if (sb) sb.lastChild.textContent = { test: ' Fund with test payment', xeris: ` Pay ${money(B.total.gross)} with Xeris Wallet`, manual: ' Submit funding for verification' }[m] || ' Submit';
    };
    $$('input[name="method"]', ff).forEach((r) => r.addEventListener('change', sync)); sync();
    if (pendingTx(`fund:${B.ref}`)) { const x = ff.querySelector('input[value="xeris"]'); if (x && !x.disabled) { x.checked = true; sync(); } toast('A wallet payment for this bounty was sent but not recorded. Press "Pay" to record it (it will not send again).', 'info', 9000); }
    ff.onsubmit = async (e) => {
      e.preventDefault();
      const method = ff.querySelector('input[name="method"]:checked')?.value;
      const body = { method, idempotencyKey: key };
      if (method === 'manual') Object.assign(body, { txHash: ff.txHash.value.trim(), payerWallet: ff.payerWallet.value.trim(), evidence: ff.evidence.value.trim() });
      if (method === 'xeris') {
        const slot = `fund:${B.ref}`;
        let sent = pendingTx(slot);
        if (!sent) {
          const ok = await confirmModal({ title: `Send ${Number(B.total.gross.display).toLocaleString('en-US')} ${B.currency}?`, body: `Your Xeris Wallet will ask you to approve sending exactly ${B.total.gross.display} ${B.currency} to the BOUNTY treasury (${S.config.treasuryWallet}). Check the amount and address in the wallet popup before you approve.`, cta: 'Open wallet', icon: 'wallet' });
          if (!ok) return;
          const btn = $('button[type="submit"]', ff); btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
          try { sent = await payWithWallet({ slot, to: S.config.treasuryWallet, units: B.total.gross.units }); }
          catch (ex) { toast(/reject|denied|cancel/i.test(ex.message) ? 'Cancelled in the wallet. Nothing was sent.' : ex.message, 'bad', 7000); return; }
          finally { btn.removeAttribute('aria-busy'); btn.disabled = false; }
        }
        Object.assign(body, { txHash: sent.signature, payerWallet: sent.from, idempotencyKey: `xeris-${sent.signature.slice(0, 40)}` });
      }
      const r = await act($('button[type="submit"]', ff), async () => { try { return await post(`/bounties/${encodeURIComponent(B.ref)}/fund`, body, { 'Idempotency-Key': body.idempotencyKey }); } catch (ex) { fieldError(ff, ex); throw ex; } });
      if (method === 'xeris' && r) clearPendingTx(`fund:${B.ref}`);
      if (method === 'xeris' && !r) toast('Your payment was sent but could not be recorded yet. Press the button again to retry recording; it will not send twice.', 'bad', 9000);
      if (r) { toast(r.payment.status === 'funded' ? (method === 'test' ? 'Funded with a test payment. You can publish now.' : 'Payment confirmed on the Xeris network. You can publish now.') : method === 'xeris' ? 'Payment sent. Waiting for network confirmation; this page updates automatically.' : 'Funding submitted. An administrator will verify it.', 'ok', 7000); refresh(); }
    };
  }
  $$('[data-sp]', $('#b-side')).forEach((b) => { b.onclick = async () => {
    const a = b.dataset.sp, path = `/bounties/${encodeURIComponent(B.ref)}/${a}`;
    if (a === 'publish') { if (await act(b, () => post(path), 'Published. Your bounty is live.')) { confetti(); refresh(); } return; }
    if (a === 'resume') { if (await act(b, () => post(path), 'Resumed.')) refresh(); return; }
    if (a === 'complete') {
      if (!(await confirmModal({ title: 'Complete this bounty?', body: 'No new applications or submissions will be accepted. Approved payouts still get paid. Unspent funds can be refunded by an administrator.', cta: 'Complete', icon: 'check' }))) return;
      if (await act(b, () => post(path), 'Bounty completed.')) refresh(); return;
    }
    const reason = await noteModal({ title: a === 'pause' ? 'Pause bounty' : 'Cancel bounty', label: 'Reason', cta: a === 'pause' ? 'Pause' : 'Cancel bounty', danger: a === 'cancel', ic: a === 'pause' ? 'pause' : 'alert',
      intro: a === 'cancel' ? 'Cancelling cannot be undone. Contributors are notified. Approved payouts are still owed.' : 'Contributors are notified. You can resume at any time.' });
    if (reason === null) return;
    if (await act(b, () => post(path, { reason }), a === 'pause' ? 'Paused.' : 'Cancelled.')) refresh();
  }; });
}

/* ---------- sponsor panels ---------- */
async function loadSponsorPanels() {
  const R = encodeURIComponent(B.ref);
  const jobs = [];
  if (!B.security) {
    jobs.push(get(`/bounties/${R}/applications`).then((r) => { $('#p-apps').innerHTML = appsHtml(r.applications); }).catch((e) => { $('#p-apps').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }));
    jobs.push(get(`/bounties/${R}/submissions`).then((r) => { $('#p-subs').innerHTML = r.submissions.length ? r.submissions.slice().reverse().map((s) => submissionCard(s, { review: true })).join('') : '<p class="muted">No submissions yet.</p>'; badge(1, r.submissions.filter((s) => ['submitted', 'under_review'].includes(s.status)).length); }).catch((e) => { $('#p-subs').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }));
  } else {
    jobs.push(get('/me/dashboard').then((r) => {
      const list = (r.sponsor.reports || []).filter((x) => x.bounty_ref === B.ref);
      $('#p-reports').innerHTML = list.length ? list.map((x) => `<a class="rowcard" href="./report.html?id=${encodeURIComponent(x.ref)}" style="text-decoration:none;color:inherit"><div class="top"><div class="who">${icon('bug')}<b>${esc(x.title)}</b></div><span>${x.final_severity || x.suggested_severity ? `<span class="sev ${esc(x.final_severity || x.suggested_severity)}">${esc(x.final_severity || x.suggested_severity)}</span>` : ''} ${pill(x.status)}</span></div><div class="meta"><span class="mono-s">${esc(x.ref)}</span><span>${when(x.created_at)}</span></div></a>`).join('') : '<p class="muted">No reports yet. Reports are private and appear here when researchers submit them.</p>';
      badge(0, list.filter((x) => ['submitted', 'triaging', 'needs_info'].includes(x.status)).length);
    }).catch((e) => { $('#p-reports').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }));
  }
  jobs.push(get(`/bounties/${R}/payments`).then((r) => { $('#p-payments').innerHTML = paymentsHtml(r.payments); }).catch((e) => { $('#p-payments').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }));
  if (B.viewer.isSponsor) jobs.push(get(`/bounties/${R}/reviewers`).then((r) => { $('#p-reviewers').innerHTML = reviewersHtml(r.reviewers); wireReviewers(); }).catch((e) => { $('#p-reviewers').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }));
  await Promise.all(jobs);
  wireRowActions($('#manage'));
  if (!B.security) { const apps = $$('[data-app="accept"]', $('#p-apps')).length; badge(0, apps); }
}
function badge(i, n) {
  const b = $$('#mtabs button')[i]; if (!b) return;
  b.querySelector('.n')?.remove();
  if (n) b.insertAdjacentHTML('beforeend', `<span class="n">${n}</span>`);
}

function appsHtml(list) {
  if (!list.length) return `<p class="muted">No applications yet.${B.status === 'open' ? ' Share the link to find contributors.' : ''}</p>`;
  return list.map((a) => `<div class="rowcard"><div class="top"><div class="who">${ava(a.contributor.name)}<b>${esc(a.contributor.name)}</b>${a.contributor.isDemo ? '<span class="chip test">Demo</span>' : ''}</div>${pill(a.status)}</div>
    <div class="meta"><span class="mono-s">${esc(shortAddr(a.contributor.wallet))}</span><span>${a.contributor.approvedCount} approved submission${a.contributor.approvedCount === 1 ? '' : 's'}</span><span>${when(a.createdAt)}</span>${a.contributor.skills?.length ? `<span>${a.contributor.skills.slice(0, 4).map(esc).join(' · ')}</span>` : ''}</div>
    ${a.proposal ? `<div class="note">${esc(a.proposal)}</div>` : ''}${a.decisionNote ? `<div class="note warn">${esc(a.decisionNote)}</div>` : ''}
    ${a.status === 'pending' && B.viewer.isSponsor ? `<div class="acts"><button class="btn sm btn-primary" type="button" data-app="accept" data-id="${a.id}">${icon('check')} Accept</button><button class="btn sm btn-ghost" type="button" data-app="reject" data-id="${a.id}">Decline</button></div>` : ''}</div>`).join('');
}

function paymentsHtml(list) {
  if (!list.length) return '<p class="muted">No payments yet.</p>';
  return list.map((p) => `<div class="rowcard"><div class="top"><div class="who">${icon(p.kind === 'funding' ? 'wallet' : p.kind === 'refund' ? 'refresh' : 'coin')}<b>${esc(p.kind[0].toUpperCase() + p.kind.slice(1))} · ${money(p.expected)}</b></div>${pill(p.status)}</div>
    <div class="meta"><span class="mono-s">${esc(p.ref)}</span>${p.recipientName ? `<span>to ${esc(p.recipientName)}</span>` : ''}<span>${when(p.createdAt)}</span>${p.kind === 'funding' && p.fee ? `<span>fee ${money(p.fee)}</span>` : ''}</div>
    <span class="label-line ${p.isTest ? 'test' : ''}">${esc(p.label)}</span>
    ${p.txHash ? `<span class="mono-s">tx ${esc(p.txHash)}</span>` : ''}
    <details><summary class="muted" style="cursor:pointer;font-size:13px">History</summary>${eventsList(p.events)}</details>
    ${['payout_pending', 'funding_pending'].includes(p.status) && B.viewer.isSponsor ? `<div class="acts"><button class="btn sm btn-ghost" type="button" data-dispute-pay="${esc(p.ref)}">${icon('flag')} Dispute</button></div>` : ''}</div>`).join('');
}

function reviewersHtml(list) {
  return `<p class="muted" style="font-size:14px">Reviewers can read ${B.security ? 'private reports and triage them' : 'applications and review submissions'}. They cannot fund, publish, cancel or approve payouts.</p>
    ${list.map((r) => `<div class="rowcard"><div class="top"><div class="who">${ava(r.name)}<b>${esc(r.name)}</b><span class="mono-s muted">${esc(shortAddr(r.wallet))}</span></div><button class="btn sm btn-ghost" type="button" data-rm-rev="${r.id}">${icon('trash')} Remove</button></div></div>`).join('') || '<p class="muted">No reviewers yet.</p>'}
    <form class="inline-form" id="revform" novalidate><div class="row">${field('wallet', 'Reviewer wallet address', { req: true, ph: 'Their Xeris address (they must have signed in once)' })}</div><button class="btn sm" type="submit" style="justify-self:start">${icon('plus')} Add reviewer</button></form>`;
}
function wireReviewers() {
  const f = $('#revform');
  if (f) f.onsubmit = async (e) => { e.preventDefault(); if (await act($('button', f), () => post(`/bounties/${encodeURIComponent(B.ref)}/reviewers`, { wallet: f.wallet.value.trim() }), 'Reviewer added.')) { sponsorTab = $$('#mtabs button').length - 1; refresh(); } };
  $$('[data-rm-rev]').forEach((b) => { b.onclick = async () => { if (await act(b, () => del(`/bounties/${encodeURIComponent(B.ref)}/reviewers/${b.dataset.rmRev}`), 'Reviewer removed.')) { sponsorTab = $$('#mtabs button').length - 1; refresh(); } }; });
}

/* ---------- init ---------- */
if (!ref) notFound(null);
else load();
boot();
let who;
onSession((st) => { const id = st.user?.id || null; if (who !== undefined && id !== who && B) load({ quiet: true }); who = id; });
