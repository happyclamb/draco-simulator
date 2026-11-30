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

test('the brightness limiter matches WLED\'s applyABL, global and per output, on 3,000 generated cases', { skip: !hasGpp && 'g++ not installed' }, () => {
  // tests/cpp/wled_abl_ref.cpp: WLED's own limiter code; each case lists its buses (length, mA per LED, limit, two
  // colours as sent), then what WLED did: each bus's dimming and channel sum after it, and the current it reports
  const exe = path.join(CPP, 'abl_ref.out');
  execSync(`g++ -O1 -o "${exe}" "${path.join(CPP, 'wled_abl_ref.cpp')}"`);
  const lines = execSync(`"${exe}"`, { maxBuffer: 1 << 24 }).toString().trim().split('\n');
  const P = new Function(fs.readFileSync(path.join(__dirname, '..', 'src', 'power.js'), 'utf8') + '\nreturn { outputMilliamps, limiterBri, fadeVideo };')();
  const ch = c => [(c >>> 16) & 255, (c >>> 8) & 255, c & 255];
  let bad = 0; const first = [];
  for (const ln of lines) {
    const [l, r] = ln.split(' | ');
    const parts = l.split(';').map(s => s.trim()).filter(Boolean);
    const [mode, maxMa] = parts[0].split(' ').map(Number);
    const buses = parts.slice(1).map(s => { const [len, ledma, maxpwr, c1, c2] = s.split(' ').map(Number); return { len, ledma, maxpwr, c1, c2 }; });
    const exp = r.split(';').map(s => s.trim()).filter(Boolean);
    const usedMa = Number(exp.pop());
    // each bus's estimate, as power.js makes it for the page (colours here are already as sent: no gamma, full brightness)
    const ma = buses.map(b => {
      const px = Array.from({ length: b.len }, (_, i) => (i % 2 ? b.c2 : b.c1));
      return P.outputMilliamps(px, 0, b.len, 255, { colourGamma: 1, model: b.ledma === 255 ? 'ws2815' : 'spec', mAPerLed: b.ledma, standbyMa: 1 });
    });
    const got = P.limiterBri(ma, buses.map(b => b.len), mode === 0 ? 'total' : 'output', mode === 0 ? maxMa : buses.map(b => b.maxpwr));
    const sums = buses.map((b, j) => {
      const s1 = P.fadeVideo(ch(b.c1), got.bri[j]).reduce((a, v) => a + v, 0), s2 = P.fadeVideo(ch(b.c2), got.bri[j]).reduce((a, v) => a + v, 0);
      return s1 * Math.ceil(b.len / 2) + s2 * Math.floor(b.len / 2);
    });
    const mine = buses.map((_, j) => `${got.bri[j]} ${sums[j]}`).concat(String(got.usedMa));
    if (mine.join(';') !== exp.concat(String(usedMa)).join(';')) { bad++; if (first.length < 3) first.push(`${ln}\n  port: ${mine.join('; ')}`); }
  }
  assert.strictEqual(bad, 0, `${bad} of ${lines.length} cases differ, e.g.\n${first.join('\n')}`);
});
