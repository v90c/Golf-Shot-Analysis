// Synthetic face-on swing traces in MediaPipe landmark format, for testing the traps.
// Real-time phases are scripted; the video timeline is real time x slowMo.

const SMOOTH = (s) => s * s * (3 - 2 * s);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

function rng(seed) {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
  return { u, gauss };
}

export const DEFAULTS = {
  fps: 60, slowMo: 1, mirrored: false, scale: 1, heightCm: 178,
  width: 1080, height: 1920,
  preS: 0.6, fidget: true, addrS: 1.0, bsS: 0.30, hoverS: 0.15, dsS: 0.17, ftS: 0.5, tailS: 0.4,
  rise_cm: 1.0, squat_cm: 3.0, drift_cm: 2.0, impact_cm: -0.5, // impact_cm: head height at impact vs address
  noisePx: 0, garbage: false, ankleVis: 0.95, feetOut: false, seed: 1,
  thetaTop: 2.3, view: 'face-on',
  // pelvis, cm. hipTop_cm: at the top, + = away from target (sway; face-on).
  // hipImpact_cm: at impact; face-on + = toward target, down-the-line + = toward the ball.
  hipTop_cm: 0, hipImpact_cm: null, spineDeg: 0, spineImpactDeg: null, // DTL forward bend
};

