const test = require('node:test');
const assert = require('node:assert');
const { loadPage } = require('./harness');

test('Design / Config swaps the tabs for the designer', () => {
  const p = loadPage();
  assert.strictEqual(p.$('modeBtn').textContent, 'Design');
  p.$('modeBtn').click();
  assert.ok(p.$('panel').classList.contains('design-mode') && !p.$('designPane').hidden);
  assert.strictEqual(p.$('modeBtn').textContent, 'Config');
  assert.strictEqual(p.$('modeBtn').getAttribute('aria-pressed'), 'true');
  p.$('modeBtn').click();
  assert.ok(!p.$('panel').classList.contains('design-mode') && p.$('designPane').hidden);
});

test('Reset is in the View tab, and double-clicking the model resets the camera', () => {
  const p = loadPage();
  assert.ok(p.$('resetView').closest('[data-pane="view"]'));
  assert.strictEqual(p.$('resetView').textContent, 'Reset');
  assert.match(p.$('resetView').dataset.tip, /right-drag, Shift-drag or two-finger drag to slide the model/, 'its hover help says how to move the model');
  const t = p.controls().target, home = t.clone();
  t.set(9, 9, 9); p.fire(p.$('stage'), 'dblclick');
  assert.ok(t.equals(home), 'double-click puts the camera back');
  t.set(9, 9, 9); p.$('resetView').click();
  assert.ok(t.equals(home), 'so does Reset');
});

test('the Part list is the Body-order parts, whatever "ledmap.json installed" says', () => {
  const p = loadPage();
  p.$('mapOn').checked = false; p.fire(p.$('mapOn'), 'change');
  p.$('modeBtn').click();
  const names = [...p.$('dzPart').options].map(o => o.textContent);
  assert.ok(names.length > 10 && !names.some(n => / strip [ABC]$/.test(n)), names.join(','));
  const at = n => { const i = names.indexOf(n); assert.ok(i >= 0, n); return i; };
  const order = ['Head', 'Body 1', 'Body 2', 'Body 3', 'Tail', 'All tubes', 'Head flame tip', 'Hub 1', 'Hub 2', 'Hub 3', 'Hub 4', 'All hubs', 'Sculpture'].map(at);
  assert.deepStrictEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(!names.includes('Spiral path') && !names.includes('Tube background'));
  assert.deepStrictEqual(names.filter(n => / flame tip$/.test(n)).length, 4);
});

// ---- the designer's editing UI (Task 6) ----
const fs = require('fs');
const path = require('path');
const { SRC } = require('./harness');
const { parsePresets } = new Function(fs.readFileSync(path.join(SRC, 'preset-json.js'), 'utf8') + '\nreturn { parsePresets };')();
const { FX_DESCRIPTIONS } = new Function(fs.readFileSync(path.join(SRC, 'fx-descriptions.js'), 'utf8') + '\nreturn { FX_DESCRIPTIONS };')();
const KEPT_TIP = 'The designer leaves this segment exactly as it is. Edit it in the Presets tab\'s JSON box.';
const SPIRAL_PARTS = ['Spiral path', 'Tube background', 'Hub 1', 'Hub 2', 'Hub 3', 'Hub 4', 'All hubs', 'Sculpture'];

const pick = (p, id, value) => { const s = p.$(id); s.value = String(value); p.fire(s, 'change'); };
function designer(p, label) {
  p.$('modeBtn').click();
  if (label) {
    const o = [...p.$('dzPreset').options].find(x => x.textContent === label);
    assert.ok(o, `no "${label}" in the preset picker`);
    pick(p, 'dzPreset', o.value);
  }
}
const rows = p => [...p.doc.querySelectorAll('#dzSegs .dzseg')];
const row = (p, name) => { const r = rows(p).find(x => x.querySelector('.nm').textContent === name); assert.ok(r, `no row ${name}`); return r; };
const fxOption = (p, name) => { const o = [...p.$('dzFx').options].find(x => x.textContent === name); assert.ok(o, name); return o; };
const chooseFx = (p, name) => pick(p, 'dzFx', fxOption(p, name).value);
const sliderLabels = p => [...p.$('dzCtl').querySelectorAll('input[type=range]')].map(i => i.closest('.row').querySelector('label').textContent);
const colourLabels = p => [...p.$('dzCols').querySelectorAll('input[type=color]')].map(i => i.closest('label, .row').querySelector('span, label').textContent);
// which LEDs a highlight lights: the pulsing ones, and the green first and red last LED (the pulse's phase moves, so not the values)
const lit = p => { const a = p.ledColours(), out = []; for (let i = 0; i < a.length; i += 3) out.push(a[i + 1] > 0.4 && a[i] === 0 ? 'f' : a[i] > 0.4 && a[i + 1] < 0.1 ? 'l' : a[i] > 0.1 ? 'x' : '.'); return out.join(''); };

test('the preset picker lists New, then each single preset by slot and name', () => {
  const p = loadPage();
  designer(p);
  const names = [...p.$('dzPreset').options].map(o => o.textContent);
  assert.strictEqual(names[0], 'New preset');
  assert.ok(names.includes('6 · Fire tubes, flame-tip hubs') && names.includes('1 · Full white'), names.join('|'));
  assert.ok(!names.some(n => /Tour/.test(n)), 'no playlists');
  assert.strictEqual(p.$('dzName').value, 'New preset');
});

test('kept segments: tagged, with a reason and the tooltip; a click lights them as a Wiring row does, with no editor', () => {
  const p = loadPage();
  designer(p, '6 · Fire tubes, flame-tip hubs');
  const kept = [...p.doc.querySelectorAll('#dzSegs .dzseg.kept')];
  assert.strictEqual(kept.length, 8, 'four hubs copying a tip, four switched-off tips');
  kept.forEach(r => { assert.strictEqual(r.querySelector('.tag').textContent, 'kept as is'); assert.strictEqual(r.dataset.tip, KEPT_TIP); });
  assert.strictEqual(row(p, 'Head flame tip').querySelector('.why').textContent, 'switched off');
  assert.strictEqual(row(p, 'Hub 1').querySelector('.why').textContent, 'copies segment 9');
  assert.ok(!row(p, 'Head').classList.contains('kept'));

  row(p, 'Hub 1').click(); p.frames(3);
  assert.ok(p.$('dzEdit').hidden, 'a kept row opens no editor');
  const mine = lit(p);
  assert.ok(mine.includes('f') && mine.includes('x'), 'something is highlighted');
  const wire = [...p.doc.querySelectorAll('#wireTable tbody tr')].find(r => r.firstChild.textContent === 'Hub 1');
  wire.click(); p.frames(3);
  assert.strictEqual(lit(p), mine, 'same LEDs as the Wiring row for Hub 1');
});

