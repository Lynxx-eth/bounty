import { boot, gsap, lenis } from '../core/site.js';
import { $, $$, RM, esc, toast, bindClear, bindLike, jelly, tilt } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { bountyCard, catOf, pill, money, daysLeft, bountyUrl, testChip } from '../core/ui.js';
import { store } from '../core/store.js';
import { get, qs } from '../core/api.js';
import { loadSession } from '../core/session.js';
import { CATEGORIES } from '../data.js';
import { radarScene } from '../three/radar.js';

const f = { q: '', category: 'all', status: 'all', sort: 'new', minReward: '' };
let cats = CATEGORIES, list = [], st = null;
const listEl = $('#list');

function chips() {
  $('#cats').innerHTML = [`<button type="button" aria-pressed="${f.category === 'all'}" data-cat="all">${icon('grid')}All</button>`]
    .concat(cats.filter((c) => c.active !== false).map((c) => `<button type="button" aria-pressed="${f.category === c.id}" data-cat="${esc(c.id)}" style="--c:${esc(c.hue)}"><i></i>${esc(c.name)}</button>`)).join('');
  $$('#cats button').forEach((b) => b.addEventListener('click', () => {
    $$('#cats button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    f.category = b.dataset.cat; st && st.highlight(f.category); load(true);
  }));
}

let tq = 0;
$('#q').addEventListener('input', (e) => { f.q = e.target.value.trim(); clearTimeout(tq); tq = setTimeout(() => load(), 280); });
bindClear($('#q').closest('.input'), () => { f.q = ''; load(); });
$('#status').addEventListener('change', (e) => { f.status = e.target.value; load(true); });
$('#sort').addEventListener('change', (e) => { f.sort = e.target.value; load(true); });
$('#minr').addEventListener('change', (e) => { f.minReward = e.target.value.trim(); load(true); });

function skeleton(n = 4) {
  listEl.innerHTML = Array.from({ length: n }, () => `<div class="skel-card" aria-hidden="true"><div class="skel" style="height:14px;width:40%"></div><div class="skel" style="height:26px;width:85%"></div><div class="skel" style="height:14px;width:60%"></div><div class="skel" style="height:40px;width:100%;margin-top:30px"></div></div>`).join('');
}

let seq = 0;
async function load(animate = false) {
  const my = ++seq;
  try {
    const r = await get(`/bounties${qs({ q: f.q, category: f.category, status: f.status, sort: f.sort, minReward: f.minReward })}`);
    if (my !== seq) return;
    list = r.bounties;
    if (!st) st = radarScene($('#globe-stage'), list.length ? list : cats.map((c) => ({ category: c.id })), Object.fromEntries(cats.map((c) => [c.id, c.hue])));
    render(animate);
  } catch (e) {
    if (my !== seq) return;
    if (!st) st = radarScene($('#globe-stage'), cats.map((c) => ({ category: c.id })), Object.fromEntries(cats.map((c) => [c.id, c.hue])));
    $('#count').textContent = '';
    listEl.innerHTML = `<div class="empty">${icon('alert')}<br>${esc(e.message)}<br><button class="btn sm" type="button" id="retry" style="margin-top:14px">${icon('refresh')} Try again</button></div>`;
    $('#retry').onclick = () => { skeleton(); load(true); };
  }
}

function render(animate) {
  $('#count').textContent = `${list.length} bount${list.length === 1 ? 'y' : 'ies'}${f.category !== 'all' ? ` in ${catOf(f.category, cats).name}` : ''}`;
  listEl.innerHTML = list.length ? list.map((b) => bountyCard(b, { cats })).join('')
    : `<div class="empty">No bounties match these filters. Try another category or clear the search.<br><a class="more" href="./post.html" style="margin-top:14px">Post the first one<span class="arr">${icon('arrow')}${icon('arrow')}</span></a></div>`;
  $$('.bcard', listEl).forEach((c) => {
    c.addEventListener('click', (e) => { if (e.target.closest('.like')) return; openDrawer(c.dataset.id); });
    c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(c.dataset.id); } });
    bindLike(c.querySelector('.like'), () => { const on = store.toggleSaved(c.dataset.id); toast(on ? 'Saved on this device. Find it on your dashboard under My work.' : 'Removed from saved', on ? 'ok' : 'info', 2200); return on; });
  });
  tilt(listEl);
  if (animate && !RM) gsap.from(listEl.children, { y: 40, opacity: 0, rotateX: -12, duration: 0.7, ease: 'expo.out', stagger: 0.05 });
}

