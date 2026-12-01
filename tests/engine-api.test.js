// The engine's controller-shaped interface (ToDo item 2): the app talks to the engine only through
// applyState / getState / tick / render / reset / info, shaped like WLED's JSON API.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadEngine, SRC } = require('./harness');

const W = loadEngine();
const fixture = require('./fixtures/engine-frames.json');
const preset = name => JSON.parse(JSON.stringify(fixture.cases.find(c => c.preset.n === name).preset));

function sim(n = 300, seed = 1) { const s = new W.Sim(); s.seed(seed); s.resize(n); return s; }
function frames(s, count, n) {
  const px = new Uint32Array(n), out = [];
  for (let i = 0; i < count; i++) { s.tick(23); out.push([...s.render(px)].join(',')); }
  return out;
}

test('getState reports WLED state JSON: root fields, then active segments only', () => {
  const s = sim();
  s.setLedmap(1, Array.from({ length: 300 }, (_, i) => 299 - i));   // WLED reports a map number only if the file exists
  s.applyState({ on: true, bri: 77, ledmap: 1, seg: [
    { id: 0, start: 0, stop: 100, n: 'Head', fx: 9, sx: 40, ix: 200, pal: 11, col: [[255, 0, 0], [0, 255, 0], [0, 0, 255]], rev: true, grp: 2 },
    { id: 1, start: 100, stop: 300, fx: 0, bri: 128, mi: true },
    { id: 2, start: 300, stop: 300 }   // zero length: inactive, WLED leaves it out
  ] });
  const st = s.getState();
  assert.strictEqual(st.on, true); assert.strictEqual(st.bri, 77); assert.strictEqual(st.ledmap, 1);
  assert.deepStrictEqual(st.seg.map(g => g.id), [0, 1]);
  const [a, b] = st.seg;
  assert.deepStrictEqual(
    { id: a.id, start: a.start, stop: a.stop, len: a.len, grp: a.grp, n: a.n, fx: a.fx, sx: a.sx, ix: a.ix, pal: a.pal, rev: a.rev, col: a.col },
    { id: 0, start: 0, stop: 100, len: 100, grp: 2, n: 'Head', fx: 9, sx: 40, ix: 200, pal: 11, rev: true, col: [[255, 0, 0], [0, 255, 0], [0, 0, 255]] });
  assert.strictEqual(b.bri, 128); assert.strictEqual(b.mi, true); assert.strictEqual('n' in b, false);
  for (const k of ['spc', 'of', 'on', 'frz', 'c1', 'c2', 'c3', 'o1', 'o2', 'o3']) assert.ok(k in a, `segment has ${k}`);
});

test('getState is a copy: changing it does not change the engine', () => {
  const s = sim();
  s.applyState({ seg: [{ id: 0, start: 0, stop: 300, sx: 10 }] });
  s.getState().seg[0].sx = 250;
  assert.strictEqual(s.getState().seg[0].sx, 10);
});

test('applying getState to a fresh engine reproduces the same output', () => {
  for (const name of ['Rainbow down the chain', 'Fire tubes, flame-tip hubs']) {
    const n = fixture.leds;   // the LED count the recorded presets were made for
    const a = sim(n, 5); a.applyState(preset(name));
    const b = sim(n, 5); b.applyState(a.getState());
    assert.deepStrictEqual(frames(b, 40, n), frames(a, 40, n), name);
  }
});

test('changing speed through applyState keeps a random palette', () => {
  const s = sim();
  s.applyState({ seg: [{ id: 0, start: 0, stop: 300, fx: 9, pal: 1 }] });
  const before = [...s.segs[0].palette];
  s.applyState({ seg: [{ id: 0, sx: 200 }] });
  assert.strictEqual(s.getState().seg[0].sx, 200);
  assert.deepStrictEqual([...s.segs[0].palette], before);
});

test('reset returns to power-on state: one segment over every LED, ledmap 0', () => {
  const s = sim();
  s.applyState(preset('Spiral'));
  s.reset();
  const st = s.getState();
  assert.strictEqual(st.ledmap, 0);
  assert.deepStrictEqual(st.seg.map(g => [g.id, g.start, g.stop, g.fx]), [[0, 0, 300, 0]]);
});

test('tick advances the clock in frames, like step', () => {
  const a = sim(), b = sim();
  a.applyState(preset('Drifting sections')); b.applyState(preset('Drifting sections'));
  a.tick(230); b.step(230);
  const pa = new Uint32Array(300), pb = new Uint32Array(300);
  assert.deepStrictEqual([...a.render(pa)], [...b.render(pb)]);
});

test('info lists effects, palettes, ported effects and the WLED version', () => {
  const i = sim().info();
  assert.strictEqual(i.ver, '16.0.1');
  assert.strictEqual(i.leds.count, 300);
  assert.strictEqual(i.effects[77], 'Copy Segment');
  assert.strictEqual(i.palettes[0], 'Default');
  assert.ok(i.ported.includes(66) && !i.ported.includes(1000));
  assert.strictEqual(i.defaultPalette.length, i.effects.length);
});

