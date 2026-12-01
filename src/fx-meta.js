/* ---------- effect metadata: read WLED's fxdata strings ----------
   Pure functions, no page or engine access. An effect's string (info().fxdata: the text after '@', as /json/fxdata)
   has sections split on ';': sliders, colours, palette, flags, defaults. Read the way WLED 16's UI does
   (index.js setEffectParameters), except that controls labelled 2D are hidden: the sculpture is 1D. */
/** @typedef {{ sliders: { key: 'sx'|'ix'|'c1'|'c2'|'c3', label: string }[], checks: { key: 'o1'|'o2'|'o3', label: string }[],
 *   colours: (string | null)[], palette: boolean, defaults: Record<string, number> }} FxMeta */
const FX_SLIDERS = /** @type {const} */ (['sx', 'ix', 'c1', 'c2', 'c3']);
const FX_CHECKS = /** @type {const} */ (['o1', 'o2', 'o3']);
const FX_SLIDER_LABELS = ['Speed', 'Intensity', 'Custom 1', 'Custom 2', 'Custom 3'];
const FX_CHECK_LABELS = ['Option 1', 'Option 2', 'Option 3'];
const FX_COLOUR_LABELS = ['Fx', 'Bg', 'Cs'];

/** @param {string} data @returns {FxMeta} */
function fxMeta(data) {
  const sec = data.split(';');
  const label = (/** @type {string | undefined} */ raw, /** @type {string} */ dflt) => {
    if (raw === undefined || raw.trim() === '') return null;
    const l = raw === '!' ? dflt : raw.trim();
    return /2D/.test(l) ? null : l;
  };
  const ctl = (sec[0] || '').split(',');
  /** @type {FxMeta['sliders']} */
  const sliders = [];
  /** @type {FxMeta['checks']} */
  const checks = [];
  FX_SLIDERS.forEach((key, i) => { const l = label(ctl[i], FX_SLIDER_LABELS[i]); if (l !== null) sliders.push({ key, label: l }); });
  FX_CHECKS.forEach((key, i) => { const l = label(ctl[5 + i], FX_CHECK_LABELS[i]); if (l !== null) checks.push({ key, label: l }); });
  const cols = sec[1] === undefined ? null : sec[1].split(',');
  const colours = FX_COLOUR_LABELS.map((d, i) => cols === null ? d : label(cols[i], d));
  const palette = sec[2] === undefined || sec[2] !== '';
  /** @type {Record<string, number>} */
  const defaults = {};
  for (const kv of (sec[4] || '').split(',')) {
    const [k, v] = kv.split('=');
    if (k && v !== undefined && v !== '' && !isNaN(Number(v))) defaults[k.trim()] = Number(v);
  }
  return { sliders, checks, colours, palette, defaults };
}

// the values a segment starts with when the effect is picked (WLED FX.h DEFAULT_*, Segment::setMode)
/** @param {FxMeta} meta */
function fxDefaults(meta) {
  const d = meta.defaults;
  /** @type {{ sx: number, ix: number, c1: number, c2: number, c3: number, o1: boolean, o2: boolean, o3: boolean, pal?: number }} */
  const out = {
    sx: d.sx ?? 128, ix: d.ix ?? 128, c1: d.c1 ?? 128, c2: d.c2 ?? 128, c3: d.c3 ?? 16,
    o1: !!d.o1, o2: !!d.o2, o3: !!d.o3,
  };
  if (d.pal !== undefined) out.pal = d.pal;
  return out;
}
