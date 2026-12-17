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
  // Body checks from the TPI swing characteristics coaches screen for. Provisional.
  earlyExt: { good: 2.0, work: 4.0 },        // pelvis toward ball by impact, % height (DTL)
  postureLoss: { good: 6, work: 12 },        // spine more upright at impact, degrees (DTL)
  sway: { good: 1.5, work: 3.0 },            // pelvis away from target at top, % height (face-on)
  hipShift: { work: 0.5, good: 1.5 },        // pelvis toward target at impact, % height (face-on)
  reverseSpine: { good: 3, work: 8 },        // upper body leaning toward target at top, degrees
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
    key: 'rise', group: 'Backswing', name: 'Head rise going back',
    praise: 'You kept your height going back, so the club can return to the ball without you having to dip.', value: rise >= 0 ? `up ${d(rise)}` : `down ${d(rise)}`,
    level: rise > RANGES.rise.work ? 'work' : rise > RANGES.rise.good ? 'watch' : 'good',
    meaning: rise > RANGES.rise.good ? 'You stood up out of your posture.' : 'You kept your height.',
    why: 'Standing up out of posture is the most common cause of thin and fat shots: the club climbs with your head and you have to dive back down to find the ball.',
  });
  if (m.drift) {
    const dr = m.drift.pctHeight;
    out.push({
      key: 'drift', group: 'Backswing', name: 'Head drift toward target',
      praise: 'Your head stayed put going back: you turned rather than slid.', value: `${d(Math.abs(dr))} ${dr >= 0 ? 'toward' : 'away from'} target`,
      level: dr > RANGES.drift.work ? 'work' : dr > RANGES.drift.good ? 'watch' : 'good',
      meaning: dr > RANGES.drift.good ? 'You slid toward the target instead of turning.' : 'You turned without sliding.',
      why: 'Sliding toward the target in the backswing instead of turning costs power and makes contact inconsistent.',
    });
  }
  const sq = m.squat.pctHeight;
  out.push({
    key: 'squat', group: 'Downswing and impact', name: 'Drop into the downswing',
    praise: 'A healthy drop as you started down: you used the ground, not just your arms.', value: `down ${d(sq)}`,
    level: sq < RANGES.squatMin ? 'work' : sq > RANGES.squat.work ? 'work' : sq > RANGES.squat.good ? 'watch' : 'good',
    meaning: sq < RANGES.squatMin ? 'No drop: the swing is mostly arms.' : sq > RANGES.squat.good ? 'A big dip: more than you need.' : 'A healthy drop as you start down.',
    why: 'Good players lower slightly as they start down, then extend through the ball. No drop usually means an arms-only swing; too much means diving at the ball.',
  });
  const im = m.impactVsAddress.pctHeight;
  out.push({
    key: 'impact', group: 'Downswing and impact', name: 'Head at impact vs address',
    praise: 'Your head was back at its address height at impact, so the low point of the swing is where you set it.', value: Math.abs(im) < 0.05 ? 'same height' : `${d(Math.abs(im))} ${im > 0 ? 'higher' : 'lower'}`,
    level: Math.abs(im) > RANGES.impact.work ? 'work' : Math.abs(im) > RANGES.impact.good ? 'watch' : 'good',
    meaning: Math.abs(im) > RANGES.impact.good ? (im > 0 ? 'You came up through the ball.' : 'You stayed down below your start.') : 'You got back to where you started.',
    why: 'Returning the head to its address height puts the bottom of the swing back where you set it, at the ball.',
  });
  const B = r.body || {};
  if (B.earlyExtension) {
    const e = B.earlyExtension.pctHeight;
    out.push({
      key: 'earlyExt', group: 'Downswing and impact', name: 'Hips toward the ball (early extension)',
      value: e >= 0 ? `${d(e)} closer by impact` : `${d(-e)} further back`,
      level: e > RANGES.earlyExt.work ? 'work' : e > RANGES.earlyExt.good ? 'watch' : 'good',
      meaning: e > RANGES.earlyExt.good ? 'Your hips moved in toward the ball as you came down.' : 'Your hips stayed back as you came down.',
      why: 'Coaches call this early extension; it is the most common fault they see (about two golfers in three). Hips moving toward the ball crowd the arms, so you stand up and flip your hands: blocks, hooks and thin shots.',
      praise: 'Your hips stayed back through the ball: no early extension, the most common fault in golf.',
    });
  }
  if (B.postureLossDeg != null) {
    const pl = B.postureLossDeg;
    out.push({
      key: 'posture', group: 'Downswing and impact', name: 'Spine angle at impact',
      value: pl >= 0 ? `${pl.toFixed(0)}° more upright than address` : `${(-pl).toFixed(0)}° more bent than address`,
      level: pl > RANGES.postureLoss.work ? 'work' : pl > RANGES.postureLoss.good ? 'watch' : 'good',
      meaning: pl > RANGES.postureLoss.good ? 'You came up out of your posture before impact.' : 'You kept the forward bend you set up with.',
      why: 'Keeping the forward bend from address through impact keeps the club on the same plane and the bottom of the swing at the ball. Coming up out of it is called loss of posture.',
      praise: 'You held your spine angle from address to impact.',
    });
  }
  if (B.sway) {
    const sw = B.sway.pctHeight;
    out.push({
      key: 'sway', group: 'Backswing', name: 'Hips sliding away from target',
      value: sw > 0 ? `${d(sw)} away from target` : `${d(-sw)} toward target`,
      level: sw > RANGES.sway.work ? 'work' : sw > RANGES.sway.good ? 'watch' : 'good',
      meaning: sw > RANGES.sway.good ? 'Your hips slid away from the target instead of turning.' : 'Your hips turned without sliding back.',
      why: 'A sway moves the centre of your swing away from the ball, so you have to slide back to hit it. Timing that every time is hard: fat shots and pushes.',
      praise: 'Your hips turned in place going back, with no sway.',
    });
  }
  if (B.tiltTopDeg != null) {
    const tl = B.tiltTopDeg;
    out.push({
      key: 'reverseSpine', group: 'Backswing', name: 'Upper body at the top',
      value: tl > 0 ? `leaning ${tl.toFixed(0)}° toward target` : `leaning ${(-tl).toFixed(0)}° away from target`,
      level: tl > RANGES.reverseSpine.work ? 'work' : tl > RANGES.reverseSpine.good ? 'watch' : 'good',
      meaning: tl > RANGES.reverseSpine.good ? 'Your upper body leaned toward the target at the top (reverse spine).' : 'Your upper body stayed behind the ball at the top.',
      why: 'Leaning toward the target at the top (reverse spine angle) makes you fall back through impact. It is also the swing fault most linked to lower back pain.',
      praise: 'Your upper body stayed behind the ball at the top, the position that protects your back.',
    });
  }
  if (B.hipShift) {
    const hs = B.hipShift.pctHeight;
    out.push({
      key: 'hipShift', group: 'Downswing and impact', name: 'Hips toward target at impact',
      value: hs >= 0 ? `${d(hs)} toward target` : `${d(-hs)} away from target`,
      level: hs < RANGES.hipShift.work ? 'work' : hs < RANGES.hipShift.good ? 'watch' : 'good',
      meaning: hs < RANGES.hipShift.good ? 'You stayed on your back foot through impact (hanging back).' : 'You moved onto your lead side by impact.',
      why: 'Good players shift their weight onto the lead side before impact. Staying back makes the club bottom out behind the ball: fat and thin shots, weak slices.',
      praise: 'You got onto your lead side by impact.',
    });
  }
  if (T.tempo != null) {
    const t = Math.round(T.tempo * 10) / 10; // judge the number the user sees
    out.push({
      key: 'tempo', group: 'Rhythm', name: 'Backswing : downswing',
      praise: `Tempo ${t.toFixed(1)} : 1, the rhythm good players have.`, value: `${t.toFixed(1)} : 1`,
      level: t >= RANGES.tempo.goodLo && t <= RANGES.tempo.goodHi ? 'good' : t < RANGES.tempo.workLo ? 'work' : 'watch',
      meaning: t < RANGES.tempo.goodLo ? 'Your downswing is rushed compared with your backswing.' : t > RANGES.tempo.goodHi ? 'Your backswing is long compared with your downswing.' : 'Close to the 3 : 1 rhythm good players have.',
      why: 'Good players are close to 3 : 1. Most amateurs are nearer 1.5 : 1: they rush from the top.',
    });
  }
  if (T.pause != null) {
    out.push({
      key: 'pause', group: 'Rhythm', name: 'Time parked at the top',
      praise: 'A smooth change of direction at the top, with no stop.', value: `${T.pause.toFixed(1)}× downswing`,
      level: T.pauseIsStop ? 'work' : 'good',
      meaning: T.pauseIsStop ? 'You stop at the top before starting down.' : 'A smooth change of direction.',
      why: 'A pause at the top is not the same as a slow backswing, and is worse: you lose the stretch that powers the downswing. Under about 1.4× the downswing time is a transition; above that is a stop.',
    });
  }
  return out.map((x) => ({ ...x, label: LABEL[x.level], ...explainRow(x.key, r, heightCm) }));
}