/* goo refresh */
$('#refresh').addEventListener('click', async () => {
  const b = $('#refresh'); if (b.classList.contains('busy')) return;
  b.classList.add('busy'); skeleton(Math.max(2, Math.min(6, list.length)));
  await Promise.all([load(true), new Promise((r) => setTimeout(r, 900))]);
  b.classList.remove('busy'); toast('Listings refreshed.', 'info', 2000);
});

/* ---------- quick-view drawer ---------- */
const drawer = $('#drawer'), dbg = $('#dbg');
let lastFocus = null;
function openDrawer(ref) {
  const b = list.find((x) => x.ref === ref); if (!b) { location.href = bountyUrl(ref); return; }
  lastFocus = document.activeElement;
  const c = catOf(b.category, cats);
  $('#d-status').className = `status-pill ${b.status}`; $('#d-status').textContent = pill(b.status).replace(/<[^>]+>/g, '');
  $('#d-chips').innerHTML = `${b.isTest ? testChip() : ''}${b.security ? ' <span class="chip sec">Security program</span>' : ''}`;
  $('#d-body').innerHTML = `
    <span class="cat" style="display:inline-flex;gap:8px;align-items:center;font:700 12px var(--mono);letter-spacing:.1em;text-transform:uppercase"><i style="width:8px;height:8px;border-radius:50%;background:${esc(c.hue)}"></i>${esc(c.name)}</span>
    <h2 id="d-title" style="font-size:clamp(28px,4vw,40px);margin:12px 0 18px;text-transform:none">${esc(b.title)}</h2>
    <div class="kv"><div><small>Reward per ${b.security ? 'report (max)' : 'position'}</small><b>${money(b.perPosition.reward)}</b></div><div><small>Deadline</small><b>${daysLeft(b.deadline)}</b></div>
      <div><small>Sponsor</small><b>${esc(b.sponsorName)}</b></div><div><small>${b.security ? 'Rewardable reports' : 'Positions'}</small><b>${b.positions}${b.accepted !== undefined && !b.security ? ` · ${b.accepted} filled` : ''}</b></div></div>
    <div class="d-sec"><h4>Description</h4><p class="prose">${esc(b.description)}</p></div>
    ${b.skills?.length ? `<div class="d-sec"><h4>Skills</h4><div class="tags">${b.skills.map((s) => `<span class="tag">${esc(s)}</span>`).join('')}</div></div>` : ''}
    <div class="d-sec"><h4>Acceptance checklist</h4><ul>${b.acceptance.map((a) => `<li>${esc(a)}</li>`).join('')}</ul></div>
    <div class="d-sec"><h4>How it pays</h4><p style="color:#c3cfe6">${b.isTest ? 'Test bounty: payments are simulated and have no real value.' : 'Funded through BOUNTY before publishing. Rewards are released after approval and verified before they show as paid. This is not automated escrow.'}</p></div>
    <div class="d-sec"><a class="btn btn-primary lg" href="${bountyUrl(b.ref)}" style="width:100%">${b.security ? `${icon('shield')} View program and report privately` : `${icon('target')} Open bounty to ${b.claimMode === 'claim' ? 'claim' : 'apply'}`}</a></div>`;
  drawer.classList.add('open'); dbg.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
  lenis && lenis.stop();
  history.replaceState(null, '', `#${ref}`);
  setTimeout(() => $('[data-close]', drawer).focus(), 50);
}
function closeDrawer() {
  drawer.classList.remove('open'); dbg.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true');
  lenis && lenis.start();
  history.replaceState(null, '', location.pathname + location.search);
  lastFocus && lastFocus.focus();
}
$('[data-close]', drawer).addEventListener('click', closeDrawer);
dbg.addEventListener('click', closeDrawer);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.classList.contains('open')) closeDrawer(); });

/* ---------- gooey plus reveal ---------- */
const fab = $('#fab'), fmain = $('.main', fab);
fmain.addEventListener('click', () => {
  const open = !fab.classList.contains('open');
  fab.classList.toggle('open', open); fmain.setAttribute('aria-expanded', open);
  $$('.o', fab).forEach((o) => o.setAttribute('tabindex', open ? '0' : '-1'));
});
$('[data-top]', fab).addEventListener('click', () => { lenis ? lenis.scrollTo(0) : scrollTo({ top: 0, behavior: 'smooth' }); fab.classList.remove('open'); });
document.addEventListener('click', (e) => { if (!fab.contains(e.target)) fab.classList.remove('open'); });

/* init: categories from the server config, then listings */
const params = new URLSearchParams(location.search);
if (params.get('category')) f.category = params.get('category');
chips(); skeleton();
loadSession().then((s) => { if (s.config?.categories?.length) { cats = s.config.categories; chips(); } });
load(true).then(() => { if (location.hash.length > 3) setTimeout(() => openDrawer(location.hash.slice(1)), 400); });
boot().then(() => jelly(listEl, lenis));
