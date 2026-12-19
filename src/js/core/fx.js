/* Shared micro-interactions. Each function is self-contained and safe to call on any page. */
import { gsap } from 'gsap';
import { icon } from './icons.js';

export const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const FINE = matchMedia('(hover: hover) and (pointer: fine)').matches;
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- toast open / close ---------- */
export function toast(msg, type = 'info', ms = 4200) {
  const host = $('.toasts'); if (!host) return;
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.innerHTML = `<span class="ti">${icon(type === 'ok' ? 'check' : type === 'bad' ? 'alert' : 'info')}</span><p>${esc(msg)}</p><button type="button" aria-label="Dismiss">${icon('close')}</button>`;
  host.appendChild(t);
  const close = () => { if (t.classList.contains('out')) return; t.classList.add('out'); setTimeout(() => t.remove(), 420); };
  t.querySelector('button').onclick = close;
  setTimeout(close, ms);
}

/* ---------- text state swap (labels in a .swap) ---------- */
export function swapTo(swapEl, i) {
  if (!swapEl) return;
  const kids = [...swapEl.children];
  kids.forEach((k, j) => {
    if (j === i) { k.classList.remove('out'); k.classList.add('on'); }
    else if (k.classList.contains('on')) { k.classList.remove('on'); k.classList.add('out'); setTimeout(() => k.classList.remove('out'), 520); }
  });
}

/* ---------- icon swap: crossfade + rotate between two icons ---------- */
export function iconSwap(btn, name) {
  const old = btn.querySelector('svg');
  if (!old) { btn.insertAdjacentHTML('afterbegin', icon(name)); return; }
  if (RM) { old.outerHTML = icon(name); return; }
  gsap.to(old, { scale: 0.3, rotate: -90, opacity: 0, duration: 0.18, ease: 'power2.in', onComplete: () => {
    old.outerHTML = icon(name);
    gsap.fromTo(btn.querySelector('svg'), { scale: 0.3, rotate: 90, opacity: 0 }, { scale: 1, rotate: 0, opacity: 1, duration: 0.4, ease: 'back.out(2.4)' });
  } });
}

/* ---------- error state shake ---------- */
export function shake(el) { if (!el) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); setTimeout(() => el.classList.remove('shake'), 520); }

/* ---------- confetti burst ---------- */
export function confetti(x = innerWidth / 2, y = innerHeight / 2, n = 140) {
  if (RM) return;
  const c = document.createElement('canvas'); c.className = 'confetti';
  const dpr = Math.min(devicePixelRatio || 1, 2);
  c.width = innerWidth * dpr; c.height = innerHeight * dpr; document.body.appendChild(c);
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  const cols = ['#2f8cff', '#9fdcff', '#ffffff', '#5b5bff', '#22d3c5', '#ffc24b'];
  const ps = Array.from({ length: n }, () => {
    const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.3, v = 7 + Math.random() * 10;
    return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4, w: 6 + Math.random() * 7, h: 3 + Math.random() * 5, c: cols[(Math.random() * cols.length) | 0], star: Math.random() < 0.18, life: 1 };
  });
  let t0 = performance.now();
  (function tick(t) {
    const dt = Math.min(2, (t - t0) / 16.7); t0 = t;
    g.clearRect(0, 0, innerWidth, innerHeight);
    let alive = 0;
    for (const p of ps) {
      p.vy += 0.32 * dt; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.life -= 0.006 * dt;
      if (p.life <= 0 || p.y > innerHeight + 40) continue;
      alive++;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.globalAlpha = Math.min(1, p.life * 2); g.fillStyle = p.c;
      if (p.star) { g.beginPath(); for (let i = 0; i < 8; i++) { const rr = i % 2 ? 2 : 7; const a = (i * Math.PI) / 4; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.fill(); }
      else g.fillRect(-p.w / 2, -p.h / 2 * Math.abs(Math.cos(p.r * 2)), p.w, p.h * Math.abs(Math.cos(p.r * 2)) + 1);
      g.restore();
    }
    if (alive) requestAnimationFrame(tick); else c.remove();
  })(t0);
}

/* ---------- success modal with self-drawing check ---------- */
export function successModal(title, body, actions = '') {
  let bg = $('.drawer-bg.for-modal');
  if (!bg) { bg = document.createElement('div'); bg.className = 'drawer-bg for-modal'; document.body.appendChild(bg); }
  const m = document.createElement('div');
  m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
  m.innerHTML = `<svg class="success-check" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/><path d="M30 52 l14 14 l27 -30"/></svg>
    <h3>${esc(title)}</h3><p>${body}</p><div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:22px">${actions}<button class="btn btn-primary" data-close>Done</button></div>`;
  document.body.appendChild(m);
  requestAnimationFrame(() => { bg.classList.add('open'); m.classList.add('open'); });
  const close = () => { m.classList.remove('open'); bg.classList.remove('open'); setTimeout(() => m.remove(), 500); };
  m.querySelector('[data-close]').onclick = close; bg.onclick = close;
  const r = m.getBoundingClientRect(); confetti(r.left + r.width / 2, r.top + 60);
  m.querySelector('[data-close]').focus();
  return close;
}

