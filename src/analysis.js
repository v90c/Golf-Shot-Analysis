// SwingCheck analysis core. Pure JS: no DOM, no browser APIs. Runs in node for tests.
//
// Input: a pose trace
//   { width, height, frames: [{ t: seconds (video timeline), lm: [[x, y, vis] x33] | null }] }
//   x, y are MediaPipe normalised image coords (0..1, may fall outside when extrapolated).
//
// Phase detection is geometric (see README "Phase detection"). The one tunable is
// STATIONARY_FRAC: "near-stationary" = hand speed below that fraction of the swing's own
// peak hand speed. Relative to the swing itself, so it is scale-, fps- and slo-mo-free.

export const LM = { L_EAR: 7, R_EAR: 8, L_SHOULDER: 11, R_SHOULDER: 12, L_WRIST: 15, R_WRIST: 16, L_HIP: 23, R_HIP: 24, L_ANKLE: 27, R_ANKLE: 28 };

export const CONFIG = {
  stationaryFrac: 0.10,   // near-stationary threshold, fraction of peak hand speed
  minVis: 0.5,            // landmark visibility to trust a head point
  minWristVis: 0,         // keep occluded wrists: down-the-line hides the hands at address (vis ~0.1)
                          // but MediaPipe's inferred positions stay steady; despike handles glitches
  minAnkleVis: 0.5,       // below this at address = feet out of frame -> refuse
  maxGapFrames: 3,        // interpolate dropouts up to this many frames
  minAddressFrames: 3,
  minSwingSpans: 0.25,    // top must be at least this far (in body spans) from address hands
  minTrackedFrac: 0.8,    // fraction of address->impact frames that must have a pose
  slowMoDownswingS: 0.45, // a real downswing is never slower than this
  faceOnShoulderSep: 0.15, // shoulder width in image / span at address: face-on ~0.25-0.3, down-the-line ~0
  pauseRatio: 1.4,        // hover / downswing above this = a stop, not a transition
  spanToHeight: 0.80,     // ear-mid to ankle-mid at address ~ 0.80 x standing height
};

export class SwingError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// ---------- small helpers ----------
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function median(xs) {
  const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
const medianPt = (pts) => {
  const p = pts.filter(Boolean);
  return p.length ? { x: median(p.map((q) => q.x)), y: median(p.map((q) => q.y)) } : null;
};

function pointFrom(lm, a, b, minVis, W, H) {
  if (!lm) return null;
  const A = lm[a], B = lm[b];
  if (!A || !B || A[2] < minVis || B[2] < minVis) return null;
  return { x: ((A[0] + B[0]) / 2) * W, y: ((A[1] + B[1]) / 2) * H };
}

// Linear interpolation across short gaps (by time). Longer gaps stay null.
function fillGaps(pts, t, maxGap) {
  const out = pts.slice();
  let i = 0;
  while (i < out.length) {
    if (out[i]) { i++; continue; }
    let j = i;
    while (j < out.length && !out[j]) j++;
    if (i > 0 && j < out.length && j - i <= maxGap) {
      const a = out[i - 1], b = out[j], ta = t[i - 1], tb = t[j];
      for (let k = i; k < j; k++) {
        const f = (t[k] - ta) / (tb - ta);
        out[k] = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, interp: true };
      }
    }
    i = j;
  }
  return out;
}

// Single-frame spikes (tracker jumping to the wrong limb): replace with neighbour mean.
function despike(pts, limit) {
  const out = pts.slice();
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    if (!a || !p || !b) continue;
    if (dist(a, p) > limit && dist(p, b) > limit && dist(a, b) < limit) out[i] = mid(a, b);
  }
  return out;
}

// Centred moving average over +/-k frames, only across present points.
function smooth(pts, k) {
  return pts.map((p, i) => {
    if (!p) return null;
    let sx = 0, sy = 0, n = 0;
    for (let j = Math.max(0, i - k); j <= Math.min(pts.length - 1, i + k); j++) {
      if (pts[j]) { sx += pts[j].x; sy += pts[j].y; n++; }
    }
    return { x: sx / n, y: sy / n };
  });
}

// Runs of consecutive true values: [{start, end}] inclusive.
function runs(flags, from, to) {
  const out = [];
  let s = -1;
  for (let i = from; i <= to; i++) {
    if (flags[i] && s < 0) s = i;
    if ((!flags[i] || i === to) && s >= 0) {
      out.push({ start: s, end: flags[i] ? i : i - 1 });
      s = -1;
    }
  }
  return out;
}

