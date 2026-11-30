/* ---------- power: current estimate per output, as WLED estimates it ----------
   Pure. Follows WLED 16's path to the LEDs (FX_fcn.cpp show, bus_manager.cpp, colors.cpp): each pixel's colour is
   gamma-corrected (colour gamma, 2.2 by default), then faded by the global brightness linearly (color_fade, video
   mode), then BusDigital::estimateCurrent adds each LED's channel sum ("spec" model: mAPerLed at full white, WLED's
   normal setting) or its brightest channel ("ws2815": WLED's WS2815 setting, 12 mA per LED from WLED's tests), plus
   standby current. An estimate, not a measurement: the spec sheet's figure is a maximum. */

/**
 * @typedef {{ volts: number, model: 'spec' | 'ws2815', mAPerLed: number, standbyMa: number, colourGamma: number,
 *   outputFuseA: number, boardMaxA: number, supplyA: number | null }} PowerConfig
 */

/** WLED's gamma table (NeoGammaWLEDMethod::calcGammaTable). @param {number} gamma @returns {number[]} */
const gammaTables = /** @type {Record<string, number[]>} */ ({});
function gammaTable(gamma) {
  if (!gammaTables[gamma]) gammaTables[gamma] = Array.from({ length: 256 }, (_, i) => (i ? Math.floor(Math.pow(i / 255, gamma) * 255 + 0.5) : 0));
  return gammaTables[gamma];
}
/**
 * WLED's color_fade(c, amount, video = true) on one LED's channels.
 * @param {number[]} ch [r, g, b] @param {number} amount 0..255 @returns {number[]}
 */
function fadeVideo(ch, amount) {
  if (amount === 255) return ch;
  if (amount === 0 || (ch[0] | ch[1] | ch[2]) === 0) return [0, 0, 0];
  // video mode: a channel above ~25% of the brightest keeps its lowest bit set, so it never fades out (WLED ORs it in)
  const keep = (Math.max(ch[0], ch[1], ch[2]) >> 2) + 1;
  return ch.map(v => ((v * amount + 127) >> 8) | (v > keep ? 1 : 0));
}
/**
 * One LED's channels as WLED sends them: colour gamma, then color_fade(c, bri, video).
 * @param {number} c 0xRRGGBB before gamma @param {number} bri 0..255 @param {number[]} g gamma table @returns {number[]} [r, g, b]
 */
function ledChannels(c, bri, g) {
  return fadeVideo([g[(c >>> 16) & 255], g[(c >>> 8) & 255], g[c & 255]], bri);
}

/**
 * Milliamps for physical LEDs start..stop-1 of one frame.
 * @param {ArrayLike<number>} px colours as 0xRRGGBB, physical order, as the engine renders them (before gamma and
 *   brightness)
 * @param {number} start @param {number} stop
 * @param {number} bri global brightness 0..255 as WLED applies it (0 when off)
 * @param {PowerConfig} p @returns {number} whole milliamps, like WLED
 * @param {number} [abl] the brightness limiter's extra dimming for this output (255: none), applied after, as WLED
 *   does (BusDigital::applyBriLimit fades the pixels already sent)
 */
function outputMilliamps(px, start, stop, bri, p, abl = 255) {
  const g = gammaTable(p.colourGamma);
  let sum = 0;
  for (let i = start; i < stop; i++) {
    const [r, gr, b] = fadeVideo(ledChannels(px[i], bri, g), abl);
    sum += p.model === 'ws2815' ? Math.max(r, gr, b) : r + gr + b;
  }
  const active = p.model === 'ws2815' ? Math.floor(sum * 3 * 12 / 765) : Math.floor(sum * p.mAPerLed / 765);
  return active + Math.round((stop - start) * p.standbyMa);
}

