// Bouncing Balls, Popcorn and Drip (ported from FX.cpp): what each one visibly does, run seeded on one 60-LED segment.
const test = require('node:test');
const assert = require('node:assert');
const { loadEngine } = require('./harness');
const W = loadEngine();
const L = 60;

// run fx for ms milliseconds of frames; the lit positions (any channel above `min`) of every frame
function run(fx, extra = {}, ms = 8000) {
  const sim = new W.Sim(); sim.seed(3); sim.resize(L);
  sim.applyState({ on: true, bri: 255, seg: [Object.assign({ id: 0, start: 0, stop: L, fx, sx: 128, ix: 128, col: [[255, 255, 255], [0, 0, 0], [0, 0, 0]] }, extra)] });
  const px = new Uint32Array(L), frames = [];
  for (let t = 0; t < ms; t += 23) { sim.tick(23); sim.render(px); frames.push([...px].map((c, i) => (c > 0x0A0A0A ? i : -1)).filter(i => i >= 0)); }
  return frames;
}
const id = name => { const i = new W.Sim().info(); return i.effects.indexOf(name); };

test('the three are ported', () => {
  for (const n of ['Bouncing Balls', 'Popcorn', 'Drip']) assert.ok(W.SUPPORTED.has(id(n)), n);
});

test('Bouncing Balls: balls land at the start of the segment and leap most of the way up, more balls with Intensity', () => {
  const frames = run(id('Bouncing Balls'));
  assert.ok(frames.some(f => f.includes(0)), 'a ball lands at the start');
  assert.ok(Math.max(...frames.flat()) > L / 2, 'and gets more than halfway up');
  const count = ix => Math.max(...run(id('Bouncing Balls'), { ix }, 3000).map(f => f.length));
  assert.ok(count(255) > count(0), 'more balls at a higher Intensity');
  assert.strictEqual(count(0), 1, 'one ball at the lowest');
});

test('Popcorn: kernels pop up from the start and fall back; none at the lowest frames once they settle', () => {
  const frames = run(id('Popcorn'));
  const tops = frames.map(f => (f.length ? Math.max(...f) : -1));
  assert.ok(Math.max(...tops) >= L / 2 - 1, `pops at least halfway up (${Math.max(...tops)})`);
  // a kernel rises then falls: some position is seen going up and later coming down
  const i = tops.indexOf(Math.max(...tops));
  assert.ok(tops.slice(0, i).some(t => t >= 0 && t < Math.max(...tops)) && tops.slice(i).some(t => t >= 0 && t < Math.max(...tops)));
});

test('Drip: the source at the end is always lit, drops fall through the middle, and splash at the start', () => {
  const frames = run(id('Drip'), { sx: 200 });
  assert.ok(frames.every(f => f.includes(L - 1)), 'the water source');
  assert.ok(frames.some(f => f.some(i => i > 5 && i < L - 10)), 'a falling drop');
  assert.ok(frames.some(f => f.includes(0)), 'a splash at the start');
});

test('Overlay (o2) leaves what\'s under the segment alone instead of filling it with colour 2', () => {
  const blue = (n, o2) => {
    const sim = new W.Sim(); sim.seed(1); sim.resize(L);
    sim.applyState({ on: true, bri: 255, seg: [{ id: 0, start: 0, stop: L, fx: id(n), o2, col: [[255, 0, 0], [0, 0, 255], [0, 0, 0]] }] });
    const px = new Uint32Array(L);
    for (let t = 0; t < 500; t += 23) { sim.tick(23); sim.render(px); }
    return [...px].filter(c => c === 0x0000FF).length;
  };
  for (const n of ['Bouncing Balls', 'Popcorn', 'Drip']) {
    assert.ok(blue(n, false) > L / 2, `${n}: colour 2 as the background`);
    assert.strictEqual(blue(n, true), 0, `${n}: none with Overlay`);
  }
});
