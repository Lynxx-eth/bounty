/* Page transitions. Each destination page has its own cover/reveal style:
   index: logo portal · bounties: blinds · post: pixelate · dashboard: shatter
   tokenomics: split screen · roadmap: push · docs: page curl · community: kaleidoscope
   bounty: iris · report: scanlines · admin: tile grid */
import { gsap } from 'gsap';
import { B_PATH, VIEWBOX } from './logo.js';

const MAP = {
  index: { tx: 'portal', name: 'Home', n: 1 }, bounties: { tx: 'blinds', name: 'Bounties', n: 2 },
  post: { tx: 'pixel', name: 'Post a bounty', n: 3 }, dashboard: { tx: 'shatter', name: 'Dashboard', n: 4 },
  tokenomics: { tx: 'split', name: 'Tokenomics', n: 5 }, roadmap: { tx: 'push', name: 'Roadmap', n: 6 },
  docs: { tx: 'curl', name: 'Docs & risks', n: 7 }, community: { tx: 'kaleido', name: 'Community', n: 8 },
  bounty: { tx: 'iris', name: 'Bounty', n: 9 }, report: { tx: 'scan', name: 'Security reports', n: 10 },
  admin: { tx: 'grid', name: 'Admin console', n: 11 },
};
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const W = () => innerWidth, H = () => innerHeight;
const done = (tl) => new Promise((r) => tl.eventCallback('onComplete', r));

function pageFromUrl(url) {
  const f = url.pathname.split('/').pop();
  if (!f || f === 'index.html') return 'index';
  return f.replace('.html', '');
}

function label(el, id) {
  const l = document.createElement('div');
  l.className = 'label';
  l.innerHTML = `<b>${MAP[id].name}</b><small>BOUNTY · ${String(MAP[id].n).padStart(2, '0')}</small>`;
  el.appendChild(l);
  return l;
}
function piece(el, css = {}) {
  const d = document.createElement('div');
  d.className = 'piece';
  Object.assign(d.style, css);
  el.appendChild(d);
  return d;
}