/* ---------- the brightness limiter (ABL), as WLED 16 runs it ----------
   bus_manager.cpp: initializeABL sets each output's limit, applyABL runs on every frame. "total" is WLED's global
   "Maximum current" (hw.led.maxpwr): 120 mA is kept for the ESP32 and, if the estimate is over the rest, every output
   is dimmed by the same factor. "output" is its per-output limiter (each output's maxpwr, global set to 0): each output
   gets its own limit less its share of the 120 mA, and only the outputs over their limit are dimmed. The dimming is a
   video-mode fade of the frame already sent; nothing carries over to the next frame. */
const MA_FOR_ESP = 120;   // bus_manager.h, ESP32

/** @typedef {{ mode: 'off' | 'total' | 'output', maxMa: number | number[] }} Limiter maxMa: the total, or each output's limit (one for all, or one each) */

/**
 * The limiter's decision for one frame: the extra brightness for each output (255: not dimmed) and the current WLED
 * reports (_gMilliAmpsUsed). WLED's 16-bit values are kept, overflow included.
 * @param {number[]} ma each output's estimate in whole mA (outputMilliamps, BusDigital::estimateCurrent)
 * @param {number[]} lens LEDs per output
 * @param {'off' | 'total' | 'output'} mode
 * @param {number | number[]} maxMa the total (mode "total") or each output's limit (mode "output"; one number for all)
 * @returns {{ bri: number[], usedMa: number }}
 */
function limiterBri(ma, lens, mode, maxMa) {
  const bri = ma.map(() => 255);
  if (mode === 'off') return { bri, usedMa: 0 };   // WLED estimates nothing without the limiter
  const est = ma.map(v => v & 0xFFFF);                 // _milliAmpsTotal is a uint16_t
  if (mode === 'total') {
    const max = /** @type {number} */ (maxMa) & 0xFFFF;
    if (max === 0) return { bri, usedMa: 0 };          // a total of 0 means the per-output limiter; none set here
    let sum = est.reduce((a, v) => a + v, 0), newBri = 255;
    const total = lens.reduce((a, v) => a + v, 0), globalMax = max > MA_FOR_ESP ? max - MA_FOR_ESP : 1;
    if (globalMax > total) {
      if (sum > globalMax) { newBri = Math.floor(globalMax * 255 / sum) + 1; sum = globalMax; }
    } else { newBri = 1; sum = total; }
    return { bri: bri.map(() => newBri & 255), usedMa: sum & 0xFFFF };
  }
  // per output: initializeABL's limit for each, then applyBriLimit(0)
  const maxes = ma.map((_, j) => (Array.isArray(maxMa) ? maxMa[j] : maxMa) & 0xFFFF);
  const n = maxes.filter(m => m > 0).length;
  if (!n) return { bri, usedMa: 0 };
  const share = Math.floor(MA_FOR_ESP / n);
  let used = 0;
  ma.forEach((_, j) => {
    let limit = maxes[j];
    if (limit > share) limit -= share;
    if (limit < lens[j]) limit = lens[j];
    let total = est[j];
    if (total !== 0) {
      if (limit > lens[j]) {
        if (total > limit) { bri[j] = (Math.floor(limit * 255 / total) + 1) & 255; total = limit; }
      } else { bri[j] = 1; total = lens[j]; }
    }
    used += total;
  });
  return { bri, usedMa: used & 0xFFFF };
}

/**
 * The LED settings to enter in WLED so no output goes over its fuse: the per-output limiter (hw.led.maxpwr 0), each
 * output's LED current ("ledma": mA per LED, 255 for WLED's WS2815 model) and the highest "maxpwr" that keeps the
 * output within the fuse once WLED's limiter has dimmed it. The cap sits below the fuse because WLED scales an
 * estimate that includes each LED's standby current, which dimming doesn't reduce. Checked at full brightness on full
 * white and a few uniform colours, where the estimate (and so the overshoot) is largest.
 * @param {{ name: string, start: number, stop: number }[]} outputs @param {PowerConfig} p
 * @returns {{ ledma: number, outputs: { name: string, leds: number, ledma: number, maxpwr: number, fullWhite: number,
 *   limited: number, dims: boolean }[], limited: number, overBoard: boolean, overSupply: boolean }}
 */
