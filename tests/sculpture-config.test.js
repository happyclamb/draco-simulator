// src/sculpture.json, the sculpture as data: valid, canonically formatted, checked on every build, measured LED counts
// take effect, and the Layout tab's "Copy config" round-trips.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { checkSculpture } = require('../tools/sculpture-check');
const { readConfig, stalePaste, configFingerprint, FILE } = require('../tools/sculpture-config');
const { modelFor } = require('../tools/gen-controller-files');
const { loadPage, SRC } = require('./harness');

const text = fs.readFileSync(FILE, 'utf8');
const fmtSculpture = new Function(fs.readFileSync(path.join(SRC, 'sculpture-json.js'), 'utf8') + '\nreturn fmtSculpture;')();
const copy = () => JSON.parse(text);
// the config with every measured count removed, so a test's own overrides are the only ones
const estimatedConfig = () => estimated();
const estimated = () => { const c = copy(); c.layout.sections.forEach(s => delete s.stripLeds); delete c.layout.hubLeds; return c; };

test('src/sculpture.json is valid and formatted the way "Copy config" writes it', () => {
  assert.deepStrictEqual(checkSculpture(JSON.parse(text)), []);
  assert.ok(fmtSculpture(JSON.parse(text)) === text, 'reformat src/sculpture.json with fmtSculpture (see src/sculpture-json.js)');
});

