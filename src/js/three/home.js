/* Home hero: the live 3D BOUNTY coin with orbit debris, light streams, a glowing
   planet horizon and a network mesh. Drag to spin. Shake, pinch or double-click to break it. */
import { gsap } from 'gsap';
import { createStage, THREE, starfield, dotTexture, MOBILE, REDUCED } from './stage.js';
import { buildCoin } from './logo3d.js';

export function homeScene(host, { onBreak } = {}) {
  const st = createStage(host, { fov: 36, z: 11, bloom: 0 });
  if (!st) return null;
  const { scene, camera, pointer } = st;

  scene.add(new THREE.AmbientLight(0x3355aa, 0.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(3, 5, 6); scene.add(key);
  const rimL = new THREE.PointLight(0x2f8cff, 40, 20); rimL.position.set(-4, -1, 3); scene.add(rimL);
  const back = new THREE.PointLight(0x6cc4ff, 30, 20); back.position.set(2, 3, -4); scene.add(back);

  scene.add(starfield(MOBILE ? 700 : 1600, 70, 0.09));

  /* planet horizon with atmosphere glow */
  const planet = new THREE.Group();
  const pr = 14;
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(pr * 1.04, 96, 64), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    uniforms: { c: { value: new THREE.Color('#2f8cff') } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'uniform vec3 c; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 2.2); gl_FragColor = vec4(c, f*0.55); }',
  }));
  const surface = new THREE.Mesh(new THREE.SphereGeometry(pr, 96, 64), new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 } },
    vertexShader: 'varying vec3 vN; varying vec3 vP; varying vec3 vV; void main(){ vP = position; vec4 mv = modelViewMatrix*vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: `uniform float t; varying vec3 vN; varying vec3 vP; varying vec3 vV;
      float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
      void main(){
        float fr = pow(1.0 - max(dot(vN, vV), 0.0), 3.0);
        vec3 p = normalize(vP);
        vec2 g = vec2(atan(p.z, p.x) * 40.0, acos(p.y) * 40.0);
        vec2 cell = floor(g); vec2 f = fract(g) - 0.5;
        float lights = step(0.86, h(vec3(cell, 1.0))) * smoothstep(0.25, 0.0, length(f)) * (0.6 + 0.4 * sin(t * 2.0 + h(vec3(cell, 3.0)) * 6.28));
        float grid = smoothstep(0.03, 0.0, abs(fract(g.x / 6.0) - 0.5) * 0.15) + smoothstep(0.03, 0.0, abs(fract(g.y / 6.0) - 0.5) * 0.15);
        vec3 col = vec3(0.01, 0.03, 0.09) + vec3(0.2, 0.55, 1.0) * lights * 1.6 + vec3(0.1, 0.3, 0.8) * grid * 0.12 + vec3(0.18, 0.5, 1.0) * fr * 1.4;
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  planet.add(surface, atmo);
  planet.position.set(0, -pr - 3.2, -6);
  scene.add(planet);

  /* network mesh in the background */
  const NP = MOBILE ? 40 : 70;
  const npos = Array.from({ length: NP }, () => new THREE.Vector3((Math.random() - 0.5) * 26, (Math.random() - 0.3) * 14, -8 - Math.random() * 8));
  const nvel = npos.map(() => new THREE.Vector3((Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.1, 0));
  const nodeGeo = new THREE.BufferGeometry(); nodeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NP * 3), 3));
  const nodes = new THREE.Points(nodeGeo, new THREE.PointsMaterial({ size: 0.14, map: dotTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x9fdcff }));
  const maxL = NP * 6, lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxL * 6), 3));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(maxL * 6), 3));
  const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(nodes, lines);

  /* light streams rushing past */
  const SN = MOBILE ? 40 : 90;
  const streams = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.012, 1), new THREE.MeshBasicMaterial({ color: 0x6cc4ff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), SN);
  const sdat = Array.from({ length: SN }, () => ({ x: (Math.random() - 0.5) * 30, y: (Math.random() - 0.5) * 16, z: -40 + Math.random() * 45, v: 8 + Math.random() * 18, l: 1 + Math.random() * 4 }));
  scene.add(streams);

  /* the coin */
  const rig = new THREE.Group(); scene.add(rig);
  const spinner = new THREE.Group(); rig.add(spinner);
  const coinApi = buildCoin({ radius: 1.75 });
  spinner.add(coinApi.coin);
  rig.add(coinApi.halo);

  /* orbit debris: three tilted rings of chrome and blue shards */
  const debris = new THREE.Group(); rig.add(debris);
  const DN = MOBILE ? 120 : 240;
  const shard = new THREE.IcosahedronGeometry(0.05, 0);
  const dMats = [new THREE.MeshPhysicalMaterial({ color: '#cfe0ff', metalness: 1, roughness: 0.2 }), new THREE.MeshStandardMaterial({ color: '#2f8cff', emissive: '#2f8cff', emissiveIntensity: 1.6 })];
  const rings = [{ r: 2.9, tilt: 1.25, tz: 0.35, speed: 0.22 }, { r: 3.5, tilt: 1.42, tz: -0.4, speed: -0.15 }, { r: 2.4, tilt: 0.9, tz: 0.9, speed: 0.3 }];
  const dmesh = dMats.map((m) => new THREE.InstancedMesh(shard, m, DN / 2));
  dmesh.forEach((m) => debris.add(m));
  const ddat = Array.from({ length: DN }, (_, i) => { const ring = rings[i % 3]; return { ring, a: Math.random() * Math.PI * 2, off: (Math.random() - 0.5) * 0.35, s: 0.4 + Math.random() * 1.4, rot: new THREE.Euler(Math.random() * 6, Math.random() * 6, 0), burst: new THREE.Vector3() }; });
  const ringLines = rings.map((rg) => {
    const pts = []; for (let i = 0; i <= 128; i++) { const a = (i / 128) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * rg.r, 0, Math.sin(a) * rg.r)); }
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x2f8cff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending }));
    l.rotation.set(rg.tilt, 0, rg.tz); debris.add(l); return l;
  });

  /* layout */
  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0, 1.55, 0); rig.scale.setScalar(0.78); }
    else { rig.position.set(Math.min(3.4, 1.2 + a * 1.1), 0.25, 0); rig.scale.setScalar(1); }
  }
  st.onResize = layout;

  /* interaction state */
  const s = { vy: 0.35, vx: 0, rx: 0, ry: 0, drag: false, lastX: 0, lastY: 0, dirs: [], lastDir: 0, pinch0: 0, busy: false, intro: 0, scrollK: 0, flash: 0 };
  const el = st.renderer.domElement;
  el.style.touchAction = 'pan-y';
  const pts = new Map();

  function breakCoin(strength = 1.15) {
    if (s.busy) return; s.busy = true;
    coinApi.reshuffle();
    ddat.forEach((d) => d.burst.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6));
    const o = { k: coinApi.explode, b: 0 };
    s.flash = 1;
    gsap.timeline({ onComplete: () => { s.busy = false; } })
      .to(o, { k: strength, b: 1, duration: 0.55, ease: 'power3.out', onUpdate: () => { coinApi.setExplode(o.k); s.burst = o.b; } })
      .to(o, { k: 0, b: 0, duration: 1.7, ease: 'elastic.out(1, 0.55)', delay: 0.45, onUpdate: () => { coinApi.setExplode(o.k); s.burst = o.b; } });
    s.vy += 3;
    onBreak && onBreak();
  }
  st.breakCoin = breakCoin;

  el.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { const [a, b] = [...pts.values()]; s.pinch0 = Math.hypot(a.x - b.x, a.y - b.y); }
    s.drag = true; s.lastX = e.clientX; s.lastY = e.clientY; s.dirs = []; s.lastDir = 0;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && s.pinch0) { // pinch to explode
      const [a, b] = [...pts.values()]; const ratio = Math.hypot(a.x - b.x, a.y - b.y) / s.pinch0;
      if (!s.busy) coinApi.setExplode(Math.max(0, Math.min(1.2, (ratio - 1) * 1.6)));
      return;
    }
    if (!s.drag) return;
    const dx = e.clientX - s.lastX, dy = e.clientY - s.lastY; s.lastX = e.clientX; s.lastY = e.clientY;
    s.vy = dx * 0.012; s.vx = dy * 0.006;
    // shake to break: fast direction reversals
    const dir = Math.sign(dx);
    if (Math.abs(dx) > 14 && dir !== s.lastDir) { s.dirs.push(performance.now()); s.lastDir = dir; s.dirs = s.dirs.filter((t) => performance.now() - t < 900); if (s.dirs.length >= 5) { s.dirs = []; breakCoin(1.25); } }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (pts.size < 2 && s.pinch0) { s.pinch0 = 0; if (!s.busy && coinApi.explode > 0.25) breakCoin(Math.max(1, coinApi.explode)); else if (!s.busy) gsap.to({ k: coinApi.explode }, { k: 0, duration: 0.8, ease: 'elastic.out(1,.5)', onUpdate() { coinApi.setExplode(this.targets()[0].k); } }); }
    if (!pts.size) s.drag = false;
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('dblclick', () => breakCoin());
  // trackpad pinch arrives as ctrl + wheel
  let wheelK = 0, wheelT = 0;
  el.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return; e.preventDefault();
    if (s.busy) return;
    wheelK = Math.max(0, Math.min(1.2, wheelK - e.deltaY * 0.01)); coinApi.setExplode(wheelK);
    clearTimeout(wheelT); wheelT = setTimeout(() => { if (wheelK > 0.5) { breakCoin(wheelK); } else gsap.to({ k: wheelK }, { k: 0, duration: 0.8, ease: 'elastic.out(1,.5)', onUpdate() { coinApi.setExplode(this.targets()[0].k); } }); wheelK = 0; }, 260);
  }, { passive: false });
  // phone shake
  let lastShake = 0;
  addEventListener('devicemotion', (e) => {
    const a = e.accelerationIncludingGravity || e.acceleration; if (!a) return;
    const m = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
    if (m > 28 && performance.now() - lastShake > 2500) { lastShake = performance.now(); breakCoin(1.3); }
  });

  /* intro: the coin flies in from the portal */
  st.intro = () => {
    if (REDUCED) { s.intro = 1; return; }
    const o = { t: 0 };
    gsap.to(o, { t: 1, duration: 2.2, ease: 'expo.out', delay: 0.2, onUpdate: () => { s.intro = o.t; } });
  };
  st.setScroll = (k) => { s.scrollK = k; };

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3(), eul = new THREE.Euler();
  st.onUpdate((dt, t) => {
    // coin spin with inertia
    if (!s.drag) { s.vy += (0.35 - s.vy) * 0.02; s.vx *= 0.94; }
    s.ry += s.vy * dt * 2.2; s.rx += s.vx * dt * 2; s.rx *= 0.96;
    const ip = s.intro;
    spinner.rotation.set(s.rx + pointer.sy * 0.25 + Math.sin(t * 0.6) * 0.06, s.ry + (1 - ip) * 6, Math.sin(t * 0.4) * 0.05);
    spinner.position.y = Math.sin(t * 1.1) * 0.12;
    spinner.scale.setScalar(0.001 + ip);
    coinApi.halo.material.opacity = (0.55 + Math.sin(t * 2) * 0.1) * ip + s.flash * 0.8;
    s.flash *= 0.92;
    rig.rotation.y = pointer.sx * 0.18; rig.rotation.x = -pointer.sy * 0.08;
    rig.position.y += ((st.size.w / st.size.h < 0.9 ? 1.55 : 0.25) + s.scrollK * 2.2 - rig.position.y) * 0.1;
    // debris
    const burst = s.burst || 0;
    let i0 = 0, i1 = 0;
    for (let i = 0; i < DN; i++) {
      const d = ddat[i]; d.a += d.ring.speed * dt * (1 + burst * 4);
      v3.set(Math.cos(d.a) * (d.ring.r + d.off), d.off * 0.6, Math.sin(d.a) * (d.ring.r + d.off));
      v3.applyEuler(eul.set(d.ring.tilt, 0, d.ring.tz));
      v3.addScaledVector(d.burst, burst);
      d.rot.x += dt * 0.8; d.rot.y += dt * 0.6;
      q.setFromEuler(d.rot); sc.setScalar(d.s * (0.2 + ip * 0.8));
      m4.compose(v3, q, sc);
      if (i % 2) dmesh[1].setMatrixAt(i1++, m4); else dmesh[0].setMatrixAt(i0++, m4);
    }
    dmesh.forEach((m) => { m.instanceMatrix.needsUpdate = true; });
    ringLines.forEach((l) => { l.material.opacity = 0.18 * ip; });
    // network
    const np = nodeGeo.attributes.position.array;
    for (let i = 0; i < NP; i++) { const p = npos[i]; p.addScaledVector(nvel[i], dt); if (Math.abs(p.x) > 14) nvel[i].x *= -1; if (p.y > 9 || p.y < -5) nvel[i].y *= -1; np.set([p.x, p.y, p.z], i * 3); }
    nodeGeo.attributes.position.needsUpdate = true;
    const lp = lineGeo.attributes.position.array, lc = lineGeo.attributes.color.array; let n = 0;
    for (let i = 0; i < NP && n < maxL; i++) for (let j = i + 1; j < NP && n < maxL; j++) {
      const d = npos[i].distanceTo(npos[j]);
      if (d < 3.6) { const a = 1 - d / 3.6; lp.set([npos[i].x, npos[i].y, npos[i].z, npos[j].x, npos[j].y, npos[j].z], n * 6); lc.set([0.18 * a, 0.55 * a, a, 0.18 * a, 0.55 * a, a], n * 6); n++; }
    }
    lineGeo.setDrawRange(0, n * 2); lineGeo.attributes.position.needsUpdate = true; lineGeo.attributes.color.needsUpdate = true;
    // streams
    for (let i = 0; i < SN; i++) {
      const d = sdat[i]; d.z += d.v * dt * (1 + burst * 3);
      if (d.z > 8) { d.z = -40; d.x = (Math.random() - 0.5) * 30; d.y = (Math.random() - 0.5) * 16; }
      m4.compose(v3.set(d.x, d.y, d.z), q.identity(), sc.set(1, 1, d.l)); streams.setMatrixAt(i, m4);
    }
    streams.instanceMatrix.needsUpdate = true;
    // planet
    surface.material.uniforms.t.value = t;
    planet.rotation.y = t * 0.02;
    camera.position.x += (pointer.sx * 0.5 - camera.position.x) * 0.05;
    camera.position.y += (pointer.sy * 0.3 - camera.position.y) * 0.05;
    camera.lookAt(0, 0, 0);
  });

  layout();
  st.start();
  return st;
}