// ---------- plain-English explanations: the good range and how each number was measured ----------
function explainRow(key, r, heightCm) {
  const d = (p) => dist(p, heightCm), R = RANGES, T = r.timing, B = r.body || {};
  const s2 = (x) => `${x.toFixed(2)} s`;
  const slow = r.flags.slowMo ? ' This video is slow motion, so the seconds are slowed down, but the ratio is still right.' : '';
  switch (key) {
    case 'rise': return {
      range: `Good: rising less than ${d(R.rise.good)}. Work on it above ${d(R.rise.work)}.`,
      how: 'We track the midpoint of your ears. This is the highest your head got between starting the backswing and the top, compared with where it was at address.',
    };
    case 'drift': return {
      range: `Good: less than ${d(R.drift.good)}. Work on it above ${d(R.drift.work)}.`,
      how: 'Sideways position of your head at the top compared with address. Only possible on a face-on video, where sideways in the picture is toward the target.',
    };
    case 'squat': return {
      range: `Good: a drop of ${d(R.squatMin)} to ${d(R.squat.good)}. Less means arms only; more than ${d(R.squat.work)} is diving.`,
      how: 'From the highest point of your head in the backswing down to its lowest point before impact.',
    };
    case 'impact': return {
      range: `Good: within ${d(R.impact.good)} of address. Work on it beyond ${d(R.impact.work)}.`,
      how: 'Height of your head in the impact frame (hands back at the ball) compared with address.',
    };
    case 'earlyExt': return {
      range: `Good: less than ${d(R.earlyExt.good)} toward the ball. Work on it above ${d(R.earlyExt.work)}.`,
      how: 'We track the midpoint of your hips. This is how far it moved toward the ball between address and impact. Coaches check it by drawing a line down your backside at address and watching whether you move off it.',
    };
    case 'posture': {
      const a = B.spineAddrDeg, i = a != null && B.postureLossDeg != null ? a - B.postureLossDeg : null;
      return {
        range: `Good: within ${R.postureLoss.good}° of address. Work on it above ${R.postureLoss.work}°.`,
        how: a != null && i != null
          ? `The line from your hips to your shoulders leans ${a.toFixed(0)}° forward at address and ${i.toFixed(0)}° at impact. The difference is how much you stood up.`
          : 'The forward lean of the line from your hips to your shoulders, at impact compared with address.',
      };
    }
    case 'sway': return {
      range: `Good: less than ${d(R.sway.good)}. Work on it above ${d(R.sway.work)}.`,
      how: 'Sideways position of the midpoint of your hips at the top compared with address, away from the target.',
    };
    case 'reverseSpine': return {
      range: `Good: upper body upright or leaning away from the target. Watch above ${R.reverseSpine.good}° toward it, work on it above ${R.reverseSpine.work}°.`,
      how: 'Angle of the line from your hips to your shoulders at the top, compared with straight up.',
    };
    case 'hipShift': return {
      range: `Good: at least ${d(R.hipShift.good)} toward the target. Below ${d(R.hipShift.work)} is hanging back.`,
      how: 'How far the midpoint of your hips moved toward the target between address and impact.',
    };
    case 'tempo': return {
      range: `Good: ${R.tempo.goodLo} to ${R.tempo.goodHi} : 1. Below ${R.tempo.workLo} : 1 is rushed.`,
      how: `Backswing ${s2(T.backswingS)} (start of takeaway to the top) ÷ downswing ${s2(T.downswingS)} (top to impact) = ${(T.backswingS / T.downswingS).toFixed(1)}. A pause at the top is not counted in either.${slow}`,
    };
    case 'pause': return {
      range: `Good: under ${R.pause}× the downswing time (a transition). Above that is a stop.`,
      how: `Your hands were parked at the top for ${s2(T.hoverS)}; your downswing took ${s2(T.downswingS)}. ${s2(T.hoverS)} ÷ ${s2(T.downswingS)} = ${(T.hoverS / T.downswingS).toFixed(1)}×.${slow}`,
    };
    default: return {};
  }
}

