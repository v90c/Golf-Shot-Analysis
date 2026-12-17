import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareClip, expectedFrames } from '../src/compare.js';
import { analyseSwing } from '../src/analysis.js';
import { makeSwing } from './synth.js';

const gt = JSON.parse(readFileSync(new URL('../fixtures/ground-truth.json', import.meta.url)));

test('ground-truth fixture is self-consistent', () => {
  for (const c of gt.clips) {
    assert.ok(c.fps > 0, c.clip);
    for (const k of ['backswing', 'hover', 'downswing']) assert.ok(expectedFrames(c, k) > 0, `${c.clip} ${k}`);
    if (c.session === 2) { // takeaway + bs = top, top + hover + ds = impact
      assert.equal(c.phases.takeaway + c.backswing_fr, c.phases.top, c.clip);
      assert.equal(c.phases.top + c.hover_fr + c.downswing_fr, c.phases.impact, c.clip);
    }
  }
});

test('compareClip passes a synthetic swing built to match a ground-truth row', () => {
  const row = gt.clips.find((c) => c.clip === 'IMG_5777');
  const { trace } = makeSwing({
    fps: 60, rise_cm: row.rise_cm, squat_cm: row.squat_cm,
    bsS: row.backswing_s, hoverS: row.hover_s, dsS: row.downswing_s,
  });
  const rep = compareClip(row, analyseSwing(trace, { heightCm: gt.golfer.heightCm }));
  assert.ok(rep.pass, JSON.stringify(rep.rows, null, 1));
});
