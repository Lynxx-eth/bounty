/* Shared HTML partials, injected into every page by the Vite plugin in vite.config.js. */
import { icon } from './src/js/core/icons.js';
import { logoSVG } from './src/js/core/logo.js';
import { CONFIG } from './src/js/config.js';

export const PAGES = [
  { id: 'index',      file: 'index.html',      name: 'Home',          tx: 'portal',  blurb: 'The board, the token and the plan' },
  { id: 'bounties',   file: 'bounties.html',   name: 'Bounties',      tx: 'blinds',  blurb: 'Browse open work' },
  { id: 'post',       file: 'post.html',       name: 'Post a bounty', tx: 'pixel',   blurb: 'Fund a scoped task' },
  { id: 'dashboard',  file: 'dashboard.html',  name: 'Dashboard',     tx: 'shatter', blurb: 'Wallet, claims and payments' },
  { id: 'tokenomics', file: 'tokenomics.html', name: 'Tokenomics',    tx: 'split',   blurb: 'Supply, allocations, vesting' },
  { id: 'roadmap',    file: 'roadmap.html',    name: 'Roadmap',       tx: 'push',    blurb: 'Launch gates and phases' },
  { id: 'docs',       file: 'docs.html',       name: 'Docs & risks',  tx: 'curl',    blurb: 'Rules, FAQ and disclosures' },
  { id: 'community',  file: 'community.html',  name: 'Community',     tx: 'kaleido', blurb: 'Channels and contributors' },
];
const byId = Object.fromEntries(PAGES.map((p) => [p.id, p]));
const href = (id) => (id === 'index' ? './' : `./${byId[id].file}`);
const cur = (id, page) => (id === page ? ' aria-current="page"' : '');

