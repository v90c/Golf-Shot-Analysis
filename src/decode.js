// Browser-only fast path: read every frame straight from the file with WebCodecs, instead of
// playing the video slowed down. No playback clock, so no missed frames and no waiting on
// real time. Falls back (throws Unsupported) for anything it can't handle exactly; the
// caller then uses the playback path.

const MP4BOX = 'https://cdn.jsdelivr.net/npm/mp4box@2.6.0/dist/mp4box.all.mjs';

export class Unsupported extends Error {}

// Demux an MP4/MOV File into what a VideoDecoder needs.
export async function demux(file) {
  if (typeof VideoDecoder === 'undefined') throw new Unsupported('no WebCodecs');
  const { createFile, MP4BoxBuffer, DataStream, Endianness } = await import(MP4BOX);
  const buf = await file.arrayBuffer(); // stays in this tab's memory
  const mp4 = createFile();
  // Extraction must be requested inside onReady, while the buffer is being parsed.
  let info = null, track = null, failed = null;
  const samples = [];
  mp4.onError = (e) => { failed = e; };
  mp4.onReady = (i) => {
    info = i;
    track = i.videoTracks && i.videoTracks[0];
    if (!track) return;
    mp4.onSamples = (_id, _user, ss) => { samples.push(...ss); };
    mp4.setExtractionOptions(track.id, null, { nbSamples: Infinity });
    mp4.start();
  };
  mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buf, 0));
  mp4.flush();
  if (failed || !info) throw new Unsupported(`not a readable MP4/MOV${failed ? `: ${failed}` : ''}`);
  if (!track) throw new Unsupported('no video track');
  if (samples.length < track.nb_samples) throw new Unsupported(`only ${samples.length}/${track.nb_samples} frames readable`);
  const trak = mp4.getTrackById(track.id);

  let description;
  for (const entry of trak.mdia.minf.stbl.stsd.entries) {
    const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
    if (box) {
      const s = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
      box.write(s);
      description = new Uint8Array(s.buffer, 8); // drop the box header
      break;
    }
  }

  // Edit list -> presentation time offset. Only the plain case (optional leading empty edit,
  // then one normal-speed edit) is handled; time-remapped (e.g. slo-mo edited) files fall back
  // to playback, which applies the edits for us.
  // Frames outside the edit (iPhone trims ~0.75 s at the start) are never shown: skip them.
  let offsetS = 0, endS = Infinity;
  const elst = trak.edts && trak.edts.elst && trak.edts.elst.entries;
  if (elst && elst.length) {
    let delay = 0; const real = [];
    for (const e of elst) {
      if (e.media_time === -1) delay += e.segment_duration / info.timescale;
      else real.push(e);
    }
    if (real.length > 1 || (real[0] && real[0].media_rate_integer !== 1)) throw new Unsupported('edited/time-remapped video');
    if (real[0]) {
      offsetS = real[0].media_time / track.timescale - delay;
      if (real[0].segment_duration > 0) endS = delay + real[0].segment_duration / info.timescale;
    }
  }

  const config = {
    codec: track.codec.startsWith('vp08') ? 'vp8' : track.codec,
    codedWidth: track.video.width, codedHeight: track.video.height,
    description, optimizeForLatency: true,
  };
  const support = await VideoDecoder.isConfigSupported(config).catch(() => ({ supported: false }));
  if (!support.supported) throw new Unsupported(`codec ${config.codec} not supported here`);

  // Display rotation from the track matrix (16.16 fixed point): iPhone portrait is often stored
  // landscape + 90 degrees.
  const m = track.matrix || [65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000];
  const rot = ((Math.round(Math.atan2(m[1], m[0]) * 180 / Math.PI) % 360) + 360) % 360;
  if (rot % 90) throw new Unsupported('odd rotation');
  const w = track.video.width, h = track.video.height;
  return {
    config, samples, timescale: track.timescale, offsetS, endS, rotation: rot,
    width: rot % 180 ? h : w, height: rot % 180 ? w : h, codedWidth: w, codedHeight: h,
    duration: Math.min(endS, track.duration / track.timescale - offsetS),
  };
}

// Decode every frame in presentation order; onFrame(canvas, t) gets each one drawn upright.
// Recovers if the browser reclaims the decoder (e.g. app switched) by restarting from the
// last keyframe and skipping frames already done.
// maxSide: frames are drawn scaled down so their long side is at most this (the pose model
// works on a 256 px crop, so full resolution only costs time). Landmarks are normalised.
export async function decodeAll(d, onFrame, { waitIfHidden, maxSide = Infinity } = {}) {
  const sc = Math.min(1, maxSide / Math.max(d.width, d.height));
  const canvas = new OffscreenCanvas(Math.round(d.width * sc), Math.round(d.height * sc));
  const ctx = canvas.getContext('2d');
  const toT = (cts) => cts / d.timescale - d.offsetS;
  let lastT = -Infinity;

  for (let attempt = 0; attempt < 5; attempt++) {
    // Restart point: last keyframe at or before the first frame not yet processed.
    let start = 0;
    for (let i = 0; i < d.samples.length; i++) {
      if (d.samples[i].is_sync && toT(d.samples[i].cts) <= lastT) start = i;
    }
    try {
      await runDecoder(start);
      return;
    } catch (e) {
      if (e instanceof Unsupported) throw e;
      console.warn('decoder stopped, resuming', e);
      if (waitIfHidden) await waitIfHidden();
    }
  }
  throw new Error('Video decoding kept failing.');

  async function runDecoder(start) {
    const queue = [];
    let err = null, wake = null, flushed = false;
    const notify = () => { if (wake) { const w = wake; wake = null; w(); } };
    const decoder = new VideoDecoder({
      output: (f) => { queue.push(f); notify(); },
      error: (e) => { err = e; notify(); },
    });
    decoder.configure(d.config);
    let i = start;
    try {
      for (;;) {
        while (!err && i < d.samples.length && decoder.decodeQueueSize < 6 && queue.length < 6) {
          const s = d.samples[i++];
          decoder.decode(new EncodedVideoChunk({
            type: s.is_sync ? 'key' : 'delta',
            timestamp: Math.round(1e6 * s.cts / d.timescale),
            duration: Math.round(1e6 * s.duration / d.timescale),
            data: s.data,
          }));
        }
        if (!err && i >= d.samples.length && !flushed) {
          flushed = true;
          decoder.flush().then(() => { flushed = 'done'; notify(); }, (e) => { err = err || e; notify(); });
        }
        while (queue.length) {
          const f = queue.shift();
          const t = f.timestamp / 1e6 - d.offsetS;
          if (t > lastT + 1e-6 && t >= -1e-6 && t < d.endS - 1e-6) {
            if (waitIfHidden) await waitIfHidden();
            draw(f);
            await onFrame(canvas, t);
            lastT = t;
          }
          f.close();
        }
        if (err) throw err;
        if (flushed === 'done' && !queue.length) return;
        if (!queue.length) await new Promise((r) => { wake = r; setTimeout(r, 50); });
      }
    } finally {
      for (const f of queue) f.close();
      if (decoder.state !== 'closed') decoder.close();
    }
  }

  function draw(f) {
    ctx.setTransform(sc, 0, 0, sc, 0, 0);
    if (d.rotation === 90) ctx.transform(0, 1, -1, 0, d.width, 0);
    else if (d.rotation === 180) ctx.transform(-1, 0, 0, -1, d.width, d.height);
    else if (d.rotation === 270) ctx.transform(0, -1, 1, 0, 0, d.height);
    ctx.drawImage(f, 0, 0, d.codedWidth, d.codedHeight);
  }
}
