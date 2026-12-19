/* Docs: a stack of glass document layers, one per docs section. Scrolling pulls the stack
   apart (exploded view) and the layer for the section you are reading lights up. */
import { createStage, THREE, starfield, dotTexture, MOBILE } from './stage.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

function pageTexture(title, n) {
  const w = 768, h = 1000, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(159,220,255,.9)'; g.font = '600 30px "JetBrains Mono", monospace'; g.fillText(`0${n}`, 60, 90);
  g.fillStyle = '#ffffff'; g.font = 'italic 900 64px "Exo 2", sans-serif'; g.fillText(title.toUpperCase(), 60, 170);
  g.fillStyle = 'rgba(47,140,255,.9)'; g.fillRect(60, 200, 120, 6);
  let y = 270;
  for (let i = 0; i < 14; i++) {
    const wid = 380 + ((i * 97) % 260);
    g.fillStyle = i % 5 === 0 ? 'rgba(234,242,255,.55)' : 'rgba(159,200,255,.22)';
    g.beginPath(); g.roundRect(60, y, i % 5 === 0 ? 260 : wid, i % 5 === 0 ? 22 : 14, 7); g.fill();
    y += i % 5 === 4 ? 70 : 42;
  }
  g.strokeStyle = 'rgba(159,220,255,.35)'; g.lineWidth = 3; g.strokeRect(20, 20, w - 40, h - 40);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function layersScene(host, titles) {
  const st = createStage(host, { fov: 36, z: 12 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 400 : 900, 60, 0.08));
  scene.add(new THREE.AmbientLight(0x8899ff, 1));
  const l = new THREE.PointLight(0x9fdcff, 60, 30); l.position.set(-3, 4, 6); scene.add(l);

  const rig = new THREE.Group(); scene.add(rig);
  const stack = new THREE.Group(); rig.add(stack);
  stack.rotation.set(-0.95, 0, 0.62);
  const W = 3, H = 3.9;
  const layers = titles.map((title, i) => {
    const g = new THREE.Group();
    const glass = new THREE.Mesh(new RoundedBoxGeometry(W, H, 0.04, 4, 0.12), new THREE.MeshPhysicalMaterial({ color: '#0d2463', metalness: 0.1, roughness: 0.15, transmission: 0.5, thickness: 0.4, transparent: true, opacity: 0.78, clearcoat: 1, emissive: '#0b2a7a', emissiveIntensity: 0.3 }));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.98, H * 0.98), new THREE.MeshBasicMaterial({ map: pageTexture(title, i + 1), transparent: true, depthWrite: false, opacity: 0.9 }));
    face.position.z = 0.025;
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new RoundedBoxGeometry(W, H, 0.04, 4, 0.12), 30), new THREE.LineBasicMaterial({ color: 0x4fa8ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending }));
    g.add(glass, face, edge);
    stack.add(g);
    return { g, glass, edge, face, on: 0, target: 0 };
  });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0x2f8cff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4 }));
  glow.scale.setScalar(9); glow.position.z = -3; rig.add(glow);

  let explode = 0.15, target = 0.15;
  st.setExplode = (k) => { target = Math.max(0.08, k); };
  st.setActive = (i) => layers.forEach((L, j) => { L.target = j === i ? 1 : 0; });

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0, 2.4, 0); rig.scale.setScalar(0.6); } else { rig.position.set(Math.min(3.8, 1 + a * 1.3), -0.3, 0); rig.scale.setScalar(0.95); }
  }
  st.onResize = layout;

  st.onUpdate((dt, t) => {
    explode += (target - explode) * 0.06;
    const n = layers.length;
    layers.forEach((L, i) => {
      L.on += (L.target - L.on) * 0.1;
      L.g.position.z = (i - (n - 1) / 2) * (0.12 + explode * 1.15) + L.on * 0.5;
      L.g.position.x = L.on * 0.5; L.g.position.y = L.on * 0.25;
      L.g.rotation.z = Math.sin(t * 0.5 + i) * 0.03 * explode;
      L.edge.material.opacity = 0.35 + L.on * 0.6;
      L.glass.material.emissiveIntensity = 0.25 + L.on * 0.9;
    });
    stack.rotation.z = 0.62 + pointer.sx * 0.25 + Math.sin(t * 0.3) * 0.04;
    stack.rotation.x = -0.95 + pointer.sy * 0.15;
    camera.lookAt(0, 0, 0);
  });
  layout(); st.start();
  return st;
}
