// Browser-only: small SVG charts. Styled after the reference the user chose: blue series,
// solid coloured reference lines (orange target, green average) named in a legend below,
// a y-axis title, tap/hover tooltips.

const NS = 'http://www.w3.org/2000/svg';
const W = 360, H = 214, PAD = { l: 46, r: 12, t: 12, b: 40 };
const TICK_Y = H - 24, XTITLE_Y = H - 3;  // ~1:1 with a phone-width card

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

function frame(container, { yMin, yMax, n, labels, ariaLabel, fmtTick, yTitle, xTitle }) {
  container.innerHTML = '';
  container.classList.add('chart');
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ariaLabel });
  container.append(svg);
  const tip = document.createElement('div'); tip.className = 'tip'; tip.hidden = true; container.append(tip);
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const X = (i) => PAD.l + ((i + 0.5) * pw) / n; // each swing centred in its own slot
  const Y = (v) => PAD.t + ph - ((v - yMin) / (yMax - yMin)) * ph;
  const step = niceStep(yMax - yMin);
  for (let v = Math.ceil(yMin / step) * step; v <= yMax + 1e-9; v += step) {
    el('line', { x1: PAD.l, x2: W - PAD.r, y1: Y(v), y2: Y(v), class: 'grid' }, svg);
    el('text', { x: PAD.l - 6, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = fmtTick(v);
  }
  labels.forEach((lab, i) => {
    el('line', { x1: X(i), x2: X(i), y1: PAD.t, y2: PAD.t + ph, class: 'vgrid' }, svg);
    el('text', { x: X(i), y: TICK_Y, class: 'tick', 'text-anchor': 'middle' }, svg).textContent = lab;
  });
  if (yTitle) yAxisTitle(svg, yTitle, PAD.t + ph / 2);
  if (xTitle) xAxisTitle(svg, xTitle);
  const showTip = (x, y, text) => {
    tip.textContent = text; tip.hidden = false;
    const r = svg.getBoundingClientRect(), s = r.width / W;
    tip.style.left = `${Math.min(r.width - 140, Math.max(0, x * s - 60))}px`;
    tip.style.top = `${Math.max(0, y * s - 46)}px`;
  };
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
  return { svg, X, Y, showTip, pw, ph };
}

function xAxisTitle(svg, text) {
  el('text', { x: PAD.l + (W - PAD.l - PAD.r) / 2, y: XTITLE_Y, class: 'ytitle', 'text-anchor': 'middle' }, svg).textContent = text;
}
function yAxisTitle(svg, text, cy) {
  el('text', { x: 11, y: cy, class: 'ytitle', 'text-anchor': 'middle', transform: `rotate(-90 11 ${cy})` }, svg).textContent = text;
}

// refs: [{ value, name, color: 'target' | 'avg' | undefined }]. Coloured refs go in the legend.
function refLines(f, refs) {
  for (const r of refs) {
    el('line', { x1: PAD.l, x2: W - PAD.r, y1: f.Y(r.value), y2: f.Y(r.value), class: r.color ? `ref ${r.color}` : 'ref' }, f.svg);
  }
}

// Legend under the chart: the series first, then each reference line.
export function legend(container, items) {
  const box = document.createElement('div'); box.className = 'legend';
  for (const it of items) {
    const s = document.createElement('span');
    const k = document.createElement('i'); k.className = `lk ${it.color}`;
    s.append(k, it.name); box.append(s);
  }
  container.append(box);
}

// Ordered swings: dots joined by a line.
export function dotLineChart(container, { points, xTitle = 'swing, in order through the session', refs = [], yMin = 0, yMax, fmtTick = String, ariaLabel, yTitle, seriesName }) {
  const vals = points.map((p) => p.value).filter((v) => v != null);
  const top = yMax ?? Math.max(...vals, ...refs.map((r) => r.value)) * 1.15;
  const f = frame(container, { yMin, yMax: top, n: points.length, labels: points.map((p) => p.label), ariaLabel, fmtTick, yTitle, xTitle });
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
  if (seriesName) legend(container, [{ name: seriesName, color: 'series' }, ...refs.filter((r) => r.color)]);
}

// Signed magnitudes per swing: bars from zero, rounded data end.
export function barChart(container, { points, xTitle = 'swing, in order through the session', refs = [], fmtTick = String, ariaLabel, yTitle, seriesName }) {
  const vals = points.map((p) => p.value ?? 0);
  const yMax = Math.max(0.5, ...vals) * 1.2, yMin = Math.min(0, ...vals) * 1.2;
  const f = frame(container, { yMin, yMax, n: points.length, labels: points.map((p) => p.label), ariaLabel, fmtTick, yTitle, xTitle });
  const slot = f.pw / points.length;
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
  if (seriesName) legend(container, [{ name: seriesName, color: 'series' }, ...refs.filter((r) => r.color)]);
}

// A continuous series over time with labelled phase markers and a crosshair tooltip.
export function timeLineChart(container, { xs, ys, markers = [], refs = [], fmtTick = String, tip, ariaLabel, yTitle, seriesName }) {
  const lo = Math.min(0, ...ys), hi = Math.max(0, ...ys);
  const padV = Math.max(0.3, (hi - lo) * 0.18);
  const yMin = lo - padV, yMax = hi + padV;
  const x0 = xs[0], x1 = xs[xs.length - 1];
  container.innerHTML = ''; container.classList.add('chart');
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': ariaLabel });
  container.append(svg);
  const tipEl = document.createElement('div'); tipEl.className = 'tip'; tipEl.hidden = true; container.append(tipEl);
  const pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
  const X = (x) => PAD.l + ((x - x0) / (x1 - x0)) * pw;
  const Y = (v) => PAD.t + ph - ((v - yMin) / (yMax - yMin)) * ph;
  const step = niceStep(yMax - yMin);
  for (let v = Math.ceil(yMin / step) * step; v <= yMax + 1e-9; v += step) {
    el('line', { x1: PAD.l, x2: W - PAD.r, y1: Y(v), y2: Y(v), class: 'grid' }, svg);
    el('text', { x: PAD.l - 6, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, svg).textContent = fmtTick(v);
  }
  // Labels under the plot; when two markers sit close, push them apart (end / start anchored).
  markers.forEach((m, i) => {
    el('line', { x1: X(m.x), x2: X(m.x), y1: PAD.t, y2: PAD.t + ph, class: 'marker' }, svg);
    const prev = markers[i - 1], next = markers[i + 1];
    const near = (a) => a && Math.abs(X(a.x) - X(m.x)) < 44;
    const atEdge = X(m.x) > W - PAD.r - 22;
    const anchor = near(next) || atEdge ? 'end' : near(prev) ? 'start' : 'middle';
    const dx = atEdge ? Math.min(3, W - X(m.x) - 2) : anchor === 'end' ? 3 : anchor === 'start' ? -3 : 0;
    el('text', { x: X(m.x) + dx, y: TICK_Y, class: 'tick', 'text-anchor': anchor }, svg).textContent = m.name;
  });
  if (yTitle) yAxisTitle(svg, yTitle, PAD.t + ph / 2);
  xAxisTitle(svg, 'swing phase, address to impact');
  for (const r of refs) {
    el('line', { x1: PAD.l, x2: W - PAD.r, y1: Y(r.value), y2: Y(r.value), class: r.color ? `ref ${r.color}` : 'ref' }, svg);
  }
  el('path', { d: xs.map((x, i) => `${i ? 'L' : 'M'}${X(x)},${Y(ys[i])}`).join(''), class: 'series-line' }, svg);
  for (const m of markers) {
    const i = xs.reduce((b, x, k) => (Math.abs(x - m.x) < Math.abs(xs[b] - m.x) ? k : b), 0);
    el('circle', { cx: X(xs[i]), cy: Y(ys[i]), r: 4.5, class: 'dot' }, svg);
  }
  const cross = el('line', { y1: PAD.t, y2: PAD.t + ph, class: 'cross', visibility: 'hidden' }, svg);
  const dot = el('circle', { r: 5, class: 'dot', visibility: 'hidden' }, svg);
  const move = (ev) => {
    const r = svg.getBoundingClientRect(), s = r.width / W;
    const x = x0 + (((ev.clientX - r.left) / s - PAD.l) / pw) * (x1 - x0);
    const i = xs.reduce((b, v, k) => (Math.abs(v - x) < Math.abs(xs[b] - x) ? k : b), 0);
    cross.setAttribute('x1', X(xs[i])); cross.setAttribute('x2', X(xs[i])); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', X(xs[i])); dot.setAttribute('cy', Y(ys[i])); dot.setAttribute('visibility', 'visible');
    tipEl.textContent = tip(xs[i], ys[i]); tipEl.hidden = false;
    tipEl.style.left = `${Math.min(r.width - 140, Math.max(0, X(xs[i]) * s - 60))}px`;
    tipEl.style.top = `${Math.max(0, Y(ys[i]) * s - 46)}px`;
  };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { tipEl.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); });
  svg.style.touchAction = 'pan-y';
  if (seriesName) legend(container, [{ name: seriesName, color: 'series' }, ...refs.filter((r) => r.color)]);
}
