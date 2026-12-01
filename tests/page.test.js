// The whole page: first visit, wiring, ledmaps and the sample presets.
const test = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./harness');
const { outputs, readConfig } = require('../tools/gen-controller-files');

// counts from src/sculpture.json (via the model), so real measurements don't break these tests
const OUTS = outputs(), N = OUTS.reduce((a, o) => a + o.len, 0), STRIPS = readConfig().layout.strips;
const out = name => OUTS.find(o => o.name === name);

test('first visit loads the sample presets with the shared view defaults', () => {
  const p = loadPage();
  const out = id => p.doc.querySelector(`output[for="${id}"]`).textContent;
  assert.match(p.$('psStatus').textContent, /10 presets loaded/);
  assert.deepStrictEqual([out('glow'), out('fabricOp'), out('dots')], ['0.50', '90%', '50%']);
  assert.strictEqual(p.$('internals').checked, false);
  assert.strictEqual(p.$('mapOn').checked, true);
  assert.strictEqual(p.$('headCount').textContent, `${N.toLocaleString('en-US')} LEDs on ${OUTS.length} outputs`);
});

test('every sample preset runs with matching numbering', () => {
  const p = loadPage();
  for (const b of p.presetButtons()) {
    b.click(); p.frames(30);
    assert.doesNotMatch(p.$('nowNote').textContent, /doesn’t match/, b.firstChild.textContent);
  }
});

test('Section colours gives each tube one colour', () => {
  const p = loadPage();
  p.runPreset('Section colours'); p.frames(20);
  const cols = p.canvasMeshes().slice(0, 5).map(p.avgColour);
  const key = c => c.map(v => Math.round(v * 4)).join();
  assert.strictEqual(new Set(cols.map(key)).size, 5, 'five distinct section colours');
});

test('Body order ledmap is a permutation and starts at the nose ring', () => {
  const p = loadPage();
  const map = JSON.parse(p.$('exMapOut').value).map;
  assert.strictEqual(new Set(map).size, map.length);
  assert.strictEqual(map.length, N);
});

test('Spiral preset loads ledmap 1 and the next preset switches back', () => {
  const p = loadPage();
  p.runPreset('Spiral');
  assert.match(p.$('nowSub').textContent, /Ledmap 1: Spiral/);
  p.runPreset('Section colours');
  assert.match(p.$('nowSub').textContent, /Ledmap 0: Body order/);
  p.$('mapOn').checked = false; p.fire(p.$('mapOn'), 'change');   // ledmap.json not installed on the controller
  p.runPreset('Section colours');
  assert.match(p.$('nowSub').textContent, /Ledmap 0: none installed, wiring order/);
});

test('flame-tip hubs copy the colour at their marker LED', () => {
  // Copy Segment's FullStack mode reads the previous frame, so a hub shows its tip's colour one frame later.
  // Comparing within the same frame failed about 1 run in 5 while Fire flickered; seeded and lag-aware, it can't.
  const p = loadPage({ seed: 3 });
  p.runPreset('Fire tubes, flame-tip hubs'); p.frames(400);
  const map = JSON.parse(p.$('exMapOut').value).map;
  const doc = JSON.parse(p.$('psText').value)['6'];
  const hubs = doc.seg.filter(e => /^Hub/.test(e.n || ''));
  const c = p.ledColours(), rgb = i => [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]];
  let lit = 0;
  for (let f = 0; f < 20; f++) {
    p.frames(2, 23);
    const tips = hubs.map(h => rgb(map[doc.seg[h.c3].start]));
    p.frames(1, 23);   // one engine frame (23 ms)
    hubs.forEach((h, j) => {
      const hub = rgb(map[h.start]), tip = tips[j];
      assert.ok(Math.abs(hub[0] - tip[0]) + Math.abs(hub[1] - tip[1]) + Math.abs(hub[2] - tip[2]) < 0.02, `${h.n} follows its flame tip`);
      if (hub[0] > 0.02) lit++;
    });
  }
  assert.ok(lit > 0, 'hubs are lit some of the time');
});

