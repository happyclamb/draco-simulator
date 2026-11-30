// The power estimate (src/power.js): WLED's current model from bus_manager.cpp (BusDigital::estimateCurrent and
// setPixelColor), with the limits from src/sculpture.json.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { SRC } = require('./harness');

const P = new Function(fs.readFileSync(path.join(SRC, 'power.js'), 'utf8') + '\nreturn { outputMilliamps, powerEstimate, fullWhitePower, longestTube, freeEndGap, powerOverRun, limiterBri, recommendedLimits };')();
const cfg = (over = {}) => Object.assign({ volts: 12, model: 'spec', mAPerLed: 25, standbyMa: 1, colourGamma: 2.2, outputFuseA: 10, boardMaxA: 50, supplyA: null }, over);
const frame = (n, c) => new Uint32Array(n).fill(c);

test('WLED\'s normal model: channel sum × mA per LED ÷ 765, plus standby, in whole milliamps', () => {
  assert.strictEqual(P.outputMilliamps(frame(100, 0xFFFFFF), 0, 100, 255, cfg()), 100 * 25 + 100, 'full white: 25 mA + 1 mA each');
  assert.strictEqual(P.outputMilliamps(frame(100, 0x000000), 0, 100, 255, cfg()), 100, 'dark: standby only');
  assert.strictEqual(P.outputMilliamps(frame(1, 0xFF0000), 0, 1, 255, cfg()), Math.floor(255 * 25 / 765) + 1, 'one red LED: 9 mA');
  assert.strictEqual(P.outputMilliamps(frame(10, 0xFFFFFF), 2, 5, 255, cfg()), 3 * 26, 'only the given range');
});

test('brightness is applied linearly after colour gamma, as WLED does (color_fade, video mode)', () => {
  // 255 at brightness 128: (255 * 128 + 127) >> 8 = 32767 >> 8 = 127, then | 1 because it's above a quarter of the
  // brightest channel: still 127 (WLED's color_fade ORs the bit in; it doesn't add 1)
  assert.strictEqual(P.outputMilliamps(frame(10, 0xFFFFFF), 0, 10, 128, cfg()), Math.floor(10 * 3 * 127 * 25 / 765) + 10);
  // 255 at brightness 129: 32894 >> 8 = 128, | 1 = 129
  assert.strictEqual(P.outputMilliamps(frame(10, 0xFFFFFF), 0, 10, 129, cfg()), Math.floor(10 * 3 * 129 * 25 / 765) + 10);
  assert.strictEqual(P.outputMilliamps(frame(10, 0xFFFFFF), 0, 10, 0, cfg()), 10, 'brightness 0: standby only');
  // 128 gamma-corrected at 2.2: round((128 / 255) ^ 2.2 * 255) = 56
  assert.strictEqual(P.outputMilliamps(frame(1, 0x808080), 0, 1, 255, cfg()), Math.floor(3 * 56 * 25 / 765) + 1, 'mid grey after gamma');
  assert.strictEqual(P.outputMilliamps(frame(1, 0x808080), 0, 1, 255, cfg({ colourGamma: 1 })), Math.floor(3 * 128 * 25 / 765) + 1, 'gamma 1: off');
  const full = P.outputMilliamps(frame(300, 0xFFFFFF), 0, 300, 255, cfg()), half = P.outputMilliamps(frame(300, 0xFFFFFF), 0, 300, 128, cfg());
  assert.ok(half / full > 0.48 && half / full < 0.53, `half brightness draws about half (${(half / full * 100).toFixed(1)}%)`);
});

test('WLED\'s WS2815 model: brightest channel, 12 mA per LED, plus standby', () => {
  const ws = cfg({ model: 'ws2815' });
  assert.strictEqual(P.outputMilliamps(frame(100, 0xFFFFFF), 0, 100, 255, ws), 100 * 12 + 100);
  assert.strictEqual(P.outputMilliamps(frame(100, 0xFF0000), 0, 100, 255, ws), 100 * 12 + 100, 'one colour draws as much as white (in series)');
  assert.strictEqual(P.outputMilliamps(frame(1, 0x80FF20), 0, 1, 255, ws), Math.floor(255 * 36 / 765) + 1);
});

