/* Shared boot for every page: smooth scroll, nav, cursor, reveals, transitions, wallet button. */
import '../../css/base.css';
import '../../css/fx.css';
import '../../css/pages.css';
import '../../css/market.css';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { ScrambleTextPlugin } from 'gsap/ScrambleTextPlugin';
import Lenis from 'lenis';
import { initTransitions } from './transitions.js';
import { $, $$, RM, FINE, tilt, numberPop, waveText, variableFont, swapTo, toast, iconSwap } from './fx.js';
import { initWallet, onWallet, connect, shortAddr, walletState } from './wallet.js';
import { CONFIG } from '../config.js';
import { initAccountUI, loadSession } from './session.js';

gsap.registerPlugin(ScrollTrigger, SplitText, ScrambleTextPlugin);
export { gsap, ScrollTrigger };
export let lenis = null;
export const PAGE = (document.querySelector('meta[name="bnty-page"]') || {}).content || 'index';

function smoothScroll() {
  if (RM) return;
  lenis = new Lenis({ lerp: 0.1, smoothWheel: true, wheelMultiplier: 0.95 });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  window.__bntyLenis = lenis;
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]'); if (!a) return;
    const t = document.querySelector(a.getAttribute('href')); if (!t) return;
    e.preventDefault(); lenis.scrollTo(t, { offset: -90 });
  });
}

function nav() {
  const navEl = $('#nav'); if (!navEl) return;
  let last = 0;
  const onScroll = (y) => { navEl.classList.toggle('hide', y > 200 && y > last && !document.body.classList.contains('menu-open')); last = y; };
  if (lenis) lenis.on('scroll', (e) => onScroll(e.scroll)); else addEventListener('scroll', () => onScroll(scrollY), { passive: true });

  // dropdown menu morph
  const more = $('.nav-more', navEl);
  if (more) {
    const btn = more.querySelector('button');
    const set = (open) => { more.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); set(!more.classList.contains('open')); });
    more.addEventListener('pointerenter', () => FINE && set(true));
    more.addEventListener('pointerleave', () => FINE && set(false));
    document.addEventListener('click', (e) => { if (!more.contains(e.target)) set(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { set(false); btn.focus(); } });
  }
  // mobile menu with icon swap
  const burger = $('.burger'), mm = $('.mmenu');
  if (burger && mm) {
    burger.addEventListener('click', () => {
      const open = !mm.classList.contains('open');
      mm.classList.toggle('open', open); document.body.classList.toggle('menu-open', open);
      burger.setAttribute('aria-expanded', open); burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      iconSwap(burger, open ? 'close' : 'menu');
      open ? lenis && lenis.stop() : lenis && lenis.start();
    });
  }
}

function cursor() {
  if (!FINE || RM) return;
  const ring = $('.cursor:not(.dot)'), dot = $('.cursor.dot'); if (!ring) return;
  const xr = gsap.quickTo(ring, 'x', { duration: 0.35, ease: 'power3' }), yr = gsap.quickTo(ring, 'y', { duration: 0.35, ease: 'power3' });
  addEventListener('pointermove', (e) => { xr(e.clientX); yr(e.clientY); dot.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; }, { passive: true });
  document.addEventListener('pointerover', (e) => ring.classList.toggle('big', !!e.target.closest('a, button, [data-cursor="big"], input, select, textarea, label')));
}

