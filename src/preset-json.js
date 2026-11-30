/* ---------- preset JSON: read and write presets.json text ----------
   Pure functions, no page or engine access. parsePresets accepts presets.json, a single preset, or a pasted
   fragment with trailing commas; fmtPresets/fmtSingle write it back with one segment per line. */
const fmtBody = (p, pad) => Object.keys(p).map(f => (f === 'seg' && Array.isArray(p.seg))
  ? `${pad}"seg": [\n` + p.seg.map(x => pad + '  ' + JSON.stringify(x)).join(',\n') + `\n${pad}]`
  : `${pad}${JSON.stringify(f)}: ${JSON.stringify(p[f])}`).join(',\n');
function fmtPresets(obj) {
  return '{\n' + Object.keys(obj).map(k => {
    const p = obj[k];
    if (!p || typeof p !== 'object') return `  ${JSON.stringify(k)}: ${JSON.stringify(p)}`;
    const body = fmtBody(p, '    ');
    return `  ${JSON.stringify(k)}: {` + (body ? '\n' + body + '\n  }' : '}');
  }).join(',\n') + '\n}\n';
}
const fmtSingle = p => '{\n' + fmtBody(p, '  ') + '\n}\n';
function parsePresets(text) {
  const t = text.trim();
  if (!t) return { list: [] };
  let obj = null, err = null;
  for (const cand of [t, '{' + t.replace(/,\s*$/, '') + '}']) {
    try { obj = JSON.parse(cand.replace(/,(\s*[\]}])/g, '$1')); break; } catch (e) { if (!err) err = e; }
  }
  if (!obj) return { error: `This isn’t valid JSON yet: ${err.message}` };
  if (typeof obj !== 'object' || Array.isArray(obj)) return { error: 'Expected presets.json (an object of numbered presets) or a single preset object.' };
  const nums = Object.keys(obj).filter(k => /^\d+$/.test(k));
  if (!nums.length && ('seg' in obj || 'playlist' in obj || 'on' in obj || 'bri' in obj || 'ps' in obj || 'win' in obj))
    return { list: [{ id: 'pasted', n: obj.n || 'Pasted preset', p: obj }], obj, single: true };
  const list = nums.map(Number).sort((a, b) => a - b)
    .filter(k => obj[k] && typeof obj[k] === 'object' && Object.keys(obj[k]).length)
    .map(k => ({ id: k, n: obj[k].n || `Preset ${k}`, p: obj[k] }));
  if (!list.length) return { error: 'No presets found. presets.json has numbered entries like "1": { "n": "Name", "seg": [...] }.' };
  return { list, obj };
}

const presetSegs = p => {
  const sv = p && p.seg, arr = Array.isArray(sv) ? sv : (sv && typeof sv === 'object' ? [sv] : []);
  return arr.filter(e => e && typeof e === 'object' && e.stop !== 0);
};

// ---- sample presets: telling an outdated copy from an edited one ----
const NUMBERING = ['start', 'stop', 'grp', 'len'];
// WLED's segment defaults (the Segment constructor in FX.h); WLED writes every field when it saves a preset
/** @type {Record<string, any>} */
const WLED_SEG_DEFAULTS = { spc: 0, of: 0, on: true, frz: false, bri: 255, cct: 127, set: 0, n: '', fx: 0, sx: 128, ix: 128,
  pal: 0, c1: 128, c2: 128, c3: 16, rev: false, mi: false, o1: false, o2: false, o3: false, si: 0, m12: 0, bm: 0 };
// capabilities, UI selection, main segment; and "ledmap", which WLED leaves out when it saves a preset (json.cpp
// writes it only for live state), so a preset re-saved in WLED's UI comes back without it
const WLED_BOOKKEEPING = { seg: ['lc', 'sel'], top: ['mainseg', 'ledmap'] };
/**
 * A short fingerprint of a preset's content, ignoring what depends on the wiring (each real segment's start, stop,
 * grp, len), the order of keys, and what WLED adds when it saves a preset: bookkeeping fields, and segment fields
 * at their defaults (so a sample saved on the controller and pulled back unchanged still matches). Deletion entries
 * count by position: {"id": 3, "stop": 0} and WLED's {"stop": 0} are the same.
 * @param {any} p a preset @returns {string} 8 hex digits
 */
function presetFingerprint(p) {
  /** @param {any} v @param {boolean} [inSeg] @returns {any} */
  const norm = (v, inSeg) => {
    if (Array.isArray(v)) return v.map(x => norm(x, false));
    if (!v || typeof v !== 'object') return v;
    if (inSeg && !('start' in v) && v.stop === 0) return 'deleted';
    const real = inSeg && 'start' in v;
    const keys = Object.keys(v).filter(k => !(real && (NUMBERING.includes(k) || WLED_BOOKKEEPING.seg.includes(k) ||
      (k in WLED_SEG_DEFAULTS && JSON.stringify(v[k]) === JSON.stringify(WLED_SEG_DEFAULTS[k]))))).sort();
    return keys.map(k => [k, k === 'seg' && Array.isArray(v.seg) ? v.seg.map(/** @param {any} e */ e => norm(e, true)) : norm(v[k], false)]);
  };
  const top = p && typeof p === 'object' ? Object.fromEntries(Object.entries(p).filter(([k]) => !WLED_BOOKKEEPING.top.includes(k))) : p;
  const text = JSON.stringify(norm(top, false));
  let h = 0x811c9dc5;   // FNV-1a, 32 bits
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}
/**
 * Whether two presets are the same as far as the controller is concerned: the same fingerprint (content, ignoring
 * key order and what WLED adds or drops when it saves a preset, "ledmap" included) and the same numbering for each
 * real segment. So a preset uploaded and pulled back unchanged is the same; a moved segment isn't.
 * @param {any} a @param {any} b @returns {boolean}
 */
function samePreset(a, b) {
  /** @param {any} p */
  const numbering = p => presetSegs(p).filter(/** @param {any} e */ e => 'start' in e).map(/** @param {any} e */ e => [e.start, e.stop, e.grp || 1, e.len]);
  return presetFingerprint(a) === presetFingerprint(b) && JSON.stringify(numbering(a)) === JSON.stringify(numbering(b));
}

/**
 * What to do with a saved preset that has a sample's name: 'current' (only the numbering differs) or 'outdated'
 * (matches a past built-in version) means replace it with the fresh sample; 'edited' means keep it, it's the owner's.
 * @param {any} stored @param {any} fresh @param {string[]} history fingerprints of every built-in version so far
 * @returns {'current' | 'outdated' | 'edited'}
 */
function sampleUpdate(stored, fresh, history) {
  const fp = presetFingerprint(stored);
  if (fp === presetFingerprint(fresh)) return 'current';
  return history.includes(fp) ? 'outdated' : 'edited';
}