test('amps per output and in total, checked against the fuse, the board and the supply', () => {
  const outs = [{ name: 'A', start: 0, stop: 300 }, { name: 'B', start: 300, stop: 500 }];
  const r = P.fullWhitePower(outs, cfg());
  assert.deepStrictEqual(r.outputs.map(o => [o.name, o.leds, o.amps]), [['A', 300, 7.8], ['B', 200, 5.2]]);
  assert.strictEqual(+r.amps.toFixed(3), 13); assert.strictEqual(+r.watts.toFixed(1), 156);
  assert.deepStrictEqual([r.outputs.some(o => o.overFuse), r.overBoard, r.overSupply], [false, false, false]);
  const tight = P.fullWhitePower(outs, cfg({ outputFuseA: 6, boardMaxA: 12, supplyA: 10 }));
  assert.deepStrictEqual([tight.outputs.map(o => o.overFuse), tight.overBoard, tight.overSupply], [[true, false], true, true]);
});

test('over a run: every frame counted, peak and average per output and in total, limits checked on the peak', () => {
  // a stand-in engine: output A is full white on every other frame, B is always dark
  let f = 0;
  const sim = { tick(ms) { assert.strictEqual(ms, 23); f++; }, render(out) { out.fill(0); if (f % 2) out.fill(0xFFFFFF, 0, 300); } };
  const outs = [{ name: 'A', start: 0, stop: 300 }, { name: 'B', start: 300, stop: 500 }];
  const r = P.powerOverRun(sim, outs, 255, cfg({ outputFuseA: 6, boardMaxA: 7 }), { seconds: 2.3, frameMs: 23 });
  assert.strictEqual(r.frames, 100); assert.strictEqual(f, 100, 'one engine frame per step');
  assert.deepStrictEqual(r.outputs.map(o => [o.name, o.peak, +o.avg.toFixed(3), o.overFuse]), [['A', 7.8, 4.05, true], ['B', 0.2, 0.2, false]],
    'A: 7.8 A on half the frames and 0.3 A standby on the rest; B: standby only');
  assert.strictEqual(+r.peak.toFixed(3), 8); assert.strictEqual(+r.avg.toFixed(3), 4.25);
  assert.deepStrictEqual([r.overBoard, r.overSupply], [true, false]);
  assert.strictEqual(+r.peakWatts.toFixed(1), 96);
});

test('the limiter (WLED\'s ABL): total dims every output alike, per output only those over; figures re-estimated after', () => {
  // two outputs at full white: 300 LEDs = 7800 mA, 200 LEDs = 5200 mA
  const outs = [{ name: 'A', start: 0, stop: 300 }, { name: 'B', start: 300, stop: 500 }], px = frame(500, 0xFFFFFF);
  assert.deepStrictEqual(P.limiterBri([7800, 5200], [300, 200], 'off', 0), { bri: [255, 255], usedMa: 0 });
  // total 10000 mA: 120 kept for the ESP32, 9880 * 255 / 13000 + 1 = 194, for both; WLED then reports its limit
  assert.deepStrictEqual(P.limiterBri([7800, 5200], [300, 200], 'total', 10000), { bri: [194, 194], usedMa: 9880 });
  // per output 6000 mA: 60 each for the ESP32, so A is limited to 5940: 5940 * 255 / 7800 + 1 = 195; B is under
  assert.deepStrictEqual(P.limiterBri([7800, 5200], [300, 200], 'output', 6000), { bri: [195, 255], usedMa: 5940 + 5200 });
  const r = P.powerEstimate(px, outs, 255, cfg(), { mode: 'output', maxMa: 6000 });
  assert.deepStrictEqual(r.outputs.map(o => o.limiterBri), [195, 255]);
  // A's LEDs at 195 of 255: each channel (255 * 195 + 127) >> 8 = 194, | 1 = 195, so 300 * 3 * 195 * 25 / 765 + 300
  assert.strictEqual(r.outputs[0].amps, (Math.floor(300 * 3 * 195 * 25 / 765) + 300) / 1000);
  assert.strictEqual(r.outputs[1].amps, 5.2, 'B undimmed');
  assert.ok(r.outputs[0].amps > 5.94, 'the dimmed output settles above its limit: the standby current isn\'t dimmed');
  assert.deepStrictEqual(P.powerEstimate(px, outs, 255, cfg(), { mode: 'off', maxMa: 0 }), P.powerEstimate(px, outs, 255, cfg()), 'off: as without');
});