// ---------- "What this shows" for each chart ----------
const fmtS = (v, heightCm) => dist(v, heightCm, true);

// Head height through one swing.
export function explainHeadChart(r, heightCm) {
  const S = r.series, P = r.phases, t0 = P.takeaway.t;
  const at = (t) => { let b = 0; S.t.forEach((x, k) => { if (Math.abs(x - (t - t0)) < Math.abs(S.t[b] - (t - t0))) b = k; }); return S.up[b]; };
  const hi = at(P.highest.t), lo = at(P.lowest.t), im = at(P.impact.t);
  return [
    'The blue line follows your head from address (left) to impact (right). The orange line at 0 is where your head started.',
    `Going back it went up to ${fmtS(hi, heightCm)} at the top${hi > RANGES.rise.good ? ': that rise is you standing up' : ': you kept your height'}.`,
    `Starting down it dropped to ${fmtS(lo, heightCm)} (the "Low" marker), then was at ${fmtS(im, heightCm)} at impact.`,
    'What good looks like: a nearly flat line going back, a small dip as you start down, and back close to 0 at impact.',
  ];
}

// Tempo across a session. swings: [{ n, result? }]
export function explainTempoChart(swings) {
  const ok = swings.filter((s) => s.result && s.result.timing.tempo != null);
  if (!ok.length) return [];
  const v = ok.map((s) => ({ n: s.n, t: s.result.timing.tempo }));
  const avg = v.reduce((a, x) => a + x.t, 0) / v.length;
  const best = v.slice().sort((a, b) => Math.abs(a.t - 3) - Math.abs(b.t - 3))[0];
  const inRange = v.filter((x) => x.t >= RANGES.tempo.goodLo && x.t <= RANGES.tempo.goodHi).length;
  const out = [
    `Each dot is one swing, numbered 1, 2, 3… in the order you hit them. The higher the dot, the longer your backswing took compared with your downswing.`,
    `Orange line: the 3 : 1 target. Green line: your average, ${avg.toFixed(1)} : 1. Dots below the orange line mean you rushed down from the top.`,
    `${inRange} of ${v.length} swing${v.length > 1 ? 's were' : ' was'} in the good range (${RANGES.tempo.goodLo}–${RANGES.tempo.goodHi}). Closest to 3 : 1: swing ${best.n} at ${best.t.toFixed(1)} : 1.`,
  ];
  if (v.length > 2) {
    const sd = Math.sqrt(v.reduce((a, x) => a + (x.t - avg) ** 2, 0) / v.length);
    out.push(sd < 0.3 ? 'Your rhythm was consistent from swing to swing: a good base to build on.' : 'Your rhythm changed a lot from swing to swing. Being consistent matters as much as hitting 3 : 1.');
  }
  return out;
}

