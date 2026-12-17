// Pure: turn measurements into a scorecard, a plain-English story and prioritised
// recommendations. Testable in node.
//
// RANGES ARE PROVISIONAL. Tempo (3:1) and pause (1.4x) come from the product spec; the head
// ranges are standard coaching guidance, expressed as % of body height (scale-free;
// 1% of a 178 cm golfer = 1.8 cm). Tune them here once measured swings are in.

export const PROVISIONAL = true;
export const RANGES = {
  rise: { good: 0.9, work: 1.8 },             // head up in backswing, % height: <=good ok, >work fix
  drift: { good: 1.1, work: 2.2 },            // toward target, face-on only
  squatMin: 0.3,                              // below this: no drop (arms-only)
  squat: { good: 2.5, work: 3.5 },            // above good: big dip; above work: diving
  impact: { good: 0.8, work: 1.7 },           // |impact - address| height
  tempo: { goodLo: 2.5, goodHi: 3.5, workLo: 2.0 },
  pause: 1.4,
};

export const LEVEL = { good: 0, watch: 1, work: 2 };
const LABEL = { good: 'Good', watch: 'Watch', work: 'Work on' };

// A distance as the user reads it: cm when height is known, else % of height.
export function dist(pct, heightCm, signed = false) {
  const v = heightCm ? (pct * heightCm) / 100 : pct;
  const unit = heightCm ? ' cm' : '% of your height';
  const s = signed && v > 0 ? '+' : signed && v < 0 ? '−' : '';
  return `${s}${Math.abs(v).toFixed(1)}${unit}`;
}

// ---------- scorecard ----------
export function scorecard(r, heightCm) {
  const m = r.measures, T = r.timing, out = [];
  const d = (p, s) => dist(p, heightCm, s);

  const rise = m.rise.pctHeight;
  out.push({
    key: 'rise', name: 'Head rise going back', value: rise >= 0 ? `up ${d(rise)}` : `down ${d(rise)}`,
    level: rise > RANGES.rise.work ? 'work' : rise > RANGES.rise.good ? 'watch' : 'good',
    meaning: rise > RANGES.rise.good ? 'You stood up out of your posture.' : 'You kept your height.',
    why: 'Standing up out of posture is the most common cause of thin and fat shots: the club climbs with your head and you have to dive back down to find the ball.',
  });
  if (m.drift) {
    const dr = m.drift.pctHeight;
    out.push({
      key: 'drift', name: 'Head drift toward target', value: `${d(Math.abs(dr))} ${dr >= 0 ? 'toward' : 'away from'} target`,
      level: dr > RANGES.drift.work ? 'work' : dr > RANGES.drift.good ? 'watch' : 'good',
      meaning: dr > RANGES.drift.good ? 'You slid toward the target instead of turning.' : 'You turned without sliding.',
      why: 'Sliding toward the target in the backswing instead of turning costs power and makes contact inconsistent.',
    });
  }
  const sq = m.squat.pctHeight;
  out.push({
    key: 'squat', name: 'Drop into the downswing', value: `down ${d(sq)}`,
    level: sq < RANGES.squatMin ? 'work' : sq > RANGES.squat.work ? 'work' : sq > RANGES.squat.good ? 'watch' : 'good',
    meaning: sq < RANGES.squatMin ? 'No drop: the swing is mostly arms.' : sq > RANGES.squat.good ? 'A big dip: more than you need.' : 'A healthy drop as you start down.',
    why: 'Good players lower slightly as they start down, then extend through the ball. No drop usually means an arms-only swing; too much means diving at the ball.',
  });
  const im = m.impactVsAddress.pctHeight;
  out.push({
    key: 'impact', name: 'Head at impact vs address', value: Math.abs(im) < 0.05 ? 'same height' : `${d(Math.abs(im))} ${im > 0 ? 'higher' : 'lower'}`,
    level: Math.abs(im) > RANGES.impact.work ? 'work' : Math.abs(im) > RANGES.impact.good ? 'watch' : 'good',
    meaning: Math.abs(im) > RANGES.impact.good ? (im > 0 ? 'You came up through the ball.' : 'You stayed down below your start.') : 'You got back to where you started.',
    why: 'Returning the head to its address height puts the bottom of the swing back where you set it, at the ball.',
  });
  if (T.tempo != null) {
    const t = Math.round(T.tempo * 10) / 10; // judge the number the user sees
    out.push({
      key: 'tempo', name: 'Backswing : downswing', value: `${t.toFixed(1)} : 1`,
      level: t >= RANGES.tempo.goodLo && t <= RANGES.tempo.goodHi ? 'good' : t < RANGES.tempo.workLo ? 'work' : 'watch',
      meaning: t < RANGES.tempo.goodLo ? 'Your downswing is rushed compared with your backswing.' : t > RANGES.tempo.goodHi ? 'Your backswing is long compared with your downswing.' : 'Close to the 3 : 1 rhythm good players have.',
      why: 'Good players are close to 3 : 1. Most amateurs are nearer 1.5 : 1: they rush from the top.',
    });
  }
  if (T.pause != null) {
    out.push({
      key: 'pause', name: 'Time parked at the top', value: `${T.pause.toFixed(1)}× downswing`,
      level: T.pauseIsStop ? 'work' : 'good',
      meaning: T.pauseIsStop ? 'You stop at the top before starting down.' : 'A smooth change of direction.',
      why: 'A pause at the top is not the same as a slow backswing, and is worse: you lose the stretch that powers the downswing. Under about 1.4× the downswing time is a transition; above that is a stop.',
    });
  }
  return out.map((x) => ({ ...x, label: LABEL[x.level] }));
}