test('recommended WLED settings: the highest max current that keeps each output within its fuse once dimmed', () => {
  // A (500 LEDs, 13 A at full white) is over a 10 A fuse; B (200 LEDs, 5.2 A) isn't
  const outs = [{ name: 'A', start: 0, stop: 500 }, { name: 'B', start: 500, stop: 700 }], p = cfg();
  const r = P.recommendedLimits(outs, p), white = frame(700, 0xFFFFFF);
  assert.strictEqual(r.ledma, 25); assert.deepStrictEqual(r.outputs.map(o => o.ledma), [25, 25]);
  assert.deepStrictEqual([r.outputs[1].maxpwr, r.outputs[1].dims], [10000, false], 'B keeps the fuse figure: it never reaches it');
  const a = r.outputs[0]; assert.ok(a.dims && a.maxpwr < 10000, `A is capped below the fuse (${a.maxpwr} mA)`);
  // what WLED would do with A's cap, and with one mA more
  const after = cap => {
    const ma = outs.map(o => P.outputMilliamps(white, o.start, o.stop, 255, p));
    const b = P.limiterBri(ma, [500, 200], 'output', [cap, 10000]).bri[0];
    return P.outputMilliamps(white, 0, 500, 255, p, b);
  };
  assert.ok(after(a.maxpwr) <= 10000, `at ${a.maxpwr} mA, A draws ${after(a.maxpwr)} mA`);
  assert.ok(after(a.maxpwr + 1) > 10000, `one more mA and it's over (${after(a.maxpwr + 1)} mA): this is the highest that fits`);
  assert.ok(after(10000) > 10000, 'the fuse figure itself would leave it over (the overshoot)');
  assert.strictEqual(a.limited, after(a.maxpwr) / 1000);
  assert.strictEqual(+r.limited.toFixed(3), +(a.limited + 5.2).toFixed(3));
  assert.strictEqual(P.recommendedLimits(outs, cfg({ model: 'ws2815' })).ledma, 255, 'WLED\'s WS2815 setting is 255');
});

// ---- the Power tab: current draw ----
const { loadPage } = require('./harness');
const { outputs, readConfig } = require('../tools/gen-controller-files');
const OUTS = outputs().map(o => ({ name: o.name, start: o.start, stop: o.start + o.len }));
const POWER = (() => { const p = readConfig().power; const { _about, ...rest } = p; return rest; })();
const amps = el => parseFloat(el.textContent);
const rows = p => [...p.doc.querySelectorAll('#pwTable tbody tr')].map(r => [...r.children]);

test('full white per output and in total, with outputs over the fuse limit flagged', () => {
  const p = loadPage(), want = P.fullWhitePower(OUTS, POWER);
  assert.strictEqual(amps(p.$('pwFull')), +want.amps.toFixed(1));
  rows(p).forEach((cells, j) => {
    assert.strictEqual(cells[0].textContent, `${j + 1}: ${OUTS[j].name}`);
    assert.strictEqual(amps(cells[4]), +want.outputs[j].amps.toFixed(want.outputs[j].amps < 10 ? 2 : 1));
    assert.strictEqual(cells[4].classList.contains('over'), want.outputs[j].overFuse, `${OUTS[j].name} flag`);
  });
  for (const o of want.outputs.filter(o => o.overFuse)) assert.match(p.$('pwNote').textContent, new RegExp(`the ${o.name} draws ${o.amps.toFixed(1)} A, over the ${POWER.outputFuseA} A fuse limit`));
  assert.strictEqual(p.$('pwFull').classList.contains('over'), want.overBoard, 'total flagged against the board');
  assert.match(p.$('pwNote').textContent, POWER.supplyA === null ? /No power supply chosen yet/ : /Supply/);
});

