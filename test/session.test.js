import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderFiles, summarise, tempoVerdict } from '../src/session.js';
import { analyseSwing } from '../src/analysis.js';
import { makeSwing } from './synth.js';

test('orders clips by the number in the file name, then timestamp', () => {
  const f = (name, lastModified = 0) => ({ name, lastModified });
  const out = orderFiles([f('IMG_5910.MOV'), f('IMG_5908.mov'), f('IMG_10001.mov'), f('clip.mov', 5), f('clip2.mov', 1)]);
  assert.deepEqual(out.map((x) => x.name), ['clip2.mov', 'IMG_5908.mov', 'IMG_5910.MOV', 'IMG_10001.mov', 'clip.mov']);
});

test('tempo verdict bands around 3:1', () => {
  assert.equal(tempoVerdict(3.0).level, 'good');
  assert.equal(tempoVerdict(1.6).level, 'warn');
  assert.equal(tempoVerdict(null), null);
});

test('summarise skips failed swings and averages the rest', () => {
  const a = analyseSwing(makeSwing({ bsS: 0.51, dsS: 0.17 }).trace, { heightCm: 178 });
  const b = analyseSwing(makeSwing({ bsS: 0.30, dsS: 0.17 }).trace, { heightCm: 178 });
  const s = summarise([{ result: a }, { error: new Error('x') }, { result: b }]);
  assert.equal(s.total, 3); assert.equal(s.measured, 2); assert.equal(s.failed, 1);
  assert.ok(s.tempo.min < s.tempo.mean && s.tempo.mean < s.tempo.max);
  assert.equal(s.tempo.n, 2);
});
