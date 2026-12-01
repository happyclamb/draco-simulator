// The Downloads menu (src/app/export.js), the zip it writes (storeZip in src/controller-files.js), the Wiring and Power
// tabs' WLED settings, which together replaced the Export tab.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { loadPage, SRC } = require('./harness');
const { generate } = require('../tools/gen-controller-files');

const { storeZip } = new Function(fs.readFileSync(path.join(SRC, 'controller-files.js'), 'utf8') + '\nreturn { storeZip };')();

// a zip reader written from the format, not from storeZip: the central directory, then each local header and its
// data, with the CRC checked by zlib's
function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), dec = new TextDecoder();
  const end = bytes.length - 22;
  assert.strictEqual(v.getUint32(end, true), 0x06054b50, 'end of central directory');
  const n = v.getUint16(end + 10, true), cdSize = v.getUint32(end + 12, true);
  let at = v.getUint32(end + 16, true);
  assert.strictEqual(at + cdSize, end, 'central directory ends where the end record starts');
  const out = {};
  for (let i = 0; i < n; i++) {
    assert.strictEqual(v.getUint32(at, true), 0x02014b50, 'central header');
    assert.strictEqual(v.getUint16(at + 10, true), 0, 'stored, no compression');
    const crc = v.getUint32(at + 16, true), size = v.getUint32(at + 24, true), nameLen = v.getUint16(at + 28, true);
    const local = v.getUint32(at + 42, true), name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    assert.strictEqual(v.getUint32(local, true), 0x04034b50, `${name}: local header`);
    assert.strictEqual(v.getUint32(local + 14, true), crc, `${name}: the same CRC in both headers`);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), data = bytes.subarray(start, start + size);
    assert.strictEqual(zlib.crc32(data), crc, `${name}: CRC`);
    out[name] = dec.decode(data);
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

test('storeZip writes a zip any reader opens: names, text (UTF-8 included) and CRCs', () => {
  const files = [{ name: 'a.json', text: '{"n":"Body order"}\n' }, { name: 'b.json', text: 'curly “quotes”, é and 🐉\n' }, { name: 'empty.txt', text: '' }];
  assert.deepStrictEqual(unzip(storeZip(files, new Date(2026, 10, 30, 12, 0, 0))), Object.fromEntries(files.map(f => [f.name, f.text])));
});

// the page with downloads caught: each saved file's name and bytes
function pageWithDownloads(opts) {
  const p = loadPage(opts), saved = [];
  let blob = null;
  p.w.URL.createObjectURL = b => { blob = b; return 'blob:test'; };
  p.w.URL.revokeObjectURL = () => {};
  p.w.HTMLAnchorElement.prototype.click = function () { saved.push({ name: this.download, blob }); };
  p.saved = async () => Promise.all(saved.splice(0).map(async s => ({ name: s.name, bytes: new Uint8Array(await s.blob.arrayBuffer()) })));
  p.open = () => { if (p.$('dlMenu').hidden) p.$('dlOpen').click(); };
  p.rowFor = name => [...p.doc.querySelectorAll('#dlRows .dlrow')].find(r => r.querySelector('b').textContent === name);
  return p;
}
const text = b => new TextDecoder().decode(b);