test('the live figure follows the frame and the brightness, and the peak is per preset', () => {
  const p = loadPage(), n = OUTS.reduce((a, o) => a + (o.stop - o.start), 0), standby = n * POWER.standbyMa / 1000;
  p.runPreset('Section colours'); p.frames(20);
  const lit = amps(p.$('pwNow'));
  assert.ok(lit > standby && lit < amps(p.$('pwFull')), `between standby and full white (${lit} A)`);
  assert.ok(amps(p.$('pwPeak')) >= lit);
  const sum = rows(p).reduce((a, cells) => a + parseFloat(cells[2].textContent), 0);
  // the cells are rounded (2 decimals under 10 A, 1 above), so allow up to 0.05 A of rounding per output
  assert.ok(Math.abs(sum - lit) <= 0.05 * rows(p).length, `outputs add up to the total (${sum.toFixed(2)} vs ${lit})`);
  p.$('bright').value = '1'; p.fire(p.$('bright'), 'input'); p.frames(20);
  assert.ok(amps(p.$('pwNow')) < lit / 4, 'dimmer at brightness 1');
  assert.strictEqual(p.$('pwPeak').textContent, p.$('pwNow').textContent, 'a new brightness starts a new peak');
  p.runPreset('Spiral'); p.frames(1);   // starting a preset applies its own brightness; Spiral starts dim
  assert.strictEqual(p.$('pwPeak').textContent, p.$('pwNow').textContent, 'the first sample after a preset starts sets the peak');
  assert.ok(amps(p.$('pwPeak')) < lit / 2, 'a new preset starts a new peak, not the earlier one');
});


// ---- staying on one terminal: how short an over-limit tube must be ----
const { modelFor } = require('../tools/gen-controller-files');
const tubeAmps = (cfg, name) => {
  const { M } = modelFor(cfg), o = M.outputs.find(x => x.name === `${name} tube`);
  return P.fullWhitePower([{ name, start: o.start, stop: o.stop }], POWER).amps;
};

test('the suggested length keeps an over-limit tube on one terminal, and is tight', () => {
  const cfg = readConfig(), L = cfg.layout, before = L.hubGap / 2 + L.hubSheet + L.stripGapHub;   // the Tail's hub end
  const max = P.longestTube(POWER, { strips: L.strips, density: L.density, before, after: L.stripGapTail });
  const at = len => { const c = JSON.parse(JSON.stringify(cfg)); c.layout.sections[4].len = len; return tubeAmps(c, 'Tail'); };
  assert.ok(at(max) <= POWER.outputFuseA, `Tail at ${max}" draws ${at(max).toFixed(2)} A, within ${POWER.outputFuseA} A`);
  assert.ok(at(max + 2) > POWER.outputFuseA, `2" longer (${max + 2}") is over: ${at(max + 2).toFixed(2)} A`);
  const p = loadPage();
  if (tubeAmps(cfg, 'Tail') > POWER.outputFuseA) assert.match(p.$('pwNote').textContent, new RegExp(`shorten the Tail to ${max}" or less`));
  assert.doesNotMatch(p.$('pwNote').textContent, /two terminals/, 'each output stays on one terminal');
});

test('or the Tail keeps its length and its strips stop short of the tip: the suggested gap is enough, and tight', () => {
  const cfg = readConfig(), L = cfg.layout, before = L.hubGap / 2 + L.hubSheet + L.stripGapHub, tail = L.sections[4].len;
  const gap = P.freeEndGap(POWER, { strips: L.strips, density: L.density, before }, tail);
  const at = g => { const c = JSON.parse(JSON.stringify(cfg)); c.layout.stripGapTail = g; return tubeAmps(c, 'Tail'); };
  assert.ok(at(gap) <= POWER.outputFuseA, `Tail strips ${gap}" from the tip: ${at(gap).toFixed(2)} A`);
  assert.ok(at(gap - 2) > POWER.outputFuseA, `${gap - 2}" from the tip is over: ${at(gap - 2).toFixed(2)} A`);
  if (tubeAmps(cfg, 'Tail') > POWER.outputFuseA) assert.match(loadPage().$('pwNote').textContent, new RegExp(`stop its strips ${gap}" from the tail tip`));
});

test('the Full white preset draws what the Power tab says full white draws', () => {
  const p = loadPage();
  p.runPreset('Full white'); p.frames(20);
  assert.strictEqual(p.$('pwNow').textContent, p.$('pwFull').textContent);
  assert.strictEqual(p.$('pwPeak').textContent, p.$('pwFull').textContent);
});