// ---------- main ----------
export function analyseSwing(trace, opts = {}) {
  const C = { ...CONFIG, ...(opts.config || {}) };
  const { width: W, height: H } = trace;
  const frames = trace.frames.filter((f) => Number.isFinite(f.t)).sort((a, b) => a.t - b.t);
  const n = frames.length;
  if (n < 10) throw new SwingError('TOO_SHORT', 'Not enough video frames to analyse.');
  const t = frames.map((f) => f.t);
  if (!frames.some((f) => f.lm)) throw new SwingError('NO_POSE', 'No golfer was detected in this video.');

  const head0 = frames.map((f) => pointFrom(f.lm, LM.L_EAR, LM.R_EAR, C.minVis, W, H));
  const hands0 = frames.map((f) => pointFrom(f.lm, LM.L_WRIST, LM.R_WRIST, C.minWristVis, W, H));
  const ankle0 = frames.map((f) => pointFrom(f.lm, LM.L_ANKLE, LM.R_ANKLE, 0, W, H));

  // Preliminary body span (for normalising speed before address is known).
  const span0 = median(head0.map((h, i) => (h && ankle0[i] ? dist(h, ankle0[i]) : null)));
  if (!span0) throw new SwingError('NO_POSE', 'Could not see the golfer\'s head and feet together.');

  const head = fillGaps(head0, t, C.maxGapFrames);
  const hands = despike(fillGaps(hands0, t, C.maxGapFrames), 0.3 * span0);

  // Smoothing is scaled to the swing, not the frame rate: pass 1 uses minimal smoothing,
  // pass 2 picks k from how many frames the downswing spans (5 at 30fps, 40 in slo-mo).
  let D = detect(1);
  const dsFrames = Math.max(1, D.P.impact - D.P.hoverEnd);
  const k2 = Math.min(4, Math.max(1, Math.round(dsFrames / 8)));
  if (k2 !== 1) { try { D = detect(k2); } catch { /* keep pass 1 */ } }
  const kHead = Math.min(3, Math.floor(Math.max(1, D.P.impact - D.P.hoverEnd) / 10));
  const headK = smooth(head, kHead);               // squat minimum + impact head
  const headTopS = smooth(head, Math.max(1, kHead)); // head at the top (slow there)
  const { speed, handsP } = D;

  function detect(k) {
    const handsS = smooth(hands, k);
    const handsP = smooth(hands, Math.max(0, k - 1));
    // Hand speed in body-spans per second (timestamps from the video, never assumed fps).
    const speed = handsS.map((p, i) => {
      const a = handsS[i - 1], b = handsS[i + 1];
      if (!p || !a || !b) return null;
      return dist(a, b) / (t[i + 1] - t[i - 1]) / span0;
    });
    // Every local maximum, in time order. Follow-through tracking garbage produces bigger
    // bogus peaks AFTER the swing, so the earliest coherent address->top->impact wins.
    const peaks = [];
    for (let i = 1; i < n - 1; i++) {
      if (speed[i] && speed[i] >= (speed[i - 1] ?? 0) && speed[i] >= (speed[i + 1] ?? 0)) peaks.push(i);
    }
    let lastErr = null;
    const why = {};
    for (const pk of peaks) {
      let P;
      try { P = findPhases(pk, speed, handsP); } catch (e) { lastErr = e; why[e.message] = (why[e.message] || 0) + 1; continue; }
      // Refine to the true maximum inside this downswing.
      let best = P.peak;
      const lim = Math.min(n - 1, P.impact + Math.max(2, Math.round(0.25 * (P.impact - P.top))));
      for (let i = P.top + 1; i <= lim; i++) if (speed[i] != null && speed[i] > speed[best]) best = i;
      if (best !== P.peak) { try { P = findPhases(best, speed, handsP); } catch { /* keep */ } }
      return { P, speed, handsP };
    }
    const valid = speed.filter((x) => x != null);
    const diag = {
      frames: n, handsSeen: hands0.filter(Boolean).length, headSeen: head0.filter(Boolean).length,
      peaksTried: peaks.length, maxSpeed: valid.length ? Math.max(...valid) : null, rejections: why,
    };
    const err = lastErr && lastErr.code === 'NO_IMPACT' ? lastErr : new SwingError('NO_SWING',
      'Couldn\'t find a full swing: a still setup, then backswing, then the hands returning to the ball. Make sure the clip starts before you take the club back and includes impact.');
    err.diagnostics = diag;
    throw err;
  }

  function findPhases(peak, speed, handsP) {
    const thr = C.stationaryFrac * speed[peak];
    const still = speed.map((s) => s != null && s < thr);

    // Address = LONGEST quiet run before the peak (not the nearest: that is the top).
    const cands = runs(still, 0, peak - 1).filter((r) => r.end - r.start + 1 >= C.minAddressFrames);
    if (!cands.length) throw new SwingError('NO_ADDRESS', 'Could not find a still address position before the swing.');
    const addr = cands.reduce((best, r) => (t[r.end] - t[r.start] > t[best.end] - t[best.start] ? r : best));
    const takeaway = addr.end;
    const idx = []; for (let i = addr.start; i <= addr.end; i++) idx.push(i);
    const addrHands = medianPt(idx.map((i) => hands[i]));
    if (!addrHands) throw new SwingError('NO_ADDRESS', 'Hands not visible at address.');

    // Top = hands furthest from address hand position, between takeaway and peak.
    let top = -1, dTop = -1;
    for (let i = takeaway + 1; i <= peak; i++) {
      if (handsP[i]) { const d = dist(handsP[i], addrHands); if (d > dTop) { dTop = d; top = i; } }
    }
    if (top < 0 || dTop < C.minSwingSpans * span0) throw new SwingError('NO_SWING', 'No backswing found.');

    // Impact = after the top, where the hands pass closest to address again.
    let impact = -1;
    for (let i = top + 1; i < n; i++) {
      if (!handsP[i]) continue;
      const d = dist(handsP[i], addrHands);
      if (d > 0.5 * dTop) continue;
      let best = i, bd = d;
      for (let j = i + 1; j < n && handsP[j]; j++) {
        const dj = dist(handsP[j], addrHands);
        if (dj < bd) { bd = dj; best = j; } else if (dj > bd + 0.05 * dTop) break;
      }
      impact = best;
      break;
    }
    if (impact < 0) throw new SwingError('NO_IMPACT', 'Could not find impact (hands never returned to the ball).');
    // Coherence: the peak belongs to the downswing, the top is the furthest point of the
    // whole address->impact stretch, and the hands really come back to the ball.
    if (peak <= top || peak > impact + Math.max(2, Math.round(0.25 * (impact - top)))) {
      throw new SwingError('NO_SWING', 'Speed peak is not in the downswing.');
    }
    for (let i = top + 1; i < impact; i++) {
      if (handsP[i] && dist(handsP[i], addrHands) > dTop * 1.02) throw new SwingError('NO_SWING', 'Top is not the furthest point.');
    }
    if (dist(handsP[impact], addrHands) > 0.3 * dTop) throw new SwingError('NO_IMPACT', 'Hands never came back to the ball.');

    // Hover = the quiet run containing (or touching) the top.
    let hs = top, he = top;
    const seed = still[top] ? top : still[top - 1] ? top - 1 : still[top + 1] ? top + 1 : -1;
    if (seed >= 0) {
      hs = he = seed;
      while (hs - 1 > takeaway && still[hs - 1]) hs--;
      while (he + 1 < impact && still[he + 1]) he++;
      hs = Math.min(hs, top); he = Math.max(he, top);
    }
    return { addr, takeaway, addrHands, top, dTop, impact, hoverStart: hs, hoverEnd: he, peak, thr };
  }

  const P = D.P;

  // ---------- refusals: only trust address -> impact ----------
  const addrIdx = []; for (let i = P.addr.start; i <= P.addr.end; i++) addrIdx.push(i);
  const ankleVis = median(addrIdx.map((i) => {
    const lm = frames[i].lm; return lm ? Math.min(lm[LM.L_ANKLE][2], lm[LM.R_ANKLE][2]) : null;
  }));
  const ankleY = median(addrIdx.map((i) => {
    const lm = frames[i].lm; return lm ? Math.max(lm[LM.L_ANKLE][1], lm[LM.R_ANKLE][1]) : null;
  }));
  if (ankleVis == null || ankleVis < C.minAnkleVis || ankleY > 1.0) {
    throw new SwingError('FEET_OUT_OF_FRAME',
      'Feet are not clearly in frame. Measurements are scaled by head-to-ankle height, so they would be wrong. Re-film with the whole body in shot.');
  }
  let tracked = 0;
  for (let i = P.takeaway; i <= P.impact; i++) if (hands0[i] && head0[i]) tracked++;
  if (tracked / (P.impact - P.takeaway + 1) < C.minTrackedFrac) {
    throw new SwingError('TRACKING_LOST', 'Body tracking dropped out during the swing. Try brighter light or a plainer background.');
  }

  const addrHead = medianPt(addrIdx.map((i) => head[i]));

  // Camera view. Face-on shows both shoulders apart; down-the-line overlaps them. Drift toward
  // the target is only measurable face-on (down-the-line, the target is into the screen).
  const shoulderSep = median(addrIdx.map((i) => {
    const lm = frames[i].lm; return lm ? Math.abs(lm[LM.L_SHOULDER][0] - lm[LM.R_SHOULDER][0]) * W : null;
  }));
  const addrAnkle = medianPt(addrIdx.map((i) => ankle0[i]));
  const span = dist(addrHead, addrAnkle);
  const sepRatio = shoulderSep == null ? null : shoulderSep / span;
  const view = sepRatio != null && sepRatio < C.faceOnShoulderSep ? 'down-the-line' : 'face-on';
  const viewAmbiguous = sepRatio != null && Math.abs(sepRatio - C.faceOnShoulderSep) < 0.06;
  if (!headTopS[P.top] || !headK[P.impact]) throw new SwingError('TRACKING_LOST', 'Head not visible at the top or impact.');

  // Target direction = way the hands travel through impact. Handedness/facing never assumed,
  // which also makes every reading mirror-proof (front camera).
  const a = hands[P.impact - 1] || hands[P.impact], b = hands[P.impact + 1] || hands[P.impact];
  let dx = b.x - a.x;
  if (Math.abs(dx) < 1e-6) dx = hands[P.impact].x - hands[P.top].x;
  const targetSign = dx >= 0 ? 1 : -1;

  // ---------- measurements (fractions of address span; y is down in images) ----------
  // Head extremes, not head at one instant: the hands plateau at the top for several frames
  // and many golfers start dropping during that plateau, so "head at the top frame" depends
  // on which plateau frame noise picks. Highest point in the backswing (incl. hover), then
  // the lowest point from there to impact, are stable.
  let hiY = Infinity, hiIdx = P.takeaway;
  for (let i = P.takeaway; i <= Math.max(P.top, P.hoverEnd); i++) {
    if (headTopS[i] && headTopS[i].y < hiY) { hiY = headTopS[i].y; hiIdx = i; }
  }
  let lowY = -Infinity, lowIdx = hiIdx;
  for (let i = hiIdx; i <= P.impact; i++) if (headK[i] && headK[i].y > lowY) { lowY = headK[i].y; lowIdx = i; }
  const spans = {
    rise: (addrHead.y - hiY) / span,                                 // + = head went up (highest in backswing)
    drift: ((headTopS[P.top].x - addrHead.x) * targetSign) / span,   // + = toward target
    squat: (lowY - hiY) / span,                                      // + = dropped from that high point
    impactVsAddress: (addrHead.y - headK[P.impact].y) / span,     // + = higher than address
  };
  const heightCm = opts.heightCm > 0 ? opts.heightCm : null;
  const measures = {};
  if (view !== 'face-on') spans.drift = null;
  for (const [k, v] of Object.entries(spans)) {
    if (v == null) { measures[k] = null; continue; }
    measures[k] = {
      spans: v,
      pctHeight: v * C.spanToHeight * 100,
      cm: heightCm ? v * C.spanToHeight * heightCm : null,
    };
  }

  // ---------- body: pelvis and torso (the checks coaches make from each camera angle) ----------
  // Hip and shoulder midpoints, median of 3 frames around each key moment. Visibility is not
  // gated: down-the-line the far hip is hidden but MediaPipe's inferred midpoint is steady.
  const ptAt = (i, a, b) => medianPt([i - 1, i, i + 1].filter((j) => j >= 0 && j < n)
    .map((j) => pointFrom(frames[j].lm, a, b, 0, W, H)));
  const hipAddr = medianPt(addrIdx.map((i) => pointFrom(frames[i].lm, LM.L_HIP, LM.R_HIP, 0, W, H)));
  const shAddr = medianPt(addrIdx.map((i) => pointFrom(frames[i].lm, LM.L_SHOULDER, LM.R_SHOULDER, 0, W, H)));
  const hipTop = ptAt(P.top, LM.L_HIP, LM.R_HIP), shTop = ptAt(P.top, LM.L_SHOULDER, LM.R_SHOULDER);
  const hipImp = ptAt(P.impact, LM.L_HIP, LM.R_HIP), shImp = ptAt(P.impact, LM.L_SHOULDER, LM.R_SHOULDER);
  // Torso angle from vertical, degrees; + = shoulders ahead of hips in direction `sign`.
  const torsoDeg = (sh, hip, sign) => (sh && hip ? (Math.atan2((sh.x - hip.x) * sign, hip.y - sh.y) * 180) / Math.PI : null);
  const mk = (v) => (v == null ? null : { spans: v, pctHeight: v * C.spanToHeight * 100, cm: heightCm ? v * C.spanToHeight * heightCm : null });
  const body = { earlyExtension: null, postureLossDeg: null, spineAddrDeg: null, sway: null, hipShift: null, tiltTopDeg: null };
  if (hipAddr && shAddr) {
    if (view === 'down-the-line') {
      // The ball side is the way the spine leans at address (shoulders out over the ball).
      const ballSign = Math.sign(shAddr.x - hipAddr.x) || Math.sign(P.addrHands.x - hipAddr.x) || 1;
      // Early extension: pelvis moves toward the ball by impact (TPI: "any forward movement
      // of the pelvis toward the ball").
      if (hipImp) body.earlyExtension = mk(((hipImp.x - hipAddr.x) * ballSign) / span);
      // Loss of posture: forward spine bend at impact vs address (+ = stood up).
      body.spineAddrDeg = torsoDeg(shAddr, hipAddr, ballSign);
      const imp = torsoDeg(shImp, hipImp, ballSign);
      if (imp != null) body.postureLossDeg = body.spineAddrDeg - imp;
    } else {
      // Sway: pelvis moves away from the target in the backswing.
      if (hipTop) body.sway = mk(((hipTop.x - hipAddr.x) * -targetSign) / span);
      // Hip shift: pelvis toward the target at impact (too little = hanging back).
      if (hipImp) body.hipShift = mk(((hipImp.x - hipAddr.x) * targetSign) / span);
      // Reverse spine: upper body leaning toward the target at the top.
      body.tiltTopDeg = torsoDeg(shTop, hipTop, targetSign);
    }
  }

  // ---------- timing ----------
  const backswing = t[P.hoverStart] - t[P.takeaway];
  const hover = t[P.hoverEnd] - t[P.hoverStart];
  const downswing = t[P.impact] - t[P.hoverEnd];
  const slowMo = downswing > C.slowMoDownswingS;
  const tempo = downswing > 0 ? backswing / downswing : null;
  const pause = downswing > 0 ? hover / downswing : null;

  // Head height through the swing for charting: % of height above address, from just before
  // takeaway to just after impact (time relative to takeaway).
  const series = { t: [], up: [] };
  const toPct = (spansV) => spansV * C.spanToHeight * 100;
  for (let i = 0; i < n; i++) {
    if (t[i] < t[P.takeaway] - 0.25 || t[i] > t[P.impact] + 0.05 || !headTopS[i]) continue;
    series.t.push(t[i] - t[P.takeaway]);
    series.up.push(toPct((addrHead.y - headTopS[i].y) / span));
  }

  const at = (i) => ({ index: i, t: t[i] });
  return {
    ok: true,
    phases: {
      addressStart: at(P.addr.start), takeaway: at(P.takeaway), top: at(P.top),
      hoverStart: at(P.hoverStart), hoverEnd: at(P.hoverEnd), highest: at(hiIdx), lowest: at(lowIdx),
      impact: at(P.impact), peakSpeed: at(P.peak),
    },
    measures,
    body,
    series,
    timing: {
      backswingS: backswing, hoverS: hover, downswingS: downswing,
      tempo, pause, pauseIsStop: pause != null && pause > C.pauseRatio,
      secondsReliable: !slowMo,
    },
    flags: { slowMo, targetSign, view, viewAmbiguous, shoulderSepRatio: sepRatio, heightCmUsed: heightCm },
    geometry: {
      // pixel coords for drawing reference lines
      addrHead, addrAnkle, addrHands: P.addrHands, span,
      headAt: { top: headTopS[P.top], highest: headTopS[hiIdx], impact: headK[P.impact], lowest: headK[lowIdx] },
      handsAt: { top: handsP[P.top], impact: handsP[P.impact] },
    },
    debug: { peakSpeedSpansPerS: speed[P.peak], stationaryThreshold: P.thr, span0, frameCount: n, smoothing: { hands: k2, head: kHead } },
  };
}
