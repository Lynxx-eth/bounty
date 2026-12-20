/* Post a bounty: five steps with a live fee quote from the server. Saves a draft through the API,
   then sends the sponsor to the bounty page to confirm terms and fund it. ?edit=<ref> edits a draft. */
import { boot, gsap, lenis } from '../core/site.js';
import { $, $$, RM, esc, toast, shake, bindClear, dustDelete } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { get, post, patch } from '../core/api.js';
import { loadSession, requireSignIn } from '../core/session.js';
import { bountyUrl } from '../core/ui.js';
import { fieldError } from '../core/widgets.js';
import { CATEGORIES } from '../data.js';
import { prismScene } from '../three/prism.js';

const st = prismScene($('#prism-stage'));
const editRef = new URLSearchParams(location.search).get('edit');
let cats = CATEGORIES.map((c) => ({ ...c, isSecurity: c.id === 'security' }));
let cfg = null;

function fillCats() {
  const v = $('#cat').value;
  $('#cat').innerHTML = '<option value="">Choose a category</option>' + cats.filter((c) => c.active !== false).map((c) => `<option value="${esc(c.id)}">${esc(c.name)}${c.isSecurity ? ' · private reports' : ''}</option>`).join('');
  $('#cat').value = v;
}
fillCats();
$$('#bf .input').forEach((w) => w.querySelector('.clear') && bindClear(w));
const minDate = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
const maxDate = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
$('#deadline').min = minDate; $('#deadline').max = maxDate;

/* dynamic list inputs with dust delete */
const PH = { acc: 'e.g. All five browsers covered', links: 'https://…' };
function addItem(listId, value = '') {
  const host = $(`#${listId}`);
  const row = document.createElement('div'); row.className = 'li';
  row.innerHTML = `<div class="input"><input value="${esc(value)}" placeholder="${PH[listId]}" aria-label="${listId === 'links' ? 'Reference link' : 'Acceptance check'}" ${listId === 'links' ? 'type="url"' : 'maxlength="200"'}></div><button type="button" aria-label="Remove">${icon('trash')}</button>`;
  host.appendChild(row);
  row.querySelector('input').addEventListener('input', progress);
  row.querySelector('button').addEventListener('click', async () => {
    if (listId === 'acc' && $$('.li', host).length <= 1) { shake(row); toast('Keep at least one item. Clear its text instead.', 'info', 2400); return; }
    await dustDelete(row); progress();
  });
  if (!RM) gsap.from(row, { height: 0, opacity: 0, y: -10, duration: 0.45, ease: 'back.out(1.6)', clearProps: 'all' });
  return row;
}
$$('[data-add]').forEach((b) => b.addEventListener('click', () => { const r = addItem(b.dataset.add); r.querySelector('input').focus(); progress(); }));

/* security assets: asset + type + notes */
const TYPES = [['web', 'Web app'], ['api', 'API'], ['smart_contract', 'Smart contract'], ['mobile', 'Mobile app'], ['testnet', 'Testnet'], ['source_code', 'Source code'], ['other', 'Other']];
function addAsset(a = {}) {
  const row = document.createElement('div'); row.className = 'li';
  row.innerHTML = `<div class="input"><input data-a="asset" maxlength="200" placeholder="https://app.example.com or contract address" value="${esc(a.asset || '')}" aria-label="Asset"></div>
    <div class="input"><select data-a="type" aria-label="Asset type">${TYPES.map(([k, t]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="input"><input data-a="notes" maxlength="400" placeholder="Notes (optional)" value="${esc(a.notes || '')}" aria-label="Asset notes"></div>
    <button type="button" aria-label="Remove asset">${icon('trash')}</button>`;
  $('#assets').appendChild(row);
  row.querySelector('button').onclick = async () => { if ($$('#assets .li').length <= 1) { shake(row); return; } await dustDelete(row); progress(); };
  row.addEventListener('input', progress);
  return row;
}
$('#add-asset').onclick = () => { addAsset().querySelector('input').focus(); progress(); };

