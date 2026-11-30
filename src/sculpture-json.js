/* ---------- sculpture config text: src/sculpture.json as the Layout tab's "Copy config" writes it ----------
   Pure. Two-space JSON with each small object (a section, a fin) and each list of numbers on one line, so the file stays readable and
   pasting a copied config into src/sculpture.json shows only the values that changed. */

/** @param {object} cfg a parsed sculpture.json @returns {string} */
function fmtSculpture(cfg) {
  return JSON.stringify(cfg, null, 2)
    // lists of numbers (and nulls) on one line: "stripLeds": [50, 50, 49]
    .replace(/\[\n\s+((?:-?[\d.]+|null)(?:,\n\s+(?:-?[\d.]+|null))*)\n\s+\]/g, (m, body) => '[' + body.split(/,\n\s+/).join(', ') + ']')
    // small objects with no objects inside on one line, e.g. each section and each hub fin
    .replace(/\{\n\s+([^{}]*?)\n\s+\}/g, (m, body) => {
      const line = '{ ' + body.split(/,\n\s+/).join(', ') + ' }';
      return line.length <= 110 ? line : m;
    }) + '\n';
}

/** @param {any} v @returns {any} the value without notes (keys starting with _), keys sorted */
function configValues(v) {
  if (Array.isArray(v)) return v.map(configValues);
  if (!v || typeof v !== 'object') return v;
  return Object.keys(v).filter(k => !k.startsWith('_')).sort().reduce((o, k) => { o[k] = configValues(v[k]); return o; }, /** @type {Record<string, any>} */ ({}));
}
/**
 * Fingerprint of a config's values: notes (including "_from") and key order don't count. The page puts the fingerprint
 * of the config it was built with into "Copy config" as "_from", so the build can tell a copy made from an older page.
 * @param {any} cfg @returns {string} 8 hex digits
 */
function configFingerprint(cfg) {
  const text = JSON.stringify(configValues(cfg));
  let h = 0x811c9dc5;   // FNV-1a, 32 bits
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
/**
 * Where two configs differ, ignoring notes: one entry per changed value (lists of plain values count as one value).
 * @param {any} from @param {any} to @returns {{ path: (string | number)[], from: any, to: any }[]}
 */
function configDiffPaths(from, to) {
  const out = /** @type {{ path: (string | number)[], from: any, to: any }[]} */ ([]);
  const obj = (/** @type {any} */ v) => v && typeof v === 'object';
  const plainList = (/** @type {any} */ v) => Array.isArray(v) && v.every(x => !obj(x));
  const walk = (/** @type {any} */ a, /** @type {any} */ b, /** @type {(string | number)[]} */ at) => {
    if (obj(a) && obj(b) && Array.isArray(a) === Array.isArray(b) && !(plainList(a) && plainList(b))) {
      const keys = Array.isArray(a) ? Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i)
        : [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !k.startsWith('_'));
      keys.forEach(k => walk(a[k], b[k], [...at, k]));
    } else if (JSON.stringify(configValues(a)) !== JSON.stringify(configValues(b))) out.push({ path: at, from: a, to: b });
  };
  walk(from, to, []);
  return out;
}
/**
 * What changes from one config to another, ignoring notes: e.g. "layout.density: 60 → 72",
 * "layout.sections[1].stripLeds: 118 → (none)".
 * @param {any} from @param {any} to @returns {string[]}
 */
function configChanges(from, to) {
  const show = (/** @type {any} */ v) => (v === undefined ? '(none)' : JSON.stringify(v));
  return configDiffPaths(from, to).map(d => d.path.map((k, i) => (typeof k === 'number' ? `[${k}]` : (i ? '.' : '') + k)).join('') +
    `: ${show(d.from)} → ${show(d.to)}`);
}
/**
 * Re-applies the changes from base to mine on top of target (a copy is returned): a three-way merge, so values that
 * changed in target since base was saved are kept unless mine changed the same value.
 * @param {any} target @param {any} base @param {any} mine @returns {any}
 */
function reapplyChanges(target, base, mine) {
  const out = JSON.parse(JSON.stringify(target));
  for (const d of configDiffPaths(base, mine)) {
    let o = out;
    for (const k of d.path.slice(0, -1)) { if (!o || typeof o !== 'object') break; o = o[k]; }
    if (!o || typeof o !== 'object') continue;   // that part no longer exists
    const last = d.path[d.path.length - 1];
    if (d.to === undefined) delete o[last]; else o[last] = JSON.parse(JSON.stringify(d.to));
  }
  return out;
}

