import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* ════════════════════════════════════════════════════════════════════
   QS aurora gesture tree — noel.js scene (aurora / snow / particle tree)
   driven by the hand-gesture state machine from app.js
   ════════════════════════════════════════════════════════════════════ */

/* ── utilities ─────────────────────────────────────────────────────── */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const easeInOut = (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2);
const easeOutBack = (x) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ── DOM ───────────────────────────────────────────────────────────── */
const stage = document.getElementById('stage');
const canvas = document.getElementById('scene-canvas');
const loadingEl = document.getElementById('loading');
const toastEl = document.getElementById('toast');
const chipEl = document.getElementById('gesture-chip');
const chipNameEl = document.getElementById('gesture-name');
const statusTextEl = document.getElementById('status-text');
const statusLineEl = statusTextEl.parentElement;
const btnGesture = document.getElementById('btn-gesture');
const btnPhoto = document.getElementById('btn-photo');
const btnMode = document.getElementById('btn-mode');
const btnReplay = document.getElementById('btn-replay');
const btnSnow = document.getElementById('btn-snow');
const btnSource = document.getElementById('btn-source');
const photoInput = document.getElementById('photo-input');
const camInset = document.getElementById('cam-inset');
const camVideo = document.getElementById('cam-video');
const camOverlay = document.getElementById('cam-overlay');
const camStatus = document.getElementById('cam-status');
const camHide = document.getElementById('cam-hide');
const camClose = document.getElementById('cam-close');
const camRestore = document.getElementById('cam-restore');

/* ── layout constants ──────────────────────────────────────────────── */
const TREE_H = 9.7;
const TREE_R = 3.5;
const TREE_X = 3.15;         // tree sits on the right, hero copy on the left
const PIVOT_Y = 5.0;
const CAM_BASE = { x: 0, y: 5.35, z: 20.8 };
const CAM_TARGET = new THREE.Vector3(0.55, 4.95, 0);
const PHOTO_COUNT = 14;
const coneR = (y) => TREE_R * Math.pow(clamp(1 - y / TREE_H, 0, 1), 0.84) + 0.03;

/* ── renderer / scene / camera / composer ──────────────────────────── */
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, 1.6);
renderer.setPixelRatio(DPR);
renderer.setSize(stage.clientWidth || 1600, stage.clientHeight || 900, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x02050e, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.1, 400);
camera.position.set(CAM_BASE.x, CAM_BASE.y, CAM_BASE.z);
camera.lookAt(CAM_TARGET);

const composer = new EffectComposer(renderer);
composer.setPixelRatio(DPR);
composer.setSize(stage.clientWidth || 1600, stage.clientHeight || 900);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(stage.clientWidth || 1600, stage.clientHeight || 900), 0.34, 0.52, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const pxMats = [];
function registerPx(mat) { pxMats.push(mat); return mat; }
function updatePx() {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const px = size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  for (const m of pxMats) {
    if (m.uniforms.uPx) m.uniforms.uPx.value = px;
  }
}

/* ── shared point fragment shader ──────────────────────────────────── */
const FRAG_POINT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float d = length(q);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.05, d);
  if (a * vAlpha < 0.004) discard;
  gl_FragColor = vec4(vColor * (0.55 + 0.85 * a), a * vAlpha);
}`;

function makeGlowTex(stops, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const glowTexWarm = makeGlowTex([[0, 'rgba(255,255,255,1)'], [0.22, 'rgba(190,235,255,0.85)'], [0.55, 'rgba(110,180,255,0.28)'], [1, 'rgba(80,140,255,0)']]);
const glowTexCold = makeGlowTex([[0, 'rgba(255,255,255,1)'], [0.3, 'rgba(180,230,255,0.55)'], [0.65, 'rgba(90,160,255,0.15)'], [1, 'rgba(60,120,255,0)']]);

function addSprite(tex, color, opacity, sx, sy, x, y, z, parent = scene) {
  const mat = new THREE.SpriteMaterial({
    map: tex, color, transparent: true, opacity, depthWrite: false, depthTest: false,
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
  const s = new THREE.Sprite(mat);
  s.scale.set(sx, sy, 1);
  s.position.set(x, y, z);
  s.renderOrder = 6;
  parent.add(s);
  return s;
}

/* ── rotating world pivot (tree lives here, right side of the frame) ── */
const world = new THREE.Group();
world.position.set(TREE_X, PIVOT_Y, 0);
scene.add(world);
const content = new THREE.Group();
content.position.y = -PIVOT_Y;
world.add(content);

/* ════════════════════════════════════════════════════════════════════
   Sky dome, stars, aurora
   ════════════════════════════════════════════════════════════════════ */
{
  const mat = new THREE.ShaderMaterial({
    depthWrite: false, depthTest: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vec3 top = vec3(0.0012, 0.0030, 0.0095);
        vec3 mid = vec3(0.0040, 0.0120, 0.0300);
        vec3 hor = vec3(0.0160, 0.0400, 0.0800);
        vec3 c = mix(hor, mid, smoothstep(0.02, 0.42, vUv.y));
        c = mix(c, top, smoothstep(0.42, 1.0, vUv.y));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(320, 190), mat);
  mesh.position.set(0, 34, -112);
  mesh.renderOrder = -20;
  scene.add(mesh);
}

const starsMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 }, uDpr: { value: DPR } },
  vertexShader: /* glsl */ `
    attribute float aSize;
    attribute float aPhase;
    attribute float aBright;
    uniform float uTime, uDpr;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 0.62 + 0.38 * sin(uTime * (0.6 + aPhase * 1.4) + aPhase * 37.0);
      gl_PointSize = aSize * uDpr * (0.85 + 0.3 * tw);
      vColor = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.96, 0.88), fract(aPhase * 7.7));
      vAlpha = aBright * tw;
    }`,
  fragmentShader: FRAG_POINT,
});
{
  const N = 1500;
  const rng = mulberry32(20261225);
  const pos = new Float32Array(N * 3), size = new Float32Array(N), phase = new Float32Array(N), bright = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (rng() * 2 - 1) * 110;
    pos[i * 3 + 1] = rng() * 78 - 6;
    pos[i * 3 + 2] = -102 + rng() * 30;
    size[i] = 1.0 + Math.pow(rng(), 3.0) * 2.6;
    phase[i] = rng();
    bright[i] = 0.35 + Math.pow(rng(), 2.2) * 0.65;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aBright', new THREE.BufferAttribute(bright, 1));
  const pts = new THREE.Points(geo, starsMat);
  pts.frustumCulled = false;
  pts.renderOrder = -15;
  scene.add(pts);
}

/* ── aurora curtain ────────────────────────────────────────────────── */
const auroraMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.9 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform float uTime, uOpacity;

    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }
    float fbm(vec2 p){
      float s = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + vec2(11.3, 7.1); a *= 0.5; }
      return s;
    }

    void main() {
      float x = vUv.x * 2.0;
      float n = fbm(vec2(x * 2.6 + uTime * 0.022, vUv.y * 1.6 + uTime * 0.012));
      float n2 = fbm(vec2(x * 5.2 - uTime * 0.03, 3.7));

      float yc = 0.48 + 0.11 * sin(x * 3.1 + uTime * 0.055) + 0.055 * sin(x * 6.4 - uTime * 0.04 + 1.7) + (n - 0.5) * 0.08;
      float d = vUv.y - yc;
      float vf = d >= 0.0 ? exp(-d * d * 190.0) : exp(-d * d * 70.0);
      float rays = 0.5 + 0.5 * sin(vUv.x * 190.0 + n * 9.0 + uTime * 0.25) * (0.6 + 0.4 * sin(vUv.x * 47.0 - uTime * 0.1));
      float mask = 0.2 + 1.0 * smoothstep(0.25, 0.72, fbm(vec2(x * 1.5 + uTime * 0.015, 2.4)));
      float curtain = vf * (0.4 + 0.6 * rays) * (0.55 + 0.6 * n) * mask;

      vec3 teal = vec3(0.06, 0.78, 0.52);
      vec3 green = vec3(0.10, 0.72, 0.36);
      vec3 cyan = vec3(0.18, 0.46, 0.85);
      vec3 violet = vec3(0.30, 0.17, 0.70);

      vec3 col = mix(teal, green, n2) * curtain * 0.95;
      col += cyan * pow(max(0.0, rays), 2.2) * vf * 0.3 * mask;
      col += mix(teal, vec3(0.75, 1.0, 0.9), 0.45) * exp(-d * d * 450.0) * 0.32 * mask;

      float yc2 = 0.38 + 0.05 * sin(x * 2.2 - uTime * 0.04 + 2.0);
      float d2 = vUv.y - yc2;
      float low = exp(-d2 * d2 * 40.0) * (0.5 + 0.5 * n) * mask;
      col += violet * low * 0.3;

      float edge = smoothstep(0.0, 0.08, vUv.x) * (1.0 - smoothstep(0.92, 1.0, vUv.x));
      edge *= smoothstep(0.02, 0.16, vUv.y);
      gl_FragColor = vec4(col * uOpacity * edge * 0.32, 1.0);
    }`,
});
{
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(300, 60), auroraMat);
  mesh.position.set(0, 32, -84);
  mesh.renderOrder = -12;
  scene.add(mesh);
}

/* ════════════════════════════════════════════════════════════════════
   Forest silhouettes / mist / ground
   ════════════════════════════════════════════════════════════════════ */
