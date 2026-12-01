#!/usr/bin/env node
// Checks the files downloaded from the real controller (controller/, see controller/README.md) against what this
// repo generates. Any file that isn't there is skipped.
//
//   node tools/check-controller.js [dir]    (npm run check-controller; dir defaults to controller/)
//
// - ledmap.json, ledmap1.json, ledmap2.json, ledmap3.json: same map as wled-files (npm run gen), and no "width"/"height" (WLED would treat the
//   strip as a 2D matrix)
// - cfg.json: LED outputs (hw.led.ins, read by WLED's cfg.cpp) start and length match the Wiring tab, in order;
//   total LED count matches; no output skips LEDs ("skip" shifts every LED after it); the brightness limiter as the
//   Power tab recommends (Max mA): per output (hw.led.maxpwr 0), each output's LED current (ledma) as the estimate uses, and its
//   max current (maxpwr) set and no higher than recommended; each output's data pin, LED type and colour order, and
//   the boot preset (def.ps, once chosen), as src/sculpture.json's controller section says
// - presets.json: every preset with segments sets "ledmap" (WLED keeps the last map loaded otherwise); and the same
//   presets as the repo's presets/presets.json (the ones a push would upload), slot by slot
const fs = require('fs');
const path = require('path');
const { generate, outputs, ledSettings, readConfig } = require('./gen-controller-files');
const { LED_TYPES, COLOUR_ORDERS } = require('./sculpture-check');

// the ledmap files the repo generates (wled-files), in order: Body order, Spiral, Spine, Hubs by height
const LEDMAP_FILES = ['ledmap.json', 'ledmap1.json', 'ledmap2.json', 'ledmap3.json'];

const DEFAULT_DIR = path.join(__dirname, '..', 'controller');

const { samePreset } = new Function(fs.readFileSync(path.join(__dirname, '..', 'src', 'preset-json.js'), 'utf8') + '\nreturn { samePreset };')();
const REPO_PRESETS_FILE = path.join(__dirname, '..', 'presets', 'presets.json');

/**
 * The controller's presets against the repo's, slot by slot: each that's only on the controller (a push would remove
 * it), missing from it, or different. samePreset ignores what WLED adds or drops on saving, so an upload pulled back
 * unchanged matches. Also used by tools/push.js to warn before replacing them.
 * @returns {{ slot: string, kind: 'only-controller' | 'missing' | 'differs', text: string }[]}
 */
function comparePresets(board, repo) {
  const real = v => v && typeof v === 'object' && Object.keys(v).length > 0, name = (p, k) => `preset ${k} (${p.n || 'unnamed'})`;
  const keys = [...new Set([...Object.keys(board), ...Object.keys(repo)])].filter(k => /^\d+$/.test(k)).sort((a, b) => a - b);
  const out = [];
  for (const k of keys) {
    const c = board[k], r = repo[k];
    if (real(c) && !real(r)) out.push({ slot: k, kind: 'only-controller', text: `${name(c, k)} is only on the controller, not in presets/presets.json (a push would remove it)` });
    else if (!real(c) && real(r)) out.push({ slot: k, kind: 'missing', text: `${name(r, k)} from presets/presets.json isn't on the controller` });
    else if (real(c) && !samePreset(c, r)) out.push({ slot: k, kind: 'differs', text: `${name(c, k)} differs from presets/presets.json` + (c.n !== r.n ? ` (${name(r, k)} there)` : '') });
  }
  return out;
}

/** ctl: the controller section to check against (src/sculpture.json's), repoPresetsFile: the repo's presets; tests
 * pass edited copies
 * @returns {{ checked: string[], problems: string[] }} */
