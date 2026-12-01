// Presets survive a round trip between the page and the controller (ToDo item 8). On load, "Update numbering"
// refreshes outdated copies of the sample presets, but must keep a sample you've edited (same name, changed
// content), and must leave presets made in WLED's own UI intact.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadPage, SRC } = require('./harness');

const KEY = 'sculpture-preview-presets-v1';
const SAMPLES = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-presets.json'), 'utf8');
const samples = () => JSON.parse(SAMPLES);
// shift every real segment, as presets saved for an older wiring are
const renumber = (p, by) => { p.seg.forEach(e => { if ('start' in e) { e.start += by; e.stop += by; } }); return p; };
const pageWith = doc => loadPage({ storage: { [KEY]: JSON.stringify(doc) } });
const stored = p => JSON.parse(p.$('psText').value);
const { presetFingerprint, sampleUpdate } = new Function(fs.readFileSync(path.join(SRC, 'preset-json.js'), 'utf8') + '\nreturn { presetFingerprint, sampleUpdate };')();

test('an edited sample keeps its edits, and gets the current numbering', () => {
  const doc = samples();
  doc['5'].seg[0].sx = 99;          // Spiral, tweaked on the controller
  renumber(doc['5'], 7);            // and saved under an older numbering
  const p = pageWith(doc), got = stored(p)['5'], want = samples()['5'];
  assert.strictEqual(got.seg[0].sx, 99, 'the edit survives');
  assert.deepStrictEqual(got.seg.map(e => [e.start, e.stop, e.grp]), want.seg.map(e => [e.start, e.stop, e.grp]), 'numbering from the current sample');
  assert.match(p.$('psStatus').textContent, /Kept your changes to Spiral/);
});

test('an edited Fire sample keeps its hub grouping (numbering comes from the sample, not the generic repair)', () => {
  const doc = samples();
  doc['6'].seg[0].ix = 200;
  renumber(doc['6'], 3);
  const got = stored(pageWith(doc))['6'], want = samples()['6'];
  assert.strictEqual(got.seg[0].ix, 200);
  assert.deepStrictEqual(got.seg.map(e => e.grp), want.seg.map(e => e.grp));
});

test('a sample that differs only in numbering is still refreshed', () => {
  const doc = samples();
  renumber(doc['7'], 11);
  const p = pageWith(doc);
  assert.deepStrictEqual(stored(p)['7'], samples()['7']);
  assert.doesNotMatch(p.$('psStatus').textContent, /Kept your changes/);
});

test('fingerprints ignore numbering and key order, not content', () => {
  const s = samples()['5'];
  const moved = renumber(JSON.parse(JSON.stringify(s)), 5);
  const reordered = Object.fromEntries(Object.entries(s).reverse());
  const edited = JSON.parse(JSON.stringify(s)); edited.seg[1].col[0] = [1, 2, 3];
  assert.strictEqual(presetFingerprint(moved), presetFingerprint(s));
  assert.strictEqual(presetFingerprint(reordered), presetFingerprint(s));
  assert.notStrictEqual(presetFingerprint(edited), presetFingerprint(s));
  const deletions = JSON.parse(JSON.stringify(s)); deletions.seg.pop();
  assert.notStrictEqual(presetFingerprint(deletions), presetFingerprint(s), 'the {"stop": 0} entries count');
});

test('sampleUpdate: current or a past built-in version is replaced, anything else is an edit', () => {
  const fresh = samples()['5'];
  const old = JSON.parse(JSON.stringify(fresh)); old.seg[0].sx = 12;   // a past version of the sample
  const mine = JSON.parse(JSON.stringify(fresh)); mine.seg[0].sx = 99;
  const history = [presetFingerprint(old), presetFingerprint(fresh)];
  assert.strictEqual(sampleUpdate(renumber(JSON.parse(JSON.stringify(fresh)), 4), fresh, history), 'current');
  assert.strictEqual(sampleUpdate(old, fresh, history), 'outdated');
  assert.strictEqual(sampleUpdate(mine, fresh, history), 'edited');
});