/* ---------- input clear with dissolve: the typed text breaks into drifting particles ---------- */
export function bindClear(wrap, onClear) {
  const inp = wrap.querySelector('input, textarea');
  const btn = wrap.querySelector('.clear');
  if (!inp || !btn) return;
  const sync = () => wrap.classList.toggle('has-value', !!inp.value);
  inp.addEventListener('input', sync); sync();
  btn.addEventListener('click', () => {
    if (!inp.value) return;
    if (!RM) dissolveText(inp);
    inp.value = ''; sync(); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus();
    onClear && onClear();
  });
}
function dissolveText(inp) {
  const r = inp.getBoundingClientRect(), cs = getComputedStyle(inp);
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const c = document.createElement('canvas'); c.className = 'dissolve-canvas';
  Object.assign(c.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top - 40}px`, width: `${r.width}px`, height: `${r.height + 80}px` });
  c.width = r.width * dpr; c.height = (r.height + 80) * dpr; document.body.appendChild(c);
  const g = c.getContext('2d'); g.scale(dpr, dpr);
  g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; g.fillStyle = cs.color; g.textBaseline = 'middle';
  g.fillText(inp.value, parseFloat(cs.paddingLeft), 40 + r.height / 2);
  const img = g.getImageData(0, 0, c.width, c.height); const pts = [];
  for (let y = 0; y < c.height; y += 2 * dpr) for (let x = 0; x < c.width; x += 2 * dpr) {
    const k = ((y | 0) * c.width + (x | 0)) * 4;
    if (img.data[k + 3] > 120) pts.push({ x: x / dpr, y: y / dpr, vx: Math.random() * 1.6 + 0.4, vy: -Math.random() * 1.4, d: (x / c.width) * 30 + Math.random() * 10, a: 1 });
  }
  let f = 0;
  (function tick() {
    g.clearRect(0, 0, c.width, c.height); f++; let alive = 0;
    for (const p of pts) {
      if (f > p.d) { p.x += p.vx; p.y += p.vy; p.vy -= 0.02; p.a -= 0.025; }
      if (p.a <= 0) continue; alive++;
      g.globalAlpha = p.a; g.fillStyle = f > p.d ? '#9fdcff' : cs.color; g.fillRect(p.x, p.y, 1.6, 1.6);
    }
    if (alive && f < 140) requestAnimationFrame(tick); else c.remove();
  })();
}

/* ---------- dust delete: the element disintegrates into particles from left to right ---------- */
export function dustDelete(el) {
  return new Promise((resolve) => {
    if (RM) { el.remove(); resolve(); return; }
    const r = el.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
    const pad = 120;
    const c = document.createElement('canvas'); c.className = 'dissolve-canvas';
    Object.assign(c.style, { position: 'fixed', left: `${r.left - pad / 2}px`, top: `${r.top - pad}px`, width: `${r.width + pad}px`, height: `${r.height + pad * 1.5}px` });
    c.width = (r.width + pad) * dpr; c.height = (r.height + pad * 1.5) * dpr; document.body.appendChild(c);
    const g = c.getContext('2d'); g.scale(dpr, dpr);
    const cols = ['#9fdcff', '#2f8cff', '#c4d3ea', '#5b8cff'];
    const n = Math.min(1600, Math.round(r.width * r.height / 40));
    const ps = Array.from({ length: n }, () => { const x = Math.random() * r.width, y = Math.random() * r.height; return { x: x + pad / 2, y: y + pad, d: (x / r.width) * 40 + Math.random() * 12, vx: 0.6 + Math.random() * 1.8, vy: -0.4 - Math.random() * 1.6, a: 1, c: cols[(Math.random() * 4) | 0], s: 1 + Math.random() * 1.8 }; });
    let f = 0;
    el.style.transition = 'none';
    (function tick() {
      f++;
      const prog = Math.min(1, f / 52) * 100;
      el.style.webkitMaskImage = el.style.maskImage = `linear-gradient(90deg, transparent ${prog}%, #000 ${prog + 8}%)`;
      g.clearRect(0, 0, c.width, c.height); let alive = 0;
      for (const p of ps) {
        if (f < p.d) continue;
        p.x += p.vx; p.y += p.vy; p.vx += 0.03; p.a -= 0.018;
        if (p.a <= 0) continue; alive++;
        g.globalAlpha = p.a; g.fillStyle = p.c; g.fillRect(p.x, p.y, p.s, p.s);
      }
      if (alive || f < 60) requestAnimationFrame(tick);
      else {
        c.remove();
        gsap.to(el, { height: 0, marginTop: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, opacity: 0, duration: 0.35, ease: 'power2.inOut', onComplete: () => { el.remove(); resolve(); } });
      }
    })();
  });
}