/* ---------- styles ---------- */
const STYLES = {
  portal: {
    build(el) {
      const vb = VIEWBOX.split(' ').map(Number);
      el.insertAdjacentHTML('beforeend', `<svg class="full" viewBox="0 0 ${W()} ${H()}" preserveAspectRatio="none">
        <defs>
          <radialGradient id="txg" cx="50%" cy="40%" r="80%"><stop offset="0" stop-color="#0b1f55"/><stop offset=".6" stop-color="#040b20"/><stop offset="1" stop-color="#02040a"/></radialGradient>
          <linearGradient id="txb" x1="0" y1="0" x2=".3" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#9fdcff"/><stop offset="1" stop-color="#2f8cff"/></linearGradient>
          <mask id="txm" maskUnits="userSpaceOnUse" x="0" y="0" width="${W()}" height="${H()}">
            <rect width="${W()}" height="${H()}" fill="#fff"/>
            <g class="hole"><path d="${B_PATH}" fill="#000" fill-rule="evenodd"/></g>
          </mask>
        </defs>
        <rect class="bgr" width="${W()}" height="${H()}" fill="url(#txg)" mask="url(#txm)"/>
        <g class="mark"><path d="${B_PATH}" fill="url(#txb)" fill-rule="evenodd" stroke="#4fa8ff" stroke-width="1.2"/></g>
      </svg>`);
      // centre of the B stem, so scaling keeps the solid part over the screen centre
      this.cx = 64; this.cy = 72; this.vb = vb;
      el.querySelector('.mark').setAttribute('transform', 'scale(0)');
      el.querySelector('.hole').setAttribute('transform', 'scale(0)');
    },
    cover(el) {
      const mark = el.querySelector('.mark'), hole = el.querySelector('.hole'), bgr = el.querySelector('.bgr');
      hole.setAttribute('transform', 'scale(0)');
      const st = { s: 0.01, r: -25 };
      gsap.set(bgr, { opacity: 0 });
      const tl = gsap.timeline();
      tl.to(st, { s: 2.2, r: 0, duration: 0.55, ease: 'back.out(1.6)', onUpdate: () => mark.setAttribute('transform', `translate(${W() / 2} ${H() / 2}) rotate(${st.r}) scale(${st.s}) translate(${-this.cx} ${-this.cy})`) })
        .to(bgr, { opacity: 1, duration: 0.3 }, 0.2)
        .to(st, { s: 90, duration: 0.55, ease: 'power3.in', onUpdate: () => mark.setAttribute('transform', `translate(${W() / 2} ${H() / 2}) scale(${st.s}) translate(${-this.cx} ${-this.cy})`) }, 0.6);
      return tl;
    },
    reveal(el) {
      const mark = el.querySelector('.mark'), hole = el.querySelector('.hole');
      const st = { s: 0.01 };
      const set = () => {
        const t = `translate(${W() / 2} ${H() / 2}) scale(${st.s}) translate(${-this.cx} ${-this.cy})`;
        hole.setAttribute('transform', t); mark.setAttribute('transform', t);
      };
      set();
      const tl = gsap.timeline();
      tl.to(st, { s: 1.6, duration: 0.5, ease: 'power2.out', onUpdate: set })
        .to(st, { s: 120, duration: 0.95, ease: 'power3.in', onUpdate: set }, 0.55)
        .to(mark, { opacity: 0, duration: 0.5 }, 0.75);
      return tl;
    },
  },

  blinds: {
    n: 9,
    build(el) {
      el.style.perspective = '1400px';
      this.p = [];
      for (let i = 0; i < this.n; i++) this.p.push(piece(el, { left: 0, right: 0, top: `${(i / this.n) * 100}%`, height: `${100 / this.n + 0.3}%` }));
      this.p.forEach((p) => p.classList.add('edge'));
    },
    cover() { return gsap.timeline().fromTo(this.p, { rotateX: 90, transformOrigin: '50% 0%' }, { rotateX: 0, duration: 0.6, ease: 'power3.out', stagger: 0.045 }); },
    reveal() { return gsap.timeline().fromTo(this.p, { rotateX: 0 }, { rotateX: -90, transformOrigin: '50% 100%', duration: 0.7, ease: 'power3.in', stagger: { each: 0.05, from: 'end' } }); },
  },

  pixel: {
    build(el) {
      const size = Math.max(56, Math.round(Math.min(W(), H()) / 9));
      const cols = Math.ceil(W() / size), rows = Math.ceil(H() / size);
      this.p = [];
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const d = piece(el, { left: `${x * size}px`, top: `${y * size}px`, width: `${size + 1}px`, height: `${size + 1}px`, background: (x + y) % 2 ? '#061334' : '#071740' });
        this.p.push(d);
      }
    },
    cover() { return gsap.timeline().fromTo(this.p, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.18, ease: 'steps(3)', stagger: { each: 0.004, from: 'random' } }); },
    reveal() { return gsap.timeline().to(this.p, { opacity: 0, scale: 0.2, duration: 0.2, ease: 'steps(3)', stagger: { each: 0.005, from: 'random' } }); },
  },

  shatter: {
    build(el) {
      const cols = 6, rows = 4, pts = [];
      for (let y = 0; y <= rows; y++) for (let x = 0; x <= cols; x++) {
        const edgeX = x === 0 || x === cols, edgeY = y === 0 || y === rows;
        pts.push([(x / cols) * 100 + (edgeX ? 0 : (Math.random() - 0.5) * 9), (y / rows) * 100 + (edgeY ? 0 : (Math.random() - 0.5) * 12)]);
      }
      const at = (x, y) => pts[y * (cols + 1) + x];
      this.p = [];
      const tri = (a, b, c) => {
        const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3;
        const d = piece(el, { inset: 0, clipPath: `polygon(${a[0]}% ${a[1]}%, ${b[0]}% ${b[1]}%, ${c[0]}% ${c[1]}%)`, transformOrigin: `${cx}% ${cy}%`, background: `linear-gradient(${Math.random() * 360}deg, #0d2463, #040b20)` });
        d.dataset.cx = cx; d.dataset.cy = cy;
        this.p.push(d);
      };
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        if ((x + y) % 2) { tri(at(x, y), at(x + 1, y), at(x + 1, y + 1)); tri(at(x, y), at(x + 1, y + 1), at(x, y + 1)); }
        else { tri(at(x, y), at(x + 1, y), at(x, y + 1)); tri(at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)); }
      }
      el.style.perspective = '1200px';
    },
    fly(d) {
      const dx = (d.dataset.cx - 50) / 50, dy = (d.dataset.cy - 50) / 50;
      return { x: dx * W() * 0.7, y: dy * H() * 0.7 + 200, z: 300 + Math.random() * 500, rotation: (Math.random() - 0.5) * 140, rotationX: (Math.random() - 0.5) * 160, opacity: 0 };
    },
    cover() { return gsap.timeline().from(this.p, { x: (i, d) => this.fly(d).x, y: (i, d) => this.fly(d).y, z: (i, d) => this.fly(d).z, rotation: (i, d) => this.fly(d).rotation, opacity: 0, duration: 0.75, ease: 'power3.out', stagger: { each: 0.012, from: 'random' } }); },
    reveal() {
      return gsap.timeline().to(this.p, { x: (i, d) => this.fly(d).x, y: (i, d) => this.fly(d).y, z: (i, d) => this.fly(d).z, rotation: (i, d) => this.fly(d).rotation, rotationX: (i, d) => this.fly(d).rotationX, opacity: 0, duration: 1, ease: 'power3.in', stagger: { each: 0.008, from: 'center' } });
    },
  },

  split: {
    build(el) {
      this.l = piece(el, { left: 0, top: 0, bottom: 0, width: '50.2%' });
      this.r = piece(el, { right: 0, top: 0, bottom: 0, width: '50.2%' });
      this.seam = piece(el, { left: '50%', top: 0, bottom: 0, width: '2px', marginLeft: '-1px', background: 'linear-gradient(180deg, transparent, #9fdcff, #2f8cff, transparent)', boxShadow: '0 0 30px #2f8cff' });
    },
    cover() { return gsap.timeline().fromTo(this.l, { xPercent: -100 }, { xPercent: 0, duration: 0.6, ease: 'power4.inOut' }).fromTo(this.r, { xPercent: 100 }, { xPercent: 0, duration: 0.6, ease: 'power4.inOut' }, 0).fromTo(this.seam, { scaleY: 0 }, { scaleY: 1, duration: 0.4 }, 0.4); },
    reveal() { return gsap.timeline().to(this.seam, { scaleY: 0, duration: 0.3 }).to(this.l, { xPercent: -100, duration: 0.85, ease: 'power4.inOut' }, 0.15).to(this.r, { xPercent: 100, duration: 0.85, ease: 'power4.inOut' }, 0.15); },
  },

  push: {
    build(el) { this.p = piece(el, { inset: 0 }); this.main = document.querySelector('main'); },
    cover() {
      const tl = gsap.timeline();
      tl.fromTo(this.p, { xPercent: 100 }, { xPercent: 0, duration: 0.7, ease: 'power4.inOut' });
      if (this.main) tl.to(this.main, { x: -W() * 0.3, opacity: 0.4, duration: 0.7, ease: 'power4.inOut' }, 0);
      return tl;
    },
    reveal() {
      const tl = gsap.timeline();
      tl.to(this.p, { xPercent: -100, duration: 0.8, ease: 'power4.inOut' });
      if (this.main) tl.fromTo(this.main, { x: W() * 0.3 }, { x: 0, duration: 0.8, ease: 'power4.inOut', clearProps: 'transform' }, 0);
      return tl;
    },
  },

  curl: {
    build(el) {
      this.p = piece(el, { inset: 0 });
      this.f = document.createElement('div'); this.f.className = 'fold'; el.appendChild(this.f);
    },
    // p = how much of the screen is covered, growing from the bottom-right corner
    set(p, fromBottomRight) {
      const d = 2 * p; // diagonal coordinate: x + y (normalized, 0..2)
      const k = fromBottomRight ? 2 - d : d;
      // covered region is x + y > k (cover) or x + y < k (reveal) in the unit square
      const region = fromBottomRight ? regionGT(k) : regionLT(k);
      this.p.style.clipPath = region;
      const diag = Math.hypot(W(), H());
      const px = (k / 2) * W(), py = (k / 2) * H();
      this.f.style.transform = `translate(${px}px, ${py}px) rotate(${-Math.atan2(H(), W()) * 180 / Math.PI}deg) translate(-50%, -50%)`;
      this.f.style.width = `${diag * 1.2}px`;
      this.f.style.left = 0; this.f.style.top = 0;
      this.f.style.opacity = p > 0.02 && p < 0.98 ? 1 : 0;
    },
    cover() { const s = { p: 0 }; return gsap.timeline().to(s, { p: 1, duration: 0.85, ease: 'power2.inOut', onUpdate: () => this.set(s.p, true) }); },
    reveal() { const s = { p: 1 }; this.set(1, false); return gsap.timeline().to(s, { p: 0, duration: 0.95, ease: 'power2.inOut', onUpdate: () => this.set(s.p, false) }); },
  },

  kaleido: {
    n: 12,
    build(el) {
      this.p = [];
      for (let i = 0; i < this.n; i++) {
        const a0 = (i / this.n) * Math.PI * 2, a1 = ((i + 1) / this.n) * Math.PI * 2, R = 150;
        const pt = (a) => `${50 + Math.cos(a) * R}% ${50 + Math.sin(a) * R}%`;
        const d = piece(el, { inset: 0, clipPath: `polygon(50% 50%, ${pt(a0)}, ${pt(a1)})`, transformOrigin: '50% 50%',
          background: `repeating-conic-gradient(from ${i * 30}deg at 50% 50%, #071740 0deg 8deg, #0d2463 8deg 14deg, #2f8cff22 14deg 16deg, #040b20 16deg 30deg), radial-gradient(circle at 50% 50%, #9fdcff33, transparent 60%)` });
        if (i % 2) d.style.transform = 'scaleX(-1)';
        this.p.push(d);
      }
    },
    cover() { return gsap.timeline().fromTo(this.p, { scale: 0, rotation: -90 }, { scale: 1, rotation: 0, duration: 0.75, ease: 'power3.out', stagger: 0.03 }); },
    reveal() { return gsap.timeline().to(this.p, { scale: 2.4, rotation: 120, opacity: 0, duration: 1, ease: 'power3.in', stagger: { each: 0.03, from: 'random' } }); },
  },

  iris: {
    build(el) {
      this.p = piece(el, { inset: 0, background: 'radial-gradient(circle at 50% 50%, #0d2463, #040b20 60%, #02040a)' });
      this.r = piece(el, { left: '50%', top: '50%', width: '10px', height: '10px', borderRadius: '50%', border: '2px solid #9fdcff', boxShadow: '0 0 40px #2f8cff, inset 0 0 30px #2f8cff', background: 'transparent', transform: 'translate(-50%,-50%)' });
      this.R = Math.hypot(W(), H()) / 2 + 20;
    },
    set(rad, out) {
      this.p.style.clipPath = out ? `circle(${rad}px at 50% 50%)` : `circle(${rad}px at 50% 50%)`;
      if (out) this.p.style.webkitMaskImage = this.p.style.maskImage = `radial-gradient(circle at 50% 50%, transparent ${rad}px, #000 ${rad + 1}px)`;
      this.r.style.width = this.r.style.height = `${rad * 2}px`;
    },
    cover() { const s = { r: 0 }; this.set(0); return gsap.timeline().to(s, { r: this.R, duration: 0.75, ease: 'power3.inOut', onUpdate: () => this.set(s.r) }).to(this.r, { opacity: 0, duration: 0.2 }, 0.6); },
    reveal() {
      const s = { r: 0 }; this.p.style.clipPath = 'none'; this.set(0, true);
      return gsap.timeline().to(s, { r: this.R, duration: 0.95, ease: 'power3.inOut', onUpdate: () => this.set(s.r, true) }).fromTo(this.r, { opacity: 1 }, { opacity: 0, duration: 0.3 }, 0.7);
    },
  },

  scan: {
    n: 14,
    build(el) {
      this.p = [];
      for (let i = 0; i < this.n; i++) this.p.push(piece(el, { left: 0, right: 0, top: `${(i / this.n) * 100}%`, height: `${100 / this.n + 0.3}%`, background: i % 2 ? '#061334' : '#071740', transformOrigin: i % 2 ? '100% 50%' : '0% 50%' }));
      this.line = piece(el, { left: 0, right: 0, top: 0, height: '2px', background: '#7ff3e6', boxShadow: '0 0 24px #22d3c5, 0 0 60px #22d3c5' });
    },
    cover() { return gsap.timeline().fromTo(this.p, { scaleX: 0 }, { scaleX: 1, duration: 0.45, ease: 'power3.out', stagger: 0.03 }).fromTo(this.line, { top: '0%' }, { top: '100%', duration: 0.7, ease: 'none' }, 0); },
    reveal() { return gsap.timeline().fromTo(this.line, { top: '100%' }, { top: '0%', duration: 0.8, ease: 'none' }).to(this.p, { scaleX: 0, duration: 0.5, ease: 'power3.in', stagger: { each: 0.03, from: 'end' } }, 0.05).to(this.line, { opacity: 0, duration: 0.2 }, 0.7); },
  },

  grid: {
    build(el) {
      el.style.perspective = '1600px';
      const size = Math.max(80, Math.round(Math.min(W(), H()) / 6));
      const cols = Math.ceil(W() / size), rows = Math.ceil(H() / size);
      this.p = [];
      for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
        const d = piece(el, { left: `${x * size}px`, top: `${y * size}px`, width: `${size + 1}px`, height: `${size + 1}px`, background: 'linear-gradient(135deg, #0d2463, #040b20)', outline: '1px solid #2f8cff22' });
        d.dataset.d = x + y; this.p.push(d);
      }
    },
    cover() { return gsap.timeline().fromTo(this.p, { rotateY: -90, opacity: 0 }, { rotateY: 0, opacity: 1, duration: 0.4, ease: 'power2.out', stagger: (i, d) => d.dataset.d * 0.035 }); },
    reveal() { return gsap.timeline().to(this.p, { rotateY: 90, opacity: 0, duration: 0.45, ease: 'power2.in', stagger: (i, d) => d.dataset.d * 0.035 }); },
  },
};