// ---------- recommendations ----------
const TIPS = {
  rise: {
    title: 'Keep your height going back',
    fix: 'Feel your chest stay over the ball and your trail knee keep its flex as you turn. The turn happens around your spine, not up and away from the ball.',
    drill: 'Set up with your head lightly touching an alignment stick or a friend\'s hand. Make slow backswings without moving off it, then build to half speed.',
  },
  drift: {
    title: 'Turn, don\'t slide',
    fix: 'Feel your trail hip turn behind you rather than your body moving sideways. Your head stays behind the ball.',
    drill: 'Stand an alignment stick upright just outside your trail hip. Make backswings without bumping it.',
  },
  squat_none: {
    title: 'Use your legs to start down',
    fix: 'Let your knees flex slightly and your weight move into your lead side as the downswing starts, before your arms swing down.',
    drill: 'Step drill: start with feet together, step toward the target with your lead foot as you start down, then swing through.',
  },
  squat_big: {
    title: 'Less dip in the downswing',
    fix: 'Start down by turning and shifting, not by bending lower. Feel like you stay tall through the ball.',
    drill: 'Mirror or phone check: slow swings with a line at your address head height, keeping your head no more than a couple of centimetres below it.',
  },
  impact: {
    title: 'Get back to your start position at impact',
    fix: 'Keep your posture through the ball: hips and chest stay angled toward it until after impact.',
    drill: 'Hit half shots holding your finish at hip height, checking your head is at its address height.',
  },
  tempo_fast: {
    title: 'Slow the start of your downswing',
    fix: 'Take the club back to a count of "one-two-three" and come down on "one". The backswing should take about three times as long as the downswing.',
    drill: 'Swing to a metronome app (or a three-beat count out loud), 10 slow swings, then 10 at normal speed, keeping the count.',
  },
  tempo_slow: {
    title: 'Shorten or speed up the backswing',
    fix: 'Your backswing is long for your downswing. Keep it smooth but don\'t let it drag.',
    drill: 'Swing to a three-beat count: back on "one-two-three", down on "one". Don\'t add extra beats going back.',
  },
  pause: {
    title: 'Don\'t stop at the top',
    fix: 'Let the downswing start just as the club finishes going back: your lower body starts down while your arms are still completing the backswing.',
    drill: 'Continuous swings: swing back and through without stopping, three times in a row, then hit a ball with the same rhythm.',
  },
};
// Spec priority: standing up first (thin/fat), then tempo and stopping, then the rest.
const PRIORITY = ['rise', 'tempo', 'pause', 'squat', 'drift', 'impact'];

