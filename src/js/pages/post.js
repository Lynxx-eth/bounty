import { boot, gsap, lenis } from '../core/site.js';
import { $, $$, RM, esc, toast, shake, bindClear, dustDelete, successModal, copyText } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { store } from '../core/store.js';
import { walletState } from '../core/wallet.js';
import { CATEGORIES } from '../data.js';
import { prismScene } from '../three/prism.js';

const st = prismScene($('#prism-stage'));
$('#cat').insertAdjacentHTML('beforeend', CATEGORIES.map((c) => `<option value="${c.id}">${c.name}</option>`).join(''));
$$('#bf .input').forEach((w) => bindClear(w));
const minDate = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
$('#deadline').min = minDate;

/* dynamic list inputs with dust delete */
function addItem(listId, value = '') {
  const host = $(`#${listId}`);
  const row = document.createElement('div'); row.className = 'li';
  const ph = listId === 'deliv' ? 'e.g. Results table per browser' : 'e.g. All five browsers covered';
  row.innerHTML = `<div class="input"><input value="${esc(value)}" placeholder="${ph}" aria-label="${listId === 'deliv' ? 'Deliverable' : 'Acceptance check'}"></div><button type="button" aria-label="Remove">${icon('trash')}</button>`;
  host.appendChild(row);
  row.querySelector('input').addEventListener('input', progress);
  row.querySelector('button').addEventListener('click', async () => {
    if ($$('.li', host).length <= 1) { shake(row); toast('Keep at least one item. Clear its text instead.', 'info', 2400); return; }
    await dustDelete(row); progress();
  });
  if (!RM) gsap.from(row, { height: 0, opacity: 0, y: -10, duration: 0.45, ease: 'back.out(1.6)', clearProps: 'all' });
  return row;
}
addItem('deliv'); addItem('acc'); addItem('acc');
$$('[data-add]').forEach((b) => b.addEventListener('click', () => { const r = addItem(b.dataset.add); r.querySelector('input').focus(); progress(); }));

const items = (id) => $$(`#${id} input`).map((i) => i.value.trim()).filter(Boolean);
const val = (id) => $(`#${id}`).value.trim();

/* validation per step */
const CHECKS = [
  [['title', () => val('title').length >= 10], ['cat', () => !!val('cat')], ['sponsor', () => val('sponsor').length >= 2], ['contact', () => val('contact').length >= 3]],
  [['scope', () => val('scope').length >= 40], ['f-deliv', () => items('deliv').length >= 1]],
  [['reward', () => +val('reward') > 0], ['deadline', () => !!val('deadline') && val('deadline') >= minDate]],
  [['f-acc', () => items('acc').length >= 2], ['f-rules', () => $$('[data-rule]').every((c) => c.checked)]],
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
$('#bf').addEventListener('input', (e) => { const f = e.target.closest('.field'); if (f && f.classList.contains('invalid')) { const id = CHECKS.flat().find(([k]) => fieldOf(k) === f); if (id && id[1]()) f.classList.remove('invalid'); } progress(); });
$('#bf').addEventListener('change', progress);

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
  $$('#stepper button').forEach((b, i) => { if (i === n) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
  $('#back').style.visibility = n === 0 ? 'hidden' : 'visible';
  $('#next').hidden = n === 4; $('#save').hidden = n !== 4; $('#copy').hidden = n !== 4;
  if (from === to) return;
  if (RM) { from.hidden = true; to.hidden = false; return; }
  gsap.to(from, { x: -40 * dir, opacity: 0, duration: 0.25, ease: 'power2.in', onComplete: () => {
    from.hidden = true; gsap.set(from, { clearProps: 'all' }); to.hidden = false;
    gsap.fromTo(to, { x: 40 * dir, opacity: 0 }, { x: 0, opacity: 1, duration: 0.5, ease: 'expo.out', clearProps: 'all' });
    gsap.from($$('.field, h3, .review-grid > div', to), { y: 16, opacity: 0, duration: 0.5, stagger: 0.04, ease: 'expo.out' });
  } });
  const top = $('#form').getBoundingClientRect().top + scrollY - 90;
  if (scrollY > top) lenis ? lenis.scrollTo(top) : scrollTo({ top, behavior: 'smooth' });
}
$('#next').addEventListener('click', () => go(cur + 1));
$('#back').addEventListener('click', () => show(Math.max(0, cur - 1)));
$$('#stepper button').forEach((b) => b.addEventListener('click', () => go(+b.dataset.go)));
show(0);

function listing() {
  const c = CATEGORIES.find((x) => x.id === val('cat'));
  return { title: val('title'), category: val('cat'), categoryName: c ? c.name : '', sponsor: val('sponsor'), contact: val('contact'), scope: val('scope'), deliverables: items('deliv'), format: val('format'), reward: +val('reward'), asset: val('asset'), deadline: val('deadline'), eligibility: val('elig') || 'Open to anyone.', acceptance: items('acc') };
}
function buildReview() {
  const l = listing();
  const row = (k, v) => `<div><small>${k}</small>${v}</div>`;
  $('#review').innerHTML = row('Title', `<b>${esc(l.title)}</b>`) + row('Category · sponsor', `${esc(l.categoryName)} · ${esc(l.sponsor)} (${esc(l.contact)})`)
    + row('Scope', esc(l.scope)) + row('Deliverables', `<ul style="margin:6px 0 0;padding-left:18px">${l.deliverables.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`)
    + row('Reward · deadline', `<b>${l.reward.toLocaleString('en-US')} ${esc(l.asset)}</b> · due ${esc(l.deadline)}`) + row('Eligibility · format', `${esc(l.eligibility)} · ${esc(l.format)}`)
    + row('Acceptance checklist', `<ul style="margin:6px 0 0;padding-left:18px">${l.acceptance.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`);
}
const asText = (l) => `BOUNTY LISTING (pilot)\nTitle: ${l.title}\nCategory: ${l.categoryName}\nSponsor: ${l.sponsor}\nContact: ${l.contact}\nReward: ${l.reward} ${l.asset}\nDeadline: ${l.deadline}\nEligibility: ${l.eligibility}\nSubmission format: ${l.format}\n\nScope:\n${l.scope}\n\nDeliverables:\n${l.deliverables.map((d) => `- ${d}`).join('\n')}\n\nAcceptance checklist:\n${l.acceptance.map((d) => `- ${d}`).join('\n')}\n`;
$('#copy').addEventListener('click', (e) => copyText(asText(listing()), e.currentTarget));

$('#bf').addEventListener('submit', (e) => {
  e.preventDefault();
  for (let i = 0; i < 4; i++) if (!validate(i)) { show(i); toast('A step still needs attention.', 'bad'); return; }
  const l = listing();
  store.add('drafts', { ...l, status: 'Saved · awaiting pilot moderation', address: walletState().address });
  st && st.pulse();
  successModal('Listing saved', 'Your bounty is saved on this device and appears on your dashboard. Copy it as text and send it to the moderation team to request review during the pilot.', `<button class="btn" type="button" id="m-copy">${icon('copy')} Copy as text</button>`);
  $('#m-copy')?.addEventListener('click', (ev) => copyText(asText(l), ev.currentTarget));
});

boot().then(progress);
