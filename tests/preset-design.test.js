// The preset designer's editing logic (src/preset-design.js): pure functions over WLED preset JSON.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadEngine, SRC } = require('./harness');

const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
const D = new Function(read('fx-meta.js') + read('preset-design.js') +
  '\nreturn { fxMeta, fxDefaults, canAddSegment, segmentsOf, segmentView, setPart, setEffect, addSegment, removeSegment, switchMap, newPreset, nextFreeSlot, saveInto, saveAsNew, setColour };')();
const clone = o => JSON.parse(JSON.stringify(o));
const samples = () => clone(require('./fixtures/sample-presets.json'));

const info = new (loadEngine().Sim)().info();
const fx = { ported: new Set(info.ported), names: info.effects, copySegment: info.effects.indexOf('Copy Segment') };
const fxId = n => info.effects.indexOf(n);
const meta = n => D.fxMeta(info.fxdata[fxId(n)]);

// parts of each ledmap, taken from the sample presets that use it
const partsFrom = (preset, names) => Object.fromEntries(D.segmentsOf(preset).filter(s => names.includes(s.n)).map(s => [s.n, { start: s.start, stop: s.stop, grp: s.grp }]));
const S = samples();
const bodyParts = partsFrom(S[2], ['Head', 'Body 1', 'Body 2', 'Body 3', 'Tail', 'Hub 1', 'Hub 2', 'Hub 3', 'Hub 4']);
const spiralParts = { ...partsFrom(S[5], ['Spiral path', 'Tube background', 'All hubs']), ...partsFrom(S[2], ['Hub 1', 'Hub 2', 'Hub 3', 'Hub 4']),
  Sculpture: { start: 0, stop: 2000, grp: 1 } };
bodyParts.Sculpture = { start: 0, stop: 2000, grp: 1 };

test('segmentsOf: seg as an array; a lone object becomes [obj]; ids are seg.id ?? index', () => {
  assert.strictEqual(D.segmentsOf({ seg: { n: 'Sculpture', start: 0, stop: 10 } }).length, 1);
  assert.deepStrictEqual(D.segmentsOf({ n: 'x' }), []);
  assert.strictEqual(D.segmentsOf(S[2]).length, 32);
});

test('segmentView: the Fire preset (flame-tip markers, Copy Segment hubs, the Tail\'s doubled grp)', () => {
  const segs = D.segmentsOf(S[6]), v = i => D.segmentView(segs[i], bodyParts, fx);
  assert.deepStrictEqual(v(9), { kind: 'kept', reason: 'switched off' });
  assert.deepStrictEqual(v(12), { kind: 'kept', reason: 'switched off' });
  [5, 6, 7, 8].forEach(i => assert.deepStrictEqual(v(i), { kind: 'kept', reason: `copies segment ${segs[i].c3}` }));
  assert.deepStrictEqual(v(4), { kind: 'edit', part: 'Tail', extras: ['grouping 6'] });
  assert.deepStrictEqual(v(0), { kind: 'edit', part: 'Head', extras: [] });
  assert.deepStrictEqual(v(13), { kind: 'empty' });
});

test('segmentView: kept reasons in order, extras', () => {
  const base = { n: 'Head', start: 0, stop: 246, grp: 3, fx: fxId('Fire 2012') };
  const v = s => D.segmentView({ ...base, ...s }, bodyParts, fx);
  assert.deepStrictEqual(v({ n: undefined, on: false, fx: fx.copySegment }), { kind: 'kept', reason: 'no name' });
  assert.deepStrictEqual(v({ on: false, fx: fx.copySegment, c3: 2 }), { kind: 'kept', reason: 'switched off' });
  assert.deepStrictEqual(v({ fx: fx.copySegment, c3: 2, n: 'Nope' }), { kind: 'kept', reason: 'copies segment 2' });
  assert.deepStrictEqual(v({ fx: 200, n: 'Nope' }), { kind: 'kept', reason: 'effect not in the designer' });
  assert.deepStrictEqual(v({ n: 'Nope' }), { kind: 'kept', reason: 'not a part name' });
  assert.deepStrictEqual(v({ spc: 2, of: 5, bri: 100 }), { kind: 'edit', part: 'Head', extras: ['spacing 2', 'offset 5', 'brightness 100'] });
  assert.deepStrictEqual(v({ spc: 0, of: 0, bri: 255, grp: 3 }), { kind: 'edit', part: 'Head', extras: [] });
});

test('segmentView: a Head segment against the Spiral parts is not a part name', () => {
  assert.deepStrictEqual(D.segmentView(D.segmentsOf(S[2])[0], spiralParts, fx), { kind: 'kept', reason: 'not a part name' });
});

