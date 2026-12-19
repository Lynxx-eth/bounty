/* Community: thousands of points drift as a network sphere, then gather into the B mark
   when you hover or scroll. Many contributors, one brand. */
import { createStage, THREE, starfield, MOBILE } from './stage.js';
import { B_PATH, SWOOSH_PATH, STAR_PATH, VIEWBOX } from '../core/logo.js';

function sampleLogo(count) {
  const [, , vw, vh] = VIEWBOX.split(' ').map(Number);
  const S = 4, c = document.createElement('canvas'); c.width = vw * S; c.height = vh * S;
  const g = c.getContext('2d'); g.scale(S, S); g.fillStyle = '#fff';
  g.fill(new Path2D(B_PATH), 'evenodd'); g.fill(new Path2D(SWOOSH_PATH)); g.fill(new Path2D(STAR_PATH));
  const d = g.getImageData(0, 0, c.width, c.height).data, pts = [];
  for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 128) pts.push([x / S, y / S]);
  const out = [];
  for (let i = 0; i < count; i++) { const p = pts[(Math.random() * pts.length) | 0]; out.push([(p[0] - vw / 2) / vw * 6.2, -(p[1] - vh / 2) / vw * 6.2, (Math.random() - 0.5) * 0.3]); }
  return out;
}

export function constellationScene(host) {
  const st = createStage(host, { fov: 40, z: 10 });
  if (!st) return null;
  const { scene, camera, pointer } = st;
  scene.add(starfield(MOBILE ? 500 : 1000, 60, 0.08));

  const N = MOBILE ? 3500 : 7000;
  const logo = sampleLogo(N);
  const aS = new Float32Array(N * 3), aL = new Float32Array(N * 3), aR = new Float32Array(N), aC = new Float32Array(N * 3);
  const palette = ['#2f8cff', '#9fdcff', '#ffffff', '#5b5bff', '#22d3c5', '#7fd4ff'].map((c) => new THREE.Color(c));
  for (let i = 0; i < N; i++) {
    const u = Math.random(), v = Math.random(), th = u * Math.PI * 2, ph = Math.acos(2 * v - 1), r = 3.2 + (Math.random() - 0.5) * 0.5 + (Math.random() < 0.08 ? Math.random() * 2 : 0);
    aS.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)], i * 3);
    aL.set(logo[i], i * 3);
    aR[i] = Math.random();
    const c = palette[(Math.random() * palette.length) | 0]; aC.set([c.r, c.g, c.b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(aS.slice(), 3));
  geo.setAttribute('aS', new THREE.BufferAttribute(aS, 3));
  geo.setAttribute('aL', new THREE.BufferAttribute(aL, 3));
  geo.setAttribute('aR', new THREE.BufferAttribute(aR, 1));
  geo.setAttribute('aC', new THREE.BufferAttribute(aC, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { mixK: { value: 0 }, t: { value: 0 }, px: { value: new THREE.Vector2() }, dpr: { value: Math.min(devicePixelRatio || 1, 2) } },
    vertexShader: `attribute vec3 aS; attribute vec3 aL; attribute float aR; attribute vec3 aC; uniform float mixK; uniform float t; uniform vec2 px; uniform float dpr;
      varying vec3 vC; varying float vA;
      void main(){
        float k = smoothstep(0.0, 1.0, clamp(mixK * 1.4 - aR * 0.4, 0.0, 1.0));
        vec3 s = aS; float a = t * 0.12 + aR * 0.2;
        s.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * s.xz;
        vec3 p = mix(s, aL, k);
        p += vec3(sin(t + aR * 40.0), cos(t * 0.8 + aR * 30.0), sin(t * 0.6 + aR * 20.0)) * 0.04 * (1.0 - k * 0.7);
        p.xy += px * (1.0 - k) * 0.4;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (1.6 + aR * 2.6) * dpr * (10.0 / -mv.z) * (1.0 + k * 0.35);
        vC = aC; vA = 0.55 + 0.45 * sin(t * 2.0 + aR * 50.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vC; varying float vA;
      void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC * 1.2, a * vA); }`,
  });
  const pts = new THREE.Points(geo, mat);
  const rig = new THREE.Group(); rig.add(pts); scene.add(rig);

  let target = 0, k = 0;
  st.setForm = (v) => { target = Math.max(0, Math.min(1, v)); };
  const el = st.renderer.domElement;
  let hover = false;
  el.addEventListener('pointerenter', () => { hover = true; }); el.addEventListener('pointerleave', () => { hover = false; });
  el.addEventListener('click', () => { hover = !hover; });

  function layout() {
    const a = st.size.w / st.size.h;
    if (a < 0.9) { rig.position.set(0, 2.1, 0); rig.scale.setScalar(0.72); } else { rig.position.set(Math.min(3.4, 0.8 + a * 1.2), 0.1, 0); rig.scale.setScalar(1); }
  }
  st.onResize = layout;

  st.onUpdate((dt, t) => {
    const want = Math.max(target, hover ? 1 : 0, 0.5 + Math.sin(t * 0.35) * 0.5 > 0.92 ? 1 : 0);
    k += (want - k) * 0.03;
    mat.uniforms.mixK.value = k; mat.uniforms.t.value = t; mat.uniforms.px.value.set(pointer.sx, pointer.sy);
    rig.rotation.y = pointer.sx * 0.3 * (1 - k * 0.5); rig.rotation.x = -pointer.sy * 0.15;
    camera.lookAt(0, 0, 0);
  });
  layout(); st.start();
  return st;
}
