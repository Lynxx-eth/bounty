import { boot, gsap, ScrollTrigger } from '../core/site.js';
import { $, $$, RM, esc, avatars } from '../core/fx.js';
import { icon } from '../core/icons.js';
import { CONFIG } from '../config.js';
import { CATEGORIES } from '../data.js';
import { constellationScene } from '../three/constellation.js';
import { cardsAtSea, spiralGallery } from '../core/canvasfx.js';

const st = constellationScene($('#const-stage'));

/* ---- channels floating at sea ---- */
const CHANNELS = [
  ['x', 'X', 'x', 'Announcements and launch gate updates.'],
  ['telegram', 'Telegram', 'send', 'Community chat and quick questions.'],
  ['discord', 'Discord', 'chat', 'Bounty threads, reviews and disputes.'],
  ['github', 'GitHub', 'github', 'Open source code and technical bounties.'],
  ['email', 'Support email', 'mail', 'Disputes, impersonation reports and press.'],
];
$('#floaters').innerHTML = CHANNELS.map(([key, name, ic, d]) => {
  const url = CONFIG.links[key];
  const href = key === 'email' && url && !url.startsWith('mailto:') ? `mailto:${url}` : url;
  return `<div class="floater"><div class="channel">
    <span class="ci">${icon(ic)}</span><b>${esc(name)}</b><small>${esc(d)}</small>
    ${url ? `<a class="btn btn-ghost sm" href="${esc(href)}" target="_blank" rel="noopener">Open ${icon('external')}</a>` : '<span class="chip pilot">Not yet verified</span>'}
  </div></div>`;
}).join('');
cardsAtSea($('#sea'));

/* ---- roles with avatar group hover (example personas, not real people) ---- */
const ROLES = [
  { t: 'Contributors', ic: 'code', d: 'Claim pilot bounties, ship the work and get paid in XRS by the sponsor.',
    items: ['Developers and designers', 'Testers and QA', 'Writers and researchers'],
    av: [{ i: 'DV', tip: 'Example: developer' }, { i: 'DS', tip: 'Example: designer' }, { i: 'QA', tip: 'Example: tester' }, { i: 'WR', tip: 'Example: writer' }, 'R1', 'R2', 'R3'] },
  { t: 'Sponsors', ic: 'target', d: 'Teams and builders who fund tasks that move the Xeris ecosystem forward.',
    items: ['Clear scope and rewards', 'Pay accepted work', 'Record the payment reference'],
    av: [{ i: 'TM', tip: 'Example: project team' }, { i: 'DA', tip: 'Example: DAO' }, { i: 'BL', tip: 'Example: builder' }, 'S1', 'S2'] },
  { t: 'Reviewers', ic: 'shield', d: 'Moderators who check listings, help with acceptance and handle disputes.',
    items: ['Review new listings', 'Flag prohibited tasks', 'Publish dispute outcomes'],
    av: [{ i: 'MD', tip: 'Example: moderator' }, { i: 'AD', tip: 'Example: admin' }, { i: 'MT', tip: 'Example: mentor' }] },
];
$('#roles').innerHTML = ROLES.map((r) => `<div class="card" data-tilt>
  <div class="role-top"><span class="sticker">${icon(r.ic)}</span>${avatars(r.av, 4)}</div>
  <h3 style="text-transform:uppercase">${esc(r.t)}</h3><p class="muted" style="margin:0">${esc(r.d)}</p>
  <ul>${r.items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
  <a class="more" href="./bounties.html">Learn more<span class="arr">${icon('arrow')}${icon('arrow')}</span></a></div>`).join('');

/* ---- spiral gallery of contribution types ---- */
const cats = Object.entries(CATEGORIES);
$('#helix').innerHTML = cats.concat(cats.slice(0, 2)).map(([, c], i) => {
  const extra = i >= cats.length;
  const label = extra ? (i === cats.length ? 'Translation' : 'Ecosystem tooling') : c.label || c.name;
  const blurb = extra ? (i === cats.length ? 'Bring docs and guides to more languages across the Xeris community.' : 'Explorers, scripts and integrations other builders can reuse.') : c.blurb;
  return `<div class="sp" style="--tint:${c.tint || 'rgba(47,140,255,.2)'}"><span class="ci" style="display:grid;place-items:center;width:42px;height:42px;border-radius:13px;background:${c.tint || 'rgba(47,140,255,.2)'};color:${c.hue || '#9fdcff'}">${icon(extra ? (i === cats.length ? 'book' : 'layers') : c.icon)}</span><b>${esc(label)}</b><p>${esc(blurb)}</p></div>`;
}).join('');
const spiral = $('#spiral');
spiralGallery(spiral);

boot().then(() => {
  /* scroll turns the spiral while it is on screen */
  ScrollTrigger.create({ trigger: spiral, start: 'top 80%', end: 'bottom 20%', onUpdate: (s) => spiral.setScroll?.(s.progress) });
  /* stars form the mark as the hero scrolls away */
  ScrollTrigger.create({ trigger: '#hero', start: 'top top', end: 'bottom top', onUpdate: (s) => st?.setForm(s.progress * 1.4) });
  if (!RM) gsap.from('.stickers .sticker', { y: 60, scale: 0, rotate: () => gsap.utils.random(-40, 40), duration: .9, stagger: .08, ease: 'back.out(2)', scrollTrigger: { trigger: '.stickers', start: 'top 90%' } });
});