test('removeSegment: in place; segments without ids keep their index', () => {
  const p = { seg: [{ n: 'A', start: 0, stop: 5 }, { n: 'B', start: 5, stop: 9 }, { n: 'C', start: 9, stop: 12 }] };
  const before = clone(p), r = D.removeSegment(p, 1);
  assert.deepStrictEqual(r.seg, [{ n: 'A', start: 0, stop: 5 }, { id: 1, stop: 0 }, { n: 'C', start: 9, stop: 12 }]);
  assert.deepStrictEqual(p, before, 'argument untouched');
  const q = D.removeSegment(S[2], 3);
  assert.strictEqual(q.seg.length, 32);
  assert.deepStrictEqual(q.seg[3], { id: 3, stop: 0 });
  assert.strictEqual(q.seg[4].n, 'Tail');
});

test('setPart and setEffect', () => {
  const seg = { id: 4, n: 'Tail', start: 1, stop: 2, grp: 6, spc: 3, col: [[1, 2, 3]], fx: 0, pal: 7, sx: 1 };
  const s = D.setPart(seg, 'Head', bodyParts);
  assert.deepStrictEqual(s, { ...seg, n: 'Head', start: 0, stop: 246, grp: 3 });
  assert.strictEqual(seg.n, 'Tail');
  const f = D.setEffect(seg, fxId('Fire 2012'), meta('Fire 2012'));
  assert.strictEqual(f.fx, fxId('Fire 2012'));
  assert.deepStrictEqual([f.sx, f.ix, f.c2, f.pal], [64, 160, 128, 35]);
  assert.deepStrictEqual(f.col, seg.col);
  assert.strictEqual(f.grp, 6);
  const r = D.setEffect(seg, fxId('Rainbow'), meta('Rainbow'));
  assert.strictEqual(r.pal, 7, 'no pal default: palette left alone');
  assert.strictEqual(r.fx, fxId('Rainbow'));
});

test('addSegment: next id after the highest live one, on its empty entry or appended', () => {
  let p = D.newPreset('X', bodyParts);
  const add = (q, n) => D.addSegment(q, n, bodyParts).preset;
  p = add(p, 'Head');
  assert.strictEqual(p.seg.length, 32);
  assert.deepStrictEqual(p.seg[1], { id: 1, n: 'Head', start: 0, stop: 246, grp: 3, spc: 0, of: 0, on: true, bri: 255, rev: false, mi: false, fx: 0, col: [[255, 160, 60], [0, 0, 0], [0, 0, 0]], pal: 0 });
  p = add(p, 'Hub 1');
  assert.strictEqual(p.seg[2].n, 'Hub 1');
  // remove the last live one: its id is reused; a hole below a live id is never filled
  p = D.removeSegment(p, 2);
  p = add(p, 'Hub 2');
  assert.strictEqual(p.seg[2].n, 'Hub 2');
  p = D.removeSegment(p, 1);
  p = add(p, 'Hub 3');
  assert.deepStrictEqual(p.seg[1], { id: 1, stop: 0 });
  assert.strictEqual(p.seg[3].n, 'Hub 3');
  // appended when the preset has no entry for that id
  const short = add({ n: 'S', seg: [{ id: 0, n: 'Sculpture', start: 0, stop: 5, grp: 1 }] }, 'Head');
  assert.strictEqual(short.seg.length, 2);
  assert.strictEqual(short.seg[1].id, 1);
  // full: id 31 live, nothing to add
  const full = D.newPreset('F', bodyParts); full.seg[31] = { id: 31, n: 'Head', start: 0, stop: 5, grp: 1, fx: 0 };
  assert.strictEqual(D.canAddSegment(full), false);
  assert.strictEqual(D.canAddSegment(p), true);
  assert.deepStrictEqual(D.addSegment(full, 'Head', bodyParts), { error: 'No room for another segment after the last one.' });
  // id 30 live: one more fits
  full.seg[31] = { id: 31, stop: 0 }; full.seg[30] = { id: 30, n: 'Head', start: 0, stop: 5, grp: 1, fx: 0 };
  assert.strictEqual(D.canAddSegment(full), true);
  assert.strictEqual(D.addSegment(full, 'Head', bodyParts).preset.seg[31].n, 'Head');
});

test('switchMap: sets ledmap, lists editable segments whose part is missing', () => {
  const r = D.switchMap(S[2], 1, spiralParts, fx);
  assert.strictEqual(r.preset.ledmap, 1);
  assert.deepStrictEqual(r.needsPart, [0, 1, 2, 3, 4]);
  assert.deepStrictEqual(r.preset.seg, S[2].seg);
  assert.strictEqual(S[2].ledmap, 0);
  // kept segments are not listed
  assert.deepStrictEqual(D.switchMap(S[6], 1, spiralParts, fx).needsPart, [0, 1, 2, 3, 4]);
  // a Copy Segment hub whose part is not in the new map stays kept, not listed
  const noHubs = { 'Spiral path': spiralParts['Spiral path'] };
  const hubIds = D.switchMap(S[6], 1, noHubs, fx).needsPart;
  assert.ok(![5, 6, 7, 8].some(i => hubIds.includes(i)), 'Copy Segment hubs are kept');
  assert.throws(() => D.switchMap(S[2], 1, spiralParts), /needs fx/);
});

