// Pure: turn an analysis result into display rows. Shared by the app; testable in node.

const pct = (v) => `${Math.abs(v).toFixed(1)}% of height`;
const cm = (v) => (v == null ? '' : `≈ ${Math.abs(v).toFixed(1)} cm`);

export function headRows(r) {
  const m = r.measures;
  return [
    {
      key: 'rise', title: 'Head rise in backswing',
      value: m.rise.pctHeight >= 0 ? `up ${pct(m.rise.pctHeight)}` : `down ${pct(m.rise.pctHeight)}`,
      cm: cm(m.rise.cm),
      why: 'Standing up out of posture is the most common cause of thin and fat shots: the club climbs with your head and you dive back down to find the ball.',
    },
    m.drift == null ? {
      key: 'drift', title: 'Head drift in backswing', value: 'Needs a face-on video', cm: '',
      why: 'Filmed from behind, the target is straight into the screen, so sideways drift can\'t be seen. Film face-on (camera square to your chest) to measure it.',
    } : {
      key: 'drift', title: 'Head drift in backswing',
      value: `${pct(m.drift.pctHeight)} ${m.drift.pctHeight >= 0 ? 'toward target' : 'away from target'}`,
      cm: cm(m.drift.cm),
      why: 'Drifting toward the target is sliding instead of turning. It costs power.',
    },
    {
      key: 'squat', title: 'Drop into the downswing',
      value: `down ${pct(m.squat.pctHeight)}`,
      cm: cm(m.squat.cm),
      why: 'Good players lower slightly in transition, then extend through the ball. No drop usually means an arms-only swing.',
    },
    {
      key: 'impactVsAddress', title: 'Head at impact vs address',
      value: `${pct(m.impactVsAddress.pctHeight)} ${m.impactVsAddress.pctHeight >= 0 ? 'higher' : 'lower'}`,
      cm: cm(m.impactVsAddress.cm),
      why: 'Did you get back to where you started?',
    },
  ];
}

export function tempoRows(r) {
  const T = r.timing;
  const s = (x) => (T.secondsReliable ? `${x.toFixed(2)} s` : `${x.toFixed(2)} s (slowed)`);
  return [
    {
      key: 'tempo', title: 'Backswing : downswing',
      value: T.tempo == null ? 'n/a' : `${T.tempo.toFixed(1)} : 1`,
      detail: `${s(T.backswingS)} back, ${s(T.downswingS)} down`,
      why: 'Should be near 3 : 1. Most amateurs are nearer 1.5 : 1.',
    },
    {
      key: 'pause', title: 'Time parked at the top',
      value: T.pause == null ? 'n/a' : `${T.pause.toFixed(1)}× downswing — ${T.pauseIsStop ? 'a stop' : 'a transition'}`,
      detail: s(T.hoverS),
      why: 'A pause is not the same as a slow backswing, and is worse. Under ~1.4× is a transition; above that is a stop.',
    },
  ];
}
