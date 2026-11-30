// The power estimate (src/power.js): WLED's current model from bus_manager.cpp (BusDigital::estimateCurrent and
// setPixelColor), with the limits from src/sculpture.json.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { SRC } = require('./harness');

const P = new Function(fs.readFileSync(path.join(SRC, 'power.js'), 'utf8') + '\nreturn { outputMilliamps, powerEstimate, fullWhitePower, longestTube, freeEndGap };')();
const cfg = (over = {}) => Object.assign({ volts: 12, model: 'spec', mAPerLed: 25, standbyMa: 1, colourGamma: 2.2, outputFuseA: 10, boardMaxA: 50, supplyA: null }, over);
const frame = (n, c) => new Uint32Array(n).fill(c);

test('WLED\'s normal model: channel sum × mA per LED ÷ 765, plus standby, in whole milliamps', () => {
  assert.strictEqual(P.outputMilliamps(frame(100, 0xFFFFFF), 0, 100, 255, cfg()), 100 * 25 + 100, 'full white: 25 mA + 1 mA each');
  assert.strictEqual(P.outputMilliamps(frame(100, 0x000000), 0, 100, 255, cfg()), 100, 'dark: standby only');
  assert.strictEqual(P.outputMilliamps(frame(1, 0xFF0000), 0, 1, 255, cfg()), Math.floor(255 * 25 / 765) + 1, 'one red LED: 9 mA');
  assert.strictEqual(P.outputMilliamps(frame(10, 0xFFFFFF), 2, 5, 255, cfg()), 3 * 26, 'only the given range');
});

test('brightness is applied linearly after colour gamma, as WLED does (color_fade, video mode)', () => {
  // 255 at brightness 128: (255 * 128 + 127) >> 8 = 32767 >> 8 = 127, +1 because it's above a quarter of the brightest
  // channel = 128
  assert.strictEqual(P.outputMilliamps(frame(10, 0xFFFFFF), 0, 10, 128, cfg()), Math.floor(10 * 3 * 128 * 25 / 765) + 10);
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

// ---- the Wiring tab's Power section ----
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

test('the Full white preset draws what the Wiring tab says full white draws', () => {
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