test('a segment the designer edits shows the fields it keeps: the Tail\'s doubled grouping', () => {
  const p = loadPage();
  designer(p, '6 · Fire tubes, flame-tip hubs');
  const tail = parsePresets(p.$('psText').value).obj['6'].seg.find(s => s.n === 'Tail');
  row(p, 'Tail').click();
  assert.ok(!p.$('dzEdit').hidden);
  assert.strictEqual(p.$('dzPart').value, 'Tail');
  assert.ok(!p.$('dzExtras').hidden);
  assert.strictEqual(p.$('dzExtras').textContent, `Also kept: grouping ${tail.grp}`);
  row(p, 'Head').click();
  assert.ok(p.$('dzExtras').hidden, 'Head keeps nothing extra');
});

test('the effect list is the ported effects but Copy Segment, each with its description', () => {
  const p = loadPage();
  designer(p);
  const opts = [...p.$('dzFx').options];
  const names = opts.map(o => o.textContent);
  assert.ok(!names.includes('Copy Segment'));
  assert.strictEqual(names.length, Object.keys(FX_DESCRIPTIONS).length, 'every ported effect but Copy Segment');
  opts.forEach(o => assert.strictEqual(o.title, FX_DESCRIPTIONS[o.textContent], o.textContent));
  chooseFx(p, 'Fire 2012');
  assert.strictEqual(p.$('dzFxDesc').textContent, FX_DESCRIPTIONS['Fire 2012']);
});

test('controls follow the effect\'s metadata', () => {
  const p = loadPage();
  designer(p);
  chooseFx(p, 'Fire 2012');
  assert.deepStrictEqual(sliderLabels(p), ['Cooling', 'Spark rate', 'Boost']);
  assert.strictEqual(p.$('dzC_c3').max, '31', 'WLED\'s c3 runs 0-31');
  assert.strictEqual(p.$('dzC_sx').max, '255');
  assert.strictEqual(p.$('dzCols').querySelectorAll('input[type=color]').length, 0);
  assert.ok(p.$('dzCols').hidden);
  chooseFx(p, 'Colorwaves');
  assert.deepStrictEqual(sliderLabels(p), ['Speed', 'Hue']);
  assert.deepStrictEqual(colourLabels(p), ['Fx']);
  chooseFx(p, 'Dissolve');
  assert.deepStrictEqual([...p.$('dzCtl').querySelectorAll('input[type=checkbox]')].map(i => i.closest('label').textContent.trim()), ['Random', 'Complete']);
});

test('the palette picker: hidden when the effect has no palette, a swatch on every choice', () => {
  const p = loadPage();
  designer(p);
  chooseFx(p, 'Fire 2012');
  assert.ok(!p.$('dzPal').hidden);
  const opts = [...p.$('dzPal').querySelectorAll('[role=option]')];
  assert.ok(opts.length > 60, String(opts.length));
  opts.forEach(o => assert.match(o.querySelector('.sw').style.background, /linear-gradient/, o.textContent));
  // a "* Color 1" swatch is drawn from the segment's own colour
  const c1 = opts.find(o => o.textContent.includes('* Color 1'));
  assert.ok(/rgb\(255, 160, 60\)/.test(c1.querySelector('.sw').style.background), c1.querySelector('.sw').style.background);
  chooseFx(p, 'Pride 2015');
  assert.ok(p.$('dzPal').hidden, 'Pride 2015 draws its own colours');
});

test('changing a control changes the model', () => {
  const p = loadPage();
  designer(p);
  p.frames(3);
  const before = [...p.ledColours()];
  const col = p.$('dzCols').querySelector('input[type=color]');
  col.value = '#0000ff'; p.fire(col, 'input'); p.frames(3);
  const after = [...p.ledColours()];
  assert.notDeepStrictEqual(after, before, 'colour');
  const bri = p.$('dzBri'); bri.value = '20'; p.fire(bri, 'input'); p.frames(3);
  assert.notDeepStrictEqual([...p.ledColours()], after, 'brightness');
});

test('a part sets the segment\'s grouping from the part: Head runs as rings (grp 3) even with "ledmap.json installed" off', () => {
  const p = loadPage();
  p.$('mapOn').checked = false; p.fire(p.$('mapOn'), 'change');
  designer(p);
  pick(p, 'dzPart', 'Head');
  chooseFx(p, 'Rainbow'); p.frames(3);
  // with no ledmap installed the model runs in wiring order, so a group of 3 is 3 neighbouring LEDs of one colour
  const a = p.ledColours(), px = i => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]].join();
  let inside = 0, across = 0;
  for (let i = 0; i + 1 < 90; i++) if (px(i) !== px(i + 1)) { if (i % 3 === 2) across++; else inside++; }
  assert.strictEqual(inside, 0, 'every LED in a group of three matches');
  assert.ok(across > 10, 'the groups differ');
});

test('Spiral offers exactly the Spiral parts; switching the map flags tube segments and holds Save until each has a part', () => {
  const p = loadPage();
  designer(p);
  pick(p, 'dzMap', 1);
  assert.deepStrictEqual([...p.$('dzPart').options].map(o => o.textContent), SPIRAL_PARTS);
  p.w.confirm = () => true;   // the map switch is a change: opening another look asks first
  pick(p, 'dzPreset', [...p.$('dzPreset').options].find(o => o.textContent === '2 · Section colours').value);
  assert.ok(!p.$('dzSave').disabled);
  pick(p, 'dzMap', 1);
  const flagged = rows(p).filter(r => r.querySelector('.need'));
  assert.deepStrictEqual(flagged.map(r => r.querySelector('.nm').textContent), ['Head', 'Body 1', 'Body 2', 'Body 3', 'Tail']);
  flagged.forEach(r => assert.strictEqual(r.querySelector('.need').textContent, 'needs a part'));
  assert.ok(p.$('dzSave').disabled && p.$('dzSaveNew').disabled);
  ['Head', 'Body 1', 'Body 2', 'Body 3'].forEach(n => { row(p, n).click(); assert.strictEqual(p.$('dzPart').value, ''); pick(p, 'dzPart', 'Tube background'); });
  assert.ok(p.$('dzSave').disabled, 'the Tail still needs one');
  row(p, 'Tail').click(); pick(p, 'dzPart', 'Spiral path');
  assert.ok(!p.$('dzSave').disabled && !p.$('dzSaveNew').disabled);
  assert.strictEqual(rows(p).filter(r => r.querySelector('.need')).length, 0);
});

