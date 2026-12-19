import { boot, gsap, refresh, lenis } from '../core/site.js';
import { $, $$, RM, esc, toast, shake, bindClear, bindLike, jelly, successModal, tilt } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { bountyCard, CAT } from '../core/ui.js';
import { store } from '../core/store.js';
import { walletState, onWallet, connect, shortAddr } from '../core/wallet.js';
import { CATEGORIES, SAMPLE_BOUNTIES } from '../data.js';
import { radarScene } from '../three/radar.js';

const colors = Object.fromEntries(CATEGORIES.map((c) => [c.id, c.hue]));
const st = radarScene($('#globe-stage'), SAMPLE_BOUNTIES, colors);
const f = { q: '', cat: 'all', status: 'all', sort: 'new' };

/* category chips */
$('#cats').innerHTML = [`<button type="button" aria-pressed="true" data-cat="all">${icon('grid')}All</button>`]
  .concat(CATEGORIES.map((c) => `<button type="button" aria-pressed="false" data-cat="${c.id}" style="--c:${c.hue}"><i></i>${c.name}</button>`)).join('');
$$('#cats button').forEach((b) => b.addEventListener('click', () => {
  $$('#cats button').forEach((x) => x.setAttribute('aria-pressed', x === b));
  f.cat = b.dataset.cat; st && st.highlight(f.cat); render(true);
}));
$('#q').addEventListener('input', (e) => { f.q = e.target.value.trim().toLowerCase(); render(); });
bindClear($('#q').closest('.input'));
$('#status').addEventListener('change', (e) => { f.status = e.target.value; render(true); });
$('#sort').addEventListener('change', (e) => { f.sort = e.target.value; render(true); });

function filtered() {
  let l = SAMPLE_BOUNTIES.filter((b) => (f.cat === 'all' || b.category === f.cat) && (f.status === 'all' || b.status === f.status)
    && (!f.q || `${b.title} ${b.scope} ${b.sponsor} ${CAT[b.category].name}`.toLowerCase().includes(f.q)));
  if (f.sort === 'reward') l = [...l].sort((a, b) => b.reward - a.reward);
  if (f.sort === 'deadline') l = [...l].sort((a, b) => a.daysLeft - b.daysLeft);
  return l;
}

const list = $('#list');
function skeleton(n = 4) {
  list.innerHTML = Array.from({ length: n }, () => `<div class="skel-card" aria-hidden="true"><div class="skel" style="height:14px;width:40%"></div><div class="skel" style="height:26px;width:85%"></div><div class="skel" style="height:14px;width:60%"></div><div class="skel" style="height:40px;width:100%;margin-top:30px"></div></div>`).join('');
}
function render(animate = false) {
  const l = filtered();
  $('#count').textContent = `${l.length} sample listing${l.length === 1 ? '' : 's'}`;
  list.innerHTML = l.length ? l.map((b) => bountyCard(b)).join('') : `<div class="empty">No bounties match these filters. Try another category or clear the search.</div>`;
  $$('.bcard', list).forEach((c) => {
    c.addEventListener('click', () => openDrawer(c.dataset.id));
    c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(c.dataset.id); } });
    bindLike(c.querySelector('.like'), () => { const on = store.toggleSaved(c.dataset.id); toast(on ? 'Saved to your dashboard' : 'Removed from saved', on ? 'ok' : 'info', 2200); return on; });
  });
  tilt(list);
  if (animate && !RM) gsap.from(list.children, { y: 40, opacity: 0, rotateX: -12, duration: 0.7, ease: 'expo.out', stagger: 0.05 });
}

/* skeleton loader then reveal */
skeleton();
setTimeout(() => render(true), RM ? 0 : 900);

/* goo refresh */
$('#refresh').addEventListener('click', () => {
  const b = $('#refresh'); if (b.classList.contains('busy')) return;
  b.classList.add('busy'); skeleton(Math.max(2, filtered().length));
  setTimeout(() => { b.classList.remove('busy'); render(true); toast('Listings refreshed. Showing sample data during the pilot.', 'info', 2600); }, 1300);
});