test('every current sample is in the sample history (add new fingerprints when a sample changes)', () => {
  const code = fs.readFileSync(path.join(SRC, 'app', 'presets.js'), 'utf8');
  const hist = JSON.parse(code.match(/const SAMPLE_HISTORY = (\{[\s\S]*?\});/)[1]);
  for (const mapOn of [true, false]) {
    const p = loadPage();
    // the samples renumber themselves to the new ledmap setting (as after any layout change)
    if (!mapOn) { p.$('mapOn').checked = false; p.fire(p.$('mapOn'), 'change'); }
    for (const s of Object.values(stored(p)).filter(s => s && s.n && s.seg)) {
      const fp = presetFingerprint(s);
      assert.ok((hist[s.n] || []).includes(fp), `"${s.n}" (ledmap.json ${mapOn ? 'installed' : 'not installed'}) isn't in SAMPLE_HISTORY: add "${fp}"`);
    }
  }
});

// ---- presets as WLED writes them (serializeSegment/serializeState in WLED's json.cpp, forPreset) ----
const WLED_ORDER = ['id', 'start', 'stop', 'grp', 'spc', 'of', 'on', 'frz', 'bri', 'cct', 'set', 'lc', 'n', 'col', 'fx', 'sx', 'ix',
  'pal', 'c1', 'c2', 'c3', 'sel', 'rev', 'mi', 'o1', 'o2', 'o3', 'si', 'm12', 'bm'];
const WLED_FILL = { grp: 1, spc: 0, of: 0, on: true, frz: false, bri: 255, cct: 127, set: 0, lc: 1, n: '', col: [[0, 0, 0], [0, 0, 0], [0, 0, 0]],
  fx: 0, sx: 128, ix: 128, pal: 0, c1: 128, c2: 128, c3: 16, sel: false, rev: false, mi: false, o1: false, o2: false, o3: false, si: 0, m12: 0, bm: 0 };
const wledSeg = e => ('start' in e ? Object.fromEntries(WLED_ORDER.map(k => [k, k in e ? e[k] : WLED_FILL[k]])) : { stop: 0 });
// a preset as WLED saves it: its own field order and defaults, {"stop": 0} deletions, and no "ledmap" (json.cpp
// writes ledmap only for live state, so re-saving a preset in WLED's UI drops it)
const asWled = p => ({ on: p.on, bri: p.bri, mainseg: 0, seg: p.seg.map(wledSeg), n: p.n });

test('a sample saved on the controller and pulled back unchanged is still recognised as the sample', () => {
  const doc = samples();
  doc['5'] = renumber(asWled(doc['5']), 5);
  const p = pageWith(doc);
  assert.deepStrictEqual(stored(p)['5'], samples()['5'], 'refreshed to the current sample');
  assert.doesNotMatch(p.$('psStatus').textContent, /Kept your changes/);
});

test('a sample edited and re-saved in WLED\'s UI keeps its edit and its ledmap', () => {
  const doc = samples();
  const s = asWled(doc['5']); s.seg[1].col[0] = [0, 0, 200];   // Spiral, background changed on the controller
  doc['5'] = s;
  const p = pageWith(doc), got = stored(p)['5'];
  assert.deepStrictEqual(got.seg[1].col[0], [0, 0, 200]);
  assert.strictEqual(got.ledmap, 1, 'Spiral still uses ledmap 1, not the 0 a preset without "ledmap" gets');
  assert.match(p.$('psStatus').textContent, /Kept your changes to Spiral/);
});

test('a preset made in WLED\'s own UI pastes in intact', () => {
  const mine = { on: true, bri: 140, transition: 7, mainseg: 0, seg: [
    wledSeg({ id: 0, start: 0, stop: 600, fx: 9, sx: 77, col: [[255, 160, 0], [0, 0, 0], [0, 0, 0]], sel: true }),
    wledSeg({ id: 1, start: 600, stop: 1200, fx: 67, pal: 50, cct: 200, si: 1, bm: 3 }),
    { stop: 0 }, { stop: 0 }], n: 'My rainbow' };
  const doc = samples(); doc['9'] = JSON.parse(JSON.stringify(mine));
  const p = pageWith(doc), got = stored(p)['9'];
  const { ledmap, ...rest } = got;
  assert.strictEqual(ledmap, 0, 'a preset without "ledmap" gets ledmap 0 (WLED keeps the last map otherwise)');
  assert.deepStrictEqual(rest, mine, 'every WLED field, unnamed segment and deletion entry kept');
  p.runPreset('My rainbow');
  const rows = [...p.doc.querySelectorAll('#nowTable tbody tr')].map(r => r.textContent);
  assert.ok(rows.some(r => /Rainbow/.test(r)) && rows.some(r => /Colorwaves/.test(r)), 'it runs');
});