const customPal = JSON.stringify({ 0: {}, 1: { n: 'Odd palette', ledmap: 0, on: true, bri: 128,
  seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 1, grp: 1, on: true, fx: 0, pal: 250, col: [[255, 0, 0], [0, 0, 0], [0, 0, 0]] }] } });
test('a custom palette (not in the list) still gets a swatch', () => {
  const p = loadPage({ storage: { 'sculpture-preview-presets-v1': customPal } });
  designer(p, '1 · Odd palette');
  // a neutral grey (an empty gradient is invalid CSS, which would leave the last palette's swatch showing)
  assert.match(p.$('dzPalBtn').querySelector('.sw').style.background, /^linear-gradient\(90deg, rgb\(128, 128, 128\)/);
});

test('the selected row and a lit kept row are marked with aria-current, and a Wiring row click clears the kept one', () => {
  const p = loadPage();
  designer(p, '6 · Fire tubes, flame-tip hubs');
  row(p, 'Head').click();
  assert.strictEqual(row(p, 'Head').getAttribute('aria-current'), 'true');
  assert.ok(rows(p).every(r => !r.hasAttribute('aria-pressed')), 'no aria-pressed on list items');
  row(p, 'Hub 1').click();
  assert.strictEqual(row(p, 'Hub 1').getAttribute('aria-current'), 'true');
  assert.ok(!row(p, 'Head').hasAttribute('aria-current'));
  [...p.doc.querySelectorAll('#wireTable tbody tr')].find(r => r.firstChild.textContent === 'Hub 2').click();
  assert.ok(!row(p, 'Hub 1').hasAttribute('aria-current'), 'the Wiring row took the highlight');
});

// ---- the draft in storage, Config keeps it playing, saving (Task 7) ----
const { fmtPresets } = new Function(fs.readFileSync(path.join(SRC, 'preset-json.js'), 'utf8') + '\nreturn { fmtPresets };')();
const DESIGN_KEY = 'sculpture-preview-design-v1';
const SAVED_NOTE = 'Saved in this browser\'s presets. To make it the controller\'s: Downloads → presets.json into presets/ in the repo, then npm run push.';
const stored = p => { const v = p.w.localStorage.getItem(DESIGN_KEY); return v === null ? null : JSON.parse(v); };
const doc = p => parsePresets(p.$('psText').value).obj;
const pressed = p => p.presetButtons().filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.firstChild.textContent);
const setColourInput = (p, value) => { const c = p.$('dzCols').querySelector('input[type=color]'); c.value = value; p.fire(c, 'input'); };
const editBox = async (p, d) => { p.$('psText').value = fmtPresets(d); p.fire(p.$('psText'), 'input'); await new Promise(r => setTimeout(r, 450)); };

test('Config keeps the draft playing: "Design (unsaved)", no preset marked; a preset takes over; Design plays the draft again', () => {
  const p = loadPage();
  designer(p);
  setColourInput(p, '#0000ff'); p.frames(3);
  const draftLeds = [...p.ledColours()];
  p.$('modeBtn').click(); p.frames(3);
  assert.ok(!p.$('panel').classList.contains('design-mode'));
  assert.deepStrictEqual([...p.ledColours()], draftLeds, 'the model still shows the draft');
  assert.strictEqual(p.$('nowName').textContent, 'Design (unsaved)');
  assert.deepStrictEqual(pressed(p), [], 'no preset button is marked as running');
  assert.strictEqual(p.$('nowSub').textContent.includes('Playlist'), false, 'the Tour stopped');
  p.runPreset('Section colours');
  assert.strictEqual(p.$('nowName').textContent, 'Section colours');
  assert.deepStrictEqual(pressed(p), ['Section colours']);
  assert.notDeepStrictEqual([...p.ledColours()], draftLeds);
  assert.ok(stored(p), 'the draft stays saved');
  p.$('modeBtn').click(); p.frames(3);
  assert.deepStrictEqual([...p.ledColours()], draftLeds, 'back in design mode the draft plays again');
  assert.strictEqual(p.$('nowName').textContent, 'Design (unsaved)');
});

test('every change is stored, the name too; a reload opens design mode on the draft', () => {
  const p = loadPage();
  designer(p, '2 · Section colours');
  assert.strictEqual(stored(p), null, 'opening a look is not a change');
  p.$('dzName').value = 'Blue sections'; p.fire(p.$('dzName'), 'input');
  assert.strictEqual(stored(p).draft.n, 'Blue sections');
  setColourInput(p, '#0000ff');
  const s = stored(p);
  assert.strictEqual(s.slot, 2);
  assert.ok(s.base.includes('"n": "Section colours"'));
  p.frames(3);
  const leds = [...p.ledColours()];

  const q = loadPage({ storage: { [DESIGN_KEY]: p.w.localStorage.getItem(DESIGN_KEY) } });
  q.frames(3);
  assert.ok(q.$('panel').classList.contains('design-mode'), 'opens in design mode');
  assert.strictEqual(q.$('dzNote').textContent, 'Unsaved design restored');
  assert.strictEqual(q.$('dzName').value, 'Blue sections');
  assert.strictEqual(q.$('dzPreset').value, '2');
  assert.deepStrictEqual([...q.ledColours()], leds, 'the restored draft is on the model');
  assert.ok(!q.$('dzDiscard').disabled, 'it has changes to discard');
});

test('a draft that can\'t be read, or whose slot is gone, opens on New without an error', () => {
  const p = loadPage({ storage: { [DESIGN_KEY]: '{oops' } });
  assert.ok(p.$('panel').classList.contains('design-mode'));
  assert.strictEqual(p.$('dzPreset').value, 'new');
  assert.strictEqual(p.$('dzName').value, 'New preset');
  const gone = JSON.stringify({ draft: { n: 'Lost slot', on: true, bri: 99, ledmap: 0, seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10, grp: 1, fx: 0 }] }, slot: 99, base: '{}' });
  const q = loadPage({ storage: { [DESIGN_KEY]: gone } });
  assert.ok(q.$('panel').classList.contains('design-mode'));
  assert.strictEqual(q.$('dzPreset').value, 'new');
  assert.strictEqual(q.$('dzName').value, 'Lost slot', 'the work is kept, as a new look');
  assert.ok(q.$('dzSave').disabled && !q.$('dzSaveNew').disabled);
  for (const bad of ['null', '[]', '{"draft":5,"slot":1}', '{"draft":{"n":"x"},"slot":"new"}']) {
    const r = loadPage({ storage: { [DESIGN_KEY]: bad } });
    assert.strictEqual(r.$('dzPreset').value, 'new', bad);
  }
});

