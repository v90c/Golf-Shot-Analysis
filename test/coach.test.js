import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scorecard, recommendations, story, sessionInsights, strengths, dist, explainHeadChart, explainTempoChart, explainRiseChart } from '../src/coach.js';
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

test('down-the-line early extension: flagged first, standing up folded into it', () => {
  const r = swing({ view: 'down-the-line', drift_cm: 0, spineDeg: 35, spineImpactDeg: 22, hipImpact_cm: 6, rise_cm: 4 });
  assert.ok(r.body.earlyExtension.cm > 7, JSON.stringify(r.body));
  assert.ok(r.body.postureLossDeg > 10);
  const recs = recommendations(r, H);
  assert.equal(recs[0].key, 'earlyExt');
  assert.ok(!recs.some((x) => x.key === 'posture' || x.key === 'rise'), 'linked faults share one card');
  assert.match(recs[0].saw, /Spine angle/);
  assert.match(recs[0].saw, /Head rise/);
});

test('down-the-line, hips stay back: early extension is a strength', () => {
  const r = swing({ view: 'down-the-line', drift_cm: 0, spineDeg: 35, rise_cm: 0.3 });
  assert.ok(strengths(r, H).some((s) => s.key === 'earlyExt'));
  assert.ok(strengths(r, H).some((s) => s.key === 'posture'));
});

test('face-on sway and hanging back are flagged, mirror-proof', () => {
  for (const mirrored of [false, true]) {
    const r = swing({ hipTop_cm: 7, hipImpact_cm: 0, drift_cm: 0.5, mirrored });
    const lv = Object.fromEntries(scorecard(r, H).map((c) => [c.key, c.level]));
    assert.equal(lv.sway, 'work', `mirrored=${mirrored}`);
    assert.equal(lv.hipShift, 'work');
  }
});

test('face-on: no body rows that need the other camera angle', () => {
  const keys = scorecard(swing({ drift_cm: 0.5 }), H).map((c) => c.key);
  assert.ok(!keys.includes('earlyExt') && !keys.includes('posture'));
  assert.ok(keys.includes('sway') && keys.includes('hipShift') && keys.includes('reverseSpine'));
});

test('session strengths: things done well on most swings', () => {
  const swings = [1, 2, 3].map((n) => ({ n, result: swing({ rise_cm: 4, drift_cm: 0.5, bsS: 0.51, seed: n }) }));
  const ins = sessionInsights(swings, H);
  assert.ok(ins.strengths.some((s) => s.key === 'tempo' && s.count === 3));
  assert.ok(!ins.strengths.some((s) => s.key === 'rise'));
});

test('every scorecard line explains its range and how it was measured', () => {
  for (const view of ['face-on', 'down-the-line']) {
    for (const c of scorecard(swing({ view, drift_cm: 0.5 }), H)) {
      assert.match(c.range, /Good/, `${view} ${c.key}`);
      assert.ok(c.how && c.how.length > 30, `${view} ${c.key}`);
    }
  }
});

test('tempo explanation shows the actual division', () => {
  const r = swing({ bsS: 0.51, hoverS: 0.1, dsS: 0.17 });
  const how = scorecard(r, H).find((c) => c.key === 'tempo').how;
  assert.match(how, /Backswing 0\.\d\d s .* ÷ downswing 0\.\d\d s .* = \d\.\d/);
});

test('chart explanations use the golfer\'s numbers', () => {
  const r = swing({ rise_cm: 4 });
  assert.match(explainHeadChart(r, H).join(' '), /\+4\.\d cm at the top: that rise is you standing up/);
  const swings = [1, 2, 3].map((n) => ({ n, result: swing({ bsS: 0.3 + 0.1 * n, seed: n }) }));
  const t = explainTempoChart(swings).join(' ');
  assert.match(t, /numbered 1, 2, 3/);
  assert.match(t, /Closest to 3 : 1: swing 3/);
  assert.match(explainRiseChart(swings, H).join(' '), /of 3 swings were under that/);
});
