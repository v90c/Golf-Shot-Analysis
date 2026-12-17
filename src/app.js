import { analyseSwing, SwingError } from './analysis.js?v=5';
import { extractTrace, getLandmarker, seek } from './pose.js?v=5';
import { drawKeyFrame } from './render.js?v=5';
import { headRows, tempoRows } from './format.js?v=5';

const $ = (id) => document.getElementById(id);
const video = $('video');
let currentUrl = null, lastTrace = null;

// Start fetching the model straight away; the video itself never goes anywhere.
getLandmarker().catch(() => {});

$('file').addEventListener('change', (e) => e.target.files[0] && run(e.target.files[0]));
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault(); drop.classList.remove('over');
  const f = e.dataTransfer.files[0]; if (f) run(f);
});
$('again').addEventListener('click', () => {
  $('results').hidden = true; $('input').hidden = false; $('file').value = '';
  window.scrollTo(0, 0);
});
$('download').addEventListener('click', () => lastTrace && saveTrace(lastTrace));

// On iPhone this opens the share sheet (Save to Files, AirDrop, Mail); elsewhere a download.
async function saveTrace(trace) {
  const blob = new Blob([JSON.stringify(trace)], { type: 'application/json' });
  const file = new File([blob], `${trace.name}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function show(section) {
  for (const id of ['progress', 'error', 'results']) $(id).hidden = id !== section;
}

async function loadVideo(file) {
  if (currentUrl) URL.revokeObjectURL(currentUrl);
  currentUrl = URL.createObjectURL(file); // local blob URL: stays in this tab
  video.src = currentUrl;
  await new Promise((res, rej) => {
    video.onloadeddata = res;
    video.onerror = () => rej(new Error('This browser cannot play that video file. (iPhone HEVC videos may need Safari, or export as "Most Compatible".)'));
  });
}

async function run(file) {
  const heightCm = parseFloat($('height').value) || null;
  $('input').hidden = true; show('progress'); lastTrace = null;
  $('bar').value = 0; $('status').textContent = 'Loading pose model…';
  try {
    await loadVideo(file);
    const name = file.name.replace(/\.[^.]+$/, '');
    const t0 = performance.now();
    const { trace, stats } = await extractTrace(video, {
      file, name,
      onProgress: (p) => { $('bar').value = p; },
      onStatus: (s) => { $('status').textContent = s; },
    });
    lastTrace = trace;
    stats.seconds = (performance.now() - t0) / 1000;
    $('status').textContent = 'Measuring…';
    const result = analyseSwing(trace, { heightCm });
    await renderResults(result, trace, stats);
    show('results');
  } catch (e) {
    console.error(e);
    const el = $('error');
    el.innerHTML = '';
    const h = document.createElement('strong');
    h.textContent = e instanceof SwingError ? 'Can\'t measure this swing' : 'Something went wrong';
    const p = document.createElement('p'); p.textContent = e.message;
    const b = document.createElement('button'); b.textContent = 'Try another video';
    b.onclick = () => { el.hidden = true; $('input').hidden = false; $('file').value = ''; };
    el.append(h, p, b);
    if (lastTrace) {
      // Help us fix it: landmarks only, never the video, and only if the user chooses to send it.
      const d = document.createElement('details');
      const sm = document.createElement('summary'); sm.textContent = 'Details for the developer';
      const pre = document.createElement('pre'); pre.style.whiteSpace = 'pre-wrap'; pre.style.fontSize = '12px';
      pre.textContent = JSON.stringify({ code: e.code, ...(e.diagnostics || {}) }, null, 1);
      const s = document.createElement('button'); s.textContent = 'Save trace (landmarks only, no video)';
      s.onclick = () => saveTrace(lastTrace);
      d.append(sm, pre, s); el.append(d);
    }
    show('error');
  }
}

function metricCard({ title, value, cm, detail, why }) {
  const d = document.createElement('div'); d.className = 'metric';
  const h = document.createElement('h3'); h.textContent = title;
  const v = document.createElement('div'); v.className = 'value'; v.textContent = value;
  d.append(h, v);
  const subText = [cm, detail].filter(Boolean).join(' · ');
  if (subText) { const s = document.createElement('div'); s.className = 'sub'; s.textContent = subText; d.append(s); }
  const w = document.createElement('p'); w.className = 'why'; w.textContent = why; d.append(w);
  return d;
}

async function renderResults(r, trace, stats) {
  const banners = $('banners'); banners.innerHTML = '';
  const banner = (text) => { const b = document.createElement('div'); b.className = 'banner'; b.textContent = text; banners.append(b); };
  if (r.flags.slowMo) {
    banner('Slow-motion video detected (the downswing takes longer than any real swing). Seconds shown are slowed and not real time. The ratios are still valid.');
  }
  if (stats.droppedFraction > 0.03) {
    banner(`About ${Math.round(stats.droppedFraction * 100)}% of frames were skipped while tracking. Timings are still taken from real timestamps, but may be a frame or two out.`);
  }
  if (stats.delegate === 'CPU') banner('GPU unavailable: tracking ran on the CPU.');
  if (r.flags.viewAmbiguous) banner('Camera angle is between face-on and down-the-line. For the most accurate numbers, film square-on to your chest or straight down the target line.');

  const head = $('head'); head.innerHTML = '';
  for (const row of headRows(r)) head.append(metricCard(row));
  $('cmnote').hidden = !r.flags.heightCmUsed;
  const tempo = $('tempo'); tempo.innerHTML = '';
  for (const row of tempoRows(r)) tempo.append(metricCard(row));

  const frames = $('frames'); frames.innerHTML = '';
  const keys = [
    ['address', r.phases.takeaway, 'Address'],
    ['top', r.phases.top, 'Top'],
    ['lowest', r.phases.lowest, 'Lowest (downswing)'],
    ['impact', r.phases.impact, 'Impact'],
  ];
  for (const [which, ph, caption] of keys) {
    await seek(video, ph.t + 0.001);
    const c = document.createElement('canvas');
    drawKeyFrame(c, video, r, which, trace.frames[ph.index]?.lm, caption);
    frames.append(c);
  }

  const t = (x) => `${x.toFixed(3)} s`;
  $('details').innerHTML = '';
  const lines = [
    `Takeaway ${t(r.phases.takeaway.t)}, top ${t(r.phases.top.t)}, hover ${t(r.phases.hoverStart.t)}–${t(r.phases.hoverEnd.t)}, impact ${t(r.phases.impact.t)}`,
    `View: ${r.flags.view}` + (r.flags.view === 'face-on'
      ? ` · target to frame ${r.flags.targetSign > 0 ? 'right' : 'left'} (from the hands through impact; works for left- and right-handers and mirrored video)` : ''),
    `Peak hand speed ${r.debug.peakSpeedSpansPerS.toFixed(1)} body-spans/s · ${r.debug.frameCount} frames tracked in ${stats.seconds.toFixed(1)} s · ${stats.delegate} · ${stats.method === 'decode' ? 'direct decode' : `${stats.playbackRate}× playback`}`,
    'Only address-to-impact is measured; pose tracking is unreliable in the follow-through.',
  ];
  for (const l of lines) { const p = document.createElement('p'); p.textContent = l; $('details').append(p); }
}
