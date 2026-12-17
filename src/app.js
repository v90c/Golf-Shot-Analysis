import { analyseSwing, SwingError } from './analysis.js?v=11';
import { extractTrace, getLandmarker, resetLandmarker, seek } from './pose.js?v=11';
import { drawKeyFrame, canvasToImg } from './render.js?v=11';
import { headRows, tempoRows } from './format.js?v=11';
import { orderFiles, summarise, tempoVerdict, pauseVerdict } from './session.js?v=11';
import { dotLineChart, barChart, timeLineChart } from './charts.js?v=11';
import { scorecard, recommendations, story, sessionInsights, strengths, explainHeadChart, explainTempoChart, explainRiseChart } from './coach.js?v=11';

const $ = (id) => document.getElementById(id);
const video = $('video');
const VIEWS = ['start', 'working', 'session', 'detail', 'error'];
let swings = [];
let heightCm = null;

// Start fetching the model straight away; videos themselves never go anywhere.
getLandmarker().catch(() => {});

$('file').addEventListener('change', (e) => { if (e.target.files.length) runAll([...e.target.files]); });
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-action="restart"]')) restart();
});
$('back').addEventListener('click', () => (swings.length > 1 ? show('session') : restart()));

function show(view) {
  for (const v of VIEWS) $(v).hidden = v !== view;
  window.scrollTo(0, 0);
}
function restart() {
  for (const s of swings) for (const img of [s.thumb, ...(s.frames || [])]) if (img) URL.revokeObjectURL(img.src);
  swings = []; $('file').value = '';
  show('start');
}
const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const fmtSigned = (v, d = 1) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`;
const riseLabel = (r) => (r.measures.rise.cm != null ? `${fmtSigned(r.measures.rise.cm)} cm` : `${fmtSigned(r.measures.rise.pctHeight)}% of height`);

async function loadVideo(file) {
  if (video.src) URL.revokeObjectURL(video.src);
  video.src = URL.createObjectURL(file); // local blob URL: stays in this tab
  await new Promise((res, rej) => {
    video.onloadeddata = res;
    video.onerror = () => rej(new Error('This browser can\'t open that video file.'));
  });
}

// ---------- analyse every clip, one after another ----------
async function runAll(files) {
  heightCm = parseFloat($('height').value) || null;
  files = orderFiles(files);
  swings = [];
  const n = files.length;
  $('workList').innerHTML = '';
  show('working');
  for (const [i, file] of files.entries()) {
    const sw = { n: i + 1, name: file.name.replace(/\.[^.]+$/, '') };
    swings.push(sw);
    $('workTitle').textContent = n > 1 ? `Analysing swing ${i + 1} of ${n}` : 'Analysing your swing';
    $('workSub').textContent = sw.name;
    const li = node('li'); li.append(node('span', '', `Swing ${sw.n} · ${sw.name}`), node('span', 'muted', '…'));
    $('workList').append(li);
    try {
      await analyseOne(sw, file, i, n);
      li.lastChild.textContent = '✓'; li.lastChild.className = 'ok';
    } catch (e) {
      console.error(e);
      sw.error = e;
      li.lastChild.textContent = '✕ couldn\'t measure'; li.lastChild.className = 'no';
    }
  }
  $('bar').value = 1;
  document.title = 'SwingCheck';
  if (n === 1) { if (swings[0].result) showDetail(swings[0]); else showError(swings[0]); }
  else showSession();
}

// One clip. Leaving the page pauses everything (phones stop web pages in the background) and
// it carries on when you return. If the clip still fails after you were away, the phone may
// have thrown away the pose model's GPU memory: rebuild it and run this clip again.
async function analyseOne(sw, file, i, n) {
  for (let attempt = 0; ; attempt++) {
    let wasHidden = false;
    const onVis = () => {
      if (document.hidden) wasHidden = true;
      else $('workSub').textContent = `${sw.name} · Welcome back, carrying on`;
    };
    document.addEventListener('visibilitychange', onVis);
    try {
      await loadVideo(file);
      const t0 = performance.now();
      const { trace, stats } = await extractTrace(video, {
        file, name: sw.name,
        onProgress: (p) => {
          $('bar').value = (i + p) / n;
          document.title = `${Math.round(((i + p) / n) * 100)}% · SwingCheck`;
        },
        onStatus: (st) => { if (!document.hidden) $('workSub').textContent = `${sw.name} · ${st}`; },
      });
      stats.seconds = (performance.now() - t0) / 1000;
      sw.trace = trace; sw.stats = stats;
      sw.result = analyseSwing(trace, { heightCm });
      await renderImages(sw);
      return;
    } catch (e) {
      if (!wasHidden || attempt >= 2) throw e;
      console.warn('failed after the page was hidden; retrying this clip', e);
      resetLandmarker();
      $('workSub').textContent = `${sw.name} · Starting this swing again (your phone paused it)`;
    } finally {
      document.removeEventListener('visibilitychange', onVis);
    }
  }
}

async function renderImages(sw) {
  const r = sw.result, c = document.createElement('canvas');
  const shot = async (which, phase, opts, alt) => {
    await seek(video, phase.t + 0.001);
    drawKeyFrame(c, video, r, which, opts);
    return canvasToImg(c, alt);
  };
  sw.thumb = await shot('highest', r.phases.highest, { compact: true, caption: `Swing ${sw.n}  TOP`, footer: `head ${riseLabel(r)}` }, `Swing ${sw.n} at the top`);
  sw.frames = [];
  for (const [which, ph, cap] of [['address', r.phases.takeaway, 'Address'], ['highest', r.phases.highest, 'Top'],
    ['lowest', r.phases.lowest, 'Lowest in downswing'], ['impact', r.phases.impact, 'Impact']]) {
    sw.frames.push(await shot(which, ph, { caption: cap, inset: true }, cap));
  }
}

// ---------- session ----------
function showSession() {
  const S = summarise(swings);
  const ok = swings.filter((s) => s.result);
  $('sessTitle').textContent = `${S.total} swings`;
  $('tempoTitle').textContent = `Backswing : downswing: ${ok.length} swing${ok.length === 1 ? '' : 's'} in the order you hit them`;
  $('sessSub').textContent = S.failed ? `${S.measured} measured · ${S.failed} couldn't be measured (see the list below)` : 'All measured';
  const banners = $('sessBanners'); banners.innerHTML = '';
  if (S.slowMo) banners.append(node('div', 'banner', 'Some clips are slow motion: their seconds are slowed, but ratios are still valid.'));

  renderFocus();

  const tiles = $('tiles'); tiles.innerHTML = '';
  const HINT = {
    Tempo: 'Backswing time ÷ downswing time. Aim for 3 : 1.',
    'Pause at top': 'Time stopped at the top ÷ downswing time. Under 1.4× is smooth.',
    'Head rise': 'How far your head went up from address to the top. Closer to 0 is better.',
    'Drop into downswing': 'How far your head dipped from the top to its lowest point as you started down.',
  };
  const tile = (lbl, num, rng, verdict) => {
    const t = node('div', 'tile'); t.append(node('div', 'lbl', lbl), node('div', 'num', num));
    if (rng) t.append(node('div', 'rng', rng));
    if (verdict) t.append(chip(verdict));
    if (HINT[lbl]) t.append(node('div', 'hint', HINT[lbl]));
    tiles.append(t);
  };
  const cmMode = heightCm != null;
  if (S.tempo) tile('Tempo', `${S.tempo.mean.toFixed(1)} : 1`, `range ${S.tempo.min.toFixed(1)}–${S.tempo.max.toFixed(1)}`, S.tempoVerdict);
  if (S.pause) tile('Pause at top', `${S.pause.mean.toFixed(1)}×`, S.stops ? `${S.stops} of ${S.measured} were stops` : 'no stops', S.stops ? { level: 'warn', text: 'Some stops' } : { level: 'good', text: 'Smooth' });
  const dist = (st, stCm) => (cmMode && stCm ? [`${fmtSigned(stCm.mean)} cm`, `range ${fmtSigned(stCm.min)} to ${fmtSigned(stCm.max)} cm`]
    : st ? [`${fmtSigned(st.mean)}%`, `of height · range ${fmtSigned(st.min)} to ${fmtSigned(st.max)}`] : null);
  const rise = dist(S.rise, S.riseCm); if (rise) tile('Head rise', ...rise);
  const mag = (st, stCm) => (cmMode && stCm ? [`${stCm.mean.toFixed(1)} cm`, `range ${stCm.min.toFixed(1)}–${stCm.max.toFixed(1)} cm`]
    : st ? [`${st.mean.toFixed(1)}%`, `of height · range ${st.min.toFixed(1)}–${st.max.toFixed(1)}`] : null);
  const drop = mag(S.squat, S.squatCm); if (drop) tile('Drop into downswing', ...drop);

  const pts = swings.map((s) => ({ label: String(s.n), value: s.result ? s.result.timing.tempo : null, sw: s }));
  dotLineChart($('tempoChart'), {
    points: pts.map((p) => ({ ...p, tip: `Swing ${p.sw.n} · ${p.value != null ? `${p.value.toFixed(1)} : 1` : 'not measured'}` })),
    refs: [{ value: 3, name: 'Target (~3 : 1)', color: 'target' }, ...(S.tempo && ok.length > 1 ? [{ value: S.tempo.mean, name: `Your average (${S.tempo.mean.toFixed(1)})`, color: 'avg' }] : [])],
    yMax: Math.max(3.5, ...(S.tempo ? [Math.ceil(S.tempo.max * 2) / 2] : [])), fmtTick: (v) => v.toFixed(1),
    yTitle: 'backswing ÷ downswing', seriesName: 'Your ratio',
    ariaLabel: 'Backswing to downswing ratio per swing',
  });
  const riseVal = (r) => (cmMode ? r.measures.rise.cm : r.measures.rise.pctHeight);
  const riseAvg = cmMode ? S.riseCm?.mean : S.rise?.mean;
  $('riseNote').textContent = cmMode ? 'Centimetres, approximate. Above zero = head went up.' : '% of your height. Above zero = head went up. Add your height for centimetres.';
  barChart($('riseChart'), {
    points: swings.map((s) => ({ label: String(s.n), value: s.result ? riseVal(s.result) : null,
      tip: s.result ? `Swing ${s.n} · head ${riseLabel(s.result)}` : `Swing ${s.n} · not measured` })),
    refs: riseAvg != null && ok.length > 1 ? [{ value: riseAvg, name: `Your average (${fmtSigned(riseAvg)}${cmMode ? ' cm' : '%'})`, color: 'avg' }] : [],
    fmtTick: (v) => (Math.abs(v) < 1e-9 ? '0' : v.toFixed(Math.abs(v) < 1 ? 1 : 0)),
    yTitle: cmMode ? 'head rise, cm' : 'head rise, % height', seriesName: 'Head rise',
    ariaLabel: 'Head rise per swing',
  });

  explainBox('tempoExplain', explainTempoChart(swings));
  explainBox('riseExplain', explainRiseChart(swings, heightCm));
  explainBox('topExplain', [
    'Every swing at the top of the backswing, side by side. Tap one to see that swing in full.',
    'Red line: your head height at address. Head above the line = you stood up going back.',
    'Blue line: your head position at address. The number underneath is how far your head rose.',
  ], 'How to read these pictures');

  const grid = $('topGrid'); grid.innerHTML = '';
  for (const s of ok) {
    const b = node('button'); b.append(s.thumb); b.addEventListener('click', () => showDetail(s)); grid.append(b);
  }

  const list = $('swingList'); list.innerHTML = '';
  for (const s of swings) {
    const row = node('button', 'row');
    if (s.thumb) { const im = new Image(); im.src = s.thumb.src; im.alt = ''; row.append(im); } else row.append(node('div', 'ph'));
    const main = node('div', 'main'); main.append(node('div', 'name', `Swing ${s.n} · ${s.name}`));
    if (s.result) {
      const r = s.result;
      main.append(node('div', 'vals', `Tempo ${r.timing.tempo?.toFixed(1)} : 1 · head ${riseLabel(r)} · ${r.flags.view}`));
      row.addEventListener('click', () => showDetail(s));
    } else {
      main.append(node('div', 'fail', SHORT[s.error?.code] || 'Couldn\'t measure: tap for why'));
      row.addEventListener('click', () => showError(s, true));
    }
    row.append(main, node('span', 'chev', '›'));
    list.append(row);
  }
  show('session');
}

