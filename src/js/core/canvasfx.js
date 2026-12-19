/* Canvas effects: ink sky (shader), halftone B, scratch reveal, spiral gallery, cards at sea. */
import * as THREE from 'three';
import { gsap } from 'gsap';
import { B_PATH, SWOOSH_PATH, STAR_PATH, VIEWBOX } from './logo.js';
import { RM, FINE } from './fx.js';

const visibleLoop = (el, fn) => {
  let on = false, raf = 0;
  const tick = (t) => { raf = 0; if (!on) return; fn(t); if (!RM) raf = requestAnimationFrame(tick); };
  new IntersectionObserver(([e]) => { on = e.isIntersecting; if (on && !raf) raf = requestAnimationFrame(tick); }, { rootMargin: '80px' }).observe(el);
};

/* ---------- ink sky: blue ink clouds blooming through dark water ---------- */
export function inkSky(host) {
  let r;
  try { r = new THREE.WebGLRenderer({ antialias: false, alpha: false }); } catch (e) { return; }
  r.setPixelRatio(Math.min(devicePixelRatio || 1, 1.25));
  host.appendChild(r.domElement);
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const u = { t: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }, m: { value: new THREE.Vector2(0.5, 0.5) } };
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position, 1.); }',
    fragmentShader: `uniform float t; uniform vec2 res; uniform vec2 m; varying vec2 vUv;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 6; i++) { v += a * n(p); p = p * 2.03 + vec2(1.7, 9.2); a *= .5; } return v; }
      void main(){
        vec2 uv = vUv; uv.x *= res.x / res.y;
        vec2 q = vec2(fbm(uv * 1.6 + t * .03), fbm(uv * 1.6 + vec2(5.2, 1.3) - t * .025));
        vec2 mm = m; mm.x *= res.x / res.y;
        float pull = .25 / (1. + 8. * distance(uv, mm));
        float f = fbm(uv * 2. + q * 2.2 + pull + vec2(0., -t * .05));
        vec3 deep = vec3(.008, .016, .045), ink = vec3(.07, .28, .85), glow = vec3(.62, .86, 1.);
        vec3 col = mix(deep, ink, smoothstep(.35, .85, f));
        col = mix(col, glow, smoothstep(.72, .98, f) * .55);
        col += vec3(.18, .5, 1.) * pull * .35;
        col *= .55 + .45 * smoothstep(0., .6, vUv.y);
        gl_FragColor = vec4(col, 1.);
      }`,
  })));
  const size = () => { const w = host.clientWidth, hh = host.clientHeight; r.setSize(w, hh, false); u.res.value.set(w, hh); };
  new ResizeObserver(size).observe(host); size();
  host.addEventListener('pointermove', (e) => { const b = host.getBoundingClientRect(); gsap.to(u.m.value, { x: (e.clientX - b.left) / b.width, y: 1 - (e.clientY - b.top) / b.height, duration: 1.2, ease: 'power2.out' }); });
  visibleLoop(host, (t) => { u.t.value = t / 1000; r.render(scene, cam); });
  if (RM) { u.t.value = 12; r.render(scene, cam); }
}

