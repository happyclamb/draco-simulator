// The pure part of tools/sculpture-config.js: checks a parsed src/sculpture.json and returns its problems. No file or
// Node access, so it's type-checked (tsconfig.json) and testable on edited copies.
// segment names are a contract: the automatic renumbering (fixNumbering) repairs presets by them (see CLAUDE.md)
const SECTION_NAMES = ['Head', 'Body 1', 'Body 2', 'Body 3', 'Tail'];
// WLED's codes for the controller section's names (WLED const.h: TYPE_WS2812_RGB, COL_ORDER_*); controller-files.js
// uses the same tables (a test checks they agree)
const LED_TYPES = { WS281x: 22 };
const COLOUR_ORDERS = { GRB: 0, RGB: 1, BRG: 2, RBG: 3, BGR: 4, GBR: 5 };

/**
 * @typedef {{ name: string, len: number, r0?: number, r1?: number, tube: boolean, stripLeds?: number | number[] }} SculptureSection
 * @typedef {{ density: number, reelMetres: number, hubGap: number, hubSheet: number, strips: number, standoff: number, hubInset: number, zigzag: boolean,
 *   ctrlHub: number, height: number, stripGapHub: number, stripGapNose: number, stripGapTail: number, sections: SculptureSection[], hubLeds?: (number | null)[],
 *   hubRadius: number[] }} SculptureLayout
 * @typedef {{ height: number, width: number }} HubFin
 * @typedef {{ rim: number, topFin: HubFin, lowerFins: HubFin & { fromBottom: number } }} SculptureHub
 * @typedef {{ ledmapInstalled: boolean, spiralRingsPerStrip: number }} SculptureMaps
 * @typedef {{ volts: number, model: 'spec' | 'ws2815', mAPerLed: number, standbyMa: number, colourGamma: number, outputFuseA: number,
 *   boardMaxA: number, supplyA: number | null }} SculpturePower
 * @typedef {{ gpio: number[], gpioConfirmed: boolean, ledType: 'WS281x', colourOrder: string, bootPreset: number | null }} SculptureController
 * @typedef {{ layout: SculptureLayout, hub: SculptureHub, maps: SculptureMaps, power: SculpturePower, controller: SculptureController }} SculptureConfig
 */

