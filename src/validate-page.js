import { analyseSwing } from './analysis.js';
import { compareClip } from './compare.js';
import { extractTrace } from './pose.js';

const $ = (id) => document.getElementById(id);
const video = $('video');
const traces = [];
const gtP = fetch('fixtures/ground-truth.json').then((r) => r.json());

$('files').addEventListener('change', async (e) => {
  const gt = await gtP;
  const files = [...e.target.files].sort((a, b) => a.name.localeCompare(b.name));
  const out = $('out'); out.innerHTML = '';
  let pass = 0, total = 0;
  for (const [i, file] of files.entries()) {
    const name = file.name.replace(/\.[^.]+$/, '');
    const clip = gt.clips.find((c) => c.clip.toLowerCase() === name.toLowerCase());
    $('status').textContent = `${i + 1}/${files.length} ${name}`;
    const url = URL.createObjectURL(file);
    video.src = url;
    const box = document.createElement('div'); out.append(box);
    try {
      await new Promise((res, rej) => { video.onloadeddata = res; video.onerror = () => rej(new Error('cannot decode video')); });
      const { trace, stats } = await extractTrace(video, { name, onProgress: (p) => { $('bar').value = p; } });
      traces.push(trace);
      const r = analyseSwing(trace, { heightCm: gt.golfer.heightCm });
      if (!clip) { box.append(header(name, 'info', 'no ground truth')); continue; }
      const rep = compareClip(clip, r);
      total++; if (rep.pass) pass++;
      box.append(header(name + (r.flags.slowMo ? ' [slow-mo]' : '') + ` · ${stats.delegate} · ${Math.round(stats.droppedFraction * 100)}% dropped`,
        rep.pass ? 'pass' : 'fail', rep.pass ? 'PASS' : 'FAIL'));
      box.append(table(rep.rows));
    } catch (err) {
      total += clip ? 1 : 0;
      box.append(header(name, 'fail', `${err.code || 'ERROR'}: ${err.message}`));
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  $('status').textContent = `Done: ${pass}/${total} clips with ground truth pass.`;
  $('dl').hidden = !traces.length;
});

$('dl').addEventListener('click', () => {
  for (const tr of traces) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(tr)], { type: 'application/json' }));
    a.download = `${tr.name}.json`; a.click();
  }
});

function header(name, cls, verdict) {
  const h = document.createElement('h3');
  h.innerHTML = '';
  const s = document.createElement('span'); s.className = cls; s.textContent = verdict;
  h.append(`${name} `, s);
  return h;
}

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