/* ---------- halftone B: dot screen that swells around the pointer ---------- */
export function halftone(canvas) {
  const g = canvas.getContext('2d');
  const [, , vw, vh] = VIEWBOX.split(' ').map(Number);
  let W = 0, H = 0, cells = [], mx = -999, my = -999, dpr = 1;
  const off = document.createElement('canvas');
  function build() {
    dpr = Math.min(devicePixelRatio || 1, 2);
    W = canvas.clientWidth; H = canvas.clientHeight; canvas.width = W * dpr; canvas.height = H * dpr;
    off.width = W; off.height = H;
    const o = off.getContext('2d'); o.clearRect(0, 0, W, H);
    const s = Math.min(W / vw, H / vh) * 0.92; o.save(); o.translate((W - vw * s) / 2, (H - vh * s) / 2); o.scale(s, s);
    const gr = o.createLinearGradient(0, 0, 0, vh); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#777');
    o.fillStyle = gr; o.fill(new Path2D(B_PATH), 'evenodd'); o.fillStyle = '#bbb'; o.fill(new Path2D(SWOOSH_PATH)); o.fillStyle = '#fff'; o.fill(new Path2D(STAR_PATH)); o.restore();
    const d = o.getImageData(0, 0, W, H).data, step = Math.max(7, Math.round(W / 70));
    cells = [];
    for (let y = step / 2; y < H; y += step) for (let x = step / 2; x < W; x += step) {
      const k = d[((y | 0) * W + (x | 0)) * 4] / 255;
      cells.push({ x, y, k, r: 0, step });
    }
  }
  new ResizeObserver(build).observe(canvas); build();
  canvas.addEventListener('pointermove', (e) => { const b = canvas.getBoundingClientRect(); mx = e.clientX - b.left; my = e.clientY - b.top; });
  canvas.addEventListener('pointerleave', () => { mx = my = -999; });
  visibleLoop(canvas, (t) => {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const tt = t / 1000;
    for (const c of cells) {
      const d = Math.hypot(c.x - mx, c.y - my), near = Math.max(0, 1 - d / 140);
      const wave = 0.5 + 0.5 * Math.sin(tt * 1.6 - (c.x + c.y) * 0.012);
      const want = c.k > 0.05 ? c.step * 0.5 * (0.35 + c.k * 0.65) * (0.75 + wave * 0.25) + near * c.step * 0.25 : near * c.step * 0.32 + wave * 0.6;
      c.r += (want - c.r) * 0.18;
      if (c.r < 0.3) continue;
      g.fillStyle = c.k > 0.05 ? (near > 0.2 ? '#ffffff' : `rgba(${110 + c.k * 120},${170 + c.k * 70},255,${0.55 + c.k * 0.45})`) : 'rgba(47,140,255,.35)';
      g.beginPath(); g.arc(c.x, c.y, c.r, 0, Math.PI * 2); g.fill();
    }
  });
}