test('newPreset and nextFreeSlot', () => {
  const p = D.newPreset('Mine', bodyParts);
  assert.deepStrictEqual(p.seg[0], { id: 0, n: 'Sculpture', start: 0, stop: 2000, grp: 1, spc: 0, of: 0, on: true, bri: 255, rev: false, mi: false, fx: 0, col: [[255, 160, 60], [0, 0, 0], [0, 0, 0]], pal: 0 });
  assert.strictEqual(p.seg.length, 32);
  assert.deepStrictEqual(p.seg[31], { id: 31, stop: 0 });
  assert.deepStrictEqual([p.n, p.on, p.bri, p.ledmap], ['Mine', true, 128, 0]);
  assert.strictEqual(D.nextFreeSlot(S), 11, 'after the samples: 1–8, and 9–10 the map samples');
  assert.strictEqual(D.nextFreeSlot({ 0: {}, 1: {}, 3: {} }), 2);
  const all = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [i + 1, { n: 'x' }]));
  assert.strictEqual(D.nextFreeSlot(all), null);
});

test('saveInto replaces in place; saveAsNew joins the Tour', () => {
  const doc = samples(), np = D.newPreset('Mine', bodyParts);
  const into = D.saveInto(doc, 8, np);
  assert.strictEqual(into[8].n, 'Mine');
  assert.strictEqual(doc[8].n, 'Drifting sections');
  const r = D.saveAsNew(doc, np, 3);
  assert.deepStrictEqual([r.slot, r.joinedTour], [11, true]);
  assert.deepStrictEqual(r.doc[3].playlist.ps, [4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepStrictEqual(r.doc[3].playlist.dur, Array(8).fill(1200));
  assert.strictEqual(r.doc[3].playlist.transition, 7);
  assert.strictEqual(r.doc[11].n, 'Mine');
  assert.deepStrictEqual(doc, samples(), 'argument untouched');
  const nt = D.saveAsNew(doc, np, 4);
  assert.deepStrictEqual([nt.slot, nt.joinedTour], [11, false]);
  assert.deepStrictEqual(nt.doc[3], doc[3]);
  assert.strictEqual(D.saveAsNew(doc, np, null).joinedTour, false);
  // a numeric dur (one duration for every entry) is left alone
  const d2 = clone(doc); d2[3].playlist.dur = 50;
  assert.strictEqual(D.saveAsNew(d2, np, 3).doc[3].playlist.dur, 50);
});

test('saveAsNew pads a short dur, stores a copy; segmentView tolerates junk entries', () => {
  const doc = samples(), np = D.newPreset('Mine', bodyParts);
  doc[3].playlist.dur = [100, 200];
  const r = D.saveAsNew(doc, np, 3);
  assert.deepStrictEqual(r.doc[3].playlist.dur, [100, 200, 200, 200, 200, 200, 200, 200]);
  assert.strictEqual(r.doc[3].playlist.dur.length, r.doc[3].playlist.ps.length);
  assert.notStrictEqual(r.doc[r.slot], np);
  assert.deepStrictEqual(r.doc[r.slot], np);
  assert.notStrictEqual(D.saveInto({}, 3, np)[3], np);
  assert.deepStrictEqual(D.segmentView(null, bodyParts, fx), { kind: 'empty' });
  assert.deepStrictEqual(D.segmentView(5, bodyParts, fx), { kind: 'empty' });
});

test('saveAsNew with every slot taken: an error, the doc unchanged', () => {
  const all = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [i + 1, { n: 'x' }]));
  const before = clone(all), r = D.saveAsNew(all, D.newPreset('Mine', bodyParts), 3);
  assert.ok(typeof r.error === 'string' && r.error);
  assert.deepStrictEqual(all, before);
});

test('setColour writes only the slot changed: the other slots, a white channel and the rest of the segment stay as they were', () => {
  const seg = { id: 0, n: 'Head', fx: 0, col: [[1, 2, 3, 40], 'FF0000', [7, 8, 9]], spc: 2 };
  const out = D.setColour(seg, 0, [10, 20, 30]);
  assert.deepStrictEqual(out.col, [[10, 20, 30, 40], 'FF0000', [7, 8, 9]], 'keeps the white channel and the other slots');
  assert.strictEqual(out.spc, 2);
  assert.deepStrictEqual(seg.col[0], [1, 2, 3, 40], 'the argument is left alone');
  assert.deepStrictEqual(D.setColour(seg, 1, [4, 5, 6]).col, [[1, 2, 3, 40], [4, 5, 6], [7, 8, 9]]);
  // a missing slot before the one changed stays empty (null: WLED skips it), not filled in
  assert.deepStrictEqual(D.setColour({ col: [[1, 1, 1]] }, 2, [9, 9, 9]).col, [[1, 1, 1], null, [9, 9, 9]]);
  assert.deepStrictEqual(D.setColour({}, 0, [9, 9, 9]).col, [[9, 9, 9]]);
});
