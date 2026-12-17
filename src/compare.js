// Compare an analysis result against a hand-measured ground-truth clip. Pure JS.
// Shared by tools/validate.js (node) and validate.html (browser).

export const TOLERANCE = {
  cm: 0.5,     // ground truth itself is +/-0.3cm
  frames: 3,   // ground-truth phase frames are +/-2
};

const frameOf = (t, fps) => Math.round(t * fps);

export function expectedFrames(gt, key) {
  if (gt[`${key}_fr`] != null) return gt[`${key}_fr`];
  if (gt[`${key}_s`] != null) return gt[`${key}_s`] * gt.fps;
  return null;
}

// result: output of analyseSwing(trace, { heightCm }). Returns rows + pass flag.
export function compareClip(gt, result) {
  const rows = [];
  const add = (metric, unit, expected, got, tol, informational = false) => {
    if (expected == null || got == null) return;
    const err = got - expected;
    rows.push({ metric, unit, expected, got, err, tol, pass: Math.abs(err) <= tol, informational });
  };
  add('rise', 'cm', gt.rise_cm, result.measures.rise.cm, TOLERANCE.cm);
  add('squat', 'cm', gt.squat_cm, result.measures.squat.cm, TOLERANCE.cm);
  const fps = gt.fps;
  add('backswing', 'fr', expectedFrames(gt, 'backswing'), result.timing.backswingS * fps, TOLERANCE.frames);
  add('hover', 'fr', expectedFrames(gt, 'hover'), result.timing.hoverS * fps, TOLERANCE.frames);
  add('downswing', 'fr', expectedFrames(gt, 'downswing'), result.timing.downswingS * fps, TOLERANCE.frames);
  if (gt.phases) {
    const info = !!gt.phasesInformational;
    const p = result.phases;
    add('takeaway@', 'frame', gt.phases.takeaway, frameOf(p.takeaway.t, fps), TOLERANCE.frames, info);
    add('top@', 'frame', gt.phases.top, frameOf(p.hoverStart.t, fps), TOLERANCE.frames, info);
    add('impact@', 'frame', gt.phases.impact, frameOf(p.impact.t, fps), TOLERANCE.frames, info);
  }
  return { clip: gt.clip, rows, pass: rows.every((r) => r.pass || r.informational) };
}

export function formatReport(reports) {
  const lines = [];
  for (const r of reports) {
    lines.push(`${r.pass ? 'PASS' : 'FAIL'}  ${r.clip}${r.error ? `  (${r.error})` : ''}`);
    for (const row of r.rows || []) {
      const mark = row.pass ? ' ok ' : row.informational ? ' -- ' : ' XX ';
      lines.push(`   ${mark} ${row.metric.padEnd(11)} expected ${fmt(row.expected)} got ${fmt(row.got)} ` +
        `err ${row.err >= 0 ? '+' : ''}${row.err.toFixed(2)} ${row.unit} (tol ${row.tol})`);
    }
  }
  return lines.join('\n');
}
const fmt = (x) => x.toFixed(2).padStart(7);