test('the Download menu offers the ledmaps as npm run gen writes them and the presets as the Presets tab holds them', async () => {
  const p = pageWithDownloads(), gen = generate();
  assert.ok(p.$('dlMenu').hidden, 'closed until asked for');
  p.open();
  assert.strictEqual(p.$('dlOpen').getAttribute('aria-expanded'), 'true');
  assert.deepStrictEqual([...p.doc.querySelectorAll('#dlRows b')].map(b => b.textContent), ['ledmap.json', 'ledmap1.json', 'ledmap2.json', 'ledmap3.json', 'presets.json']);
  assert.match(p.rowFor('presets.json').textContent, /replaces every preset/);
  for (const f of ['ledmap.json', 'ledmap1.json', 'ledmap2.json', 'ledmap3.json', 'presets.json']) p.rowFor(f).querySelector('button').click();
  const got = Object.fromEntries((await p.saved()).map(s => [s.name, text(s.bytes)]));
  assert.strictEqual(got['ledmap.json'], gen['ledmap.json']);
  assert.strictEqual(got['ledmap1.json'], gen['ledmap1.json']);
  assert.strictEqual(got['ledmap2.json'], gen['ledmap2.json']);
  assert.strictEqual(got['ledmap3.json'], gen['ledmap3.json']);
  assert.strictEqual(got['presets.json'], p.$('psText').value, 'the JSON box, as saved');
  assert.match(p.$('dlNote').textContent, /match the repo/);

  // "Download all": the same three files in one zip
  p.$('dlAll').click();
  const [zip] = await p.saved();
  assert.strictEqual(zip.name, 'draco-controller-files.zip');
  assert.deepStrictEqual(unzip(zip.bytes), got);

  p.w.document.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.ok(p.$('dlMenu').hidden, 'Escape closes it');
  p.open(); p.$('dlClose').click();
  assert.ok(p.$('dlMenu').hidden, 'so does its × button');
  assert.strictEqual(p.$('dlOpen').getAttribute('aria-expanded'), 'false');
  assert.strictEqual(p.$('dlOpen').textContent, 'Downloads');
});

test('the menu leaves out what the controller won\'t use and says why, and notices a layout changed in this browser', async () => {
  const p = pageWithDownloads();
  p.open();
  p.$('mapOn').checked = false; p.fire(p.$('mapOn'), 'change');
  assert.ok(p.rowFor('ledmap.json').querySelector('button').disabled);
  assert.match(p.rowFor('ledmap.json').textContent, /“ledmap.json installed” is off/);
  assert.match(p.$('dlNote').textContent, /differ from the repo/, 'the LedMap setting is part of the config');
  p.$('dlAll').click();
  assert.deepStrictEqual(Object.keys(unzip((await p.saved())[0].bytes)), ['ledmap1.json', 'ledmap2.json', 'ledmap3.json', 'presets.json'], 'the zip skips it too');

  p.$('psText').value = '{ not json'; p.fire(p.$('psText'), 'input');
  await new Promise(r => setTimeout(r, 450));
  assert.ok(p.rowFor('presets.json').querySelector('button').disabled);
  assert.match(p.rowFor('presets.json').textContent, /has an error/);
});

test('the Wiring tab gives each output\'s data GPIO, and the note the LED type and colour order', () => {
  const p = loadPage();
  const outs = [...p.doc.querySelectorAll('#wireTable tbody tr.out')].map(r => r.children[3].textContent);
  assert.deepStrictEqual(outs.map(t => t.match(/^GPIO (\d+),/)[1]), ['1', '2', '3', '4', '5', '12', '13'].slice(0, outs.length));
  assert.match(p.$('wireNote').textContent, /WS281x/); assert.match(p.$('wireNote').textContent, /GRB/);
  assert.match(p.$('wireNote').textContent, /not yet checked/);
});