/* polygons for the half-planes x+y>k and x+y<k inside the unit square (k in 0..2) */
function regionGT(k) {
  if (k <= 0) return 'polygon(0 0,100% 0,100% 100%,0 100%)';
  if (k >= 2) return 'polygon(100% 100%,100% 100%,100% 100%)';
  if (k <= 1) return `polygon(${k * 100}% 0,100% 0,100% 100%,0 100%,0 ${k * 100}%)`;
  return `polygon(100% ${(k - 1) * 100}%,100% 100%,${(k - 1) * 100}% 100%)`;
}
function regionLT(k) {
  if (k >= 2) return 'polygon(0 0,100% 0,100% 100%,0 100%)';
  if (k <= 0) return 'polygon(0 0,0 0,0 0)';
  if (k <= 1) return `polygon(0 0,${k * 100}% 0,0 ${k * 100}%)`;
  return `polygon(0 0,100% 0,100% ${(k - 1) * 100}%,${(k - 1) * 100}% 100%,0 100%)`;
}

function overlay() { return document.querySelector('.tx'); }

function make(id) {
  const el = overlay();
  el.innerHTML = '';
  el.style.perspective = '';
  const style = Object.create(STYLES[MAP[id].tx]);
  style.build(el);
  const lab = label(el, id);
  return { el, style, lab };
}