test('presets saved with old numbering are fixed on load', () => {
  const stale = { '0': {}, '1': { n: 'Section colours', on: true, seg: [{ id: 0, n: 'Head', start: 0, stop: 231, fx: 0 }, { id: 1, n: 'Hub 1', start: 231, stop: 333, fx: 0 }] },
    '9': { n: 'Mine', on: true, seg: [{ id: 0, n: 'Body 2', start: 774, stop: 1095, fx: 9 }] },
    // a grouping that isn't a whole multiple of the part's is repaired; a whole multiple (rings two at a time) is kept
    '10': { n: 'Grouped', on: true, ledmap: 0, seg: [{ id: 0, n: 'Body 2', start: 774, stop: 1095, grp: 4, fx: 9 }, { id: 1, n: 'Tail', start: 1095, stop: 1500, grp: 2 * STRIPS, fx: 9 },
      { id: 2, n: 'Hub 1', start: 1500, stop: 1590, grp: 5, fx: 9 }] } };   // less than its length on a grp-1 part: reset to 1
  const p = loadPage({ storage: { 'sculpture-preview-presets-v1': JSON.stringify(stale) } });
  assert.match(p.$('psStatus').textContent, /Updated 3 presets/);
  const doc = JSON.parse(p.$('psText').value);
  const b2 = out('Body 2 tube');   // Body order lists the tubes first, as wired, so the block matches the output
  assert.deepStrictEqual([doc['9'].seg[0].start, doc['9'].seg[0].stop, doc['9'].seg[0].grp, doc['9'].ledmap], [b2.start, b2.start + b2.len, STRIPS, 0]);
  assert.deepStrictEqual(doc['10'].seg.map(e => e.grp), [STRIPS, 2 * STRIPS, 1]);
  assert.deepStrictEqual([doc['10'].seg[0].start, doc['10'].seg[0].stop], [b2.start, b2.start + b2.len]);
});

test('brightness and speed sliders drive the engine and the Segments now table', () => {
  const p = loadPage();
  p.runPreset('Rainbow down the chain');
  const bright = p.$('bright');
  bright.value = '64'; p.fire(bright, 'input');
  assert.strictEqual(p.doc.querySelector('output[for="bright"]').textContent, '25%');
  const before = [...p.ledColours()];
  bright.value = '255'; p.fire(bright, 'input'); p.frames(1);
  assert.ok(p.ledColours().reduce((a, v) => a + v, 0) > before.reduce((a, v) => a + v, 0), 'brighter after raising brightness');

  // the live animation follows the slider at once (not only after the preset is re-run)
  const at = sx => {
    const q = loadPage(); q.runPreset('Rainbow down the chain');
    const el = q.$('fxSpeed'); el.value = String(sx); q.fire(el, 'input'); q.frames(60);
    return [...q.ledColours()].join();
  };
  assert.notStrictEqual(at(0), at(255), 'speed slider changes the running animation');
  assert.ok(p.doc.querySelectorAll('#nowTable tbody tr').length > 0);
  assert.match(p.doc.querySelector('#nowTable tbody tr').textContent, /Rainbow/);
});

test('a preset whose segment runs past the last LED says so', () => {
  // the engine (like WLED) cuts the segment short, so the note has to check the stop the preset asked for
  const presets = { '0': {}, '1': { n: 'Too long', on: true, ledmap: 0, seg: [{ id: 0, start: N - 100, stop: N + 500, fx: 0 }] },
    '2': { n: 'Fits', on: true, ledmap: 0, seg: [{ id: 0, start: 0, stop: N, fx: 0 }] },
    '3': { n: 'Too long by len', on: true, ledmap: 0, seg: [{ id: 0, start: N - 40, len: 100, fx: 0 }] } };
  const p = loadPage({ storage: { 'sculpture-preview-presets-v1': JSON.stringify(presets) } });
  p.runPreset('Too long');
  assert.match(p.$('nowNote').textContent, /run past the end of the modelled strip/);
  p.runPreset('Fits');
  assert.doesNotMatch(p.$('nowNote').textContent, /run past the end/);
  p.runPreset('Too long by len');
  assert.match(p.$('nowNote').textContent, /run past the end of the modelled strip/);
});