test('a retired sample in its old slot is replaced by the sample that took over (by name, since slots moved)', () => {
  const doc = samples();
  doc['4'] = { n: 'Pacifica', on: true, ledmap: 0, seg: [{ id: 0, start: 0, stop: 10, fx: 101 }] };   // its old slot
  const got = stored(pageWith(doc))['4'];
  assert.strictEqual(got.n, 'Spiral');
  assert.deepStrictEqual(got, samples()['5'], 'the current Spiral sample');
});

test('a saved copy of an earlier Tour gets the current one; an edited Tour is kept', () => {
  const old = { ps: [3, 4, 5, 6, 7], dur: [150, 120, 150, 120, 150], transition: 7, repeat: 0, end: 0 };   // before 2 min each
  // presets saved before the Tour moved to slot 3: Drifting sections in 3, the Tour in 8; before the map samples, no 9 or 10
  const oldLayout = (playlist, mapSamples) => {
    const d = samples();
    d['3'] = d['8']; d['8'] = { n: 'Tour', playlist };
    if (!mapSamples) { delete d['9']; delete d['10']; }
    return d;
  };
  for (const [playlist, mapSamples, what] of [
    [old, false, 'the first built-in Tour'],
    [Object.assign({}, old, { dur: [1200, 1200, 1200, 1200, 1200] }), false, 'the next one'],
    [{ ps: [4, 5, 6, 7, 3], dur: [1200, 1200, 1200, 1200, 1200], transition: 7, repeat: 0, end: 0 }, false, 'the one that started at 4'],
    [{ ps: [4, 5, 6, 7, 3, 9, 10], dur: Array(7).fill(1200), transition: 7, repeat: 0, end: 0 }, true, 'the one with the map samples, still in slot 8']
  ]) {
    // the Tour moves to 3 and Drifting sections to 8, the Tour is the current one, and the map samples it lists are added
    assert.deepStrictEqual(stored(pageWith(oldLayout(playlist, mapSamples))), samples(), what);
  }
  // already in slot 3, an older version is refreshed in place
  let doc = samples(); doc['3'].playlist = old;
  assert.deepStrictEqual(stored(pageWith(doc))['3'], samples()['3'], 'an old Tour in slot 3');
  // the owner's own timing: an edited Tour stays where it is, and so does Drifting sections
  doc = oldLayout(Object.assign({}, old, { dur: [600, 600, 600, 600, 600] }), true);
  const got = stored(pageWith(doc));
  assert.deepStrictEqual(got['8'].playlist.dur, [600, 600, 600, 600, 600], 'an edited Tour is the owner\'s');
  assert.strictEqual(got['3'].n, 'Drifting sections');
  // slot 3 holding a preset of the owner's: the old Tour isn't moved, and isn't refreshed into one that lists itself
  doc = oldLayout(old, true); doc['3'] = { n: 'Mine', ledmap: 0, seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10 }] };
  const kept = stored(pageWith(doc));
  assert.strictEqual(kept['3'].n, 'Mine');
  assert.ok(!kept['8'].playlist.ps.includes(8), 'the Tour in 8 never lists itself');
  doc = samples(); doc['11'] = { n: 'My tour', playlist: old };
  assert.deepStrictEqual(stored(pageWith(doc))['11'].playlist, old, 'a playlist with another name is never touched');
  assert.deepStrictEqual(samples()['3'].playlist.dur, Array(7).fill(1200), 'the Tour: 2 minutes per preset');
  assert.deepStrictEqual(samples()['3'].playlist.ps, [4, 5, 6, 7, 8, 9, 10], 'starting at Rainbow down the chain, ending on the map samples');
});