test('the config check names each kind of mistake', () => {
  const c = copy();
  c.layout.densty = 72;                                    // typo
  c.layout.strips = 7;                                     // out of range
  c.layout.sections[1].name = 'Body One';                  // names are a contract
  c.layout.sections[0].stripLeds = [50, 50];               // 2 strips listed, 3 in the layout
  c.layout.sections[2].stripLeds = 12.5;                   // not a count
  c.layout.hubLeds = [null, 'many'];
  c.maps.spiralRingsPerStrip = 1;
  c.power.model = 'guess'; c.power.mAPerLed = 255; c.power.supplyA = 0;
  c.layout.hubRadius = [15, 2, 'big', 13];
  c.layout.hubGap = 0;
  c.layout.sections[1].r0 = 14;                            // set by Hub 1 now
  const p = checkSculpture(c).join('\n');
  assert.match(p, /layout\.densty isn't a known setting/);
  assert.match(p, /layout\.strips is 7, must be 1 to 6/);
  assert.match(p, /layout\.sections must be Head, Body 1, Body 2, Body 3, Tail in that order/);
  assert.match(p, /stripLeds lists 2 strips, layout\.strips is 7/);
  assert.match(p, /\(Body 2\)\.stripLeds: 12\.5 isn't an LED count/);
  assert.match(p, /layout\.hubLeds\[1\] \(hub 2\): "many" isn't an LED count/);
  assert.match(p, /maps\.spiralRingsPerStrip is 1, must be 2 to 60/);
  assert.match(p, /power\.model must be "spec" or "ws2815"/);
  assert.match(p, /power\.mAPerLed is 255, must be 1 to 254/);
  assert.match(p, /power\.supplyA is 0, must be 1 to 500/);
  assert.match(p, /layout\.hubRadius\[1\] \(hub 2\) is 2, must be 4 to 40 inches/);
  assert.match(p, /layout\.hubRadius\[2\] \(hub 3\) is "big"/);
  assert.match(p, /\(Body One\)\.r0 is set by Hub 1's radius/);   // renamed above
  assert.match(p, /layout\.hubGap is 0, must be 1 to 12/);
});

test('the config check names each kind of mistake in the controller section', () => {
  const p = c => checkSculpture(c).join('\n');
  let c = copy();
  Object.assign(c.controller, { gpio: [1, 2, 3, 4, 5, 12, 13], gpioConfirmed: 'yes', ledType: 'WS2815', colourOrder: 'GRBW', bootPreset: 0, pins: [] });
  const all = p(c);
  assert.match(all, /controller\.gpio must list the 8 board outputs' data pins/);
  assert.match(all, /controller\.gpioConfirmed must be true or false/);
  assert.match(all, /controller\.ledType must be WS281x \(got "WS2815"\)/);
  assert.match(all, /controller\.colourOrder must be one of GRB, RGB, BRG, RBG, BGR, GBR \(got "GRBW"\)/);
  assert.match(all, /controller\.bootPreset is 0, must be 1 to 250/);
  assert.match(all, /controller\.pins isn't a known setting/);
  c = copy(); c.controller.gpio = [1, 2, 3, 4, 5, 12, 13, 13];
  assert.match(p(c), /controller\.gpio uses GPIO 13 more than once/);
  c = copy(); c.controller.gpio = [1, 2, 3, 4, 5, 12, 40, 14];
  assert.match(p(c), /controller\.gpio\[6\] \(LED7\) is 40, not an ESP32 GPIO/);
  c = copy(); c.controller.bootPreset = 2.5;
  assert.match(p(c), /controller\.bootPreset must be a whole number/);
  c = copy(); delete c.controller;
  assert.match(p(c), /controller must be an object/);
  c = copy(); c.controller.bootPreset = 8;
  assert.deepStrictEqual(checkSculpture(c), [], 'a chosen boot preset is fine');
});

test('a config with problems stops the build with every problem listed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draco-config-'));
  try {
    const c = copy(); c.layout.density = 500; c.hub.rimm = 1;
    fs.writeFileSync(path.join(dir, 'sculpture.json'), JSON.stringify(c));
    assert.throws(() => readConfig(path.join(dir, 'sculpture.json')), /density is 500[\s\S]*hub\.rimm isn't a known setting/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('measured LED counts replace the estimates, and wiring and ledmaps follow', () => {
  const c = estimated();
  c.layout.sections[0].stripLeds = [50, 50, 49];   // Head: uneven strips
  c.layout.sections[1].stripLeds = 100;            // Body 1: every strip
  c.layout.hubLeds = [null, 120];                  // Hub 2 measured, Hub 1 estimated
  const { c: code, M } = modelFor(c);
  const len = name => { const s = M.segments.find(x => x.name === name); return s.stop - s.start; };
  assert.deepStrictEqual(['Head strip A', 'Head strip B', 'Head strip C', 'Body 1 strip A', 'Body 1 strip C', 'Hub 2'].map(len), [50, 50, 49, 100, 100, 120]);
  assert.strictEqual(M.outputs[0].stop - M.outputs[0].start, 149, 'Head output carries its three strips');
  const body = code.makeBodyMap(M);
  assert.deepStrictEqual([...body].sort((a, b) => a - b), Array.from({ length: M.leds.n }, (_, i) => i), 'still a permutation');
  assert.deepStrictEqual(body.skipped, ['Head'], 'uneven strips are left out of the ring interleaving');
  const est = modelFor(estimated()).M.segments.find(x => x.name === 'Hub 1');
  assert.strictEqual(len('Hub 1'), est.stop - est.start, 'null keeps the estimate');
});

// a copy as "Copy config" writes it: "_from" (the config the page was built from) right after the top note
const withFrom = (cfg, from) => { const { _about, _from, ...rest } = cfg; return Object.assign({ _about }, { _from: from }, rest); };

test('the page starts from the config, and "Copy config" gives it back', async () => {
  const p = loadPage();
  const cfg = JSON.parse(text);
  assert.ok(p.$('cfgOut').value === fmtSculpture(withFrom(cfg, configFingerprint(cfg))), 'unchanged page copies src/sculpture.json plus "_from"');
  assert.strictEqual(stalePaste(JSON.parse(p.$('cfgOut').value), FILE), null, 'a copy from the current page is accepted');
  assert.deepStrictEqual([+p.$('density').value, +p.$('strips').value, +p.$('hubRing').value, +p.$('ctrlHub').value, p.$('zigzag').checked, p.$('mapOn').checked, +p.$('spiralLeg').value],
    [cfg.layout.density, cfg.layout.strips, cfg.layout.hubInset, cfg.layout.ctrlHub, cfg.layout.zigzag, cfg.maps.ledmapInstalled, cfg.maps.spiralRingsPerStrip]);
  p.$('spiralLeg').value = '14'; p.fire(p.$('spiralLeg'), 'input');
  assert.strictEqual(JSON.parse(p.$('cfgOut').value).maps.spiralRingsPerStrip, 14, 'copy follows the LedMap tab at once');
  p.$('density').value = '72'; p.fire(p.$('density'), 'input');
  await new Promise(r => setTimeout(r, 250));   // layout edits rebuild after a short delay
  const got = JSON.parse(p.$('cfgOut').value);
  assert.strictEqual(got.maps.spiralRingsPerStrip, 14);
  assert.strictEqual(got.layout.density, 72);
  assert.strictEqual(got.layout._about, cfg.layout._about, 'notes kept');
  assert.deepStrictEqual(checkSculpture(got), [], 'a copied config is valid');
});

// ---- copies from an older page (ToDo item 9) ----
test('a copy from a page built before the config changed is refused, listing what it would undo', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draco-paste-'));
  const put = (f, cfg) => { fs.writeFileSync(path.join(dir, f), fmtSculpture(cfg)); return path.join(dir, f); };
  try {
    const A = estimatedConfig();                                    // the config an old page was built from
    const B = JSON.parse(JSON.stringify(A)); B.layout.sections[1].stripLeds = 118;   // measured since, and built
    const baseline = put('baseline.json', B);
    const old = withFrom(JSON.parse(JSON.stringify(A)), configFingerprint(A)); old.layout.density = 72;   // tweak on the old page
    const why = stalePaste(old, baseline);
    assert.match(why, /copied from a page built from a different config/);
    assert.match(why, /layout\.sections\[1\]\.stripLeds: 118 → \(none\)/, 'names the measured count it would remove');
    assert.match(why, /layout\.density: 60 → 72/);
    assert.throws(() => readConfig(put('pasted.json', old), baseline), /delete the "_from" line/, 'the build stops');

    const fresh = withFrom(JSON.parse(JSON.stringify(B)), configFingerprint(B)); fresh.layout.density = 72;
    assert.strictEqual(stalePaste(fresh, baseline), null, 'a copy from the current page is accepted');
    const accepted = put('accepted.json', fresh);                    // built: it becomes the baseline
    const edited = JSON.parse(JSON.stringify(fresh)); edited.layout.hubLeds = [90];
    assert.strictEqual(stalePaste(edited, accepted), null, 'hand edits after an accepted paste are accepted');
    const { _from, ...noFrom } = old;
    assert.strictEqual(stalePaste(noFrom, baseline), null, 'deleting "_from" is the deliberate override');
    assert.strictEqual(stalePaste(old, path.join(dir, 'missing.json')), null, 'no baseline yet: nothing to protect');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('tools/last-build-config.json is the config the last build accepted', () => {
  assert.ok(fs.readFileSync(require('../tools/sculpture-config').BASELINE, 'utf8') === text, 'run npm run build');
});

// ---- Layout tab edits saved in the browser (ToDo item 9) ----
const LAYOUT_KEY = 'sculpture-preview-layout-v3', PRESETS_KEY = 'sculpture-preview-presets-v1';
const wait = ms => new Promise(r => setTimeout(r, ms));
const built = () => { const c = copy(); const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (k.startsWith('_') ? undefined : v))); return { layout: strip(c.layout), maps: strip(c.maps) }; };

test('a Layout tab edit is saved in this browser and restored on the next visit', async () => {
  const p = loadPage();
  const presetsBefore = p.w.localStorage.getItem(PRESETS_KEY);
  p.$('density').value = '72'; p.fire(p.$('density'), 'input');
  const saved = JSON.parse(p.w.localStorage.getItem(LAYOUT_KEY));
  assert.strictEqual(saved.from, configFingerprint(copy()));
  assert.strictEqual(saved.now.layout.density, 72);
  assert.strictEqual(p.w.localStorage.getItem(PRESETS_KEY), presetsBefore, 'presets untouched');
  await wait(250);
  const q = loadPage({ storage: { [LAYOUT_KEY]: JSON.stringify(saved) } });
  assert.strictEqual(q.$('density').value, '72');
  assert.strictEqual(JSON.parse(q.$('cfgOut').value).layout.density, 72);
  assert.match(q.$('layoutSaved').textContent, /Restored the layout you were trying[\s\S]*layout\.density: 60 → 72/);
  assert.strictEqual(q.$('layoutBuiltIn').hidden, false);
});

test('a layout saved by an older build is offered, and Restore keeps newer config values', () => {
  const base = built(); base.layout.sections[1].len = 90;             // what the older page was built with (inches)
  const now = JSON.parse(JSON.stringify(base)); now.layout.density = 72;   // what was tried on it
  const p = loadPage({ storage: { [LAYOUT_KEY]: JSON.stringify({ from: 'deadbeef', base, now }) } });
  assert.strictEqual(p.$('density').value, String(copy().layout.density), 'not applied silently');
  assert.match(p.$('layoutSaved').textContent, /earlier version of this page: layout\.density: 60 → 72/);
  assert.deepStrictEqual([p.$('layoutRestore').hidden, p.$('layoutDiscard').hidden], [false, false]);
  p.$('layoutRestore').click();
  const cfg = JSON.parse(p.$('cfgOut').value);
  assert.strictEqual(cfg.layout.density, 72, 'the change tried is re-applied');
  assert.strictEqual(cfg.layout.sections[1].len, copy().layout.sections[1].len, 'the current Body 1 length is kept, not the old 90"');
  assert.strictEqual(JSON.parse(p.w.localStorage.getItem(LAYOUT_KEY)).from, configFingerprint(copy()), 'saved again for this build');
});

test('Discard forgets an offered layout; "Use the built-in layout" goes back to the config', () => {
  const base = built(), now = JSON.parse(JSON.stringify(base)); now.layout.strips = 2;
  const p = loadPage({ storage: { [LAYOUT_KEY]: JSON.stringify({ from: 'deadbeef', base, now }) } });
  p.$('layoutDiscard').click();
  assert.strictEqual(p.w.localStorage.getItem(LAYOUT_KEY), null);
  assert.strictEqual(p.$('layoutSaved').hidden, true);
  const q = loadPage({ storage: { [LAYOUT_KEY]: JSON.stringify({ from: configFingerprint(copy()), base, now }) } });
  assert.strictEqual(q.$('strips').value, '2');
  q.$('layoutBuiltIn').click();
  assert.strictEqual(q.$('strips').value, String(copy().layout.strips));
  assert.strictEqual(q.w.localStorage.getItem(LAYOUT_KEY), null);
  assert.ok(q.$('cfgOut').value === fmtSculpture(withFrom(copy(), configFingerprint(copy()))), 'copy is the built-in config again');
});

test('nothing is saved once the layout is back to the built-in one', () => {
  const p = loadPage();
  p.$('spiralLeg').value = '14'; p.fire(p.$('spiralLeg'), 'input');
  assert.notStrictEqual(p.w.localStorage.getItem(LAYOUT_KEY), null);
  p.$('spiralLeg').value = String(copy().maps.spiralRingsPerStrip); p.fire(p.$('spiralLeg'), 'input');
  assert.strictEqual(p.w.localStorage.getItem(LAYOUT_KEY), null);
});

// ---- hub radius (Layout tab, Hubs): the hubs set the fabric where the tubes meet them ----
test('a hub radius sizes the hub, its LED ring, and both tubes where they meet it', () => {
  const base = modelFor(estimated()).M;
  const c = estimated(); c.layout.hubRadius[1] = 20;                 // Hub 2, between Body 1 and Body 2
  const { M } = modelFor(c), rim = c.hub.rim;
  const ring = (m, name) => { const s = m.segments.find(x => x.name === name); return s.stop - s.start; };
  assert.strictEqual(M.hubs[1].radius, 20);
  assert.ok(ring(M, 'Hub 2') > ring(base, 'Hub 2'), 'a bigger hub has a bigger ring');
  for (const h of ['Hub 1', 'Hub 3', 'Hub 4']) assert.strictEqual(ring(M, h), ring(base, h), `${h} unchanged`);
  const f = name => M.fabric.find(x => x.name === name), b = name => base.fabric.find(x => x.name === name);
  assert.strictEqual(f('Body 1').r1, 20 - rim, 'Body 1 ends at Hub 2, less the rim');
  assert.strictEqual(f('Body 2').r0, 20 - rim, 'Body 2 starts there too');
  assert.deepStrictEqual([f('Body 1').r0, f('Body 2').r1, f('Head').r0, f('Tail').r1], [b('Body 1').r0, b('Body 2').r1, b('Head').r0, b('Tail').r1], 'other ends unchanged');
  M.fabric.slice(0, -1).forEach((s, i) => assert.strictEqual(s.r1, M.fabric[i + 1].r0, `the tubes on either side of Hub ${i + 1} meet at the same radius`));
});

test('the Hubs inputs show each hub\'s radius, and a radius typed there reaches Copy config', async () => {
  const p = loadPage(), set = copy().layout.hubRadius;
  assert.deepStrictEqual([1, 2, 3, 4].map(k => +p.$(`hubR${k}`).value), set);
  const before = +p.$('totLeds').textContent.replace(/,/g, '');
  p.$('hubR2').value = '20'; p.fire(p.$('hubR2'), 'input');
  await wait(250);
  assert.deepStrictEqual(JSON.parse(p.$('cfgOut').value).layout.hubRadius, [set[0], 20, set[2], set[3]]);
  assert.ok(+p.$('totLeds').textContent.replace(/,/g, '') > before, 'more LEDs with a bigger Hub 2');
  p.$('hubR2').value = ''; p.fire(p.$('hubR2'), 'input');           // an empty box is ignored, not "automatic"
  await wait(250);
  assert.strictEqual(JSON.parse(p.$('cfgOut').value).layout.hubRadius[1], 20);
  p.$('hubR2').value = String(set[1]); p.fire(p.$('hubR2'), 'input');
  await wait(250);
  assert.strictEqual(+p.$('totLeds').textContent.replace(/,/g, ''), before, 'back to the config value');
});

test('hub thickness (sheet gap + two sheets) sets where the strips start and stop', () => {
  const base = modelFor(estimated()).M, c = estimated(); c.layout.hubGap += 4;   // 2" thicker on each side
  const { M } = modelFor(c);
  const strip = (m, t) => { const s = m.segments.find(x => x.name === `${t} strip A`); return s.stop - s.start; };
  const per2in = 2 * 0.0254 * c.layout.density;                    // LEDs in 2" of strip
  for (const t of ['Body 1', 'Body 2', 'Body 3']) {   // hubs at both ends
    const lost = strip(base, t) - strip(M, t);
    assert.ok(Math.abs(lost - 2 * per2in) <= 1.5, `${t} loses about 2" at each end (${lost} LEDs)`);
  }
  assert.ok(Math.abs(strip(base, 'Head') - strip(M, 'Head') - per2in) <= 1.5, 'the Head has a hub at one end only');
});

test('the Sheet gap and Plywood inputs start from the config and reach the model and Copy config', async () => {
  const p = loadPage(), L = copy().layout;
  assert.deepStrictEqual([+p.$('hubGap').value, +p.$('hubSheet').value], [L.hubGap, L.hubSheet]);
  const before = +p.$('totLeds').textContent.replace(/,/g, '');
  p.$('hubGap').value = String(L.hubGap + 4); p.fire(p.$('hubGap'), 'input');
  await wait(250);
  assert.strictEqual(JSON.parse(p.$('cfgOut').value).layout.hubGap, L.hubGap + 4);
  assert.ok(+p.$('totLeds').textContent.replace(/,/g, '') < before, 'thicker hubs, shorter strips, fewer LEDs');
});

test('the strip gaps at hubs, nose and tail tip each move only their own strip ends', () => {
  const strip = (m, t) => { const s = m.segments.find(x => x.name === `${t} strip A`); return s.stop - s.start; };
  const base = modelFor(estimated()).M, tubes = ['Head', 'Body 1', 'Body 2', 'Body 3', 'Tail'];
  const with_ = (k, v) => { const c = estimated(); c.layout[k] = v; return modelFor(c).M; };
  const per = n => Math.round(n * 0.0254 * estimated().layout.density);   // LEDs in n inches
  const changed = M => tubes.filter(t => strip(M, t) !== strip(base, t));
  const nose = with_('stripGapNose', 13), tail = with_('stripGapTail', 25), hub = with_('stripGapHub', 4);
  assert.deepStrictEqual(changed(nose), ['Head']);
  assert.ok(Math.abs(strip(base, 'Head') - strip(nose, 'Head') - per(12)) <= 1, 'the Head loses 12" at the nose');
  assert.deepStrictEqual(changed(tail), ['Tail']);
  assert.ok(Math.abs(strip(base, 'Tail') - strip(tail, 'Tail') - per(24)) <= 1, 'the Tail loses 24" at the tip');
  assert.deepStrictEqual(changed(hub), tubes, 'every tube meets a hub');
  assert.ok(Math.abs(strip(base, 'Body 2') - strip(hub, 'Body 2') - per(6)) <= 1, 'Body 2 loses 3" at each of its two hubs');
});

test('the three gap inputs start from the config and reach Copy config', async () => {
  const p = loadPage(), L = copy().layout;
  assert.deepStrictEqual([+p.$('gapHub').value, +p.$('gapNose').value, +p.$('gapTail').value], [L.stripGapHub, L.stripGapNose, L.stripGapTail]);
  p.$('gapTail').value = '30'; p.fire(p.$('gapTail'), 'input');
  await wait(250);
  assert.strictEqual(JSON.parse(p.$('cfgOut').value).layout.stripGapTail, 30);
});
