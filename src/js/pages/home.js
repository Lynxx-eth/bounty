import { boot, gsap, ScrollTrigger, refresh } from '../core/site.js';
import { MotionPathPlugin } from 'gsap/MotionPathPlugin';
import { $, $$, RM, toast, bindLike } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { bountyCard, statusBoard } from '../core/ui.js';
import { store } from '../core/store.js';
import { inkSky, halftone, scratchCard } from '../core/canvasfx.js';
import { CATEGORIES, SAMPLE_BOUNTY, ALLOCATIONS, ROADMAP, WORKFLOW } from '../data.js';
import { get } from '../core/api.js';
import { homeScene } from '../three/home.js';

gsap.registerPlugin(MotionPathPlugin);

/* ---------- content ---------- */
$('#status-board').innerHTML = statusBoard(['website', 'board', 'wallet', 'security', 'manualPay', 'xerisPay', 'token', 'escrow', 'governance']);
function miniCard(b) {
  $('#mini-bounty').innerHTML = bountyCard(b);
  $$('#mini-bounty .bcard .like').forEach((x) => bindLike(x, () => store.toggleSaved(x.closest('.bcard').dataset.id)));
  $$('#mini-bounty .bcard').forEach((c) => c.addEventListener('click', (e) => { if (e.target.closest('.like')) return; location.href = c.dataset.id ? `./bounty.html?id=${c.dataset.id}` : './bounties.html'; }));
}
miniCard(SAMPLE_BOUNTY);
get('/bounties?status=open&sort=reward&limit=1').then((r) => { if (r.bounties[0]) miniCard(r.bounties[0]); }).catch(() => {});
const STEP_IC = ['plus', 'shield', 'target', 'send', 'check', 'coin', 'star'];
$('#steps').innerHTML = WORKFLOW.map((w, i) => `<li class="step" data-tilt="4"><span class="pin"></span><div class="k"><span class="ic-badge">${icon(STEP_IC[i])}</span><b>STEP 0${i + 1}</b></div><h3>${w.t}</h3><p>${w.d}</p></li>`).join('');
$('#alloc-bars').innerHTML = ALLOCATIONS.map((a) => `<div class="bar" style="--c:${a.color}"><span>${a.name}</span><span class="track"><span class="fill" style="width:${a.share / 30 * 100}%"></span></span><b>${a.share}%</b></div>`).join('');
$('#road-mini').innerHTML = ROADMAP.map((r) => `<div class="card" data-tilt="6"><small>${r.phase} · ${r.when}</small><h3>${r.focus}</h3><p style="margin:0;font-size:15px">${r.items.slice(0, 3).join(' · ')}</p></div>`).join('');
const words = ['Development', 'Security', 'Design', 'Research', 'Community', 'Docs'];
const mqHTML = words.map((w) => `<span>${w}${icon('sparkle')}</span>`).join('');
$('#mq').innerHTML = mqHTML; $('#mq2').innerHTML = mqHTML;
const rep = $('#repeater');
rep.innerHTML = Array.from({ length: 6 }, (_, i) => `<span class="echo" aria-hidden="true" style="--k:${6 - i};--a:${0.12 + i * 0.1}">Get paid</span>`).join('') + '<span class="main">Get paid</span>';


/* ---------- 3D hero ---------- */
let st = null;
const host = $('#coin-stage');
st = homeScene(host, { onBreak: () => {} });
if (!st) host.innerHTML = `<div style="position:absolute;right:8%;top:22%;width:min(420px,40vw);opacity:.95">${$('.brand .bmark').outerHTML}</div>`;

boot().then(() => {
  if (st) st.intro();
  if (!RM && st) ScrollTrigger.create({ trigger: '#hero', start: 'top top', end: 'bottom top', scrub: true, onUpdate: (s) => st.setScroll(s.progress) });
  initFlow(); initFlavor(); initStack();
});
let hinted = false;
host.addEventListener('pointerdown', () => { if (!hinted) { hinted = true; toast('Tip: shake the coin quickly left and right to break it.', 'info', 3500); } }, { once: true });

/* ---------- motion path: the coin travels through the workflow ---------- */
function initFlow() {
  const flow = $('#flow'), svg = $('.flow-svg', flow), trk = $('.trk', svg), ink = $('.ink', svg), coin = $('.flow-coin', flow);
  const build = () => {
    const fr = flow.getBoundingClientRect();
    const pins = $$('.step .pin', flow).map((p) => { const r = p.getBoundingClientRect(); return [r.left + r.width / 2 - fr.left, r.top + r.height / 2 - fr.top]; });
    if (!pins.length) return;
    let d = `M${pins[0][0]} ${pins[0][1] - 60} L${pins[0][0]} ${pins[0][1]}`;
    for (let i = 1; i < pins.length; i++) {
      const [x0, y0] = pins[i - 1], [x1, y1] = pins[i], my = (y0 + y1) / 2;
      d += ` C${x0} ${my}, ${x1} ${my}, ${x1} ${y1}`;
    }
    trk.setAttribute('d', d); ink.setAttribute('d', d);
    const len = ink.getTotalLength(); ink.style.strokeDasharray = len; ink.style.strokeDashoffset = len;
    return len;
  };
  let len = build();
  let tl;
  const make = () => {
    tl && tl.scrollTrigger && tl.scrollTrigger.kill(); tl && tl.kill();
    len = build();
    if (RM) { ink.style.strokeDashoffset = 0; return; }
    tl = gsap.timeline({ scrollTrigger: { trigger: flow, start: 'top 60%', end: 'bottom 60%', scrub: 0.6 } });
    tl.to(ink, { strokeDashoffset: 0, ease: 'none' }, 0)
      .to(coin, { motionPath: { path: ink, align: ink, alignOrigin: [0.5, 0.5], autoRotate: false }, ease: 'none' }, 0);
    $$('.step', flow).forEach((s, i, arr) => tl.fromTo(s, { opacity: 0.35, scale: 0.96 }, { opacity: 1, scale: 1, duration: 0.05 }, i / arr.length));
  };
  make();
  let rt; addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { make(); ScrollTrigger.refresh(); }, 250); });
}