function makeForestTex(near) {
  const W = 2048, H = 256;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const rng = mulberry32(near ? 77 : 31);
  const layers = near
    ? [{ y: H * 1.02, hMin: 56, hMax: 132, col: '#020a17', step: 18, alpha: 0.96 }]
    : [
      { y: H * 0.9, hMin: 26, hMax: 60, col: '#05152c', step: 11, alpha: 0.5 },
      { y: H * 0.97, hMin: 40, hMax: 108, col: '#030e20', step: 15, alpha: 0.72 },
    ];
  for (const L of layers) {
    x.globalAlpha = L.alpha;
    x.fillStyle = L.col;
    for (let px = -30; px < W + 30; px += (L.step || 30) * (0.55 + rng() * 0.9)) {
      const h = L.hMin + rng() * (L.hMax - L.hMin);
      const w = h * 0.42;
      const base = L.y;
      x.beginPath();
      x.moveTo(px, base);
      x.lineTo(px - w * 0.07, base - h * 0.1);
      x.lineTo(px - w * 0.2, base - h * 0.1);
      x.lineTo(px - w * 0.32, base - h * 0.38);
      x.lineTo(px - w * 0.2, base - h * 0.38);
      x.lineTo(px - w * 0.44, base - h * 0.68);
      x.lineTo(px - w * 0.26, base - h * 0.68);
      x.lineTo(px, base - h);
      x.lineTo(px + w * 0.26, base - h * 0.68);
      x.lineTo(px + w * 0.44, base - h * 0.68);
      x.lineTo(px + w * 0.2, base - h * 0.38);
      x.lineTo(px + w * 0.32, base - h * 0.38);
      x.lineTo(px + w * 0.2, base - h * 0.1);
      x.lineTo(px + w * 0.07, base - h * 0.1);
      x.closePath();
      x.fill();
    }
  }
  x.globalAlpha = 1;
  x.globalCompositeOperation = 'destination-out';
  const g = x.createLinearGradient(0, H * 0.8, 0, H);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.85, 'rgba(0,0,0,0.9)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  x.fillStyle = g;
  x.fillRect(0, H * 0.8, W, H * 0.2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(1, 1);
  tex.anisotropy = 4;
  return tex;
}
{
  const far = new THREE.Mesh(
    new THREE.PlaneGeometry(230, 15.5),
    new THREE.MeshBasicMaterial({ map: makeForestTex(false), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.86 })
  );
  far.position.set(0, 6.3, -46);
  far.renderOrder = -8;
  scene.add(far);

  const near = new THREE.Mesh(
    new THREE.PlaneGeometry(190, 11.5),
    new THREE.MeshBasicMaterial({ map: makeForestTex(true), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9 })
  );
  near.position.set(0, 4.3, -28);
  near.renderOrder = -7;
  scene.add(near);
}

const mistMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uOpacity: { value: 0.3 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    varying vec2 vUv;
    uniform float uTime, uOpacity;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p){
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    void main() {
      float band = exp(-pow((vUv.y - 0.28) / 0.17, 2.0));
      float n = noise(vec2(vUv.x * 9.0 + uTime * 0.03, vUv.y * 2.0)) * 0.6 + noise(vec2(vUv.x * 22.0 - uTime * 0.05, 4.0)) * 0.4;
      float a = band * (0.35 + 0.75 * n);
      gl_FragColor = vec4(vec3(0.42, 0.62, 0.92) * a * uOpacity * 0.2, 1.0);
    }`,
});
{
  const mist = new THREE.Mesh(new THREE.PlaneGeometry(210, 8), mistMat);
  mist.position.set(0, 1.7, -33);
  mist.renderOrder = -6;
  scene.add(mist);
}

const groundMat = new THREE.ShaderMaterial({
  transparent: false, depthWrite: true,
  uniforms: { uTime: { value: 0 }, uGlow: { value: 0.4 }, uTreeX: { value: TREE_X } },
  vertexShader: /* glsl */ `
    varying vec3 vW;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vW = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec3 vW;
    uniform float uTime, uGlow, uTreeX;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      float far = clamp((-vW.z - 1.0) / 44.0, 0.0, 1.0);
      vec3 nearC = vec3(0.010, 0.022, 0.046);
      vec3 midC = vec3(0.026, 0.058, 0.105);
      vec3 farC = vec3(0.058, 0.105, 0.180);
      vec3 col = mix(nearC, midC, smoothstep(0.0, 0.55, far));
      col = mix(col, farC, smoothstep(0.55, 1.0, far));

      vec2 g = vW.xz * 1.45;
      vec2 id = floor(g);
      vec2 f = fract(g) - 0.5;
      float h = hash(id);
      vec2 off = (vec2(hash(id + 3.1), hash(id + 7.3)) - 0.5) * 0.62;
      float d = length(f + off);
      float sp = step(0.72, h) * smoothstep(0.16, 0.02, d * (0.6 + h));
      float tw = 0.55 + 0.45 * sin(uTime * (1.6 + h * 2.0) + h * 40.0);
      col += vec3(0.55, 0.72, 0.96) * sp * tw * (0.55 + far * 1.05) * 0.5;

      vec2 g2 = vW.xz * 5.3;
      float h2 = hash(floor(g2) + 9.0);
      col += vec3(0.10, 0.16, 0.26) * step(0.93, h2) * (0.4 + 0.6 * far) * 0.4;

      vec2 gp = vec2(vW.x - uTreeX, vW.z);
      float r = length(gp);
      col += vec3(0.22, 0.38, 0.70) * exp(-r * r / 60.0) * 0.30 * uGlow;
      col += vec3(0.55, 0.78, 1.0) * exp(-r * r / 12.0) * 0.18 * uGlow;

      col = mix(col, vec3(0.05, 0.09, 0.165), smoothstep(0.82, 1.0, far) * 0.5);
      gl_FragColor = vec4(col, 1.0);
    }`,
});
{
  const geo = new THREE.PlaneGeometry(300, 220);
  geo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(geo, groundMat);
  ground.position.set(0, 0, -55);
  scene.add(ground);
}

/* ════════════════════════════════════════════════════════════════════
   Snowfall (Snow + button controls density)
   ════════════════════════════════════════════════════════════════════ */
const snowMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uPx: { value: 1000 }, uLevel: { value: 0.68 } },
  vertexShader: /* glsl */ `
    attribute float aSize;
    attribute float aSpeed;
    attribute float aPhase;
    attribute float aRank;
    uniform float uTime, uPx, uLevel;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      float vis = step(aRank, uLevel);
      vec3 p = position;
      p.y = mod(p.y - uTime * aSpeed, 27.0) - 1.0;
      p.x += sin(uTime * 0.32 + aPhase * 12.0) * 0.9 + sin(uTime * 0.11 + aPhase * 5.0) * 0.5;
      p.z += cos(uTime * 0.27 + aPhase * 9.0) * 0.45;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 0.7 + 0.3 * sin(uTime * 1.7 + aPhase * 30.0);
      gl_PointSize = clamp(aSize * uPx / max(0.6, -mv.z), 1.0, 22.0) * tw * vis;
      vColor = vec3(0.80, 0.90, 1.0);
      vAlpha = (0.24 + 0.34 * aPhase) * tw * vis;
    }`,
  fragmentShader: FRAG_POINT,
});
const snow = (() => {
  const N = 2600;
  const rng = mulberry32(4242);
  const pos = new Float32Array(N * 3), size = new Float32Array(N), speed = new Float32Array(N), phase = new Float32Array(N), rank = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (rng() * 2 - 1) * 46;
    pos[i * 3 + 1] = rng() * 27;
    pos[i * 3 + 2] = -24 + rng() * 54;
    size[i] = 0.03 + Math.pow(rng(), 2.2) * 0.11;
    speed[i] = 0.55 + rng() * 1.35;
    phase[i] = rng();
    rank[i] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(speed, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aRank', new THREE.BufferAttribute(rank, 1));
  const pts = new THREE.Points(geo, snowMat);
  pts.frustumCulled = false;
  pts.renderOrder = 8;
  scene.add(pts);
  const levels = [0, 0.36, 0.68, 1];
  let level = 2;
  const apply = () => { snowMat.uniforms.uLevel.value = levels[level]; };
  apply();
  return {
    get level() { return level; },
    setLevel(v) { level = ((v % 4) + 4) % 4; apply(); return level; },
    next() { level = (level + 1) % 4; apply(); return level; },
  };
})();

/* ════════════════════════════════════════════════════════════════════
   Christmas tree (frost particles → aurora nebula when dispersed)
   ════════════════════════════════════════════════════════════════════ */
const treeUniforms = { uTime: { value: 0 }, uBuild: { value: 0 }, uDisperse: { value: 0 }, uPx: { value: 1000 } };
const treeMat = registerPx(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: treeUniforms,
  vertexShader: /* glsl */ `
    attribute vec3 aColor;
    attribute vec3 aScatter;
    attribute vec3 aSeed;
    attribute float aSize, aPhase, aH;
    uniform float uTime, uBuild, uDisperse, uPx;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      // intro / re-aggregate swirl-in
      float appear = clamp(uBuild * 1.18 - aH, 0.0, 1.0);
      float sw = 1.0 - smoothstep(0.0, 0.42, appear);
      vec3 p = position;
      float ang0 = sw * 2.9;
      float ca0 = cos(ang0), sa0 = sin(ang0);
      p.xz = mat2(ca0, -sa0, sa0, ca0) * p.xz;
      p.xz *= 1.0 + sw * 1.15;
      p.y += sw * 0.9;

      // crisp tree → swirling nebula
      float dsp = clamp(uDisperse * 1.45 - aSeed.x * 0.45, 0.0, 1.0);
      dsp = dsp * dsp * (3.0 - 2.0 * dsp);
      vec3 q = mix(p, aScatter, dsp);
      float fly = sin(dsp * 3.14159265);
      float swA = fly * (0.35 + aSeed.y) * (aSeed.z > 0.5 ? 0.62 : -0.62);
      float ca = cos(swA), sa = sin(swA);
      q.xz = mat2(ca, -sa, sa, ca) * q.xz;
      q.y += fly * (aSeed.z - 0.5) * 1.2;

      vec4 mv = modelViewMatrix * vec4(q, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 0.68 + 0.32 * sin(uTime * (1.6 + aPhase * 2.4) + aPhase * 41.0);
      gl_PointSize = clamp(aSize * uPx / max(0.5, -mv.z), 1.0, 46.0) * (0.72 + 0.42 * tw) * (1.0 + sw * 0.8 + dsp * 0.5);
      float vis = max(step(aH, uBuild * 1.18), step(0.002, uDisperse));
      vAlpha = vis * (0.36 + 0.24 * tw) * (1.0 + dsp * 0.52);
      vec3 treeCol = aColor * (0.48 + 0.26 * tw) * (1.0 + sw * 0.8);
      vec3 nebCol = mix(aColor, vec3(0.62, 0.48, 1.0), 0.32) * (0.66 + 0.32 * tw);
      vColor = mix(treeCol, nebCol, dsp);
    }`,
  fragmentShader: FRAG_POINT,
}));
const treePts = (() => {
  const rng = mulberry32(1225);
  const N = 23000;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), phase = new Float32Array(N), hgt = new Float32Array(N);
  const scatter = new Float32Array(N * 3), seed = new Float32Array(N * 3);
  const cIce = new THREE.Color(0xdaf2ff);
  const cCyan = new THREE.Color(0x8fd8ff);
  const cWhite = new THREE.Color(0xffffff);
  const cGold = new THREE.Color(0xffd28a);
  const c = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const y = (1 - Math.pow(rng(), 0.52)) * TREE_H;
    const tier = ((y / TREE_H) * 17) % 1;
    const bough = 0.84 + 0.18 * Math.pow(Math.sin(tier * Math.PI), 0.7);
    const rC = coneR(y);
    const fuzz = rng() < 0.1;
    let rr = fuzz ? rC * (1.0 + rng() * 0.16) : rC * (0.1 + 0.96 * Math.pow(rng(), 0.5)) * bough;
    if (fuzz) rr = Math.min(rr, rC * 1.16);
    const ang = rng() * TAU;
    pos[i * 3] = Math.cos(ang) * rr;
    pos[i * 3 + 1] = y + (rng() - 0.5) * 0.24 - (fuzz ? rng() * 0.28 : 0);
    pos[i * 3 + 2] = Math.sin(ang) * rr;
    hgt[i] = clamp(y / TREE_H, 0, 1);
    const edge = rr / Math.max(0.001, rC);
    let r = rng();
    if (r < 0.1) c.copy(cGold);
    else if (edge > 0.72) c.copy(cWhite).lerp(cCyan, rng() * 0.5);
    else c.copy(cCyan).lerp(cIce, rng() * 0.8);
    const br = 0.30 + rng() * 0.45;
    col[i * 3] = c.r * br; col[i * 3 + 1] = c.g * br; col[i * 3 + 2] = c.b * br;
    const big = rng() < 0.045;
    size[i] = big ? 0.11 + rng() * 0.08 : 0.028 + rng() * 0.05;
    phase[i] = rng();

    // 4-arm spiral nebula target (tree-local coords)
    const arm = Math.floor(rng() * 4);
    const st = Math.pow(rng(), 0.62);
    const rad = 0.9 + st * 4.6;
    const sa = arm * (TAU / 4) + rad * 0.62 + (rng() - 0.5) * 1.05;
    const spread = (rng() - 0.5) * (0.55 + rad * 0.28);
    scatter[i * 3] = 0.3 + Math.cos(sa) * rad * 1.04 + spread * 0.6;
    scatter[i * 3 + 1] = 5.15 + Math.sin(sa) * rad * 0.86 + (rng() - 0.5) * (0.5 + rad * 0.2);
    scatter[i * 3 + 2] = -0.3 + (rng() - 0.5) * (2.2 + rad * 1.05);
    seed[i * 3] = rng(); seed[i * 3 + 1] = rng(); seed[i * 3 + 2] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aScatter', new THREE.BufferAttribute(scatter, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aH', new THREE.BufferAttribute(hgt, 1));
  const pts = new THREE.Points(geo, treeMat);
  pts.frustumCulled = false;
  pts.renderOrder = 4;
  content.add(pts);
  return pts;
})();

/* ── tree halo sprites & base rings ────────────────────────────────── */
const treeBodyHalo = addSprite(glowTexCold, 0x7fb8ff, 0, 9.5, 12.5, 0, 5.2, -0.6, content);
treeBodyHalo.renderOrder = 1;
const treeBaseGlow = addSprite(glowTexWarm, 0x9fd8ff, 0, 9.0, 3.2, 0, 0.15, 0.2, content);
treeBaseGlow.renderOrder = 3;

const baseRingsMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    varying vec2 vUv;
    uniform float uTime, uOpacity;
    void main() {
      float r = length(vUv - 0.5) * 2.0;
      float a = 0.0;
      a += smoothstep(0.02, 0.0, abs(r - 0.86)) * 0.55;
      a += smoothstep(0.014, 0.0, abs(r - 0.72)) * 0.4;
      a += smoothstep(0.016, 0.0, abs(r - 0.5)) * 0.45;
      float swirl = 0.75 + 0.25 * sin(atan(vUv.y - 0.5, vUv.x - 0.5) * 5.0 + uTime * 0.8);
      gl_FragColor = vec4(vec3(0.70, 0.88, 1.0) * a * swirl * uOpacity, 1.0);
    }`,
});
{
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 9.6), baseRingsMat);
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(0, 0.06, 0);
  plane.renderOrder = 2;
  content.add(plane);
}

/* ════════════════════════════════════════════════════════════════════
   Ribbons + top star
   ════════════════════════════════════════════════════════════════════ */
