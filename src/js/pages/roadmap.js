import { boot, gsap, ScrollTrigger } from '../core/site.js';
import { $, $$, RM, esc } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { ROADMAP } from '../data.js';
import { helixScene } from '../three/helix.js';

const st = helixScene($('#helix-stage'), ROADMAP);

/* ---- phases: sticky stacking cards ---- */
$('#phases').innerHTML = ROADMAP.map((p, i) => `<article class="phase-card" style="top:${110 + i * 18}px">
  <div><span class="ph">0${i + 1}</span>
    <span class="eyebrow" style="display:flex;margin-top:18px">${esc(p.phase)} · ${esc(p.when)}</span>
    <h3>${esc(p.focus)}</h3>
    <span class="chip ${i === 0 ? 'pilot' : 'planned'}">${i === 0 ? 'Pilot · in progress' : 'Planned'}</span></div>
  <ul>${p.items.map((it) => `<li>${icon(i === 0 ? 'sparkle' : 'clock')}${esc(it)}</li>`).join('')}</ul></article>`).join('');

/* ---- launch gates (status is honest: nothing is claimed as passed) ---- */
const GATES = [
  ['0–4h', 'Identity', 'Check name and ticker conflicts, domain and social handles. Finalise brand, repository and copy.', 'pilot', 'In progress'],
  ['4–10h', 'Website & docs', 'Publish home, tokenomics, roadmap, FAQ, risk page and verified community links. Mark future utility as Planned.', 'pilot', 'In progress'],
  ['8–16h', 'Wallet & dashboard', 'Integrate the official Xeris wallet connection. Show address and network. Add the token balance only after the SDK and metadata are confirmed.', 'pilot', 'Pilot'],
  ['12–20h', 'Test rehearsal', 'Test token creation and transfers on testnet. Verify decimals, metadata, authority controls and explorer indexing.', 'planned', 'Not started'],
  ['20–30h', 'Mainnet gate', 'Confirm mainnet writes, fees, the creation path, liquidity or launchpad availability, and a small test transfer.', 'planned', 'Not started'],
  ['30–48h', 'Conditional launch', 'Create the token, verify the details, configure the disclosed launch route, and publish the token ID only if every gate passes.', 'planned', 'Not started'],
];
$('#gates').innerHTML = GATES.map(([w, t, d, s, l]) => `<div class="gate"><span class="w">${w}</span><b>${t}</b><p>${d}</p><span class="chip ${s}">${l}</span></div>`).join('');

/* ---- clock scroll dial ---- */
const clock = $('#clock');
let ticks = '';
for (let i = 0; i < 48; i++) {
  const a = (i / 48) * Math.PI * 2 - Math.PI / 2, big = i % 12 === 0, r1 = big ? 39 : 43;
  ticks += `<line class="tick${big ? ' big' : ''}" x1="${(50 + Math.cos(a) * r1).toFixed(2)}" y1="${(50 + Math.sin(a) * r1).toFixed(2)}" x2="${(50 + Math.cos(a) * 47).toFixed(2)}" y2="${(50 + Math.sin(a) * 47).toFixed(2)}"/>`;
}
clock.innerHTML = `<svg viewBox="0 0 100 100"><circle class="face" cx="50" cy="50" r="49"/>${ticks}<path class="arc" id="clock-arc" d=""/><line class="hand" id="clock-hand" x1="50" y1="50" x2="50" y2="17"/><circle cx="50" cy="50" r="4" fill="#9fdcff"/><text x="50" y="118" id="clock-txt">WEEK 1</text></svg>`;
const hand = $('#clock-hand'), arc = $('#clock-arc'), txt = $('#clock-txt');
const LABELS = ['WEEK 1', 'WKS 2–4', 'MO 2–3', '3+ MO'];
function setClock(k) {
  const a = Math.min(359.9, k * 360), r = 33, e = (a - 90) * Math.PI / 180;
  hand.setAttribute('transform', `rotate(${a.toFixed(2)} 50 50)`);
  arc.setAttribute('d', a < 0.5 ? '' : `M50 ${50 - r} A${r} ${r} 0 ${a > 180 ? 1 : 0} 1 ${(50 + Math.cos(e) * r).toFixed(2)} ${(50 + Math.sin(e) * r).toFixed(2)}`);
  txt.textContent = LABELS[Math.min(3, Math.floor(k * 4))];
}
setClock(0);

boot().then(() => {
  /* the whole page scroll flies the camera along the helix and turns the clock */
  ScrollTrigger.create({
    start: 0, end: 'max',
    onUpdate: (s) => { st.setProgress(s.progress); setClock(s.progress); },
  });
  /* clock fades out over the footer */
  gsap.fromTo(clock, { autoAlpha: 0, scale: .6 }, { autoAlpha: 1, scale: 1, duration: .8, delay: .6, ease: 'back.out(1.6)' });
  ScrollTrigger.create({ trigger: '.footer', start: 'top 85%', onEnter: () => gsap.to(clock, { autoAlpha: 0, duration: .3 }), onLeaveBack: () => gsap.to(clock, { autoAlpha: 1, duration: .3 }) });

  /* stacking cards: earlier cards recede as the next one slides over */
  if (!RM && matchMedia('(min-width: 861px)').matches) {
    const cards = $$('.phase-card');
    cards.forEach((c, i) => {
      if (i === cards.length - 1) return;
      gsap.to(c, {
        scale: .93 + i * .015, filter: 'brightness(.7)', ease: 'none',
        scrollTrigger: { trigger: cards[i + 1], start: 'top 60%', end: `top ${110 + (i + 1) * 18}px`, scrub: true },
      });
    });
  }
  /* gates slide in like a push */
  $$('.gate').forEach((g, i) => gsap.from(g, { x: i % 2 ? 80 : -80, autoAlpha: 0, duration: .8, ease: 'power3.out', scrollTrigger: { trigger: g, start: 'top 90%' } }));
});