/* ---------- like / save button with particle burst ---------- */
export function likeButton(on = false, label = 'Save bounty') {
  const burst = Array.from({ length: 8 }, (_, i) => `<i style="--a:${i * 45}deg"></i>`).join('');
  return `<button type="button" class="like${on ? ' on' : ''}" aria-pressed="${on}" aria-label="${label}">${icon('bookmark')}<span class="burst">${burst}</span></button>`;
}
export function bindLike(btn, onToggle) {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const on = onToggle();
    btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on);
    if (on) { btn.classList.remove('pop'); void btn.offsetWidth; btn.classList.add('pop'); }
  });
}

/* ---------- hourglass for deadlines ---------- */
export const hourglass = () => `<svg class="hourglass" viewBox="0 0 18 22" aria-hidden="true"><path class="frame" d="M3 1h12M3 21h12M4 1c0 6 5 7 5 10S4 15 4 21M14 1c0 6-5 7-5 10s5 4 5 10"/><path class="sand-top" d="M5.5 4h7c-.5 2.5-3.5 3.6-3.5 6-.1-2.4-3-3.5-3.5-6z"/><path class="sand-bot" d="M5 20c.6-2.4 2.4-3.4 4-4.6 1.6 1.2 3.4 2.2 4 4.6z"/><path class="stream" d="M9 10.5v6"/></svg>`;

/* ---------- avatar group ---------- */
const AV = ['#2f8cff', '#5b5bff', '#22d3c5', '#a78bfa', '#7fd4ff', '#1255d6'];
export function avatars(list, max = 4) {
  const shown = list.slice(0, max);
  return `<div class="avatars">${shown.map((a, i) => `<span class="av" style="background:${AV[i % AV.length]}" data-tip="${esc(a.tip || a)}">${esc((a.i || a).slice(0, 2).toUpperCase())}</span>`).join('')}${list.length > max ? `<span class="av more-av" data-tip="${list.length - max} more">+${list.length - max}</span>` : ''}</div>`;
}

/* ---------- 3D tilt with glare ---------- */
export function tilt(root = document) {
  if (!FINE || RM) return;
  $$('[data-tilt]', root).forEach((el) => {
    if (el.__tilt) return; el.__tilt = 1;
    if (!el.querySelector(':scope > .glare')) el.insertAdjacentHTML('beforeend', '<span class="glare" aria-hidden="true"></span>');
    const max = parseFloat(el.dataset.tilt) || 9;
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      el.classList.add('tilting');
      el.style.setProperty('--ry', `${(x - 0.5) * max * 2}deg`); el.style.setProperty('--rx', `${(0.5 - y) * max * 2}deg`);
      el.style.setProperty('--mx', `${x * 100}%`); el.style.setProperty('--my', `${y * 100}%`);
    });
    el.addEventListener('pointerleave', () => { el.classList.remove('tilting'); el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); });
  });
}