/* ---------- detail drawer ---------- */
const drawer = $('#drawer'), dbg = $('#dbg');
let lastFocus = null;
function openDrawer(id) {
  const b = SAMPLE_BOUNTIES.find((x) => x.id === id); if (!b) return;
  lastFocus = document.activeElement;
  const c = CAT[b.category];
  const claimed = store.all().claims.find((x) => x.bountyId === id);
  const sub = store.all().submissions.find((x) => x.bountyId === id);
  $('#d-status').className = `status-pill ${b.status}`; $('#d-status').textContent = b.status;
  $('#d-body').innerHTML = `
    <span class="cat" style="--c:${c.hue};display:inline-flex;gap:8px;align-items:center;font:700 12px var(--mono);letter-spacing:.1em;text-transform:uppercase"><i style="width:8px;height:8px;border-radius:50%;background:${c.hue}"></i>${esc(c.name)}</span>
    <h2 id="d-title" style="font-size:clamp(28px,4vw,40px);margin:12px 0 18px;text-transform:none">${esc(b.title)}</h2>
    <div class="kv"><div><small>Reward</small><b>${b.reward} ${esc(b.asset)}</b></div><div><small>Deadline</small><b>${b.daysLeft} days left</b></div><div><small>Sponsor</small><b>${esc(b.sponsor)}</b></div><div><small>Eligibility</small><b style="font-size:14px">${esc(b.eligibility)}</b></div></div>
    <div class="d-sec"><h4>Scope</h4><p style="color:#c3cfe6">${esc(b.scope)}</p></div>
    <div class="d-sec"><h4>Deliverables</h4><ul>${b.deliverables.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>
    <div class="d-sec"><h4>Acceptance checklist</h4><div class="checklist">${b.acceptance.map((a, i) => `<label class="check"><input type="checkbox" data-acc="${i}"><span class="box"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></span><span class="txt">${esc(a)}</span></label>`).join('')}</div><p class="muted" style="font-size:13px;margin-top:8px">Tick each check to confirm your work meets it before you submit.</p></div>
    <div class="d-sec"><h4>Payment</h4><p style="color:#c3cfe6">Sponsor-funded manual payment during the pilot. After acceptance, the sponsor sends the reward and the transaction reference is recorded. This is not escrow.</p></div>
    <div class="d-sec" id="d-action"></div>`;
  renderAction(b, claimed, sub);
  drawer.classList.add('open'); dbg.classList.add('open'); drawer.setAttribute('aria-hidden', 'false');
  lenis && lenis.stop();
  history.replaceState(null, '', `#${id}`);
  setTimeout(() => $('[data-close]', drawer).focus(), 50);
}
function closeDrawer() {
  drawer.classList.remove('open'); dbg.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true');
  lenis && lenis.start();
  history.replaceState(null, '', location.pathname);
  lastFocus && lastFocus.focus();
}
$('[data-close]', drawer).addEventListener('click', closeDrawer);
dbg.addEventListener('click', closeDrawer);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.classList.contains('open')) closeDrawer(); });

function renderAction(b, claimed, sub) {
  const host = $('#d-action');
  if (b.status === 'complete') { host.innerHTML = `<div class="notice info">${icon('info')}<p>This bounty is complete. The outcome is public.</p></div>`; return; }
  if (sub) { host.innerHTML = `<div class="notice info">${icon('check')}<p>You submitted work on ${new Date(sub.createdAt).toLocaleDateString()}. It is saved on this device and waits for sponsor review once the pilot opens.</p></div>`; return; }
  if (claimed) { host.innerHTML = submitForm(); bindSubmit(b); return; }
  if (b.status !== 'open') { host.innerHTML = `<div class="notice info">${icon('info')}<p>This bounty is ${b.status === 'review' ? 'in review' : 'claimed'} and is not taking new claims.</p></div>`; return; }
  host.innerHTML = `<button class="btn btn-primary lg" type="button" id="claim" style="width:100%">${icon('target')}<span class="swap"><span class="on">Claim this bounty</span><span>Waiting for wallet…</span><span>Claimed</span></span></button>
    <p class="muted" style="font-size:13px;margin-top:10px;text-align:center">Claiming needs your Xeris Wallet address. You will never be asked for a seed phrase.</p>`;
  $('#claim').addEventListener('click', async () => {
    const btn = $('#claim'), sw = btn.querySelector('.swap');
    let w = walletState();
    if (w.status === 'unavailable') { shake(btn); toast('Install the Xeris Wallet to claim. The Connect button opens the install page.', 'bad', 5000); return; }
    if (w.status !== 'connected') {
      sw.children[0].classList.remove('on'); sw.children[1].classList.add('on');
      try { await connect(); } catch (e) { sw.children[1].classList.remove('on'); sw.children[0].classList.add('on'); shake(btn); toast('Wallet connection was not completed.', 'bad'); return; }
      w = walletState();
    }
    store.add('claims', { bountyId: b.id, title: b.title, address: w.address });
    sw.children[1].classList.remove('on'); sw.children[0].classList.remove('on'); sw.children[2].classList.add('on');
    toast(`Claimed with ${shortAddr(w.address)}. Saved on this device.`, 'ok');
    setTimeout(() => { $('#d-action').innerHTML = submitForm(); bindSubmit(b); }, 900);
  });
}