function renderFocus() {
  const box = $('sessFocus'); box.innerHTML = '';
  const I = sessionInsights(swings, heightCm);
  if (!I) { $('sessGood').innerHTML = ''; return; }
  goodCard($('sessGood'), I.strengths.map((x) => (x.of > 1 ? `${x.text} (${x.count} of ${x.of} swings)` : x.text)));
  if (I.focus) {
    box.append(node('h3', 'sect', 'Your focus for this session'));
    box.append(recCard(I.focus, { lead: true, count: `Seen in ${I.focus.count} of ${I.focus.of} swings` }));
  } else {
    const d = node('div', 'card rec good lead');
    d.append(node('h4', '', 'Nothing stands out'), node('p', '', 'Every measured swing is in the good range on everything we measure.'));
    box.append(d);
  }
  const d = node('div', 'card');
  if (I.patterns.length > 1) {
    d.append(node('h3', '', 'Patterns'));
    const ul = node('ul', 'patterns');
    for (const p of I.patterns) ul.append(node('li', '', p.text));
    d.append(ul);
  }
  if (I.best && swings.filter((s) => s.result).length > 1) {
    const sw = swings.find((s) => s.n === I.best.n);
    const b = node('button', 'linkbtn', `Best swing: Swing ${sw.n}${I.best.flags ? '' : ' (nothing flagged)'} ›`);
    b.onclick = () => showDetail(sw);
    d.append(b);
  }
  if (d.childNodes.length) box.append(d);
}

