/* Tokenomics: a 3D donut of the six proposed allocations. Hover lifts a slice,
   the legend and the donut stay in sync, and scrolling pulls it into an exploded view. */
import { createStage, THREE, starfield, dotTexture, MOBILE } from './stage.js';
import { buildMark } from './logo3d.js';

export function donutScene(host, allocations, { onHover } = {}) {
  const st = createStage(host, { fov: 36, z: 11 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 400 : 900, 60, 0.08));
  scene.add(new THREE.AmbientLight(0x8899ff, 0.9));
  const d1 = new THREE.DirectionalLight(0xffffff, 2.4); d1.position.set(2, 6, 5); scene.add(d1);
  const p1 = new THREE.PointLight(0x2f8cff, 60, 30); p1.position.set(-4, -2, 4); scene.add(p1);

  const rig = new THREE.Group(); scene.add(rig);
  const donut = new THREE.Group(); rig.add(donut);
  const R1 = 1.35, R2 = 2.7, gap = 0.03;
  let a0 = Math.PI / 2;
  const slices = allocations.map((al, i) => {
    const sweep = (al.share / 100) * Math.PI * 2;
    const s = new THREE.Shape();
    const from = a0 + gap, to = a0 + sweep - gap;
    s.absarc(0, 0, R2, from, to, false);
    s.absarc(0, 0, R1, to, from, true);
    const h = 0.5 + al.share / 100 * 1.4;
    const geo = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 3, curveSegments: 48 });
    const mat = new THREE.MeshPhysicalMaterial({ color: al.color, metalness: 0.35, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1, emissive: al.color, emissiveIntensity: 0.12, envMapIntensity: 0.9 });
    const m = new THREE.Mesh(geo, mat);
    const mid = a0 + sweep / 2;
    const g = new THREE.Group(); g.add(m); donut.add(g);
    g.userData = { i, dir: new THREE.Vector3(Math.cos(mid), Math.sin(mid), 0), lift: 0, target: 0 };
    m.userData.slice = g;
    const ed = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18 }));
    m.add(ed);
    a0 += sweep;
    return g;
  });
  donut.rotation.x = -1.02;

  const mark = buildMark({ width: 1.5, depth: 18 }); mark.position.set(0, 0.6, 0); rig.add(mark);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0x2f8cff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4 }));
  glow.scale.setScalar(8); glow.position.z = -2; rig.add(glow);
  // orbit particles of "supply"
  const N = 600, pos = new Float32Array(N * 3), seeds = [];
  for (let i = 0; i < N; i++) seeds.push({ r: 3 + Math.random() * 1.4, a: Math.random() * Math.PI * 2, y: (Math.random() - 0.5) * 0.5, s: 0.1 + Math.random() * 0.3 });
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const parts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.05, map: dotTexture(), color: 0x9fdcff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  parts.rotation.x = -1.02; rig.add(parts);

  let explode = 0, active = -1;
  st.setExplode = (k) => { explode = k; };
  st.setActive = (i) => { active = i; slices.forEach((s, j) => { s.userData.target = j === i ? 1 : 0; }); };

  const ray = new THREE.Raycaster(), mv = new THREE.Vector2();
  const el = st.renderer.domElement;
  el.addEventListener('pointermove', (e) => {
    const r = el.getBoundingClientRect(); mv.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mv, camera);
    const hit = ray.intersectObjects(slices.map((s) => s.children[0]), false)[0];
    const i = hit ? hit.object.userData.slice.userData.i : -1;
    if (i !== active) { st.setActive(i); onHover && onHover(i); }
    el.style.cursor = i >= 0 ? 'pointer' : '';
  });
  el.addEventListener('pointerleave', () => { st.setActive(-1); onHover && onHover(-1); });

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0, 1.9, 0); rig.scale.setScalar(0.66); } else { rig.position.set(Math.min(3.4, 0.9 + a * 1.2), -0.2, 0); rig.scale.setScalar(1); }
  }
  st.onResize = layout;

  st.onUpdate((dt, t) => {
    donut.rotation.z = t * 0.12 + pointer.sx * 0.3;
    donut.rotation.x = -1.02 + pointer.sy * 0.12;
    slices.forEach((s) => {
      const u = s.userData; u.lift += (u.target - u.lift) * 0.12;
      s.position.copy(u.dir).multiplyScalar(u.lift * 0.45 + explode * 1.3);
      s.position.z = u.lift * 0.5 + explode * (u.i - 2.5) * 0.35;
      s.children[0].material.emissiveIntensity = 0.12 + u.lift * 0.5;
    });
    mark.rotation.y = t * 0.6; mark.position.y = 0.6 + Math.sin(t) * 0.1 + explode * 0.8;
    for (let i = 0; i < N; i++) { const p = seeds[i]; p.a += dt * p.s * 0.3; pos.set([Math.cos(p.a) * p.r, Math.sin(p.a) * p.r, p.y], i * 3); }
    pg.attributes.position.needsUpdate = true; parts.rotation.z = donut.rotation.z * 0.3;
    camera.lookAt(0, 0, 0);
  });
  layout(); st.start();
  return st;
}