/** @param {any} cfg @returns {string[]} problems, empty if the config is usable */
function checkSculpture(cfg) {
  const problems = [];
  const at = (obj, where) => { if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { problems.push(`${where} must be an object`); return null; } return obj; };
  const num = (o, k, where, min, max, int = false) => {
    const v = o[k];
    if (typeof v !== 'number' || !isFinite(v)) problems.push(`${where}.${k} must be a number (got ${JSON.stringify(v)})`);
    else if (v < min || v > max) problems.push(`${where}.${k} is ${v}, must be ${min} to ${max}`);
    else if (int && !Number.isInteger(v)) problems.push(`${where}.${k} must be a whole number (got ${v})`);
  };
  const bool = (o, k, where) => { if (typeof o[k] !== 'boolean') problems.push(`${where}.${k} must be true or false`); };
  const known = (o, keys, where) => Object.keys(o).filter(k => !k.startsWith('_') && !keys.includes(k))
    .forEach(k => problems.push(`${where}.${k} isn't a known setting (typo? notes must start with _)`));

  const root = at(cfg, 'config'); if (!root) return problems;
  known(root, ['layout', 'hub', 'maps', 'power', 'controller'], 'config');
  const L = at(root.layout, 'layout');
  if (L) {
    known(L, ['density', 'reelMetres', 'hubGap', 'hubSheet', 'strips', 'standoff', 'hubInset', 'zigzag', 'ctrlHub', 'height', 'stripGapHub', 'stripGapNose', 'stripGapTail', 'sections', 'hubLeds', 'hubRadius'], 'layout');
    num(L, 'density', 'layout', 10, 144, true); num(L, 'reelMetres', 'layout', 0.5, 50); num(L, 'strips', 'layout', 1, 6, true);
    // lengths in inches; density per metre
    num(L, 'standoff', 'layout', 2, 8); num(L, 'stripGapHub', 'layout', 0, 12); num(L, 'stripGapNose', 'layout', 0, 120); num(L, 'stripGapTail', 'layout', 0, 120);
    num(L, 'hubGap', 'layout', 1, 12); num(L, 'hubSheet', 'layout', 0.25, 2); num(L, 'hubInset', 'layout', 2, 16); num(L, 'height', 'layout', 20, 240);
    bool(L, 'zigzag', 'layout'); num(L, 'ctrlHub', 'layout', 1, 4, true);
    const secs = Array.isArray(L.sections) ? L.sections : (problems.push('layout.sections must be a list'), []);
    const names = secs.map(s => s && s.name);
    if (secs.length && JSON.stringify(names) !== JSON.stringify(SECTION_NAMES))
      problems.push(`layout.sections must be ${SECTION_NAMES.join(', ')} in that order (got ${names.join(', ')}); presets are repaired by these names`);
    secs.forEach((s, i) => {
      const w = `layout.sections[${i}] (${s && s.name})`;
      if (!at(s, w)) return;
      known(s, ['name', 'len', 'r0', 'r1', 'tube', 'stripLeds'], w);
      num(s, 'len', w, 20, 200); bool(s, 'tube', w);
      // the hubs set the fabric's radius where tubes meet them; only the nose and the tail tip are set here
      if (i === 0) num(s, 'r0', w, 1, 40); else if (s.r0 !== undefined) problems.push(`${w}.r0 is set by Hub ${i}'s radius (layout.hubRadius); remove it`);
      if (i === secs.length - 1) num(s, 'r1', w, 0, 40); else if (s.r1 !== undefined) problems.push(`${w}.r1 is set by Hub ${i + 1}'s radius (layout.hubRadius); remove it`);
      if (s.stripLeds !== undefined) {
        const list = Array.isArray(s.stripLeds) ? s.stripLeds : [s.stripLeds];
        if (Array.isArray(s.stripLeds) && typeof L.strips === 'number' && list.length !== L.strips)
          problems.push(`${w}.stripLeds lists ${list.length} strips, layout.strips is ${L.strips}`);
        list.forEach(c => { if (!Number.isInteger(c) || c < 1 || c > 2000) problems.push(`${w}.stripLeds: ${JSON.stringify(c)} isn't an LED count`); });
      }
    });
    const hubs = Math.max(0, secs.length - 1), rim = root.hub && typeof root.hub.rim === 'number' ? root.hub.rim : 0;
    if (!Array.isArray(L.hubRadius) || L.hubRadius.length !== hubs)
      problems.push(`layout.hubRadius must list ${hubs} hub radii in inches (hub 1 first)`);
    else L.hubRadius.forEach((r, i) => {
      if (typeof r !== 'number' || r < 4 || r > 40) problems.push(`layout.hubRadius[${i}] (hub ${i + 1}) is ${JSON.stringify(r)}, must be 4 to 40 inches`);
      else if (r - rim < 1) problems.push(`layout.hubRadius[${i}] (hub ${i + 1}) is ${r}": the fabric would meet it at ${r - rim}" (less hub.rim)`);
    });
    if (L.hubLeds !== undefined) {
      if (!Array.isArray(L.hubLeds) || L.hubLeds.length > Math.max(0, secs.length - 1))
        problems.push(`layout.hubLeds must list up to ${Math.max(0, secs.length - 1)} hubs (hub 1 first; null = estimate)`);
      else L.hubLeds.forEach((c, i) => { if (c !== null && (!Number.isInteger(c) || c < 6 || c > 2000)) problems.push(`layout.hubLeds[${i}] (hub ${i + 1}): ${JSON.stringify(c)} isn't an LED count`); });
    }
  }
  const H = at(root.hub, 'hub');
  if (H) {
    known(H, ['rim', 'topFin', 'lowerFins'], 'hub');
    num(H, 'rim', 'hub', 0, 12);
    const top = at(H.topFin, 'hub.topFin'); if (top) { known(top, ['height', 'width'], 'hub.topFin'); num(top, 'height', 'hub.topFin', 0, 40); num(top, 'width', 'hub.topFin', 0.05, Math.PI); }
    const low = at(H.lowerFins, 'hub.lowerFins');
    if (low) { known(low, ['height', 'width', 'fromBottom'], 'hub.lowerFins'); num(low, 'height', 'hub.lowerFins', 0, 40); num(low, 'width', 'hub.lowerFins', 0.05, Math.PI); num(low, 'fromBottom', 'hub.lowerFins', 0, Math.PI); }
  }
  const P = at(root.power, 'power');
  if (P) {
    known(P, ['volts', 'model', 'mAPerLed', 'standbyMa', 'colourGamma', 'outputFuseA', 'boardMaxA', 'supplyA'], 'power');
    num(P, 'colourGamma', 'power', 1, 3);   // WLED accepts 0.1-3; below 1 isn't a gamma it would be set to
    num(P, 'volts', 'power', 3, 48);
    if (!['spec', 'ws2815'].includes(P.model)) problems.push(`power.model must be "spec" or "ws2815" (got ${JSON.stringify(P.model)})`);
    num(P, 'mAPerLed', 'power', 1, 254, true);   // WLED's setting is a byte, and 255 means its WS2815 model
    num(P, 'standbyMa', 'power', 0, 10);
    num(P, 'outputFuseA', 'power', 0.5, 40); num(P, 'boardMaxA', 'power', 1, 500);
    if (P.supplyA !== null) num(P, 'supplyA', 'power', 1, 500);
  }
  const M = at(root.maps, 'maps');
  if (M) { known(M, ['ledmapInstalled', 'spiralRingsPerStrip'], 'maps'); bool(M, 'ledmapInstalled', 'maps'); num(M, 'spiralRingsPerStrip', 'maps', 2, 60, true); }
  const K = at(root.controller, 'controller');
  if (K) {
    known(K, ['gpio', 'gpioConfirmed', 'ledType', 'colourOrder', 'bootPreset'], 'controller');
    // one data pin per board output (the Dig-Octa has 8); ESP32 GPIO numbers, each used once
    if (!Array.isArray(K.gpio) || K.gpio.length !== 8) problems.push('controller.gpio must list the 8 board outputs\' data pins, LED1 first');
    else {
      K.gpio.forEach((g, i) => { if (!Number.isInteger(g) || g < 0 || g > 39) problems.push(`controller.gpio[${i}] (LED${i + 1}) is ${JSON.stringify(g)}, not an ESP32 GPIO (0 to 39)`); });
      const dup = K.gpio.filter((g, i) => K.gpio.indexOf(g) !== i);
      if (dup.length) problems.push(`controller.gpio uses GPIO ${dup.join(', ')} more than once`);
    }
    bool(K, 'gpioConfirmed', 'controller');
    if (!Object.keys(LED_TYPES).includes(K.ledType)) problems.push(`controller.ledType must be ${Object.keys(LED_TYPES).join(' or ')} (got ${JSON.stringify(K.ledType)})`);
    if (!Object.keys(COLOUR_ORDERS).includes(K.colourOrder)) problems.push(`controller.colourOrder must be one of ${Object.keys(COLOUR_ORDERS).join(', ')} (got ${JSON.stringify(K.colourOrder)})`);
    if (K.bootPreset !== null) num(K, 'bootPreset', 'controller', 1, 250, true);
  }
  return problems;
}

module.exports = { checkSculpture, SECTION_NAMES, LED_TYPES, COLOUR_ORDERS };