const ribbonDefs = [
  { y0: 0.3, y1: 9.2, turns: 3.8, phase: 0.2, color: 0x8fe9ff, tube: 0.024, delay: 0.0 },
  { y0: 0.6, y1: 8.5, turns: 2.8, phase: 2.2, color: 0xe9a2ff, tube: 0.022, delay: 0.24 },
  { y0: 0.25, y1: 7.4, turns: 3.4, phase: 4.1, color: 0x8ff5d4, tube: 0.02, delay: 0.46 },
  { y0: 1.4, y1: 8.9, turns: 2.4, phase: 1.1, color: 0xffc478, tube: 0.017, delay: 0.66 },
  { y0: 0.35, y1: 8.7, turns: 2.6, phase: 3.4, color: 0xffffff, tube: 0.017, delay: 0.84 },
  { y0: 2.2, y1: 9.3, turns: 3.2, phase: 5.1, color: 0xa8f0ff, tube: 0.019, delay: 1.04 },
];
const ribbons = [];
const ribbonGroup = new THREE.Group();
content.add(ribbonGroup);
for (const def of ribbonDefs) {
  const pts = [];
  const SEG = 260;
  for (let i = 0; i <= SEG; i++) {
    const u = i / SEG;
    const y = def.y0 + (def.y1 - def.y0) * u;
    const R = coneR(y) * 1.06 + 0.08;
    const a = def.phase + def.turns * TAU * Math.pow(u, 0.72);
    const wav = Math.sin(u * 22 + def.phase) * 0.035;
    pts.push(new THREE.Vector3(Math.cos(a) * (R + wav), y + Math.sin(u * 10 + def.phase) * 0.07, Math.sin(a) * (R + wav)));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 420, def.tube, 5, false);
  const mat = new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  ribbonGroup.add(mesh);
  const idxCount = geo.index.count;
  geo.setDrawRange(0, 0);
  const head = addSprite(glowTexWarm, def.color, 0, 0.85, 0.85, 0, 0, 0, ribbonGroup);
  head.renderOrder = 6;
  const GL = 26;
  const gp = new Float32Array(GL * 3), gs = new Float32Array(GL), gph = new Float32Array(GL);
  const rng = mulberry32(100 + ribbons.length * 17);
  for (let i = 0; i < GL; i++) {
    const u = (i + 0.5) / GL;
    const p = curve.getPointAt(clamp(u, 0, 1));
    gp[i * 3] = p.x; gp[i * 3 + 1] = p.y; gp[i * 3 + 2] = p.z;
    gs[i] = 0.09 + rng() * 0.09;
    gph[i] = rng();
  }
  const ggeo = new THREE.BufferGeometry();
  ggeo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  ggeo.setAttribute('aSize', new THREE.BufferAttribute(gs, 1));
  ggeo.setAttribute('aPhase', new THREE.BufferAttribute(gph, 1));
  const gmat = registerPx(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uTime: { value: 0 }, uPx: { value: 1000 }, uOpacity: { value: 0 }, uProgress: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aSize, aPhase;
      uniform float uTime, uPx, uOpacity, uProgress;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.55 + 0.45 * sin(uTime * 2.4 + aPhase * 33.0);
        gl_PointSize = clamp(aSize * uPx / max(0.5, -mv.z), 1.0, 28.0) * (0.7 + 0.5 * tw);
        vColor = vec3(1.0, 0.96, 0.86) * (0.85 + 0.6 * uOpacity);
        vAlpha = uOpacity * tw * smoothstep(aPhase - 0.04, aPhase + 0.04, uProgress * 1.02);
      }`,
    fragmentShader: FRAG_POINT,
  }));
  const gpts = new THREE.Points(ggeo, gmat);
  gpts.renderOrder = 6;
  ribbonGroup.add(gpts);
  ribbons.push({ def, curve, mesh, mat, head, geo, idxCount, gmat });
}

const starGroup = new THREE.Group();
starGroup.position.set(0, TREE_H + 0.48, 0);
content.add(starGroup);
let starMesh, starHalo, starFlare;
{
  const shape = new THREE.Shape();
  const outer = 0.74, inner = 0.3, points = 5;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * TAU + Math.PI / 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape);
  const mat = new THREE.MeshBasicMaterial({ color: 0xcfeaff, transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false, depthWrite: false });
  starMesh = new THREE.Mesh(geo, mat);
  starMesh.renderOrder = 7;
  starGroup.add(starMesh);
  starHalo = addSprite(glowTexCold, 0xcfeaff, 0, 3.4, 3.4, 0, 0, -0.05, starGroup);
  starFlare = addSprite(glowTexWarm, 0xffffff, 0, 4.6, 4.6, 0, 0, -0.02, starGroup);
}

/* ════════════════════════════════════════════════════════════════════
   Film-cut layers merged into the gesture page:
   comet swoosh · heart seal · particle hands · dot-matrix sky text
   Choreographed by two gesture clocks: aggT (aggregate cue: fist / replay /
   page load) and dispT (disperse cue: open palm / pinch / button).
   ════════════════════════════════════════════════════════════════════ */
let aggT = 0;           // seconds since the aggregate cue
let dispT = 0;          // seconds since the scene started to disperse
let handsArmed = false; // hands exist once the scene has been dispersed at least once
let cineHold = false;   // debug: freeze the two cue clocks for deterministic screenshots
const HAND_S = 0.95;

/* ── comet swoosh (aggregate entrance) ─────────────────────────────── */
const cometCurve = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-6.6, 0.4, 1.3),
  new THREE.Vector3(-3.4, 1.15, 1.3),
  new THREE.Vector3(-0.2, 1.9, 1.25),
  new THREE.Vector3(2.6, 2.3, 1.2),
  new THREE.Vector3(3.5, 3.4, 1.15),
  new THREE.Vector3(1.6, 4.5, 1.1),
  new THREE.Vector3(0.5, 5.7, 1.05),
  new THREE.Vector3(1.9, 6.6, 1.0),
  new THREE.Vector3(3.0, 7.2, 1.0),
]);
const cometMat = registerPx(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uHead: { value: 0 }, uAlpha: { value: 0 }, uTime: { value: 0 }, uPx: { value: 1000 } },
  vertexShader: /* glsl */ `
    attribute float aU, aSize, aPhase;
    uniform float uHead, uAlpha, uTime, uPx;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float d = uHead - aU;
      float vis = step(0.0, d) * smoothstep(0.36, 0.0, d);
      float tw = 0.6 + 0.4 * sin(uTime * 9.0 + aPhase * 30.0);
      gl_PointSize = clamp(aSize * uPx / max(0.5, -mv.z), 1.0, 30.0) * (0.7 + 0.5 * tw);
      vColor = mix(vec3(0.45, 0.85, 1.0), vec3(1.0, 1.0, 1.0), smoothstep(0.12, 0.0, d)) * (1.0 + 1.2 * smoothstep(0.06, 0.0, d));
      vAlpha = vis * uAlpha * (0.5 + 0.5 * tw);
    }`,
  fragmentShader: FRAG_POINT,
}));
const cometPts = (() => {
  const rng = mulberry32(909);
  const N = 760;
  const pos = new Float32Array(N * 3), uArr = new Float32Array(N), size = new Float32Array(N), phase = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const u = Math.pow(rng(), 0.9);
    const p = cometCurve.getPointAt(clamp(u, 0, 1));
    const spread = 0.05 + 0.16 * rng() * rng();
    pos[i * 3] = p.x + (rng() - 0.5) * spread;
    pos[i * 3 + 1] = p.y + (rng() - 0.5) * spread;
    pos[i * 3 + 2] = p.z + (rng() - 0.5) * spread * 1.5;
    uArr[i] = u;
    size[i] = 0.06 + rng() * 0.16;
    phase[i] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aU', new THREE.BufferAttribute(uArr, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const pts = new THREE.Points(geo, cometMat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  content.add(pts);
  return pts;
})();
const cometHead = addSprite(glowTexWarm, 0xcfeeff, 0, 1.5, 1.5, 0, 0, 1.2, content);
cometHead.renderOrder = 7;

/* ── heart seal: traces around the tree, then bursts into stardust ──── */
function heartPoint(u) {
  const a = u * TAU;
  const x = 16 * Math.pow(Math.sin(a), 3);
  const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
  return new THREE.Vector3(x * 0.24, 6.9 + y * 0.22, 1.45);
}
const HEART_S = 0.86;
const heartGroup = new THREE.Group();
heartGroup.position.set(0, 6.9 * (1 - HEART_S), 0.7);
heartGroup.scale.setScalar(HEART_S);
content.add(heartGroup);
const heartMat = registerPx(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uDraw: { value: 0 }, uBurst: { value: 0 }, uTime: { value: 0 }, uPx: { value: 1000 }, uFade: { value: 1 } },
  vertexShader: /* glsl */ `
    attribute float aU, aSize, aPhase;
    attribute vec3 aDir;
    uniform float uDraw, uBurst, uTime, uPx, uFade;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      vec3 p = position;
      float e = uBurst * uBurst;
      p += aDir * (uBurst * (1.0 + aPhase * 2.8) + e * 1.4);
      p.y -= e * 1.2 * (0.3 + aPhase);
      float angB = uBurst * (0.6 + aPhase) * 1.2;
      float cb = cos(angB), sb = sin(angB);
      vec2 rel = p.xy - vec2(0.0, 6.9);
      p.xy = vec2(rel.x * cb - rel.y * sb, rel.x * sb + rel.y * cb) + vec2(0.0, 6.9);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float d = uDraw - aU;
      float vis = step(0.0, d);
      float near = smoothstep(0.09, 0.0, d);
      float tw = 0.58 + 0.42 * sin(uTime * (2.0 + aPhase * 2.0) + aPhase * 50.0);
      gl_PointSize = clamp(aSize * uPx / max(0.5, -mv.z), 1.0, 34.0) * (0.72 + 0.4 * tw) * (1.0 + near * 0.9);
      vColor = mix(vec3(0.42, 0.78, 1.0), vec3(1.0, 1.0, 1.0), near * 0.9) * (0.75 + 0.55 * tw + near * 0.9);
      vAlpha = vis * pow(1.0 - uBurst, 1.4) * (0.6 + 0.4 * tw) * uFade;
    }`,
  fragmentShader: FRAG_POINT,
}));
const heartPts = (() => {
  const rng = mulberry32(520);
  const N = 780;
  const pos = new Float32Array(N * 3), uArr = new Float32Array(N), size = new Float32Array(N), phase = new Float32Array(N), dir = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = i / N;
    const p = heartPoint(u);
    const j = (rng() - 0.5) * 0.16;
    pos[i * 3] = p.x + j;
    pos[i * 3 + 1] = p.y + (rng() - 0.5) * 0.16;
    pos[i * 3 + 2] = p.z + (rng() - 0.5) * 0.12;
    uArr[i] = u;
    size[i] = (rng() < 0.06 ? 0.24 : 0.06) + rng() * 0.07;
    phase[i] = rng();
    const a = Math.atan2(p.y - 6.9, p.x) + (rng() - 0.5) * 1.1;
    dir[i * 3] = Math.cos(a);
    dir[i * 3 + 1] = Math.sin(a) + (rng() - 0.5) * 0.6;
    dir[i * 3 + 2] = (rng() - 0.5) * 0.8;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aU', new THREE.BufferAttribute(uArr, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  geo.setAttribute('aDir', new THREE.BufferAttribute(dir, 3));
  const pts = new THREE.Points(geo, heartMat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  heartGroup.add(pts);
  return pts;
})();
const heartHead = addSprite(glowTexWarm, 0xeaf7ff, 0, 1.05, 1.05, 0, 0, 1.5, heartGroup);
heartHead.renderOrder = 7;

/* ── particle hands (rise on open palm, stream back on fist) ────────── */
function makeHandPoints(colorA, colorB, seed) {
  const rng = mulberry32(seed);
  const caps = [
    [-0.72, 0.22, -1.46, 0.92, 0.25],
    [-0.5, 0.9, -0.68, 1.95, 0.21],
    [0.0, 1.0, 0.03, 2.26, 0.22],
    [0.5, 0.95, 0.6, 2.02, 0.2],
    [0.92, 0.72, 1.2, 1.5, 0.17],
  ];
  const inside = (x, y) => {
    if ((x * x) / (0.95 * 0.95) + (y * y) / (1.1 * 1.1) < 1) return true;
    for (const [ax, ay, bx, by, r] of caps) {
      const dx = bx - ax, dy = by - ay;
      const tt = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1);
      const qx = ax + dx * tt, qy = ay + dy * tt;
      if ((x - qx) ** 2 + (y - qy) ** 2 < r * r) return true;
    }
    return false;
  };
  const N = 1500;
  const pos = [], col = [];
  const cA = new THREE.Color(colorA), cB = new THREE.Color(colorB), c = new THREE.Color();
  let guard = 0;
  while (pos.length < N * 3 && guard++ < N * 60) {
    const x = (rng() * 2 - 1) * 2.05;
    const y = rng() * 3.65 - 1.25;
    if (!inside(x, y)) continue;
    pos.push(x, y + 1.25, (rng() - 0.5) * 0.25);
    const g = clamp((y + 1.2) / 3.2 + (rng() - 0.5) * 0.25, 0, 1);
    c.copy(cA).lerp(cB, g);
    const br = 0.55 + rng() * 0.45;
    col.push(c.r * br, c.g * br, c.b * br);
  }
  const n = pos.length / 3;
  const sizes = new Float32Array(n), phases = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    sizes[i] = 0.055 + Math.pow(rng(), 2.0) * 0.12;
    phases[i] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(col), 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
  const mat = registerPx(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    uniforms: { uTime: { value: 0 }, uPx: { value: 1000 }, uForm: { value: 0 }, uAlpha: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aSize, aPhase;
      uniform float uTime, uPx, uForm, uAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float f = 1.0 - uForm;
        vec3 p = position;
        float ang = f * (1.4 + aPhase * 0.8);
        float ca = cos(ang), sa = sin(ang);
        p.xy = mat2(ca, -sa, sa, ca) * p.xy;
        p.xy *= 1.0 + f * 1.3;
        p.y -= f * 1.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.64 + 0.36 * sin(uTime * (2.2 + aPhase * 2.0) + aPhase * 47.0);
        gl_PointSize = clamp(aSize * uPx / max(0.5, -mv.z), 1.0, 30.0) * (0.72 + 0.4 * tw) * (1.0 + f * 0.6);
        vColor = aColor * (0.62 + 0.36 * tw);
        vAlpha = uAlpha * (0.55 + 0.35 * tw);
      }`,
    fragmentShader: FRAG_POINT,
  }));
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 6;
  return pts;
}
const handLeft = makeHandPoints(0x7a4cff, 0xff7ef0, 301);
const handRight = makeHandPoints(0x1fe0ff, 0x8affea, 302);
const handLeftMat = handLeft.material, handRightMat = handRight.material;
content.add(handLeft, handRight);

// orbit rings around the nebula while the hands hold it
const handRings = new THREE.Group();
content.add(handRings);
{
  const rngRing = (rx, ry, tilt, col, op) => {
    const pts = [];
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * TAU;
      pts.push(new THREE.Vector3(Math.cos(a) * rx, Math.sin(a) * ry, 0));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const line = new THREE.LineLoop(geo, mat);
    line.rotation.z = tilt;
    handRings.add(line);
    return line;
  };
  rngRing(5.75, 1.15, 0.10, 0x9fd8ff, 0.42);
  rngRing(6.4, 0.95, -0.16, 0xffc8f0, 0.3);
  rngRing(4.95, 0.78, 0.24, 0xb8fff0, 0.24);
}
const handGlowL = addSprite(glowTexWarm, 0x8f5cff, 0, 1, 1, 0, 0, 0, content);
const handGlowR = addSprite(glowTexWarm, 0x2ee6ff, 0, 1, 1, 0, 0, 0, content);

