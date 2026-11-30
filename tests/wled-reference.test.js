// Compare the port's maths and gradient palettes against WLED's own C++ (needs g++; skipped otherwise).
const test = require('node:test');
const assert = require('node:assert');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { loadEngine } = require('./harness');

const CPP = path.join(__dirname, 'cpp');
const hasGpp = (() => { try { execSync('g++ --version', { stdio: 'ignore' }); return true; } catch { return false; } })();
const W = loadEngine();

test('sin16, sin8, colour blend/fade, HSV wheel, palette lookup and beat timing match WLED exactly', { skip: !hasGpp && 'g++ not installed' }, () => {
  const exe = path.join(CPP, 'math_ref.out');
  execSync(`g++ -O1 -o "${exe}" "${path.join(CPP, 'wled_math_ref.cpp')}"`);
  const lines = execSync(`"${exe}"`, { maxBuffer: 1 << 24 }).toString().trim().split('\n');
  const pal = lines[0].trim().split(' ').map(Number), T = W._t;
  let bad = 0;
  for (const ln of lines.slice(1)) {
    const [l, r] = ln.split(' | ');
    const [a, b, t, h, s, v, idx, ms, bt, bpm] = l.split(' ').map(Number), exp = r.split(' ').map(Number);
    T.setNow(ms);
    const got = [T.sin16(h), T.sin8(t), T.blend(a, b, t), T.fade(a, t, true), T.fade(a, t, false), T.hsvRainbow(h, s, v), T.palLookup(pal, idx, v, bt), T.beat88(bpm)];
    got.forEach((g, k) => { if (g !== exp[k]) bad++; });
  }
  assert.strictEqual(bad, 0, `${bad} mismatches across ${lines.length - 1} cases`);
});

test('all gradient palettes load like WLED', { skip: !hasGpp && 'g++ not installed' }, () => {
  // generate a C++ program holding the same palette bytes, using WLED's loader (fill_gradient + loadDynamicGradientPalette)
  const data = fs.readFileSync(path.join(__dirname, '..', 'src', 'wled-data.js'), 'utf8');
  const grads = JSON.parse(data.match(/const WPAL_GRAD=(\[.*?\]);\n/)[1]);
  const arrs = grads.map((g, i) => `const uint8_t g${i}[]={${g.join(',')}};`).join('\n');
  const src = fs.readFileSync(path.join(CPP, 'gradient_loader.cpp.in'), 'utf8')
    .replace('/*ARRAYS*/', arrs).replace('/*LIST*/', grads.map((_, i) => 'g' + i).join(','));
  const cpp = path.join(CPP, 'gp_ref.cpp'), exe = path.join(CPP, 'gp_ref.out');
  fs.writeFileSync(cpp, src);
  execSync(`g++ -O1 -o "${exe}" "${cpp}"`);
  const exp = execSync(`"${exe}"`).toString().trim().split('\n').map(l => l.trim().split(' ').map(Number));
  const sim = new W.Sim(); sim.resize(16);
  exp.forEach((row, i) => {
    sim.apply({ seg: [{ id: 0, start: 0, stop: 16, pal: 13 + i, fx: 0 }] });
    assert.deepStrictEqual([...sim.segs[0].palette], row, `palette ${13 + i}`);
  });
});