const SHORT = {
  NO_SWING: 'No full swing found: tap for why', NO_IMPACT: 'Impact not found: tap for why',
  FEET_OUT_OF_FRAME: 'Feet out of frame', TRACKING_LOST: 'Lost track of the body', NO_POSE: 'No golfer found',
  TOO_SHORT: 'Clip too short',
};

function chip(v) {
  const c = node('span', `chip ${v.level}`);
  c.textContent = `${v.level === 'good' ? '✓' : '!'} ${v.text}`;
  return c;
}

// ---------- one swing ----------
function metricCard({ title, value, cm, detail, why }) {
  const d = node('div', 'metric');
  d.append(node('h4', '', title), node('div', 'value', value));
  const subText = [cm, detail].filter(Boolean).join(' · ');
  if (subText) d.append(node('div', 'sub', subText));
  d.append(node('p', 'why', why));
  return d;
}

function showDetail(sw) {
  const r = sw.result;
  $('back').textContent = swings.length > 1 ? '‹ All swings' : '‹ Analyse another swing';
  $('detTitle').textContent = swings.length > 1 ? `Swing ${sw.n} · ${sw.name}` : sw.name;
  const banners = $('detBanners'); banners.innerHTML = '';
  if (r.flags.slowMo) banners.append(node('div', 'banner', 'Slow-motion video: seconds shown are slowed, not real time. The ratios are still valid.'));
  if (r.flags.viewAmbiguous) banners.append(node('div', 'banner', 'Camera angle is between face-on and from-behind. For the most accurate numbers, film square-on or straight down the line.'));
  const chips = $('detChips'); chips.innerHTML = '';
  for (const v of [tempoVerdict(r.timing.tempo), pauseVerdict(r.timing.pause, r.timing.pauseIsStop)]) if (v) chips.append(chip(v));
  chips.append(node('span', 'chip', r.flags.view === 'face-on' ? 'Face-on' : 'From behind'));

  $('detStory').textContent = story(r, heightCm);
  goodCard($('detGood'), strengths(r, heightCm).map((x) => x.text));
  renderRecs(r);
  renderScore(r);
  renderHeadChart(r);
  explainBox('headExplain', explainHeadChart(r, heightCm));
  explainBox('framesExplain', explainFrames(r), 'How to read these pictures');

  $('detHead').innerHTML = ''; for (const row of headRows(r)) $('detHead').append(metricCard(row));
  $('cmnote').hidden = !r.flags.heightCmUsed;
  $('detTempo').innerHTML = ''; for (const row of tempoRows(r)) $('detTempo').append(metricCard(row));
  $('detFrames').innerHTML = '';
  for (const img of sw.frames) { const im = new Image(); im.src = img.src; im.alt = img.alt; $('detFrames').append(im); }

  const t = (x) => `${x.toFixed(3)} s`, st = sw.stats;
  $('detDetails').innerHTML = '';
  for (const l of [
    `Takeaway ${t(r.phases.takeaway.t)} · top ${t(r.phases.top.t)} · impact ${t(r.phases.impact.t)}`,
    `View: ${r.flags.view}${r.flags.view === 'face-on' ? ` · target to frame ${r.flags.targetSign > 0 ? 'right' : 'left'}` : ''}`,
    `${r.debug.frameCount} frames in ${st.seconds.toFixed(1)} s · ${st.method === 'decode' ? 'direct decode' : `${st.playbackRate}× playback`} · ${st.delegate}`,
    'Only address to impact is measured; pose tracking is unreliable in the follow-through.',
  ]) $('detDetails').append(node('p', '', l));
  $('download').onclick = () => saveTrace(sw.trace);
  show('detail');
}