/* text reveal: lines rise out of a mask as they scroll in */
function splitReveal(root = document) {
  $$('[data-split]', root).forEach((el) => {
    if (el.__split) return; el.__split = 1;
    if (RM) { el.classList.add('split-ok'); return; }
    const s = new SplitText(el, { type: 'lines', mask: 'lines', linesClass: 'sl' });
    el.classList.add('split-ok');
    gsap.from(s.lines, { yPercent: 110, rotate: 2, duration: 1.05, ease: 'expo.out', stagger: 0.09, scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
  });
  $$('[data-reveal]', root).forEach((el) => {
    if (el.__rev || RM) return; el.__rev = 1;
    gsap.from(el, { y: 50, opacity: 0, duration: 1, ease: 'expo.out', delay: +(el.dataset.reveal || 0), scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
  });
  $$('[data-stagger]', root).forEach((el) => {
    if (el.__stg || RM) return; el.__stg = 1;
    gsap.from(el.children, { y: 60, opacity: 0, duration: 0.9, ease: 'expo.out', stagger: 0.08, scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
  });
}

/* text scramble on enter and on hover */
function scramble(root = document) {
  $$('[data-scramble]', root).forEach((el) => {
    if (el.__scr) return; el.__scr = 1;
    const txt = el.textContent;
    const run = () => !RM && gsap.to(el, { duration: 1, scrambleText: { text: txt, chars: '01BNTY$#%&*<>', speed: 0.6, revealDelay: 0.1 } });
    ScrollTrigger.create({ trigger: el, start: 'top 92%', once: true, onEnter: run });
    (el.closest('a, button') || el).addEventListener('pointerenter', run);
  });
}

function counters(root = document) {
  $$('[data-count]', root).forEach((el) => {
    if (el.__cnt) return; el.__cnt = 1;
    ScrollTrigger.create({ trigger: el, start: 'top 90%', once: true, onEnter: () => numberPop(el) });
  });
}

/* footer rippling lake: ripples swell when the pointer is near the reflection */
function lake() {
  const turb = $('#lake-turb'), disp = $('#lake-disp'), host = $('.lake');
  if (!turb || !host || RM) return;
  let energy = 0, t = 0, visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(host);
  host.addEventListener('pointermove', () => { energy = Math.min(1, energy + 0.08); });
  gsap.ticker.add(() => {
    if (!visible) return;
    t += 0.008; energy *= 0.985;
    turb.setAttribute('baseFrequency', `${(0.006 + Math.sin(t) * 0.002).toFixed(4)} ${(0.08 + Math.cos(t * 1.3) * 0.02 + energy * 0.05).toFixed(4)}`);
    disp.setAttribute('scale', (12 + energy * 40).toFixed(1));
  });
}

function walletButton() {
  const btns = $$('[data-wallet-btn]');
  onWallet((s) => {
    btns.forEach((b) => {
      const sw = b.querySelector('.swap');
      b.classList.toggle('btn-primary', s.status !== 'connected');
      if (s.status === 'connecting') { swapTo(sw, 1); b.setAttribute('aria-busy', 'true'); }
      else if (s.status === 'connected' || s.status === 'wrong-network') {
        b.removeAttribute('aria-busy');
        const labels = sw.children; labels[2].textContent = s.status === 'wrong-network' ? 'Wrong network' : shortAddr(s.address);
        swapTo(sw, 2); b.setAttribute('aria-label', `Wallet ${shortAddr(s.address)}. Open dashboard`);
      } else { b.removeAttribute('aria-busy'); swapTo(sw, 0); b.setAttribute('aria-label', 'Connect Xeris Wallet'); }
    });
  });
  btns.forEach((b) => b.addEventListener('click', async () => {
    const st = walletState();
    if (st.status === 'connected' || st.status === 'wrong-network') { if (PAGE !== 'dashboard') location.href = './dashboard.html'; return; }
    if (st.status === 'unavailable') {
      toast('Xeris Wallet was not found in this browser. Opening the install page in a new tab.', 'info', 6000);
      window.open(CONFIG.walletInstallUrl, '_blank', 'noopener');
      return;
    }
    try { await connect(); toast('Wallet connected. Signing always happens inside your wallet.', 'ok'); }
    catch (e) { toast(walletState().error || 'Could not connect the wallet.', 'bad'); }
  }));
}

/* call after injecting new markup */
export function refresh(root = document) { splitReveal(root); scramble(root); counters(root); tilt(root); $$('[data-wave]', root).forEach(waveText); $$('[data-vf]', root).forEach(variableFont); ScrollTrigger.refresh(); }

export function boot() {
  smoothScroll();
  initTransitions(PAGE);
  nav();
  cursor();
  lake();
  walletButton();
  initWallet();
  initAccountUI();
  loadSession();
  tilt();
  // line splitting must wait for the web fonts, or the line breaks are measured wrong
  const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
  return Promise.race([fonts, new Promise((r) => setTimeout(r, 1800))]).then(() => {
    refresh();
    addEventListener('load', () => ScrollTrigger.refresh());
  });
}