/* ── dot-matrix sky text: MERRY CHRISTMAS while the nebula is open ──── */
const dotsMat = registerPx(new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uReveal: { value: 0 }, uAlpha: { value: 0 }, uPx: { value: 1000 } },
  vertexShader: /* glsl */ `
    attribute float aU, aSize, aPhase;
    uniform float uTime, uReveal, uAlpha, uPx;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      vec3 p = position;
      p.y += sin(uTime * 0.9 + aPhase * 20.0) * 0.1;
      p.x += cos(uTime * 0.6 + aPhase * 13.0) * 0.06;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float on = smoothstep(aU, aU + 0.16, uReveal * 1.25);
      float tw = 0.55 + 0.45 * sin(uTime * (2.4 + aPhase * 3.0) + aPhase * 40.0);
      gl_PointSize = clamp(aSize * uPx / max(0.5, -mv.z), 1.0, 22.0) * (0.7 + 0.5 * tw);
      vColor = mix(vec3(0.92, 0.97, 1.0), vec3(0.62, 0.88, 1.0), fract(aPhase * 5.3)) * (0.8 + 0.5 * tw);
      vAlpha = uAlpha * on * (0.5 + 0.5 * tw);
    }`,
  fragmentShader: FRAG_POINT,
}));
const dotsPts = (() => {
  const Wc = 1400, Hc = 230;
  const c = document.createElement('canvas');
  c.width = Wc; c.height = Hc;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  // fit the text to 92% of the canvas width so every glyph stays inside the buffer
  const FONT = 'Georgia, "Times New Roman", serif';
  x.font = `150px ${FONT}`;
  const fitW = x.measureText('MERRY CHRISTMAS').width;
  const fs = Math.min(150, 150 * (Wc * 0.92) / fitW);
  x.font = `${fs.toFixed(1)}px ${FONT}`;
  x.fillText('MERRY CHRISTMAS', Wc / 2, Hc / 2 + 4);
  const data = x.getImageData(0, 0, Wc, Hc).data;
  const rng = mulberry32(606);
  const DOT_S = 0.79;
  const DOT_X = 1.85;
  const DOT_Y = 0.5;
  const DOT_Z = 3.0;
  const pts = [];
  const step = 6;
  const jit = (12.8 * DOT_S * step) / Wc * 0.5; // keep jitter below half a dot column so the letters stay readable
  for (let py = 0; py < Hc; py += step) {
    for (let px = 0; px < Wc; px += step) {
      if (data[(py * Wc + px) * 4 + 3] > 128) {
        const ux = px / Wc;
        pts.push({
          x: DOT_X + (ux - 0.5) * 12.8 * DOT_S + (rng() - 0.5) * jit,
          y: DOT_Y + (0.5 - py / Hc) * 2.6 * DOT_S + (rng() - 0.5) * jit,
          z: DOT_Z + rng() * 0.5,
          u: ux + rng() * 0.02,
          s: 0.036 + rng() * 0.018,
          ph: rng(),
        });
      }
    }
  }
  const N = pts.length;
  const pos = new Float32Array(N * 3), uArr = new Float32Array(N), size = new Float32Array(N), phase = new Float32Array(N);
  pts.forEach((p, i) => {
    pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    uArr[i] = p.u; size[i] = p.s; phase[i] = p.ph;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aU', new THREE.BufferAttribute(uArr, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const ptsObj = new THREE.Points(geo, dotsMat);
  ptsObj.frustumCulled = false;
  ptsObj.renderOrder = 6;
  scene.add(ptsObj);
  return ptsObj;
})();

/* ════════════════════════════════════════════════════════════════════
   Fireworks (loop while the tree is whole) + golden rain
   ════════════════════════════════════════════════════════════════════ */
const FW_COLORS = [0xffd28a, 0x9ff2ff, 0xffffff, 0xffb3dc, 0xc9a6ff, 0xa8ffe6];
const fireworkMatProto = (color) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uAge: { value: 0 }, uAlpha: { value: 1 }, uPx: { value: 1000 }, uColor: { value: new THREE.Color(color) } },
  vertexShader: /* glsl */ `
    attribute float aSize, aR, aSeed;
    uniform float uAge, uAlpha, uPx;
    uniform vec3 uColor;
    varying vec3 vColor;
    varying float vAlpha;
    void main() {
      float age = min(uAge, 1.0);
      float e = 1.0 - pow(1.0 - age, 3.2);
      vec3 p = position * e;
      p.y -= uAge * uAge * (1.1 + aSeed * 0.9);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 0.62 + 0.38 * sin(uAge * 26.0 + aSeed * 44.0);
      float fade = pow(1.0 - age, 1.35);
      gl_PointSize = clamp(aSize * uPx / max(0.5, -mv.z), 1.0, 24.0) * (0.72 + 0.4 * tw) * (0.7 + 0.5 * aR);
      vColor = uColor * (0.85 + 0.6 * aR + 0.4 * step(0.9, aR));
      vAlpha = uAlpha * fade * (0.35 + 0.8 * aR);
    }`,
  fragmentShader: FRAG_POINT,
});
const FW_EVENTS = [
  { t: 9.45, x: -6.4, y: 8.3, c: 0, s: 3.4 },
  { t: 10.15, x: 6.2, y: 8.8, c: 1, s: 3.8 },
  { t: 10.95, x: -5.2, y: 9.6, c: 2, s: 3.0 },
  { t: 11.75, x: 5.6, y: 7.4, c: 0, s: 3.5 },
  { t: 12.55, x: -8.2, y: 7.6, c: 3, s: 2.9 },
  { t: 13.35, x: 8.3, y: 8.2, c: 1, s: 3.1 },
  { t: 14.15, x: -4.6, y: 8.9, c: 0, s: 3.3 },
  { t: 14.95, x: 4.8, y: 9.9, c: 4, s: 3.2 },
  { t: 15.75, x: -7.4, y: 9.2, c: 1, s: 3.4 },
  { t: 16.55, x: 7.0, y: 6.9, c: 0, s: 3.3 },
  { t: 17.35, x: -3.6, y: 9.8, c: 2, s: 2.8 },
  { t: 18.15, x: 3.8, y: 8.9, c: 5, s: 3.0 },
  { t: 18.95, x: -8.8, y: 8.4, c: 3, s: 2.6 },
];
const fireworks = [];
for (let bi = 0; bi < FW_EVENTS.length; bi++) {
  const ev = FW_EVENTS[bi];
  const rng = mulberry32(700 + bi * 13);
  const rays = 30 + Math.floor(rng() * 6);
  const per = 14;
  const count = rays * per;
  const pos = new Float32Array(count * 3), size = new Float32Array(count), rr = new Float32Array(count), seed = new Float32Array(count);
  let k = 0;
  for (let r = 0; r < rays; r++) {
    const ang = (r / rays) * TAU + (rng() - 0.5) * 0.22;
    const dz = (rng() - 0.5) * 0.45;
    const len = ev.s * (0.55 + rng() * 0.5);
    const bend = (rng() - 0.5) * 0.5;
    for (let j = 1; j <= per; j++) {
      const f = j / per;
      const rad = len * f;
      pos[k * 3] = Math.cos(ang + bend * f * 0.4) * rad;
      pos[k * 3 + 1] = Math.sin(ang + bend * f * 0.4) * rad;
      pos[k * 3 + 2] = dz * rad;
      size[k] = 0.052 + rng() * 0.045;
      rr[k] = f;
      seed[k] = rng();
      k++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aR', new THREE.BufferAttribute(rr, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = registerPx(fireworkMatProto(FW_COLORS[ev.c]));
  const pts = new THREE.Points(geo, mat);
  pts.position.set(ev.x, ev.y, 0.5 + (rng() - 0.5) * 3.5);
  pts.frustumCulled = false;
  pts.visible = false;
  pts.renderOrder = 6;
  scene.add(pts);
  const flash = addSprite(glowTexWarm, FW_COLORS[ev.c], 0, 1.2, 1.2, ev.x, ev.y, pts.position.z);
  flash.renderOrder = 7;
  fireworks.push({ ev, pts, mat, flash, life: 2.0 + rng() * 0.5 });
}

const rainMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
  vertexShader: /* glsl */ `
    attribute float aEnd, aSpeed, aLen, aSeed, aSpan;
    uniform float uTime;
    varying float vA;
    varying vec3 vC;
    void main() {
      float cycle = 4.6 + aSeed * 2.4;
      float fall = mod(uTime * aSpeed + aSeed * 13.0, cycle);
      vec3 p = position;
      p.y = p.y - fall;
      p.x += sin(uTime * 0.5 + aSeed * 20.0) * 0.35 + fall * 0.08;
      p.y += aEnd * aLen;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float lifeFade = smoothstep(0.0, 0.5, fall) * (1.0 - smoothstep(cycle - 1.4, cycle, fall));
      float nearBase = (1.0 - aEnd) * 0.9 + 0.15;
      vA = lifeFade * nearBase;
      vC = mix(vec3(1.0, 0.86, 0.6), vec3(1.0, 0.98, 0.9), aEnd);
    }`,
  fragmentShader: `varying float vA; varying vec3 vC; uniform float uOpacity;
    void main(){ gl_FragColor = vec4(vC, vA * uOpacity); }`,
});
const goldRain = (() => {
  const rng = mulberry32(808);
  const STREAKS = 112;
  const pos = new Float32Array(STREAKS * 2 * 3), aEnd = new Float32Array(STREAKS * 2), aSpeed = new Float32Array(STREAKS * 2), aLen = new Float32Array(STREAKS * 2), aSeed = new Float32Array(STREAKS * 2), aSpan = new Float32Array(STREAKS * 2);
  for (let i = 0; i < STREAKS; i++) {
    const x = (rng() * 2 - 1) * 12 + TREE_X;
    const y = 5.0 + rng() * 8.5;
    const z = -3 + rng() * 5;
    const len = 0.6 + rng() * 1.3;
    const speed = 0.7 + rng() * 0.7;
    const seed = rng();
    for (let e = 0; e < 2; e++) {
      const k = i * 2 + e;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      aEnd[k] = e; aSpeed[k] = speed; aLen[k] = len; aSeed[k] = seed; aSpan[k] = 1;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aEnd', new THREE.BufferAttribute(aEnd, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(aSpeed, 1));
  geo.setAttribute('aLen', new THREE.BufferAttribute(aLen, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 1));
  geo.setAttribute('aSpan', new THREE.BufferAttribute(aSpan, 1));
  const lines = new THREE.LineSegments(geo, rainMat);
  lines.frustumCulled = false;
  lines.renderOrder = 6;
  scene.add(lines);
  return lines;
})();

/* ════════════════════════════════════════════════════════════════════
   Floating photos (visible only while dispersed)
   ════════════════════════════════════════════════════════════════════ */
const PHOTO_THEMES = [
  { a: '#0b1d3f', b: '#2c4f8f', c: '#a9c8ff', title: 'first snow' },
  { a: '#241433', b: '#5b3566', c: '#f1c7e6', title: 'winter dusk' },
  { a: '#3a2412', b: '#8a5a2a', c: '#ffe2ad', title: 'warm lights' },
  { a: '#0e2a2f', b: '#236070', c: '#b6f0e4', title: 'silent night' },
  { a: '#1a2340', b: '#3a4f8c', c: '#ffe8b8', title: 'letters to santa' },
  { a: '#331826', b: '#7a3550', c: '#ffd0c8', title: 'fireside' },
  { a: '#0a2438', b: '#1f5478', c: '#c5e9ff', title: 'under the mistletoe' },
  { a: '#2b2012', b: '#6d5426', c: '#ffe7a8', title: 'golden eve' },
  { a: '#101b3a', b: '#27458a', c: '#b8ccff', title: 'the long walk home' },
  { a: '#2a1420', b: '#6a2b3c', c: '#ffc9b0', title: 'hot cocoa' },
  { a: '#0c2630', b: '#1e5568', c: '#bdf3ff', title: 'snow on the window' },
  { a: '#201a36', b: '#4a3f86', c: '#d9d0ff', title: 'stars above us' },
  { a: '#33230f', b: '#7c5a28', c: '#ffedb8', title: 'the gift' },
  { a: '#0d1a2e', b: '#22487b', c: '#c8dcff', title: 'merry christmas' },
];

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawSnowflake(ctx, cx, cy, rad, color, alpha = 0.7) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, rad * 0.055);
  ctx.shadowColor = color;
  ctx.shadowBlur = rad * 0.5;
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -rad);
    ctx.stroke();
    ctx.beginPath();
    for (const [t, l] of [[0.45, 0.3], [0.68, 0.24]]) {
      ctx.moveTo(0, -rad * t);
      ctx.lineTo(-rad * l * 0.62, -rad * (t + l * 0.72));
      ctx.moveTo(0, -rad * t);
      ctx.lineTo(rad * l * 0.62, -rad * (t + l * 0.72));
    }
    ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, rad * 0.08, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

const PW = 360;
const PH = 460;

