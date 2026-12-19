/* Roadmap: a helix of light. Each phase is a milestone orb on the path,
   and the camera travels along the spiral as the page scrolls. */
import { createStage, THREE, starfield, dotTexture, labelSprite, MOBILE } from './stage.js';

export function helixScene(host, phases) {
  const st = createStage(host, { fov: 50, z: 10 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 600 : 1300, 70, 0.1));
  scene.add(new THREE.AmbientLight(0x8899ff, 0.8));

  const turns = 3.2, height = 26, radius = 3.2;
  const pts = [];
  for (let i = 0; i <= 400; i++) { const u = i / 400, a = u * turns * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * radius, u * height - height / 2, Math.sin(a) * radius)); }
  const curve = new THREE.CatmullRomCurve3(pts);

  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 600, 0.05, 8, false), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { prog: { value: 0 }, t: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float prog; uniform float t; varying vec2 vUv;
      void main(){ float done = step(vUv.x, prog); float pulse = 0.5 + 0.5 * sin(vUv.x * 160.0 - t * 4.0);
        vec3 c = mix(vec3(0.1, 0.25, 0.6), vec3(0.62, 0.86, 1.0), done);
        gl_FragColor = vec4(c * (0.8 + pulse * 0.6 * done), 0.35 + done * 0.65); }`,
  }));
  scene.add(tube);
  // dashed guide rails
  const rail = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(800).map((p) => p.clone().multiplyScalar(1.25).setY(p.y))), new THREE.LineDashedMaterial({ color: 0x2f8cff, dashSize: 0.2, gapSize: 0.25, transparent: true, opacity: 0.35 }));
  rail.computeLineDistances(); scene.add(rail);

  // milestones
  const dot = dotTexture();
  const stops = phases.map((p, i) => {
    const u = (i + 0.5) / phases.length;
    const pos = curve.getPointAt(u);
    const g = new THREE.Group(); g.position.copy(pos); scene.add(g);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 2), new THREE.MeshPhysicalMaterial({ color: '#9fdcff', emissive: '#2f8cff', emissiveIntensity: 0.8, metalness: 0.3, roughness: 0.2, clearcoat: 1, flatShading: true }));
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color: 0x4fa8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); halo.scale.setScalar(2.6);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.015, 8, 80), new THREE.MeshBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending }));
    const lab = labelSprite(`${p.phase} · ${p.focus}`, { size: 44 }); lab.position.set(0, 1.05, 0); lab.scale.multiplyScalar(1.5);
    g.add(halo, orb, ring, lab);
    return { g, orb, ring, u };
  });

  // particles flowing along the helix
  const N = MOBILE ? 300 : 700, ppos = new Float32Array(N * 3), seeds = Array.from({ length: N }, () => ({ u: Math.random(), off: new THREE.Vector3((Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.9), v: 0.01 + Math.random() * 0.02 }));
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(ppos, 3));
  scene.add(new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.07, map: dot, color: 0x9fdcff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));

  let target = 0, prog = 0;
  st.setProgress = (k) => { target = Math.max(0, Math.min(1, k)); };
  const tmp = new THREE.Vector3(), look = new THREE.Vector3();

  st.onUpdate((dt, t) => {
    prog += (target - prog) * 0.06;
    tube.material.uniforms.prog.value = 0.02 + prog * 0.98; tube.material.uniforms.t.value = t;
    // camera rides outside the helix, slightly behind the progress point
    const u = Math.min(0.999, 0.03 + prog * 0.94);
    curve.getPointAt(u, tmp);
    const a = Math.atan2(tmp.z, tmp.x);
    const camR = MOBILE ? 11 : 9.5;
    camera.position.set(Math.cos(a + 0.5) * camR + pointer.sx * 0.6, tmp.y + 1.6 + pointer.sy * 0.5, Math.sin(a + 0.5) * camR);
    look.set(0, tmp.y + 0.4, 0); camera.lookAt(look);
    stops.forEach((s, i) => {
      const near = Math.max(0, 1 - Math.abs(prog - s.u) * 4);
      s.orb.rotation.y = t * 0.6 + i; s.orb.rotation.x = t * 0.4;
      s.orb.scale.setScalar(0.9 + near * 0.5 + Math.sin(t * 2 + i) * 0.04);
      s.orb.material.emissiveIntensity = 0.5 + near * 1.6 + (prog >= s.u ? 0.4 : 0);
      s.ring.rotation.x = t * 0.8; s.ring.rotation.y = t * 0.5 + i;
      s.ring.scale.setScalar(1 + near * 0.6);
    });
    for (let i = 0; i < N; i++) { const p = seeds[i]; p.u = (p.u + p.v * dt) % 1; curve.getPointAt(p.u, tmp); ppos.set([tmp.x + p.off.x, tmp.y + p.off.y, tmp.z + p.off.z], i * 3); }
    pg.attributes.position.needsUpdate = true;
  });
  st.start();
  return st;
}