test('the Presets brightness slider changes the live figure in proportion (WLED applies brightness linearly)', () => {
  const p = loadPage();
  p.runPreset('Full white'); p.frames(20);
  const full = amps(p.$('pwNow'));
  p.$('bright').value = '128'; p.fire(p.$('bright'), 'input'); p.frames(20);
  const half = amps(p.$('pwNow'));
  assert.ok(half / full > 0.48 && half / full < 0.55, `brightness 128 of 255: ${half} A of ${full} A (${(half / full * 100).toFixed(0)}%)`);
});

test('the peak is for this preset at this brightness, and Reset peak starts it again', () => {
  const p = loadPage();
  p.runPreset('Full white'); p.frames(20);
  const full = amps(p.$('pwPeak'));
  p.$('bright').value = '64'; p.fire(p.$('bright'), 'input'); p.frames(1);
  assert.ok(amps(p.$('pwPeak')) < full / 2, `lowering the brightness starts a lower peak (${p.$('pwPeak').textContent} A, was ${full} A)`);
  p.$('bright').value = '255'; p.fire(p.$('bright'), 'input'); p.frames(20);
  assert.strictEqual(amps(p.$('pwPeak')), full);
  // Drifting sections rises and falls: run it until the peak is above the current reading, then reset
  p.runPreset('Drifting sections');
  for (let i = 0; i < 200 && amps(p.$('pwPeak')) <= amps(p.$('pwNow')); i++) p.frames(15);
  assert.ok(amps(p.$('pwPeak')) > amps(p.$('pwNow')), 'found a moment below the peak');
  p.$('pwReset').click(); p.frames(1);
  assert.strictEqual(p.$('pwPeak').textContent, p.$('pwNow').textContent, 'Reset peak starts again from the next reading');
});

// ---- the Power tab's "Power per preset" ----
const tick = () => new Promise(r => setTimeout(r, 5));
async function measure(p) {
  p.$('ppRun').click();
  for (let i = 0; i < 2000 && (p.$('ppTable').hidden || p.$('ppRun').disabled); i++) await tick();
  assert.ok(!p.$('ppTable').hidden, 'the table appeared');
  return [...p.doc.querySelectorAll('#ppTable tbody tr')].map(r => {
    const c = [...r.children];
    return { name: c[0].textContent, peak: amps(c[1]), avg: amps(c[2]), peakOver: c[1].classList.contains('over'), top: `${c[3].textContent}, ${c[4].textContent}`, topOver: c[4].classList.contains('over') };
  });
}

test('every preset is measured over the same seeded run: full white matches, a playlist combines its presets', async () => {
  const p = loadPage();
  const rows = await measure(p);
  assert.strictEqual(rows.length, p.presetButtons().length, 'one row per preset');
  const full = rows.find(r => r.name === '1: Full white'), want = P.fullWhitePower(OUTS, POWER);
  assert.strictEqual(full.peak, +want.amps.toFixed(1)); assert.strictEqual(full.avg, full.peak, 'a solid colour draws the same every frame');
  assert.ok(full.peakOver, 'full white is over the board total');
  const worst = want.outputs.reduce((a, o) => (o.amps > a.amps ? o : a));
  assert.strictEqual(full.top, `${worst.name}, ${worst.amps.toFixed(1)} A`); assert.ok(full.topOver, 'its busiest output is over the fuse');
  const drift = rows.find(r => r.name === '3: Drifting sections');
  assert.ok(drift.avg < drift.peak * 0.9, `a changing preset averages below its peak (${drift.avg} of ${drift.peak} A)`);
  // the Tour (slots 4-7 then 3, 2 minutes each): its presets' highest peak, their duration-weighted average (equal weights
  // here; the weighting itself is checked with unequal ones below)
  const tour = rows.find(r => r.name === '8: Tour (playlist)'), parts = [3, 4, 5, 6, 7].map(n => rows.find(r => r.name.startsWith(n + ':')));
  assert.strictEqual(tour.peak, Math.max(...parts.map(r => r.peak)));
  const d = [1200, 1200, 1200, 1200, 1200], weighted = parts.reduce((a, r, i) => a + r.avg * d[i], 0) / 6000;
  // from the figures as shown (rounded to 0.1 A above 10 A), so allow for that rounding
  assert.ok(Math.abs(tour.avg - weighted) < 0.05, `weighted average ${weighted.toFixed(2)} A, shown ${tour.avg} A`);
  assert.match(p.$('ppNote').textContent, /Over the 10 A fuse limit on an output: “Full white”\./);
  assert.deepStrictEqual(await measure(p), rows, 'measuring again gives the same figures (seeded)');
});

