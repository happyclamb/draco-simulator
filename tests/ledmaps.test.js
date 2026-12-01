// The Spine (ledmap2.json) and Hubs by height (ledmap3.json) maps, built from the model like Body order and Spiral.
const test = require('node:test');
const assert = require('node:assert');
const { modelFor } = require('../tools/gen-controller-files');
const { readConfig } = require('../tools/sculpture-config');

const { c, M } = modelFor(readConfig());
const permutation = map => assert.deepStrictEqual([...map].sort((a, b) => a - b), Array.from({ length: M.leds.n }, (_, i) => i), 'every LED exactly once');
const y = j => M.leds.pos[j * 3 + 1];

test('Spine: head to tail with each hub ring between its two tubes; tubes as rings, hubs as in Body order', () => {
  const spine = c.makeSpineMap(M), body = c.makeBodyMap(M);
  permutation(spine);
  assert.deepStrictEqual(spine.blocks.map(b => b.name),
    ['Head tube', 'Hub 1', 'Body 1 tube', 'Hub 2', 'Body 2 tube', 'Hub 3', 'Body 3 tube', 'Hub 4', 'Tail tube']);
  // each block holds the same LEDs, in the same order, as the block of that name in Body order; only the blocks move
  for (const b of spine.blocks) {
    const o = body.blocks.find(x => x.name === b.name);
    assert.strictEqual(b.grp, o.grp, b.name);
    assert.deepStrictEqual(spine.slice(b.start, b.stop), body.slice(o.start, o.stop), b.name);
  }
  assert.ok(spine.blocks.every((b, i) => i === 0 || b.start === spine.blocks[i - 1].stop), 'blocks are back to back');
});

test('Hubs by height: Body order with each hub ring running bottom to top, both sides together', () => {
  const hh = c.makeHubHeightMap(M), body = c.makeBodyMap(M);
  permutation(hh);
  assert.deepStrictEqual(hh.blocks.map(b => [b.name, b.start, b.stop, b.grp]), body.blocks.map(b => [b.name, b.start, b.stop, b.grp]),
    'every block where Body order has it, so presets use the same parts');
  for (const b of hh.blocks) {
    const leds = hh.slice(b.start, b.stop);
    if (b.kind === 'tube') { assert.deepStrictEqual(leds, body.slice(b.start, b.stop), `${b.name}: the tubes are as in Body order`); continue; }
    assert.deepStrictEqual([...leds].sort((a, b2) => a - b2), body.slice(b.start, b.stop).sort((a, b2) => a - b2), `${b.name}: the same LEDs`);
    for (let i = 1; i < leds.length; i++) assert.ok(Math.round(y(leds[i]) * 1000) >= Math.round(y(leds[i - 1]) * 1000), `${b.name}: rises (${i})`);
    assert.ok(y(leds[0]) < y(leds[leds.length - 1]) - 0.1, `${b.name}: from the bottom to the top fin`);
    // the two sides go up together: the first half of the order holds LEDs from both sides of the ring
    const z = j => M.leds.pos[j * 3 + 2], zc = leds.reduce((t, j) => t + z(j), 0) / leds.length;
    const half = leds.slice(0, Math.floor(leds.length / 2));
    assert.ok(half.some(j => z(j) > zc + 0.01) && half.some(j => z(j) < zc - 0.01), `${b.name}: both sides in the lower half`);
  }
});