test('the app reaches the engine only through its interface', () => {
  // every source file except the engine and its data; the app files must not use WLED's internals either
  const files = [...fs.readdirSync(SRC).filter(f => f.endsWith('.js')), ...fs.readdirSync(path.join(SRC, 'app')).map(f => path.join('app', f))]
    .filter(f => !['wled-engine.js', 'wled-data.js'].includes(f));
  assert.ok(files.includes(path.join('app', 'presets.js')), 'found the app files');
  const app = files.map(f => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n');
  assert.doesNotMatch(app, /\b(WPAL_|WFX_)/, 'app reads the WLED data block directly');
  const allowed = new Set(['applyState', 'getState', 'tick', 'render', 'outputScale', 'reset', 'resize', 'info', 'setLedmap', 'seed']);
  const used = [...app.matchAll(/\bsim\.([A-Za-z_]\w*)/g)].map(m => m[1]);
  assert.deepStrictEqual([...new Set(used.filter(u => !allowed.has(u)))], [], 'app uses engine internals');
  const fromWled = [...app.matchAll(/\bWLED\.([A-Za-z_]\w*)/g)].map(m => m[1]);
  assert.deepStrictEqual([...new Set(fromWled.filter(u => !['Sim', 'R', 'G', 'B'].includes(u)))], [], 'app uses WLED module helpers');
});

// ---- ledmaps (ToDo item 3): WLED's deserializeMap (FX_fcn.cpp) and getMappedPixelIndex (FX.h) ----
// four one-LED segments in distinct colours, so the output order shows the mapping
const COLS = [0x110000, 0x002200, 0x000033, 0x444444];
function four(extra = {}) {
  const s = sim(4);
  s.applyState(Object.assign({ seg: COLS.map((c, i) => ({ id: i, start: i, stop: i + 1, fx: 0, col: [[c >> 16, (c >> 8) & 255, c & 255]] })) }, extra));
  return s;
}
const shown = s => { s.tick(23); return [...s.render(new Uint32Array(4))]; };

test('render gives physical order: logical LED i lights physical LED map[i]', () => {
  const s = four(); s.setLedmap(0, [3, 2, 1, 0]); s.applyState({ ledmap: 0 });
  assert.deepStrictEqual(shown(s), [COLS[3], COLS[2], COLS[1], COLS[0]]);
  assert.strictEqual(s.getState().ledmap, 0);
});

test('a map number with no file means no mapping, and the state reports ledmap 0', () => {
  const s = four(); s.setLedmap(0, [3, 2, 1, 0]);
  s.applyState({ ledmap: 2 });
  assert.strictEqual(s.getState().ledmap, 0);
  assert.deepStrictEqual(shown(s), COLS);
});

test('-1 in a map leaves a gap, and a short map leaves the rest in wiring order', () => {
  const g = four(); g.setLedmap(1, [1, -1, 0]); g.applyState({ ledmap: 1 });
  assert.deepStrictEqual(shown(g), [COLS[2], COLS[0], 0, COLS[3]]);
  const h = four(); h.setLedmap(1, [1, 0]); h.applyState({ ledmap: 1 });
  assert.deepStrictEqual(shown(h), [COLS[1], COLS[0], COLS[2], COLS[3]]);
});

test('the map stays until a preset names another; reset loads ledmap.json (map 0)', () => {
  const s = four(); s.setLedmap(0, [3, 2, 1, 0]); s.setLedmap(1, [1, 0, 3, 2]);
  s.applyState({ ledmap: 1 });
  s.applyState({ seg: [{ id: 0, fx: 0 }] });
  assert.strictEqual(s.getState().ledmap, 1);
  s.reset();
  assert.strictEqual(s.getState().ledmap, 0);
});

test('replacing or removing the active map takes effect at once', () => {
  const s = four(); s.setLedmap(1, [1, 0, 3, 2]); s.applyState({ ledmap: 1 });
  s.setLedmap(1, [3, 2, 1, 0]);
  assert.deepStrictEqual(shown(s), [COLS[3], COLS[2], COLS[1], COLS[0]]);
  s.setLedmap(1, null);
  assert.deepStrictEqual(shown(s), COLS);
  assert.strictEqual(s.getState().ledmap, 0);
});

test('info lists the installed maps like /json/info', () => {
  const s = sim(4);
  assert.deepStrictEqual(s.info().maps, []);
  s.setLedmap(1, [0, 1, 2, 3], 'Spiral'); s.setLedmap(0, [3, 2, 1, 0]);
  assert.deepStrictEqual(s.info().maps, [{ id: 0 }, { id: 1, n: 'Spiral' }]);
});

test('info().palx: each palette\'s colour stops, as /json/palx; the "* Color" palettes name colour slots', () => {
  const data = new Function(fs.readFileSync(path.join(SRC, 'wled-data.js'), 'utf8') + '\nreturn { WPAL_FAST, WPAL_GRAD };')();
  const info = new W.Sim().info(), id = n => info.palettes.indexOf(n);
  assert.strictEqual(info.palx.length, info.palettes.length);
  // a 16-colour palette (Lava): its entries, evenly spaced
  const lava = data.WPAL_FAST[id('Lava') - 6];
  assert.deepStrictEqual(info.palx[id('Lava')], lava.map((c, i) => [i * 17, c >> 16 & 255, c >> 8 & 255, c & 255]));
  // a gradient palette (Sunset): its own stops
  const g = data.WPAL_GRAD[id('Sunset') - 13], stops = [];
  for (let i = 0; i < g.length; i += 4) stops.push(g.slice(i, i + 4));
  assert.deepStrictEqual(info.palx[id('Sunset')], stops);
  assert.deepStrictEqual(info.palx[id('* Color 1')], [[0, 'c1'], [255, 'c1']]);
  assert.deepStrictEqual(info.palx[id('* Color Gradient')], [[0, 'c3'], [136, 'c2'], [255, 'c1']]);
  info.palx.slice(6).forEach((p, k) => assert.ok(p.length >= 2 && p.every(s => s.length === 4), info.palettes[k + 6]));
});