test('the per-preset table is cleared when the brightness, the layout or the presets change', async () => {
  const p = loadPage();
  await measure(p);
  p.$('bright').value = '100'; p.fire(p.$('bright'), 'input');
  assert.ok(p.$('ppTable').hidden); assert.match(p.$('ppNote').textContent, /brightness changed/);
  await measure(p);
  p.$('zigzag').checked = false; p.fire(p.$('zigzag'), 'change');
  await new Promise(r => setTimeout(r, 300)); p.frames(2);   // the Layout tab rebuilds after a short delay
  assert.ok(p.$('ppTable').hidden); assert.match(p.$('ppNote').textContent, /layout changed/);
  await measure(p);
  p.$('psRevert').click();
  assert.ok(p.$('ppTable').hidden); assert.match(p.$('ppNote').textContent, /presets changed/);
});

test('a playlist takes its highest peak from any of its presets; a preset without "bri" runs at the page\'s brightness', async () => {
  const doc = JSON.parse(loadPage().$('psText').value);
  doc['9'] = { n: 'Quiet then white', playlist: { ps: [7, 1], dur: [300, 100], repeat: 0, end: 0 } };
  const { bri, ...noBri } = doc['1']; doc['10'] = Object.assign(noBri, { n: 'White at page brightness' });
  const p = loadPage({ storage: { 'sculpture-preview-presets-v1': JSON.stringify(doc) } });
  p.$('bright').value = '128'; p.fire(p.$('bright'), 'input');
  const rows = await measure(p), row = n => rows.find(r => r.name.startsWith(n + ':'));
  assert.strictEqual(row(9).peak, row(1).peak, 'the playlist peaks at its second preset');
  assert.ok(Math.abs(row(9).avg - (row(7).avg * 300 + row(1).avg * 100) / 400) < 0.05, 'weighted by duration');
  assert.strictEqual(row(1).peak, +P.fullWhitePower(OUTS, POWER).amps.toFixed(1), 'Full white sets its own brightness (255)');
  const half = row(10).peak / row(1).peak;
  assert.ok(half > 0.48 && half < 0.55, `without "bri", white runs at the page's 128 (${(half * 100).toFixed(0)}% of full)`);
  assert.match(p.$('ppNote').textContent, /or the page’s, 128, if it sets none/);
});

// ---- the limiter on the page ----
const setLimiter = (p, mode, ma) => {
  p.$('ablMode').value = mode; p.fire(p.$('ablMode'), 'change');
  if (ma !== undefined) { p.$('ablMa').value = String(ma); p.fire(p.$('ablMa'), 'input'); }
};
const outputColours = (p, o) => Array.from(p.ledColours().slice(o.start * 3, o.stop * 3));

test('the limiter is off by default and starts from the config\'s limits', () => {
  const p = loadPage();
  assert.strictEqual(p.$('ablMode').value, 'off'); assert.ok(p.$('ablMa').disabled);
  setLimiter(p, 'total'); assert.strictEqual(p.$('ablMa').value, String((POWER.supplyA === null ? POWER.boardMaxA : POWER.supplyA) * 1000));
  setLimiter(p, 'output'); assert.strictEqual(p.$('ablMa').value, String(POWER.outputFuseA * 1000));
  assert.ok(!p.$('ablMa').disabled);
});