test('Save keeps the slot: the box holds the draft (Head with grp 3), the stored draft is gone, the saved preset runs', () => {
  const p = loadPage();
  designer(p, '1 · Full white');
  pick(p, 'dzPart', 'Head');
  const draft = stored(p).draft;
  assert.strictEqual(draft.seg[0].n, 'Head');
  p.$('dzSave').click(); p.frames(2);
  const saved = doc(p)['1'];
  assert.deepStrictEqual(saved, draft);
  assert.strictEqual(saved.seg[0].grp, 3, 'a tube runs as rings in Body order');
  assert.strictEqual(stored(p), null);
  assert.strictEqual(p.w.localStorage.getItem('sculpture-preview-presets-v1'), p.$('psText').value);
  assert.deepStrictEqual(pressed(p), ['Full white']);
  assert.strictEqual(p.$('nowName').textContent, 'Full white');
  assert.strictEqual(p.$('dzNote').textContent, SAVED_NOTE);
  assert.strictEqual(p.$('dzPreset').value, '1', 'the designer stays on the saved look');
  assert.ok(p.$('dzDiscard').disabled, 'nothing left to discard');
});

test('a 4-channel colour keeps its white through the colour picker and Save; the other slots stay as they were', () => {
  const four = JSON.stringify({ 0: {}, 1: { n: 'Warm white', ledmap: 0, on: true, bri: 128,
    seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10, grp: 1, on: true, fx: 0, pal: 0, col: [[255, 0, 0, 40], 'FF8800', [0, 0, 0, 7]] }] } });
  const p = loadPage({ storage: { 'sculpture-preview-presets-v1': four } });
  designer(p, '1 · Warm white');
  setColourInput(p, '#102030');
  p.$('dzSave').click();
  assert.deepStrictEqual(doc(p)['1'].seg[0].col, [[16, 32, 48, 40], 'FF8800', [0, 0, 0, 7]]);
});

test('Save asks before overwriting a preset changed in the box since it was opened; No changes nothing', async () => {
  const p = loadPage();
  designer(p, '5 · Spiral');
  const bri = p.$('dzBri'); bri.value = '50'; p.fire(bri, 'input');
  const d = doc(p); d['5'].bri = 77;
  await editBox(p, d);
  assert.strictEqual(p.$('nowName').textContent, 'Design (unsaved)', 'a box edit doesn\'t take over from the draft');
  const asked = []; p.w.confirm = m => { asked.push(m); return false; };
  const text = p.$('psText').value, draft = stored(p);
  p.$('dzSave').click();
  assert.strictEqual(asked.length, 1);
  assert.match(asked[0], /Preset 5/);
  assert.strictEqual(p.$('psText').value, text, 'nothing written');
  assert.deepStrictEqual(stored(p), draft, 'the draft is still stored');
  p.w.confirm = () => true;
  p.$('dzSave').click();
  assert.strictEqual(doc(p)['5'].bri, 50);
  // unchanged since it was opened: no question
  const q = loadPage();
  designer(q, '5 · Spiral');
  let n = 0; q.w.confirm = () => { n++; return true; };
  const b = q.$('dzBri'); b.value = '60'; q.fire(b, 'input');
  q.$('dzSave').click();
  assert.strictEqual(n, 0);
  assert.strictEqual(doc(q)['5'].bri, 60);
});

test('Save as new: the lowest free slot, added to the Tour with its last duration', () => {
  const p = loadPage();
  designer(p);
  p.$('dzName').value = 'My look'; p.fire(p.$('dzName'), 'input');
  const draft = stored(p).draft;
  p.$('dzSaveNew').click(); p.frames(2);
  const d = doc(p);
  assert.deepStrictEqual(d['11'], draft);
  assert.deepStrictEqual(d['3'].playlist.ps.slice(-1), [11]);
  assert.deepStrictEqual(d['3'].playlist.dur.slice(-1), [1200]);
  assert.strictEqual(d['3'].playlist.ps.length, d['3'].playlist.dur.length);
  assert.strictEqual(stored(p), null);
  assert.ok(p.presetButtons().some(b => b.firstChild.textContent === 'My look'));
  assert.deepStrictEqual(pressed(p), ['My look']);
  assert.strictEqual(p.$('dzPreset').value, '11');
  assert.ok(p.$('dzNote').textContent.startsWith('Saved as preset 11 and added to the end of “Tour”.'), p.$('dzNote').textContent);
  assert.ok(p.$('dzNote').textContent.endsWith(SAVED_NOTE));
});

test('Save as new with no boot playlist says it didn\'t join one', () => {
  const p = loadPage({ controller: { bootPreset: null } });
  designer(p);
  p.$('dzSaveNew').click();
  const d = doc(p);
  assert.ok(d['11']);
  assert.ok(!d['3'].playlist.ps.includes(11));
  assert.ok(p.$('dzNote').textContent.startsWith('Saved as preset 11. It didn’t join a playlist: the controller has no boot playlist.'), p.$('dzNote').textContent);
});

test('Save as new with every slot in use: the error, and nothing changes', () => {
  const full = { 0: {} };
  for (let i = 1; i <= 250; i++) full[i] = { n: `P${i}`, on: true, bri: 100 };
  const p = loadPage({ storage: { 'sculpture-preview-presets-v1': fmtPresets(full) } });
  designer(p);
  setColourInput(p, '#00ff00');
  const text = p.$('psText').value, draft = stored(p);
  p.$('dzSaveNew').click();
  assert.strictEqual(p.$('dzNote').textContent, 'All 250 preset slots are in use.');
  assert.strictEqual(p.$('psText').value, text);
  assert.deepStrictEqual(stored(p), draft);
  assert.strictEqual(p.$('nowName').textContent, 'Design (unsaved)');
});