// A recommendation: what we saw, what to change, a drill, and (folded) why it matters.
function recCard(rec, { lead = false, count } = {}) {
  const d = node('div', `card rec ${rec.level}${lead ? ' lead' : ''}`);
  const top = node('div', 'rectop');
  top.append(node('h4', '', rec.title), levelChip(rec.level));
  d.append(top);
  if (count) d.append(node('p', 'count', count));
  const p = (lbl, text) => { const e = node('p'); e.append(node('b', '', `${lbl} `), text); return e; };
  d.append(p('What we saw:', rec.saw), p('Change:', rec.fix), p('Drill:', rec.drill));
  const w = node('details'); w.append(node('summary', '', 'Why this matters'), node('p', '', rec.why));
  d.append(w);
  return d;
}
const LEVEL_TXT = { good: '✓ Good', watch: '! Watch', work: '! Work on' };
const levelChip = (level) => node('span', `chip ${level}`, LEVEL_TXT[level]);

function renderRecs(r) {
  const recs = recommendations(r, heightCm), box = $('detRecs');
  box.innerHTML = '';
  if (!recs.length) {
    $('recHead').textContent = 'What to work on';
    const d = node('div', 'card rec good lead');
    d.append(node('h4', '', 'Nothing stands out'), node('p', '', 'Everything we measured is in the good range. Keep this swing as your reference and compare future sessions to it.'));
    box.append(d);
    return;
  }
  $('recHead').textContent = 'Work on this first';
  box.append(recCard(recs[0], { lead: true }));
  if (recs.length > 1) {
    const more = node('details', 'more');
    more.append(node('summary', '', `${recs.length - 1} more thing${recs.length > 2 ? 's' : ''} to work on later`));
    for (const rec of recs.slice(1)) more.append(recCard(rec));
    box.append(more);
  }
}

