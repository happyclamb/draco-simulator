/* ---------- ledmaps: Body order (ledmap.json), Spiral (ledmap1.json), Spine (ledmap2.json), Hubs by height (ledmap3.json) ----------
   Pure functions of the sculpture model M from buildModel(): each returns an array where entry i is the physical
   LED that logical LED i lights, with .blocks (the named runs the presets use) and .skipped. */
/**
 * A named run of logical LEDs: a tube, a hub, or the spiral path and the rest of the tubes.
 * @typedef {{ name: string, kind: 'tube' | 'hub' | 'path' | 'rest', sec?: number, start: number, stop: number, grp: number }} LedmapBlock
 */
/**
 * Physical LED for each logical LED, plus the blocks presets are built from, the sections that couldn't be made into
 * rings (strips of different lengths), and for the spiral the rings per strip.
 * @typedef {number[] & { blocks: LedmapBlock[], skipped: string[], leg?: number }} Ledmap
 */
// One tube's LEDs, appended to map: its strips interleaved into rings (each strip read head to tail, whichever way
// it's wired), or strip after strip when the strips differ in length (listed in skipped). Returns the tube's block.
/** @param {any} M @param {any} o a tube output @param {number[]} map @param {string[]} skipped @returns {LedmapBlock} */
function tubeRings(M, o, map, skipped) {
  const strips = o.segs.map(j => M.segments[j]), S = strips.length, len = strips[0].stop - strips[0].start, start = map.length;
  const at = (sg, j) => sg.rev ? sg.stop - 1 - j : sg.start + j;
  if (strips.some(sg => sg.stop - sg.start !== len)) {
    skipped.push(strips[0].secName);
    strips.forEach(sg => { for (let j = 0; j < sg.stop - sg.start; j++) map.push(at(sg, j)); });
    return { name: `${strips[0].secName} tube`, kind: 'tube', sec: strips[0].sec, start, stop: map.length, grp: 1 };
  }
  for (let j = 0; j < len; j++) strips.forEach(sg => map.push(at(sg, j)));
  return { name: `${strips[0].secName} tube`, kind: 'tube', sec: strips[0].sec, start, stop: map.length, grp: S };
}
// One hub ring's LEDs, appended to map: in wiring order (from its top fin), or with byHeight bottom to top, the two
// LEDs at the same height on either side next to each other. Returns the hub's block.
/** @param {any} M @param {any} sg a hub segment @param {number[]} map @param {boolean} [byHeight] @returns {LedmapBlock} */
function hubRing(M, sg, map, byHeight) {
  const start = map.length, ids = [];
  for (let j = sg.start; j < sg.stop; j++) ids.push(j);
  if (byHeight) {
    // height in millimetres (positions are metres), so the two sides of a symmetric ring tie exactly; then the side
    // facing +z first, then wiring order, so the order is the same on every build
    // (sides measured from the ring's own centre: the body curves, so a hub isn't centred on z = 0)
    const y = j => Math.round(M.leds.pos[j * 3 + 1] * 1000), z = j => M.leds.pos[j * 3 + 2];
    const zc = ids.reduce((t, j) => t + z(j), 0) / ids.length, side = j => (z(j) > zc ? 0 : 1);
    ids.sort((a, b) => y(a) - y(b) || side(a) - side(b) || a - b);
  }
  ids.forEach(j => map.push(j));
  return { name: sg.name, kind: 'hub', start, stop: map.length, grp: 1 };
}
const tubeOutputs = M => M.outputs.filter(o => o.kind === 'tube');
const hubSegments = M => M.segments.filter(sg => sg.kind === 'hub').sort((x, y) => x.sec - y.sec);
/** @param {number[]} map @param {LedmapBlock[]} blocks @param {string[]} skipped @returns {Ledmap} */
const asLedmap = (map, blocks, skipped) => Object.assign(/** @type {Ledmap} */ (map), { blocks, skipped });

// Body order ledmap: logical index -> physical LED.
// Tubes first, head to tail, as rings, then hubs 1-4 in order, each from its top fin.
/** @param {any} M the model from buildModel() @returns {Ledmap} */
function makeBodyMap(M) {
  const map = [], skipped = [];
  const blocks = [...tubeOutputs(M).map(o => tubeRings(M, o, map, skipped)), ...hubSegments(M).map(sg => hubRing(M, sg, map))];
  return asLedmap(map, blocks, skipped);
}
// Spine ledmap (ledmap2.json): the creature head to tail, each hub ring where it sits, between its two tubes
// (hub k follows tube k-1), so a full-body effect flows through the vertebrae. Tubes as rings, hubs from the top fin.
/** @param {any} M the model from buildModel() @returns {Ledmap} */
function makeSpineMap(M) {
  const map = [], skipped = [];
  const parts = [...tubeOutputs(M).map(o => ({ sec: M.segments[o.segs[0]].sec, o })), ...hubSegments(M).map(sg => ({ sec: sg.sec, sg }))]
    .sort((a, b) => a.sec - b.sec);
  const blocks = parts.map(x => (x.o ? tubeRings(M, x.o, map, skipped) : hubRing(M, x.sg, map)));
  return asLedmap(map, blocks, skipped);
}
// Hubs by height ledmap (ledmap3.json): Body order, except each hub ring runs bottom to top, so an effect rises up
// the vertebra on both sides at once. Every block is where Body order has it, so presets use the same parts.
/** @param {any} M the model from buildModel() @returns {Ledmap} */
function makeHubHeightMap(M) {
  const map = [], skipped = [];
  const blocks = [...tubeOutputs(M).map(o => tubeRings(M, o, map, skipped)), ...hubSegments(M).map(sg => hubRing(M, sg, map, true))];
  return asLedmap(map, blocks, skipped);
}
// Spiral ledmap (ledmap1.json): a spiral path through the tubes, nose to tail tip, staying on one strip for a few
// rings before stepping to the next one round. The rest of the tube LEDs follow the path, then hubs 1-4.
/** @param {any} M the model from buildModel() @param {number} leg rings per strip before the path steps round @returns {Ledmap} */
function makeSpiralMap(M, leg) {
  const n = M.leds.n, P = Math.max(2, leg || 10), path = [], rest = [];
  let g = 0;
  M.outputs.filter(o => o.kind === 'tube').forEach(o => {
    const strips = o.segs.map(j => M.segments[j]), S = strips.length;
    const len = Math.min(...strips.map(sg => sg.stop - sg.start));
    const at = (sg, j) => sg.rev ? sg.stop - 1 - j : sg.start + j;
    for (let j = 0; j < len; j++, g++) {
      const k = Math.floor(g / P) % S;
      strips.forEach((sg, q) => (q === k ? path : rest).push(at(sg, j)));
    }
    strips.forEach(sg => { for (let j = len; j < sg.stop - sg.start; j++) rest.push(at(sg, j)); });
  });
  const map = /** @type {Ledmap} */ ([...path, ...rest]);
  /** @type {LedmapBlock[]} */
  const blocks = [];
  blocks.push({ name: 'Spiral path', kind: 'path', start: 0, stop: path.length, grp: 1 });
  blocks.push({ name: 'Tube background', kind: 'rest', start: path.length, stop: path.length + rest.length, grp: 1 });
  M.segments.filter(sg => sg.kind === 'hub').sort((x, y) => x.sec - y.sec).forEach(sg => {
    const start = map.length;
    for (let j = sg.start; j < sg.stop; j++) map.push(j);
    blocks.push({ name: sg.name, kind: 'hub', start, stop: map.length, grp: 1 });
  });
  map.blocks = blocks; map.skipped = []; map.leg = P;
  return map;
}