const items = (id) => $$(`#${id} input`).map((i) => i.value.trim()).filter(Boolean);
const val = (id) => $(`#${id}`).value.trim();
const isSec = () => !!cats.find((c) => c.id === val('cat'))?.isSecurity;
const assets = () => $$('#assets .li').map((r) => ({ asset: r.querySelector('[data-a="asset"]').value.trim(), type: r.querySelector('[data-a="type"]').value, notes: r.querySelector('[data-a="notes"]').value.trim() })).filter((a) => a.asset);
const amountOk = () => /^\d+(\.\d{1,9})?$/.test(val('reward')) && Number(val('reward')) > 0;
const urlOk = (u) => { try { return new URL(u).protocol === 'https:'; } catch (e) { return false; } };

/* category switch: security programs swap applications for private reports */
function syncCategory() {
  const s = isSec();
  $('#sec-block').hidden = !s;
  $('#f-claim').hidden = s;
  $('#reward-l').textContent = s ? 'Maximum budget per report' : 'Budget per position';
  $('#reward-h').textContent = s ? 'The most you pay for one valid report. You set the actual reward per report after triage, up to this amount.' : 'What you pay per position. The contributor receives this minus the platform fee.';
  $('#positions-l').textContent = s ? 'Rewardable reports' : 'Positions';
  $('#positions-h').textContent = s ? 'How many valid reports you fund in total.' : 'How many contributors can be paid.';
  $('#acc-l').textContent = s ? 'What makes a report valid' : 'Acceptance checklist';
  if (s && !$$('#assets .li').length) addAsset();
  progress();
}
$('#cat').addEventListener('change', syncCategory);

/* validation per step */
const SEC_TXT = ['exclusions', 'testing', 'datah', 'repinst', 'sevcrit', 'harbor', 'disclosure'];
const CHECKS = [
  [['title', () => val('title').length >= 10], ['cat', () => !!val('cat')], ['sponsor', () => val('sponsor').length >= 2], ['contact', () => val('contact').length >= 3]],
  [['scope', () => val('scope').length >= 40], ['subreq', () => val('subreq').length >= 10], ['f-links', () => items('links').every(urlOk)],
    ['f-assets', () => !isSec() || assets().length >= 1], ...SEC_TXT.map((id) => [id, () => !isSec() || val(id).length >= 10]),
    ['owner', () => !isSec() || val('owner').length >= 2], ['authref', () => !isSec() || val('authref').length >= 3], ['f-authok', () => !isSec() || $('#f-authok input').checked]],
  [['reward', amountOk], ['positions', () => +val('positions') >= 1 && +val('positions') <= 50], ['deadline', () => !!val('deadline') && val('deadline') >= minDate && val('deadline') <= maxDate]],
  [['f-acc', () => items('acc').length >= (isSec() ? 1 : 2)], ['f-rules', () => $$('#f-rules [data-rule]').every((c) => c.checked)]],
  [],
];
const fieldOf = (id) => { const el = $(`#${id}`); return el.classList.contains('field') ? el : el.closest('.field'); };
function validate(step, show = true) {
  let ok = true;
  for (const [id, fn] of CHECKS[step]) {
    const good = fn(); const f = fieldOf(id);
    if (show) { f.classList.toggle('invalid', !good); if (!good) shake(f); }
    ok = ok && good;
  }
  return ok;
}
function progress() {
  const all = CHECKS.flat(); const done = all.filter(([, fn]) => fn()).length;
  st && st.setProgress(done / all.length);
  $$('#stepper button').forEach((b, i) => b.classList.toggle('done', i < 4 && CHECKS[i].every(([, fn]) => fn())));
}
$('#bf').addEventListener('input', (e) => { const f = e.target.closest('.field'); if (f && f.classList.contains('invalid')) { const id = CHECKS.flat().find(([k]) => fieldOf(k) === f); if (!id || id[1]()) f.classList.remove('invalid'); } progress(); });
$('#bf').addEventListener('change', progress);