function paintPhoto(canvasEl, theme, title, img) {
  const ctx = canvasEl.getContext('2d');
  const w = PW, h = PH;
  const pad = 12;
  const r = 22;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  roundRectPath(ctx, pad, pad, w - pad * 2, h - pad * 2, r);
  ctx.clip();

  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, theme.a);
  g.addColorStop(1, theme.b);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  if (img) {
    const s = Math.max((w - pad * 2) / img.width, (h - pad * 2) / img.height);
    const dw = img.width * s;
    const dh = img.height * s;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  } else {
    const rng = mulberry32(theme.title.length * 7919 + 13);
    for (let i = 0; i < 22; i++) {
      ctx.beginPath();
      ctx.arc(rng() * w, rng() * h, 6 + rng() * 34, 0, TAU);
      ctx.fillStyle = `rgba(255,255,255,${0.025 + rng() * 0.075})`;
      ctx.fill();
    }
    const gg = ctx.createRadialGradient(w / 2, h * 0.88, 4, w / 2, h * 0.88, w * 0.8);
    gg.addColorStop(0, 'rgba(255,255,255,0.22)');
    gg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gg;
    ctx.fillRect(0, 0, w, h);
    drawSnowflake(ctx, w / 2, h * 0.41, w * 0.2, theme.c, 0.72);
    for (let i = 0; i < 26; i++) {
      ctx.beginPath();
      ctx.arc(rng() * w, rng() * h * 0.72, 1 + rng() * 1.6, 0, TAU);
      ctx.fillStyle = `rgba(255,255,255,${0.2 + rng() * 0.5})`;
      ctx.fill();
    }
  }

  const cg = ctx.createLinearGradient(0, h * 0.52, 0, h);
  cg.addColorStop(0, 'rgba(4,9,20,0)');
  cg.addColorStop(1, 'rgba(3,7,16,0.88)');
  ctx.fillStyle = cg;
  ctx.fillRect(pad, h * 0.5, w - pad * 2, h * 0.5 - pad);

  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(255,240,210,0.95)';
  ctx.font = 'italic 500 34px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(title, w / 2, h - 62, w - 70);
  ctx.font = '500 12px "Cormorant Garamond", Georgia, serif';
  ctx.fillStyle = 'rgba(236,222,194,0.62)';
  try { ctx.letterSpacing = '4px'; } catch (e) { /* noop */ }
  ctx.fillText('MEMORY  ·  2026', w / 2, h - 38);
  try { ctx.letterSpacing = '0px'; } catch (e) { /* noop */ }

  ctx.restore();

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#6d5126');
  grad.addColorStop(0.26, '#f8e7bb');
  grad.addColorStop(0.5, '#c79e55');
  grad.addColorStop(0.74, '#f4dfae');
  grad.addColorStop(1, '#7a5a2a');
  ctx.lineWidth = 9;
  ctx.strokeStyle = grad;
  roundRectPath(ctx, pad + 4.5, pad + 4.5, w - pad * 2 - 9, h - pad * 2 - 9, r - 4);
  ctx.stroke();
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = 'rgba(255,246,220,0.6)';
  roundRectPath(ctx, pad + 12, pad + 12, w - pad * 2 - 24, h - pad * 2 - 24, r - 11);
  ctx.stroke();
}

const photos = [];
const photoRoot = new THREE.Group();
photoRoot.position.set(TREE_X, 0, 0);
scene.add(photoRoot);

function createPhotos() {
  const rng = mulberry32(0x4242);
  for (let i = 0; i < PHOTO_COUNT; i++) {
    const theme = PHOTO_THEMES[i % PHOTO_THEMES.length];
    const cvs = document.createElement('canvas');
    cvs.width = PW;
    cvs.height = PH;
    paintPhoto(cvs, theme, theme.title, null);
    const tex = new THREE.CanvasTexture(cvs);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 0,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 1.33), mat);
    mesh.renderOrder = 5;
    mesh.visible = false;

    const glowMat = new THREE.SpriteMaterial({
      map: glowTexWarm,
      color: 0xffcf8c,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(2.6, 3.0, 1);
    glow.position.z = -0.05;
    mesh.add(glow);

    const col = i % 4;
    const row = Math.floor(i / 4);
    const colsX = [-3.3, -1.1, 1.1, 3.3];
    const rowsY = [2.15, 4.4, 6.6, 8.55];
    const sxBase = colsX[col] + (rng() - 0.5) * 0.55 + (row % 2 === 0 ? 0.18 : -0.18);
    const sy = rowsY[row] + (rng() - 0.5) * 0.62;
    // lay the wall on a shallow ring around the vertical axis so photos orbit cleanly when the scene spins
    // (slightly different radii per photo keep them from stacking on top of each other mid-turn)
    const ringR = 4.2 + rng() * 2.2;
    const ringAng = Math.asin(clamp(sxBase / 4.6, -0.95, 0.95));
    const sx = ringR * Math.sin(ringAng);
    const sz = -1.35 + ringR * Math.cos(ringAng) + (rng() - 0.5) * 0.5;
    const slot = {
      x: sx,
      y: sy,
      z: sz,
      bobSpeed: 0.42 + rng() * 0.5,
      bobAmp: 0.14 + rng() * 0.2,
      phase: rng() * TAU,
      drift: 0.16 + rng() * 0.22,
      scale: 0.72 + rng() * 0.22,
      scaleCur: 0.0001,
      opacity: 0,
      canvas: cvs,
    };
    mesh.position.set(sx, sy, sz);
    photoRoot.add(mesh);
    photos.push({ mesh, mat, glow, glowMat, slot, tex });
  }
}

