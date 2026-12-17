import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyseSwing, SwingError } from '../src/analysis.js';
import { makeSwing } from './synth.js';

const H = 178;
const run = (o) => { const { trace, truth } = makeSwing(o); return { r: analyseSwing(trace, { heightCm: H }), truth }; };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a.toFixed(3)} vs ${b.toFixed(3)} (tol ${tol})`);

test('recovers scripted head movement and timing (60fps, clean)', () => {
  const { r, truth } = run({});
  near(r.measures.rise.cm, truth.rise_cm, 0.3, 'rise');
  near(r.measures.squat.cm, truth.squat_cm, 0.3, 'squat');
  near(r.measures.drift.cm, truth.drift_cm, 0.3, 'drift');
  near(r.measures.impactVsAddress.cm, truth.impact_cm, 0.3, 'impact vs address');
  const f = 1 / 60;
  near(r.timing.backswingS, truth.bsS, 2 * f, 'backswing');
  near(r.timing.hoverS, truth.hoverS, 2 * f, 'hover');
  near(r.timing.downswingS, truth.dsS, 2 * f, 'downswing');
  assert.equal(r.flags.slowMo, false);
});

test('pixel noise: still within ground-truth tolerance', () => {
  for (const fps of [30, 60]) {
    const { r, truth } = run({ fps, noisePx: 2, seed: 7 });
    near(r.measures.rise.cm, truth.rise_cm, 0.5, `rise @${fps}`);
    near(r.measures.squat.cm, truth.squat_cm, 0.5, `squat @${fps}`);
  }
});

test('percent of height: span x 0.80 convention, cm only when height given', () => {
  const { trace } = makeSwing({});
  const r = analyseSwing(trace);
  assert.equal(r.measures.rise.cm, null);
  near(r.measures.rise.pctHeight, (1.0 / 178) * 100, 0.02, 'rise % of height');
});

test('trap: address is the LONGEST quiet run, not the quiet patch at the top', () => {
  // Long pause at the top, short address: walking back from the peak would land on the top.
  const { r, truth } = run({ addrS: 0.5, hoverS: 0.45, fidget: true });
  near(r.phases.takeaway.t, truth.T.take, 2 / 60, 'takeaway');
  near(r.timing.hoverS, 0.45, 2 / 60, 'hover');
});

test('trap: slow motion is flagged; ratios survive', () => {
  const real = run({ fps: 30 }).r;
  const { r } = run({ fps: 30, slowMo: 4 });
  assert.equal(r.flags.slowMo, true);
  assert.equal(r.timing.secondsReliable, false);
  near(r.timing.tempo, real.timing.tempo, 0.25 * real.timing.tempo, 'tempo ratio');
  near(r.measures.squat.cm, real.measures.squat.cm, 0.4, 'squat');
});

test('trap: mirrored (front camera) video gives identical readings', () => {
  const a = run({ noisePx: 1.5, seed: 3 }).r;
  const b = run({ noisePx: 1.5, seed: 3, mirrored: true }).r;
  assert.equal(a.flags.targetSign, 1);
  assert.equal(b.flags.targetSign, -1);
  for (const k of Object.keys(a.measures)) near(b.measures[k].cm, a.measures[k].cm, 1e-6, k);
  near(b.timing.tempo, a.timing.tempo, 1e-9, 'tempo');
});

test('trap: mixed frame rates (30 vs 60) agree; fps comes from timestamps', () => {
  const a = run({ fps: 60 }).r, b = run({ fps: 30 }).r;
  for (const k of ['backswingS', 'hoverS', 'downswingS']) near(b.timing[k], a.timing[k], 2 / 30, k);
  for (const k of ['rise', 'squat', 'drift']) near(b.measures[k].cm, a.measures[k].cm, 0.3, k);
});

test('trap: irregular timestamps (dropped frames during extraction) still timed correctly', () => {
  const { trace, truth } = makeSwing({});
  trace.frames = trace.frames.filter((_, i) => i % 7 !== 3); // drop ~14% of frames
  const r = analyseSwing(trace, { heightCm: H });
  near(r.timing.downswingS, truth.dsS, 3 / 60, 'downswing');
  near(r.timing.backswingS, truth.bsS, 3 / 60, 'backswing');
});

test('trap: feet out of frame is refused, not mis-scaled', () => {
  const { trace } = makeSwing({ feetOut: true });
  assert.throws(() => analyseSwing(trace, { heightCm: H }), (e) => e instanceof SwingError && e.code === 'FEET_OUT_OF_FRAME');
  const low = makeSwing({ ankleVis: 0.3 }).trace;
  assert.throws(() => analyseSwing(low), (e) => e.code === 'FEET_OUT_OF_FRAME');
});

test('trap: follow-through tracking garbage does not move any reading', () => {
  const a = run({ seed: 5 }).r, b = run({ seed: 5, garbage: true }).r;
  assert.equal(b.phases.impact.index, a.phases.impact.index);
  for (const k of Object.keys(a.measures)) near(b.measures[k].cm, a.measures[k].cm, 1e-9, k);
});

test('scale-free: camera distance does not change readings', () => {
  const a = run({}).r, b = run({ scale: 0.55 }).r;
  for (const k of Object.keys(a.measures)) near(b.measures[k].cm, a.measures[k].cm, 0.05, k);
  near(b.debug.peakSpeedSpansPerS, a.debug.peakSpeedSpansPerS, 0.05 * a.debug.peakSpeedSpansPerS, 'peak speed spans/s');
});

test('pause vs transition: hover/downswing > 1.4 is a stop', () => {
  assert.equal(run({ hoverS: 0.12, dsS: 0.17 }).r.timing.pauseIsStop, false);
  assert.equal(run({ hoverS: 0.40, dsS: 0.17 }).r.timing.pauseIsStop, true);
});

test('no swing in clip is refused', () => {
  const { trace } = makeSwing({ thetaTop: 0.1 });
  assert.throws(() => analyseSwing(trace), SwingError);
});

test('view: face-on measures drift; down-the-line reports it as unmeasurable, rest unchanged', () => {
  const a = run({}).r, b = run({ view: 'dtl' }).r;
  assert.equal(a.flags.view, 'face-on');
  assert.equal(b.flags.view, 'down-the-line');
  assert.equal(b.measures.drift, null);
  for (const k of ['rise', 'squat', 'impactVsAddress']) near(b.measures[k].cm, a.measures[k].cm, 1e-9, k);
});
