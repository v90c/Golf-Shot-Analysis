// Pure: order clips and summarise a session of analysed swings. Testable in node.

// "IMG_5908.mov" before "IMG_5910.mov" before "IMG_10001.mov": phone file numbers follow
// shot order. Ties fall back to the file's timestamp, then selection order.
export function orderFiles(files) {
  const num = (f) => { const m = f.name.match(/(\d+)(?!.*\d)/); return m ? +m[1] : null; };
  return files.map((f, i) => ({ f, i })).sort((a, b) => {
    const na = num(a.f), nb = num(b.f);
    if (na != null && nb != null && na !== nb) return na - nb;
    if ((a.f.lastModified || 0) !== (b.f.lastModified || 0)) return (a.f.lastModified || 0) - (b.f.lastModified || 0);
    return a.i - b.i;
  }).map((x) => x.f);
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Verdicts only where the target is established: tempo near 3:1, pause under 1.4x.
export function tempoVerdict(tempo) {
  if (tempo == null) return null;
  tempo = Math.round(tempo * 10) / 10; // judge the number the user sees
  if (tempo >= 2.5 && tempo <= 3.5) return { level: 'good', text: 'Near 3 : 1' };
  if (tempo < 2.5) return { level: 'warn', text: 'Below 3 : 1' };
  return { level: 'warn', text: 'Above 3 : 1' };
}
export function pauseVerdict(pause, isStop) {
  if (pause == null) return null;
  return isStop ? { level: 'warn', text: 'A stop at the top' } : { level: 'good', text: 'Smooth transition' };
}

// swings: [{ result } | { error }] in session order.
export function summarise(swings) {
  const ok = swings.filter((s) => s.result);
  const stat = (get) => {
    const v = ok.map((s) => get(s.result)).filter((x) => x != null && Number.isFinite(x));
    return v.length ? { mean: mean(v), min: Math.min(...v), max: Math.max(...v), n: v.length } : null;
  };
  const tempo = stat((r) => r.timing.tempo);
  const pause = stat((r) => r.timing.pause);
  return {
    total: swings.length, measured: ok.length, failed: swings.length - ok.length,
    tempo, pause,
    rise: stat((r) => r.measures.rise.pctHeight), riseCm: stat((r) => r.measures.rise.cm),
    squat: stat((r) => r.measures.squat.pctHeight), squatCm: stat((r) => r.measures.squat.cm),
    stops: ok.filter((s) => s.result.timing.pauseIsStop).length,
    slowMo: ok.some((s) => s.result.flags.slowMo),
    tempoVerdict: tempo ? tempoVerdict(tempo.mean) : null,
  };
}
