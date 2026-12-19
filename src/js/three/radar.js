/* Bounties: a dotted globe where each bounty is a glowing node. Arcs travel between
   nodes like work moving between sponsors and contributors; filters light up matching nodes. */
import { createStage, THREE, starfield, dotTexture, MOBILE } from './stage.js';

export function radarScene(host, bounties = [], colors = {}) {
  const st = createStage(host, { fov: 38, z: 10 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 500 : 1100, 60, 0.08));
  scene.add(new THREE.AmbientLight(0x6688ff, 0.8));

  const R = 3;
  const globe = new THREE.Group(); scene.add(globe);

  // dotted surface (fibonacci sphere)
  const N = MOBILE ? 1800 : 3600, pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const gold = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = gold * i;
    pos.set([Math.cos(th) * r * R, y * R, Math.sin(th) * r * R], i * 3);
    const c = new THREE.Color().setHSL(0.6, 0.9, 0.35 + Math.random() * 0.25); col.set([c.r, c.g, c.b], i * 3);
  }
  const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); dg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  globe.add(new THREE.Points(dg, new THREE.PointsMaterial({ size: 0.045, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false })));

  // inner core + fresnel shell
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(R * 0.985, 64, 48), new THREE.MeshBasicMaterial({ color: 0x030a1e })));
  globe.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.12, 64, 48), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    vertexShader: 'varying vec3 n; varying vec3 v; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.); n = normalize(normalMatrix*normal); v = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: 'varying vec3 n; varying vec3 v; void main(){ float f = pow(1. - abs(dot(n, v)), 3.); gl_FragColor = vec4(vec3(.18,.55,1.)*1.4, f*.8); }',
  })));

  // latitude / longitude rings
  const ringMat = new THREE.LineBasicMaterial({ color: 0x2f8cff, transparent: true, opacity: 0.16 });
  for (let k = -2; k <= 2; k++) {
    const y = (k / 3) * R, r = Math.sqrt(R * R - y * y) * 1.003, pts = [];
    for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
    globe.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
  }
  for (let k = 0; k < 6; k++) {
    const pts = []; for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * R * 1.003, Math.sin(a) * R * 1.003, 0)); }
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat); l.rotation.y = (k / 6) * Math.PI; globe.add(l);
  }

  // bounty nodes
  const dot = dotTexture();
  const nodes = bounties.map((b, i) => {
    const lat = (Math.sin(i * 2.4 + 1) * 0.9) * (Math.PI / 2.6), lon = i * 2.39996 + 0.6;
    const p = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)).multiplyScalar(R * 1.01);
    const c = new THREE.Color(colors[b.category] || '#2f8cff');
    const g = new THREE.Group(); g.position.copy(p); g.lookAt(p.clone().multiplyScalar(2));
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    core.scale.setScalar(0.45);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.13, 40), new THREE.MeshBasicMaterial({ color: c, transparent: true, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    const spike = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 6), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.7 }));
    spike.rotation.x = Math.PI / 2; spike.position.z = 0.3;
    g.add(core, ring, spike); globe.add(g);
    return { b, g, core, ring, spike, p, phase: Math.random() * 3, on: 1, target: 1 };
  });

  // arcs between nodes
  const arcs = [];
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i].p, b = nodes[(i * 3 + 2) % nodes.length].p;
    if (a.equals(b)) continue;
    const mid = a.clone().add(b).multiplyScalar(0.5); mid.setLength(R * (1.35 + a.distanceTo(b) * 0.08));
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    const g = new THREE.BufferGeometry().setFromPoints(curve.getPoints(80));
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending }));
    globe.add(line);
    const head = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); head.scale.setScalar(0.25); globe.add(head);
    arcs.push({ line, g, curve, head, t: Math.random(), speed: 0.18 + Math.random() * 0.2 });
  }

  // a scanning ring that sweeps the globe
  const scan = new THREE.Mesh(new THREE.TorusGeometry(R * 1.02, 0.012, 8, 128), new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending }));
  scan.rotation.x = Math.PI / 2; globe.add(scan);

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { globe.position.set(0, 1.9, 0); globe.scale.setScalar(0.8); } else { globe.position.set(Math.min(3.6, 1 + a * 1.25), 0, 0); globe.scale.setScalar(1); }
  }
  st.onResize = layout;

  // drag to rotate
  const s = { ry: 0, rx: 0.25, vy: 0.08, drag: false, lx: 0, ly: 0 };
  const el = st.renderer.domElement; el.style.touchAction = 'pan-y';
  el.addEventListener('pointerdown', (e) => { s.drag = true; s.lx = e.clientX; s.ly = e.clientY; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', (e) => { if (!s.drag) return; s.vy = (e.clientX - s.lx) * 0.004; s.rx = Math.max(-0.8, Math.min(0.8, s.rx + (e.clientY - s.ly) * 0.003)); s.lx = e.clientX; s.ly = e.clientY; });
  const up = () => { s.drag = false; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);

  st.highlight = (cat) => { nodes.forEach((n) => { n.target = !cat || cat === 'all' || n.b.category === cat ? 1 : 0.15; }); };

  st.onUpdate((dt, t) => {
    if (!s.drag) s.vy += (0.08 - s.vy) * 0.02;
    s.ry += s.vy * dt * 2;
    globe.rotation.set(s.rx + pointer.sy * 0.1, s.ry + pointer.sx * 0.2, 0);
    nodes.forEach((n) => {
      n.on += (n.target - n.on) * 0.08;
      const k = ((t * 0.7 + n.phase) % 1.6) / 1.6;
      n.ring.scale.setScalar(1 + k * 4); n.ring.material.opacity = (1 - k) * n.on;
      n.core.material.opacity = n.on; n.core.scale.setScalar(0.35 + n.on * 0.15 + Math.sin(t * 3 + n.phase) * 0.04);
      n.spike.material.opacity = 0.7 * n.on;
    });
    arcs.forEach((a) => {
      a.t = (a.t + dt * a.speed) % 1.4;
      const p = Math.min(1, a.t);
      a.g.setDrawRange(Math.floor(Math.max(0, a.t - 0.4) * 80), Math.floor(Math.min(0.4, p) * 80 + 1));
      a.head.position.copy(a.curve.getPoint(p)); a.head.material.opacity = a.t < 1 ? 1 : 0;
    });
    scan.position.y = Math.sin(t * 0.6) * R * 0.95; scan.scale.setScalar(Math.sqrt(Math.max(0.01, 1 - (scan.position.y / (R * 1.02)) ** 2)));
    camera.position.x += (pointer.sx * 0.4 - camera.position.x) * 0.05; camera.lookAt(0, 0, 0);
  });
  layout(); st.start();
  return st;
}