test('Discard: the draft is cleared and what ran before it runs again', () => {
  const p = loadPage();
  assert.deepStrictEqual(pressed(p), ['Tour']);
  designer(p, '8 · Drifting sections');
  const bri = p.$('dzBri'); bri.value = '40'; p.fire(bri, 'input');
  assert.ok(!p.$('dzDiscard').disabled);
  p.$('dzDiscard').click();
  assert.strictEqual(stored(p), null);
  assert.deepStrictEqual(pressed(p), ['Tour'], 'the Tour runs again');
  assert.match(p.$('nowSub').textContent, /Playlist “Tour”/);
  assert.ok(p.$('dzDiscard').disabled);
  assert.strictEqual(p.$('dzPreset').value, '8', 'back to the preset as saved');
  // a single preset that was running comes back too
  p.$('modeBtn').click(); p.runPreset('Section colours');
  p.$('modeBtn').click();
  bri.value = '80'; p.fire(bri, 'input');
  p.$('dzDiscard').click();
  assert.deepStrictEqual(pressed(p), ['Section colours']);
  assert.strictEqual(p.$('nowName').textContent, 'Section colours');
});

test('a saved look follows a layout change, like the other presets', async () => {
  const p = loadPage();
  designer(p);
  pick(p, 'dzPart', 'Head');
  p.$('dzSaveNew').click();
  const before = doc(p)['11'].seg[0];
  p.$('modeBtn').click();
  const len = p.doc.querySelector('#secTable tbody tr input');   // the Head's length
  len.value = String(+len.value + 10); p.fire(len, 'input');
  await new Promise(r => setTimeout(r, 300)); p.frames(2);
  const d = doc(p), head = d['2'].seg.find(e => e.n === 'Head'), mine = d['11'].seg[0];
  assert.ok(mine.stop > before.stop, `${before.stop} → ${mine.stop}`);
  assert.deepStrictEqual([mine.start, mine.stop, mine.grp], [head.start, head.stop, head.grp]);
});

test('editing the box while designing refreshes the designer\'s list and keeps the draft playing', async () => {
  const p = loadPage();
  designer(p);
  setColourInput(p, '#0000ff'); p.frames(3);
  const leds = [...p.ledColours()];
  const d = doc(p); d['12'] = { n: 'From the box', ledmap: 0, on: true, bri: 100, seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10, grp: 1, fx: 0 }] };
  await editBox(p, d); p.frames(3);
  assert.ok([...p.$('dzPreset').options].some(o => o.textContent === '12 · From the box'));
  assert.deepStrictEqual([...p.ledColours()], leds);
  assert.deepStrictEqual(pressed(p), []);
});

// ---- review fixes ----
test('the picker asks before dropping unsaved changes; No keeps the draft and its stored copy', () => {
  const p = loadPage();
  designer(p, '2 · Section colours');
  p.$('dzName').value = 'Mine'; p.fire(p.$('dzName'), 'input');
  const before = stored(p), asked = [];
  p.w.confirm = m => { asked.push(m); return false; };
  pick(p, 'dzPreset', '8');
  assert.deepStrictEqual(asked, ['Discard the unsaved changes to “Mine”?']);
  assert.strictEqual(p.$('dzPreset').value, '2', 'the picker goes back');
  assert.strictEqual(p.$('dzName').value, 'Mine');
  assert.deepStrictEqual(stored(p), before);
  p.w.confirm = () => true;
  pick(p, 'dzPreset', '8');
  assert.strictEqual(p.$('dzName').value, 'Drifting sections');
  assert.strictEqual(stored(p), null);
  // an unchanged look switches without asking
  let n = 0; p.w.confirm = () => { n++; return true; };
  pick(p, 'dzPreset', '4');
  assert.strictEqual(n, 0);
});

test('"needs a part" survives a reload: Save and Save as new stay held', () => {
  const p = loadPage();
  designer(p, '2 · Section colours');
  pick(p, 'dzMap', 1);
  assert.deepStrictEqual(stored(p).needsPart.length, 5);
  const q = loadPage({ storage: { [DESIGN_KEY]: p.w.localStorage.getItem(DESIGN_KEY) } });
  assert.deepStrictEqual(rows(q).filter(r => r.querySelector('.need')).map(r => r.querySelector('.nm').textContent), ['Head', 'Body 1', 'Body 2', 'Body 3', 'Tail']);
  assert.ok(q.$('dzSave').disabled && q.$('dzSaveNew').disabled);
  // and saving itself refuses, not only the buttons
  const text = q.$('psText').value;
  q.$('dzSave').disabled = q.$('dzSaveNew').disabled = false;
  q.$('dzSave').click(); q.$('dzSaveNew').click();
  assert.strictEqual(q.$('psText').value, text);
  assert.match(q.$('dzNote').textContent, /needs a part/);
  // a stored draft without the field (older copy) still restores
  const old = stored(p); delete old.needsPart;
  const r = loadPage({ storage: { [DESIGN_KEY]: JSON.stringify(old) } });
  assert.strictEqual(r.$('dzNote').textContent, 'Unsaved design restored');
});

test('Save on a new look does nothing (no slot), even if the button is forced', () => {
  const p = loadPage();
  designer(p);
  setColourInput(p, '#00ff00');
  const text = p.$('psText').value, note = p.$('dzNote').textContent;
  p.$('dzSave').disabled = false; p.$('dzSave').click();
  assert.strictEqual(p.$('psText').value, text);
  assert.strictEqual(p.$('dzNote').textContent, note, 'not even a "preset new is gone" note');
  assert.ok(stored(p));
});

test('a stored slot that isn\'t a slot opens as New, with no odd text in the note', () => {
  for (const slot of [{}, [3], 'x', 1.5, true]) {
    const v = JSON.stringify({ draft: { n: 'Odd', on: true, ledmap: 0, seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10, grp: 1, fx: 0 }] }, slot, base: '' });
    const p = loadPage({ storage: { [DESIGN_KEY]: v } });
    assert.strictEqual(p.$('dzPreset').value, 'new', JSON.stringify(slot));
    assert.strictEqual(p.$('dzNote').textContent, 'Unsaved design restored', JSON.stringify(slot));
  }
});

test('Save runs only the saved preset, not what ran before the draft first', () => {
  const p = loadPage();
  designer(p, '2 · Section colours');
  setColourInput(p, '#00ff00');
  const ran = [];
  const orig = p.w.Object.getOwnPropertyDescriptor(p.w.Node.prototype, 'textContent');   // where textContent lives
  // every name Now running shows while saving: the Tour (or its step) must not appear
  Object.defineProperty(p.$('nowName'), 'textContent', { set(v) { ran.push(v); orig.set.call(this, v); }, get() { return orig.get.call(this); }, configurable: true });
  p.$('dzSave').click();
  assert.deepStrictEqual([...new Set(ran)], ['Section colours'], ran.join(', '));
});

