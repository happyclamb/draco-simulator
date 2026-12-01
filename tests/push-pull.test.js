// npm run push and npm run pull (tools/push.js, tools/pull.js, tools/wled-client.js) against a stand-in WLED: a small
// server with the same endpoints (WLED 16.0.1's wled_server.cpp) and files in memory. It behaves like WLED where it
// matters: /edit refuses wsec.json and leaves it out of the list; /json/cfg changes only what's sent, and a posted
// hw.led.ins rebuilds every output, dropping any without a pin (cfg.cpp). Untested against the real controller.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { pull } = require('../tools/pull');
const { push } = require('../tools/push');
const { connect } = require('../tools/wled-client');
const { generate, readConfig } = require('../tools/gen-controller-files');
const { REPO_PRESETS_FILE } = require('../tools/check-controller');
const { loadPage } = require('./harness');

const REPO = fs.readFileSync(REPO_PRESETS_FILE, 'utf8');
const CTL = readConfig().controller;

// a board as QuinLED's installer might leave it: 8 outputs of 30 LEDs on other pins, the RMT/I2S driver set, WLED's
// default 55 mA per LED and its total limiter; Wi-Fi settings; a preset made in WLED
function boardFiles() {
  const ins = [16, 17, 18, 19, 21, 22, 23, 25].map((pin, j) => ({ start: j * 30, len: 30, pin: [pin], order: 0, rev: false, skip: 0, type: 22, ref: false, rgbwm: 0, freq: 0, drv: 1, ledma: 55, maxpwr: 850 }));
  const cfg = { rev: [1, 0], vid: 2605010, id: { name: 'WLED-Octa' }, nw: { ins: [{ ssid: 'home-wifi' }] }, hw: { led: { total: 240, maxpwr: 850, ins } }, def: { ps: 0 } };
  const presets = { 0: {}, 1: { n: 'Made in WLED', on: true, bri: 128, seg: [{ id: 0, start: 0, stop: 240, fx: 9 }] } };
  return { 'cfg.json': JSON.stringify(cfg), 'presets.json': JSON.stringify(presets), 'ledmap.json': '{"map":[1,0]}', 'wsec.json': '{"nw":{"ins":[{"psk":"secret"}]}}' };
}

