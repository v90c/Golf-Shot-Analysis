# SwingCheck

Browser-based golf swing analyser. Drop in a video of your swing and get measurements of what your body did, plus key-position frames with reference lines.

**Your video never leaves your device.** Everything runs client-side: no upload, no server, no storage. The only network requests are the MediaPipe library, its wasm and the pose model.

## Run

Static files, ES modules, no build step. Serve the folder with any static server (modules don't load from `file://`):

```
python3 -m http.server 8000   # then open http://localhost:8000
```

GitHub Pages: publish the repo root. No custom headers needed: the wasm build is single-threaded.

## What it measures

| Measure | Definition | Why |
|---|---|---|
| Head rise | address → highest head point in the backswing (incl. hover), vertical | Standing up out of posture: the main cause of thin and fat shots |
| Head drift | address → top, toward target (face-on only; down-the-line shows "needs a face-on video") | Sliding instead of turning; costs power |
| Drop ("squat") | from that highest point down to the lowest point before impact | Good players lower in transition and then extend; none suggests an arms-only swing |
| Head at impact | impact vs address, vertical | Did you get back to where you started |
| Tempo | backswing : downswing | Near 3:1 is good; amateurs are often ~1.5:1 |
| Pause | hover ÷ downswing | Under ~1.4× is a transition; above that is a stop |

Distances are reported as a % of body height, where height ≈ address span ÷ 0.80 and span is ear-midpoint to ankle-midpoint at address. With a height entered, they are also given in approximate cm. Timing convention: backswing = takeaway → arrival at top; hover = time parked at top; downswing = end of hover → impact.

Head extremes rather than head at the top frame: the hands plateau at the top for several frames and many golfers start dropping during it, so a single-frame reading swings by ~2 cm on noise.

**Camera view** is detected from shoulder separation at address (face-on ≈ 0.25–0.3 of span, down-the-line ≈ 0). Rise, drop, impact height and tempo work in both views; drift needs face-on.

## Body checks (from the coaching checklist)

Taken from the swing characteristics coaches screen for (TPI's list), limited to the ones a
2D pose can measure from hip and shoulder midpoints. Each needs a particular camera angle:

| Check | Camera | Measure |
|---|---|---|
| Early extension | from behind | pelvis toward the ball, address to impact (% height / cm) |
| Loss of posture | from behind | forward spine bend at impact vs address (degrees) |
| Sway | face-on | pelvis away from target at the top |
| Hanging back | face-on | pelvis toward target at impact (too little) |
| Reverse spine | face-on | upper body leaning toward target at the top (degrees) |

Good / Watch / Work-on limits live in `src/coach.js` (`RANGES`) and are provisional until
checked against measured swings. Linked faults share one recommendation (standing up and
loss of posture fold into early extension). `strengths()` lists what was in range.

## Sessions

Pick several clips at once. They're ordered by the number in the file name (shot order), analysed one after another, and shown as a session: tempo and head-rise charts across swings (3:1 target and session average as reference lines), a grid of every swing's top position, and a list where you tap a swing to see its detail. Verdicts appear only where a target is established: tempo near 3:1 and pause under 1.4×. Key frames are stored as compressed images rather than canvases, because iPhone Safari limits total canvas memory.

## Reading frames

`src/decode.js`: the file is demuxed with mp4box.js and every frame is decoded with WebCodecs. There's no playback clock, so no frames are missed and it runs as fast as the phone can detect poses. The edit list is honoured (iPhone trims ~0.75 s at the start) and so is the rotation matrix. If the browser reclaims the decoder (app switched), it resumes from the last keyframe. Time-remapped files, unsupported codecs or browsers without WebCodecs fall back to the playback path in `src/pose.js`, which plays the clip slowed and pauses on each frame. Both keep the screen awake (Wake Lock) and continue when the page comes back into view.

## Phase detection (geometric)

All in `src/analysis.js`, which uses no browser APIs.

- **Hand speed** is in body-spans per second, using the video's own timestamps (fps is never assumed).
- **Near-stationary** means hand speed below `stationaryFrac` (10%) of the swing's own peak. Because it is relative to the swing, it holds across scale, fps and slow motion. This is the one tunable value.
- **Address** is the *longest* quiet run before the peak. Walking back from the peak lands on the quiet patch at the top.
- **Top** is where the hands are furthest from the address hand position.
- **Impact** comes after the top, where the hands pass closest to the address position again.
- **Hover** is the quiet run containing the top.
- **Target direction** is the way the hands travel through impact. Handedness and facing are never assumed, so mirrored front-camera video reads correctly.
- **Peak selection:** every local speed maximum is tried in time order, and the first that forms a coherent address → top → impact wins. Tracking garbage in the follow-through always comes later.
- **Smoothing** scales with how many frames the downswing spans: about 5 at 30fps, 40+ in slow motion.

### Refusals and flags

These go to the user instead of a wrong number:
- Feet out of frame, judged by low ankle visibility at address → refused.
- Tracking lost between address and impact → refused.
- Slow motion (downswing > 0.45s) → flagged. Seconds are marked as slowed; ratios still shown.
- Only address → impact is measured. The follow-through is ignored.

## Tests and validation

```
npm test                 # synthetic swings: every known trap has a test
node tools/validate.js   # real clips vs hand-measured ground truth
```

`fixtures/ground-truth.json` holds frame-by-frame hand measurements. Tolerance is ±0.5 cm and ±3 frames; the ground truth itself is ±0.3 cm and ±2 frames.

To validate on real clips:
1. Open `validate.html` and select the clips (`IMG_5776.MOV` …). It tracks each one, compares it with the ground truth and shows a pass/fail table.
2. "Download traces" saves landmark JSON (coordinates only, no video). Put the files in `fixtures/landmarks/`.
3. Run `node tools/validate.js` to re-run the analysis on them without a browser, e.g. after changing `src/analysis.js`.

## Releasing

GitHub Pages caches files for 10 minutes and the HTML `?v=` doesn't reach module imports, so on each release bump the `?v=N` on the script/style tags and on every relative `import` in `src/`.
