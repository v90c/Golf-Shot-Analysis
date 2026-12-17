import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scorecard, recommendations, story, sessionInsights, dist } from '../src/coach.js';
import { analyseSwing } from '../src/analysis.js';
import { makeSwing } from './synth.js';

const H = 178;
const swing = (o) => analyseSwing(makeSwing(o).trace, { heightCm: H });

test('distances read in cm with height, % without', () => {
  assert.equal(dist(1, 178), '1.8 cm');
  assert.equal(dist(-1, 178, true), '−1.8 cm');
  assert.equal(dist(1, null), '1.0% of your height');
});

test('a tidy swing gets no recommendations', () => {
  const r = swing({ rise_cm: 0.3, squat_cm: 2.5, drift_cm: 0.5, impact_cm: 0, bsS: 0.51, hoverS: 0.1, dsS: 0.17 });
  const card = scorecard(r, H);
  assert.ok(card.every((c) => c.level === 'good'), JSON.stringify(card.map((c) => [c.key, c.level, c.value])));
  assert.equal(recommendations(r, H).length, 0);
});

test('standing up + rushed tempo: both flagged, standing up first', () => {
  const r = swing({ rise_cm: 4.5, bsS: 0.27, dsS: 0.17 });
  const recs = recommendations(r, H);
  assert.equal(recs[0].key, 'rise');
  assert.ok(recs.some((x) => x.key === 'tempo'));
  assert.match(recs[0].drill, /\w/);
});

test('a stop at the top is a work-on item', () => {
  const r = swing({ hoverS: 0.45, dsS: 0.17 });
  assert.ok(recommendations(r, H).some((x) => x.key === 'pause' && x.level === 'work'));
});

test('no drop = arms-only advice; big dip = less-dip advice', () => {
  assert.match(recommendations(swing({ squat_cm: 0, rise_cm: 0 }), H).find((x) => x.key === 'squat').title, /legs/);
  assert.match(recommendations(swing({ squat_cm: 8, rise_cm: 0 }), H).find((x) => x.key === 'squat').title, /dip/);
});

test('down-the-line: no drift row', () => {
  const r = swing({ view: 'dtl' });
  assert.ok(!scorecard(r, H).some((c) => c.key === 'drift'));
});

test('story is one readable paragraph with the numbers', () => {
  const s = story(swing({ rise_cm: 4, squat_cm: 6, impact_cm: -1 }), H);
  assert.match(s, /rose 4\.\d cm going back/);
  assert.match(s, /Tempo/);
});

test('session: most common issue becomes the focus', () => {
  const swings = [
    { n: 1, result: swing({ rise_cm: 4, drift_cm: 0.5, bsS: 0.51 }) }, { n: 2, result: swing({ rise_cm: 4.5, drift_cm: 0.5, bsS: 0.51 }) },
    { n: 3, result: swing({ rise_cm: 0.2, drift_cm: 0.5, bsS: 0.51 }) }, { n: 4, error: new Error('x') },
  ];
  const ins = sessionInsights(swings, H);
  assert.equal(ins.focus.key, 'rise');
  assert.equal(ins.focus.count, 2);
  assert.equal(ins.focus.of, 3);
  assert.equal(ins.best.n, 3);
});
