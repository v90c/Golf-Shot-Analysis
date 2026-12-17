// Browser-only: small SVG charts for the session view. One series per chart (no legend),
// dashed grey reference lines labelled with name + number, tap/hover tooltips.

const NS = 'http://www.w3.org/2000/svg';
const W = 360, H = 190, PAD = { l: 30, r: 64, t: 12, b: 24 };  // ~1:1 with a phone-width card

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.append(e);
  return e;
}

function niceStep(range) {
  const raw = range / 4, mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
}

function frame(container, { yMin, yMax, n, labels, ariaLabel, fmtTick }) {
  container.innerHTML = '';
  container.classList.add('chart');
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ariaLabel });
  container.append(svg);
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; container.append(tip);
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const X = (i) => PAD.l + (n === 1 ? pw / 2 : (i * pw) / (n - 1));
  const Y = (v) => PAD.t + ph - ((v - yMin) / (yMax - yMin)) * ph;
  const step = niceStep(yMax - yMin);
  for (let v = Math.ceil(yMin / step) * step; v <= yMax + 1e-9; v += step) {
    el('line', { x1: PAD.l, x2: W - PAD.r, y1: Y(v), y2: Y(v), class: 'grid' }, svg);
    el('text', { x: PAD.l - 6, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = fmtTick(v);
  }
  labels.forEach((lab, i) => {
    el('text', { x: X(i), y: H - 6, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = lab;
  });
  const showTip = (x, y, text) => {
    tip.textContent = text; tip.hidden = false;
    const r = svg.getBoundingClientRect(), s = r.width / W;
    tip.style.left = `${Math.min(r.width - 140, Math.max(0, x * s - 60))}px`;
    tip.style.top = `${Math.max(0, y * s - 46)}px`;
  };
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  return { svg, X, Y, showTip, pw, ph };
}

function refLines(f, refs) {
  for (const r of refs) {
    el('line', { x1: PAD.l, x2: W - PAD.r, y1: f.Y(r.value), y2: f.Y(r.value), class: 'ref' }, f.svg);
    el('text', { x: W - PAD.r + 6, y: f.Y(r.value) + 4, class: 'reflabel' }, f.svg).textContent = r.name;
  }
}

// Ordered swings: dots joined by a line.
export function dotLineChart(container, { points, refs = [], yMin = 0, yMax, fmtTick = String, ariaLabel }) {
  const vals = points.map((p) => p.value).filter((v) => v != null);
  const top = yMax ?? Math.max(...vals, ...refs.map((r) => r.value)) * 1.15;
  const f = frame(container, { yMin, yMax: top, n: points.length, labels: points.map((p) => p.label), ariaLabel, fmtTick });
  refLines(f, refs);
  let d = '';
  points.forEach((p, i) => { if (p.value != null) d += `${d ? 'L' : 'M'}${f.X(i)},${f.Y(p.value)}`; });
  el('path', { d, class: 'series-line' }, f.svg);
  points.forEach((p, i) => {
    if (p.value == null) return;
    const g = el('g', { class: 'pt', tabindex: 0 }, f.svg);
    el('circle', { cx: f.X(i), cy: f.Y(p.value), r: 14, class: 'hit' }, g);
    el('circle', { cx: f.X(i), cy: f.Y(p.value), r: 4.5, class: 'dot' }, g);
    const show = () => f.showTip(f.X(i), f.Y(p.value), p.tip);
    g.addEventListener('pointerenter', show); g.addEventListener('click', show); g.addEventListener('focus', show);
  });
}

// Signed magnitudes per swing: bars from zero, rounded data end.
export function barChart(container, { points, refs = [], fmtTick = String, ariaLabel }) {
  const vals = points.map((p) => p.value ?? 0);
  const yMax = Math.max(0.5, ...vals) * 1.2, yMin = Math.min(0, ...vals) * 1.2;
  const f = frame(container, { yMin, yMax, n: points.length, labels: points.map((p) => p.label), ariaLabel, fmtTick });
  const slot = points.length > 1 ? f.pw / (points.length - 1) : f.pw;
  const bw = Math.max(6, Math.min(26, slot * 0.6));
  el('line', { x1: PAD.l, x2: W - PAD.r, y1: f.Y(0), y2: f.Y(0), class: 'axis' }, f.svg);
  points.forEach((p, i) => {
    if (p.value == null) return;
    const x = f.X(i) - bw / 2, y0 = f.Y(0), y1 = f.Y(p.value), r = Math.min(4, Math.abs(y1 - y0));
    const up = y1 < y0;
    const dpath = up
      ? `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + bw - r}Q${x + bw},${y1} ${x + bw},${y1 + r}V${y0}Z`
      : `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + bw - r}Q${x + bw},${y1} ${x + bw},${y1 - r}V${y0}Z`;
    const g = el('g', { class: 'pt', tabindex: 0 }, f.svg);
    el('rect', { x: x - 6, y: Math.min(y0, y1) - 10, width: bw + 12, height: Math.abs(y1 - y0) + 20, class: 'hit' }, g);
    el('path', { d: dpath, class: 'bar' }, g);
    const show = () => f.showTip(f.X(i), Math.min(y0, y1), p.tip);
    g.addEventListener('pointerenter', show); g.addEventListener('click', show); g.addEventListener('focus', show);
  });
  refLines(f, refs);
}
