// The sample presets name their effects and palettes; ids are looked up through the engine's info(), because WLED
// renumbers effects between versions (77 was Meteor Smooth before WLED 16, Copy Segment since).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadPage, loadEngine, SRC } = require('./harness');

const code = fs.readFileSync(path.join(SRC, 'app', 'presets.js'), 'utf8');
const samples = code.slice(code.indexOf('function samplePresets()'), code.indexOf('function loadText('));

test('sample presets use effect and palette names, not ids', () => {
  assert.ok(samples.length > 1000, 'found samplePresets()');
  assert.deepStrictEqual(samples.match(/\bfx: *\d+/g), null, 'numeric effect ids in samplePresets()');
  assert.deepStrictEqual(samples.match(/\bpal: *[1-9]\d*/g), null, 'numeric palette ids in samplePresets()');
});

test('every name the samples use is a ported effect or a known palette', () => {
  const info = new (loadEngine().Sim)().info();
  const fx = [...samples.matchAll(/fxId\('([^']+)'\)/g)].map(m => m[1]), pal = [...samples.matchAll(/palId\('([^']+)'\)/g)].map(m => m[1]);
  assert.ok(fx.length >= 7, 'found the effect names');
  for (const n of fx) assert.ok(info.ported.includes(info.effects.indexOf(n)), `${n} is a ported effect`);
  for (const n of pal) assert.ok(info.palettes.includes(n), `${n} is a palette`);
});

test('sample presets are unchanged (tests/fixtures/sample-presets.json)', () => {
  const want = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-presets.json'), 'utf8');
  assert.ok(loadPage().$('psText').value === want, 'the sample presets the page writes on a first visit changed');
});

test('Fire: the flames climb most of the way up every tube and sometimes reach the end, still flickering', () => {
  // the sample as the page writes it, run seeded for 30 s; reach = the furthest pixel visibly alight (heat 80+)
  const fire = Object.values(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-presets.json'), 'utf8'))).find(p => p && p.n === 'Fire tubes, flame-tip hubs');
  const sim = new (loadEngine().Sim)(); sim.seed(1); sim.resize(fire.seg.reduce((m, e) => Math.max(m, e.stop || 0), 0));
  sim.apply(JSON.parse(JSON.stringify(fire)));
  const tubes = sim.segs.filter(s => s.fx === 66 && /^(Head|Body \d|Tail)$/.test(s.n));
  assert.strictEqual(tubes.length, 5);
  const st = tubes.map(() => ({ sum: 0, n: 0, end: 0 }));
  for (let f = 0; f < 1300; f++) {
    sim.step(23); if (f < 200) continue;
    tubes.forEach((s, k) => { const h = s.env.data; let far = 0; for (let i = 0; i < s.vLen; i++) if (h[i] >= 80) far = i;
      const r = (far + 1) / s.vLen; st[k].sum += r; st[k].n++; if (r >= 0.9) st[k].end++; });
  }
  tubes.forEach((s, k) => {
    const typical = st[k].sum / st[k].n, end = st[k].end / st[k].n;
    assert.ok(typical >= 0.8, `${s.n}: flames typically reach ${(typical * 100).toFixed(0)}% (want 80%+)`);
    assert.ok(end >= 0.15 && end <= 0.7, `${s.n}: the last 10% is alight ${(end * 100).toFixed(0)}% of the time (want 15-70%: sometimes, still flickering)`);
  });
});