// Head rise across a session.
export function explainRiseChart(swings, heightCm) {
  const ok = swings.filter((s) => s.result);
  if (!ok.length) return [];
  const v = ok.map((s) => ({ n: s.n, p: s.result.measures.rise.pctHeight }));
  const worst = v.slice().sort((a, b) => b.p - a.p)[0], best = v.slice().sort((a, b) => a.p - b.p)[0];
  const good = v.filter((x) => x.p <= RANGES.rise.good).length;
  return [
    'Each bar is one swing, in the order you hit them. The bar shows how far your head rose from address to the top of the backswing. 0 means it held its height.',
    `Good is under ${dist(RANGES.rise.good, heightCm)}. ${good} of ${v.length} swing${v.length > 1 ? 's were' : ' was'} under that.`,
    v.length > 1 ? `Most rise: swing ${worst.n} (${dist(worst.p, heightCm)}). Least: swing ${best.n} (${dist(best.p, heightCm)}).` : `This swing: ${dist(worst.p, heightCm)}.`,
  ];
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
  earlyExt: {
    title: 'Keep your hips back as you come down',
    fix: 'Feel your backside stay against an imaginary wall behind you all the way to impact. Your hips turn open, they don\'t move toward the ball. This also stops you standing up out of your posture.',
    drill: 'Wall drill: set up with your backside just touching a wall (or a chair back). Make slow swings to impact keeping your lead buttock on the wall as you turn through.',
  },
  posture: {
    title: 'Stay in your posture through impact',
    fix: 'Keep your chest pointing down at the ball until after it\'s gone. Feel like you hit the ball while still bent over, and only stand up in the finish.',
    drill: 'Half swings at 50% speed holding the finish at hip height: check your chest still faces the ground. Then build up speed.',
  },
  sway: {
    title: 'Turn your hips, don\'t slide them',
    fix: 'Feel your trail hip turn back behind you while your trail knee stays flexed over your trail foot. Weight goes into the inside of the trail foot, not the outside.',
    drill: 'Stand an alignment stick (or umbrella) upright just outside your trail hip. Make backswings turning without touching it.',
  },
  reverseSpine: {
    title: 'Keep your upper body behind the ball',
    fix: 'At the top your chest should be over your trail leg, slightly tilted away from the target. Let your lead shoulder go down and across, not your upper body toward the target.',
    drill: 'Set up with a slight tilt away from the target (trail shoulder lower). Make slow backswings checking in a mirror that your head stays behind the ball.',
  },
  hipShift: {
    title: 'Get onto your lead side',
    fix: 'Start the downswing with a small shift of your hips toward the target, before you turn. At impact most of your weight should be on your lead foot.',
    drill: 'Step drill: start with feet together, step toward the target with your lead foot as you start down, then swing through.',
  },
  pause: {
    title: 'Don\'t stop at the top',
    fix: 'Let the downswing start just as the club finishes going back: your lower body starts down while your arms are still completing the backswing.',
    drill: 'Continuous swings: swing back and through without stopping, three times in a row, then hit a ball with the same rhythm.',
  },
};
// Spec priority: standing up first (thin/fat), then tempo and stopping, then the rest.
// Body faults first (they cause the head moves), then head, then rhythm.
const PRIORITY = ['earlyExt', 'posture', 'sway', 'reverseSpine', 'hipShift', 'rise', 'tempo', 'pause', 'squat', 'drift', 'impact'];
// Faults that share one fix: show the first; fold the others into it.
const LINKED = { posture: 'earlyExt', rise: 'earlyExt' };