/* live quote from the server: exact integer maths, the browser never computes money */
let qt = 0, qseq = 0, lastQuote = null;
function quoteSoon() { clearTimeout(qt); qt = setTimeout(quote, 300); }
async function quote() {
  if (!amountOk()) { $('#quote').innerHTML = '<p class="muted">Enter an amount to see the breakdown.</p>'; lastQuote = null; return; }
  const my = ++qseq; $('#quote-state').textContent = 'Calculating…';
  try {
    const r = await post('/quote', { amount: val('reward'), currency: val('asset'), positions: +val('positions') || 1 });
    if (my !== qseq) return;
    lastQuote = r.quote; $('#quote').innerHTML = quoteTable(r.quote); $('#quote-state').textContent = 'From the server · exact';
  } catch (e) { if (my !== qseq) return; $('#quote').innerHTML = `<p class="muted">${esc(e.message)}</p>`; $('#quote-state').textContent = ''; }
}
function quoteTable(q) {
  const m = (x) => `${Number(x.display).toLocaleString('en-US', { maximumFractionDigits: 9 })} ${esc(x.currency)}`;
  const s = isSec();
  return `<table class="money-table"><tr><td>Budget per ${s ? 'report (max)' : 'position'}</td><td>${m(q.perPosition.gross)}</td></tr>
    <tr><td>Platform fee (${(q.feeBps / 100).toLocaleString('en-US')}%${q.feePolicy === 'on_top' ? ', added on top' : ', deducted'})</td><td>${m(q.perPosition.fee)}</td></tr>
    <tr><td>${s ? 'Researcher receives (max)' : 'Contributor receives'}</td><td>${m(q.perPosition.reward)}</td></tr>
    ${q.positions > 1 ? `<tr><td>${s ? 'Rewardable reports' : 'Positions'}</td><td>× ${q.positions}</td></tr>` : ''}
    <tr class="total"><td>You fund before publishing</td><td>${m(q.total.gross)}</td></tr></table>
    <p class="muted" style="font-size:12.5px;margin:10px 0 0">The fee rate is locked when you confirm the terms. Illustrative pilot rate; it may change for future listings.</p>`;
}
['reward', 'positions', 'asset'].forEach((id) => $(`#${id}`).addEventListener('input', quoteSoon));
$('#asset').addEventListener('change', quoteSoon);

