/* Dashboard: a holographic wallet card. Its foil shifts with viewing angle, it shows the
   connected address, and it changes colour with the wallet state. */
import { createStage, THREE, starfield, dotTexture, MOBILE } from './stage.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildMark } from './logo3d.js';

function faceTexture(addr, status) {
  const w = 1024, h = 640, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.fillStyle = 'rgba(234,242,255,.95)'; g.font = 'italic 900 64px "Exo 2", sans-serif'; g.fillText('BOUNTY', 70, 120);
  g.font = '600 26px "JetBrains Mono", monospace'; g.fillStyle = 'rgba(159,220,255,.9)'; g.fillText('$BNTY · XERIS WALLET', 72, 165);
  // chip
  const cg = g.createLinearGradient(70, 240, 210, 340); cg.addColorStop(0, '#e9f1ff'); cg.addColorStop(1, '#7fa4d8');
  g.fillStyle = cg; g.beginPath(); g.roundRect(70, 240, 140, 104, 18); g.fill();
  g.strokeStyle = 'rgba(10,20,50,.5)'; g.lineWidth = 3; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(70, 240 + i * 26); g.lineTo(210, 240 + i * 26); g.stroke(); }
  g.font = '600 24px "JetBrains Mono", monospace'; g.fillStyle = 'rgba(159,220,255,.85)'; g.fillText(status, 72, 470);
  g.font = '600 44px "JetBrains Mono", monospace'; g.fillStyle = '#ffffff';
  g.fillText(addr ? `${addr.slice(0, 6)} •••• ${addr.slice(-6)}` : '•••••• •••• ••••••', 72, 540);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function holoScene(host) {
  const st = createStage(host, { fov: 36, z: 10 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 400 : 900, 60, 0.08));
  scene.add(new THREE.AmbientLight(0x6688ff, 0.7));
  const l1 = new THREE.PointLight(0x9fdcff, 60, 30); l1.position.set(-3, 3, 5); scene.add(l1);

  const rig = new THREE.Group(); scene.add(rig);
  const card = new THREE.Group(); rig.add(card);

  const holoMat = new THREE.ShaderMaterial({
    uniforms: { t: { value: 0 }, tint: { value: new THREE.Color('#2f8cff') } },
    vertexShader: `varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float t; uniform vec3 tint; varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying vec3 vW;
      vec3 pal(float x){ return 0.5 + 0.5 * cos(6.2831 * (x + vec3(0.0, 0.18, 0.42))); }
      void main(){
        float ndv = dot(vN, vV);
        float fres = pow(1.0 - abs(ndv), 2.0);
        float bands = sin((vW.x * 1.6 + vW.y * 2.2) * 3.0 + ndv * 9.0 + t * 0.6);
        vec3 foil = pal(ndv * 1.3 + bands * 0.12 + vW.x * 0.08);
        foil = mix(foil, vec3(0.2, 0.5, 1.0), 0.45);
        vec3 base = vec3(0.02, 0.05, 0.14) + tint * 0.12;
        float grid = smoothstep(0.96, 1.0, abs(sin(vW.x * 18.0))) * 0.06 + smoothstep(0.96, 1.0, abs(sin(vW.y * 18.0))) * 0.06;
        vec3 col = base + foil * (0.28 + fres * 0.9) + grid * foil + tint * fres * 0.6;
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const body = new THREE.Mesh(new RoundedBoxGeometry(4.2, 2.65, 0.08, 6, 0.16), holoMat); card.add(body);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 2.625), new THREE.MeshBasicMaterial({ map: faceTexture(null, 'NOT CONNECTED'), transparent: true, depthWrite: false }));
  face.position.z = 0.046; card.add(face);
  const mark = buildMark({ width: 1.2, depth: 14 }); mark.position.set(1.25, 0.55, 0.12); card.add(mark);
  // glowing edge
  const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new RoundedBoxGeometry(4.22, 2.67, 0.1, 6, 0.16), 30), new THREE.LineBasicMaterial({ color: 0x9fdcff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending }));
  card.add(edge);

  // vault rings behind the card
  const rings = [3.2, 3.7, 4.3].map((r, i) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012 + i * 0.004, 8, 160), new THREE.MeshBasicMaterial({ color: i === 1 ? 0x9fdcff : 0x2f8cff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending }));
    m.position.z = -1.2; m.rotation.x = 0.2 * i; rig.add(m);
    const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.16, 0.02), new THREE.MeshBasicMaterial({ color: 0x6cc4ff, transparent: true, opacity: 0.55 }), 48);
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2; q.setFromEuler(e.set(0, 0, a - Math.PI / 2)); mm.compose(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0), q, new THREE.Vector3(1, k % 4 ? 0.5 : 1, 1)); ticks.setMatrixAt(k, mm); }
    m.add(ticks);
    return m;
  });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), color: 0x2f8cff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.45 }));
  glow.scale.setScalar(9); glow.position.z = -1.5; rig.add(glow);

  const TINT = { connected: '#3ee08f', 'wrong-network': '#ffc24b', unavailable: '#ff5d6c', connecting: '#9fdcff' };
  st.setWallet = (s) => {
    const label = { connected: 'CONNECTED', 'wrong-network': 'WRONG NETWORK', connecting: 'CONNECTING…', unavailable: 'WALLET NOT FOUND', disconnected: 'NOT CONNECTED', checking: 'CHECKING…' }[s.status] || 'NOT CONNECTED';
    face.material.map.dispose(); face.material.map = faceTexture(s.address, label); face.material.needsUpdate = true;
    holoMat.uniforms.tint.value.set(TINT[s.status] || '#2f8cff');
    flip = s.status === 'connected' ? 1 : flip;
  };
  let flip = 0, spin = 0;

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0, 2.3, 0); rig.scale.setScalar(0.62); } else { rig.position.set(Math.min(3.3, 0.7 + a * 1.2), 0.1, 0); rig.scale.setScalar(0.95); }
  }
  st.onResize = layout;

  st.onUpdate((dt, t) => {
    holoMat.uniforms.t.value = t;
    if (flip) { spin += dt * 5; if (spin >= Math.PI * 2) { spin = 0; flip = 0; } }
    card.rotation.set(-pointer.sy * 0.35 + Math.sin(t * 0.7) * 0.05, pointer.sx * 0.5 + Math.sin(t * 0.5) * 0.12 + spin, Math.sin(t * 0.4) * 0.03);
    card.position.y = Math.sin(t * 1.1) * 0.1;
    rings.forEach((r, i) => { r.rotation.z = t * (0.08 + i * 0.05) * (i % 2 ? -1 : 1); });
    camera.lookAt(0, 0, 0);
  });
  layout(); st.start();
  return st;
}