function pickPhotoByNdc(ndc) {
  let best = -1;
  let bestD = Infinity;
  const W = stage.clientWidth || 1;
  const H = stage.clientHeight || 1;
  const v = new THREE.Vector3();
  for (let i = 0; i < photos.length; i++) {
    const p = photos[i];
    if (!p.mesh.visible || p.slot.scaleCur < 0.15) continue;
    v.setFromMatrixPosition(p.mesh.matrixWorld).project(camera);
    const sx = (v.x * 0.5 + 0.5) * W;
    const sy = (-v.y * 0.5 + 0.5) * H;
    const px = (ndc.x * 0.5 + 0.5) * W;
    const py = (-ndc.y * 0.5 + 0.5) * H;
    const d = Math.hypot(sx - px, sy - py);
    const R = 0.095 * H;
    if (d < R && d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/* ════════════════════════════════════════════════════════════════════
   State
   ════════════════════════════════════════════════════════════════════ */
let mode = 'aggregate';
let disperseCur = 0;
let disperseTarget = 0;
let photoAppear = 0;
let time = 0;
let introT = 0;
let introDone = false;
let seq = 0;                 // assembly clock: drives build / ribbons / star / fireworks

const rot = { x: 0.02, y: 0 };
const rotTarget = { x: 0.02, y: 0 };

let camDist = CAM_BASE.z;
let camDistTarget = CAM_BASE.z;

/* idle auto-spin: the scene drifts round slowly on its own once nobody is driving it */
const AUTO_SPIN_SPEED = 0.11; // rad/s (~57 s per revolution)
let autoSpin = 0;             // eased 0..1 factor
let lastUserAt = performance.now();
let zoomRatio = 1;            // palm size / neutral palm size (push > 1, pull < 1)
let userZoom = 1;             // wheel zoom factor
let gestureZoom = 1;          // accumulated palm push / pull zoom factor
const applyZoom = () => {
  camDistTarget = clamp(CAM_BASE.z / (userZoom * gestureZoom), 14.8, 29.5);
};

let grabbed = -1;
let grabBy = null;
const grabNDC = new THREE.Vector2();
const pointerNDC = new THREE.Vector2(0, 0);
let dragging = false;
let lastPX = 0;
let lastPY = 0;

let gestureOn = false;
let handLandmarker = null;
let handEngineReady = false;
let handEnginePromise = null;
let camStream = null;
let lastDetect = 0;
let camHidden = false;

/* gesture engine: worker (preferred) or main-thread fallback */
let handWorker = null;
let workerReady = false;
let workerBusy = false;
let workerDelegate = '';
let workerFailures = 0;
let workerMode = 'off'; // 'off' | 'worker-gpu' | 'worker-cpu' | 'main'
let framePumpOn = false;
let vfcHandle = 0;
let workerInFlight = 0;
const handPerf = { frames: 0, lastTs: 0, fps: 0, latencyMs: 0, sentAt: 0, uiAt: 0 };

const gs = {
  pinched: false,
  pinchActive: false,
  openSince: 0,
  fistSince: 0,
  lastHandAt: 0,
  lastSeen: 0,
  warningAt: 0,
  prevOpenPalm: null,
  palmRef: 0,
  palmSize: 0,
  palmSeenAt: 0,
  zoomZf: 1,
  smooth: null,
  pinchStart: 0,
  lastLabel: '',
  label: '',
};

/* ════════════════════════════════════════════════════════════════════
   UI helpers + mode control
   ════════════════════════════════════════════════════════════════════ */
let toastTimer = 0;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function setStatus(msg, live = false) {
  statusTextEl.textContent = msg;
  statusLineEl.classList.toggle('is-live', live);
}

function setChip(text, gold = false, show = true) {
  if (!show) {
    chipEl.hidden = true;
    return;
  }
  chipEl.hidden = false;
  if (chipNameEl.textContent !== text) chipNameEl.textContent = text;
  chipEl.classList.toggle('is-gold', !!gold);
}

function updateModeUI() {
  btnMode.textContent = mode === 'disperse' ? '聚成圣诞树' : '散开星云';
}

function setMode(next) {
  if (mode === next) {
    disperseTarget = next === 'disperse' ? 1 : 0;
    return;
  }
  mode = next;
  disperseTarget = next === 'disperse' ? 1 : 0;
  if (next === 'disperse') {
    // freeze the assembly sequence (ribbons / star / rain / fireworks fade with `solid`)
    if (!introDone) { introDone = true; introT = 2.2; }
    treeUniforms.uBuild.value = 1.02;
    seq = 0;
    dispT = 0;
    handsArmed = true;
    cineHold = false;
  } else {
    releaseGrab();
    seq = 0; // replay the assembly: ribbons regrow, star pops, fireworks relaunch
    aggT = 0; // replay the heart seal + comet entrance
    cineHold = false;
  }
  lastUserAt = performance.now();
  autoSpin = 0;
  updateModeUI();
}

function releaseGrab() {
  grabbed = -1;
  grabBy = null;
  gs.pinchActive = false;
}

function grabPhoto(index, by, ndc) {
  if (index < 0 || index >= photos.length) return;
  grabbed = index;
  grabBy = by;
  if (ndc) grabNDC.copy(ndc);
}

/* ════════════════════════════════════════════════════════════════════
   Main loop
   ════════════════════════════════════════════════════════════════════ */
const clock = { last: performance.now() };
let firstFrame = true;

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.max(0.0005, (now - clock.last) / 1000);
  const dt = Math.min(0.05, rawDt);
  clock.last = now;
  time += dt;

  // assembly clock (intro build → idle cycle; restarts when fist aggregates again)
  if (!introDone) {
    introT += dt;
    seq = introT;
    if (introT >= 2.2) {
      introDone = true;
      treeUniforms.uBuild.value = 1.02;
    } else {
      treeUniforms.uBuild.value = easeOutCubic(clamp(introT / 2.2, 0, 1)) * 1.02;
    }
  } else if (mode === 'aggregate') {
    seq += dt;
    treeUniforms.uBuild.value = 1.02;
  } else {
    seq = 0;
    treeUniforms.uBuild.value = 1.02;
  }

  // disperse / assemble morph
  if (Math.abs(disperseCur - disperseTarget) > 0.0005) {
    disperseCur = damp(disperseCur, disperseTarget, disperseTarget > disperseCur ? 3.6 : 4.4, dt);
  } else {
    disperseCur = disperseTarget;
  }
  const disp = clamp(disperseCur, 0, 1.15);
  const solid = 1 - smoothstep(0.03, 0.42, disp);

  // photos show factor
  photoAppear = damp(photoAppear, mode === 'disperse' ? 1 : 0, 7.0, dt);

  // rotation + camera
  {
    // idle auto-spin: ramp in after a short rest, pause while a hand / drag / grabbed photo is active
    const handBusy = gs.lastHandAt && now - gs.lastHandAt < 400;
    const rest = !dragging && grabbed < 0 && !handBusy && !cineHold && now - lastUserAt > 700;
    autoSpin = damp(autoSpin, rest ? 1 : 0, 1.4, dt);
    if (autoSpin > 0.002) rotTarget.y += AUTO_SPIN_SPEED * autoSpin * Math.min(0.1, rawDt);
  }
  rot.x = damp(rot.x, rotTarget.x, 10, dt);
  rot.y = damp(rot.y, rotTarget.y, 10, dt);
  world.rotation.x = rot.x;
  world.rotation.y = rot.y;
  photoRoot.rotation.y = rot.y; // photo frames orbit together with the nebula / tree

  camDist = damp(camDist, camDistTarget, 5.0, dt);
  camera.position.set(CAM_BASE.x, CAM_BASE.y, camDist);
  camera.lookAt(CAM_TARGET);

  // ambient shaders
  starsMat.uniforms.uTime.value = time;
  snowMat.uniforms.uTime.value = time;
  auroraMat.uniforms.uTime.value = time;
  auroraMat.uniforms.uOpacity.value = 0.95 * (0.84 + 0.16 * Math.sin(time * 0.22)) * (0.86 + 0.22 * disp);
  mistMat.uniforms.uTime.value = time;
  groundMat.uniforms.uTime.value = time;
  groundMat.uniforms.uGlow.value = 0.26 + 0.74 * solid;
  treeUniforms.uTime.value = time;
  treeUniforms.uDisperse.value = disperseCur;

  // tree halos & base rings
  const seqOn = smoothstep(0.5, 1.6, seq);
  treeBodyHalo.material.opacity = 0.08 * solid * seqOn * (0.9 + 0.1 * Math.sin(time * 1.3));
  treeBaseGlow.material.opacity = 0.15 * solid * seqOn * (0.9 + 0.1 * Math.sin(time * 1.7));
  baseRingsMat.uniforms.uTime.value = time;
  baseRingsMat.uniforms.uOpacity.value = 0.22 * smoothstep(0.8, 1.6, seq) * solid;

  // ribbons (trace along the tree while assembling, get pulled in while dispersing)
  ribbonGroup.visible = solid > 0.012 && seq > 0.6;
  ribbonGroup.rotation.y = time * 0.035;
  ribbons.forEach((rb, i) => {
    const prog = easeInOut(clamp((seq - 0.85 - i * 0.07) / 1.45, 0, 1));
    const p = prog * solid;
    const opa = p > 0.002 ? 1 : 0;
    rb.mesh.visible = opa > 0;
    rb.mat.opacity = 0.66 * solid * (0.82 + 0.18 * Math.sin(time * 2.1 + i * 1.7));
    rb.geo.setDrawRange(0, Math.floor((rb.idxCount * p) / 3) * 3);
    rb.gmat.uniforms.uTime.value = time;
    rb.gmat.uniforms.uOpacity.value = opa * 0.5 * solid;
    rb.gmat.uniforms.uProgress.value = p;
    const hp = rb.curve.getPointAt(clamp(p, 0.001, 1));
    rb.head.position.copy(hp);
    rb.head.visible = opa > 0 && p > 0.004 && p < 0.996;
    const hs = (0.55 + 0.16 * Math.sin(time * 16 + i)) * (1 - smoothstep(0.9, 1.0, p) * 0.5);
    rb.head.scale.set(hs, hs, 1);
    rb.head.material.opacity = solid * (1 - smoothstep(0.94, 1.0, p));
  });

  // top star
  {
    const popT = clamp((seq - 1.95) / 0.55, 0, 1);
    const pop = easeOutBack(popT);
    const on = solid > 0.012 && popT > 0;
    starGroup.visible = on;
    starGroup.scale.setScalar(Math.max(0.0001, pop * solid));
    starGroup.position.y = TREE_H + 0.48 + Math.sin(time * 1.1) * 0.06;
    starGroup.rotation.y = Math.sin(time * 0.6) * 0.25;
    starMesh.material.opacity = smoothstep(0, 0.3, popT) * solid;
    const pulse = 0.85 + 0.15 * Math.sin(time * 2.3);
    starHalo.material.opacity = 0.24 * pulse * solid;
    starHalo.scale.set(1.9 * pulse, 1.9 * pulse, 1);
    starFlare.material.opacity = 0.16 * pulse * solid;
    starFlare.material.rotation = time * 0.15;
    starFlare.scale.set(2.6, 2.6, 1);
  }

  // fireworks: launch 2.45 s after the tree is whole, then loop every 12.5 s
  {
    const local = seq - 2.45;
    const loopP = 12.5;
    for (const fw of fireworks) {
      const off = fw.ev.t - 9.45;
      let on = false;
      let age = 0;
      if (local >= off && solid > 0.15) {
        const a = (((local - off) % loopP) + loopP) % loopP;
        age = a / fw.life;
        on = age < 1;
      }
      fw.pts.visible = on;
      fw.mat.uniforms.uAge.value = on ? age : 0;
      fw.mat.uniforms.uAlpha.value = solid;
      fw.flash.visible = on && age < 0.28;
      if (fw.flash.visible) {
        const ft = age / 0.28;
        const fs = 0.4 + ft * 1.8;
        fw.flash.scale.set(fs, fs, 1);
        fw.flash.material.opacity = (1 - ft) * 0.4 * solid;
      }
    }
  }

  // golden rain
  {
    const op = solid * smoothstep(0.9, 2.4, seq);
    goldRain.visible = op > 0.002;
    rainMat.uniforms.uTime.value = time;
    rainMat.uniforms.uOpacity.value = op * 0.5;
  }

  // ── film-cut layers: comet + heart seal (aggregate cue), hands + dot text (disperse cue)
  if (!cineHold) {
    if (mode === 'aggregate') aggT += dt; else aggT = 99;
    if (mode === 'disperse') dispT += dt; else dispT = 0;
  }
  {
    // comet swoosh: 0 → 0.9 s of the aggregate cue
    const head = easeInOut(clamp(aggT / 0.8, 0, 1));
    const cAlpha = (1 - smoothstep(0.62, 0.95, aggT)) * smoothstep(0, 0.1, aggT) * (1 - smoothstep(0.06, 0.3, disp));
    const cOn = aggT < 0.95 && cAlpha > 0.002;
    cometPts.visible = cOn;
    cometMat.uniforms.uHead.value = head;
    cometMat.uniforms.uAlpha.value = cAlpha;
    cometMat.uniforms.uTime.value = time;
    cometHead.position.copy(cometCurve.getPointAt(clamp(head, 0.001, 1)));
    cometHead.visible = cOn && head < 0.995;
    const chs = (1.35 + 0.3 * Math.sin(time * 22)) * (0.6 + 0.4 * cAlpha);
    cometHead.scale.set(chs, chs, 1);
    cometHead.material.opacity = cAlpha;
  }
  {
    // heart seal: traces 0.55 → 1.35 s, bursts 1.42 → 2.22 s, dissolves into the tree
    const draw = easeInOut(clamp((aggT - 0.55) / 0.8, 0, 1));
    const burst = clamp((aggT - 1.42) / 0.8, 0, 1);
    const fade = 1 - smoothstep(0.06, 0.3, disp);
    const hOn = aggT >= 0.55 && aggT < 2.24 && fade > 0.002;
    heartGroup.visible = hOn;
    heartMat.uniforms.uDraw.value = draw;
    heartMat.uniforms.uBurst.value = burst;
    heartMat.uniforms.uTime.value = time;
    heartMat.uniforms.uFade.value = fade;
    const hp = heartPoint(clamp(draw, 0.002, 1));
    heartHead.position.copy(hp);
    heartHead.visible = hOn && draw > 0.005 && burst < 0.05 && draw < 0.998;
    const hs = (1.0 + 0.25 * Math.sin(time * 14)) * (draw > 0.5 ? 1.1 : 0.85);
    heartHead.scale.set(hs, hs, 1);
    heartHead.material.opacity = (1 - smoothstep(0.01, 0.06, burst)) * fade;
  }
  {
    // particle hands: rise around the forming tree, then stream into the heart / tree
    const form = easeOutCubic(clamp(aggT / 0.55, 0, 1));
    const stream = easeInOut(clamp((aggT - 0.55) / 0.85, 0, 1));
    const alpha = smoothstep(0, 0.35, aggT) * (1 - smoothstep(0.95, 1.45, aggT)) * 0.9 * (1 - smoothstep(0.06, 0.3, disp));
    const hOn = aggT < 1.45 && alpha > 0.004;
    handLeft.visible = handRight.visible = hOn;
    for (const [pts, mat, bx, by, bz, rotBase] of [
      [handLeft, handLeftMat, -2.55, 5.02, 0.95, 0.44],
      [handRight, handRightMat, 2.65, 5.2, 0.85, -0.44],
    ]) {
      mat.uniforms.uForm.value = form;
      mat.uniforms.uAlpha.value = alpha;
      mat.uniforms.uTime.value = time;
      const tx = Math.sign(bx) * 0.08;
      pts.position.set(
        lerp(bx, tx, stream),
        lerp(by, 5.45, stream) + Math.sin(time * 0.8 + bx) * 0.08 * (1 - stream),
        lerp(bz, 0.35, stream)
      );
      const sc = lerp(HAND_S, 0.12, stream);
      pts.scale.set(pts === handRight ? -sc : sc, sc, sc);
      pts.rotation.z = rotBase + stream * (pts === handLeft ? 0.85 : -0.85) + Math.sin(time * 0.9 + bx) * 0.035;
    }
    const glowOp = alpha * form * 0.3 * (1 - stream);
    const scNow = lerp(HAND_S, 0.12, stream);
    handGlowL.visible = handGlowR.visible = hOn && glowOp > 0.008;
    handGlowL.position.set(handLeft.position.x, handLeft.position.y + 0.75 * scNow, handLeft.position.z - 0.5);
    handGlowR.position.set(handRight.position.x, handRight.position.y + 0.75 * scNow, handRight.position.z - 0.5);
    const gs = 4.4 * scNow;
    handGlowL.scale.set(gs, gs, 1);
    handGlowR.scale.set(gs, gs, 1);
    handGlowL.material.opacity = glowOp;
    handGlowR.material.opacity = glowOp;
  }
  {
    // orbit rings: circle the nebula while it is open
    const ringOp = smoothstep(0.3, 0.75, disp) * smoothstep(0.35, 0.9, dispT) * 0.9;
    handRings.visible = ringOp > 0.004;
    handRings.position.set(0, 5.2, 0.4);
    handRings.scale.setScalar(1);
    handRings.children.forEach((c, i) => {
      c.material.opacity = [0.42, 0.3, 0.24][i] * ringOp;
      c.rotation.z = [0.10, -0.16, 0.24][i] + 0.13 * Math.sin(time * 0.55 + i * 1.4);
      const wob = 1 + 0.04 * Math.sin(time * 2.1 + i * 2.0);
      c.scale.set(wob, 2 - wob, 1);
    });
  }
  {
    // dot-matrix MERRY CHRISTMAS in the sky while the nebula is open
    const rev = easeOutCubic(clamp((dispT - 0.55) / 1.3, 0, 1));
    const dAlpha = smoothstep(0.45, 0.95, disp) * smoothstep(0.55, 0.95, dispT) * 0.92;
    dotsPts.visible = dAlpha > 0.002;
    dotsMat.uniforms.uReveal.value = rev;
    dotsMat.uniforms.uAlpha.value = dAlpha;
    dotsMat.uniforms.uTime.value = time;
  }

  // bloom: pulse when the star pops, slightly wider glow in the nebula
  {
    const hit = Math.exp(-Math.pow((seq - 2.15) / 0.42, 2));
    bloom.strength = 0.34 + 0.22 * hit * solid + 0.075 * disp;
  }

  // photos
  updatePhotos(dt);

  // gesture detection
  updateGesture(now);

  // hide loading after first rendered frame
  if (firstFrame) {
    firstFrame = false;
    requestAnimationFrame(() => {
      loadingEl.classList.add('is-done');
      setTimeout(() => { loadingEl.style.display = 'none'; }, 1000);
    });
  }

  composer.render();
}

/* grab target in photoRoot-local coords */
const _ray = new THREE.Vector3();
const _grabTarget = new THREE.Vector3();

function updatePhotos(dt) {
  if (grabbed >= 0) {
    _ray.set(grabNDC.x, grabNDC.y, 0.5).unproject(camera).sub(camera.position).normalize();
    const dist = Math.min(camDist - 3.8, 11.6);
    _grabTarget.copy(camera.position).addScaledVector(_ray, dist);
    photoRoot.worldToLocal(_grabTarget);
  }
  for (let i = 0; i < photos.length; i++) {
    const p = photos[i];
    const s = p.slot;
    const a = smoothstep(0, 1, clamp((photoAppear - i * 0.026) / 0.52, 0, 1));
    const ox = s.x + Math.sin(time * 0.32 + s.phase) * s.drift;
    const oy = s.y + Math.sin(time * s.bobSpeed + s.phase) * s.bobAmp;
    const oz = s.z + Math.cos(time * 0.27 + s.phase * 1.7) * 0.28;

    let targetScale;
    let targetOpacity;
    const isGrab = i === grabbed;
    if (isGrab) {
      p.mesh.position.lerp(_grabTarget, 1 - Math.exp(-dt * 13));
      targetScale = s.scale * 2.15 * Math.max(0.55, a);
      targetOpacity = 1;
    } else {
      const rate = 1 - Math.exp(-dt * 5.2);
      p.mesh.position.x += (ox - p.mesh.position.x) * rate;
      p.mesh.position.y += (oy - p.mesh.position.y) * rate;
      p.mesh.position.z += (oz - p.mesh.position.z) * rate;
      targetScale = s.scale * a;
      targetOpacity = (1 - (grabbed >= 0 ? 0.62 : 0)) * a;
    }
    s.scaleCur = damp(s.scaleCur, targetScale, isGrab ? 9.5 : 8.0, dt);
    p.mesh.scale.setScalar(Math.max(0.0001, s.scaleCur));
    p.mesh.visible = s.scaleCur > 0.006 && (isGrab || photoAppear > 0.015);
    p.mesh.lookAt(camera.position);
    s.opacity = damp(s.opacity, targetOpacity, 6.0, dt);
    p.mat.opacity = s.opacity;
    p.glowMat.opacity = 0.22 * s.opacity;
    p.glow.scale.setScalar(2.35 + 0.1 * Math.sin(time * 1.3 + i));
  }
}

/* ════════════════════════════════════════════════════════════════════
   Replay / snow / source
   ════════════════════════════════════════════════════════════════════ */
function replay() {
  releaseGrab();
  mode = 'aggregate';
  disperseTarget = 0;
  disperseCur = 0;
  photoAppear = 0;
  introDone = false;
  introT = 0;
  seq = 0;
  aggT = 0;
  dispT = 0;
  handsArmed = false;
  cineHold = false;
  treeUniforms.uBuild.value = 0;
  rotTarget.x = 0.02;
  rotTarget.y = 0;
  rot.x = 0.02;
  rot.y = 0;
  camDistTarget = CAM_BASE.z;
  camDist = CAM_BASE.z;
  autoSpin = 0;
  lastUserAt = performance.now();
  gs.palmRef = 0;
  gs.palmSize = 0;
  gs.zoomZf = 1;
  zoomRatio = 1;
  userZoom = 1;
  gestureZoom = 1;
  snow.setLevel(2);
  updateModeUI();
  toast('已重新播放');
}

btnReplay.addEventListener('click', replay);

const SNOW_LABELS = ['关闭', '小雪', '中雪', '大雪'];
btnSnow.addEventListener('click', () => {
  const lv = snow.next();
  toast('雪量：' + SNOW_LABELS[lv]);
});

btnSource.addEventListener('click', async () => {
  try {
    const res = await fetch('./index.html', { cache: 'no-store' });
    const html = await res.text();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'index.html';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('已下载 index.html（vendor / css / js 在同目录）');
  } catch (e) {
    toast('下载失败，请直接复制项目文件夹');
  }
});

btnMode.addEventListener('click', () => {
  setMode(mode === 'disperse' ? 'aggregate' : 'disperse');
});

/* ════════════════════════════════════════════════════════════════════
   Photo upload
   ════════════════════════════════════════════════════════════════════ */
btnPhoto.addEventListener('click', () => photoInput.click());

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({ img, url });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('bad image'));
    };
    img.src = url;
  });
}