test('per output, the limiter dims only the outputs over their limit, on the model and in the figures', () => {
  const p = loadPage();
  p.runPreset('Full white'); p.frames(20);
  const tail = OUTS.find(o => o.name === 'Tail tube'), head = OUTS.find(o => o.name === 'Head tube');
  const tailBefore = outputColours(p, tail), headBefore = outputColours(p, head), before = amps(p.$('pwNow'));
  setLimiter(p, 'output'); p.frames(20);
  const tailCell = rows(p)[OUTS.indexOf(tail)][2];
  // the Tail (about 14 A at full white) is dimmed by WLED's rule; the Head (under 10 A) isn't
  const ma = OUTS.map(o => P.outputMilliamps(frame(OUTS[OUTS.length - 1].stop, 0xFFFFFF), o.start, o.stop, 255, POWER));
  const want = P.limiterBri(ma, OUTS.map(o => o.stop - o.start), 'output', POWER.outputFuseA * 1000).bri[OUTS.indexOf(tail)];
  assert.ok(want < 255);
  const ratio = outputColours(p, tail)[0] / tailBefore[0];
  assert.ok(Math.abs(ratio - want / 255) < 0.005, `the Tail is drawn at ${(ratio * 100).toFixed(1)}%, WLED dims it to ${(want / 255 * 100).toFixed(1)}%`);
  assert.deepStrictEqual(outputColours(p, head), headBefore, 'the Head is drawn as before');
  assert.ok(amps(tailCell) < 10.5 && amps(p.$('pwNow')) < before, `figures after dimming (Tail ${tailCell.textContent})`);
  assert.match(p.$('pwAbl').textContent, new RegExp(`Tail tube dimmed to ${Math.round(want / 255 * 100)}%`));
  assert.match(p.$('pwAbl').textContent, /Still over after dimming: Tail tube\. .*standby/, 'it says why the Tail is still a little over');
  setLimiter(p, 'off'); p.frames(20);
  assert.deepStrictEqual(outputColours(p, tail), tailBefore, 'off again: drawn as before'); assert.strictEqual(p.$('pwAbl').textContent, '');
});

test('total, the limiter dims every output alike; per-preset figures follow it and a change clears them', async () => {
  const p = loadPage();
  p.runPreset('Full white'); p.frames(20);
  const head = OUTS.find(o => o.name === 'Head tube'), headBefore = outputColours(p, head)[0];
  setLimiter(p, 'total', 40000); p.frames(20);
  // 52 A at full white, 39880 mA left after the ESP32: 39880 * 255 / estimate + 1
  const ma = OUTS.map(o => P.outputMilliamps(frame(OUTS[OUTS.length - 1].stop, 0xFFFFFF), o.start, o.stop, 255, POWER));
  const want = P.limiterBri(ma, OUTS.map(o => o.stop - o.start), 'total', 40000).bri[0];
  assert.ok(Math.abs(outputColours(p, head)[0] / headBefore - want / 255) < 0.005, 'the Head is dimmed too');
  assert.match(p.$('pwAbl').textContent, new RegExp(`every output dimmed to ${Math.round(want / 255 * 100)}%`));
  assert.ok(amps(p.$('pwNow')) < 41, `about 40 A now (${p.$('pwNow').textContent})`);
  const limited = await measure(p);
  assert.ok(limited[0].peak < 41, `Full white measured after the limiter (${limited[0].peak} A)`);
  assert.match(p.$('ppNote').textContent, /limiter on \(total, 40000 mA\)/);
  setLimiter(p, 'total', 30000);
  assert.ok(p.$('ppTable').hidden); assert.match(p.$('ppNote').textContent, /limiter changed/);
});

// ---- recommended settings on the page ----
const { ledSettings } = require('../tools/gen-controller-files');

test('the Power table lists each output\'s recommended max current, and the note what to set in WLED', () => {
  const p = loadPage(), rec = ledSettings();
  assert.strictEqual(p.doc.querySelectorAll('#pwTable thead th')[5].textContent, 'Max mA');
  assert.deepStrictEqual(rows(p).map(c => c[5].textContent), rec.outputs.map(o => String(o.maxpwr)));
  const tail = rec.outputs.find(o => o.name === 'Tail tube');
  assert.ok(tail.dims && tail.maxpwr < 10000, 'the Tail is the one capped below its fuse');
  const note = p.$('pwWled').textContent;
  assert.match(note, /Use per-output limiter/);
  assert.ok(note.includes(`Custom, ${rec.ledma} mA`), 'the LED current');
  assert.ok(note.includes(`its max current is ${tail.maxpwr} mA`), note);
  assert.match(note, new RegExp(`full white draws ${rec.limited.toFixed(1)} A in all, within`));
});