// ---- final review fixes ----
test('a draft restored after a reload has its named segments where their parts are now, and Save writes that', () => {
  const p = loadPage();
  designer(p);
  p.$('dzName').value = 'Old counts'; p.fire(p.$('dzName'), 'input');
  const v = stored(p), real = v.draft.seg[0];
  assert.strictEqual(real.n, 'Sculpture');
  v.draft.seg[0] = { ...real, start: 7, stop: 1234 };   // as stored by a build with other LED counts
  const q = loadPage({ storage: { [DESIGN_KEY]: JSON.stringify(v) } });
  assert.deepStrictEqual([stored(q).draft.seg[0].start, stored(q).draft.seg[0].stop], [real.start, real.stop], 'restored where the part is');
  q.$('dzSaveNew').click();
  const saved = Object.values(doc(q)).find(x => x && x.n === 'Old counts');
  assert.deepStrictEqual([saved.seg[0].start, saved.seg[0].stop], [real.start, real.stop], 'and saved there');
});

test('Save always writes "ledmap", into a slot, as new, and over a pasted single preset', async () => {
  const p = loadPage();
  const d = doc(p);
  d['20'] = { n: 'No map', on: true, bri: 128, seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10, grp: 1, fx: 0, col: [[255, 0, 0]] }] };
  await editBox(p, d);
  assert.ok(!('ledmap' in doc(p)['20']), 'the box edit has no ledmap');
  designer(p, '20 · No map');
  const bri = p.$('dzBri'); bri.value = '200'; p.fire(bri, 'input');
  p.$('dzSave').click();
  assert.strictEqual(doc(p)['20'].ledmap, 0, 'Save');
  assert.strictEqual(doc(p)['20'].bri, 200);
  // Save as new, from a draft without one
  const q = loadPage();
  const e = doc(q); e['20'] = { n: 'No map', on: true, bri: 128, seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10, grp: 1, fx: 0 }] };
  await editBox(q, e);
  designer(q, '20 · No map');
  q.$('dzName').value = 'No map 2'; q.fire(q.$('dzName'), 'input');
  q.$('dzSaveNew').click();
  assert.strictEqual(Object.values(doc(q)).find(x => x && x.n === 'No map 2').ledmap, 0, 'Save as new');
  // a single preset in the box
  const r = loadPage();
  r.$('psText').value = JSON.stringify({ n: 'Single', on: true, bri: 128, seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10, grp: 1, fx: 0 }] });
  r.fire(r.$('psText'), 'input'); await new Promise(res => setTimeout(res, 450));
  designer(r, 'Pasted · Single');
  const b = r.$('dzBri'); b.value = '90'; r.fire(b, 'input');
  r.$('dzSave').click();
  const single = JSON.parse(r.$('psText').value);
  assert.strictEqual(single.ledmap, 0, 'Save over a pasted single preset');
  assert.strictEqual(single.bri, 90);
});

test('a renamed copy of the Fire sample keeps its doubled Tail grouping across a reload and a layout change', async () => {
  const p = loadPage();
  designer(p, '6 · Fire tubes, flame-tip hubs');
  p.$('dzName').value = 'Fire v2'; p.fire(p.$('dzName'), 'input');
  p.$('dzSaveNew').click();
  const tail = q => Object.values(doc(q)).find(x => x && x.n === 'Fire v2').seg.find(s => s.n === 'Tail');
  assert.strictEqual(tail(p).grp, 6, 'saved with the sample\'s doubled grouping');
  const q = loadPage({ storage: { 'sculpture-preview-presets-v1': p.$('psText').value } });
  assert.strictEqual(tail(q).grp, 6, 'kept across a reload');
  const before = { ...tail(q) };
  const len = q.doc.querySelector('#secTable tbody tr input');   // the Head's length
  len.value = String(+len.value + 10); q.fire(len, 'input');
  await new Promise(r => setTimeout(r, 300)); q.frames(2);
  const other = doc(q)['2'].seg.find(s => s.n === 'Tail');
  assert.deepStrictEqual([tail(q).start, tail(q).stop], [other.start, other.stop], 'renumbered with the others');
  assert.notStrictEqual(tail(q).start, before.start, 'the Tail moved');
  assert.strictEqual(tail(q).grp, 6, 'kept across a layout change');
});

test('a renamed copy of the Fire sample keeps each hub lit as one, across a reload and a hub LED count change', async () => {
  const p = loadPage();
  designer(p, '6 · Fire tubes, flame-tip hubs');
  p.$('dzName').value = 'Fire v2'; p.fire(p.$('dzName'), 'input');
  p.$('dzSaveNew').click();
  const hubs = q => Object.values(doc(q)).find(x => x && x.n === 'Fire v2').seg.filter(s => /^Hub \d$/.test(s.n));
  const whole = q => hubs(q).map(s => [s.n, s.grp === s.stop - s.start]);
  const all = [['Hub 1', true], ['Hub 2', true], ['Hub 3', true], ['Hub 4', true]];
  assert.deepStrictEqual(whole(p), all, 'saved with whole-hub grouping');
  const q = loadPage({ storage: { 'sculpture-preview-presets-v1': p.$('psText').value } });
  assert.deepStrictEqual(whole(q), all, 'kept across a reload');
  const before = hubs(q).find(s => s.n === 'Hub 1');
  const r = q.$('hubR1'); r.value = String(+r.value + 4); q.fire(r, 'input');
  await new Promise(res => setTimeout(res, 300)); q.frames(2);
  const after = hubs(q).find(s => s.n === 'Hub 1');
  assert.notStrictEqual(after.stop - after.start, before.stop - before.start, 'Hub 1 has another LED count');
  assert.deepStrictEqual(whole(q), all, 'the grouping follows the new lengths');
});