// the stand-in WLED; opts.locked: the settings PIN is set (401); opts.refuseUpload: /upload fails (500);
// opts.failRead: reading that file fails (500); opts.refuseCfg: /json/cfg answers with WLED's JSON error (400)
async function standIn(files = boardFiles(), opts = {}) {
  const log = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), send = (code, body, type = 'text/plain') => { res.writeHead(code, { 'Content-Type': type }); res.end(body); };
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    log.push(`${req.method} ${url.pathname}${url.search}`);
    if (opts.locked && (url.pathname === '/edit' || url.pathname === '/upload' || url.pathname === '/json/cfg')) return send(401, 'Unlock settings using PIN code!');
    if (req.method === 'GET' && url.pathname === '/edit') {
      const func = url.searchParams.get('func');
      if (func === 'list') return send(200, JSON.stringify(Object.keys(files).filter(f => f !== 'wsec.json').map(f => ({ name: '/' + f, type: 'file', size: files[f].length }))), 'application/json');
      const name = (url.searchParams.get('path') || '').replace(/^\//, '');
      if (!(name in files)) return send(404, 'File not found');
      if (name === 'wsec.json') return send(403, 'Access Denied');
      if (name === opts.failRead) return send(500, 'Internal error');
      return send(200, files[name], 'application/json');
    }
    if (req.method === 'POST' && url.pathname === '/upload') {
      if (opts.refuseUpload) return send(500, 'Upload failed');
      const form = await new Response(body, { headers: { 'content-type': req.headers['content-type'] } }).formData();
      for (const [, f] of form) files[f.name.replace(/^\//, '')] = await f.text();
      return send(200, 'File Uploaded!');
    }
    if (req.method === 'POST' && url.pathname === '/json/cfg') {
      if (opts.refuseCfg) return send(400, '{"error":9}', 'application/json');
      const part = JSON.parse(body.toString()), cfg = JSON.parse(files['cfg.json']);
      const led = part.hw && part.hw.led;
      if (led) {
        for (const k of Object.keys(led)) if (k !== 'ins') cfg.hw.led[k] = led[k];
        if (led.ins) cfg.hw.led.ins = led.ins.filter(e => Array.isArray(e.pin) && e.pin.length);   // cfg.cpp: no pin, no output
      }
      if (part.def) cfg.def = Object.assign(cfg.def || {}, part.def);
      files['cfg.json'] = JSON.stringify(cfg);
      return send(200, '{"success":true}', 'application/json');
    }
    send(404, 'Not found');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { files, log, address: `127.0.0.1:${server.address().port}`, close: () => new Promise(r => server.close(r)) };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'draco-pull-'));
async function closedAddress() { const s = await standIn(); const a = s.address; await s.close(); return a; }

// ---- pull ----
test('pull downloads cfg.json, presets.json and the ledmaps, never wsec.json, and checks them', async () => {
  const board = await standIn(), dir = tmp();
  try {
    const r = await pull({ address: board.address, dir });
    assert.deepStrictEqual(r.got, ['cfg.json', 'presets.json', 'ledmap.json']);
    assert.deepStrictEqual(r.missing, ['ledmap1.json', 'ledmap2.json', 'ledmap3.json']);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['cfg.json', 'ledmap.json', 'presets.json']);
    assert.strictEqual(fs.readFileSync(path.join(dir, 'presets.json'), 'utf8'), board.files['presets.json'], 'as the controller has it');
    assert.ok(!board.log.some(l => l.includes('wsec')), 'never even asked for wsec.json');
    assert.deepStrictEqual(r.check.checked, ['ledmap.json', 'cfg.json', 'presets.json']);
    assert.ok(r.check.problems.some(p => /preset 1 \(Made in WLED\) differs from presets\/presets\.json/.test(p)), 'and checks them against the repo');
  } finally { await board.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the client refuses wsec.json whatever WLED would allow', async () => {
  const c = connect('127.0.0.1:9');
  await assert.rejects(c.read('wsec.json'), /holds WLED's passwords/);
  await assert.rejects(c.read('/wsec.json'), /holds WLED's passwords/);
  await assert.rejects(c.upload('wsec.json', '{}'), /holds WLED's passwords/);
});

test('pull says what\'s wrong when the controller can\'t be reached or is locked, and writes nothing', async () => {
  const dir = tmp();
  try {
    await assert.rejects(pull({ address: await closedAddress(), dir }), /can't reach the controller at http:\/\/127\.0\.0\.1:\d+/);
    const board = await standIn(undefined, { locked: true });
    try { await assert.rejects(pull({ address: board.address, dir }), /locked with a PIN/); } finally { await board.close(); }
    assert.deepStrictEqual(fs.readdirSync(dir), []);
    await assert.rejects(pull({ address: '', dir }), /give the controller's address/);
    // a download failing partway: nothing written, so controller/ isn't left half old, half new
    const half = await standIn(undefined, { failRead: 'ledmap.json' });
    try { await assert.rejects(pull({ address: half.address, dir }), /reading ledmap\.json from the controller failed \(500\)/); } finally { await half.close(); }
    assert.deepStrictEqual(fs.readdirSync(dir), [], 'cfg.json and presets.json, read first, weren\'t written either');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- push ----
test('push shows the plan and sends nothing until it\'s confirmed', async () => {
  const board = await standIn(), before = JSON.stringify(board.files);
  try {
    let shown = '';
    const r = await push({ address: board.address, confirm: async text => { shown = text; return false; } });
    assert.ok(r.cancelled);
    assert.strictEqual(JSON.stringify(board.files), before, 'nothing changed');
    assert.ok(!board.log.some(l => l.startsWith('POST')), 'nothing posted');
    assert.match(shown, /upload ledmap\.json \(Body order\)/);
    assert.match(shown, /upload ledmap1\.json \(Spiral\), new on the controller/);
    assert.match(shown, /upload ledmap2\.json \(Spine\), new on the controller/);
    assert.match(shown, /upload ledmap3\.json \(Hubs by height\), new on the controller/);
    assert.match(shown, /upload presets\.json \(the repo's presets: replaces every preset on the controller\)/);
    assert.match(shown, /output 1: len 30 → 246/);
    assert.match(shown, /output 1: ledma 55 → 25/);
    assert.match(shown, /output 5: maxpwr 850 → 9871/, 'the Tail\'s cap');
    assert.match(shown, /output 8 \(210\+30\) is removed: the sculpture uses 7 outputs/);
    assert.match(shown, /brightness limiter: total \(850 mA\) → per output/);
    assert.match(shown, /boot preset 0 → 3/);
    assert.match(shown, /the pins stay as the board has them/);
    assert.doesNotMatch(shown, /output \d+: pin/, 'unconfirmed pins aren\'t changed');
    assert.match(shown, /preset 1 \(Made in WLED\) differs from presets\/presets\.json/, 'warns about the controller\'s own preset');
  } finally { await board.close(); }
});

test('push uploads the ledmaps and presets, then sets only the LED settings, laid over the board\'s own', async () => {
  const board = await standIn();
  try {
    const r = await push({ address: board.address, confirm: async () => true });
    assert.deepStrictEqual(r.sent, ['ledmap.json', 'ledmap1.json', 'ledmap2.json', 'ledmap3.json', 'presets.json', 'LED settings']);
    const posts = board.log.filter(l => l.startsWith('POST'));
    assert.deepStrictEqual(posts, [...Array(5).fill('POST /upload'), 'POST /json/cfg'], 'four ledmaps and the presets, then the LED settings last (they reload ledmap.json)');
    const gen = generate();
    assert.strictEqual(board.files['ledmap.json'], gen['ledmap.json']);
    for (const f of ['ledmap1.json', 'ledmap2.json', 'ledmap3.json']) assert.strictEqual(board.files[f], gen[f], f);
    assert.strictEqual(board.files['presets.json'], REPO);
    assert.strictEqual(board.files['wsec.json'], boardFiles()['wsec.json'], 'wsec.json untouched');
    const cfg = JSON.parse(board.files['cfg.json']), want = JSON.parse(gen['cfg-led.json']);
    assert.deepStrictEqual(cfg.nw, { ins: [{ ssid: 'home-wifi' }] }, 'the network settings untouched');
    assert.deepStrictEqual(cfg.id, { name: 'WLED-Octa' });
    assert.strictEqual(cfg.hw.led.maxpwr, 0); assert.strictEqual(cfg.hw.led.total, want.hw.led.total);
    assert.deepStrictEqual(cfg.def, { ps: 3 });
    assert.strictEqual(cfg.hw.led.ins.length, want.hw.led.ins.length, 'every output kept: none sent without a pin');
    const boardPins = JSON.parse(boardFiles()['cfg.json']).hw.led.ins.map(b => b.pin);
    cfg.hw.led.ins.forEach((b, j) => {
      const w = want.hw.led.ins[j];
      for (const k of ['start', 'len', 'type', 'order', 'rev', 'skip', 'ledma', 'maxpwr']) assert.deepStrictEqual(b[k], w[k], `output ${j + 1} ${k}`);
      assert.deepStrictEqual(b.pin, boardPins[j], `output ${j + 1} keeps the board's pin (GPIO unconfirmed)`);
      assert.strictEqual(b.drv, 1, `output ${j + 1} keeps the board's driver`);
    });
    // now nothing to push
    const again = await push({ address: board.address, confirm: async () => { throw new Error('not asked when up to date'); } });
    assert.deepStrictEqual(again.sent, []);
  } finally { await board.close(); }
});

test('with the GPIO confirmed, push sets the pins from src/sculpture.json', async () => {
  const board = await standIn();
  try {
    let shown = '';
    await push({ address: board.address, ctl: Object.assign({}, CTL, { gpioConfirmed: true }), confirm: async t => { shown = t; return true; } });
    assert.match(shown, /output 1: pin \[16\] → \[1\]/);
    assert.deepStrictEqual(JSON.parse(board.files['cfg.json']).hw.led.ins.map(b => b.pin[0]), CTL.gpio.slice(0, 7));
  } finally { await board.close(); }
});

test('a refused upload stops push before the LED settings; an unreachable or locked controller stops it before anything', async () => {
  let board = await standIn(undefined, { refuseUpload: true });
  try {
    await assert.rejects(push({ address: board.address, confirm: async () => true }), /uploading ledmap\.json failed: the controller answered 500 Upload failed/);
    assert.ok(!board.log.includes('POST /json/cfg'), 'no LED settings after a failed upload');
  } finally { await board.close(); }
  await assert.rejects(push({ address: await closedAddress(), confirm: async () => true }), /can't reach the controller/);
  board = await standIn(undefined, { locked: true });
  try { await assert.rejects(push({ address: board.address, confirm: async () => true }), /locked with a PIN/); } finally { await board.close(); }
  // the LED settings refused: said so, not reported as sent
  board = await standIn(undefined, { refuseCfg: true });
  try { await assert.rejects(push({ address: board.address, confirm: async () => true }), /setting the LED settings failed: the controller answered 400 \{"error":9\}/); } finally { await board.close(); }
});

test('push sends the same files as the page\'s Downloads menu', async () => {
  const p = loadPage({ repoPresets: REPO }), saved = {};
  let blob = null;
  p.w.URL.createObjectURL = b => { blob = b; return 'blob:x'; }; p.w.URL.revokeObjectURL = () => {};
  p.w.HTMLAnchorElement.prototype.click = function () { saved[this.download] = blob; };
  p.$('dlOpen').click();
  for (const b of p.doc.querySelectorAll('#dlRows button')) b.click();
  const board = await standIn();
  try {
    await push({ address: board.address, confirm: async () => true });
    for (const f of ['ledmap.json', 'ledmap1.json', 'ledmap2.json', 'ledmap3.json', 'presets.json']) assert.strictEqual(board.files[f], await saved[f].text(), f);
  } finally { await board.close(); }
});