function submitForm() {
  return `<h4>Submit your work</h4>
  <form id="sub" class="grid" novalidate>
    <div class="field" id="f-link"><label for="ev">Evidence link</label><div class="input"><input id="ev" type="url" placeholder="https://" required><button class="clear" type="button" aria-label="Clear link">${icon('close')}</button></div><span class="help">A public link to your deliverable: repository, document, video or file.</span><span class="err">Enter a full link that starts with https://</span></div>
    <div class="field" id="f-notes"><label for="notes">Notes for the sponsor</label><div class="input"><textarea id="notes" placeholder="What you delivered, and how it meets each acceptance check" required minlength="20"></textarea></div><span class="err">Add at least 20 characters so the sponsor can review it.</span></div>
    <div class="field" id="f-acc"><span class="err">Tick every acceptance check above before submitting.</span></div>
    <button class="btn btn-primary lg" type="submit">${icon('send')} Submit for review</button>
  </form>`;
}
function bindSubmit(b) {
  const form = $('#sub'); bindClear($('#ev').closest('.input'));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const ev = $('#ev').value.trim(), notes = $('#notes').value.trim();
    const okLink = /^https:\/\/[^\s/$.?#].[^\s]*$/i.test(ev), okNotes = notes.length >= 20;
    const accs = $$('[data-acc]', drawer), okAcc = accs.every((a) => a.checked);
    $('#f-link').classList.toggle('invalid', !okLink); $('#f-notes').classList.toggle('invalid', !okNotes); $('#f-acc').classList.toggle('invalid', !okAcc);
    if (!okLink) shake($('#f-link')); if (!okNotes) shake($('#f-notes')); if (!okAcc) shake($('.checklist', drawer));
    if (!(okLink && okNotes && okAcc)) { toast('Some fields need attention.', 'bad', 2600); return; }
    store.add('submissions', { bountyId: b.id, title: b.title, evidence: ev, notes, address: walletState().address });
    successModal('Work submitted', 'Your submission is saved on this device with your evidence link. During the pilot, the sponsor reviews it and either accepts it or asks for changes with a reason.', `<a class="btn" href="./dashboard.html">${icon('wallet')} Open dashboard</a>`);
    $('#d-action').innerHTML = `<div class="notice info">${icon('check')}<p>Submitted. Track it on your dashboard.</p></div>`;
  });
}

/* deep link: bounties.html#smp-101 */
if (location.hash && SAMPLE_BOUNTIES.some((b) => `#${b.id}` === location.hash)) setTimeout(() => openDrawer(location.hash.slice(1)), 1300);

/* ---------- gooey plus reveal ---------- */
const fab = $('#fab'), fmain = $('.main', fab);
fmain.addEventListener('click', () => {
  const open = !fab.classList.contains('open');
  fab.classList.toggle('open', open); fmain.setAttribute('aria-expanded', open);
  $$('.o', fab).forEach((o) => o.setAttribute('tabindex', open ? '0' : '-1'));
});
$('[data-top]', fab).addEventListener('click', () => { lenis ? lenis.scrollTo(0) : scrollTo({ top: 0, behavior: 'smooth' }); fab.classList.remove('open'); });
document.addEventListener('click', (e) => { if (!fab.contains(e.target)) fab.classList.remove('open'); });

onWallet(() => {});
boot().then(() => jelly(list, lenis));
