/* Security reports: a faceted glass shield over a hexagonal grid. A scan plane sweeps it;
   the shield takes the colour of the report severity, and locks closed for private reports. */
import { createStage, THREE, starfield, dotTexture, MOBILE } from './stage.js';

const SEV = { critical: '#ff6b81', high: '#ff9f5b', medium: '#ffc24b', low: '#4fa8ff', informational: '#9fdcff', none: '#22d3c5' };

export function shieldScene(host) {
  const st = createStage(host, { fov: 36, z: 11 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 400 : 900, 60, 0.08));
  scene.add(new THREE.AmbientLight(0x88ccff, 0.6));
  const l1 = new THREE.PointLight(0x7ff3e6, 70, 40); l1.position.set(-4, 3, 6); scene.add(l1);
  const l2 = new THREE.PointLight(0x2f8cff, 80, 40); l2.position.set(4, -2, 5); scene.add(l2);
  const rig = new THREE.Group(); scene.add(rig);
  const col = new THREE.Color(SEV.none);

  // shield outline
  const s = new THREE.Shape();
  s.moveTo(0, 2.3); s.bezierCurveTo(0.9, 1.9, 1.6, 1.85, 1.9, 1.8); s.bezierCurveTo(1.95, 0.2, 1.4, -1.4, 0, -2.4);
  s.bezierCurveTo(-1.4, -1.4, -1.95, 0.2, -1.9, 1.8); s.bezierCurveTo(-1.6, 1.85, -0.9, 1.9, 0, 2.3);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 4, curveSegments: 32 });
  geo.center();
  const glass = new THREE.MeshPhysicalMaterial({ color: '#bff6ff', metalness: 0, roughness: 0.08, transmission: 0.9, thickness: 1.2, ior: 1.5, clearcoat: 1, transparent: true, opacity: 0.9, emissive: '#0a6a73', emissiveIntensity: 0.25, envMapIntensity: 1.4 });
  const shield = new THREE.Mesh(geo, glass); rig.add(shield);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending }));
  shield.add(edges);

  // lock glyph inside
  const lock = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, toneMapped: false }));
  body.position.y = -0.25;
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 10, 32, Math.PI), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, toneMapped: false }));
  shackle.position.y = 0.12; lock.add(body, shackle); lock.position.z = 0.35; rig.add(lock);

  // hex grid floor
  const hex = new THREE.Group();
  const hg = new THREE.RingGeometry(0.32, 0.36, 6);
  for (let q = -7; q <= 7; q++) for (let r = -4; r <= 4; r++) {
    const m = new THREE.Mesh(hg, new THREE.MeshBasicMaterial({ color: 0x22d3c5, transparent: true, opacity: 0.12, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.set(q * 0.62 + (r % 2) * 0.31, r * 0.54, 0); hex.add(m);
  }
  hex.rotation.x = -Math.PI / 2.3; hex.position.set(0, -2.9, -1); rig.add(hex);

  // scan plane
  const scan = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 0.05), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  scan.position.z = 0.5; rig.add(scan);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: col, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(8); halo.position.z = -0.8; rig.add(halo);

  let open = 0, openTarget = 0, pulse = 0;
  st.setSeverity = (sev) => { col.set(SEV[sev] || SEV.none); [edges, body, shackle, scan].forEach((o) => o.material.color.copy(col)); halo.material.color.copy(col); pulse = 1; };
  st.setUnlocked = (v) => { openTarget = v ? 1 : 0; };
  st.pulse = () => { pulse = 1; };

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0, 2.4, 0); rig.scale.setScalar(0.66); } else { rig.position.set(Math.min(4, 1.1 + a * 1.25), 0.2, 0); rig.scale.setScalar(1); }
  }
  st.onResize = layout;

  st.onUpdate((dt, t) => {
    pulse *= 0.95; open += (openTarget - open) * 0.06;
    rig.rotation.y = Math.sin(t * 0.4) * 0.4 + pointer.sx * 0.4;
    rig.rotation.x = -pointer.sy * 0.2;
    shield.position.y = Math.sin(t * 0.9) * 0.08;
    shackle.position.y = 0.12 + open * 0.25; shackle.rotation.y = open * 1.2;
    scan.position.y = Math.sin(t * 1.1) * 2.1; scan.material.opacity = 0.5 + Math.sin(t * 6) * 0.2 + pulse * 0.3;
    glass.emissiveIntensity = 0.2 + pulse * 0.6;
    halo.material.opacity = 0.3 + pulse * 0.4;
    hex.children.forEach((h, i) => { h.material.opacity = 0.06 + Math.max(0, Math.sin(t * 1.5 - h.position.x * 0.8 + h.position.y)) * 0.18; });
    camera.lookAt(0, 0, 0);
  });
  layout(); st.start();
  return st;
}
