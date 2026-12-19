import { boot, gsap, ScrollTrigger } from '../core/site.js';
import { $, $$, RM, esc } from '../core/fx.js';
import { chip, statusChip } from '../core/ui.js';
import { ALLOCATIONS } from '../data.js';
import { donutScene } from '../three/donut.js';

const rows = () => $$('#alloc-table tbody tr');
const setRow = (i) => rows().forEach((r, j) => r.classList.toggle('on', j === i));
const st = donutScene($('#donut-stage'), ALLOCATIONS, { onHover: setRow });

$('#alloc-table tbody').innerHTML = ALLOCATIONS.map((a, i) => `<tr data-i="${i}"><td><span class="sw" style="background:${a.color};color:${a.color}"></span>${esc(a.name)}</td><td class="num">${a.share}%</td><td class="num">${a.tokens.toLocaleString('en-US')}</td><td class="note">${esc(a.note)}</td></tr>`).join('');
rows().forEach((r, i) => { r.addEventListener('pointerenter', () => { setRow(i); st && st.setActive(i); }); r.addEventListener('pointerleave', () => { setRow(-1); st && st.setActive(-1); }); });

/* vesting chart: % of each allocation unlocked by month */
(function vesting() {
  const svg = $('#vest'), W = 900, H = 360, L = 56, R = 20, T = 20, B = 44, M = 48;
  const x = (m) => L + (m / M) * (W - L - R), y = (p) => T + (1 - p) * (H - T - B);
  let g = '<g class="grid">';
  for (let p = 0; p <= 1.0001; p += 0.25) g += `<line x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}"/><text x="${L - 10}" y="${y(p) + 4}" text-anchor="end">${Math.round(p * 100)}%</text>`;
  for (let m = 0; m <= M; m += 6) g += `<text x="${x(m)}" y="${H - 16}" text-anchor="middle">${m}m</text>`;
  g += '</g>';
  const line = (cliff, len, col, id) => {
    const pts = [[0, 0], [cliff, 0], [cliff + len, 1], [M, 1]];
    return `<path class="ln" id="${id}" stroke="${col}" d="M${pts.map(([m, p]) => `${x(m)} ${y(p)}`).join(' L')}"/>
      <circle cx="${x(cliff)}" cy="${y(0)}" r="5" fill="${col}"/><text x="${x(cliff)}" y="${y(0) - 12}" text-anchor="middle" style="fill:${col}">cliff ${cliff}m</text>`;
  };
  svg.innerHTML = g + line(12, 36, '#5b5bff', 'v-team') + line(6, 18, '#22d3c5', 'v-part');
  if (RM) return;
  $$('.ln', svg).forEach((p) => { const len = p.getTotalLength(); p.style.strokeDasharray = len; p.style.strokeDashoffset = len; });
  gsap.to($$('.ln', svg), { strokeDashoffset: 0, duration: 2, ease: 'power2.inOut', stagger: 0.3, scrollTrigger: { trigger: svg, start: 'top 80%', once: true } });
})();

/* authority disclosure */
const AUTH = [
  ['Mint authority', 'Who can create new tokens. Target: revoked or capped at the disclosed maximum.'],
  ['Freeze / blacklist', 'Whether any account can be frozen. Disclosed even if unused.'],
  ['Metadata update', 'Who can change the name, ticker or logo.'],
  ['Upgrade authority', 'Who can change program logic, if the standard allows it.'],
  ['Treasury control', 'Signers and threshold for treasury wallets.'],
  ['Liquidity control', 'Who holds LP tokens, and any lock terms.'],
];
$('#auth').innerHTML = AUTH.map(([t, d]) => `<div class="auth-row"><div><b>${t}</b><p>${d}</p></div>${chip('pilot', 'Disclosed before launch')}</div>`).join('');

/* utility */
const UTIL = [
  ['Bounty rewards', 'Sponsors may fund eligible tasks in BNTY once transfers and wallet support are verified. Today, rewards are paid in XRS by sponsors.', 'bntyRewards'],
  ['Listing fees', 'Transparent BNTY fees for selected paid or promoted listings, only after real demand exists.', 'listingFees'],
  ['Featured placement', 'Paid and clearly labelled promotion. It never implies quality or guaranteed results.', 'featured'],
  ['Premium tools', 'Campaign analytics, team workspaces or API access, once they are delivered.', 'api'],
  ['Governance', 'Community input on grant priorities and platform policy, after legal and operational review.', 'governance'],
];
$('#util').innerHTML = UTIL.map(([t, d, k], i) => `<div class="u"><span class="ix">0${i + 1}</span><div><b>${t}</b><p>${d}</p></div>${statusChip(k)}</div>`).join('');

boot().then(() => {
  if (st && !RM) ScrollTrigger.create({ trigger: '#hero', start: 'top top', end: 'bottom top', scrub: true, onUpdate: (s) => st.setExplode(s.progress) });
});
