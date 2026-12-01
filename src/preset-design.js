/* ---------- preset designer: editing logic ----------
   Pure functions over WLED preset JSON (the objects parsePresets reads), for the Design tab. Nothing here touches the
   page, the engine or the DOM; every function returns new objects and leaves its arguments alone, and fields it has
   no control for pass through untouched. `parts` is { [name]: { start, stop, grp } } for one ledmap; `fx` is
   { ported: Set<number>, names: string[], copySegment: number }, built by the app from the engine's info().
   Uses fxDefaults (fx-meta.js) when called. */
/** @typedef {{ start: number, stop: number, grp: number }} DesignPart */
/** @typedef {Record<string, DesignPart>} DesignParts */
/** @typedef {{ ported: { has(id: number): boolean }, names: string[], copySegment: number }} DesignFx */
/** @typedef {{ kind: 'edit', part: string, extras: string[] } | { kind: 'kept', reason: string } | { kind: 'empty' }} SegmentView */

const DESIGN_MAX_SEG = 31;       // WLED's highest segment id on this build
const DESIGN_MAX_SLOT = 250;     // WLED's highest preset slot
const DESIGN_COLOURS = [[255, 160, 60], [0, 0, 0], [0, 0, 0]];

/** @param {any} preset @returns {any[]} */
function segmentsOf(preset) {
  const s = preset && preset.seg;
  return Array.isArray(s) ? s : s && typeof s === 'object' ? [s] : [];
}

/** a segment's id: its own `id`, else its place in the list (WLED's rule) @param {any} seg @param {number} index */
const segmentId = (seg, index) => (seg && seg.id !== undefined ? seg.id : index);

/** @param {any} seg @param {DesignParts} parts @param {DesignFx} fx @returns {SegmentView} */
function segmentView(seg, parts, fx) {
  if (!seg || typeof seg !== 'object' || seg.stop === 0) return { kind: 'empty' };
  if (seg.n === undefined || seg.n === '') return { kind: 'kept', reason: 'no name' };
  if (seg.on === false) return { kind: 'kept', reason: 'switched off' };
  if (seg.fx === fx.copySegment) return { kind: 'kept', reason: `copies segment ${seg.c3}` };
  if (!fx.ported.has(seg.fx)) return { kind: 'kept', reason: 'effect not in the designer' };
  if (!Object.prototype.hasOwnProperty.call(parts, seg.n)) return { kind: 'kept', reason: 'not a part name' };
  const part = parts[seg.n], extras = [];
  if (seg.grp !== undefined && seg.grp !== part.grp) extras.push(`grouping ${seg.grp}`);
  if (seg.spc) extras.push(`spacing ${seg.spc}`);
  if (seg.of) extras.push(`offset ${seg.of}`);
  if (seg.bri !== undefined && seg.bri !== 255) extras.push(`brightness ${seg.bri}`);
  return { kind: 'edit', part: seg.n, extras };
}

/** @param {any} seg @param {string} name @param {DesignParts} parts */
function setPart(seg, name, parts) {
  const p = parts[name];
  return { ...seg, n: name, start: p.start, stop: p.stop, grp: p.grp };
}

/** the effect, with the values it starts with (as WLED does when an effect is picked) @param {any} seg @param {number} fxIdNum @param {any} meta */
function setEffect(seg, fxIdNum, meta) {
  return { ...seg, fx: fxIdNum, ...fxDefaults(meta) };
}

/** one colour slot set to [r, g, b]; the other slots stay exactly as they were, and so does a white (4th) channel on
 * the slot changed. A missing slot before it is left empty (null), which WLED skips.
 * @param {any} seg @param {number} slot 0-2 @param {number[]} rgb */
function setColour(seg, slot, rgb) {
  const col = Array.isArray(seg.col) ? seg.col.slice() : [];
  for (let k = 0; k < slot; k++) if (col[k] === undefined) col[k] = null;
  const old = col[slot];
  col[slot] = Array.isArray(old) && old.length > 3 ? [...rgb.slice(0, 3), ...old.slice(3)] : rgb.slice(0, 3);
  return { ...seg, col };
}

/** a new named segment: Solid in the designer's starting colours @param {number} id @param {string} name @param {DesignParts} parts */
function designSegment(id, name, parts) {
  const p = parts[name];
  return { id, n: name, start: p.start, stop: p.stop, grp: p.grp, spc: 0, of: 0, on: true, bri: 255, rev: false, mi: false, fx: 0, col: DESIGN_COLOURS.map(c => c.slice()), pal: 0 };
}

