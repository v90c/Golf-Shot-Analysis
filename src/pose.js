// Browser-only: run MediaPipe Pose over every frame of a <video>, entirely on-device.
// Only the model and wasm are downloaded; the video is never sent anywhere.

const MP_VERSION = '1.4.0';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

import { demux, decodeAll } from './decode.js?v=11';

let landmarkerP = null;
let lastTs = 0; // VIDEO mode needs strictly increasing timestamps across every call
export let delegateUsed = null;

export function getLandmarker() {
  if (!landmarkerP) {
    landmarkerP = (async () => {
      const { FilesetResolver, PoseLandmarker } = await import(`${CDN}/vision_bundle.mjs`);
      const fileset = await FilesetResolver.forVisionTasks(`${CDN}/wasm`);
      const make = (delegate) => PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL, delegate },
        runningMode: 'VIDEO', numPoses: 1,
      });
      try { const l = await make('GPU'); delegateUsed = 'GPU'; return l; } catch (e) {
        console.warn('GPU delegate unavailable, falling back to CPU (slow):', e);
        const l = await make('CPU'); delegateUsed = 'CPU'; return l;
      }
    })();
    landmarkerP.catch(() => { landmarkerP = null; });
  }
  return landmarkerP;
}

// Throw the model away (e.g. its GPU context was lost while the app was in the background);
// the next getLandmarker() builds a fresh one.
export function resetLandmarker() {
  const old = landmarkerP;
  landmarkerP = null;
  old?.then((l) => { try { l.close(); } catch { /* already gone */ } }, () => {});
}

export function seek(video, t) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; resolve(); } };
    const done = () => {
      // Wait for the sought frame to be presented; some browsers skip rVFC while paused.
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(finish);
      setTimeout(finish, 250);
    };
    video.addEventListener('seeked', done, { once: true });
    video.currentTime = t;
  });
}

const r5 = (x) => Math.round(x * 1e5) / 1e5;
const r3 = (x) => Math.round(x * 1e3) / 1e3;

// Steps frame by frame: pause as each frame is presented, run the model, resume.
// Missed frames are counted from metadata.presentedFrames, which also catches even,
// regular skipping that timestamp gaps alone cannot reveal.
function onePass(video, lmk, rate, onProgress) {
  return new Promise((resolve, reject) => {
    const frames = [];
    let lastT = -1, lastPresented = null, missed = 0, finished = false;
    const finish = () => {
      if (finished) return;
      finished = true; video.pause();
      resolve({ frames, dropped: missed / Math.max(1, frames.length + missed) });
    };
    const onFrame = (_now, meta) => {
      if (finished) return;
      video.pause();
      const t = meta.mediaTime;
      if (t > lastT) {
        if (lastPresented != null) missed += Math.max(0, meta.presentedFrames - lastPresented - 1);
        lastPresented = meta.presentedFrames;
        frames.push({ t, lm: detect(lmk, video) });
        lastT = t;
        onProgress?.(Math.min(1, t / video.duration));
      }
      if (video.ended || video.currentTime >= video.duration) { finish(); return; }
      video.requestVideoFrameCallback(onFrame);
      video.play().catch((e) => { if (!document.hidden) reject(e); }); // hidden: onVis resumes
    };
    // iPhone pauses the video when the page is hidden; carry on when it comes back.
    const onVis = () => { if (!document.hidden && !finished) { video.requestVideoFrameCallback(onFrame); video.play().catch(() => {}); } };
    document.addEventListener('visibilitychange', onVis);
    video.addEventListener('ended', () => { document.removeEventListener('visibilitychange', onVis); setTimeout(finish, 50); }, { once: true });
    video.requestVideoFrameCallback(onFrame);
    video.playbackRate = rate;
    video.play().catch(reject);
  });
}

const waitIfHidden = () => (document.hidden
  ? new Promise((r) => {
    const h = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', h); r(); } };
    document.addEventListener('visibilitychange', h);
  })
  : null);

// Keep the screen on while analysing (the lock drops when the page is hidden; re-take it).
async function keepAwake() {
  let lock = null, on = true;
  const take = async () => { try { if (on && !document.hidden && navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed */ } };
  const onVis = () => { if (!document.hidden) take(); };
  document.addEventListener('visibilitychange', onVis);
  await take();
  return { release() { on = false; document.removeEventListener('visibilitychange', onVis); if (lock) lock.release().catch(() => {}); } };
}

function detect(lmk, image) {
  const ts = Math.max(lastTs + 1, Math.round(performance.now()));
  lastTs = ts;
  const res = lmk.detectForVideo(image, ts);
  const p = res.landmarks && res.landmarks[0];
  return p ? p.map((q) => [r5(q.x), r5(q.y), r3(q.visibility ?? 1)]) : null;
}

// Returns a trace: { name, width, height, frames: [{t, lm}] } plus extraction stats.
// Fast path: decode the file's frames directly (WebCodecs). Fallback: play the video slowed
// down and step frame by frame; if frames were skipped, retry slower.
// Full resolution: scaling frames to 960 px shifted tempo by 0.3 and impact height by 1.3 cm
// on a real clip, so accuracy wins over the small speed gain.
export const MAX_SIDE = Infinity;
export async function extractTrace(video, { file, name = 'clip', onProgress, onStatus, maxSide = MAX_SIDE } = {}) {
  let lmk = await getLandmarker();
  // If the model fails (iPhone can drop its GPU context when you switch apps), rebuild it
  // and retry the same frame.
  const detectSafe = async (image) => {
    try { return detect(lmk, image); } catch (e) {
      console.warn('pose model failed, rebuilding', e);
      resetLandmarker(); lmk = await getLandmarker();
      return detect(lmk, image);
    }
  };
  const awake = await keepAwake();
  try {
    if (file) {
      try {
        onStatus?.('Analysing');
        const d = await demux(file);
        const frames = [];
        await decodeAll(d, async (canvas, t) => {
          frames.push({ t, lm: await detectSafe(canvas) });
          onProgress?.(Math.min(1, t / d.duration));
        }, { waitIfHidden, maxSide });
        if (frames.length >= 10) {
          return {
            trace: { version: 1, name, width: d.width, height: d.height, frames },
            stats: { droppedFraction: 0, playbackRate: null, method: 'decode', delegate: delegateUsed },
          };
        }
      } catch (e) {
        console.warn('Direct decoding unavailable, using playback:', e.message);
      }
    }
    if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) {
      throw new Error('This browser cannot step through video frames. Use a recent Safari or Chrome.');
    }
    video.muted = true;
    let best = null;
    for (const rate of [0.5, 0.25, 0.1]) {
      onStatus?.(rate === 0.5 ? 'Analysing' : 'Analysing (slower pass for accuracy)');
      await seek(video, 0);
      const { frames, dropped } = await onePass(video, lmk, rate, onProgress);
      if (!best || dropped < best.dropped) best = { frames, dropped, rate };
      if (dropped < 0.03) break;
    }
    return {
      trace: { version: 1, name, width: video.videoWidth, height: video.videoHeight, frames: best.frames },
      stats: { droppedFraction: best.dropped, playbackRate: best.rate, method: 'playback', delegate: delegateUsed },
    };
  } finally {
    awake.release();
  }
}