function recommendedLimits(outputs, p) {
  const ledma = p.model === 'ws2815' ? 255 : Math.round(p.mAPerLed);
  const n = outputs.reduce((m, o) => Math.max(m, o.stop), 0), lens = outputs.map(o => o.stop - o.start);
  const frames = [0xFFFFFF, 0xE0E0E0, 0xC0C0C0, 0x808080, 0xFF0000].map(c => new Uint32Array(n).fill(c));
  const ma = frames.map(px => outputs.map(o => outputMilliamps(px, o.start, o.stop, 255, p)));
  const fuse = Math.min(65000, Math.round(p.outputFuseA * 1000));
  const caps = outputs.map(() => fuse);   // every output limited, so each takes an equal share of the ESP32's 120 mA
  // the most output j draws once dimmed, over the test frames
  const worst = j => Math.max(...frames.map((px, f) => {
    const b = limiterBri(ma[f], lens, 'output', caps).bri[j];
    return outputMilliamps(px, outputs[j].start, outputs[j].stop, 255, p, b);
  }));
  outputs.forEach((_, j) => {
    // step down quickly while over, then back up to the highest cap that fits
    for (let w = worst(j); w > fuse && caps[j] > lens[j] + 1; w = worst(j)) caps[j] -= Math.max(1, Math.floor((w - fuse) / 2));
    while (caps[j] < fuse) { caps[j]++; if (worst(j) > fuse) { caps[j]--; break; } }
  });
  const white = frames[0], bri = limiterBri(ma[0], lens, 'output', caps).bri;
  const outs = outputs.map((o, j) => ({
    name: o.name, leds: lens[j], ledma, maxpwr: caps[j], fullWhite: ma[0][j] / 1000,
    limited: outputMilliamps(white, o.start, o.stop, 255, p, bri[j]) / 1000, dims: bri[j] < 255,
  }));
  const limited = outs.reduce((a, o) => a + o.limited, 0);
  return { ledma, outputs: outs, limited, overBoard: limited > p.boardMaxA, overSupply: p.supplyA !== null && limited > p.supplyA };
}

/**
 * Amps per output and in total for one frame, with each output and the total checked against the limits. With the
 * limiter on, each output's figure is estimated again from the dimmed frame (what the LEDs then draw).
 * @param {ArrayLike<number>} px @param {{ name: string, start: number, stop: number }[]} outputs
 * @param {number} bri global brightness 0..255 @param {PowerConfig} p @param {Limiter} [lim]
 * @returns {{ outputs: { name: string, leds: number, amps: number, watts: number, overFuse: boolean, limiterBri: number }[],
 *   amps: number, watts: number, overBoard: boolean, overSupply: boolean }}
 */
function powerEstimate(px, outputs, bri, p, lim) {
  const ma = outputs.map(o => outputMilliamps(px, o.start, o.stop, bri, p));
  const abl = lim && lim.mode !== 'off'
    ? limiterBri(ma, outputs.map(o => o.stop - o.start), lim.mode, lim.maxMa).bri : outputs.map(() => 255);
  const outs = outputs.map((o, j) => {
    const amps = (abl[j] === 255 ? ma[j] : outputMilliamps(px, o.start, o.stop, bri, p, abl[j])) / 1000;
    return { name: o.name, leds: o.stop - o.start, amps, watts: amps * p.volts, overFuse: amps > p.outputFuseA, limiterBri: abl[j] };
  });
  const amps = outs.reduce((a, o) => a + o.amps, 0);
  return { outputs: outs, amps, watts: amps * p.volts, overBoard: amps > p.boardMaxA, overSupply: p.supplyA !== null && amps > p.supplyA };
}