/** the id a new segment would get: one past the highest live id, or -1 when there is none to give @param {any} preset */
function nextSegmentId(preset) {
  let top = -1;
  segmentsOf(preset).forEach((s, i) => { if (s && s.stop !== 0) top = Math.max(top, segmentId(s, i)); });
  return top + 1 > DESIGN_MAX_SEG ? -1 : top + 1;
}

/** whether addSegment has an id to give (the UI disables Add when not) @param {any} preset */
const canAddSegment = preset => nextSegmentId(preset) >= 0;

/** a new segment after the last live one (never between), on that id's empty entry or appended.
 * Returns { preset }, or { error } when the last live segment already has id 31.
 * @param {any} preset @param {string} name @param {DesignParts} parts @returns {{ preset: any } | { error: string }} */
function addSegment(preset, name, parts) {
  const segs = segmentsOf(preset).slice();
  const id = nextSegmentId(preset);
  if (id < 0) return { error: 'No room for another segment after the last one.' };
  const at = segs.findIndex((s, i) => segmentId(s, i) === id);
  if (at >= 0) segs[at] = designSegment(id, name, parts); else segs.push(designSegment(id, name, parts));
  return { preset: { ...preset, seg: segs } };
}

/** the segment becomes an empty { id, stop: 0 } where it stands, so Copy Segment's positions stay right
 * @param {any} preset @param {number} id */
function removeSegment(preset, id) {
  return { ...preset, seg: segmentsOf(preset).map((s, i) => (segmentId(s, i) === id ? { id, stop: 0 } : s)) };
}

/** the ledmap changes; segments the designer edits whose part the new map lacks are listed (ids) and left as they are
 * @param {any} preset @param {number} mapId @param {DesignParts} partsForNewMap @param {DesignFx} fx @returns {{ preset: any, needsPart: number[] }} */
function switchMap(preset, mapId, partsForNewMap, fx) {
  if (!fx) throw new Error('switchMap needs fx, to tell the segments the designer keeps from the ones it edits');
  const needsPart = [];
  segmentsOf(preset).forEach((s, i) => {
    const v = segmentView(s, partsForNewMap, fx);
    if (v.kind === 'kept' && v.reason === 'not a part name') needsPart.push(segmentId(s, i));
  });
  return { preset: { ...preset, ledmap: mapId }, needsPart };
}

/** a new look: the whole sculpture in Solid, the rest of the ids empty, as the sample presets are written
 * @param {string} name @param {DesignParts} parts */
function newPreset(name, parts) {
  /** @type {any[]} */
  const seg = [designSegment(0, 'Sculpture', parts)];
  for (let id = 1; id <= DESIGN_MAX_SEG; id++) seg.push({ id, stop: 0 });
  return { n: name, on: true, bri: 128, ledmap: 0, seg };
}

/** the lowest free preset slot, 1 to 250 (key "0" is WLED's, never a preset) @param {Record<string, any>} doc @returns {number | null} */
function nextFreeSlot(doc) {
  for (let n = 1; n <= DESIGN_MAX_SLOT; n++) if (!Object.prototype.hasOwnProperty.call(doc, String(n))) return n;
  return null;
}

/** @param {Record<string, any>} doc @param {number} slot @param {any} preset */
function saveInto(doc, slot, preset) {
  return { ...doc, [slot]: JSON.parse(JSON.stringify(preset)) };
}

/** the look in the next free slot, and that slot added to the Tour (a playlist at tourSlot) with its last entry's duration
 * @param {Record<string, any>} doc @param {any} preset @param {number | null} tourSlot
 * @returns {{ doc: Record<string, any>, slot: number, joinedTour: boolean } | { error: string }} */
function saveAsNew(doc, preset, tourSlot) {
  const slot = nextFreeSlot(doc);
  if (slot === null) return { error: `All ${DESIGN_MAX_SLOT} preset slots are in use.` };
  const out = saveInto(doc, slot, preset);
  const tour = tourSlot === null || tourSlot === undefined ? null : doc[tourSlot];
  const pl = tour && tour.playlist;
  if (!pl || !Array.isArray(pl.ps)) return { doc: out, slot, joinedTour: false };
  const playlist = { ...pl, ps: [...pl.ps, slot] };
  if (Array.isArray(pl.dur) && pl.dur.length) {
    const dur = pl.dur.slice(), last = dur[dur.length - 1];
    while (dur.length < pl.ps.length) dur.push(last);   // a short dur is padded so the new entry lines up with its slot
    playlist.dur = [...dur, last];
  }
  out[tourSlot] = { ...tour, playlist };
  return { doc: out, slot, joinedTour: true };
}