/* ---------- number pop-in: each digit springs up into place ---------- */
export function numberPop(el, { duration = 1.6 } = {}) {
  const target = parseFloat(el.dataset.count);
  const dec = +(el.dataset.dec || 0), pre = el.dataset.pre || '', suf = el.dataset.suf || '';
  const fmt = (v) => pre + v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + suf;
  if (RM) { el.textContent = fmt(target); return; }
  const final = fmt(target);
  el.innerHTML = [...final].map((ch) => `<span style="display:inline-block">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('');
  const spans = [...el.children];
  const o = { v: 0 };
  gsap.fromTo(spans, { yPercent: 110, opacity: 0, scale: 0.6 }, { yPercent: 0, opacity: 1, scale: 1, duration: 0.7, ease: 'back.out(2.2)', stagger: 0.035 });
  gsap.to(o, { v: target, duration, ease: 'expo.out', onUpdate: () => {
    const s = fmt(o.v);
    if (s.length === spans.length) spans.forEach((sp, i) => { if (sp.textContent !== s[i]) sp.textContent = s[i]; });
  }, onComplete: () => spans.forEach((sp, i) => { sp.textContent = final[i] === ' ' ? '\u00a0' : final[i]; }) });
}

/* ---------- wave text and variable-font proximity ---------- */
export function waveText(el) {
  if (el.__wave) return; el.__wave = 1;
  const txt = el.textContent; el.setAttribute('aria-label', txt); el.classList.add('wave');
  el.innerHTML = [...txt].map((c, i) => `<span aria-hidden="true" style="--i:${i}">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('');
}
export function variableFont(el) {
  if (el.__vf) return; el.__vf = 1;
  const txt = el.textContent; el.setAttribute('aria-label', txt); el.classList.add('vf');
  el.innerHTML = [...txt].map((c) => `<span aria-hidden="true">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('');
  const spans = [...el.children];
  const min = +(el.dataset.vfMin || 300), max = +(el.dataset.vfMax || 900);
  spans.forEach((s) => s.style.setProperty('--w', min));
  if (!FINE) { // touch: breathe slowly instead
    gsap.to(spans, { '--w': max, duration: 1.4, ease: 'sine.inOut', stagger: { each: 0.08, yoyo: true, repeat: -1 } });
    return;
  }
  addEventListener('pointermove', (e) => {
    const r0 = el.getBoundingClientRect();
    if (e.clientY < r0.top - 300 || e.clientY > r0.bottom + 300) return;
    spans.forEach((s) => {
      const r = s.getBoundingClientRect();
      const d = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
      s.style.setProperty('--w', Math.round(min + (max - min) * Math.max(0, 1 - d / 260)));
    });
  }, { passive: true });
}

/* ---------- jelly list: items squash and stretch with scroll velocity ---------- */
export function jelly(list, lenis) {
  if (RM || !list) return;
  let v = 0, cur = 0;
  if (lenis) lenis.on('scroll', (e) => { v = e.velocity || 0; });
  else { let last = scrollY; addEventListener('scroll', () => { v = scrollY - last; last = scrollY; }, { passive: true }); }
  gsap.ticker.add(() => {
    cur += (Math.max(-40, Math.min(40, v)) - cur) * 0.12; v *= 0.9;
    const kids = list.children;
    for (let i = 0; i < kids.length; i++) {
      const k = cur * (0.6 + (i % 3) * 0.2);
      kids[i].style.transform = Math.abs(k) < 0.05 ? '' : `skewY(${k * 0.06}deg) scaleY(${1 + Math.abs(k) * 0.003}) translateY(${-k * 0.4}px)`;
    }
  });
}

/* ---------- tabs with a sliding pill and a cube rotation between panels ---------- */
export function cubeTabs(tabsEl, panels, onChange) {
  const btns = $$('button', tabsEl);
  const pill = document.createElement('span'); pill.className = 'pill'; tabsEl.prepend(pill);
  const place = (b) => { pill.style.left = `${b.offsetLeft}px`; pill.style.width = `${b.offsetWidth}px`; };
  let cur = 0, busy = false;
  btns.forEach((b, i) => {
    b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', i === 0);
    b.addEventListener('click', () => go(i));
  });
  panels.forEach((p, i) => { p.hidden = i !== 0; p.setAttribute('role', 'tabpanel'); });
  requestAnimationFrame(() => place(btns[0]));
  addEventListener('resize', () => place(btns[cur]));
  function go(i) {
    if (i === cur || busy) return;
    const dir = i > cur ? 1 : -1, from = panels[cur], to = panels[i];
    btns[cur].setAttribute('aria-selected', 'false'); btns[i].setAttribute('aria-selected', 'true'); place(btns[i]);
    cur = i; onChange && onChange(i);
    if (RM) { from.hidden = true; to.hidden = false; return; }
    busy = true;
    const host = from.parentElement; host.style.perspective = '1600px';
    to.hidden = false;
    gsap.set(to, { position: 'absolute', inset: 0, rotateY: 90 * dir, transformOrigin: dir > 0 ? '0% 50%' : '100% 50%', opacity: 0.4 });
    gsap.timeline({ onComplete: () => { from.hidden = true; gsap.set([from, to], { clearProps: 'all' }); busy = false; } })
      .to(from, { rotateY: -90 * dir, transformOrigin: dir > 0 ? '100% 50%' : '0% 50%', opacity: 0.2, duration: 0.8, ease: 'power3.inOut' }, 0)
      .to(to, { rotateY: 0, opacity: 1, duration: 0.8, ease: 'power3.inOut' }, 0);
  }
  return { go };
}

/* ---------- copy with icon swap + text state swap ---------- */
export async function copyText(text, btn) {
  try { await navigator.clipboard.writeText(text); } catch (e) {
    const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e2) { /* ignore */ } t.remove();
  }
  if (btn) { iconSwap(btn, 'check'); setTimeout(() => iconSwap(btn, 'copy'), 1600); }
  toast('Copied to clipboard', 'ok', 2200);
}
