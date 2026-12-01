// The files for the WLED controller (wled-files, written by npm run gen): the same as the page's export tabs, up to
// date, and in a shape WLED reads correctly.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadPage } = require('./harness');
const { generate, outputs, ledSettings, readConfig, OUT } = require('../tools/gen-controller-files');

const files = generate();

test('generated files are what the page exports (LedMap tab)', () => {
  const p = loadPage();
  assert.ok(files['ledmap.json'] === p.$('exMapOut').value, 'ledmap.json');
  [['1', 'ledmap1.json'], ['2', 'ledmap2.json'], ['3', 'ledmap3.json']].forEach(([m, f]) => {
    p.doc.querySelector(`#mapPick button[data-m="${m}"]`).click();
    assert.ok(files[f] === p.$('exMapOut').value, f);
    assert.strictEqual(p.$('mapFileTitle').textContent, f);
  });
});

test('wled-files is up to date with src/ (run npm run gen)', () => {
  for (const [f, text] of Object.entries(files)) {
    const file = path.join(OUT, f);
    assert.ok(fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text, `wled-files/${f} is out of date: run npm run gen`);
  }
  // and nothing else: a file npm run gen no longer writes (like the old sculpture_leds.h) is stale; delete it
  assert.deepStrictEqual(fs.readdirSync(OUT).sort(), Object.keys(files).sort(), 'wled-files holds only the generated files');
});

test('ledmap files are what WLED expects: only "n" and "map", every LED exactly once', () => {
  const n = outputs().reduce((a, o) => a + o.len, 0);
  for (const f of ['ledmap.json', 'ledmap1.json', 'ledmap2.json', 'ledmap3.json']) {
    const doc = JSON.parse(files[f]);
    // "width" or "height" in ledmap.json makes WLED treat the whole strip as a 2D matrix (FX_fcn.cpp deserializeMap)
    assert.deepStrictEqual(Object.keys(doc), ['n', 'map'], `${f} keys`);
    assert.ok(doc.n.length > 0 && doc.n.length < 33, `${f} name fits WLED's 32 characters`);
    assert.strictEqual(doc.map.length, n, `${f} covers every LED`);
    assert.deepStrictEqual([...doc.map].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i), `${f} is a permutation`);
  }
});

// ---- checking files downloaded from the real controller (tools/check-controller.js) ----
const os = require('os');
const { checkController, DEFAULT_DIR, REPO_PRESETS_FILE } = require('../tools/check-controller');

// a controller folder that matches: the generated ledmaps, a cfg.json with the Wiring tab's outputs, a preset
const tmpDirs = [];
test.after(() => tmpDirs.forEach(d => fs.rmSync(d, { recursive: true, force: true })));
function goodController() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draco-controller-'));
  tmpDirs.push(dir);
  fs.writeFileSync(path.join(dir, 'ledmap.json'), files['ledmap.json']);
  for (const f of ['ledmap1.json', 'ledmap2.json', 'ledmap3.json']) fs.writeFileSync(path.join(dir, f), files[f]);
  // the LED settings as cfg-led.json gives them, with fields WLED adds that the repo doesn't own
  const led = JSON.parse(files['cfg-led.json']).hw.led;
  led.ins.forEach(b => Object.assign(b, { drv: 0, freq: 0, rgbwm: 0, ref: false }));
  const def = JSON.parse(files['cfg-led.json']).def || { ps: 0 };
  fs.writeFileSync(path.join(dir, 'cfg.json'), JSON.stringify({ hw: { led }, def }));
  fs.copyFileSync(REPO_PRESETS_FILE, path.join(dir, 'presets.json'));   // the repo's presets, as a push uploads them
  return dir;
}
const edit = (dir, f, fn) => { const p = path.join(dir, f), d = JSON.parse(fs.readFileSync(p, 'utf8')); fn(d); fs.writeFileSync(p, JSON.stringify(d)); };

test('controller check passes for matching files', () => {
  const r = checkController(goodController());
  assert.deepStrictEqual(r.checked, ['ledmap.json', 'ledmap1.json', 'ledmap2.json', 'ledmap3.json', 'cfg.json', 'presets.json']);
  assert.deepStrictEqual(r.problems, []);
});

