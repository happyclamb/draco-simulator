#!/usr/bin/env node
// Makes the controller match the repo, the source of truth for it (README, "Files for the controller"):
//
//   npm run push -- <address>          e.g. npm run push -- 192.168.1.50   (shows the plan, asks before sending)
//   npm run push -- <address> --yes    without asking (for scripts)
//
// Uploads the files the Downloads menu offers: the four ledmaps from wled-files (npm run gen: ledmap.json, then
// ledmap1.json to ledmap3.json) and
// presets/presets.json, which replaces every preset on the controller. Then sets the LED settings they rely on
// (wled-files/cfg-led.json) through /json/cfg: only those, never the network settings, never wsec.json. Setting the
// outputs last makes WLED rebuild them and reload ledmap.json, so no reboot (ToDo item 14's findings).
//
// It reads the board first. WLED rebuilds every output from what's sent, so each output starts from the board's own
// and only the fields the repo owns are laid over it (driver, frequency and the rest keep the board's values); while
// src/sculpture.json marks the GPIO unconfirmed, each output keeps the board's own pin. Before asking, it lists the
// presets on the controller that the upload would remove or overwrite, and every setting that changes, old and new.
// Untested against the real controller so far (CLAUDE.md).
const fs = require('fs');
const path = require('path');
const readline = require('readline/promises');
const { connect } = require('./wled-client');
const { generate, readConfig } = require('./gen-controller-files');
const { comparePresets, REPO_PRESETS_FILE } = require('./check-controller');

// the output fields the repo owns (wled-files/cfg-led.json); WLED's defaults for ones a board's cfg.json leaves out
const OUTPUT_FIELDS = ['start', 'len', 'pin', 'type', 'order', 'rev', 'skip', 'ledma', 'maxpwr'];
const WLED_DEFAULTS = { start: 0, len: 1, type: 22, order: 0, rev: false, skip: 0 };

const parse = text => { try { return text === null ? null : JSON.parse(text); } catch (e) { return undefined; } };
const sameJson = (a, b) => { const x = parse(a), y = parse(b); return x !== undefined && y !== undefined && JSON.stringify(x) === JSON.stringify(y); };
const show = v => (v === undefined ? 'not set' : JSON.stringify(v));

/** What a push would do to the controller at `c` (a wled-client connection). Reads the board; sends nothing. */
async function plan(c, { ctl = readConfig().controller, repoPresetsFile = REPO_PRESETS_FILE } = {}) {
  const gen = generate(), repoText = fs.readFileSync(repoPresetsFile, 'utf8');
  const ours = [
    { name: 'ledmap.json', text: gen['ledmap.json'], what: 'Body order' },
    { name: 'ledmap1.json', text: gen['ledmap1.json'], what: 'Spiral' },
    { name: 'ledmap2.json', text: gen['ledmap2.json'], what: 'Spine' },
    { name: 'ledmap3.json', text: gen['ledmap3.json'], what: 'Hubs by height' },
    { name: 'presets.json', text: repoText, what: 'the repo\'s presets: replaces every preset on the controller' }
  ];
  const files = [];
  for (const f of ours) {
    const board = await c.read(f.name);
    files.push(Object.assign({}, f, { state: board === null ? 'new' : sameJson(board, f.text) ? 'same' : 'replaces' }));
  }
  // presets on the controller that the upload would remove or overwrite
  const boardPresets = parse(await c.read('presets.json')) || {};
  const lost = comparePresets(boardPresets, JSON.parse(repoText)).filter(d => d.kind !== 'missing');

  // the LED settings: the repo's fields laid over each of the board's outputs
  const want = JSON.parse(gen['cfg-led.json']);
  const boardCfg = parse(await c.read('cfg.json')) || {};
  const boardLed = (boardCfg.hw && boardCfg.hw.led) || {}, boardIns = Array.isArray(boardLed.ins) ? boardLed.ins : [];
  const changes = [], notes = [];
  const ins = want.hw.led.ins.map((o, j) => {
    const b = boardIns[j] || {}, out = Object.assign({}, b, o);
    if (!ctl.gpioConfirmed) {
      if (Array.isArray(b.pin) && b.pin.length) out.pin = b.pin;
      else notes.push(`output ${j + 1}: the board has no pin set, so it gets GPIO ${o.pin[0]} from src/sculpture.json (not yet checked)`);
    }
    OUTPUT_FIELDS.forEach(k => {
      const old = b[k] === undefined ? WLED_DEFAULTS[k] : b[k];
      if (JSON.stringify(old) !== JSON.stringify(out[k])) changes.push(`output ${j + 1}: ${k} ${show(old)} → ${show(out[k])}`);
    });
    return out;
  });
  boardIns.slice(ins.length).forEach((b, i) => changes.push(`output ${ins.length + i + 1} (${b.start}+${b.len}) is removed: the sculpture uses ${ins.length} outputs`));
  if (!ctl.gpioConfirmed && boardIns.length) notes.push('the pins stay as the board has them: src/sculpture.json marks the GPIO unconfirmed (controller.gpioConfirmed)');
  if ((boardLed.maxpwr || 0) !== 0) changes.push(`brightness limiter: total (${boardLed.maxpwr} mA) → per output`);
  if (boardLed.total !== undefined && boardLed.total !== want.hw.led.total) changes.push(`LED total ${boardLed.total} → ${want.hw.led.total}`);
  const part = { hw: { led: { total: want.hw.led.total, maxpwr: 0, ins } } };
  if (want.def) {
    part.def = want.def;
    const old = boardCfg.def ? boardCfg.def.ps : undefined;
    if (old !== want.def.ps) changes.push(`boot preset ${show(old)} → ${want.def.ps}`);
  }
  return { files, lost, part, changes, notes, upToDate: files.every(f => f.state === 'same') && !changes.length };
}

