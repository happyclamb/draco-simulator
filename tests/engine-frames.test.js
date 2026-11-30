// Characterisation test: records what the engine draws for a set of presets, so engine changes that alter
// output show up. The presets and the recorded frames live together in tests/fixtures/engine-frames.json,
// so editing presets/presets.json (the owner's presets) doesn't disturb this test. Every case runs with the same seed, so random
// effects (Fire 2012, the random palette…) replay exactly.
//
// Re-record after an intended change:  UPDATE_FRAMES=1 node --test tests/engine-frames.test.js
// (it re-records the presets already in the fixture; with no fixture yet, it takes them from presets/presets.json)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadEngine } = require('./harness');

const FIXTURE = path.join(__dirname, 'fixtures', 'engine-frames.json');
const SOURCE = path.join(__dirname, '..', 'presets', 'presets.json');
const LEDS = 1941;
const SEED = 1;
const TIMES = [23, 1000, 5000, 20000];  // ms after the preset is applied (the first frame is drawn at 23 ms)
const FRAME = 23;                       // WLED's frame time; step() runs at most 12 frames per call

function frames(preset, seed = SEED) {
  const W = loadEngine(), sim = new W.Sim();
  sim.seed(seed);
  sim.resize(LEDS);
  sim.apply(JSON.parse(JSON.stringify(preset)));
  const out = {}, px = new Uint32Array(LEDS);
  let t = 0;
  for (const at of TIMES) {
    while (t < at) { sim.step(FRAME); t += FRAME; }
    sim.render(px);
    out[at] = crypto.createHash('sha256').update(Buffer.from(px.buffer)).digest('hex');
  }
  return out;
}

if (process.env.UPDATE_FRAMES) {
  const presets = fs.existsSync(FIXTURE) ? JSON.parse(fs.readFileSync(FIXTURE, 'utf8')).cases.map(c => c.preset)
    : Object.values(JSON.parse(fs.readFileSync(SOURCE, 'utf8'))).filter(p => p && p.seg);
  const cases = presets.map(preset => ({ preset, frames: frames(preset) }));
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  fs.writeFileSync(FIXTURE, JSON.stringify({ leds: LEDS, seed: SEED, times: TIMES, cases }, null, 1) + '\n');
}
const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

for (const c of fixture.cases) {
  test(`engine output unchanged: ${c.preset.n}`, () => {
    const got = frames(c.preset, fixture.seed);
    for (const at of fixture.times) {
      assert.strictEqual(got[at], c.frames[at], `“${c.preset.n}” draws different LEDs ${at} ms after it starts`);
    }
  });
}

test('the seed decides what random effects draw', () => {
  const fire = fixture.cases.find(c => c.preset.seg.some(s => s.fx === 66));   // Fire 2012
  assert.ok(fire, 'a recorded preset uses Fire 2012');
  assert.deepStrictEqual(frames(fire.preset, 7), frames(fire.preset, 7));
  assert.notDeepStrictEqual(frames(fire.preset, 7), frames(fire.preset, 8));
});