photoInput.addEventListener('change', async () => {
  const files = Array.from(photoInput.files || []).filter((f) => /image\/(jpeg|png|webp)/i.test(f.type));
  if (!files.length) return;
  let applied = 0;
  for (let k = 0; k < files.length && k < PHOTO_COUNT; k++) {
    try {
      const { img, url } = await loadImageFile(files[k]);
      const p = photos[k];
      const title = (files[k].name || 'memory').replace(/\.[^.]+$/, '').slice(0, 18);
      paintPhoto(p.slot.canvas, PHOTO_THEMES[k % PHOTO_THEMES.length], title, img);
      p.tex.needsUpdate = true;
      URL.revokeObjectURL(url);
      applied++;
    } catch (e) {
      /* skip bad file */
    }
  }
  photoInput.value = '';
  if (applied) {
    toast(`已放入 ${applied} 张照片，张开手掌查看`);
    if (mode !== 'disperse') setMode('disperse');
  }
});

/* ════════════════════════════════════════════════════════════════════
   Pointer / wheel interactions
   ════════════════════════════════════════════════════════════════════ */
function eventToNdc(e) {
  const rect = canvas.getBoundingClientRect();
  return new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -(((e.clientY - rect.top) / rect.height) * 2 - 1)
  );
}

canvas.addEventListener('pointerdown', (e) => {
  const ndc = eventToNdc(e);
  pointerNDC.copy(ndc);
  if (grabbed >= 0) {
    const idx = pickPhotoByNdc(ndc);
    if (idx >= 0 && idx !== grabbed) {
      grabPhoto(idx, 'mouse', ndc);
    } else {
      releaseGrab();
    }
    return;
  }
  if (photoAppear > 0.45) {
    const idx = pickPhotoByNdc(ndc);
    if (idx >= 0) {
      grabPhoto(idx, 'mouse', ndc);
      return;
    }
  }
  dragging = true;
  lastUserAt = performance.now();
  lastPX = e.clientX;
  lastPY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener('pointermove', (e) => {
  const ndc = eventToNdc(e);
  pointerNDC.copy(ndc);
  if (grabbed >= 0 && grabBy === 'mouse') {
    grabNDC.copy(ndc);
    return;
  }
  if (!dragging) return;
  const dx = e.clientX - lastPX;
  const dy = e.clientY - lastPY;
  lastPX = e.clientX;
  lastPY = e.clientY;
  const H = stage.clientHeight || 900;
  rotTarget.y += (dx / H) * 3.2;
  rotTarget.x = clamp(rotTarget.x + (dy / H) * 1.8, -0.24, 0.32);
  lastUserAt = performance.now();
});

const endDrag = () => { dragging = false; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  userZoom = clamp(userZoom * Math.exp(-e.deltaY * 0.0012), 0.66, 1.45);
  applyZoom();
  lastUserAt = performance.now();
}, { passive: false });

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (grabbed >= 0) releaseGrab();
  } else if (e.key === 'f' || e.key === 'F') {
    setMode('aggregate');
  } else if (e.key === 'o' || e.key === 'O') {
    setMode('disperse');
  } else if (e.key === ' ') {
    e.preventDefault();
    setMode(mode === 'disperse' ? 'aggregate' : 'disperse');
  }
});

/* ════════════════════════════════════════════════════════════════════
   Gesture recognition (MediaPipe HandLandmarker, lazy-loaded)
   ════════════════════════════════════════════════════════════════════ */
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

async function ensureHandLandmarker() {
  if (handLandmarker) return handLandmarker;
  const mod = await import('../vendor/mediapipe/vision_bundle.mjs');
  const fileset = await mod.FilesetResolver.forVisionTasks(
    new URL('vendor/mediapipe/wasm', document.baseURI).href.replace(/\/$/, '')
  );
  const makeOpts = (delegate) => ({
    baseOptions: {
      modelAssetPath: new URL('vendor/models/hand_landmarker.task', document.baseURI).href,
      delegate,
    },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.35,
  });
  try {
    handLandmarker = await mod.HandLandmarker.createFromOptions(fileset, makeOpts('GPU'));
  } catch (eGpu) {
    handLandmarker = await mod.HandLandmarker.createFromOptions(fileset, makeOpts('CPU'));
  }
  return handLandmarker;
}

const overlayCtx = camOverlay.getContext('2d');

function drawOverlay(landmarks) {
  const w = camOverlay.width;
  const h = camOverlay.height;
  overlayCtx.clearRect(0, 0, w, h);
  if (!landmarks || !landmarks.length) return;
  overlayCtx.lineWidth = 2;
  for (const lm of landmarks) {
    overlayCtx.strokeStyle = 'rgba(150, 214, 255, 0.82)';
    overlayCtx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      overlayCtx.moveTo(lm[a].x * w, lm[a].y * h);
      overlayCtx.lineTo(lm[b].x * w, lm[b].y * h);
    }
    overlayCtx.stroke();
    for (const p of lm) {
      overlayCtx.beginPath();
      overlayCtx.arc(p.x * w, p.y * h, 3.2, 0, TAU);
      overlayCtx.fillStyle = '#e6f6ff';
      overlayCtx.fill();
    }
  }
}

async function startGesture() {
  if (gestureOn) {
    stopGesture();
    return;
  }
  btnGesture.disabled = true;
  setStatus('正在请求摄像头…');
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
  } catch (err) {
    btnGesture.disabled = false;
    const name = (err && err.name) || '';
    let msg;
    let tip;
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
      msg = '系统没有检测到摄像头：拨开机身侧边摄像头开关（e-shutter），或按 Fn + 相机键（F8/F10）后再试';
      tip = '系统里没有摄像头设备（不是权限问题）';
    } else if (name === 'NotAllowedError' || name === 'SecurityError') {
      msg = '摄像头未授权：点地址栏摄像头图标选“允许”，并用 http://127.0.0.1 打开页面';
      tip = '摄像头权限被拒绝';
    } else if (name === 'NotReadableError' || name === 'AbortError') {
      msg = '摄像头被其他程序占用：关掉相机或会议软件后重试';
      tip = '摄像头被占用';
    } else {
      msg = '无法打开摄像头：' + ((err && err.message) || name || '未知错误');
      tip = '摄像头打开失败';
    }
    console.warn('[camera]', name, err && err.message);
    setStatus(msg, true);
    toast(tip);
    return;
  }
  camStream = stream;
  camVideo.srcObject = stream;
  try { await camVideo.play(); } catch (e) { /* autoplay muted ok */ }
  camInset.hidden = false;
  camRestore.hidden = true;
  camHidden = false;
  camOverlay.width = 320;
  camOverlay.height = 240;

  setStatus('正在加载手势模型…');
  camStatus.textContent = '加载手势模型…';
  try {
    await ensureHandEngine();
  } catch (err) {
    console.error(err);
    setStatus('手势模型加载失败，仍可用鼠标拖动体验');
    camStatus.textContent = '模型加载失败';
    btnGesture.disabled = false;
    btnGesture.classList.add('is-on');
    btnGesture.textContent = '关闭摄像头';
    gestureOn = true;
    return;
  }

  gestureOn = true;
  btnGesture.disabled = false;
  btnGesture.classList.add('is-on');
  btnGesture.textContent = '关闭摄像头';
  camStatus.textContent = '手势识别中';
  setStatus('手势已开启：握拳聚树 · 张掌散开 · 移掌旋转 · 前推放大 / 后拉缩小 · 捏合抓照片', true);
  toast('手势已开启，对着摄像头握拳试试');
  if (workerReady) startFramePump();
}

function stopGesture() {
  gestureOn = false;
  stopFramePump();
  gs.openSince = 0;
  gs.fistSince = 0;
  gs.pinched = false;
  gs.pinchActive = false;
  gs.pinchStart = 0;
  gs.prevOpenPalm = null;
  gs.smooth = null;
  gs.lastHandAt = 0;
  gs.lastLabel = '';
  if (grabBy === 'pinch') releaseGrab();
  if (camStream) {
    for (const t of camStream.getTracks()) t.stop();
    camStream = null;
  }
  camVideo.srcObject = null;
  camInset.hidden = true;
  camRestore.hidden = true;
  camHidden = false;
  btnGesture.classList.remove('is-on');
  btnGesture.textContent = '开启手势';
  setChip('', false, false);
  setStatus('无需摄像头也可用鼠标体验 · 拖动旋转 · 点击照片放大');
  overlayCtx.clearRect(0, 0, camOverlay.width, camOverlay.height);
}

btnGesture.addEventListener('click', startGesture);
camClose.addEventListener('click', stopGesture);
camHide.addEventListener('click', () => {
  camInset.hidden = true;
  camHidden = true;
  camRestore.hidden = false;
});
camRestore.addEventListener('click', () => {
  camInset.hidden = false;
  camHidden = false;
  camRestore.hidden = true;
});

/* ── gesture engine: Web Worker first, main-thread fallback ─────────── */
function ensureHandEngine() {
  if (handEngineReady) return Promise.resolve();
  if (!handEnginePromise) {
    handEnginePromise = (async () => {
      try {
        await initHandWorker();
        workerMode = workerDelegate === 'GPU' ? 'worker-gpu' : 'worker-cpu';
      } catch (wErr) {
        console.warn('[hand] worker unavailable → main-thread fallback:', wErr && wErr.message);
        if (handWorker) { try { handWorker.terminate(); } catch (e) { /* ignore */ } }
        handWorker = null;
        workerReady = false;
        workerMode = 'off';
        await ensureHandLandmarker();
        workerMode = 'main';
      }
      handEngineReady = true;
    })().catch((err) => {
      handEnginePromise = null;
      throw err;
    });
  }
  return handEnginePromise;
}

function initHandWorker() {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = 0;
    const done = (ok, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ok) resolve(val); else reject(val);
    };
    let w;
    try {
      w = new Worker(new URL('./hand-worker.js', import.meta.url), { type: 'module' });
    } catch (err) {
      reject(err);
      return;
    }
    handWorker = w;
    timer = setTimeout(() => {
      try { w.terminate(); } catch (e) { /* ignore */ }
      workerReady = false;
      done(false, new Error('hand-worker timeout'));
    }, 60000);
    w.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === 'ready') {
        workerReady = true;
        workerDelegate = m.delegate || 'CPU';
        done(true, w);
      } else if (m.type === 'result') {
        handleWorkerResult(m);
      } else if (m.type === 'error') {
        console.warn('[hand-worker]', m.message);
        if (!settled) {
          try { w.terminate(); } catch (err) { /* ignore */ }
          handWorker = null;
          workerReady = false;
          done(false, new Error(m.message || 'hand-worker init failed'));
        }
      }
    };
    w.onerror = (err) => {
      console.warn('[hand-worker] runtime error', err && err.message);
      workerReady = false;
      workerBusy = false;
      if (!settled) {
        done(false, new Error((err && err.message) || 'hand-worker error'));
      } else {
        workerMode = 'off';
        handEngineReady = false;
        handEnginePromise = null;
        stopFramePump();
        ensureHandEngine().catch(() => {});
      }
    };
    w.postMessage({ type: 'init' });
  });
}

function startFramePump() {
  if (framePumpOn) return;
  framePumpOn = true;
  const tick = () => {
    if (!framePumpOn || !gestureOn || !workerReady) { framePumpOn = false; return; }
    pumpWorkerFrame();
    if (camVideo.requestVideoFrameCallback) {
      vfcHandle = camVideo.requestVideoFrameCallback(() => tick());
    } else {
      vfcHandle = setTimeout(tick, 30);
    }
  };
  if (camVideo.requestVideoFrameCallback) {
    vfcHandle = camVideo.requestVideoFrameCallback(() => tick());
  } else {
    vfcHandle = setTimeout(tick, 30);
  }
}

function stopFramePump() {
  framePumpOn = false;
  if (vfcHandle) {
    if (camVideo.cancelVideoFrameCallback) {
      try { camVideo.cancelVideoFrameCallback(vfcHandle); } catch (e) { /* ignore */ }
    }
    clearTimeout(vfcHandle);
    vfcHandle = 0;
  }
  workerBusy = false;
}

function pumpWorkerFrame() {
  if (!gestureOn || !workerReady || !handWorker || workerBusy) return;
  if (camVideo.readyState < 2 || !camVideo.videoWidth) return;
  const now = performance.now();
  if (now - handPerf.sentAt < 16) return;
  handPerf.sentAt = now;
  workerBusy = true;
  createImageBitmap(camVideo).then((bmp) => {
    if (!gestureOn || !workerReady || !handWorker) {
      workerBusy = false;
      try { bmp.close(); } catch (e) { /* ignore */ }
      return;
    }
    handWorker.postMessage({ type: 'frame', bitmap: bmp, ts: now }, [bmp]);
  }).catch(() => {
    workerBusy = false;
  });
}

function handleWorkerResult(m) {
  workerBusy = false;
  if (!gestureOn) return;
  const now = performance.now();
  const raw = (m.hands || []).map(flatToLandmarks);
  handPerf.frames++;
  if (handPerf.lastTs) {
    const dt = now - handPerf.lastTs;
    if (dt > 0.5) handPerf.fps = handPerf.fps ? handPerf.fps * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
  }
  handPerf.lastTs = now;
  if (m.ts) handPerf.latencyMs = Math.max(0, now - m.ts);
  if (now - handPerf.uiAt > 500) {
    handPerf.uiAt = now;
    if (gestureOn && camStatus) camStatus.textContent = '手势识别中 · ' + Math.max(1, Math.round(handPerf.fps || 0)) + ' fps';
  }
  processHands(raw, now);
}

