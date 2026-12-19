/* The live 3D BOUNTY coin: extruded chrome "B", glowing orbit swoosh and star,
   on a dark guilloché coin with a reeded chrome rim and a blue light ring.
   Every part is a separate piece so the coin can break apart and re-form. */
import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { logoDocument } from '../core/logo.js';

const VB_W = 175, VB_H = 150;

function shapesById() {
  const data = new SVGLoader().parse(logoDocument());
  const out = {};
  for (const p of data.paths) {
    const id = p.userData && p.userData.node && p.userData.node.id;
    if (id) out[id] = p.toShapes(true);
  }
  return out;
}

/* Vertical gradient baked into vertex colours (top chrome-white to bottom electric blue). */
function gradientColors(geo, top, bottom) {
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox, pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const a = new THREE.Color(top), b = new THREE.Color(bottom), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - min.y) / (max.y - min.y || 1); // svg y-down: small y = top
    c.copy(a).lerp(b, Math.min(1, Math.pow(t, 0.85) * 1.1));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

function guillocheTexture() {
  const s = 1024, c = document.createElement('canvas'); c.width = c.height = s;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grd.addColorStop(0, '#0d1a3d'); grd.addColorStop(0.7, '#060c1e'); grd.addColorStop(1, '#03060f');
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  g.translate(s / 2, s / 2);
  g.strokeStyle = 'rgba(120,170,255,.10)'; g.lineWidth = 1.2;
  for (let k = 0; k < 36; k++) { // rosette pattern
    g.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.01) {
      const r = s * 0.38 + Math.sin(a * 12 + k * 0.35) * s * 0.035;
      g.lineTo(Math.cos(a + k * 0.05) * r, Math.sin(a + k * 0.05) * r);
    }
    g.stroke();
  }
  for (let r = 40; r < s / 2; r += 9) { g.strokeStyle = `rgba(90,140,230,${0.04 + (r % 27 === 4 ? 0.05 : 0)})`; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/* Builds the B mark (no coin). Returns a group scaled to `width` world units. */
export function buildMark({ width = 2.4, depth = 24 } = {}) {
  const shp = shapesById();
  const group = new THREE.Group();
  const s = width / VB_W;
  const inner = new THREE.Group();
  inner.scale.set(s, -s, s);
  inner.position.set(-VB_W / 2 * s, VB_H / 2 * s, 0);
  group.add(inner);

  const bGeo = new THREE.ExtrudeGeometry(shp.b, { depth, bevelEnabled: true, bevelThickness: 4, bevelSize: 2.4, bevelSegments: 5, curveSegments: 28 });
  gradientColors(bGeo, '#ffffff', '#1d6fff');
  const bMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.95, roughness: 0.22, clearcoat: 0.25, clearcoatRoughness: 0.15, envMapIntensity: 0.85, emissive: new THREE.Color('#2f6dff'), emissiveIntensity: 0.55 });
  // the glow follows the vertex gradient, so the bottom of the B reads electric blue
  bMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= (vec3(1.0) - vColor.rgb * vec3(0.9, 0.55, 0.0));'); };
  const b = new THREE.Mesh(bGeo, bMat); b.position.z = -depth / 2;

  const swGeo = new THREE.ExtrudeGeometry(shp.swoosh, { depth: 10, bevelEnabled: true, bevelThickness: 2, bevelSize: 1.2, bevelSegments: 3, curveSegments: 16 });
  gradientColors(swGeo, '#4fb0ff', '#0d4fd6');
  const swMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.3, emissive: new THREE.Color('#1a6dff'), emissiveIntensity: 2.2, clearcoat: 1 });
  const sw = new THREE.Mesh(swGeo, swMat); sw.position.z = depth / 2 + 2;

  const stMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: new THREE.Color('#bfe6ff'), emissiveIntensity: 2.4, metalness: 0.2, roughness: 0.3 });
  const st = new THREE.Mesh(new THREE.ExtrudeGeometry(shp.star, { depth: 6, bevelEnabled: true, bevelThickness: 1.5, bevelSize: 1, bevelSegments: 2 }), stMat); st.position.z = depth / 2 + 4;
  const sp = new THREE.Mesh(new THREE.ExtrudeGeometry(shp.spark, { depth: 4, bevelEnabled: false }), stMat); sp.position.z = depth / 2 + 4;

  inner.add(b, sw, st, sp);
  group.userData.parts = { b, sw, st, sp, inner };
  return group;
}

