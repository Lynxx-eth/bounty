/* Post a bounty: a crystal prism. A white beam of "raw idea" enters, and a spectrum of
   scoped deliverables leaves. Completing the form charges the crystal and adds beams. */
import { createStage, THREE, starfield, dotTexture, MOBILE } from './stage.js';

export function prismScene(host) {
  const st = createStage(host, { fov: 38, z: 10 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 400 : 900, 60, 0.08));
  scene.add(new THREE.AmbientLight(0x88aaff, 0.6));
  const kl = new THREE.PointLight(0x9fdcff, 60, 30); kl.position.set(-3, 3, 5); scene.add(kl);
  const kl2 = new THREE.PointLight(0x2f8cff, 80, 30); kl2.position.set(3, -2, 4); scene.add(kl2);

  const rig = new THREE.Group(); scene.add(rig);

  // elongated bipyramid crystal
  const geo = new THREE.OctahedronGeometry(1.4, 0); geo.scale(0.8, 1.55, 0.8);
  const crystalMat = new THREE.MeshPhysicalMaterial({ color: '#bfe2ff', metalness: 0, roughness: 0.05, transmission: 0.92, thickness: 1.6, ior: 1.6, iridescence: 1, iridescenceIOR: 1.4, clearcoat: 1, transparent: true, opacity: 0.95, emissive: '#1a5bd6', emissiveIntensity: 0.15, envMapIntensity: 1.6 });
  const crystal = new THREE.Mesh(geo, crystalMat); rig.add(crystal);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }));
  crystal.add(edges);
  const inner = new THREE.Mesh(new THREE.OctahedronGeometry(0.45, 0), new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, toneMapped: false }));
  inner.scale.set(0.8, 1.55, 0.8); crystal.add(inner);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0x2f8cff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 }));
  glow.scale.setScalar(6); rig.add(glow);

  // facet panels that light up with progress
  const facets = [];
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 3) {
    const g = new THREE.BufferGeometry();
    const a = new THREE.Vector3().fromBufferAttribute(pos, i), b = new THREE.Vector3().fromBufferAttribute(pos, i + 1), c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize().multiplyScalar(0.012);
    g.setFromPoints([a.add(n), b.add(n), c.add(n)]);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x4fa8ff, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    crystal.add(m); facets.push(m);
  }

  // beams
  const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true); beamGeo.rotateZ(Math.PI / 2); beamGeo.translate(0.5, 0, 0);
  const beamMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const inBeam = new THREE.Mesh(beamGeo, beamMat(0xffffff, 0.9)); inBeam.scale.set(9, 0.035, 0.035); inBeam.position.set(-9, 0.25, 0); rig.add(inBeam);
  const spectrum = ['#ffffff', '#9fdcff', '#4fa8ff', '#2f8cff', '#5b5bff', '#a78bfa', '#22d3c5'];
  const outs = spectrum.map((c, i) => {
    const m = new THREE.Mesh(beamGeo, beamMat(c, 0.75));
    m.position.set(0.25, -0.1, 0); m.rotation.z = (i - 3) * -0.09 - 0.05; m.scale.set(0.001, 0.03, 0.03);
    rig.add(m); return m;
  });

  // dust drifting through the beams
  const DN = 260, dpos = new Float32Array(DN * 3);
  for (let i = 0; i < DN; i++) dpos.set([(Math.random() - 0.5) * 18, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4], i * 3);
  const dgeo = new THREE.BufferGeometry(); dgeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  rig.add(new THREE.Points(dgeo, new THREE.PointsMaterial({ size: 0.06, map: dotTexture(), color: 0x9fdcff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 })));

  let target = 0.15, prog = 0.15, pulse = 0;
  st.setProgress = (k) => { target = Math.max(0.1, Math.min(1, k)); };
  st.pulse = () => { pulse = 1; };

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0.3, 2.1, 0); rig.scale.setScalar(0.62); } else { rig.position.set(Math.min(3.4, 0.8 + a * 1.2), 0.2, 0); rig.scale.setScalar(1); }
  }
  st.onResize = layout;

  st.onUpdate((dt, t) => {
    prog += (target - prog) * 0.05; pulse *= 0.94;
    crystal.rotation.y = t * 0.35 + pointer.sx * 0.4; crystal.rotation.x = Math.sin(t * 0.5) * 0.12 + pointer.sy * 0.2;
    crystal.position.y = Math.sin(t * 0.9) * 0.12;
    const lit = Math.round(prog * facets.length);
    facets.forEach((f, i) => { const want = i < lit ? 0.18 + Math.sin(t * 2 + i) * 0.06 : 0; f.material.opacity += (want + pulse * 0.4 - f.material.opacity) * 0.1; });
    inner.material.opacity = 0.25 + prog * 0.6 + pulse * 0.4; inner.rotation.y = -t;
    glow.material.opacity = 0.25 + prog * 0.45 + pulse * 0.5;
    crystalMat.emissiveIntensity = 0.1 + prog * 0.5 + pulse;
    outs.forEach((m, i) => {
      const on = i < Math.max(1, Math.round(prog * outs.length)) ? 1 : 0;
      const L = on * (6 + Math.sin(t * 1.5 + i) * 0.4);
      m.scale.x += (Math.max(0.001, L) - m.scale.x) * 0.06;
      m.material.opacity = 0.35 + 0.4 * on + Math.sin(t * 6 + i) * 0.05;
    });
    inBeam.material.opacity = 0.65 + Math.sin(t * 8) * 0.1;
    const dp = dgeo.attributes.position.array;
    for (let i = 0; i < DN; i++) { dp[i * 3] += dt * 0.4; if (dp[i * 3] > 9) dp[i * 3] = -9; }
    dgeo.attributes.position.needsUpdate = true;
    camera.lookAt(0, 0, 0);
  });
  layout(); st.start();
  return st;
}