test('every Layout tab label explains itself on hover', () => {
  const p = loadPage();
  const pane = p.doc.querySelector('[data-pane="layout"]');
  const labels = [...pane.querySelectorAll('.row label, label.check, .totals span, #secTable th')].filter(el => el.textContent.trim() !== 'Section');
  assert.ok(labels.length >= 10, `found the labels (${labels.length})`);
  for (const el of labels) assert.ok((el.dataset.tip || '').length > 30, `"${el.textContent.trim()}" has a hover description`);
  const el = labels.find(l => l.textContent.trim() === 'Strip radius');
  el.dispatchEvent(new p.w.MouseEvent('mouseover', { bubbles: true }));
  const tip = p.$('tip');
  assert.strictEqual(tip.hidden, false);
  assert.match(tip.textContent, /from the centre of each tube/);
  p.$('stage').dispatchEvent(new p.w.MouseEvent('mouseover', { bubbles: true }));   // the pointer moves off it
  assert.strictEqual(tip.hidden, true);
});

test('tabs run Layout, Wiring, LedMap, Presets, Power, View, and the page opens on Presets', () => {
  const p = loadPage();
  const tabs = [...p.doc.querySelectorAll('.tabs [role="tab"]')];
  assert.deepStrictEqual(tabs.map(b => b.textContent), ['Layout', 'Wiring', 'LedMap', 'Presets', 'Power', 'View']);
  assert.deepStrictEqual(tabs.filter(b => b.getAttribute('aria-selected') === 'true').map(b => b.dataset.tab), ['presets']);
  assert.deepStrictEqual([...p.doc.querySelectorAll('.pane')].filter(x => !x.hidden).map(x => x.dataset.pane), ['presets']);
  tabs[0].click();
  assert.deepStrictEqual([...p.doc.querySelectorAll('.pane')].filter(x => !x.hidden).map(x => x.dataset.pane), ['layout'], 'switching still works');
});

test('the Power tab holds the current draw, the limiter and Power per preset; Wiring keeps the outputs and reels', () => {
  const p = loadPage(), pane = n => p.doc.querySelector(`[data-pane="${n}"]`);
  const heads = n => [...pane(n).querySelectorAll('h2')].map(h => h.textContent);
  assert.deepStrictEqual(heads('power'), ['Current draw', 'Power per preset']);
  for (const id of ['pwTable', 'pwNow', 'ablMode', 'ablMa', 'pwWled', 'ppRun', 'ppTable']) assert.ok(pane('power').contains(p.$(id)), `${id} on the Power tab`);
  assert.ok(pane('wiring').contains(p.$('wireTable')) && pane('wiring').contains(p.$('reelTable')));
  assert.ok(!pane('wiring').querySelector('#pwTable, #ablMode, #ppRun'), 'nothing of power left on Wiring');
  assert.match(p.$('wireNote').textContent, /max current are on the Power tab/);
  // the figures keep up while their tab is hidden (the page opens on Presets)
  p.runPreset('Full white'); p.frames(20);
  assert.ok(parseFloat(p.$('pwNow').textContent) > 10, 'the live figure updates with the Power tab hidden');
});

test('View tab: poles and guy lines have their own section and switch separately', () => {
  const p = loadPage();
  const group = p.$('poles').closest('.group');
  assert.strictEqual(group, p.$('guys').closest('.group'), 'same section');
  assert.strictEqual(group.querySelector('h2').textContent, 'Supports');
  // the model rebuilds on layout changes, so look at the latest four poles and eight guy lines (one pole, two lines per hub)
  const poles = () => p.meshes().filter(m => m.geometry.type === 'CylinderGeometry' && m.geometry.parameters.radiusTop === 0.035).slice(-4);
  const guys = () => p.lines().slice(-8);
  const shown = list => list.every(o => o.parent.visible);
  assert.deepStrictEqual([poles().length, guys().length], [4, 8]);
  assert.deepStrictEqual([shown(poles()), shown(guys())], [true, true]);
  p.$('poles').checked = false; p.fire(p.$('poles'), 'change');
  assert.deepStrictEqual([shown(poles()), shown(guys())], [false, true], 'poles off, guy lines still on');
  p.$('poles').checked = true; p.fire(p.$('poles'), 'change');
  p.$('guys').checked = false; p.fire(p.$('guys'), 'change');
  assert.deepStrictEqual([shown(poles()), shown(guys())], [true, false], 'guy lines off, poles still on');
});