test('an unchanged draft follows its slot when the box changes it; a changed one is kept', async () => {
  const p = loadPage();
  designer(p, '4 · Rainbow down the chain');
  p.$('modeBtn').click();   // Config: the draft goes on playing
  const d = doc(p); d['4'].bri = 33; d['4'].n = 'Edited in box';
  await editBox(p, d);
  p.$('modeBtn').click();
  assert.strictEqual(p.$('dzName').value, 'Edited in box');
  assert.strictEqual(p.$('dzBri').value, '33');
  assert.strictEqual(p.$('dzPreset').value, '4');
  assert.strictEqual(stored(p), null, 'still unchanged, so not stored');
  // Save then has no stale question
  let n = 0; p.w.confirm = () => { n++; return true; };
  const b = p.$('dzBri'); b.value = '60'; p.fire(b, 'input');
  p.$('dzSave').click();
  assert.strictEqual(n, 0);
  // a changed draft keeps its work
  designer(p);   // back to Config
  designer(p, '8 · Drifting sections');
  p.$('dzName').value = 'Mine'; p.fire(p.$('dzName'), 'input');
  const e = doc(p); e['3'].bri = 11;
  await editBox(p, e);
  assert.strictEqual(p.$('dzName').value, 'Mine');
});

test('a draft restored while the presets box has a JSON error keeps its slot and says why', () => {
  const v = JSON.stringify({ draft: { n: 'Kept', on: true, ledmap: 0, seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 10, grp: 1, fx: 0 }] }, slot: 3, base: '{}' });
  const p = loadPage({ storage: { [DESIGN_KEY]: v, 'sculpture-preview-presets-v1': '{ oops' } });
  assert.strictEqual(p.$('dzName').value, 'Kept');
  assert.match(p.$('dzNote').textContent, /presets couldn’t be read/);
  assert.ok(!/isn’t in the presets any more/.test(p.$('dzNote').textContent));
  assert.strictEqual(stored(p).slot, 3, 'the slot is kept');
});

test('the designer\'s Save row and its note come first, above the preset picker', () => {
  const p = loadPage();
  designer(p);
  const before = (a, b) => !!(p.$(a).compareDocumentPosition(p.$(b)) & p.w.Node.DOCUMENT_POSITION_FOLLOWING);
  for (const id of ['dzSave', 'dzSaveNew', 'dzDiscard', 'dzNote']) assert.ok(before(id, 'dzPreset'), `${id} before the picker`);
  assert.ok(before('dzSave', 'dzSaveNew') && before('dzSaveNew', 'dzDiscard') && before('dzDiscard', 'dzNote'), 'in the same order');
  assert.strictEqual(p.$('designPane').firstElementChild, p.$('dzSave').closest('.group'));
});

test('a draft\'s hub lit as one stays whole when the hub\'s LED count changes', async () => {
  const p = loadPage();
  designer(p, '6 · Fire tubes, flame-tip hubs');
  p.$('dzName').value = 'Fire v3'; p.fire(p.$('dzName'), 'input');
  const hub1 = () => stored(p).draft.seg.find(s => s.n === 'Hub 1');
  const before = hub1();
  assert.strictEqual(before.grp, before.stop - before.start);
  p.$('modeBtn').click();
  const r = p.$('hubR1'); r.value = String(+r.value + 4); p.fire(r, 'input');
  await new Promise(res => setTimeout(res, 300)); p.frames(2);
  const after = hub1();
  assert.notStrictEqual(after.stop - after.start, before.stop - before.start);
  assert.strictEqual(after.grp, after.stop - after.start);
});

test('the Segments heading explains why segments can\'t be reordered', () => {
  const p = loadPage();
  p.$('modeBtn').click();
  const tip = p.$('dzSegsHead').dataset.tip;
  assert.match(tip, /can’t be dragged/);
  assert.match(tip, /draws over/);
  assert.match(tip, /Copy Segment/);
});

test('every label in the designer explains itself on hover', () => {
  const p = loadPage();
  p.$('modeBtn').click();
  const pane = p.$('designPane');
  p.$('dzPreset').value = [...p.$('dzPreset').options].find(o => /Fire tubes/.test(o.textContent)).value; p.fire(p.$('dzPreset'), 'change');
  const tail = [...pane.querySelectorAll('.dzseg:not(.kept)')].find(r => /Tail/.test(r.textContent));
  tail.click();
  const labels = [...pane.querySelectorAll('label, button, h2, .dzseg, #dzExtras:not([hidden])')];
  assert.ok(labels.length >= 20, `found the labels (${labels.length})`);
  for (const el of labels) assert.ok((el.dataset.tip || '').length > 15, `"${el.textContent.trim().slice(0, 40)}" has a hover description`);
  // controls built for the effect get theirs too, and the delegated tooltip shows them
  const cooling = pane.querySelector('label[for="dzC_sx"]');
  assert.match(cooling.dataset.tip, /^Cooling: one of Fire 2012’s own controls/);
  cooling.dispatchEvent(new p.w.MouseEvent('mouseover', { bubbles: true }));
  assert.strictEqual(p.$('tip').hidden, false);
  assert.match(p.$('tip').textContent, /Cooling/);
});

// ---- the Spine and Hubs by height maps (item 19) ----
const SPINE_PARTS = ['Head', 'Hub 1', 'Body 1', 'Hub 2', 'Body 2', 'Hub 3', 'Body 3', 'Hub 4', 'Tail', 'Sculpture'];
test('Spine offers its parts head to tail; a switch from Body order moves the shared parts to Spine\'s places', () => {
  const p = loadPage();
  designer(p, '2 · Section colours');
  p.w.confirm = () => true;
  pick(p, 'dzMap', 2);
  row(p, 'Hub 2').click();
  assert.deepStrictEqual([...p.$('dzPart').options].map(o => o.textContent), SPINE_PARTS);
  assert.strictEqual(rows(p).filter(r => r.querySelector('.need')).length, 0, 'every Section colours part is in Spine too');
  p.$('dzSaveNew').click();
  const doc = parsePresets(p.$('psText').value).obj, saved = doc['11'];   // the first free slot: 9 and 10 are the map samples
  assert.strictEqual(saved.ledmap, 2, 'saved with "ledmap": 2');
  assert.strictEqual(saved.n, 'Section colours 2', 'a copy gets a name of its own, so it isn\'t taken for the sample');
  assert.match(p.$('dzNote').textContent, /Named “Section colours 2”: “Section colours” is taken/);
  const seg = n => saved.seg.find(s => s.n === n);
  // Spine order: Head, Hub 1, Body 1…: Hub 1 starts where Head stops, and Body 1 where Hub 1 stops
  assert.strictEqual(seg('Head').start, 0);
  assert.strictEqual(seg('Hub 1').start, seg('Head').stop);
  assert.strictEqual(seg('Body 1').start, seg('Hub 1').stop);
  assert.strictEqual(seg('Head').grp, 3, 'tubes still as rings');
  // a reload keeps them there: the renumbering looks a Spine preset's parts up in Spine, not Body order
  const q = loadPage({ storage: { 'sculpture-preview-presets-v1': p.$('psText').value } });
  const again = parsePresets(q.$('psText').value).obj['11'];
  assert.deepStrictEqual(again.seg.filter(s => s.stop).map(s => [s.n, s.start, s.stop, s.grp]), saved.seg.filter(s => s.stop).map(s => [s.n, s.start, s.stop, s.grp]));
});