/* ---------- flavor swipe: categories carousel ---------- */
function initFlavor() {
  const root = $('#flavor'), slides = $('.slides', root), dots = $('.dots', root);
  slides.innerHTML = CATEGORIES.map((c, i) => `<div class="slide${i ? '' : ' on'}" style="--hue:${c.hue}" aria-hidden="${i ? 'true' : 'false'}">
      <div><span class="eyebrow">0${i + 1} / 0${CATEGORIES.length}</span><h3 style="margin:14px 0 12px">${c.name}</h3><p style="max-width:44ch;color:#dbe6fa">${c.blurb}</p><ul>${c.examples.map((e) => `<li>${e}</li>`).join('')}</ul></div>
      <div class="orb">${icon(c.icon)}</div></div>`).join('');
  dots.innerHTML = CATEGORIES.map((c, i) => `<button type="button" role="tab" aria-label="${c.name}" class="${i ? '' : 'on'}"></button>`).join('');
  const all = $$('.slide', root), dbtn = $$('button', dots);
  let cur = 0;
  const go = (n, dir = 1) => {
    n = (n + all.length) % all.length; if (n === cur) return;
    const from = all[cur], to = all[n], c = CATEGORIES[n];
    root.style.setProperty('--tint', c.tint); root.style.setProperty('--hue', c.hue);
    dbtn[cur].classList.remove('on'); dbtn[n].classList.add('on');
    from.setAttribute('aria-hidden', 'true'); to.setAttribute('aria-hidden', 'false');
    if (RM) { from.classList.remove('on'); to.classList.add('on'); cur = n; return; }
    gsap.timeline()
      .to(from.children, { xPercent: -30 * dir, opacity: 0, duration: 0.45, ease: 'power3.in', stagger: 0.05, onComplete: () => { from.classList.remove('on'); gsap.set(from.children, { clearProps: 'all' }); } })
      .add(() => to.classList.add('on'))
      .fromTo(to.children, { xPercent: 30 * dir, opacity: 0 }, { xPercent: 0, opacity: 1, duration: 0.7, ease: 'expo.out', stagger: 0.08 })
      .fromTo($('.orb', to), { scale: 0.4, rotate: -40 * dir }, { scale: 1, rotate: 0, duration: 0.9, ease: 'back.out(1.8)' }, '<');
    cur = n;
  };
  root.style.setProperty('--tint', CATEGORIES[0].tint); root.style.setProperty('--hue', CATEGORIES[0].hue);
  $('[data-next]', root).onclick = () => go(cur + 1, 1);
  $('[data-prev]', root).onclick = () => go(cur - 1, -1);
  dbtn.forEach((b, i) => { b.onclick = () => go(i, i > cur ? 1 : -1); });
  let sx = null;
  root.addEventListener('pointerdown', (e) => { sx = e.clientX; });
  root.addEventListener('pointerup', (e) => { if (sx === null) return; const dx = e.clientX - sx; if (Math.abs(dx) > 50) go(cur + (dx < 0 ? 1 : -1), dx < 0 ? 1 : -1); sx = null; });
  root.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(cur + 1, 1); if (e.key === 'ArrowLeft') go(cur - 1, -1); });
}

/* ---------- card stack: fan out on hover, or on tap for touch ---------- */
function initStack() {
  const s = $('#stack');
  s.addEventListener('click', () => s.classList.toggle('fanned'));
  ScrollTrigger.create({ trigger: s, start: 'top 60%', once: true, onEnter: () => { if (!RM) { s.classList.add('fanned'); setTimeout(() => s.classList.remove('fanned'), 1400); } } });
}

/* ---------- canvases ---------- */
halftone($('#halftone'));
inkSky($('#ink-sky'));
scratchCard($('#scratch'), { onDone: () => toast('Hype removed. What is left is the plan.', 'ok', 3000) });

/* text mask follows the pointer */
const tm = $('#tmask'), band = $('#token-band');
band.addEventListener('pointermove', (e) => { const r = band.getBoundingClientRect(); tm.style.setProperty('--tx', `${((e.clientX - r.left) / r.width) * 100}%`); tm.style.setProperty('--ty', `${((e.clientY - r.top) / r.height) * 100}%`); });
if (!RM) gsap.to(tm, { '--tx': '80%', duration: 6, ease: 'sine.inOut', yoyo: true, repeat: -1 });

/* repeater echoes spread with scroll */
if (!RM) ScrollTrigger.create({ trigger: rep, start: 'top bottom', end: 'bottom top', scrub: true, onUpdate: (s) => rep.style.setProperty('--step', `${Math.sin(s.progress * Math.PI) * -18}px`) });
gsap.from('#alloc-bars .fill', { scaleX: 0, duration: 1.4, ease: 'expo.out', stagger: 0.08, scrollTrigger: { trigger: '#alloc-bars', start: 'top 85%', once: true } });

/* split screen seam opens as it scrolls in */
if (!RM) gsap.fromTo('#split .before', { clipPath: 'inset(0 50% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', ease: 'none', scrollTrigger: { trigger: '#split', start: 'top 85%', end: 'top 35%', scrub: true } });
if (!RM) gsap.fromTo('#split .after', { clipPath: 'inset(0 0 0 50%)' }, { clipPath: 'inset(0 0 0 0%)', ease: 'none', scrollTrigger: { trigger: '#split', start: 'top 85%', end: 'top 35%', scrub: true } });
