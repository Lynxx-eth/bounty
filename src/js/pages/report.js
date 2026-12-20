/* Security reports.
   ?bounty=<ref>  program rules + private report form
   ?id=<ref>      the report, private thread, triage (owner / reviewers), reward, payout
   (none)         my reports and the reports on programs I own or review */
import { boot, gsap } from '../core/site.js';
import { $, $$, RM, esc, toast, confetti } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { get, post, qs } from '../core/api.js';
import { loadSession, onSession, requireSignIn } from '../core/session.js';
import { pill, money, testChip, when, day, bountyUrl, STATE_LABEL } from '../core/ui.js';
import { act, uploader, fileLinks, field, fieldError, disputeModal } from '../core/widgets.js';
import { shieldScene } from '../three/shield.js';

const P = new URLSearchParams(location.search);
const bountyRef = P.get('bounty'), reportRef = P.get('id');
const scene = shieldScene($('#shield-stage'));
const body = $('#r-body');
const SEV = ['critical', 'high', 'medium', 'low', 'informational'];
const sevTag = (s) => (s ? `<span class="sev ${esc(s)}">${esc(s)}</span>` : '');
const VULNS = ['Access control', 'Authentication', 'Injection', 'Cross-site scripting', 'Cross-site request forgery', 'Server-side request forgery', 'Business logic', 'Information disclosure', 'Cryptography', 'Smart contract logic', 'Reentrancy', 'Denial of service (non-volumetric)', 'Misconfiguration', 'Other'];

function hero({ meta = '', title, lead = '', ctas = '' }) {
  $('#r-meta').innerHTML = meta; $('#r-title').innerHTML = title; $('#r-lead').innerHTML = lead; $('#r-ctas').innerHTML = ctas;
}
function fail(e, back = './report.html') {
  hero({ title: e.status === 404 ? 'Not found.' : 'Could not load this.', lead: esc(e.status === 404 ? 'It does not exist, or you do not have access. Reports are visible only to the researcher, the program owner and designated reviewers.' : e.message), ctas: `<a class="btn btn-primary lg" href="${back}">${icon('arrow')} Back</a>` });
  body.innerHTML = '';
  scene && scene.setSeverity('high');
}
const animateIn = () => { if (!RM) gsap.from(body.children, { y: 40, opacity: 0, duration: 0.8, ease: 'expo.out', stagger: 0.06 }); };