export function recommendations(r, heightCm) {
  const card = scorecard(r, heightCm);
  const recs = [];
  for (const key of PRIORITY) {
    const c = card.find((x) => x.key === key);
    if (!c || c.level === 'good') continue;
    let tip = TIPS[key];
    if (key === 'squat') tip = r.measures.squat.pctHeight < RANGES.squatMin ? TIPS.squat_none : TIPS.squat_big;
    if (key === 'tempo') tip = Math.round(r.timing.tempo * 10) / 10 < RANGES.tempo.goodLo ? TIPS.tempo_fast : TIPS.tempo_slow;
    recs.push({ key, level: c.level, saw: `${c.name}: ${c.value}. ${c.meaning}`, why: c.why, ...tip });
  }
  return recs.sort((a, b) => LEVEL[b.level] - LEVEL[a.level]);
}

// ---------- one-sentence story ----------
export function story(r, heightCm) {
  const m = r.measures, T = r.timing, d = (p) => dist(Math.abs(p), heightCm);
  const parts = [];
  const rise = m.rise.pctHeight;
  parts.push(Math.abs(rise) < 0.2 ? 'Your head held its height going back' : rise > 0 ? `Your head rose ${d(rise)} going back` : `Your head dropped ${d(rise)} going back`);
  parts.push(m.squat.pctHeight < RANGES.squatMin ? 'barely lowered as you started down' : `dropped ${d(m.squat.pctHeight)} as you started down`);
  const im = m.impactVsAddress.pctHeight;
  parts.push(Math.abs(im) < 0.2 ? 'and was back at its starting height at impact' : `and was ${d(im)} ${im > 0 ? 'higher' : 'lower'} than at address when you hit the ball`);
  let s = `${parts[0]}, ${parts[1]}, ${parts[2]}.`;
  if (T.tempo != null) {
    const t = Math.round(T.tempo * 10) / 10;
    s += ` Tempo ${t.toFixed(1)} : 1, ${t < RANGES.tempo.goodLo ? 'quicker down than the 3 : 1 target' : t > RANGES.tempo.goodHi ? 'slower down than the 3 : 1 target' : 'close to the 3 : 1 target'}`;
    s += T.pauseIsStop ? ', with a stop at the top.' : ', with a smooth transition.';
  }
  return s;
}

// ---------- session ----------
export function sessionInsights(swings, heightCm) {
  const ok = swings.filter((s) => s.result);
  if (!ok.length) return null;
  const cards = ok.map((s) => ({ s, card: scorecard(s.result, heightCm) }));
  // How often each measure needed work.
  const counts = {};
  for (const { card } of cards) for (const c of card) if (c.level !== 'good') counts[c.key] = (counts[c.key] || 0) + 1;
  const common = PRIORITY.filter((k) => counts[k]).sort((a, b) => counts[b] - counts[a] || PRIORITY.indexOf(a) - PRIORITY.indexOf(b));
  // Best swing: fewest/least severe flags.
  const score = (card) => card.reduce((a, c) => a + LEVEL[c.level], 0);
  const best = cards.slice().sort((a, b) => score(a.card) - score(b.card))[0];
  // Focus = the recommendation for the most common issue.
  let focus = null;
  if (common.length) {
    const key = common[0];
    const example = ok.find((s) => recommendations(s.result, heightCm).some((r) => r.key === key));
    const rec = recommendations(example.result, heightCm).find((r) => r.key === key);
    focus = { ...rec, count: counts[key], of: ok.length };
  }
  const name = (k) => ({ rise: 'head rising going back', tempo: 'tempo off 3 : 1', pause: 'stopping at the top', squat: 'drop into the downswing', drift: 'head sliding toward target', impact: 'head height at impact' }[k]);
  return {
    focus,
    patterns: common.map((k) => ({ key: k, text: `${counts[k]} of ${ok.length}: ${name(k)}` })),
    best: best ? { n: best.s.n, flags: best.card.filter((c) => c.level !== 'good').length } : null,
  };
}
