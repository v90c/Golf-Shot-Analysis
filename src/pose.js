// Browser-only: run MediaPipe Pose over every frame of a <video>, entirely on-device.
// Only the model and wasm are downloaded; the video is never sent anywhere.

const MP_VERSION = '1.4.0';
const CDN = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MP_VERSION}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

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
        const ts = Math.max(lastTs + 1, Math.round(performance.now()));
        lastTs = ts;
        const res = lmk.detectForVideo(video, ts);
        const p = res.landmarks && res.landmarks[0];
        frames.push({ t, lm: p ? p.map((q) => [r5(q.x), r5(q.y), r3(q.visibility ?? 1)]) : null });
        lastT = t;
        onProgress?.(Math.min(1, t / video.duration));
      }
      if (video.ended || video.currentTime >= video.duration) { finish(); return; }
      video.requestVideoFrameCallback(onFrame);
      video.play().catch(reject);
    };
    video.addEventListener('ended', () => setTimeout(finish, 50), { once: true });
    video.requestVideoFrameCallback(onFrame);
    video.playbackRate = rate;
    video.play().catch(reject);
  });
}

// Returns a trace: { name, width, height, frames: [{t, lm}] } plus extraction stats.
// Plays slowed down; if frames were skipped, retries slower.
export async function extractTrace(video, { name = 'clip', onProgress, onStatus } = {}) {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype)) {
    throw new Error('This browser cannot step through video frames. Use a recent Chrome, Edge or Safari.');
  }
  const lmk = await getLandmarker();
  video.muted = true;
  let best = null;
  for (const rate of [0.5, 0.25, 0.1]) {
    onStatus?.(`Tracking body (${rate}x speed)`);
    await seek(video, 0);
    const { frames, dropped } = await onePass(video, lmk, rate, onProgress);
    if (!best || dropped < best.dropped) best = { frames, dropped, rate };
    if (dropped < 0.03) break;
  }
  return {
    trace: { version: 1, name, width: video.videoWidth, height: video.videoHeight, frames: best.frames },
    stats: { droppedFraction: best.dropped, playbackRate: best.rate, delegate: delegateUsed },
  };
}