// "What you did well": shown before any fixes.
function goodCard(box, items) {
  box.innerHTML = '';
  if (!items.length) return;
  const d = node('div', 'card goodcard');
  d.append(node('h3', '', 'What you did well'));
  const ul = node('ul', 'goodlist');
  for (const t of items) ul.append(node('li', '', t));
  d.append(ul);
  box.append(d);
}

const GROUPS = ['Backswing', 'Downswing and impact', 'Rhythm'];
function renderScore(r) {
  const box = $('detScore'); box.innerHTML = '';
  const card = scorecard(r, heightCm);
  for (const g of GROUPS) {
    const rows = card.filter((c) => c.group === g);
    if (!rows.length) continue;
    box.append(node('div', 'sgroup', g));
    for (const c of rows) scoreRow(box, c);
  }
  const note = r.flags.view === 'face-on'
    ? 'Filmed face-on. Film from behind (down the line) as well to check early extension and spine angle.'
    : 'Filmed from behind. Film face-on as well to check hip sway, weight shift, head drift and reverse spine.';
  box.append(node('p', 'muted small', note));
}
// One scorecard line: name, your number, verdict and what it means are always shown;
// tap for the good range, how it was measured and why it matters.
function scoreRow(box, c) {
  const row = node('details', 'srow');
  const sum = node('summary');
  const left = node('div', 'sl');
  left.append(node('div', 'sname', c.name), node('div', 'sval', c.value), node('div', 'smean', c.meaning), node('div', 'smore', 'More detail ›'));
  sum.append(left, levelChip(c.level));
  row.append(sum);
  const p = (lbl, text) => { if (!text) return; const e = node('p', 'sdet'); e.append(node('b', '', `${lbl}: `), text); row.append(e); };
  p('Target', c.range);
  p('How we measured it', c.how);
  p('Why it matters', c.why);
  box.append(row);
}