/* Full coin with breakable pieces. */
export function buildCoin({ radius = 1.75, wedges = 12 } = {}) {
  const coin = new THREE.Group();
  const pieces = [];
  const faceTex = guillocheTexture();
  const faceMat = new THREE.MeshStandardMaterial({ map: faceTex, metalness: 0.6, roughness: 0.5, color: '#8091b8', envMapIntensity: 0.18 });
  const edgeMat = new THREE.MeshPhysicalMaterial({ color: '#0a1124', metalness: 1, roughness: 0.3 });
  const rimMat = new THREE.MeshPhysicalMaterial({ color: '#d9e6ff', metalness: 1, roughness: 0.14, clearcoat: 1, envMapIntensity: 1.8 });
  const reedMat = new THREE.MeshPhysicalMaterial({ color: '#9fb4d8', metalness: 1, roughness: 0.28 });
  const glowMat = new THREE.MeshBasicMaterial({ color: '#3d9bff', toneMapped: false });

  const faceR = radius * 0.86, thick = 0.26, arc = (Math.PI * 2) / wedges;
  const reedGeo = new THREE.BoxGeometry(0.03, 0.05, thick * 1.35);
  for (let i = 0; i < wedges; i++) {
    const g = new THREE.Group();
    const th = i * arc;
    // face wedge (cylinder segment, axis along z)
    const face = new THREE.Mesh(new THREE.CylinderGeometry(faceR, faceR, thick, 10, 1, false, th, arc), [edgeMat, faceMat, faceMat]);
    face.rotation.x = Math.PI / 2;
    g.add(face);
    // chrome rim arc
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.93, 0.15, 20, 14, arc + 0.002), rimMat);
    rim.rotation.z = th - Math.PI / 2;
    g.add(rim);
    // glow ring segment on the front
    const glow = new THREE.Mesh(new THREE.TorusGeometry(faceR + 0.015, 0.022, 8, 14, arc + 0.002), glowMat);
    glow.rotation.z = th - Math.PI / 2; glow.position.z = thick / 2 + 0.02;
    const glowB = glow.clone(); glowB.position.z = -thick / 2 - 0.02;
    g.add(glow, glowB);
    // reeded edge
    const reeds = new THREE.InstancedMesh(reedGeo, reedMat, 10);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let k = 0; k < 10; k++) {
      const a = th - Math.PI / 2 + (k + 0.5) * (arc / 10);
      e.set(0, 0, a); q.setFromEuler(e);
      m.compose(new THREE.Vector3(Math.cos(a) * radius * 1.075, Math.sin(a) * radius * 1.075, 0), q, new THREE.Vector3(1, 1, 1));
      reeds.setMatrixAt(k, m);
    }
    g.add(reeds);
    coin.add(g);
    const mid = th - Math.PI / 2 + arc / 2;
    pieces.push({ obj: g, dir: new THREE.Vector3(Math.cos(mid), Math.sin(mid), (Math.random() - 0.5) * 0.8).normalize(), spin: new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2) });
  }
  // CylinderGeometry rotated 90° about x maps thetaStart θ to angle θ - π/2 in the xy plane, matching the torus arcs above

  // logo, front and back
  const front = buildMark({ width: radius * 1.42 });
  front.position.z = thick / 2 + 0.17;
  const back = buildMark({ width: radius * 1.42 });
  back.rotation.y = Math.PI; back.position.z = -thick / 2 - 0.17;
  coin.add(front, back);
  for (const [m, dz] of [[front, 1], [back, -1]]) {
    const p = m.userData.parts;
    for (const part of [p.b, p.sw, p.st]) pieces.push({ obj: part, dir: new THREE.Vector3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, dz * 1.6).normalize(), spin: new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2), local: true });
  }

  // halo
  const haloTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); const r = g.createRadialGradient(128, 128, 30, 128, 128, 128); r.addColorStop(0, 'rgba(47,140,255,.55)'); r.addColorStop(0.5, 'rgba(47,140,255,.15)'); r.addColorStop(1, 'rgba(47,140,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 256, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.set(radius * 5, radius * 5, 1); halo.position.z = -0.6;

  for (const p of pieces) { p.home = p.obj.position.clone(); p.homeRot = p.obj.rotation.clone(); }

  const api = {
    coin, halo, pieces, explode: 0,
    /* k: 0 = whole, 1 = fully broken apart */
    setExplode(k) {
      api.explode = k;
      for (const p of pieces) {
        const d = p.local ? 60 : 1.6; // logo parts live in svg units
        p.obj.position.set(p.home.x + p.dir.x * k * d, p.home.y + p.dir.y * k * d * (p.local ? -1 : 1), p.home.z + p.dir.z * k * d);
        p.obj.rotation.set(p.homeRot.x + p.spin.x * k, p.homeRot.y + p.spin.y * k, p.homeRot.z + p.spin.z * k);
      }
    },
    reshuffle() { for (const p of pieces) { if (!p.local) p.dir.z = (Math.random() - 0.5) * 0.9; p.spin.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 2); } },
  };
  return api;
}