export function recommendations(r, heightCm) {
  const card = scorecard(r, heightCm);
  const recs = [];
  const flagged = new Set(card.filter((c) => c.level !== 'good').map((c) => c.key));
  for (const key of PRIORITY) {
    const c = card.find((x) => x.key === key);
    if (!c || c.level === 'good') continue;
    if (LINKED[key] && flagged.has(LINKED[key])) {
      const host = recs.find((x) => x.key === LINKED[key]);
      if (host) { host.saw += ` ${c.name}: ${c.value}.`; continue; }
    }
    let tip = TIPS[key];
    if (key === 'squat') tip = r.measures.squat.pctHeight < RANGES.squatMin ? TIPS.squat_none : TIPS.squat_big;
    if (key === 'tempo') tip = Math.round(r.timing.tempo * 10) / 10 < RANGES.tempo.goodLo ? TIPS.tempo_fast : TIPS.tempo_slow;
    recs.push({ key, level: c.level, saw: `${c.name}: ${c.value}. ${c.meaning}`, why: c.why, ...tip });
  }
  return recs.sort((a, b) => LEVEL[b.level] - LEVEL[a.level]);
}

// ---------- what went well ----------
export function strengths(r, heightCm) {
  return scorecard(r, heightCm).filter((c) => c.level === 'good').map((c) => ({ key: c.key, text: c.praise }));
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
  const B = r.body || {};
  if (B.earlyExtension && B.earlyExtension.pctHeight > RANGES.earlyExt.good) s += ` Your hips moved ${d(B.earlyExtension.pctHeight)} toward the ball by impact.`;
  if (B.sway && B.sway.pctHeight > RANGES.sway.good) s += ` Your hips slid ${d(B.sway.pctHeight)} away from the target going back.`;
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
  // Consistent strengths: good in at least 70% of measured swings.
  const goodCount = {};
  for (const { card } of cards) for (const c of card) if (c.level === 'good') goodCount[c.key] = (goodCount[c.key] || 0) + 1;
  const praise = {};
  for (const { card } of cards) for (const c of card) praise[c.key] = c.praise;
  const strong = Object.keys(goodCount).filter((k) => goodCount[k] / ok.length >= 0.7)
    .map((k) => ({ key: k, text: praise[k], count: goodCount[k], of: ok.length }));
  const name = (k) => ({ earlyExt: 'hips moving toward the ball', posture: 'coming out of posture', sway: 'hips sliding away from target', reverseSpine: 'leaning toward target at the top', hipShift: 'hanging back at impact', rise: 'head rising going back', tempo: 'tempo off 3 : 1', pause: 'stopping at the top', squat: 'drop into the downswing', drift: 'head sliding toward target', impact: 'head height at impact' }[k]);
  return {
    strengths: strong,
    focus,
    patterns: common.map((k) => ({ key: k, text: `${counts[k]} of ${ok.length}: ${name(k)}` })),
    best: best ? { n: best.s.n, flags: best.card.filter((c) => c.level !== 'good').length } : null,
  };
}
