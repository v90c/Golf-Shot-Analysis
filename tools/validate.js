#!/usr/bin/env node
// Validate the analysis against hand-measured ground truth.
// Needs landmark traces in fixtures/landmarks/<clip>.json, exported from validate.html
// (or "Download landmark trace" in the app). Traces are landmarks only, never video.
//
//   node tools/validate.js            # all clips with a trace
//   node tools/validate.js IMG_5777   # one clip

import { readFileSync, existsSync } from 'node:fs';
import { analyseSwing } from '../src/analysis.js';
import { compareClip, formatReport } from '../src/compare.js';

const root = new URL('../', import.meta.url);
const gt = JSON.parse(readFileSync(new URL('fixtures/ground-truth.json', root)));
const only = process.argv.slice(2);

const reports = [], missing = [];
for (const clip of gt.clips) {
  if (only.length && !only.includes(clip.clip)) continue;
  const f = new URL(`fixtures/landmarks/${clip.clip}.json`, root);
  if (!existsSync(f)) { missing.push(clip.clip); continue; }
  const trace = JSON.parse(readFileSync(f));
  try {
    const r = analyseSwing(trace, { heightCm: gt.golfer.heightCm });
    const rep = compareClip(clip, r);
    if (r.flags.slowMo) rep.clip += ' [slow-mo]';
    reports.push(rep);
  } catch (e) {
    reports.push({ clip: clip.clip, pass: false, error: `${e.code || 'ERROR'}: ${e.message}`, rows: [] });
  }
}

console.log(formatReport(reports));
const passed = reports.filter((r) => r.pass).length;
console.log(`\n${passed}/${reports.length} clips pass` +
  (missing.length ? `; no trace yet for ${missing.length}: ${missing.join(', ')}` : ''));
if (!reports.length) console.log('Export traces with validate.html and save them to fixtures/landmarks/.');
process.exit(reports.length && passed === reports.length ? 0 : 1);