export function head(page) {
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#02040a">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Exo+2:ital,wght@0,300..900;1,300..900&family=JetBrains+Mono:wght@400;600&family=Manrope:wght@400..800&display=swap">
<script>try{if(sessionStorage.getItem('bnty-tx')){document.documentElement.classList.add('tx-in');setTimeout(function(){document.documentElement.classList.remove('tx-in')},4500)}}catch(e){}</script>
<meta name="bnty-page" content="${page}" data-tx="${byId[page].tx}">`;
}

export function chrome(page) {
  return `<a class="skip" href="#main">Skip to content</a>
<div class="bg-stars" aria-hidden="true"></div><div class="bg-grain" aria-hidden="true"></div>
<div class="tx" aria-hidden="true"></div>
<div class="toasts" role="status" aria-live="polite"></div>
<div class="cursor" aria-hidden="true"></div><div class="cursor dot" aria-hidden="true"></div>
<header class="nav" id="nav">
  <div class="nav-in">
    <a class="brand" href="./" aria-label="BOUNTY home">${logoSVG({ size: 40 })}<span>BOUNTY<small>$${CONFIG.ticker} · XERIS</small></span></a>
    <nav class="nav-links" aria-label="Main">
      <a href="${href('bounties')}"${cur('bounties', page)}>Bounties</a>
      <a href="${href('tokenomics')}"${cur('tokenomics', page)}>Tokenomics</a>
      <a href="${href('roadmap')}"${cur('roadmap', page)}>Roadmap</a>
      <a href="${href('community')}"${cur('community', page)}>Community</a>
      <div class="nav-more">
        <button type="button" aria-expanded="false" aria-haspopup="true">More ${icon('chevron')}</button>
        <div class="dd" role="menu">
          <a role="menuitem" href="${href('post')}"${cur('post', page)}><span class="ic">${icon('plus')}</span><span><b>Post a bounty</b><span>Fund a scoped task</span></span></a>
          <a role="menuitem" href="${href('dashboard')}"${cur('dashboard', page)}><span class="ic">${icon('wallet')}</span><span><b>Dashboard</b><span>Wallet, claims and payments</span></span></a>
          <a role="menuitem" href="${href('docs')}"${cur('docs', page)}><span class="ic">${icon('doc')}</span><span><b>Docs & risks</b><span>Rules, FAQ, disclosures</span></span></a>
        </div>
      </div>
    </nav>
    <div class="nav-cta">
      <button class="btn btn-primary sm wallet-btn" type="button" data-wallet-btn aria-label="Connect Xeris Wallet">${icon('wallet')}<span class="wtxt swap"><span class="on">Connect</span><span>Connecting…</span><span>Connected</span></span></button>
      <button class="burger" type="button" aria-label="Open menu" aria-expanded="false">${icon('menu')}</button>
    </div>
  </div>
</header>
<nav class="mmenu" aria-label="Mobile">
  ${PAGES.map((p, i) => `<a href="${href(p.id)}"${cur(p.id, page)} style="transition-delay:${0.08 + i * 0.04}s"><small>0${i + 1}</small>${p.name}</a>`).join('\n  ')}
</nav>`;
}

export function pager(page, nextId) {
  const n = byId[nextId];
  return `<a class="pager wrap" href="${href(nextId)}" data-cursor="big">
  <small>Next · 0${PAGES.indexOf(n) + 1} / 0${PAGES.length}</small>
  <span class="big">${n.name}</span>
  <span class="more" style="margin-top:20px">${n.blurb}<span class="arr">${icon('arrow')}${icon('arrow')}</span></span>
</a>`;
}

function social(label, key, ic) {
  const url = CONFIG.links[key];
  return url
    ? `<li><a href="${url}" target="_blank" rel="noopener">${label}</a></li>`
    : `<li class="unverified" title="Link appears once the handle is verified">${label} · not yet verified</li>`;
}

export function footer(page) {
  return `<footer class="footer">
  <div class="wrap">
    <div class="foot-grid">
      <div>
        <a class="brand" href="./">${logoSVG({ size: 40 })}<span>BOUNTY<small>$${CONFIG.ticker}</small></span></a>
        <p class="muted" style="margin-top:16px;max-width:36ch">A practical bounty board for the Xeris ecosystem. Work gets rewarded. Contributions get paid.</p>
      </div>
      <div><h4>Platform</h4><ul>
        <li><a href="${href('bounties')}">Bounties</a></li><li><a href="${href('post')}">Post a bounty</a></li><li><a href="${href('dashboard')}">Dashboard</a></li></ul></div>
      <div><h4>Token</h4><ul>
        <li><a href="${href('tokenomics')}">Tokenomics</a></li><li><a href="${href('roadmap')}">Roadmap</a></li><li><a href="${href('docs')}">Docs & risks</a></li></ul></div>
      <div><h4>Community</h4><ul>
        <li><a href="${href('community')}">Community hub</a></li>
        ${social('X', 'x')}${social('Telegram', 'telegram')}${social('Discord', 'discord')}</ul></div>
    </div>
    <div class="lake" aria-hidden="true">
      <div class="word">Bounty</div>
      <div class="word reflect">Bounty</div>
    </div>
    <p class="foot-note">BOUNTY is an independent project built for the Xeris ecosystem. It is not an official Xeris Technologies product and is not endorsed by Xeris. BNTY is a proposed utility token. It is not an investment, and holding it does not guarantee work, income, governance influence or liquidity. Features are labelled Live, Pilot or Planned. Only Live features are available today.</p>
    <div class="foot-base"><span>© ${new Date().getFullYear()} BOUNTY community</span><span>We will never ask for your seed phrase or private key.</span></div>
  </div>
  <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
    <defs>
      <filter id="goo"><feGaussianBlur in="SourceGraphic" stdDeviation="9" result="b"/><feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" result="g"/><feComposite in="SourceGraphic" in2="g" operator="atop"/></filter>
      <filter id="boil-1"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="1"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter>
      <filter id="boil-2"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter>
      <filter id="boil-3"><feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="13"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter>
      <filter id="lake-ripple" x="0" y="0" width="100%" height="100%"><feTurbulence id="lake-turb" type="fractalNoise" baseFrequency=".008 .09" numOctaves="2" seed="3" result="t"/><feDisplacementMap id="lake-disp" in="SourceGraphic" in2="t" scale="14" xChannelSelector="R" yChannelSelector="G"/></filter>
    </defs>
  </svg>
</footer>`;
}
