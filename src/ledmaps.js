/* ---------- ledmaps: Body order (ledmap.json) and Spiral (ledmap1.json) ----------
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
// Body order ledmap: logical index -> physical LED.
// Tubes first, head to tail, with each tube's strips interleaved into rings (each strip read head to tail,
// whichever way it's wired), then hubs 1-4 in order, each from its top fin.
/** @param {any} M the model from buildModel() @returns {Ledmap} */
function makeBodyMap(M) {
  const n = M.leds.n, map = /** @type {Ledmap} */ (new Array(n)), skipped = [];
  /** @type {LedmapBlock[]} */
  const blocks = [];
  let li = 0;
  M.outputs.filter(o => o.kind === 'tube').forEach(o => {
    const strips = o.segs.map(j => M.segments[j]), S = strips.length, len = strips[0].stop - strips[0].start;
    const start = li;
    if (strips.some(sg => sg.stop - sg.start !== len)) {
      skipped.push(strips[0].secName);
      strips.forEach(sg => { for (let j = 0; j < sg.stop - sg.start; j++) map[li++] = sg.rev ? sg.stop - 1 - j : sg.start + j; });
      blocks.push({ name: `${strips[0].secName} tube`, kind: 'tube', sec: strips[0].sec, start, stop: li, grp: 1 });
      return;
    }
    for (let j = 0; j < len; j++) for (let k = 0; k < S; k++) { const sg = strips[k]; map[li++] = sg.rev ? sg.stop - 1 - j : sg.start + j; }
    blocks.push({ name: `${strips[0].secName} tube`, kind: 'tube', sec: strips[0].sec, start, stop: li, grp: S });
  });
  M.segments.filter(sg => sg.kind === 'hub').sort((x, y) => x.sec - y.sec).forEach(sg => {
    const start = li;
    for (let j = sg.start; j < sg.stop; j++) map[li++] = j;
    blocks.push({ name: sg.name, kind: 'hub', start, stop: li, grp: 1 });
  });
  map.blocks = blocks; map.skipped = skipped;
  return map;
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

