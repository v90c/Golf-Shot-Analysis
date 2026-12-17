// Browser-only: draw a key-position frame with reference lines.
// Coordinates come from analysis.geometry (video pixel space).

const CONNECTIONS = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [7, 8],
];

const COL = {
  ref: 'rgba(255,255,255,0.9)', head: '#ffcf33', hands: '#5ad1ff', skel: 'rgba(255,255,255,0.35)',
  good: '#55e08a', label: '#fff',
};

// which: 'address' | 'top' | 'lowest' | 'impact'
export function drawKeyFrame(canvas, video, result, which, lm, caption) {
  const g = result.geometry;
  const span = g.span;
  // Crop around the golfer: head room above, feet below, one-span-ish wide.
  const cw = Math.min(video.videoWidth, 1.25 * span);
  const ch = Math.min(video.videoHeight, 1.5 * span);
  const cx = Math.max(0, Math.min(video.videoWidth - cw, g.addrHead.x - cw / 2));
  const cy = Math.max(0, Math.min(video.videoHeight - ch, g.addrHead.y - 0.3 * span));
  const outW = 600, scale = outW / cw;
  canvas.width = outW; canvas.height = Math.round(ch * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, cx, cy, cw, ch, 0, 0, canvas.width, canvas.height);
  const X = (x) => (x - cx) * scale, Y = (y) => (y - cy) * scale;

  // Skeleton (faint)
  if (lm) {
    ctx.strokeStyle = COL.skel; ctx.lineWidth = 2;
    for (const [a, b] of CONNECTIONS) {
      const A = lm[a], B = lm[b];
      if (!A || !B || A[2] < 0.3 || B[2] < 0.3) continue;
      ctx.beginPath();
      ctx.moveTo(X(A[0] * video.videoWidth), Y(A[1] * video.videoHeight));
      ctx.lineTo(X(B[0] * video.videoWidth), Y(B[1] * video.videoHeight));
      ctx.stroke();
    }
  }

  const head = which === 'address' ? g.addrHead : g.headAt[which];
  const dashed = (x1, y1, x2, y2, color = COL.ref) => {
    ctx.save(); ctx.setLineDash([8, 6]); ctx.strokeStyle = color; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore();
  };
  // Address head height + address head line, and ground line at the ankles.
  dashed(0, Y(g.addrHead.y), canvas.width, Y(g.addrHead.y));
  dashed(X(g.addrHead.x), 0, X(g.addrHead.x), canvas.height);
  dashed(0, Y(g.addrAnkle.y), canvas.width, Y(g.addrAnkle.y), 'rgba(255,255,255,0.4)');
  // Address hand position
  const ah = g.addrHands;
  ctx.strokeStyle = COL.hands; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(X(ah.x), Y(ah.y), 10, 0, Math.PI * 2); ctx.stroke();
  // Head now
  if (head) {
    ctx.strokeStyle = COL.head; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(X(head.x), Y(head.y), 0.07 * span * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(head.x) - 6, Y(head.y)); ctx.lineTo(X(head.x) + 6, Y(head.y)); ctx.stroke();
  }
  // Target arrow (face-on only: down-the-line the target is into the screen)
  if (result.flags.view === 'face-on') {
    const ty = canvas.height - 18, tx = canvas.width / 2, dir = result.flags.targetSign;
    ctx.strokeStyle = COL.good; ctx.fillStyle = COL.good; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(tx - 40 * dir, ty); ctx.lineTo(tx + 40 * dir, ty); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tx + 48 * dir, ty); ctx.lineTo(tx + 36 * dir, ty - 7); ctx.lineTo(tx + 36 * dir, ty + 7); ctx.fill();
    ctx.font = '600 14px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('target', tx, ty - 10);
  }

  // Head inset: 3x zoom so centimetre movements are visible.
  if (head) drawInset(ctx, video, g, head, scale, canvas.width);

  if (caption) {
    ctx.font = '700 22px system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, canvas.width, 36);
    ctx.fillStyle = COL.label; ctx.fillText(caption, 12, 26);
  }
}

function drawInset(ctx, video, g, head, mainScale, canvasW) {
  const size = 170, z = 3 * mainScale;     // 3x the main view
  const src = size / z;                    // source square (video px)
  const sx = g.addrHead.x - src / 2, sy = g.addrHead.y - src / 2;
  const ox = canvasW - size - 10, oy = 46;
  ctx.save();
  ctx.beginPath(); ctx.rect(ox, oy, size, size); ctx.clip();
  ctx.drawImage(video, sx, sy, src, src, ox, oy, size, size);
  const X = (x) => ox + (x - sx) * z, Y = (y) => oy + (y - sy) * z;
  ctx.setLineDash([6, 4]); ctx.strokeStyle = COL.ref; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(ox, Y(g.addrHead.y)); ctx.lineTo(ox + size, Y(g.addrHead.y)); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(X(g.addrHead.x), oy); ctx.lineTo(X(g.addrHead.x), oy + size); ctx.stroke();
  ctx.setLineDash([]); ctx.strokeStyle = COL.head; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(X(head.x), Y(head.y), 6, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2; ctx.strokeRect(ox, oy, size, size);
}