/* ---------- ?bounty=: rules + form ---------- */
async function programForm() {
  let B;
  try { B = (await get(`/bounties/${encodeURIComponent(bountyRef)}`)).bounty; } catch (e) { fail(e, './bounties.html'); return; }
  if (!B.security) { fail({ status: 0, message: 'This bounty is not a security program. Apply from the bounty page instead.' }, bountyUrl(B.ref)); return; }
  const s = B.security;
  hero({ meta: `<span class="chip sec">${icon('shield')} Security program</span> ${pill(B.status)} ${B.isTest ? testChip() : ''}`,
    title: esc(B.title), lead: `Owner: <b>${esc(s.authorization?.ownerName || B.sponsorName)}</b> · up to <b>${money(B.perPosition.reward)}</b> per valid report · ${s.authorization?.verified ? 'authorization verified by a BOUNTY administrator' : 'authorization not yet verified'}`,
    ctas: `<a class="btn btn-primary lg" href="#rform">${icon('lock')} Write a report</a><a class="btn btn-ghost lg" href="${bountyUrl(B.ref)}">${icon('doc')} Full program</a>` });
  const S = await loadSession();
  const open = ['open', 'in_progress', 'under_review'].includes(B.status);
  body.innerHTML = `<div class="b-layout"><div>
    <div class="card b-card"><h3>${icon('target')} Rules before you start</h3>
      <div class="sec-block" style="margin-top:0"><h4>In scope (test only these)</h4><div class="scope-list">${s.assets.map((a) => `<div class="scope-item">${icon('target')}<span><b>${esc(a.asset)}</b><small>${esc(a.type.replace(/_/g, ' '))}${a.notes ? ` · ${esc(a.notes)}` : ''}</small></span></div>`).join('')}</div></div>
      ${[['Out of scope', s.exclusions], ['Permitted testing', s.testingPermissions], ['Data handling', s.dataHandling], ['Safe harbor', s.safeHarbor], ['Disclosure', s.disclosure], ['Severity criteria', s.severityCriteria]].map(([t, v]) => (v ? `<div class="sec-block"><h4>${t}</h4><p class="prose">${esc(v)}</p></div>` : '')).join('')}
    </div>
    <div class="card b-card" id="rform"><h3>${icon('lock')} Private report</h3>
      ${!S.user ? `<div class="gate" style="padding:20px 0"><p class="muted">Sign in to submit a report. Your report is linked to your wallet so the owner can reward you.</p><button class="btn btn-primary" type="button" id="si">${icon('wallet')} Sign in</button></div>`
      : B.viewer.isSponsor || B.viewer.isReviewer ? '<p class="notice">You own or review this program, so you cannot report to it.</p>'
      : !open ? `<p class="notice">This program is ${esc(STATE_LABEL[B.status] || B.status)} and is not accepting reports.</p>`
      : `<form class="inline-form" id="rf" novalidate>
        ${field('title', 'Title', { req: true, ph: 'Short summary, e.g. IDOR on /api/orders exposes other users’ orders', attrs: 'maxlength="160"' })}
        <div class="row2">
          <div class="field"><label for="mf-asset">Affected asset</label><div class="input"><select id="mf-asset" name="asset" data-f="asset">${s.assets.map((a) => `<option value="${esc(a.asset)}">${esc(a.asset)}</option>`).join('')}</select></div><span class="err"></span></div>
          <div class="field"><label for="mf-sev">Suggested severity</label><div class="input"><select id="mf-sev" name="suggestedSeverity" data-f="suggestedSeverity">${SEV.map((x) => `<option value="${x}" ${x === 'medium' ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select></div><span class="err"></span></div>
        </div>
        <div class="row2">${field('component', 'Component or endpoint', { ph: 'e.g. /api/orders/:id' })}${field('version', 'Version or commit', { ph: 'e.g. v2.3.1 or a1b2c3d' })}</div>
        <div class="row2">${field('vulnCategory', 'Vulnerability category', { req: true, ph: 'e.g. Access control', attrs: 'list="vulns"' })}${field('contact', 'Contact method', { ph: 'How the owner can reach you' })}</div>
        <datalist id="vulns">${VULNS.map((v) => `<option value="${v}">`).join('')}</datalist>
        ${field('description', 'Description', { area: true, req: true, ph: 'What the issue is and where it lives (at least 40 characters).' })}
        ${field('reproSteps', 'Steps to reproduce', { area: true, req: true, ph: '1. …\n2. …\n3. …' })}
        <div class="row2">${field('expected', 'Expected behaviour', { area: true })}${field('observed', 'Observed behaviour', { area: true })}</div>
        ${field('impact', 'Impact', { area: true, req: true, ph: 'What an attacker could do, to whom, and under what conditions.' })}
        ${field('remediation', 'Suggested fix', { area: true })}
        <div class="field"><label>Proof of concept files</label><div id="rfiles"></div><span class="help">Stored privately. Never include other people's personal data.</span></div>
        <label class="cbx"><input type="checkbox" name="acknowledge" data-f="acknowledge"><span>I tested only the listed assets, followed the program rules and data-handling instructions, did not access or keep other people's data, and will not disclose this before the program allows it.</span></label>
        <button class="btn btn-primary lg" type="submit">${icon('send')} Submit privately</button>
      </form>`}
    </div></div>
    <aside class="b-side"><div class="card side-card"><h3>${icon('shield')} How this works</h3><ol class="rules-list">
      <li>You submit privately. Only the owner and their reviewers can read it.</li><li>They triage it: accepted, needs info, duplicate, out of scope or rejected.</li>
      <li>Accepted reports get a reward up to ${money(B.perPosition.reward)}, set by the owner from the funded pool.</li><li>The reward is marked paid only after it is verified.</li></ol>
      <p class="muted" style="font-size:13px;margin:12px 0 0">BOUNTY does not grant permission to test anything. Authorization comes from the asset owner.</p></div></aside></div>`;
  $('#si')?.addEventListener('click', async () => { if (await requireSignIn('Sign in to submit a private report.')) programForm(); });
  const rf = $('#rf');
  if (rf) {
    const up = uploader($('#rfiles'), 'report');
    rf.onsubmit = async (e) => {
      e.preventDefault();
      if (up.busy()) { toast('Wait for uploads to finish.', 'info'); return; }
      const d = Object.fromEntries([...rf.querySelectorAll('[name]')].map((el) => [el.name, el.type === 'checkbox' ? el.checked : el.value.trim()]));
      if (!d.acknowledge) { toast('Confirm the testing rules before submitting.', 'bad'); return; }
      const r = await act($('button[type="submit"]', rf), async () => { try { return await post(`/bounties/${encodeURIComponent(B.ref)}/reports`, { ...d, fileIds: up.ids() }); } catch (ex) { fieldError(rf, ex); throw ex; } });
      if (r) { scene && scene.pulse(); confetti(innerWidth / 2, innerHeight / 3, 80); toast('Report submitted privately.', 'ok'); setTimeout(() => { location.href = `./report.html?id=${encodeURIComponent(r.report.ref)}`; }, 700); }
    };
  }
  animateIn();
}

/* ---------- ?id=: one report ---------- */
async function reportView() {
  const S = await loadSession();
  if (!S.user) { hero({ title: 'Sign in to read this report.', lead: 'Reports are private. Sign in with the wallet that submitted it, or as the program owner or a reviewer.', ctas: `<button class="btn btn-primary lg" type="button" id="si">${icon('wallet')} Sign in</button>` }); body.innerHTML = ''; $('#si').onclick = async () => { if (await requireSignIn()) reportView(); }; return; }
  let R;
  try { R = (await get(`/reports/${encodeURIComponent(reportRef)}`)).report; } catch (e) { fail(e); return; }
  const V = R.viewer;
  scene && (scene.setSeverity(R.finalSeverity || R.suggestedSeverity), scene.setUnlocked(true));
  hero({ meta: `${pill(R.status)} ${sevTag(R.finalSeverity || R.suggestedSeverity)} ${R.bounty.isTest ? testChip() : ''} <span class="chip neutral">${icon('lock')} ${esc(R.disclosure || 'private')}</span>`,
    title: esc(R.title), lead: `Report <span class="mono-s">${esc(R.ref)}</span> to <a href="${bountyUrl(R.bounty.ref)}" style="color:var(--ice)">${esc(R.bounty.title)}</a> · by ${esc(R.researcher?.name || 'researcher')} · ${when(R.createdAt)}`,
    ctas: `<a class="btn btn-primary lg" href="#thread">${icon('chat')} Private thread</a><a class="btn btn-ghost lg" href="./report.html">${icon('doc')} All reports</a>` });
  const sec = (t, v) => (v ? `<div class="sec-block"><h4>${t}</h4><p class="prose">${esc(v)}</p></div>` : '');
  body.innerHTML = `<div class="b-layout"><div>
    <div class="card b-card"><h3>Details</h3>
      <div class="kv"><div><small>Asset</small><b style="overflow-wrap:anywhere">${esc(R.asset)}</b></div><div><small>Category</small><b>${esc(R.vulnCategory)}</b></div>${R.component ? `<div><small>Component</small><b>${esc(R.component)}</b></div>` : ''}${R.version ? `<div><small>Version</small><b>${esc(R.version)}</b></div>` : ''}
        <div><small>Suggested severity</small><b>${sevTag(R.suggestedSeverity)}</b></div><div><small>Final severity</small><b>${R.finalSeverity ? sevTag(R.finalSeverity) : 'Not set'}</b></div></div>
      ${sec('Description', R.description)}${sec('Steps to reproduce', R.reproSteps)}${sec('Expected', R.expected)}${sec('Observed', R.observed)}${sec('Impact', R.impact)}${sec('Suggested fix', R.remediation)}${sec('Contact', R.contact)}
      ${R.files.length ? `<div class="sec-block"><h4>Files</h4>${fileLinks(R.files)}</div>` : ''}
      ${R.severityRationale ? `<div class="sec-block"><h4>Triage rationale</h4><p class="prose">${esc(R.severityRationale)}</p></div>` : ''}
    </div>
    <div class="card b-card" id="thread"><h3>${icon('chat')} Private thread</h3>
      <div class="thread">${R.comments.length ? R.comments.map((c) => `<div class="msg ${c.mine ? 'mine' : ''}"><small>${esc(c.author)} · ${when(c.createdAt)}</small><p>${esc(c.body)}</p></div>`).join('') : '<p class="muted">No messages yet.</p>'}</div>
      <form class="inline-form" id="cf" novalidate style="margin-top:14px">${field('body', 'Message', { area: true, req: true, ph: V.isResearcher ? 'Answer questions or add information' : 'Ask the researcher for details' })}<button class="btn" type="submit" style="justify-self:start">${icon('send')} Send</button></form>
    </div></div>
    <aside class="b-side">
      ${V.isReviewer ? triageCard(R) : ''}
      ${V.isReviewer && ['accepted', 'resolved'].includes(R.status) && !R.payout ? rewardCard(R) : ''}
      <div class="card side-card"><h3>Reward</h3>${R.payout ? `<p>${money(R.payout.amount)} · ${pill(R.payout.status)}</p><p class="label-line ${R.payout.method === 'test' ? 'test' : ''}">${R.payout.method === 'test' ? 'Test transaction — no real value.' : R.payout.method === 'manual' ? 'Manually verified — not automated escrow.' : 'Pending until independently confirmed.'}</p>${V.isResearcher && R.payout.status === 'payout_pending' ? `<button class="btn sm btn-ghost" type="button" id="disp">${icon('flag')} Dispute</button>` : ''}`
        : `<p class="muted" style="font-size:14px">${['accepted', 'resolved'].includes(R.status) ? 'Accepted. The owner sets the reward, up to ' + money(R.bounty.maxReward) + '.' : 'Rewards are set after a report is accepted, up to ' + money(R.bounty.maxReward) + '.'}</p>`}
        ${R.payout && R.payout.status === 'payout_pending' && R.payout.method === 'test' && V.isReviewer ? `<div class="stack"><button class="btn btn-primary" type="button" id="release">${icon('coin')} Release test payment</button></div>` : ''}</div>
      ${R.bounty.severityCriteria ? `<div class="card side-card"><h3>Severity criteria</h3><p class="prose" style="font-size:14px">${esc(R.bounty.severityCriteria)}</p></div>` : ''}
    </aside></div>`;
  const cf = $('#cf');
  cf.onsubmit = async (e) => { e.preventDefault(); if (await act($('button', cf), async () => { try { return await post(`/reports/${encodeURIComponent(R.ref)}/comments`, { body: cf.elements.body.value.trim() }); } catch (ex) { fieldError(cf, ex); throw ex; } }, 'Message sent.')) reportView(); };
  const tf = $('#tf');
  if (tf) tf.onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries([...tf.querySelectorAll('[name]')].map((el) => [el.name, el.value.trim()]));
    if (!d.finalSeverity) delete d.finalSeverity;
    if (await act($('button[type="submit"]', tf), () => post(`/reports/${encodeURIComponent(R.ref)}/triage`, d), 'Triage saved.')) reportView();
  };
  const wf = $('#wf');
  if (wf) wf.onsubmit = async (e) => { e.preventDefault(); if (await act($('button', wf), () => post(`/reports/${encodeURIComponent(R.ref)}/reward`, { amount: wf.elements.amount.value.trim() }), 'Reward approved. Payout created.')) { confetti(); reportView(); } };
  $('#release')?.addEventListener('click', async (e) => { if (await act(e.currentTarget, () => post(`/payments/${encodeURIComponent(R.payout.ref)}/record`, { method: 'test' }), 'Test payment released.')) reportView(); });
  $('#disp')?.addEventListener('click', async () => { if (await disputeModal({ bounty: R.bounty.ref, payment: R.payout.ref })) reportView(); });
  animateIn();
}

function triageCard(R) {
  const next = { submitted: ['triaging', 'needs_info', 'accepted', 'duplicate', 'out_of_scope', 'rejected'], triaging: ['needs_info', 'accepted', 'duplicate', 'out_of_scope', 'rejected'], needs_info: ['triaging', 'accepted', 'duplicate', 'out_of_scope', 'rejected'], accepted: ['resolved'] }[R.status] || [];
  if (!next.length) return `<div class="card side-card"><h3>Triage</h3><p class="muted" style="font-size:14px">This report is ${esc(STATE_LABEL[R.status] || R.status)}. No further triage steps.</p></div>`;
  return `<div class="card side-card"><h3>${icon('eye')} Triage</h3><form class="inline-form" id="tf" novalidate>
    <div class="field"><label for="t-st">New status</label><div class="input"><select id="t-st" name="status">${next.map((s) => `<option value="${s}">${esc(STATE_LABEL[s] || s)}</option>`).join('')}</select></div></div>
    <div class="field"><label for="t-sev">Final severity</label><div class="input"><select id="t-sev" name="finalSeverity"><option value="">Keep / not set</option>${SEV.map((x) => `<option value="${x}" ${R.finalSeverity === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
    ${R.otherReports?.length ? `<div class="field"><label for="t-dup">Duplicate of</label><div class="input"><select id="t-dup" name="duplicateOf"><option value="">—</option>${R.otherReports.map((o) => `<option value="${esc(o.ref)}">${esc(o.ref)} · ${esc(o.title.slice(0, 40))}</option>`).join('')}</select></div></div>` : ''}
    <div class="field"><label for="t-disc">Disclosure</label><div class="input"><select id="t-disc" name="disclosure">${['private', 'coordinating', 'disclosed'].map((x) => `<option value="${x}" ${R.disclosure === x ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div>
    <div class="field"><label for="t-rat">Rationale</label><div class="input"><textarea id="t-rat" name="rationale" placeholder="Why this status and severity. The researcher sees this."></textarea></div></div>
    <button class="btn btn-primary" type="submit">${icon('check')} Save triage</button></form></div>`;
}
function rewardCard(R) {
  return `<div class="card side-card"><h3>${icon('coin')} Set reward</h3><p class="muted" style="font-size:14px">Up to ${money(R.bounty.maxReward)} from the funded pool. ${R.bounty.funded ? '' : 'The program must be funded first.'}</p>
    <form class="inline-form" id="wf" novalidate>${field('amount', `Reward (${R.bounty.currency})`, { req: true, value: R.bounty.maxReward?.display || '', attrs: 'inputmode="decimal"' })}<button class="btn btn-primary" type="submit">${icon('check')} Approve reward</button></form></div>`;
}

/* ---------- list ---------- */
async function list() {
  const S = await loadSession();
  const dash = S.user ? get('/me/dashboard').catch((e) => e) : null;
  let programs = [];
  try { programs = (await get(`/bounties${qs({ category: 'security', status: 'open' })}`)).bounties; } catch (e) { /* listed below */ }
  const progHtml = programs.length ? programs.map((b) => `<a class="rowcard" href="./report.html?bounty=${encodeURIComponent(b.ref)}" style="color:inherit;text-decoration:none"><div class="top"><div class="who">${icon('shield')}<b>${esc(b.title)}</b>${b.isTest ? testChip() : ''}</div><span class="tag">up to ${money(b.perPosition.reward)}</span></div><div class="meta"><span>${esc(b.sponsorName)}</span><span>Deadline ${day(b.deadline)}</span></div></a>`).join('') : '<p class="muted">No open security programs right now.</p>';
  if (!S.user) {
    body.innerHTML = `<div class="card b-card"><h3>${icon('shield')} Open programs</h3>${progHtml}</div><div class="card b-card"><div class="gate"><div class="m-ic">${icon('lock')}</div><h3>Sign in to see your reports</h3><button class="btn btn-primary" type="button" id="si">${icon('wallet')} Sign in</button></div></div>`;
    $('#si').onclick = async () => { if (await requireSignIn()) list(); };
    animateIn(); return;
  }
  const D = await dash;
  if (D instanceof Error) { fail(D, './'); return; }
  const row = (r) => `<a class="rowcard" href="./report.html?id=${encodeURIComponent(r.ref)}" style="color:inherit;text-decoration:none"><div class="top"><div class="who">${icon('bug')}<b>${esc(r.title)}</b></div><span>${sevTag(r.final_severity || r.suggested_severity)} ${pill(r.status)}</span></div><div class="meta"><span>${esc(r.bounty_title)}</span><span class="mono-s">${esc(r.ref)}</span><span>${when(r.created_at)}</span></div></a>`;
  body.innerHTML = `<div class="b-layout"><div>
    <div class="card b-card"><h3>${icon('bug')} Reports I submitted</h3>${D.contributor.reports.length ? D.contributor.reports.map(row).join('') : '<p class="muted">You have not submitted any reports.</p>'}</div>
    ${D.sponsor.reports.length ? `<div class="card b-card"><h3>${icon('eye')} Reports on programs I own or review</h3>${D.sponsor.reports.map(row).join('')}</div>` : ''}
    </div><aside class="b-side"><div class="card side-card"><h3>${icon('shield')} Open programs</h3>${progHtml}</div></aside></div>`;
  animateIn();
}

/* ---------- init ---------- */
const route = () => (reportRef ? reportView() : bountyRef ? programForm() : list());
route();
let who;
onSession((x) => { const id = x.user?.id || null; if (who !== undefined && id !== who) route(); who = id; });
boot();