test('All tubes and All hubs need a new part on Spine; Hubs by height takes Body order\'s parts as they are', () => {
  const p = loadPage();
  designer(p, '4 · Rainbow down the chain');
  p.w.confirm = () => true;
  pick(p, 'dzMap', 3);
  assert.strictEqual(rows(p).filter(r => r.querySelector('.need')).length, 0);
  pick(p, 'dzMap', 2);
  assert.deepStrictEqual(rows(p).filter(r => r.querySelector('.need')).map(r => r.querySelector('.nm').textContent), ['All tubes']);
  assert.ok(p.$('dzSave').disabled);
});

test('the LedMap tab shows the Spine and Hubs by height maps, and the engine has them as maps 2 and 3', () => {
  const p = loadPage();
  p.doc.querySelector('#mapPick button[data-m="2"]').click();
  const blocks = () => [...p.doc.querySelectorAll('#mapTable tbody tr')].map(r => r.children[0].textContent);
  assert.deepStrictEqual(blocks(), ['Sculpture, head to tail', 'Head tube', 'Hub 1', 'Body 1 tube', 'Hub 2', 'Body 2 tube', 'Hub 3', 'Body 3 tube', 'Hub 4', 'Tail tube']);
  assert.match(p.$('mapDesc').textContent, /between its two tubes/);
  p.doc.querySelector('#mapPick button[data-m="3"]').click();
  assert.ok(blocks().includes('All tubes, head to tail') && blocks().includes('All hubs, 1 to 4'));
  assert.match(p.doc.querySelector('#mapTable tbody tr.part.hub').textContent, /bottom to top fin/);
  assert.ok(p.$('mapOnRow').hidden, '"ledmap.json installed" is only for map 0');
});

test('a sample saved in its own slot on another map keeps that map\'s numbering after a reload', () => {
  const p = loadPage();
  designer(p, '2 · Section colours');
  p.w.confirm = () => true;
  pick(p, 'dzMap', 2);
  p.$('dzSave').click();
  const q = loadPage({ storage: { 'sculpture-preview-presets-v1': p.$('psText').value } });
  const got = parsePresets(q.$('psText').value).obj['2'];
  assert.strictEqual(got.ledmap, 2);
  const seg = n => got.seg.find(x => x.n === n);
  assert.strictEqual(seg('Hub 1').start, seg('Head').stop, 'Spine order, not the sample\'s Body order');
});

test('the chosen ledmap is described under the Ledmap list, like an effect', () => {
  const p = loadPage();
  designer(p);
  assert.match(p.$('dzMapDesc').textContent, /^Body order: /);
  [[1, /^Spiral: /], [2, /^Spine: .*between its two tubes/], [3, /^Hubs by height: .*bottom to the top fin/], [0, /^Body order: /]].forEach(([m, re]) => {
    pick(p, 'dzMap', m); assert.match(p.$('dzMapDesc').textContent, re, String(m));
  });
  assert.strictEqual(p.$('dzMap').getAttribute('aria-describedby'), 'dzMapDesc');
  p.w.confirm = () => true;
  pick(p, 'dzPreset', [...p.$('dzPreset').options].find(o => o.textContent === '5 · Spiral').value);   // opening a preset
  assert.match(p.$('dzMapDesc').textContent, /^Spiral: /, 'shows its map\'s description');
});

test('Default names what it really gives: the segment colours, the effect\'s own palette, or the colour wheel', () => {
  const p = loadPage();
  designer(p);
  const label = () => p.$('dzPalBtn').querySelector('.nm').textContent, sw = () => p.$('dzPalBtn').querySelector('.sw').style.background;
  pick(p, 'dzFx', fxOption(p, 'Lighthouse').value);
  const setPal0 = () => { p.$('dzPalBtn').click(); p.$('dzPal-0').click(); };
  setPal0();
  assert.strictEqual(label(), 'Default (segment colours)', 'Lighthouse draws its Fx colour with Default');
  assert.match(sw(), /rgb\(255, 160, 60\)/, 'the swatch is the segment\'s colours');
  assert.match(rows(p)[0].querySelector('.fxp').textContent, /Lighthouse · segment colours/);
  pick(p, 'dzFx', fxOption(p, 'Fire 2012').value); setPal0();
  assert.strictEqual(label(), 'Default (Fire)', 'Fire 2012 draws its own palette');
  pick(p, 'dzFx', fxOption(p, 'Rainbow').value); setPal0();
  assert.strictEqual(label(), 'Default (colour wheel)');
  // and the Presets tab's "Segments now" says the same
  p.$('modeBtn').click(); p.runPreset('Rainbow down the chain');
  const pals = [...p.doc.querySelectorAll('#nowTable tbody tr')].map(r => r.children[3].textContent);
  assert.ok(pals.length && pals.every(t => t === 'Default (colour wheel)'), pals.join(', '));
});

test('Revert on the Presets tab also throws away the unsaved design, asking first', () => {
  const p = loadPage();
  designer(p, '2 · Section colours');
  p.$('dzName').value = 'Half done'; p.fire(p.$('dzName'), 'input');
  p.$('modeBtn').click();                       // Config: the draft keeps playing
  assert.strictEqual(p.$('nowName').textContent, 'Design (unsaved)');
  const asked = [];
  p.w.confirm = m => { asked.push(m); return false; };
  p.$('psRevert').click();
  assert.match(asked[0], /and the unsaved design/, 'asks, even though the presets match');
  assert.ok(stored(p), 'No keeps it');
  p.w.confirm = () => true;
  p.$('psRevert').click();
  assert.strictEqual(stored(p), null, 'the stored draft is gone');
  assert.notStrictEqual(p.$('nowName').textContent, 'Design (unsaved)', 'the presets run again');
  assert.deepStrictEqual(pressed(p), ['Tour'], 'from the boot preset');
  p.$('modeBtn').click();
  assert.strictEqual(p.$('dzName').value, 'New preset', 'the designer starts afresh');
});
