/* Shared three.js stage: renderer, camera, environment reflections, optional bloom,
   resize handling, pointer tracking and pausing while off-screen. */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export { THREE };
export const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const MOBILE = matchMedia('(max-width: 820px)').matches || matchMedia('(pointer: coarse)').matches;

let glOK = null;
export function webglOK() {
  if (glOK !== null) return glOK;
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2') || c.getContext('webgl');
    glOK = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext(); // free the probe context straight away
  } catch (e) { glOK = false; }
  return glOK;
}

export function createStage(host, { fov = 40, z = 8, bloom = 0, bloomRadius = 0.6, bloomThreshold = 0.6, env = true, clear = 0x02040a, alpha = false, exposure = 0.95 } = {}) {
  if (!host || !webglOK()) return null;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, MOBILE ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = exposure;
  renderer.setClearColor(clear, alpha ? 0 : 1);
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 200);
  camera.position.set(0, 0, z);

  if (env) {
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
  }

  let composer = null, bloomPass = null;
  if (/[?&]nobloom/.test(location.search)) bloom = 0;
  if (bloom > 0) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(new THREE.Vector2(256, 256), bloom, bloomRadius, bloomThreshold);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
  }

  const pointer = { x: 0, y: 0, sx: 0, sy: 0, inside: false };
  addEventListener('pointermove', (e) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = -((e.clientY / innerHeight) * 2 - 1); }, { passive: true });

  const size = { w: 1, h: 1 };
  function resize() {
    const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight;
    if (w === size.w && h === size.h) return;
    size.w = w; size.h = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    if (composer) { composer.setSize(w, h); bloomPass.resolution.set(w / 2, h / 2); }
    stage.onResize && stage.onResize(w, h);
  }
  new ResizeObserver(resize).observe(host);

  let visible = true, raf = 0, last = performance.now(), elapsed = 0;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && !raf) loop(); }, { rootMargin: '100px' }).observe(host);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && visible && !raf) loop(); });

  const updates = [];
  function loop() {
    raf = 0;
    if (!visible || document.hidden) return;
    const now = performance.now(); const dt = Math.min(0.05, (now - last) / 1000); last = now; elapsed += dt;
    pointer.sx += (pointer.x - pointer.sx) * 0.05; pointer.sy += (pointer.y - pointer.sy) * 0.05;
    for (const fn of updates) fn(dt, elapsed);
    if (composer) composer.render(); else renderer.render(scene, camera);
    if (!REDUCED) raf = requestAnimationFrame(loop);
  }

  const stage = {
    THREE, renderer, scene, camera, composer, bloomPass, pointer, size, host,
    onUpdate(fn) { updates.push(fn); },
    start() { resize(); last = performance.now(); loop(); if (REDUCED) setTimeout(loop, 300); },
    renderOnce() { if (composer) composer.render(); else renderer.render(scene, camera); },
  };
  return stage;
}

/* Soft round sprite texture for particles. */
export function dotTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(47,140,255,0)') {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(0.35, 'rgba(159,220,255,.6)'); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

/* Background starfield. */
export function starfield(count = 1500, radius = 60, size = 0.12) {
  const geo = new THREE.BufferGeometry(); const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = radius * (0.35 + Math.random() * 0.65), th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th); pos[i * 3 + 2] = -Math.abs(r * Math.cos(ph)) - 4;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ size, map: dotTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xbfe3ff });
  return new THREE.Points(geo, mat);
}

/* Text label sprite. */
export function labelSprite(text, { size = 48, color = '#eaf2ff', font = '800 italic', w = 512, h = 128 } = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  const setFont = () => { g.font = `${font} ${size}px "Exo 2", sans-serif`; };
  /* widen the canvas to fit the text (keeps the sprite's height, so wider labels just get longer) */
  setFont(); w = Math.max(w, Math.ceil(g.measureText(text).width + 60));
  c.width = w; c.height = h;
  const draw = () => {
    g.clearRect(0, 0, w, h); setFont(); g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(47,140,255,.8)'; g.shadowBlur = 18;
    g.fillText(text, w / 2, h / 2, w - 40);
  };
  draw();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  document.fonts?.ready.then(() => { draw(); t.needsUpdate = true; });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
  s.scale.set(w / h, 1, 1);
  return s;
}