/** The plan as text, for the confirmation. */
function describe(p, base) {
  const lines = [`Push to ${base}:`];
  const up = p.files.filter(f => f.state !== 'same'), same = p.files.filter(f => f.state === 'same');
  up.forEach(f => lines.push(`  upload ${f.name} (${f.what})${f.state === 'new' ? ', new on the controller' : ''}`));
  if (same.length) lines.push(`  already the same: ${same.map(f => f.name).join(', ')}`);
  if (p.changes.length) { lines.push('  LED settings that change:'); p.changes.forEach(x => lines.push('    ' + x)); }
  else lines.push('  LED settings: no change');
  p.notes.forEach(x => lines.push('  note: ' + x));
  if (p.lost.length && up.some(f => f.name === 'presets.json')) {
    lines.push('  presets on the controller this replaces (pull them into presets/presets.json first to keep them):');
    p.lost.forEach(d => lines.push('    ' + d.text));
  }
  return lines.join('\n');
}

/**
 * Pushes the repo to the controller. confirm(text) is asked before anything is sent (resolve true to go ahead).
 * @returns {Promise<{ sent: string[], plan: any, cancelled?: boolean }>}
 */
async function push({ address, confirm, log = () => {}, ctl, repoPresetsFile }) {
  const c = connect(address);
  const p = await plan(c, { ctl, repoPresetsFile });
  if (p.upToDate) { log(`The controller at ${c.base} already matches the repo: nothing to push.`); return { sent: [], plan: p }; }
  const text = describe(p, c.base);
  log(text);
  if (!(await confirm(text))) { log('Nothing sent.'); return { sent: [], plan: p, cancelled: true }; }
  const sent = [];
  for (const f of p.files.filter(x => x.state !== 'same')) { await c.upload(f.name, f.text); sent.push(f.name); }
  if (p.changes.length) { await c.setConfig(p.part); sent.push('LED settings'); }   // last: it reloads ledmap.json too
  log(`Sent: ${sent.join(', ')}. Run npm run pull -- ${address} to check the controller now matches.`);
  return { sent, plan: p };
}

module.exports = { push, plan, describe };

if (require.main === module) {
  const args = process.argv.slice(2), yes = args.includes('--yes'), address = args.find(a => !a.startsWith('--'));
  const confirm = async () => {
    if (yes) return true;
    if (!process.stdin.isTTY) { console.error('Not asking without a terminal: add --yes to push anyway.'); return false; }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const a = await rl.question('Push these? (y/N) '); rl.close();
    return /^y(es)?$/i.test(a.trim());
  };
  push({ address, confirm, log: s => console.log(s) }).then(r => { if (r.cancelled) process.exit(1); },
    e => { console.error(e.message); process.exit(1); });
}