test('controller check reports each kind of mismatch', () => {
  const dir = goodController();
  edit(dir, 'ledmap.json', d => { d.width = 10; [d.map[5], d.map[6]] = [d.map[6], d.map[5]]; });
  edit(dir, 'cfg.json', d => { d.hw.led.ins[1].len += 3; d.hw.led.ins[6].skip = 1; d.hw.led.total = 5; });
  edit(dir, 'presets.json', d => { d[2] = { n: 'No map', seg: [{ id: 0 }] }; });
  const p = checkController(dir).problems.join('\n');
  assert.match(p, /ledmap\.json: has "width"/);
  assert.match(p, /ledmap\.json: differs .* from logical LED 5/);
  const o2 = outputs()[1];
  assert.ok(p.includes(`cfg.json: output 2 is ${o2.start}+${o2.len + 3}, the Wiring tab says ${o2.name} ${o2.start}+${o2.len}`), p);
  assert.match(p, /cfg\.json: output 7 skips 1 LED/);
  assert.match(p, /cfg\.json: hw\.led\.total is 5/);
  assert.match(p, /presets\.json: preset 2 \(No map\) doesn't set "ledmap"/);
});

test('controller check reports brightness limiter settings that differ from the Power table\'s', () => {
  const dir = goodController(), rec = ledSettings().outputs, tail = rec.findIndex(o => o.name === 'Tail tube');
  edit(dir, 'cfg.json', d => {
    d.hw.led.maxpwr = 50000;                                  // the total limiter
    d.hw.led.ins[0].ledma = 55;                               // WLED's default, not the strip's 25
    d.hw.led.ins[1].maxpwr = 0;                               // limiter off for it
    d.hw.led.ins[tail].maxpwr = rec[tail].maxpwr + 1;        // one over the cap that fits the fuse
    d.hw.led.ins[2].maxpwr = rec[2].maxpwr - 500;             // lower is fine
  });
  const p = checkController(dir).problems;
  assert.strictEqual(p.length, 4, p.join('\n'));
  assert.match(p[0], /hw\.led\.maxpwr is 50000 mA, WLED's total limiter/);
  assert.match(p[1], /output 1 \(Head tube\) LED current is 55 mA, the estimate uses 25 mA/);
  assert.match(p[2], /output 2 \(Body 1 tube\) has no max current/);
  assert.ok(p[3].includes(`output ${tail + 1} (Tail tube) max current is ${rec[tail].maxpwr + 1} mA, over the ${rec[tail].maxpwr} mA`), p[3]);
});

test('controller check reports a pin, LED type, colour order or boot preset that differs from src/sculpture.json', () => {
  const dir = goodController(), ctl = readConfig().controller;
  edit(dir, 'cfg.json', d => {
    d.hw.led.ins[0].pin = [16];                               // another pin
    d.hw.led.ins[1].type = 30;                                // another LED type
    d.hw.led.ins[2].order = 1;                                // RGB
    d.hw.led.ins[3].order = 0x10;                             // GRB with a white swap in the upper nibble: still GRB
    delete d.hw.led.ins[4].type;                              // WLED reads a missing type as WS281x
  });
  const p = checkController(dir).problems;
  assert.strictEqual(p.length, 3, p.join('\n'));
  assert.match(p[0], new RegExp(`output 1 \\(Head tube\\) uses GPIO 16, src/sculpture.json says ${ctl.gpio[0]}`));
  assert.match(p[0], ctl.gpioConfirmed ? /says \d+$/ : /not yet checked on the board/);
  assert.match(p[1], /output 2 \(Body 1 tube\) is LED type 30, src\/sculpture.json says WS281x \(22\)/);
  assert.match(p[2], /output 3 \(Body 2 tube\) colour order is RGB, src\/sculpture.json says GRB/);
  // the boot preset: checked against the chosen one, and not at all when none is chosen
  edit(dir, 'cfg.json', d => { d.def.ps = 0; d.hw.led.ins[0].pin = [ctl.gpio[0]]; d.hw.led.ins[1].type = 22; d.hw.led.ins[2].order = 0; });
  const chosen = Object.assign({}, ctl, { bootPreset: 5 });
  assert.match(checkController(dir, chosen).problems.join('\n'), /the boot preset is not set, src\/sculpture.json says 5/);
  edit(dir, 'cfg.json', d => { d.def.ps = 5; });
  assert.deepStrictEqual(checkController(dir, chosen).problems, []);
  assert.deepStrictEqual(checkController(dir, Object.assign({}, ctl, { bootPreset: null })).problems, [], 'none chosen: the board\'s own is fine');
});

test('files downloaded into controller/ match what this repo generates', { skip: !fs.existsSync(DEFAULT_DIR) && 'no controller/ folder yet' }, () => {
  const r = checkController();
  assert.deepStrictEqual(r.problems, [], r.problems.join('\n'));
});
