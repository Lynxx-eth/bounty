/* Bounty detail: a contract seal. The chrome B floats inside a ring of six lifecycle segments
   (Draft -> Funding -> Open -> In progress -> Review -> Completed) that light up as the bounty advances.
   Reward sparks orbit the seal; the category colour tints the glow. */
import { createStage, THREE, starfield, dotTexture, MOBILE } from './stage.js';
import { buildMark } from './logo3d.js';

export function sealScene(host) {
  const st = createStage(host, { fov: 36, z: 11 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 400 : 900, 60, 0.08));
  scene.add(new THREE.AmbientLight(0x88aaff, 0.7));
  const key = new THREE.PointLight(0x9fdcff, 70, 40); key.position.set(-4, 4, 6); scene.add(key);
  const rim = new THREE.PointLight(0x2f8cff, 90, 40); rim.position.set(4, -3, 5); scene.add(rim);

  const rig = new THREE.Group(); scene.add(rig);
  const tint = new THREE.Color('#2f8cff');

  // chrome B
  let mark = null;
  try { mark = buildMark({ width: 2.3, depth: 20 }); rig.add(mark); } catch (e) { /* SVG parse unavailable: seal still renders */ }

  // seal disc + rings with ticks
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.25, 96), new THREE.MeshStandardMaterial({ color: 0x050c22, metalness: 0.6, roughness: 0.35, transparent: true, opacity: 0.85 }));
  disc.position.z = -0.35; rig.add(disc);
  const ringMat = (o = 0.5) => new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false });
  const outer = new THREE.Mesh(new THREE.TorusGeometry(2.45, 0.025, 8, 160), ringMat(0.7)); rig.add(outer);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.012, 8, 160), ringMat(0.35)); rig.add(inner);
  const ticks = new THREE.Group();
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2, long = i % 6 === 0;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.02, long ? 0.22 : 0.1, 0.02), ringMat(long ? 0.8 : 0.35));
    m.position.set(Math.cos(a) * 2.25, Math.sin(a) * 2.25, 0); m.rotation.z = a - Math.PI / 2; ticks.add(m);
  }
  rig.add(ticks);

  // six lifecycle arcs
  const segs = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.TorusGeometry(2.75, 0.07, 10, 48, (Math.PI * 2) / 6 - 0.12);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x1a2a55, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    m.rotation.z = Math.PI / 2 - (i + 1) * ((Math.PI * 2) / 6) + 0.06;
    rig.add(m); segs.push({ m, on: 0, target: 0 });
  }

  // halo + orbiting sparks
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: tint, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(9); halo.position.z = -0.6; rig.add(halo);
  const SN = MOBILE ? 90 : 180, sp = new Float32Array(SN * 3), sd = [];
  for (let i = 0; i < SN; i++) sd.push({ r: 3 + Math.random() * 1.4, a: Math.random() * Math.PI * 2, s: 0.15 + Math.random() * 0.4, y: (Math.random() - 0.5) * 0.6 });
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const sparks = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.09, map: dotTexture(), color: 0x9fdcff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  rig.add(sparks);

  let stage = 0, pulse = 0, paused = false;
  st.setStage = (i, { halted = false } = {}) => { stage = i; paused = halted; segs.forEach((s, k) => { s.target = k < i ? 1 : k === i ? 0.75 : 0; }); pulse = 1; };
  st.setColor = (hex) => { try { tint.set(hex); halo.material.color.copy(tint); } catch (e) { /* ignore */ } };
  st.pulse = () => { pulse = 1; };

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0, 2.6, 0); rig.scale.setScalar(0.62); } else { rig.position.set(Math.min(4.2, 1.2 + a * 1.3), 0.1, 0); rig.scale.setScalar(1); }
  }
  st.onResize = layout;

  st.onUpdate((dt, t) => {
    pulse *= 0.95;
    rig.rotation.y = Math.sin(t * 0.35) * 0.35 + pointer.sx * 0.35;
    rig.rotation.x = Math.sin(t * 0.25) * 0.12 - pointer.sy * 0.2;
    if (mark) { mark.rotation.y = Math.sin(t * 0.8) * 0.25; mark.position.z = 0.2 + Math.sin(t * 1.2) * 0.08; }
    outer.rotation.z = t * 0.12; inner.rotation.z = -t * 0.2; ticks.rotation.z = t * 0.05;
    segs.forEach((s, k) => {
      s.on += (s.target - s.on) * 0.06;
      const live = k === stage && !paused ? 0.55 + Math.sin(t * 4) * 0.45 : 1;
      const c = new THREE.Color(0x1a2a55).lerp(paused && k === stage ? new THREE.Color('#ffc24b') : tint.clone().lerp(new THREE.Color('#9fdcff'), 0.35), s.on * live);
      s.m.material.color.copy(c); s.m.material.opacity = 0.45 + s.on * 0.55;
    });
    halo.material.opacity = 0.35 + pulse * 0.4 + Math.sin(t * 1.5) * 0.05;
    const p = sg.attributes.position.array;
    sd.forEach((d, i) => { d.a += dt * d.s * (1 + pulse * 3); p[i * 3] = Math.cos(d.a) * d.r; p[i * 3 + 1] = Math.sin(d.a) * d.r * 0.92; p[i * 3 + 2] = d.y + Math.sin(d.a * 3) * 0.2; });
    sg.attributes.position.needsUpdate = true;
    camera.lookAt(0, 0, 0);
  });
  layout(); st.start();
  return st;
}