test('the Wiring tab shows the LED settings as cfg.json holds them, the same as wled-files/cfg-led.json', () => {
  const p = loadPage(), gen = generate();
  assert.strictEqual(p.$('cfgLedOut').value, gen['cfg-led.json']);
  const led = JSON.parse(gen['cfg-led.json']), ins = led.hw.led.ins;
  const outs = [...p.doc.querySelectorAll('#wireTable tbody tr.out')].map(r => [+r.children[1].textContent, +r.children[2].textContent]);
  assert.deepStrictEqual(ins.map(b => [b.start, b.len]), outs, 'each output\'s start and length, as the Wiring table');
  assert.strictEqual(led.hw.led.total, outs.reduce((a, o) => a + o[1], 0));
  assert.deepStrictEqual(ins.map(b => b.pin[0]), [1, 2, 3, 4, 5, 12, 13], 'one pin each: WLED drops an output without one');
  assert.ok(ins.every(b => b.type === 22 && b.order === 0 && b.rev === false && b.skip === 0));
  assert.strictEqual(led.hw.led.maxpwr, 0, 'the per-output limiter');
  assert.deepStrictEqual(led.def, { ps: 3 }, 'the boot preset: the Tour');
  assert.deepStrictEqual(Object.keys(led.hw.led), ['total', 'maxpwr', 'ins'], 'only what the repo owns: never matrix (2D), never the network');
  for (const k of ['drv', 'freq', 'rgbwm', 'ref', 'text']) assert.ok(ins.every(b => !(k in b)), `${k} is the board's`);
  assert.match(p.$('cfgLedNote').textContent, /pins aren’t checked on the board yet/);
  assert.match(p.$('cfgLedNote').textContent, /Boot preset: 3/);
  // it reads as what push will set, not a file: the values to type are in the tables; the JSON is folded away, no Copy
  assert.strictEqual(p.$('cfgLedNote').previousElementSibling.textContent, 'What push will set');
  assert.match(p.$('cfgLedNote').textContent, /To set these by hand in WLED’s LED Preferences: each output’s start, length and GPIO from the table above, LED type WS281x, colour order GRB, and from the Power tab/);
  assert.match(p.$('cfgLedNote').textContent, /“Apply preset 3 at boot”/);
  assert.ok(p.$('cfgLedOut').closest('details') && !p.$('cfgLedMore').open, 'the cfg.json form is folded away');
  assert.strictEqual(p.$('cfgLedCopy'), null);
  // with none chosen: no def at all, so the board keeps its own
  const q = loadPage({ controller: { bootPreset: null } });
  assert.deepStrictEqual(Object.keys(JSON.parse(q.$('cfgLedOut').value)), ['hw']);
  assert.match(q.$('cfgLedNote').textContent, /No boot preset chosen/);
  assert.doesNotMatch(q.$('cfgLedNote').textContent, /at boot/);
  assert.ok(!q.presetButtons().some(b => /at power-on/.test(b.textContent)));
});

test('a chosen boot preset goes into the LED settings and is marked on the Presets tab', () => {
  const p = loadPage({ controller: { bootPreset: 7, gpioConfirmed: true } });
  const led = JSON.parse(p.$('cfgLedOut').value);
  assert.deepStrictEqual(led.def, { ps: 7 });
  assert.match(p.$('cfgLedNote').textContent, /Boot preset: 7/);
  assert.doesNotMatch(p.$('cfgLedNote').textContent, /pins aren’t checked/);
  assert.doesNotMatch(p.$('wireNote').textContent, /not yet checked on the board/);
  const marked = p.presetButtons().filter(b => /at power-on/.test(b.textContent)).map(b => b.firstChild.textContent);
  assert.deepStrictEqual(marked, ['Aurora colourwaves']);
});

test('the controller section and controller-files.js use the same WLED codes', () => {
  const { LED_TYPES, COLOUR_ORDERS } = require('../tools/sculpture-check');
  const c = new Function(fs.readFileSync(path.join(SRC, 'controller-files.js'), 'utf8') + '\nreturn { WLED_LED_TYPES, WLED_COLOUR_ORDERS };')();
  assert.deepStrictEqual(c.WLED_LED_TYPES, LED_TYPES); assert.deepStrictEqual(c.WLED_COLOUR_ORDERS, COLOUR_ORDERS);
});

test('the Export tab is gone', () => {
  const p = loadPage();
  assert.ok(!p.doc.querySelector('[data-tab="export"]') && !p.doc.querySelector('[data-pane="export"]'));
  for (const id of ['exSend', 'exSegOut', 'exHost', 'exOutTable']) assert.strictEqual(p.$(id), null, id);
});
