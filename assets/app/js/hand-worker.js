// Off-thread MediaPipe HandLandmarker for the Christmas tree page.
// Rendering stays at full speed on the main thread while frames are inferred here.
import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

let landmarker = null;
let delegateUsed = 'CPU';

async function create(delegate) {
  const wasmDir = new URL('../vendor/mediapipe/wasm', import.meta.url).href.replace(/\/$/, '');
  // module workers have no importScripts: use the ES-module wasm loader, which
  // registers globalThis.ModuleFactory when imported.
  const fileset = await FilesetResolver.forVisionTasks(wasmDir, true);
  await import(/* @vite-ignore */ fileset.wasmLoaderPath);
  return HandLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath: new URL('../vendor/models/hand_landmarker.task', import.meta.url).href,
      delegate,
    },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.4,
    minHandPresenceConfidence: 0.4,
    minTrackingConfidence: 0.35,
  });
}

function withTimeout(p, ms, tag) {
  let timer;
  return Promise.race([
    p,
    new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(tag + ' timed out')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

async function init() {
  try {
    console.log('[hand-worker] creating landmarker (GPU)…');
    landmarker = await withTimeout(create('GPU'), 12000, 'GPU delegate');
    delegateUsed = 'GPU';
  } catch (eGpu) {
    console.warn('[hand-worker] GPU init failed:', eGpu && eGpu.message);
    try {
      console.log('[hand-worker] creating landmarker (CPU)…');
      landmarker = await withTimeout(create('CPU'), 25000, 'CPU delegate');
      delegateUsed = 'CPU';
    } catch (eCpu) {
      self.postMessage({ type: 'error', message: 'init failed: ' + ((eCpu && eCpu.message) || String(eCpu)) });
      return;
    }
  }
  console.log('[hand-worker] ready, delegate =', delegateUsed);
  self.postMessage({ type: 'ready', delegate: delegateUsed });
}

self.onmessage = (e) => {
  const m = e.data || {};
  if (m.type === 'init') {
    init();
    return;
  }
  if (m.type === 'frame') {
    const bmp = m.bitmap;
    if (!landmarker) {
      try { bmp.close(); } catch (err) { /* ignore */ }
      self.postMessage({ type: 'result', ts: m.ts, hands: [] });
      return;
    }
    let res;
    try {
      res = landmarker.detectForVideo(bmp, m.ts);
    } catch (err) {
      try { bmp.close(); } catch (e2) { /* ignore */ }
      self.postMessage({ type: 'error', message: 'detect: ' + ((err && err.message) || String(err)) });
      return;
    }
    try { bmp.close(); } catch (err) { /* ignore */ }
    const lms = res.landmarks || [];
    const hands = lms.map((lm) => {
      const a = new Float32Array(lm.length * 3);
      for (let i = 0; i < lm.length; i++) {
        a[i * 3] = lm[i].x;
        a[i * 3 + 1] = lm[i].y;
        a[i * 3 + 2] = lm[i].z || 0;
      }
      return a;
    });
    self.postMessage({ type: 'result', ts: m.ts, hands }, hands.map((h) => h.buffer));
  }
};