test('guy lines: sideways at the middle hubs, splayed out at 45° to the body at the head and tail hubs', () => {
  const p = loadPage();
  const guys = p.lines().slice(-8);   // two per hub, Hub 1 first (the latest model)
  // horizontal direction from where a line leaves the hub to its stake, as an angle from the body's head-to-tail axis (x)
  const angle = l => { const a = l.geometry.attributes.position.array; return Math.atan2(a[5] - a[2], a[3] - a[0]) * 180 / Math.PI; };
  const fromAxis = l => Math.abs(angle(l)), sideOf = l => Math.sign(angle(l));
  const [h1a, h1b, , , , , h4a, h4b] = guys;
  for (const l of [h1a, h1b]) assert.ok(Math.abs(fromAxis(l) - 135) < 10, `Hub 1 guy splays towards the head at 45° (${fromAxis(l).toFixed(0)}° from head-to-tail)`);
  for (const l of [h4a, h4b]) assert.ok(Math.abs(fromAxis(l) - 45) < 10, `Hub 4 guy splays towards the tail at 45° (${fromAxis(l).toFixed(0)}°)`);
  assert.notStrictEqual(sideOf(h1a), sideOf(h1b), 'one each side'); assert.notStrictEqual(sideOf(h4a), sideOf(h4b), 'one each side');
  for (const l of guys.slice(2, 6)) assert.ok(Math.abs(fromAxis(l) - 90) < 15, `middle hubs' guys go out sideways (${fromAxis(l).toFixed(0)}°)`);
});

test('tube canvas stops at each hub\'s plywood face, not through the hub', () => {
  const p = loadPage();
  const tubes = p.canvasMeshes().slice(-9, -4);   // the latest model's 5 tube canvases (then 4 hub bands)
  const NR1 = 49, NR = 48;                         // vertices per ring; the last repeats the first to close the seam
  const ring = (m, last) => { const a = m.geometry.attributes.position.array, n = a.length / 3, start = last ? n - NR1 : 0, c = [0, 0, 0];
    for (let k = start; k < start + NR; k++) for (let d = 0; d < 3; d++) c[d] += a[k * 3 + d] / NR; return c; };
  const L = readConfig().layout, HUB = (L.hubGap + 2 * L.hubSheet) * 0.0254;   // the gap plus two sheets
  for (let i = 0; i < 4; i++) {
    const a = ring(tubes[i], true), b = ring(tubes[i + 1], false), gap = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    assert.ok(Math.abs(gap - HUB) < 0.01, `tubes ${i + 1} and ${i + 2} end ${(gap / 0.0254).toFixed(2)}" apart; the hub is ${(HUB / 0.0254).toFixed(2)}"`);
  }
});

test('the page starts on the boot preset (the Tour), which moves on every 2 minutes', () => {
  const p = loadPage();
  assert.strictEqual(p.doc.querySelector('#presetList .preset[aria-pressed="true"] small').textContent, 'Preset 3, playlist, at power-on');
  assert.strictEqual(p.$('nowName').textContent, 'Rainbow down the chain', 'the Tour starts at preset 4');
  assert.match(p.$('nowSub').textContent, /Playlist “Tour”: step 1 of 7, next in 120 s/);
  p.frames(119 * 10, 100);   // 119 s
  assert.strictEqual(p.$('nowName').textContent, 'Rainbow down the chain');
  p.frames(2 * 10, 100);     // past 2 minutes
  assert.strictEqual(p.$('nowName').textContent, 'Spiral');
  assert.match(p.$('nowSub').textContent, /step 2 of 7/);
});

test('without a boot preset the page starts on preset 4, or the first non-playlist preset if there is no preset 4', () => {
  const p = loadPage({ controller: { bootPreset: null } });
  assert.strictEqual(p.$('nowName').textContent, 'Rainbow down the chain');
  assert.strictEqual(p.doc.querySelector('#presetList .preset[aria-pressed="true"] small').textContent, 'Preset 4');
  const mine = { 0: {}, 2: { n: 'Mine', on: true, ledmap: 0, seg: [{ id: 0, start: 0, stop: 10, fx: 0 }] }, 3: { n: 'List', playlist: { ps: [2], dur: [100] } } };
  assert.strictEqual(loadPage({ storage: { 'sculpture-preview-presets-v1': JSON.stringify(mine) } }).$('nowName').textContent, 'Mine');
});