function flatToLandmarks(a) {
  const lm = new Array(a.length / 3);
  for (let i = 0; i < lm.length; i++) lm[i] = { x: a[i * 3], y: a[i * 3 + 1], z: a[i * 3 + 2] };
  return lm;
}

/* ── hand analysis ──────────────────────────────────────────────────── */
function smoothHands(raw) {
  if (!gs.smooth || gs.smooth.length !== raw.length) {
    gs.smooth = raw.map((lm) => lm.map((p) => ({ x: p.x, y: p.y, z: p.z || 0 })));
    return gs.smooth;
  }
  const A = 0.62;
  for (let i = 0; i < raw.length; i++) {
    const dst = gs.smooth[i];
    const src = raw[i];
    for (let j = 0; j < src.length; j++) {
      dst[j].x += (src[j].x - dst[j].x) * A;
      dst[j].y += (src[j].y - dst[j].y) * A;
      dst[j].z += ((src[j].z || 0) - dst[j].z) * A;
    }
  }
  return gs.smooth;
}

function analyzeHand(lm) {
  const D = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  const palm = Math.max(0.002, D(0, 9));
  // wrist→middle knuckle, or knuckle span ×1.62 when the palm turns sideways and foreshortens
  const palmSize = Math.max(palm, D(5, 17) * 1.62);
  const angleAt = (a, b, c) => {
    const ux = lm[a].x - lm[b].x;
    const uy = lm[a].y - lm[b].y;
    const vx = lm[c].x - lm[b].x;
    const vy = lm[c].y - lm[b].y;
    const lu = Math.hypot(ux, uy) || 1e-6;
    const lv = Math.hypot(vx, vy) || 1e-6;
    return Math.acos(clamp((ux * vx + uy * vy) / (lu * lv), -1, 1));
  };
  // index / middle / ring / pinky: [mcp, pip, tip]
  const SEGS = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
  const ext = SEGS.map((seg) => {
    const bent = angleAt(seg[0], seg[1], seg[2]);
    const reach = D(seg[2], 0) / Math.max(1e-6, D(seg[1], 0));
    return bent > 2.3 && reach > 1.04;
  });
  const count = ext.reduce((n, v) => n + (v ? 1 : 0), 0);
  const pinchD = D(4, 8) / palm; // thumb tip ↔ index tip, normalised by palm
  const othersUp = ext[1] || ext[2] || ext[3];
  const pinch = pinchD < 0.42 && othersUp;
  const pinchHold = pinchD < 0.56 && othersUp;
  const fist = count === 0 || (count === 1 && !ext[0]);
  const open = count === 4;
  return {
    palm: palmSize,
    palmNorm: { x: lm[9].x, y: lm[9].y },
    // mirrored screen NDC (preview is mirrored)
    pinchNdc: new THREE.Vector2(
      1 - 2 * ((lm[4].x + lm[8].x) / 2),
      1 - 2 * ((lm[4].y + lm[8].y) / 2)
    ),
    pinch,
    pinchHold,
    fist,
    open,
    count,
    pinchD,
  };
}

function processHands(raw, now) {
  drawOverlay(raw);
  if (!raw.length) {
    // tolerate brief detector drop-outs mid-motion before resetting state
    if (gs.lastHandAt && now - gs.lastHandAt < 300) return;
    if (gs.lastLabel !== '未检测到手') {
      gs.lastLabel = '未检测到手';
      setChip('未检测到手 · 请把手掌放进取景框', false, true);
    }
    gs.openSince = 0;
    gs.fistSince = 0;
    gs.pinchStart = 0;
    gs.prevOpenPalm = null;
    gs.smooth = null;
    if (now - gs.palmSeenAt > 700) {
      gs.palmRef = 0;
      gs.palmSize = 0;
      gs.zoomZf = 1;
      zoomRatio = 1;
    }
    if (gs.pinched) {
      gs.pinched = false;
      if (grabBy === 'pinch') releaseGrab();
    }
    return;
  }
  gs.lastHandAt = now;

  const hands = smoothHands(raw).map(analyzeHand);
  if (hands.length) {
    const h0 = hands[0];
    gs.dbg = { count: h0.count, pinchD: Math.round(h0.pinchD * 100) / 100, open: h0.open, fist: h0.fist, pinch: h0.pinch };
  }
  const pinchHand = hands.find((h) => (gs.pinched ? h.pinchHold : h.pinch)) || null;
  const openHand = hands.find((h) => h.open && !h.pinch) || null;
  const fistHand = hands.find((h) => h.fist && !h.pinchHold) || null;

  // 1) pinch → grab & zoom a photo (hysteresis keeps the hold steady)
  if (pinchHand) {
    if (!gs.pinched) {
      gs.pinched = true;
      gs.pinchStart = now;
    }
    if (mode !== 'disperse') setMode('disperse');
    if (now - gs.pinchStart > 28) {
      if (grabbed < 0 || grabBy !== 'pinch') {
        const idx = pickPhotoByNdc(pinchHand.pinchNdc);
        if (idx >= 0) grabPhoto(idx, 'pinch', pinchHand.pinchNdc);
      }
      if (grabbed >= 0 && grabBy === 'pinch') grabNDC.copy(pinchHand.pinchNdc);
    }
    gs.lastLabel = '捏合';
    setChip(grabbed >= 0 ? '捏合 · 抓取并放大照片' : '捏合 · 靠近一张照片抓取', true, true);
  } else if (gs.pinched) {
    gs.pinched = false;
    gs.pinchStart = 0;
    if (grabBy === 'pinch') releaseGrab();
  }

  // 2) open palm → disperse the aurora tree into a nebula + rotate with palm movement
  if (openHand && !pinchHand) {
    if (!gs.openSince) gs.openSince = now;
    if (now - gs.openSince > 40 && mode !== 'disperse') setMode('disperse');
    const p = openHand.palmNorm;
    if (gs.prevOpenPalm) {
      const pdx = p.x - gs.prevOpenPalm.x;
      const pdy = p.y - gs.prevOpenPalm.y;
      // ignore tracking jumps (more than ~1/4 of the frame in one update)
      if (Math.abs(pdx) < 0.22 && Math.abs(pdy) < 0.22) {
        rotTarget.y += pdx * 7.8;
        rotTarget.x = clamp(rotTarget.x + pdy * 5.6, -0.3, 0.36);
        if (Math.abs(pdx) > 0.0015 || Math.abs(pdy) > 0.0015) lastUserAt = now;
      }
    }
    gs.prevOpenPalm = { x: p.x, y: p.y };
    gs.lastLabel = '张开手掌';
    setChip('张开手掌 · 前推放大 / 后拉缩小 · 移掌旋转', false, true);
  } else {
    gs.openSince = 0;
    gs.prevOpenPalm = null;
  }

  // 3) fist → aggregate back into the aurora tree
  if (fistHand && !pinchHand && !openHand) {
    if (!gs.fistSince) gs.fistSince = now;
    if (now - gs.fistSince > 40 && mode !== 'aggregate') setMode('aggregate');
    gs.lastLabel = '握拳';
    setChip('握拳 · 星尘聚合成极光圣诞树', true, true);
  } else {
    gs.fistSince = 0;
  }

  // 4) push / pull → zoom: the palm looks bigger as it gets closer to the camera.
  //    Works with a loosely open hand (fingers need not be fully straight); fists / pinches are ignored.
  const zoomHand = pinchHand ? null : (openHand || hands.find((h) => !h.fist && !h.pinch && !h.pinchHold) || null);
  if (zoomHand) {
    const ps = Math.max(0.01, zoomHand.palm);
    gs.palmSeenAt = now;
    if (!gs.palmRef) {
      // fresh baseline: keep whatever zoom level we already have
      gs.palmRef = ps;
      gs.palmSize = ps;
      gs.zoomZf = 1;
    }
    gs.palmSize += (ps - gs.palmSize) * 0.55; // snappy follow
    const ratio = clamp(gs.palmSize / gs.palmRef, 0.5, 2.0);
    zoomRatio = ratio;
    // small palm-size change → big zoom change (≈ ±9% palm size covers the whole range)
    const zf = clamp(1 + (ratio - 1) * 3.5, 0.62, 1.5);
    gestureZoom = clamp(gestureZoom * (zf / (gs.zoomZf || 1)), 0.55, 1.6);
    gs.zoomZf = zf;
    applyZoom();
    if (!openHand) {
      gs.lastLabel = '手掌前推 / 后拉';
      setChip('手掌前推放大 · 后拉缩小', false, true);
    }
  } else if (now - gs.palmSeenAt > 900) {
    // tolerate short dropouts: only drop the palm baseline after the hand has been away a while
    gs.palmRef = 0;
    gs.palmSize = 0;
    gs.zoomZf = 1;
    zoomRatio = 1;
  }
}

function updateGesture(now) {
  // worker path is event-driven (handleWorkerResult); this only serves the fallback
  if (!gestureOn || workerReady || !handLandmarker || camVideo.readyState < 2) return;
  if (now - lastDetect < 24) return;
  lastDetect = now;
  let res;
  try {
    res = handLandmarker.detectForVideo(camVideo, now);
  } catch (err) {
    return;
  }
  const tEnd = performance.now();
  handPerf.frames++;
  if (handPerf.lastTs) {
    const gap = tEnd - handPerf.lastTs;
    if (gap > 0.5) handPerf.fps = handPerf.fps ? handPerf.fps * 0.9 + (1000 / gap) * 0.1 : 1000 / gap;
  }
  handPerf.lastTs = tEnd;
  handPerf.latencyMs = Math.max(0, tEnd - now);
  processHands(res.landmarks || [], now);
}

/* ════════════════════════════════════════════════════════════════════
   Resize
   ════════════════════════════════════════════════════════════════════ */
function resize() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  composer.setSize(w, h);
  updatePx();
}
window.addEventListener('resize', resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);

/* ════════════════════════════════════════════════════════════════════
   Boot
   ════════════════════════════════════════════════════════════════════ */
async function boot() {
  // fonts are optional: never let a slow / stuck font promise hold the scene hostage
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('400 72px "Great Vibes"'),
        document.fonts.load('500 34px "Cormorant Garamond"'),
        document.fonts.load('italic 500 34px "Cormorant Garamond"'),
      ]),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
  } catch (e) { /* fonts optional */ }
  createPhotos();
  updateModeUI();
  resize();
  requestAnimationFrame((t) => {
    clock.last = t || performance.now();
    animate(clock.last);
  });
}

/* debug / automation hook */
window.__tree = {
  setMode,
  replay,
  snap(v, pa) {
    disperseCur = v;
    disperseTarget = v;
    introDone = true;
    introT = 2.2;
    seq = 6;
    treeUniforms.uBuild.value = 1.02;
    if (v > 0.5) { aggT = 99; dispT = 8; handsArmed = true; }
    else { aggT = 99; dispT = 0; }
    if (pa !== undefined) {
      photoAppear = pa;
      for (const p of photos) {
        p.slot.scaleCur = pa > 0.5 ? p.slot.scale : 0.0001;
        p.slot.opacity = pa;
      }
    }
  },
  cineSeek(a, d) { aggT = a; dispT = d; handsArmed = true; cineHold = true; },
  grab(i) { grabPhoto(i, 'mouse', new THREE.Vector2(0.12, 0.14)); },
  setRot(y) { rotTarget.y = y; rot.y = y; },
  release: releaseGrab,
  // debug: feed synthetic landmarks (array of hands, each 21 points {x,y,z} in 0..1)
  feedHands(raw) { processHands(raw, performance.now()); },
  get cine() {
    return {
      aggT, dispT, handsArmed,
      comet: cometPts.visible,
      heart: heartGroup.visible,
      heartDraw: heartMat.uniforms.uDraw.value,
      heartBurst: heartMat.uniforms.uBurst.value,
      hands: handLeft.visible,
      handForm: handLeftMat.uniforms.uForm.value,
      handAlpha: handLeftMat.uniforms.uAlpha.value,
      rings: handRings.visible,
      dots: dotsPts.visible,
      dotsReveal: dotsMat.uniforms.uReveal.value,
      dotsAlpha: dotsMat.uniforms.uAlpha.value,
      dotsCount: dotsPts.geometry.attributes.position.count,
    };
  },
  get hand() {
    return {
      mode: workerMode,
      ready: workerReady || !!handLandmarker,
      delegate: workerDelegate,
      fps: Math.round(handPerf.fps * 10) / 10,
      frames: handPerf.frames,
      latencyMs: Math.round(handPerf.latencyMs),
      label: gs.lastLabel,
      dbg: gs.dbg || null,
    };
  },
  get state() {
    return {
      mode,
      disperseCur,
      disperseTarget,
      solid: 1 - smoothstep(0.03, 0.42, clamp(disperseCur, 0, 1.15)),
      seq,
      introDone,
      photoAppear,
      grabbed,
      photosVisible: photos.filter((p) => p.mesh.visible).length,
      rotY: rot.y,
      rotX: rot.x,
      camDist,
      camDistTarget,
      autoSpin,
      zoomRatio,
      gestureZoom,
      userZoom,
      snowLevel: snow.level,
      gestureOn,
      hand: {
        mode: workerMode,
        ready: workerReady || !!handLandmarker,
        fps: Math.round(handPerf.fps * 10) / 10,
        frames: handPerf.frames,
        latencyMs: Math.round(handPerf.latencyMs),
        label: gs.lastLabel,
      },
    };
  },
};

boot();