/**
 * Peak and average current over a run of frames: steps an engine that's already set up (LED count, ledmaps, seed,
 * preset applied) one WLED frame at a time, estimating every frame as WLED would.
 * @param {{ tick(ms: number): void, render(out: Uint32Array): void }} sim
 * @param {{ name: string, start: number, stop: number }[]} outputs
 * @param {number} bri global brightness 0..255 as WLED applies it (0 when off); a preset doesn't change it mid-run
 * @param {PowerConfig} p
 * @param {{ seconds: number, frameMs: number }} run
 * @param {Limiter} [lim] the brightness limiter, if on: figures after it dims
 * @returns {{ frames: number, peak: number, avg: number, peakWatts: number,
 *   outputs: { name: string, peak: number, avg: number, overFuse: boolean }[], overBoard: boolean, overSupply: boolean }}
 */
function powerOverRun(sim, outputs, bri, p, run, lim) {
  const px = new Uint32Array(outputs.reduce((m, o) => Math.max(m, o.stop), 0));
  const frames = Math.max(1, Math.round(run.seconds * 1000 / run.frameMs));
  const peakOut = outputs.map(() => 0), sumOut = outputs.map(() => 0);
  let peak = 0, sum = 0;
  for (let f = 0; f < frames; f++) {
    sim.tick(run.frameMs); sim.render(px);
    const est = powerEstimate(px, outputs, bri, p, lim);
    est.outputs.forEach((o, j) => { sumOut[j] += o.amps; if (o.amps > peakOut[j]) peakOut[j] = o.amps; });
    sum += est.amps; if (est.amps > peak) peak = est.amps;
  }
  return {
    frames, peak, avg: sum / frames, peakWatts: peak * p.volts,
    outputs: outputs.map((o, j) => ({ name: o.name, peak: peakOut[j], avg: sumOut[j] / frames, overFuse: peakOut[j] > p.outputFuseA })),
    overBoard: peak > p.boardMaxA, overSupply: p.supplyA !== null && peak > p.supplyA,
  };
}

/**
 * The same at full white and full brightness: the most the strips can draw under this model.
 * @param {{ name: string, start: number, stop: number }[]} outputs @param {PowerConfig} p
 */
function fullWhitePower(outputs, p) {
  const n = outputs.reduce((m, o) => Math.max(m, o.stop), 0);
  return powerEstimate(new Uint32Array(n).fill(0xFFFFFF), outputs, 255, p);
}

/**
 * The most strip (inches) one output can carry within its fuse at full white: the fuse allows so many LEDs, shared
 * over the tube's strips. Each LED counts its full-white current plus standby, as WLED does.
 * @param {PowerConfig} p @param {number} strips @param {number} density LEDs per metre @returns {number}
 */
function maxStripInches(p, strips, density) {
  const perLed = (p.model === 'ws2815' ? 12 : p.mAPerLed) + p.standbyMa;
  return Math.floor(Math.floor(p.outputFuseA * 1000 / perLed) / strips) / density / 0.0254;
}
/**
 * The longest a tube section can be (whole inches, hub centre to hub centre) with its output within the fuse at full
 * white. before / after: inches at each end with no strip (half a hub plus the hub gap, or the nose / tail tip gap).
 * @param {PowerConfig} p @param {{ strips: number, density: number, before: number, after: number }} t @returns {number}
 */
function longestTube(p, t) {
  return Math.floor(maxStripInches(p, t.strips, t.density) + t.before + t.after);
}
/**
 * For a tube with a free end (the nose or the tail tip): the gap at that end (whole inches) that keeps its output
 * within the fuse at full white without shortening it. before: the inches with no strip at its other end.
 * @param {PowerConfig} p @param {{ strips: number, density: number, before: number }} t @param {number} len inches
 * @returns {number}
 */
function freeEndGap(p, t, len) {
  return Math.ceil(len - t.before - maxStripInches(p, t.strips, t.density));
}

