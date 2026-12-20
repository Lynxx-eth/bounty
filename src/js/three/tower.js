/* Admin console: a holographic control grid. Glowing bars rise from a gridded floor (one per metric),
   a radar sweep circles them, and alert beacons pulse when something needs attention. */
import { createStage, THREE, starfield, dotTexture, MOBILE } from './stage.js';

export function towerScene(host) {
  const st = createStage(host, { fov: 40, z: 12 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 400 : 900, 60, 0.08));
  scene.add(new THREE.AmbientLight(0x6688ff, 0.8));
  const rig = new THREE.Group(); scene.add(rig);

  const grid = new THREE.GridHelper(14, 28, 0x2f8cff, 0x1a3a7a);
  grid.material.transparent = true; grid.material.opacity = 0.35; rig.add(grid);
  const ring = (r, o) => { const m = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.02, 128), new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: o, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 0.01; rig.add(m); return m; };
  [2, 3.5, 5].forEach((r, i) => ring(r, 0.25 - i * 0.05));

  // radar sweep
  const sweepGeo = new THREE.CircleGeometry(5, 64, 0, Math.PI / 5);
  const sweep = new THREE.Mesh(sweepGeo, new THREE.MeshBasicMaterial({ color: 0x2f8cff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  sweep.rotation.x = -Math.PI / 2; sweep.position.y = 0.02; rig.add(sweep);

  // metric bars
  const N = 8, bars = [];
  const barGeo = new THREE.BoxGeometry(0.5, 1, 0.5); barGeo.translate(0, 0.5, 0);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, r = 3.2;
    const mat = new THREE.MeshStandardMaterial({ color: 0x0d2463, emissive: 0x2f8cff, emissiveIntensity: 0.6, metalness: 0.4, roughness: 0.3, transparent: true, opacity: 0.85 });
    const m = new THREE.Mesh(barGeo, mat); m.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    const cap = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0x9fdcff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    cap.scale.setScalar(0.7); rig.add(m, cap);
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(barGeo), new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.6 }));
    m.add(edge);
    bars.push({ m, cap, h: 0.2, target: 0.4 + Math.random() * 1.5, alert: false, a });
  }
  // central core
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), new THREE.MeshBasicMaterial({ color: 0x9fdcff, wireframe: true, transparent: true, opacity: 0.7 }));
  core.position.y = 1.6; rig.add(core);
  const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0x2f8cff, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
  coreGlow.scale.setScalar(4); coreGlow.position.y = 1.6; rig.add(coreGlow);

  st.setBars = (values = [], alerts = []) => {
    const max = Math.max(1, ...values);
    bars.forEach((b, i) => { b.target = values[i] !== undefined ? 0.25 + (values[i] / max) * 3 : 0.25; b.alert = !!alerts[i]; });
  };

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0, 0.6, 0); rig.scale.setScalar(0.62); } else { rig.position.set(Math.min(4.5, 1 + a * 1.4), -1.4, 0); rig.scale.setScalar(1); }
  }
  st.onResize = layout;
  camera.position.set(0, 4.5, 12);

  st.onUpdate((dt, t) => {
    rig.rotation.y = t * 0.08 + pointer.sx * 0.3;
    sweep.rotation.z = -t * 1.2;
    core.rotation.y = t * 0.6; core.rotation.x = t * 0.3;
    coreGlow.material.opacity = 0.45 + Math.sin(t * 2) * 0.15;
    bars.forEach((b, i) => {
      b.h += (b.target - b.h) * 0.05;
      b.m.scale.y = b.h; b.cap.position.set(b.m.position.x, b.h + 0.2, b.m.position.z);
      const swept = Math.max(0, Math.cos(((t * 1.2) % (Math.PI * 2)) + b.a - Math.PI / 2));
      const c = b.alert ? new THREE.Color('#ffc24b') : new THREE.Color('#2f8cff');
      b.m.material.emissive.copy(c); b.m.material.emissiveIntensity = 0.45 + swept * 0.8 + (b.alert ? Math.sin(t * 6) * 0.3 + 0.3 : 0);
      b.cap.material.color.copy(b.alert ? c : new THREE.Color('#9fdcff'));
    });
    camera.position.y = 4.5 - pointer.sy * 0.8; camera.lookAt(0, 0.5, 0);
  });
  layout(); st.start();
  return st;
}