/* ---------- scratch reveal ---------- */
export function scratchCard(host, { onDone } = {}) {
  const c = host.querySelector('canvas'); const g = c.getContext('2d');
  let W, H, dpr, drawing = false, done = false, last = null;
  function paint() {
    dpr = Math.min(devicePixelRatio || 1, 2); W = host.clientWidth; H = host.clientHeight;
    c.width = W * dpr; c.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, '#9aa9c4'); gr.addColorStop(0.3, '#e9f1ff'); gr.addColorStop(0.5, '#8ea0bf'); gr.addColorStop(0.75, '#dfe8f8'); gr.addColorStop(1, '#7d8fb0');
    g.globalCompositeOperation = 'source-over'; g.fillStyle = gr; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.12})`; g.fillRect(Math.random() * W, Math.random() * H, 1.5, 1.5); }
    g.fillStyle = 'rgba(10,24,60,.85)'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `italic 900 ${Math.max(28, Math.min(64, W / 11))}px "Exo 2", sans-serif`; g.fillText('SCRATCH OFF THE HYPE', W / 2, H / 2 - 18);
    g.font = '600 14px "JetBrains Mono", monospace'; g.fillText(FINE ? 'DRAG ACROSS THE CARD' : 'RUB WITH YOUR FINGER', W / 2, H / 2 + 30);
  }
  new ResizeObserver(() => { if (!done) paint(); }).observe(host); paint();
  const pos = (e) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const scratch = (p) => {
    g.globalCompositeOperation = 'destination-out'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(40, W / 14);
    g.beginPath(); g.moveTo(...(last || p)); g.lineTo(...p); g.stroke(); last = p;
  };
  const check = () => {
    const d = g.getImageData(0, 0, c.width, c.height).data; let clear = 0, tot = 0;
    for (let i = 3; i < d.length; i += 4 * 24) { tot++; if (d[i] < 40) clear++; }
    if (clear / tot > 0.5 && !done) { done = true; host.classList.add('done'); onDone && onDone(); }
  };
  c.addEventListener('pointerdown', (e) => { drawing = true; last = null; c.setPointerCapture(e.pointerId); scratch(pos(e)); });
  c.addEventListener('pointermove', (e) => { if (drawing) scratch(pos(e)); });
  const end = () => { if (drawing) { drawing = false; check(); } };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  host.querySelector('[data-reveal-all]')?.addEventListener('click', () => { done = true; host.classList.add('done'); onDone && onDone(); });
}

/* ---------- spiral gallery: cards on a 3D helix, drag or scroll to turn ---------- */
export function spiralGallery(host) {
  const helix = host.querySelector('.helix'), cards = [...helix.children];
  const n = cards.length, step = 360 / Math.min(n, 7), rise = 70;
  /* radius: wide enough that neighbouring cards do not overlap, even on a phone */
  const radius = () => Math.max(Math.min(420, host.clientWidth * 0.36), (cards[0]?.offsetWidth || 230) * 1.25);
  let R = radius(); addEventListener("resize", () => { R = radius(); });
  let rot = 0, vel = 0, drag = false, lx = 0;
  function place() {
    cards.forEach((c, i) => {
      const a = i * step + rot;
      const y = (i + rot / step) * rise; // the card facing the viewer sits at the centre
      c.style.transform = `rotateY(${a}deg) translateZ(${R}px) translateY(${y}px)`;
      const facing = Math.cos(((a % 360) * Math.PI) / 180);
      c.style.opacity = Math.max(0.12, facing * 0.9 + 0.1);
      c.style.zIndex = Math.round(facing * 100) + 100;
    });
  }
  host.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; host.setPointerCapture(e.pointerId); });
  host.addEventListener('pointermove', (e) => { if (!drag) return; vel = (e.clientX - lx) * 0.25; lx = e.clientX; rot += vel; });
  const up = () => { drag = false; }; host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
  const clampRot = () => { const max = 0, min = -(n - 1) * step; if (rot > max) rot += (max - rot) * 0.1; if (rot < min) rot += (min - rot) * 0.1; };
  host.setScroll = (k) => { if (!drag) rot += ((-(n - 1) * step * k) - rot) * 0.15; };
  visibleLoop(host, () => { if (!drag) { rot += vel; vel *= 0.92; } clampRot(); place(); });
  place();
}

/* ---------- cards at sea: cards bob and tilt on animated waves ---------- */
export function cardsAtSea(host) {
  const svg = host.querySelector('svg.waves'), paths = [...svg.querySelectorAll('path')], floaters = [...host.querySelectorAll('.floater')];
  const wave = (x, t, k) => Math.sin(x * 0.012 + t * (0.9 + k * 0.2) + k) * (16 + k * 6) + Math.sin(x * 0.027 - t * 1.3 + k * 2) * 7;
  visibleLoop(host, (ms) => {
    const t = ms / 1000, W = host.clientWidth, H = svg.clientHeight;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    paths.forEach((p, k) => {
      const base = 40 + k * (H / 4); let d = `M0 ${H} L0 ${base}`;
      for (let x = 0; x <= W; x += 16) d += ` L${x} ${(base + wave(x, t, k)).toFixed(1)}`;
      p.setAttribute('d', d + ` L${W} ${H} Z`);
    });
    const seaTop = host.clientHeight - H;
    floaters.forEach((f, i) => {
      const x = (i + 0.5) / floaters.length * W, k = i % 2;
      const y = seaTop + 40 + k * (H / 4) + wave(x, t, k);
      const slope = wave(x + 6, t, k) - wave(x - 6, t, k);
      f.style.transform = `translate(${x - f.offsetWidth / 2}px, ${y - f.offsetHeight + 18}px) rotate(${slope * 1.6}deg)`;
    });
  });
}