/* stepper */
let cur = 0;
const steps = $$('.fstep');
function go(n) {
  if (n > cur) { for (let i = cur; i < n; i++) if (!validate(i)) { if (i !== cur) show(i); toast('Complete this step to continue.', 'bad', 2400); return; } }
  show(n);
}
function show(n) {
  const from = steps[cur], to = steps[n], dir = n > cur ? 1 : -1;
  cur = n;
  if (n === 4) buildReview();
  if (n === 2) quote();
  $$('#stepper button').forEach((b, i) => { if (i === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
  $('#back').style.visibility = n === 0 ? 'hidden' : 'visible';
  $('#next').hidden = n === 4; $('#save').hidden = n !== 4;
  if (from === to) return;
  if (RM) { from.hidden = true; to.hidden = false; return; }
  gsap.to(from, { x: -40 * dir, opacity: 0, duration: 0.25, ease: 'power2.in', onComplete: () => {
    from.hidden = true; gsap.set(from, { clearProps: 'all' }); to.hidden = false;
    gsap.fromTo(to, { x: 40 * dir, opacity: 0 }, { x: 0, opacity: 1, duration: 0.5, ease: 'expo.out', clearProps: 'all' });
    gsap.from($$(':scope > .field, :scope > h3, .review-grid > div', to), { y: 16, opacity: 0, duration: 0.5, stagger: 0.04, ease: 'expo.out' });
  } });
  const top = $('#form').getBoundingClientRect().top + scrollY - 90;
  if (scrollY > top) lenis ? lenis.scrollTo(top) : scrollTo({ top, behavior: 'smooth' });
}
$('#next').addEventListener('click', () => go(cur + 1));
$('#back').addEventListener('click', () => show(Math.max(0, cur - 1)));
$$('#stepper button').forEach((b) => b.addEventListener('click', () => go(+b.dataset.go)));

/* payload in the API's shape */
function payload() {
  const s = isSec();
  const p = {
    title: val('title'), description: val('scope'), category: val('cat'), sponsorName: val('sponsor'), contact: val('contact'),
    skills: val('skills').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12),
    currency: val('asset'), amount: val('reward'), positions: +val('positions') || 1,
    deadline: new Date(`${val('deadline')}T23:59:00`).toISOString(), claimMode: s ? 'apply' : val('claim'),
    submissionRequirements: val('subreq'), acceptance: items('acc'), referenceLinks: items('links'), eligibility: val('elig'),
  };
  if (s) p.security = {
    assets: assets(), exclusions: val('exclusions'), testingPermissions: val('testing'), testAccounts: val('testacc'), dataHandling: val('datah'),
    reportingInstructions: val('repinst'), severityCriteria: val('sevcrit'), safeHarbor: val('harbor'), disclosure: val('disclosure'),
    authorization: { ownerName: val('owner'), reference: val('authref'), confirmed: $('#f-authok input').checked },
  };
  return p;
}
function buildReview() {
  const p = payload(), c = cats.find((x) => x.id === p.category);
  const row = (k, v) => `<div><small>${k}</small>${v}</div>`;
  const ul = (a) => `<ul style="margin:6px 0 0;padding-left:18px">${a.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`;
  $('#review').innerHTML = row('Title', `<b>${esc(p.title)}</b>`) + row('Category · sponsor', `${esc(c ? c.name : p.category)} · ${esc(p.sponsorName)} (${esc(p.contact)})`)
    + row('Description', `<span class="prose">${esc(p.description)}</span>`) + row('How to submit', `<span class="prose">${esc(p.submissionRequirements)}</span>`)
    + (p.security ? row('In-scope assets', ul(p.security.assets.map((a) => `${a.asset} (${a.type.replace(/_/g, ' ')})`))) + row('Authorization', `${esc(p.security.authorization.ownerName)} · ${esc(p.security.authorization.reference)}`) : '')
    + row('Deadline · eligibility', `${esc(val('deadline'))} · ${esc(p.eligibility || 'Open to anyone')}${p.security ? '' : ` · ${p.claimMode === 'claim' ? 'first come, first claimed' : 'apply'}`}`)
    + row('Acceptance checklist', ul(p.acceptance))
    + row('Money', lastQuote ? quoteTable(lastQuote) : `<b>${esc(p.amount)} ${esc(p.currency)}</b> × ${p.positions}`)
    + row('Next', 'After saving you confirm the terms and fee, then fund the bounty. It goes live only after funding is verified.');
}

$('#bf').addEventListener('submit', async (e) => {
  e.preventDefault();
  for (let i = 0; i < 4; i++) if (!validate(i)) { show(i); toast('A step still needs attention.', 'bad'); return; }
  const user = await requireSignIn('Sign in with your Xeris Wallet to save this bounty. Signing is a message, not a transaction.');
  if (!user) return;
  const btn = $('#save'); btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
  try {
    const r = editRef ? await patch(`/bounties/${encodeURIComponent(editRef)}`, payload()) : await post('/bounties', payload());
    st && st.pulse();
    toast(editRef ? 'Changes saved.' : 'Draft saved. Next: confirm terms and fund it.', 'ok', 5000);
    setTimeout(() => { location.href = bountyUrl(r.bounty.ref); }, 600);
  } catch (ex) {
    if (ex.field) {
      const map = { title: 0, category: 0, sponsorName: 0, contact: 0, skills: 0, description: 1, submissionRequirements: 1, referenceLinks: 1, security: 1, amount: 2, currency: 2, positions: 2, deadline: 2, claimMode: 2, eligibility: 2, acceptance: 3 };
      if (map[ex.field] !== undefined) show(map[ex.field]);
      setTimeout(() => fieldError($('#bf'), ex), 400);
    }
    toast(ex.message, 'bad', 6000);
  } finally { btn.removeAttribute('aria-busy'); btn.disabled = false; }
});

/* edit mode: load the draft */
async function loadEdit() {
  try {
    const { bounty: b } = await get(`/bounties/${encodeURIComponent(editRef)}`);
    if (!b.viewer.isSponsor) throw new Error('Only the sponsor can edit this bounty.');
    if (!['draft', 'awaiting_funding'].includes(b.status) || b.fundingStatus !== 'unfunded') throw new Error('This bounty can no longer be edited because it has been funded or published.');
    $('#title').value = b.title; $('#cat').value = b.category; $('#sponsor').value = b.sponsorName; $('#contact').value = b.contact;
    $('#skills').value = (b.skills || []).join(', '); $('#scope').value = b.description; $('#subreq').value = b.submissionRequirements;
    $('#reward').value = b.perPosition.gross.display; $('#asset').value = b.currency; $('#positions').value = b.positions; $('#claim').value = b.claimMode;
    $('#deadline').value = String(b.deadline).slice(0, 10); $('#elig').value = b.eligibility || '';
    $('#links').innerHTML = ''; (b.referenceLinks || []).forEach((u) => addItem('links', u));
    $('#acc').innerHTML = ''; (b.acceptance || []).forEach((a) => addItem('acc', a));
    if (b.security) {
      const s = b.security; $('#assets').innerHTML = ''; (s.assets || []).forEach(addAsset);
      $('#exclusions').value = s.exclusions || ''; $('#testing').value = s.testingPermissions || ''; $('#testacc').value = s.testAccounts || ''; $('#datah').value = s.dataHandling || '';
      $('#repinst').value = s.reportingInstructions || ''; $('#sevcrit').value = s.severityCriteria || ''; $('#harbor').value = s.safeHarbor || ''; $('#disclosure').value = s.disclosure || '';
      $('#owner').value = s.authorization?.ownerName || '';
    }
    syncCategory();
    $('#form-h').textContent = 'Edit basics'; $('#save-l').textContent = 'Save changes';
    $('#post-note').innerHTML = `${icon('pen')}<p><b>Editing ${esc(b.ref)}.</b> ${b.status === 'awaiting_funding' ? 'Saving moves it back to draft, so you will confirm the terms and fee again.' : 'Changes apply to your draft.'} ${b.security ? 'Re-enter the written authorization reference for security programs.' : ''}</p>`;
  } catch (e) {
    toast(e.message, 'bad', 7000);
    $('#post-note').innerHTML = `${icon('alert')}<p><b>Cannot edit.</b> ${esc(e.message)} <a href="${bountyUrl(editRef)}" style="color:var(--ice)">Back to the bounty</a></p>`;
  }
}

/* init */
addItem('acc'); addItem('acc');
show(0);
loadSession().then((s) => {
  cfg = s.config;
  if (cfg?.categories?.length) { cats = cfg.categories; fillCats(); }
  if (cfg?.currencies?.length) $('#asset').innerHTML = cfg.currencies.map((c) => `<option value="${esc(c.code)}" ${c.enabled ? '' : 'disabled'}>${esc(c.code)}${c.enabled ? '' : ` · ${esc(c.note || 'not available yet')}`}</option>`).join('');
  if (editRef) loadEdit();
  else { const pc = new URLSearchParams(location.search).get('category'); if (pc) { $('#cat').value = pc; syncCategory(); } }
});
boot().then(progress);