let busy = false;
export async function leaveTo(url) {
  if (busy) return; busy = true;
  const id = pageFromUrl(url);
  if (!MAP[id]) { location.href = url.href; return; }
  try { sessionStorage.setItem('bnty-tx', id); } catch (e) { /* storage blocked */ }
  if (RM) { location.href = url.href; return; }
  const { el, style, lab } = make(id);
  el.classList.add('on');
  const tl = style.cover(el);
  gsap.fromTo(lab, { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.4, delay: 0.35 });
  await done(tl);
  location.href = url.href;
  setTimeout(() => { busy = false; }, 1500);
}

export async function arrive(id) {
  const root = document.documentElement;
  let came = null;
  try { came = sessionStorage.getItem('bnty-tx'); sessionStorage.removeItem('bnty-tx'); } catch (e) { /* ignore */ }
  if (!came || RM || !MAP[id]) { root.classList.remove('tx-in'); return; }
  const { el, style, lab } = make(id);
  el.classList.add('on');
  gsap.set(lab, { opacity: 1 });
  root.classList.remove('tx-in');
  gsap.to(lab, { opacity: 0, y: -16, duration: 0.35, delay: 0.1 });
  const tl = style.reveal(el);
  await done(tl);
  el.classList.remove('on');
  el.innerHTML = '';
}

export function initTransitions(id) {
  arrive(id);
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target && a.target !== '_self') return;
    if (a.hasAttribute('download')) return;
    const url = new URL(a.getAttribute('href'), location.href);
    if (url.origin !== location.origin) return;
    if (url.pathname === location.pathname && url.hash) return; // in-page anchor
    if (url.pathname === location.pathname && url.search === location.search) { e.preventDefault(); return; }
    if (!/(\.html|\/)$/.test(url.pathname)) return;
    e.preventDefault();
    leaveTo(url);
  });
  addEventListener('pageshow', (e) => {
    if (e.persisted) { const el = overlay(); el.classList.remove('on'); el.innerHTML = ''; document.documentElement.classList.remove('tx-in'); busy = false; if (document.querySelector('main')) document.querySelector('main').style.transform = ''; }
  });
}
