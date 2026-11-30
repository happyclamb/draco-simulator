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
 * One LED's channels as WLED sends them: colour gamma, then color_fade(c, bri, video).
 * @param {number} c 0xRRGGBB before gamma @param {number} bri 0..255 @param {number[]} g gamma table @returns {number[]} [r, g, b]
 */
function ledChannels(c, bri, g) {
  const ch = [g[(c >>> 16) & 255], g[(c >>> 8) & 255], g[c & 255]];
  if (bri === 255) return ch;
  if (bri === 0 || (ch[0] | ch[1] | ch[2]) === 0) return [0, 0, 0];
  const keep = (Math.max(ch[0], ch[1], ch[2]) >> 2) + 1;   // video mode: channels above ~25% of the brightest stay lit
  return ch.map(v => ((v * bri + 127) >> 8) + (v > keep ? 1 : 0));
}

/**
 * Milliamps for physical LEDs start..stop-1 of one frame.
 * @param {ArrayLike<number>} px colours as 0xRRGGBB, physical order, as the engine renders them (before gamma and
 *   brightness)
 * @param {number} start @param {number} stop
 * @param {number} bri global brightness 0..255 as WLED applies it (0 when off)
 * @param {PowerConfig} p @returns {number} whole milliamps, like WLED
 */
function outputMilliamps(px, start, stop, bri, p) {
  const g = gammaTable(p.colourGamma);
  let sum = 0;
  for (let i = start; i < stop; i++) {
    const [r, gr, b] = ledChannels(px[i], bri, g);
    sum += p.model === 'ws2815' ? Math.max(r, gr, b) : r + gr + b;
  }
  const active = p.model === 'ws2815' ? Math.floor(sum * 3 * 12 / 765) : Math.floor(sum * p.mAPerLed / 765);
  return active + Math.round((stop - start) * p.standbyMa);
}

/**
 * Amps per output and in total for one frame, with each output and the total checked against the limits.
 * @param {ArrayLike<number>} px @param {{ name: string, start: number, stop: number }[]} outputs
 * @param {number} bri global brightness 0..255 @param {PowerConfig} p
 * @returns {{ outputs: { name: string, leds: number, amps: number, watts: number, overFuse: boolean }[],
 *   amps: number, watts: number, overBoard: boolean, overSupply: boolean }}
 */
function powerEstimate(px, outputs, bri, p) {
  const outs = outputs.map(o => {
    const amps = outputMilliamps(px, o.start, o.stop, bri, p) / 1000;
    return { name: o.name, leds: o.stop - o.start, amps, watts: amps * p.volts, overFuse: amps > p.outputFuseA };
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
 * @returns {{ frames: number, peak: number, avg: number, peakWatts: number,
 *   outputs: { name: string, peak: number, avg: number, overFuse: boolean }[], overBoard: boolean, overSupply: boolean }}
 */
function powerOverRun(sim, outputs, bri, p, run) {
  const px = new Uint32Array(outputs.reduce((m, o) => Math.max(m, o.stop), 0));
  const frames = Math.max(1, Math.round(run.seconds * 1000 / run.frameMs));
  const peakOut = outputs.map(() => 0), sumOut = outputs.map(() => 0);
  let peak = 0, sum = 0;
  for (let f = 0; f < frames; f++) {
    sim.tick(run.frameMs); sim.render(px);
    let amps = 0;
    outputs.forEach((o, j) => {
      const a = outputMilliamps(px, o.start, o.stop, bri, p) / 1000;
      amps += a; sumOut[j] += a; if (a > peakOut[j]) peakOut[j] = a;
    });
    sum += amps; if (amps > peak) peak = amps;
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

