// The WLED engine on its own: every ported effect runs cleanly, and segment mapping behaves like WLED.
const test = require('node:test');
const assert = require('node:assert');
const { loadEngine } = require('./harness');
const W = loadEngine();

test('every ported effect runs in many segment configurations without bad pixels', () => {
  const variants = [{ grp: 1 }, { grp: 3 }, { rev: true }, { mi: true }, { of: 7 }, { grp: 3, spc: 1, rev: true },
    { o1: true, o2: true, o3: true }, { pal: 11 }, { pal: 35 }, { pal: 50 }, { sx: 0, ix: 0 }, { sx: 255, ix: 255 },
    { pal: 5, col: [[255, 0, 0], [0, 0, 255], [0, 255, 0]] }];
  for (const fx of W.SUPPORTED) for (const v of variants) {
    const sim = new W.Sim(); sim.resize(400);
    sim.apply({ on: true, bri: 200, seg: [Object.assign({ id: 0, start: 10, stop: 300, fx, sx: 128, ix: 128, col: [[255, 160, 0], [0, 0, 0], [0, 0, 0]] }, v), { id: 1, start: 300, stop: 390, fx: 9 }] });
    const px = new Uint32Array(400);
    for (let f = 0; f < 200; f++) {
      sim.frame(); sim.now += 23; sim.render(px);
      for (const x of px) assert.ok(Number.isInteger(x) && x >= 0 && x <= 0xFFFFFF, `fx ${fx} ${JSON.stringify(v)} gave ${x}`);
    }
  }
});

test('grouping, reverse, mirror, offset and spacing map pixels like WLED', () => {
  const sim = new W.Sim(); sim.resize(20); const px = new Uint32Array(20);
  const show = seg => {
    sim.segs = []; sim.resize(20);
    sim.apply({ bri: 255, seg: [Object.assign({ id: 0, fx: 0, col: [[0, 0, 0]] }, seg)] });
    const s = sim.segs[0]; for (let i = 0; i < s.vLen; i++) s.buf[i] = i + 1;
    sim.render(px); return [...px].join(',');
  };
  const z = n => ',0'.repeat(n);
  assert.strictEqual(show({ start: 0, stop: 10, grp: 3 }), '1,1,1,2,2,2,3,3,3,4' + z(10));
  assert.strictEqual(show({ start: 0, stop: 5, rev: true }), '5,4,3,2,1' + z(15));
  assert.strictEqual(show({ start: 0, stop: 6, mi: true }), '1,2,3,3,2,1' + z(14));
  assert.strictEqual(show({ start: 0, stop: 5, of: 2 }), '4,5,1,2,3' + z(15));
  assert.strictEqual(show({ start: 0, stop: 8, grp: 2, spc: 1 }), '1,1,0,2,2,0,3,3' + z(12));
});

test('deleting segments in one update removes exactly those segments', () => {
  const sim = new W.Sim(); sim.resize(2000);
  const clear = k => Array.from({ length: 32 - k }, (_, j) => ({ id: k + j, stop: 0 }));
  sim.apply({ seg: [...Array.from({ length: 9 }, (_, i) => ({ id: i, start: i * 200, stop: (i + 1) * 200, fx: 67 })), ...clear(9)] });
  assert.strictEqual(sim.segs.length, 9);
  sim.apply({ seg: [{ id: 0, start: 0, stop: 2000, fx: 9 }, ...clear(1)] });
  assert.strictEqual(sim.segs.length, 1);
});

test('presets can switch ledmaps and WLED keeps the last one', () => {
  const sim = new W.Sim(); sim.resize(10);
  const ten = Array.from({ length: 10 }, (_, i) => i);
  sim.setLedmap(0, ten); sim.setLedmap(1, ten.slice().reverse());   // both map files installed
  sim.apply({ ledmap: 1, seg: [{ id: 0, start: 0, stop: 10 }] }); assert.strictEqual(sim.ledmap, 1);
  sim.apply({ seg: [{ id: 0, fx: 9 }] });                        assert.strictEqual(sim.ledmap, 1);
  sim.apply({ ledmap: 0 });                                       assert.strictEqual(sim.ledmap, 0);
});