export function makeSwing(opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const R = rng(o.seed);
  const spanPx = 0.45 * o.height * o.scale;            // ear-mid to ankle-mid at address
  const cmToPx = spanPx / (0.8 * o.heightCm);
  const ankle = { x: 0.5 * o.width, y: (o.feetOut ? 1.04 : 0.88) * o.height };
  const head0 = { x: ankle.x, y: ankle.y - spanPx };
  const armR = 0.4 * spanPx;
  const dir = 1; // target to image right in the unmirrored video

  const T = {};
  T.addr = o.preS; T.take = T.addr + o.addrS; T.top = T.take + o.bsS; T.hoverEnd = T.top + o.hoverS;
  T.impact = T.hoverEnd + o.dsS; T.ftEnd = T.impact + o.ftS; T.end = T.ftEnd + o.tailS;
  const thetaFt = Math.min(o.thetaTop * o.ftS / o.dsS, 2.6);

  function theta(r) {
    if (r < T.addr) return o.fidget ? 0.25 * Math.sin(2 * Math.PI * 2.5 * r) * (1 - r / T.addr) : 0;
    if (r < T.take) return 0;
    if (r < T.top) return o.thetaTop * SMOOTH((r - T.take) / o.bsS);
    if (r < T.hoverEnd) return o.thetaTop;
    if (r < T.impact) { const s = (r - T.hoverEnd) / o.dsS; return o.thetaTop * (1 - s * s); }
    if (r < T.ftEnd) { const s = (r - T.impact) / o.ftS; return -thetaFt * (1 - (1 - s) * (1 - s)); }
    return -thetaFt;
  }
  function headCm(r) { // {up, fwd} in cm relative to address
    const rise = o.rise_cm, low = o.rise_cm - o.squat_cm, imp = o.impact_cm;
    if (r < T.take) return { up: 0, fwd: 0 };
    if (r < T.top) { const s = SMOOTH((r - T.take) / o.bsS); return { up: rise * s, fwd: o.drift_cm * s }; }
    if (r < T.hoverEnd) return { up: rise, fwd: o.drift_cm };
    if (r < T.impact) {
      const s = (r - T.hoverEnd) / o.dsS;
      const up = s < 0.6 ? rise + (low - rise) * SMOOTH(s / 0.6) : low + (imp - low) * SMOOTH((s - 0.6) / 0.4);
      return { up, fwd: o.drift_cm * (1 - s) };
    }
    return { up: imp, fwd: 0 };
  }

  const hipImpact = o.hipImpact_cm ?? (o.view === 'face-on' ? 5 : 0);
  function hipCm(r) { // + = toward target (face-on) / toward ball (DTL)
    if (r < T.take) return 0;
    if (r < T.top) return -o.hipTop_cm * SMOOTH((r - T.take) / o.bsS);
    if (r < T.hoverEnd) return -o.hipTop_cm;
    if (r < T.impact) return -o.hipTop_cm + (hipImpact + o.hipTop_cm) * SMOOTH((r - T.hoverEnd) / o.dsS);
    return hipImpact;
  }
  const torsoPx = 0.3 * spanPx;
  const spineAt = (r) => { // DTL forward bend, degrees
    const a = o.spineDeg, b = o.spineImpactDeg ?? o.spineDeg;
    if (r < T.hoverEnd) return a;
    if (r < T.impact) return a + (b - a) * SMOOTH((r - T.hoverEnd) / o.dsS);
    return b;
  };
  const frames = [];
  const dtVideo = 1 / o.fps;
  const nFrames = Math.floor(T.end * o.slowMo / dtVideo);
  for (let k = 0; k < nFrames; k++) {
    const tv = k * dtVideo;
    const r = tv / o.slowMo;
    const th = theta(r);
    const hc = headCm(r);
    const head = { x: head0.x + dir * hc.fwd * cmToPx, y: head0.y - hc.up * cmToPx };
    const shoulder = { x: head.x, y: head.y + 0.22 * spanPx };
    let hands = { x: shoulder.x - dir * armR * Math.sin(th), y: shoulder.y + armR * Math.cos(th) };
    let vis = 0.95;
    let headN = head;
    if (o.garbage && r > T.impact + 0.12) { // tracking falls apart as the golfer turns away
      hands = { x: hands.x + (R.u() - 0.5) * spanPx, y: hands.y + (R.u() - 0.5) * spanPx };
      headN = { x: head.x + (R.u() - 0.5) * 0.3 * spanPx, y: head.y + (R.u() - 0.5) * 0.3 * spanPx };
      vis = 0.3 + 0.6 * R.u();
    }
    const lm = Array.from({ length: 33 }, () => [0.5, 0.5, 0.9]);
    const put = (i, p, dx, v = vis) => {
      const nx = o.noisePx ? R.gauss() * o.noisePx : 0, ny = o.noisePx ? R.gauss() * o.noisePx : 0;
      lm[i] = [(p.x + dx + nx) / o.width, (p.y + ny) / o.height, v];
    };
    put(7, headN, -0.04 * spanPx); put(8, headN, 0.04 * spanPx);
    put(15, hands, -0.02 * spanPx); put(16, hands, 0.02 * spanPx);
    const sh = o.view === 'face-on' ? 0.13 * spanPx : 0.01 * spanPx;
    put(11, shoulder, -sh); put(12, shoulder, sh);
    const sp = (spineAt(r) * Math.PI) / 180;
    // Pelvis anchored over the feet; down-the-line it sits back from the ball by the spine bend.
    const hip = { x: ankle.x + dir * hipCm(r) * cmToPx - (o.view === 'face-on' ? 0 : dir * Math.sin(sp) * torsoPx),
      y: shoulder.y + Math.cos(sp) * torsoPx };
    const hw = o.view === 'face-on' ? 0.08 * spanPx : 0.01 * spanPx;
    put(23, hip, -hw); put(24, hip, hw);
    const av = o.feetOut ? 0.1 : o.ankleVis;
    put(27, ankle, -0.08 * spanPx, av); put(28, ankle, 0.08 * spanPx, av);
    if (o.mirrored) {
      for (const p of lm) p[0] = 1 - p[0];
      for (const [a, b] of [[7, 8], [11, 12], [15, 16], [23, 24], [27, 28]]) [lm[a], lm[b]] = [lm[b], lm[a]];
    }
    frames.push({ t: tv, lm });
  }
  return { trace: { width: o.width, height: o.height, frames }, truth: { ...o, T } };
}