function checkController(dir = DEFAULT_DIR, ctl = readConfig().controller, repoPresetsFile = REPO_PRESETS_FILE) {
  const checked = [], problems = [];
  const read = f => { const p = path.join(dir, f); return fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; };
  const parse = (f, text) => { try { return JSON.parse(text); } catch (e) { problems.push(`${f}: not valid JSON (${e.message})`); return null; } };

  const gen = generate();
  for (const f of LEDMAP_FILES) {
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
      if (led.maxpwr) problems.push(`cfg.json: hw.led.maxpwr is ${led.maxpwr} mA, WLED's total limiter, which can't keep each output within its fuse; tick "Use per-output limiter" and set each output's max current (Power tab, Max mA)`);
      want.forEach((o, j) => {
        const b = ins[j], r = rec.outputs[j]; if (!b) return;
        if (b.ledma !== r.ledma) problems.push(`cfg.json: output ${j + 1} (${o.name}) LED current is ${b.ledma === undefined ? 'not set' : b.ledma + ' mA'}, the estimate uses ${r.ledma} mA`);
        if (!b.maxpwr) problems.push(`cfg.json: output ${j + 1} (${o.name}) has no max current, so the limiter doesn't cover it; set ${r.maxpwr} mA`);
        else if (b.maxpwr > r.maxpwr) problems.push(`cfg.json: output ${j + 1} (${o.name}) max current is ${b.maxpwr} mA, over the ${r.maxpwr} mA that keeps it within its fuse`);
      });
      // the controller section (src/sculpture.json): data pin, LED type and colour order per output, as WLED's cfg.cpp
      // reads them (type defaults to 22, order to 0; order's upper nibble is a white-channel swap)
      want.forEach((o, j) => {
        const b = ins[j]; if (!b) return;
        const pin = Array.isArray(b.pin) ? b.pin[0] : undefined, type = b.type === undefined ? 22 : b.type, order = (b.order | 0) & 0x0F;
        if (pin !== ctl.gpio[j]) problems.push(`cfg.json: output ${j + 1} (${o.name}) uses GPIO ${pin === undefined ? '(none)' : pin}, src/sculpture.json says ${ctl.gpio[j]}` +
          (ctl.gpioConfirmed ? '' : ' (not yet checked on the board: if the board is right, correct controller.gpio and set gpioConfirmed)'));
        if (type !== LED_TYPES[ctl.ledType]) problems.push(`cfg.json: output ${j + 1} (${o.name}) is LED type ${type}, src/sculpture.json says ${ctl.ledType} (${LED_TYPES[ctl.ledType]})`);
        if (order !== COLOUR_ORDERS[ctl.colourOrder]) {
          const name = Object.keys(COLOUR_ORDERS).find(k => COLOUR_ORDERS[k] === order) || `order ${order}`;
          problems.push(`cfg.json: output ${j + 1} (${o.name}) colour order is ${name}, src/sculpture.json says ${ctl.colourOrder}`);
        }
      });
    }
    // the boot preset, once chosen
    const ps = cfg && cfg.def ? cfg.def.ps : undefined;
    if (cfg && ctl.bootPreset !== null && ps !== ctl.bootPreset) problems.push(`cfg.json: the boot preset is ${ps === undefined || ps === 0 ? 'not set' : ps}, src/sculpture.json says ${ctl.bootPreset}`);
  }

  const presetsText = read('presets.json');
  if (presetsText !== null) {
    checked.push('presets.json');
    const doc = parse('presets.json', presetsText);
    if (doc) for (const [k, p] of Object.entries(doc)) {
      if (p && typeof p === 'object' && p.seg && p.ledmap === undefined) problems.push(`presets.json: preset ${k} (${p.n || 'unnamed'}) doesn't set "ledmap"`);
    }
    // against the repo's presets (presets/presets.json): what the controller has that the repo doesn't, or has differently.
    // samePreset ignores what WLED adds or drops on saving, so an upload pulled back unchanged matches
    if (doc && fs.existsSync(repoPresetsFile))
      comparePresets(doc, JSON.parse(fs.readFileSync(repoPresetsFile, 'utf8'))).forEach(d => problems.push(`presets.json: ${d.text}`));
  }
  return { checked, problems };
}

module.exports = { checkController, comparePresets, DEFAULT_DIR, REPO_PRESETS_FILE, LEDMAP_FILES };

if (require.main === module) {
  const dir = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_DIR;
  const { checked, problems } = checkController(dir);
  if (!checked.length) { console.log(`nothing to check in ${path.relative(process.cwd(), dir) || '.'} (see controller/README.md)`); process.exit(0); }
  console.log(`checked ${checked.join(', ')}`);
  problems.forEach(p => console.error('  ' + p));
  if (problems.length) process.exit(1);
  console.log('all match');
}