// "What this shows" box under a chart or picture.
function explainBox(id, lines, title = 'What this shows') {
  const box = $(id); box.innerHTML = '';
  if (!lines.length) return;
  box.className = 'explain';
  box.append(node('h4', '', title));
  const ul = node('ul');
  for (const l of lines) ul.append(node('li', '', l));
  box.append(ul);
}

function explainFrames(r) {
  const u = (p) => (heightCm ? `${p >= 0 ? '+' : '−'}${Math.abs((p * heightCm) / 100).toFixed(1)} cm` : `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(1)}% of your height`);
  return [
    'Four moments from your swing: Address (set up), Top (highest point of your head going back), Lowest in downswing, and Impact.',
    'Red line: your head height at address. If your head is above it, you have stood up; below it, you have dipped.',
    'Blue line: where your head was at address. Moving off it sideways means your head has shifted.',
    'Yellow ring: where your head is in that picture. The box in the corner zooms in on your head 3×.',
    `In your swing: ${u(r.measures.rise.pctHeight)} at the top, ${u(r.measures.impactVsAddress.pctHeight)} at impact.`,
  ];
}

function renderHeadChart(r) {
  const cm = heightCm != null, k = cm ? heightCm / 100 : 1;
  const unit = cm ? 'cm' : '%';
  const ys = r.series.up.map((v) => v * k), xs = r.series.t;
  const P = r.phases, t0 = P.takeaway.t;
  $('headNote').textContent = `${cm ? 'Centimetres, approximate' : '% of your height'}: above the line = head higher than at address. Tap the line to read it.`;
  if (xs.length < 3) { $('headChart').textContent = ''; return; }
  timeLineChart($('headChart'), {
    xs, ys,
    markers: [{ x: P.highest.t - t0, name: 'Top' }, { x: P.lowest.t - t0, name: 'Low' }, { x: P.impact.t - t0, name: 'Impact' }]
      .filter((m) => m.x >= xs[0] && m.x <= xs[xs.length - 1]),
    refs: [{ value: 0, name: 'Height at address', color: 'target' }],
    yTitle: cm ? 'cm vs address' : '% vs address', seriesName: 'Your head',
    fmtTick: (v) => (Math.abs(v) < 1e-9 ? '0' : `${v > 0 ? '+' : ''}${Number.isInteger(Math.round(v * 100) / 100) ? v.toFixed(0) : v.toFixed(1)}`),
    tip: (x, y) => `${x < 0 ? 'Address' : `${x.toFixed(2)} s into swing`} · ${y >= 0 ? '+' : '−'}${Math.abs(y).toFixed(1)} ${unit}`,
    ariaLabel: 'Head height compared with address, from takeaway to impact',
  });
}

function showError(sw, fromSession = false) {
  const el = $('error'); el.innerHTML = '';
  const e = sw.error || {};
  el.append(node('strong', '', e instanceof SwingError ? 'Couldn\'t measure this swing' : 'Something went wrong'), node('p', '', e.message || ''));
  const b = node('button', '', fromSession ? '‹ Back to all swings' : 'Try another video');
  b.onclick = () => (fromSession ? show('session') : restart());
  el.append(b);
  if (sw.trace) {
    const d = node('details'); d.append(node('summary', '', 'Details for the developer'));
    const pre = node('pre', '', JSON.stringify({ code: e.code, ...(e.diagnostics || {}) }, null, 1));
    pre.style.whiteSpace = 'pre-wrap'; pre.style.fontSize = '12px';
    const s = node('button', '', 'Save trace (landmarks only, no video)'); s.onclick = () => saveTrace(sw.trace);
    d.append(pre, s); el.append(d);
  }
  show('error');
}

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
