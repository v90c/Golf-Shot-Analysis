import { analyseSwing } from './analysis.js?v=10';
import { compareClip, formatReport } from './compare.js?v=10';
import { extractTrace } from './pose.js?v=10';

const $ = (id) => document.getElementById(id);
const video = $('video');
const items = []; // { name, trace, result, error, clip, report, box }
const gtP = fetch('fixtures/ground-truth.json', { cache: 'no-cache' }).then((r) => r.json());

$('files').addEventListener('change', async (e) => {
  const gt = await gtP;
  const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name));
  for (const [i, file] of files.entries()) {
    const name = file.name.replace(/\.[^.]+$/, '');
    $('status').textContent = `Tracking ${i + 1}/${files.length}: ${name}`;
    const item = { name, box: document.createElement('div') };
    item.box.className = 'clipbox';
    $('out').append(item.box);
    items.push(item);
    const url = URL.createObjectURL(file);
    video.src = url;
    try {
      await new Promise((res, rej) => { video.onloadeddata = res; video.onerror = () => rej(new Error('cannot decode video')); });
      const { trace, stats } = await extractTrace(video, { file, name, onProgress: (p) => { $('bar').value = p; } });
      item.trace = trace; item.stats = stats;
      try { item.result = analyseSwing(trace, { heightCm: gt.golfer.heightCm }); } catch (err) { item.error = err; }
    } catch (err) {
      item.error = err;
    } finally {
      URL.revokeObjectURL(url);
    }
    // iPhone Photos often renames files: match by name, else let the user pick.
    item.clip = gt.clips.find((c) => c.clip.toLowerCase() === name.toLowerCase())
      || gt.clips.find((c) => name.toUpperCase().includes(c.clip.replace('IMG_', '')));
    renderItem(item, gt);
  }
  $('status').textContent = 'Done.';
  summarise();
  $('actions').hidden = !items.length;
});

function renderItem(item, gt) {
  const box = item.box; box.innerHTML = '';
  item.report = null;
  if (item.result && item.clip) item.report = compareClip(item.clip, item.result);
  if (item.trace) item.trace.clip = item.clip ? item.clip.clip : null;

  const h = document.createElement('h3');
  const verdict = document.createElement('span');
  if (item.error) {
    verdict.className = 'fail';
    verdict.textContent = `${item.error.code || 'ERROR'}: ${item.error.message}` +
      (item.error.diagnostics ? ` ${JSON.stringify(item.error.diagnostics)}` : '');
  }
  else if (!item.report) { verdict.className = 'info'; verdict.textContent = 'pick which clip this is'; }
  else { verdict.className = item.report.pass ? 'pass' : 'fail'; verdict.textContent = item.report.pass ? 'PASS' : 'FAIL'; }
  const extra = [item.result?.flags.slowMo ? 'slow-mo' : '', item.stats ? `${item.stats.delegate}, ${Math.round(item.stats.droppedFraction * 100)}% dropped` : '']
    .filter(Boolean).join(' · ');
  h.append(`${item.name}${extra ? ` (${extra})` : ''} `, verdict);
  box.append(h);

  const sel = document.createElement('select');
  sel.append(new Option('— which ground-truth clip? —', ''));
  for (const c of gt.clips) sel.append(new Option(`${c.clip} (${c.club}, ${c.fps}fps)`, c.clip, false, item.clip?.clip === c.clip));
  sel.onchange = () => { item.clip = gt.clips.find((c) => c.clip === sel.value) || null; renderItem(item, gt); summarise(); };
  box.append(sel);
  if (item.report) box.append(table(item.report.rows));
}

function summarise() {
  const done = items.filter((i) => i.report);
  const pass = done.filter((i) => i.report.pass).length;
  $('summary').textContent = `${pass}/${done.length} matched clips pass` +
    (items.length > done.length ? ` · ${items.length - done.length} unmatched or failed` : '');
}

function reportText() {
  const reps = items.map((i) => i.report
    || { clip: i.name, pass: false, rows: [], error: i.error ? `${i.error.code || 'ERROR'}: ${i.error.message} ${JSON.stringify(i.error.diagnostics || {})}` : 'no ground truth picked' });
  return `${$('summary').textContent}\n${navigator.userAgent}\n\n${formatReport(reps)}`;
}

$('copy').addEventListener('click', async () => {
  const text = reportText();
  try { await navigator.clipboard.writeText(text); $('copy').textContent = 'Copied ✓'; }
  catch { const ta = document.createElement('textarea'); ta.value = text; ta.rows = 12; ta.style.width = '100%'; $('actions').append(ta); ta.select(); }
});

// One file for all traces. On iPhone this opens the share sheet (Save to Files, AirDrop, Mail).
$('dl').addEventListener('click', async () => {
  const traces = items.filter((i) => i.trace).map((i) => i.trace);
  const blob = new Blob([JSON.stringify({ version: 1, traces })], { type: 'application/json' });
  const file = new File([blob], 'swingcheck-traces.json', { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'SwingCheck traces' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
});

function table(rows) {
  const t = document.createElement('table');
  t.innerHTML = '<tr><th>metric</th><th>hand</th><th>app</th><th>error</th><th>tol</th></tr>';
  for (const r of rows) {
    const tr = document.createElement('tr');
    tr.className = r.pass ? 'pass' : r.informational ? 'info' : 'fail';
    for (const v of [r.metric, r.expected.toFixed(2), r.got.toFixed(2), `${r.err >= 0 ? '+' : ''}${r.err.toFixed(2)} ${r.unit}`, r.tol]) {
      const td = document.createElement('td'); td.textContent = v; tr.append(td);
    }
    t.append(tr);
  }
  return t;
}