test('the Recommended limiter keeps every output within its fuse at full white', () => {
  const p = loadPage();
  p.runPreset('Full white'); p.frames(20);
  setLimiter(p, 'recommended'); p.frames(20);
  assert.ok(p.$('ablMa').disabled);
  rows(p).forEach(cells => assert.ok(!cells[2].classList.contains('over') && amps(cells[2]) <= POWER.outputFuseA, `${cells[0].textContent}: ${cells[2].textContent}`));
  assert.match(p.$('pwAbl').textContent, /Tail tube dimmed to/); assert.doesNotMatch(p.$('pwAbl').textContent, /Still over/);
});

test('"Save brightness to preset" writes the slider into the running preset, and the per-preset figures follow it', async () => {
  const p = loadPage(), btn = p.$('briSave'), bright = p.$('bright');
  p.runPreset('Full white');
  assert.ok(btn.disabled, 'nothing to save: the slider shows the preset\'s own brightness');
  assert.strictEqual(btn.textContent, 'Save 100% to “Full white”');
  const full = (await measure(p)).find(r => r.name === '1: Full white');

  bright.value = '25'; p.fire(bright, 'input');
  assert.ok(!btn.disabled); assert.strictEqual(btn.textContent, 'Save 10% to “Full white”');
  await measure(p);   // still at the preset's saved brightness
  btn.click();
  assert.ok(p.$('ppTable').hidden, 'saving clears the measured figures'); assert.match(p.$('ppNote').textContent, /presets changed/);
  assert.ok(btn.disabled, 'saved: nothing left to save');
  const saved = JSON.parse(p.$('psText').value);
  assert.strictEqual(saved['1'].bri, 25, 'in the JSON box');
  assert.strictEqual(JSON.parse(p.w.localStorage.getItem('sculpture-preview-presets-v1'))['1'].bri, 25, 'and in the browser\'s storage');
  assert.strictEqual(saved['2'].bri, 190, 'other presets keep theirs');
  assert.match(p.$('psStatus').textContent, /Brightness 25 \(10%\) saved into “Full white”/);

  const dim = (await measure(p)).find(r => r.name === '1: Full white');
  assert.ok(dim.peak > 0 && dim.peak < full.peak * 0.15, `measured at the saved brightness: ${dim.peak} A, was ${full.peak} A`);

  // the slider alone, as in WLED, changes only what's lit now: running the preset again restores what it saved
  bright.value = '200'; p.fire(bright, 'input');
  p.runPreset('Section colours'); p.runPreset('Full white');
  assert.strictEqual(bright.value, '25');

  // a JSON error in the box: nothing is saved, and the preset keeps its brightness
  bright.value = '60'; p.fire(bright, 'input');
  p.$('psText').value = '{ not json'; p.fire(p.$('psText'), 'input');
  await new Promise(r => setTimeout(r, 450));
  btn.click();
  assert.match(p.$('psStatus').textContent, /Fix the JSON error first, then the brightness can be saved/);
  p.runPreset('Section colours'); p.runPreset('Full white');
  assert.strictEqual(bright.value, '25', 'the refused save didn\'t change the preset');
});

test('"Save brightness to preset" saves into a playlist\'s current preset, and is off with no preset running', () => {
  const presets = { '0': {}, '1': { n: 'Only', on: true, ledmap: 0, seg: [{ id: 0, start: 0, stop: 10, fx: 0 }] },
    '2': { n: 'List', playlist: { ps: [1], dur: [100] } } };
  const p = loadPage({ storage: { 'sculpture-preview-presets-v1': JSON.stringify(presets) } });
  p.runPreset('List');
  assert.ok(!p.$('briSave').disabled, 'a preset with no "bri" can have one saved');
  assert.match(p.$('briSave').textContent, /to “Only”$/, 'the playlist\'s step, not the playlist');
  const q = loadPage({ storage: { 'sculpture-preview-presets-v1': '{}' } });
  assert.ok(q.$('briSave').disabled); assert.strictEqual(q.$('briSave').textContent, 'Save brightness to preset');
});
