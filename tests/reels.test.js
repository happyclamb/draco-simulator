// Reels to order (src/reels.js): pieces packed into reels without joins, largest first.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { SRC, loadPage } = require('./harness');
const { modelFor, readConfig } = require('../tools/gen-controller-files');
const { packReels } = new Function(fs.readFileSync(path.join(SRC, 'reels.js'), 'utf8') + '\nreturn { packReels };')();

// every piece cut exactly once, and no reel over its length
const valid = (r, pieces, perReel) => {
  assert.deepStrictEqual(r.reels.flat().sort((a, b) => a - b), pieces.filter(n => n <= perReel).sort((a, b) => a - b), 'every piece once');
  r.reels.forEach(x => assert.ok(x.reduce((a, n) => a + n, 0) <= perReel, `reel ${x.join('+')} fits`));
};

test('the fewest reels without joins, found where largest-first packing needs one more', () => {
  // today's pieces: largest-first needs 9 reels, but 8 hold them all (found by hand with an exhaustive search)
  const pieces = [188, 188, 188, 123, 123, 123, 117, 117, 117, 86, 86, 86, 80, 80, 80, 96, 86, 77, 67];
  const r = packReels(pieces, 300);
  valid(r, pieces, 300);
  assert.deepStrictEqual([r.reels.length, r.minimum, r.exact], [8, 8, true]);
});

test('reels: simple cases', () => {
  const r = packReels([188, 188, 120, 100, 80], 300);
  valid(r, [188, 188, 120, 100, 80], 300);
  assert.strictEqual(r.reels.length, 3);
  assert.strictEqual(r.minimum, 3, '676 LEDs need at least 3 reels of 300');
  assert.deepStrictEqual(packReels([200, 200, 200], 300).reels.length, 3, 'two 200s never share a 300 reel');
  assert.strictEqual(packReels([200, 200, 200], 300).minimum, 2, 'only with joins would 2 do');
  assert.deepStrictEqual(packReels([350, 50], 300).tooLong, [350], 'a piece longer than a reel is reported');
});

test('the Layout tab shows the reels for the current model, and its description points to the cutting list', () => {
  const cfg = readConfig(), { M } = modelFor(cfg);
  const perReel = Math.round(cfg.layout.reelMetres * cfg.layout.density);
  const want = packReels(M.segments.map(s => s.stop - s.start), perReel);
  const p = loadPage();
  assert.strictEqual(+p.$('totReels').textContent, want.reels.length);
  const tip = p.$('totReels').nextElementSibling.dataset.tip;
  assert.match(tip, want.reels.length === want.minimum ? /the fewest possible/ : new RegExp(`at least ${want.minimum}`));
  assert.match(tip, /The Wiring tab lists what to cut from each reel/);
});

test('the Wiring tab lists every piece once, by reel, with its length and each reel\'s offcut', () => {
  const cfg = readConfig(), { M } = modelFor(cfg), density = cfg.layout.density;
  const perReel = Math.round(cfg.layout.reelMetres * density);
  const want = packReels(M.segments.map(s => s.stop - s.start), perReel);
  const p = loadPage();
  const rows = [...p.doc.querySelectorAll('#reelTable tbody tr')].map(r => [...r.children].map(c => c.textContent));
  const reels = []; let cur = null;
  for (const [reel, cut, leds, len] of rows) {
    if (reel) { cur = { pieces: [], offcut: null }; reels.push(cur); }
    if (cut === 'Offcut') cur.offcut = +leds; else cur.pieces.push({ name: cut, leds: +leds });
    assert.strictEqual(len, `${(+leds / density / 0.0254).toFixed(1)}"`, `${cut}: length from its LED count`);
  }
  assert.strictEqual(reels.length, want.reels.length, 'one group per reel');
  for (const r of reels) {
    assert.ok(r.offcut !== null, 'each reel has an offcut row');
    assert.strictEqual(r.pieces.reduce((a, x) => a + x.leds, 0) + r.offcut, perReel, 'pieces plus offcut fill the reel');
  }
  const cut = reels.flatMap(r => r.pieces).map(x => `${x.name} ${x.leds}`).sort();
  assert.deepStrictEqual(cut, M.segments.map(s => `${s.name} ${s.stop - s.start}`).sort(), 'every strip and hub ring cut exactly once');
  assert.match(p.$('reelNote').textContent, new RegExp(`^${want.reels.length} reels of ${cfg.layout.reelMetres} m \\(${perReel} LEDs\\)`));
});
