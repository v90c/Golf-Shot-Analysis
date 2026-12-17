// Browser-only: draw a key-position frame with reference lines.
// Coordinates come from analysis.geometry (video pixel space).

const COL = {
  height: '#ec4647',  // RED  = head height at address
  pos: '#338ced',     // BLUE = head position at address
  head: '#ffcf33', hands: 'rgba(255,255,255,0.85)', label: '#fff', good: '#55e08a',
};

// which: 'address' | 'top' | 'highest' | 'lowest' | 'impact'
// opts: { caption, footer, inset, compact }
export function drawKeyFrame(canvas, video, result, which, opts = {}) {
  const g = result.geometry;
  const span = g.span;
  // Crop around the golfer: head room above, feet below.
  const cw = Math.min(video.videoWidth, (opts.compact ? 1.0 : 1.25) * span);
  const ch = Math.min(video.videoHeight, 1.42 * span);
  const cx = Math.max(0, Math.min(video.videoWidth - cw, g.addrHead.x - cw / 2));
  const cy = Math.max(0, Math.min(video.videoHeight - ch, g.addrHead.y - 0.28 * span));
  const outW = opts.compact ? 420 : 600, scale = outW / cw;
  const bar = opts.compact ? 54 : 72;
  canvas.width = outW; canvas.height = Math.round(ch * scale) + (opts.caption ? bar : 0) + (opts.footer ? bar : 0);
  const ctx = canvas.getContext('2d');
  const top = opts.caption ? bar : 0;
  ctx.fillStyle = '#0b0f0d'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(video, cx, cy, cw, ch, 0, top, outW, Math.round(ch * scale));
  const X = (x) => (x - cx) * scale, Y = (y) => top + (y - cy) * scale;
  const line = (x1, y1, x2, y2, color) => {
    ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  };
  const yBottom = top + Math.round(ch * scale);
  line(0, Y(g.addrHead.y), outW, Y(g.addrHead.y), COL.height);
  line(X(g.addrHead.x), top, X(g.addrHead.x), yBottom, COL.pos);

  const head = which === 'address' ? g.addrHead : g.headAt[which];
  if (head) {
    ctx.strokeStyle = COL.head; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(X(head.x), Y(head.y), 0.07 * span * scale, 0, Math.PI * 2); ctx.stroke();
  }
  if (!opts.compact) {
    const ah = g.addrHands;
    ctx.strokeStyle = COL.hands; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(X(ah.x), Y(ah.y), 11, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  }
  if (opts.inset && head) drawInset(ctx, video, g, head, scale, outW, top);

  const fs = opts.compact ? 30 : 46;
  ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  if (opts.caption) {
    ctx.fillStyle = '#0b0f0d'; ctx.fillRect(0, 0, outW, bar);
    ctx.font = `700 ${fs}px system-ui, -apple-system, sans-serif`; ctx.fillStyle = '#ffd84d';
    ctx.fillText(opts.caption, 12, bar / 2);
  }
  if (opts.footer) {
    ctx.fillStyle = '#0b0f0d'; ctx.fillRect(0, yBottom, outW, bar);
    ctx.font = `700 ${fs}px system-ui, -apple-system, sans-serif`; ctx.fillStyle = '#8fe3a8';
    ctx.fillText(opts.footer, 12, yBottom + bar / 2);
  }
}

function drawInset(ctx, video, g, head, mainScale, canvasW, top) {
  const size = 170, z = 3 * mainScale;     // 3x the main view
  const src = size / z;                    // source square (video px)
  const sx = g.addrHead.x - src / 2, sy = g.addrHead.y - src / 2;
  const ox = canvasW - size - 10, oy = top + 10;
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, size, size); ctx.clip();
  ctx.drawImage(video, sx, sy, src, src, ox, oy, size, size);
  const X = (x) => ox + (x - sx) * z, Y = (y) => oy + (y - sy) * z;
  ctx.lineWidth = 2;
  ctx.strokeStyle = COL.height; ctx.beginPath(); ctx.moveTo(ox, Y(g.addrHead.y)); ctx.lineTo(ox + size, Y(g.addrHead.y)); ctx.stroke();
  ctx.strokeStyle = COL.pos; ctx.beginPath(); ctx.moveTo(X(g.addrHead.x), oy); ctx.lineTo(X(g.addrHead.x), oy + size); ctx.stroke();
  ctx.strokeStyle = COL.head; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(X(head.x), Y(head.y), 6, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.strokeRect(ox, oy, size, size);
  ctx.font = '700 24px system-ui, sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
  ctx.fillText('head 3× zoom', ox + size - 6, oy + size - 6);
}

// Render to a compressed image: many canvases at once exhaust iPhone canvas memory.
export function canvasToImg(canvas, alt) {
  return new Promise((resolve) => canvas.toBlob((b) => {
    const img = new Image(); img.alt = alt; img.decoding = 'async';
    img.src = URL.createObjectURL(b); resolve(img);
  }, 'image/jpeg', 0.82));
}
