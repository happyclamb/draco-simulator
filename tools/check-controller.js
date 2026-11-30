#!/usr/bin/env node
// Checks the files downloaded from the real controller (controller/, see controller/README.md) against what this
// repo generates. Any file that isn't there is skipped.
//
//   node tools/check-controller.js [dir]    (npm run check-controller; dir defaults to controller/)
//
// - ledmap.json, ledmap1.json: same map as wled-files (npm run gen), and no "width"/"height" (WLED would treat the
//   strip as a 2D matrix)
// - cfg.json: LED outputs (hw.led.ins, read by WLED's cfg.cpp) start and length match the Wiring tab, in order;
//   total LED count matches; no output skips LEDs ("skip" shifts every LED after it); the brightness limiter as the
//   Power table recommends (Wiring tab, Max mA): per output (hw.led.maxpwr 0), each output's LED current (ledma) as the estimate uses, and its
//   max current (maxpwr) set and no higher than recommended
// - presets.json: every preset with segments sets "ledmap" (WLED keeps the last map loaded otherwise)
const fs = require('fs');
const path = require('path');
const { generate, outputs, ledSettings } = require('./gen-controller-files');

const DEFAULT_DIR = path.join(__dirname, '..', 'controller');

/** @returns {{ checked: string[], problems: string[] }} */
function checkController(dir = DEFAULT_DIR) {
  const checked = [], problems = [];
  const read = f => { const p = path.join(dir, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };
  const parse = (f, text) => { try { return JSON.parse(text); } catch (e) { problems.push(`${f}: not valid JSON (${e.message})`); return null; } };

  const gen = generate();
  for (const f of ['ledmap.json', 'ledmap1.json']) {
    const text = read(f); if (text === null) continue;
    checked.push(f);
    const got = parse(f, text), want = JSON.parse(gen[f]);
    if (!got) continue;
    for (const k of ['width', 'height']) if (k in got) problems.push(`${f}: has "${k}", so WLED treats the strip as a 2D matrix`);
    if (!Array.isArray(got.map)) { problems.push(`${f}: no "map" array`); continue; }
    if (got.map.length !== want.map.length) problems.push(`${f}: ${got.map.length} entries, the sculpture has ${want.map.length} LEDs`);
    const at = got.map.findIndex((v, i) => v !== want.map[i]);
    if (at >= 0 && got.map.length === want.map.length) problems.push(`${f}: differs from wled-files/${f} from logical LED ${at} (${got.map[at]} instead of ${want.map[at]}); upload the generated file`);
  }

  const cfgText = read('cfg.json');
  if (cfgText !== null) {
    checked.push('cfg.json');
    const cfg = parse('cfg.json', cfgText), led = cfg && cfg.hw && cfg.hw.led;
    if (cfg && !led) problems.push('cfg.json: no hw.led section');
    if (led) {
      const ins = Array.isArray(led.ins) ? led.ins : [], want = outputs();
      const n = want.reduce((a, o) => a + o.len, 0);
      if (led.total !== undefined && led.total !== n) problems.push(`cfg.json: hw.led.total is ${led.total}, the sculpture has ${n} LEDs`);
      if (ins.length !== want.length) problems.push(`cfg.json: ${ins.length} LED outputs, the Wiring tab has ${want.length}`);
      want.forEach((o, j) => {
        const b = ins[j]; if (!b) return;
        const len = b.len === undefined ? 1 : b.len, start = b.start === undefined ? 0 : b.start;
        if (start !== o.start || len !== o.len) problems.push(`cfg.json: output ${j + 1} is ${start}+${len}, the Wiring tab says ${o.name} ${o.start}+${o.len}`);
      });
      ins.forEach((b, j) => { if (b.skip) problems.push(`cfg.json: output ${j + 1} skips ${b.skip} LED(s), which shifts every LED after it`); });
      // the brightness limiter (WLED's cfg.cpp: hw.led.maxpwr is the total, 0 for the per-output limiter; each output's
      // ledma and maxpwr)
      const rec = ledSettings();
      if (led.maxpwr) problems.push(`cfg.json: hw.led.maxpwr is ${led.maxpwr} mA, WLED's total limiter, which can't keep each output within its fuse; tick "Use per-output limiter" and set each output's max current (Export tab)`);
      want.forEach((o, j) => {
        const b = ins[j], r = rec.outputs[j]; if (!b) return;
        if (b.ledma !== r.ledma) problems.push(`cfg.json: output ${j + 1} (${o.name}) LED current is ${b.ledma === undefined ? 'not set' : b.ledma + ' mA'}, the estimate uses ${r.ledma} mA`);
        if (!b.maxpwr) problems.push(`cfg.json: output ${j + 1} (${o.name}) has no max current, so the limiter doesn't cover it; set ${r.maxpwr} mA`);
        else if (b.maxpwr > r.maxpwr) problems.push(`cfg.json: output ${j + 1} (${o.name}) max current is ${b.maxpwr} mA, over the ${r.maxpwr} mA that keeps it within its fuse`);
      });
    }
  }

  const presetsText = read('presets.json');
  if (presetsText !== null) {
    checked.push('presets.json');
    const doc = parse('presets.json', presetsText);
    if (doc) for (const [k, p] of Object.entries(doc)) {
      if (p && typeof p === 'object' && p.seg && p.ledmap === undefined) problems.push(`presets.json: preset ${k} (${p.n || 'unnamed'}) doesn't set "ledmap"`);
    }
  }
  return { checked, problems };
}

module.exports = { checkController, DEFAULT_DIR };

if (require.main === module) {
  const dir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_DIR;
  const { checked, problems } = checkController(dir);
  if (!checked.length) { console.log(`nothing to check in ${path.relative(process.cwd(), dir) || '.'} (see controller/README.md)`); process.exit(0); }
  console.log(`checked ${checked.join(', ')}`);
  problems.forEach(p => console.error('  ' + p));
  if (problems.length) process.exit(1);
  console.log('all match');
}
