/* ---------- WLED engine ----------
   A JavaScript port of WLED v16.0.1's 1D segment pipeline (FX.cpp, FX_fcn.cpp, colors.cpp, palettes.cpp):
   segments with grouping, spacing, offset, reverse, mirror and opacity, the built-in palettes, and the
   most-used 1D effects. Colours are packed 0xRRGGBB integers, as in WLED. Effects not ported yet are
   drawn as their palette across the segment and reported in the UI.
   Derived from WLED (Copyright (c) 2016-present Christian Schwinne and WLED contributors, EUPL v1.2 or later)
   and FastLED (Copyright (c) 2013 FastLED, MIT). See NOTICE.md. */
const WLED = (() => {
  const WLED_VER = '16.0.1';           // the WLED release this port matches (and the data block above)
  const FT = 23;                       // FRAMETIME at WLED's default 42 fps
  let NOW = 0, GBRI = 128;             // strip.now / millis() and global brightness during a frame
  let CUR = null;                      // the simulated strip, for effects that read other segments
  let RAND = Math.random;              // random source of the Sim being updated or drawn (see Sim.seed)

  const R = c => (c >>> 16) & 255, G = c => (c >>> 8) & 255, B = c => c & 255;
  const RGB = (r, g, b) => (((r & 255) << 16) | ((g & 255) << 8) | (b & 255)) >>> 0;
  // mulberry32: small seedable generator returning [0, 1), so random effects can be replayed in tests
  const mulberry32 = a => () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rnd = n => (n > 0 ? Math.floor(RAND() * n) : 0);
  const r8 = (a, b) => (a === undefined ? rnd(256) : b === undefined ? rnd(a & 255) : (a & 255) + rnd(((b & 255) - (a & 255))));
  const r16 = n => rnd(n & 0xFFFF);
  const amap = (x, a, b, c, d) => (b === a ? c : Math.trunc((x - a) * (d - c) / (b - a)) + c);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const u32 = x => x >>> 0;

  // ---- math (wled_math.cpp, fastled_slim, util.cpp) ----
  function sin16(t) {
    t &= 0xFFFF; let sc = 1;
    if (t > 0x7FFF) { t = 0xFFFF - t; sc = -1; }
    const p = t * (0x7FFF - t);
    return Math.trunc(p * (4 * 0x7FFF) / (1342095361 - p)) * sc;
  }
  const sin8 = t => Math.min(sin16((t & 255) * 257) + 0x7FFF + 128, 0xFFFF) >> 8;
  const cos8 = t => sin8((t & 255) + 64);
  const scale8 = (i, s) => ((i & 255) * (1 + (s & 255))) >> 8;
  const scale16 = (i, s) => Math.floor((i & 0xFFFF) * (1 + (s & 0xFFFF)) / 65536);
  const qadd8 = (a, b) => Math.min(255, (a & 255) + (b & 255));
  const qsub8 = (a, b) => Math.max(0, (a & 255) - (b & 255));
  const triwave8 = x => { x &= 255; if (x & 0x80) x = 255 - x; return (x << 1) & 255; };
  const triwave16 = x => { x &= 0xFFFF; return x < 0x8000 ? x * 2 : (0xFFFF - (x - 0x8000) * 2) & 0xFFFF; };
  const ease8InOutCubic = i => { i &= 255; return ((i * i * ((3 << 8) - (i << 1))) >>> 16) & 255; };
  const ease8InOutQuad = i => { i &= 255; let j = i; if (j & 0x80) j = 255 - j; const jj = (j * j) >> 7; return (i & 0x80) ? 255 - jj : jj; };
  const quadwave8 = x => ease8InOutQuad(triwave8(x));
  const cubicwave8 = x => ease8InOutCubic(triwave8(x));
  const beat88 = (bpm88, tb = 0) => Math.floor((((NOW - tb) * (bpm88 & 0xFFFF) * 280) % 4294967296) / 65536) & 0xFFFF;
  const beat16 = (bpm, tb) => { bpm &= 0xFFFF; if (bpm < 256) bpm <<= 8; return beat88(bpm, tb); };
  const beat8 = (bpm, tb) => beat16(bpm, tb) >> 8;
  const beatsin88 = (bpm, lo = 0, hi = 65535, tb = 0, ph = 0) => {
    const s = (sin16((beat88(bpm, tb) + ph) & 0xFFFF) + 32768) & 0xFFFF;
    return (lo + scale16(s, (hi - lo) & 0xFFFF)) & 0xFFFF;
  };
  const beatsin16 = (bpm, lo = 0, hi = 65535, tb = 0, ph = 0) => {
    const s = (sin16((beat16(bpm, tb) + ph) & 0xFFFF) + 32768) & 0xFFFF;
    return (lo + scale16(s, (hi - lo) & 0xFFFF)) & 0xFFFF;
  };
  const beatsin8 = (bpm, lo = 0, hi = 255, tb = 0, ph = 0) => {
    lo &= 255; hi &= 255;
    return (lo + scale8(sin8((beat8(bpm, tb) + ph) & 255), (hi - lo) & 255)) & 255;
  };

  // FastLED hsv2rgb_rainbow, 16-bit hue
  function hsvRainbow(h, s, v) {
    h &= 0xFFFF; const hue = h >> 8, third16 = (h & 0x1FFF) * 21846, third = (third16 >>> 21) & 255;
    let r, g, b;
    if (!(hue & 0x80)) {
      if (!(hue & 0x40)) { if (!(hue & 0x20)) { r = 255 - third; g = third; b = 0; } else { r = 171; g = 85 + third; b = 0; } }
      else if (!(hue & 0x20)) { const tt = (third16 >>> 20) & 255; r = 171 - tt; g = 170 + third; b = 0; }
      else { r = 0; g = 255 - third; b = third; }
    } else if (!(hue & 0x40)) {
      if (!(hue & 0x20)) { const tt = (third16 >>> 20) & 255; r = 0; g = 171 - tt; b = 85 + tt; } else { r = third; g = 0; b = 255 - third; }
    } else if (!(hue & 0x20)) { r = 85 + third; g = 0; b = 171 - third; }
    else { r = 170 + third; g = 0; b = 85 - third; }
    r &= 255; g &= 255; b &= 255;
    if (s !== 255) {
      if (s === 0) { r = g = b = 255; }
      else {
        let d = 255 - s; d *= d; const fl = d >> 8, ss = 0xFFFF - d;
        if (r) r = (r * ss) >>> 16; if (g) g = (g * ss) >>> 16; if (b) b = (b * ss) >>> 16;
        r = (r + fl) & 255; g = (g + fl) & 255; b = (b + fl) & 255;
      }
    }
    if (v !== 255) {
      if (v === 0) { r = g = b = 0; }
      else { const vv = v * v + 512; if (r) r = ((r * vv) >>> 16) + 1; if (g) g = ((g * vv) >>> 16) + 1; if (b) b = ((b * vv) >>> 16) + 1; }
    }
    return RGB(r, g, b);
  }

  // ---- colours (colors.cpp) ----
  const blend = (a, b, t) => { t &= 255; const f = 256 - t, k = t + 1; return RGB((R(a) * f + R(b) * k) >> 8, (G(a) * f + G(b) * k) >> 8, (B(a) * f + B(b) * k) >> 8); };
  function add(a, b, preserve = false) {
    if (!a) return b; if (!b) return a;
    let r = R(a) + R(b), g = G(a) + G(b), bl = B(a) + B(b);
    if (preserve) {
      if (r > 255 || g > 255 || bl > 255) { const sc = Math.floor((255 << 8) / Math.max(r, g, bl)); r = (r * sc) >> 8; g = (g * sc) >> 8; bl = (bl * sc) >> 8; }
    } else { r = Math.min(255, r); g = Math.min(255, g); bl = Math.min(255, bl); }
    return RGB(r, g, bl);
  }
  function fade(c, amt, video = false) {
    amt &= 255;
    if (!c || amt === 0) return 0; if (amt === 255) return c;
    const r = R(c), g = G(c), b = B(c);
    if (video) {
      let rs = (r * amt + 0x7F) >> 8, gs = (g * amt + 0x7F) >> 8, bs = (b * amt + 0x7F) >> 8;
      const mx = (Math.max(r, g, b) >> 2) + 1;
      if (r > mx) rs |= 1; if (g > mx) gs |= 1; if (b > mx) bs |= 1;
      return RGB(rs, gs, bs);
    }
    return RGB((r * (amt + 1)) >> 8, (g * (amt + 1)) >> 8, (b * (amt + 1)) >> 8);
  }
  const scaleC = (c, s) => RGB((R(c) * s) >> 8, (G(c) * s) >> 8, (B(c) * s) >> 8);
  const GINV = Array.from({ length: 256 }, (_, i) => Math.min(255, Math.floor(Math.pow(i / 255, 1 / 2.2) * 255 + 0.5)));
  const ginv32 = c => RGB(GINV[R(c)], GINV[G(c)], GINV[B(c)]);

  // ---- palettes ----
  function fillGrad(p, s, c1, e, c2) {
    if (e < s) { [s, e] = [e, s]; [c1, c2] = [c2, c1]; }
    const div = (e - s) || 1;
    const dr = Math.trunc(((R(c2) - R(c1)) << 16) / div), dg = Math.trunc(((G(c2) - G(c1)) << 16) / div), db = Math.trunc(((B(c2) - B(c1)) << 16) / div);
    let r = R(c1) << 16, g = G(c1) << 16, b = B(c1) << 16;
    for (let i = s; i <= e; i++) { p[i] = RGB(r >> 16, g >> 16, b >> 16); r += dr; g += dg; b += db; }
  }
  function palFrom(...c) {
    const p = new Array(16).fill(0);
    if (c.length === 1) p.fill(c[0]);
    else if (c.length === 2) fillGrad(p, 0, c[0], 15, c[1]);
    else if (c.length === 3) { fillGrad(p, 0, c[0], 8, c[1]); fillGrad(p, 8, c[1], 15, c[2]); }
    else { fillGrad(p, 0, c[0], 5, c[1]); fillGrad(p, 5, c[1], 10, c[2]); fillGrad(p, 10, c[2], 15, c[3]); }
    return p;
  }
  function gradPal(bytes) {
    const ents = []; for (let i = 0; i < bytes.length; i += 4) ents.push(bytes.slice(i, i + 4));
    const p = new Array(16).fill(0), count = ents.length;
    let last = -1, k = 0, start = RGB(ents[0][1], ents[0][2], ents[0][3]), istart = 0;
    while (istart < 255 && k + 1 < ents.length) {
      const u = ents[++k], iend = u[0], endc = RGB(u[1], u[2], u[3]);
      let s8 = Math.floor(istart / 16), e8 = Math.floor(iend / 16);
      if (count < 16) {
        if (s8 <= last && last < 15) { s8 = last + 1; if (e8 < s8) e8 = s8; }
        last = e8;
      }
      fillGrad(p, s8, start, e8, endc);
      istart = iend; start = endc;
    }
    return p;
  }
  const GRADS = WPAL_GRAD.map(gradPal);
  const FIXED_COUNT = 13 + GRADS.length;
  const randomPal = () => palFrom(hsvRainbow(rnd(65536), 255, 255), hsvRainbow(rnd(65536), 220, 255), hsvRainbow(rnd(65536), 255, 200), hsvRainbow(rnd(65536), 200, 255));
  const defaultPal = fx => (WFX_DEFPAL[fx] > 0 ? WFX_DEFPAL[fx] : 6);
  // each palette's colour stops, as WLED's /json/palx: [pos 0-255, r, g, b]. The palettes made from a segment's own
  // colours name the slot instead ([pos, 'c1']), as loadPalette builds them; Default and Random Cycle depend on the
  // effect or on chance, so they have none. "* Colors Only" is given with colour 3 (WLED drops it when colour 3 is black).
  /** @type {(number | string)[][][]} */
  const PALX = WPAL_NAMES.map((_, id) => {
    if (id < 2) return [];
    if (id === 2) return [[0, 'c1'], [255, 'c1']];
    if (id === 3) return [[0, 'c1'], [85, 'c1'], [170, 'c2'], [255, 'c2']];
    if (id === 4) return [[0, 'c3'], [136, 'c2'], [255, 'c1']];
    if (id === 5) return [[0, 'c1'], [80, 'c1'], [85, 'c2'], [165, 'c2'], [170, 'c3'], [250, 'c3'], [255, 'c1']];
    if (id < 13) return WPAL_FAST[id - 6].map((c, i) => [i * 17, R(c), G(c), B(c)]);
    const g = WPAL_GRAD[id - 13], out = [];
    for (let i = 0; i < g.length; i += 4) out.push(g.slice(i, i + 4));
    return out;
  });

  function loadPalette(seg) {
    let pal = seg.pal;
    if (pal >= FIXED_COUNT) pal = 0;              // custom palettes aren't available here
    if (pal === 0) pal = defaultPal(seg.fx);
    const c = seg.col;
    switch (pal) {
      case 1: return randomPal();
      case 2: return palFrom(c[0]);
      case 3: return palFrom(c[0], c[0], c[1], c[1]);
      case 4: return palFrom(c[2], c[1], c[0]);
      case 5: {
        const p = c[2] ? [0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 0] : [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1];
        return p.map(k => c[k]);
      }
      default: return pal < 13 ? WPAL_FAST[pal - 6].slice() : GRADS[pal - 13].slice();
    }
  }
  // ColorFromPalette, blendType 0 = NOBLEND, 1 = LINEARBLEND, 2 = LINEARBLEND_NOWRAP
  function palLookup(p, index, bri = 255, bt = 1) {
    if (bt === 2) index = (index * 0xF0) >> 8;
    const hi4 = (index & 255) >> 4, lo4 = index & 0x0F, c = p[hi4];
    let r = R(c), g = G(c), b = B(c);
    if (lo4 && bt !== 0) {
      const c2 = p[hi4 === 15 ? 0 : hi4 + 1], f2 = lo4 << 4, f1 = 256 - f2;
      r = (r * f1 + R(c2) * f2) >> 8; g = (g * f1 + G(c2) * f2) >> 8; b = (b * f1 + B(c2) * f2) >> 8;
    }
    bri &= 255;
    if (bri < 255) { const s = bri + 1; r = (r * s) >> 8; g = (g * s) >> 8; b = (b * s) >> 8; }
    return RGB(r, g, b);
  }

  // ---- segments ----
  const SEG_DEFAULTS = { start: 0, stop: 0, grp: 1, spc: 0, of: 0, on: true, bri: 255, rev: false, mi: false, frz: false,
    fx: 0, sx: 128, ix: 128, c1: 128, c2: 128, c3: 16, o1: false, o2: false, o3: false, pal: 0, n: '' };
  class Seg {
    // fields set by Object.assign below, declared for the type checker
    /** @type {number} */ grp;
    /** @type {number} */ spc;
    /** @type {boolean} */ mi;
    /** @type {number} */ pal;
    /** @type {number[] | undefined} */ palette;
    constructor() {
      Object.assign(this, SEG_DEFAULTS); this.col = [0xFFA000, 0, 0]; this.reset(); this.geom(0);
    }
    reset() { this.env = { call: 0, step: 0, aux0: 0, aux1: 0, data: null }; }
    geom(N) {
      this.start = clamp(this.start | 0, 0, N); this.stop = clamp(this.stop | 0, 0, N);
      this.len = Math.max(0, this.stop - this.start);
      this.gl = Math.max(1, this.grp) + Math.max(0, this.spc);
      let v = this.len ? Math.ceil(this.len / this.gl) : 0;
      if (this.mi) v = (v + 1) >> 1;
      if (v !== this.vLen || !this.buf) { this.vLen = v; this.buf = new Uint32Array(Math.max(this.len, v, 1)); this.reset(); }
    }
    set(i, c) { i = Math.trunc(i); if (i < 0 || i >= this.vLen) return; this.buf[i] = c >>> 0; }
    get(i) { return i >= 0 && i < this.vLen ? this.buf[i] : 0; }
    fill(c) { this.buf.fill(c >>> 0); }
    blendPx(i, c, a) { this.set(i, blend(this.get(i), c, a)); }
    fadeOut(rate) {
      rate = (256 - (rate & 255)) >> 1;
      const m = Math.floor(256 / (rate + 1)), bg = this.col[1];
      for (let j = 0; j < this.buf.length; j++) {
        const c = this.buf[j]; if (c === bg) continue;
        let out = 0;
        for (let sh = 0; sh < 24; sh += 8) {
          const c2 = (bg >>> sh) & 255, c1 = (c >>> sh) & 255;
          let d = Math.trunc((c2 - c1) * m / 256);
          if (d === 0) d += c2 === c1 ? 0 : (c2 > c1 ? 1 : -1);
          out |= ((c1 + d) & 255) << sh;
        }
        this.buf[j] = out >>> 0;
      }
    }
    fadeToBlack(f) { if (!f) return; for (let j = 0; j < this.buf.length; j++) this.buf[j] = scaleC(this.buf[j], 255 - (f & 255)); }
    cfp(i, mapping, moving, mcol, pbri = 255) {
      pbri &= 255;
      if (this.pal === 0 && mcol < 3) return fade(this.col[mcol], pbri, true);
      i &= 0xFFFF;
      const idx = mapping ? Math.min(Math.floor(i * 255 / Math.max(1, this.vLen)), 255) : i;
      return palLookup(this.palette, idx, pbri, moving ? 1 : 2);
    }
    wheel(pos) { return this.pal ? this.cfp(pos & 255, false, true, 0) : hsvRainbow((pos & 255) << 8, 255, 255); }
    data(n, T = Uint8Array) { const e = this.env; if (!e.data || e.data.length !== n || !(e.data instanceof T)) e.data = new T(n); return e.data; }
  }

  // ---- effects (FX.cpp) ----
  function blink(s, c1, c2, strobe, doPal) {
    const e = s.env; let cycle = (255 - s.sx) * 20, on = FT;
    if (!strobe) on += (cycle * s.ix) >>> 8;
    cycle += FT * 2;
    const it = Math.floor(NOW / cycle), rem = NOW % cycle, isOn = it !== e.step || rem <= on;
    e.step = it;
    const color = isOn ? c1 : c2;
    if (color === c1 && doPal) { for (let i = 0; i < s.vLen; i++) s.set(i, s.cfp(i, true, false, 0)); } else s.fill(color);
  }
  function colorWipe(s, rev) {
    const e = s.env, L = s.vLen; if (L <= 1) return FX[0](s);
    const cycle = 750 + (255 - s.sx) * 150; let prog = Math.floor((NOW % cycle) * 65535 / cycle);
    const back = prog > 32767;
    if (back) { prog -= 32767; if (e.step === 0) e.step = 1; } else if (e.step === 2) e.step = 3;
    const ledIndex = Math.floor(prog * L / 32768);
    let rem = Math.floor(((prog * L * 2) & 0xFFFF) / (s.ix + 1)); if (rem > 255) rem = 255;
    const col1 = s.col[1];
    for (let i = 0; i < L; i++) {
      const index = rev && back ? L - 1 - i : i, col0 = s.cfp(index, true, false, 0);
      if (i < ledIndex) s.set(index, back ? col1 : col0);
      else { s.set(index, back ? col0 : col1); if (i === ledIndex) s.set(index, blend(back ? col0 : col1, back ? col1 : col0, rem)); }
    }
  }
  function scan(s, dual) {
    const L = s.vLen; if (L <= 1) return FX[0](s);
    const cycle = 750 + (255 - s.sx) * 150, prog = Math.floor((NOW % cycle) * 65535 / cycle);
    const size = 1 + ((s.ix * L) >> 9), ledIndex = Math.floor(prog * (L * 2 - size * 2) / 65536);
    if (!s.o2) s.fill(s.col[1]);
    const off = Math.abs(ledIndex - (L - size));
    if (dual) for (let j = off; j < off + size; j++) { const i2 = L - 1 - j; s.set(i2, s.cfp(i2, true, false, s.col[2] ? 2 : 0)); }
    for (let j = off; j < off + size; j++) s.set(j, s.cfp(j, true, false, 0));
  }
  function running(s, c1, c2, theatre = false) {
    const e = s.env, width = (theatre ? 3 : 1) + (s.ix >> 4), it = Math.floor(NOW / (50 + (255 - s.sx))), usePal = c1 === s.col[0];
    for (let i = 0; i < s.vLen; i++) {
      let col = c2; const cc = usePal ? s.cfp(i, true, false, 0) : c1;
      if (theatre) { if (i % width === e.aux0) col = cc; }
      else { const pos = i % (width << 1); if (pos < e.aux0 - width || (pos >= e.aux0 && pos < e.aux0 + width)) col = cc; }
      s.set(i, col);
    }
    if (it !== e.step) { e.aux0 = (e.aux0 + 1) % (theatre ? width : width << 1); e.step = it; }
  }
  const sinGap = x => ((x & 0x100) ? 0 : sin8(((x & 0xFFFF) + 192) & 255));
  function runningBase(s, saw, dual = false) {
    const xs = s.ix >> 2, counter = (NOW * s.sx) >>> 9, L = s.vLen;
    for (let i = 0; i < L; i++) {
      let a = u32(i * xs - counter);
      if (saw) { a &= 0xFF; a = a < 16 ? 192 + a * 8 : amap(a, 16, 255, 64, 192); a = 255 - a; }
      let ca = blend(s.col[1], s.cfp(i, true, false, 0), dual ? sinGap(a) : sin8(a));
      if (dual) {
        const b = u32((L - 1 - i) * xs - counter);
        ca = blend(ca, blend(s.col[1], s.cfp(i, true, false, 2), sinGap(b)), 127);
      }
      s.set(i, ca);
    }
  }
  function chase(s, c1, c2, c3, doPal) {
    const e = s.env, L = s.vLen, counter = (NOW * ((s.sx >> 2) + 1)) & 0xFFFF, a = (counter * L) >>> 16;
    e.step = a;
    const size = 1 + ((s.ix * L) >> 10);
    let b = (a + size) & 0xFFFF; if (b > L) b -= L;
    let c = (b + size) & 0xFFFF; if (c > L) c -= L;
    if (doPal) { for (let i = 0; i < L; i++) s.set(i, s.cfp(i, true, false, 1)); } else s.fill(c1);
    if (a < b) { for (let i = a; i < b; i++) s.set(i, c2); } else { for (let i = a; i < L; i++) s.set(i, c2); for (let i = 0; i < b; i++) s.set(i, c2); }
    if (b < c) { for (let i = b; i < c; i++) s.set(i, c3); } else { for (let i = b; i < L; i++) s.set(i, c3); for (let i = 0; i < c; i++) s.set(i, c3); }
  }
  function gradientBase(s, loading) {
    const e = s.env, L = s.vLen; if (L <= 1) return FX[0](s);
    const counter = (NOW * ((s.sx >> 2) + 1)) & 0xFFFF;
    let pp = ((counter * L) >>> 16) & 0xFFFF; if (e.call === 0) pp = 0;
    const brd = s.ix >> 1, p1 = pp - L, p2 = pp + L;   // WLED evaluates "1 + loading ? a : b" as a
    for (let i = 0; i < L; i++) {
      let val = loading ? Math.abs((i > pp ? p2 : pp) - i) : Math.min(Math.abs(pp - i), Math.abs(p1 - i), Math.abs(p2 - i));
      val = brd > val ? Math.floor(val * 255 / brd) : 255;
      s.set(i, blend(s.col[0], s.cfp(i, true, false, 1), val));
    }
  }
  function prideBase(s, pride) {
    const e = s.env, duration = 10 + s.sx;
    let sPseudo = e.step >>> 0, sHue16 = e.aux0 & 0xFFFF;
    const sat8 = pride ? beatsin88(87, 220, 250) & 255 : 255;
    const depth = beatsin88(341, 96, 224), btinc = beatsin88(203, 25 * 256, 40 * 256), msmul = beatsin88(147, 23, 60);
    let hue16 = sHue16;
    const hueinc = pride ? beatsin88(113, 1, 3000) : Math.floor(beatsin88(113, 60, 300) * s.ix * 10 / 255);
    sPseudo = u32(sPseudo + duration * msmul);
    sHue16 = u32(sHue16 + duration * beatsin88(400, 5, 9));
    let bt = sPseudo;
    for (let i = 0; i < s.vLen; i++) {
      hue16 = u32(hue16 + hueinc);
      let hue8;
      if (pride) hue8 = (hue16 >>> 8) & 255;
      else { const h = hue16 >>> 7; hue8 = (h & 0x100) ? (255 - (h >>> 1)) & 255 : (h >>> 1) & 255; }
      bt = u32(bt + btinc);
      const b16 = sin16(bt & 0xFFFF) + 32768, bri16 = Math.floor(b16 * b16 / 65536);
      const bri8 = ((Math.floor(bri16 * depth / 65536) & 255) + (255 - depth)) & 255;
      if (pride) s.blendPx(i, ginv32(hsvRainbow(hue8 << 8, sat8, bri8)), 64);
      else s.blendPx(i, s.cfp(hue8, false, false, 0, bri8), 128);
    }
    e.step = sPseudo; e.aux0 = sHue16 & 0xFFFF;
  }
  const PAC1 = [0x002229, 0x001E2F, 0x001934, 0x001938, 0x00143F, 0x001443, 0x00B047, 0x00B04C, 0x00004F, 0x000054, 0x000062, 0x00006F, 0x00007A, 0x000085, 0x47938A, 0x64D08E];
  const PAC2 = [0x002229, 0x001E2F, 0x001934, 0x001938, 0x00143F, 0x001443, 0x00B047, 0x00B04C, 0x00004F, 0x000054, 0x000062, 0x00006F, 0x00007A, 0x000085, 0x369B90, 0x4FDC9B];
  const PAC3 = [0x00142C, 0x00193B, 0x002247, 0x002551, 0x002C5A, 0x002F63, 0x00346B, 0x003671, 0x003B78, 0x003F7F, 0x00478E, 0x004D9C, 0x0054A9, 0x005AB4, 0x3F7FDC, 0x5A9CFF];
  function pacLayer(s, i, p, cistart, wavescale, bri, ioff) {
    const wsh = ((wavescale & 0xFFFF) >> 1) + 20;
    const wa = u32((ioff & 0xFFFF) + (120 + s.ix) * i);
    const cs = scale16(sin16(wa & 0xFFFF) + 32768, wsh) + wsh;
    const ci = u32((cistart & 0xFFFF) + cs * i);
    return palLookup(p, scale16(sin16(ci & 0xFFFF) + 32768, 240), bri, 1);
  }

  const FX = {
    0: s => s.fill(s.col[0]),
    1: s => blink(s, s.col[0], s.col[1], false, true),
    2: s => {
      let counter = (NOW * ((s.sx >> 3) + 10)) & 0xFFFF, v = 0;
      counter = (counter >> 2) + (counter >> 4);
      if (counter < 16384) { if (counter > 8192) counter = 8192 - (counter - 8192); v = Math.trunc(sin16(counter) / 103); }
      const lum = (30 + v) & 255;
      for (let i = 0; i < s.vLen; i++) s.set(i, blend(s.col[1], s.cfp(i, true, false, 0), lum));
    },
    3: s => colorWipe(s, false),
    6: s => colorWipe(s, true),
    7: s => {
      const e = s.env, d = s.data(s.vLen);
      if (e.call === 0) for (let i = 0; i < s.vLen; i++) d[i] = r8();
      const it = Math.floor(NOW / (50 + (255 - s.sx) * 15));
      if (it !== e.step && s.sx !== 0) { for (let i = 0; i < s.vLen; i++) if (r8() <= s.ix) d[i] = r8(); e.step = it; }
      for (let i = 0; i < s.vLen; i++) s.o1 ? s.blendPx(i, s.wheel(d[i]), 16) : s.set(i, s.wheel(d[i]));
    },
    8: s => {
      const counter = ((NOW * ((s.sx >> 2) + 2)) & 0xFFFF) >> 8;
      s.fill(s.ix < 128 ? blend(s.wheel(counter), 0xFFFFFF, 128 - s.ix) : s.wheel(counter));
    },
    9: s => {
      const counter = ((NOW * ((s.sx >> 2) + 2)) & 0xFFFF) >> 8;
      for (let i = 0; i < s.vLen; i++) s.set(i, s.wheel((Math.floor(i * (16 << Math.floor(s.ix / 29)) / s.vLen) + counter) & 255));
    },
    10: s => scan(s, false),
    11: s => scan(s, true),
    12: s => {
      const lum = triwave16(NOW * ((s.sx >> 3) + 10)) >> 8;
      for (let i = 0; i < s.vLen; i++) s.set(i, blend(s.col[1], s.cfp(i, true, false, 0), lum));
    },
    13: s => running(s, s.col[0], s.col[1], true),
    14: s => running(s, s.wheel(s.env.step & 255), s.col[1], true),
    15: s => runningBase(s, false),
    16: s => runningBase(s, true),
    17: s => {
      const e = s.env, L = s.vLen;
      s.fadeOut(224);
      const it = Math.floor(NOW / (20 + (255 - s.sx) * 5));
      if (it !== e.step) {
        if (e.aux0 >= amap(s.ix, 0, 255, 1, L)) { e.aux0 = 0; e.aux1 = r16(65536); }
        e.aux0++; e.step = it;
      }
      let prng = e.aux1 & 0xFFFF;
      for (let k = 0; k < e.aux0; k++) { prng = (prng * 2053 + 13849) & 0xFFFF; const j = (L * prng) >>> 16; s.set(j, s.cfp(j, true, false, 0)); }
    },
    18: s => {
      const e = s.env, L = s.vLen, bg = s.col[1], px = s.data(L, Uint32Array);
      const color = s.o1 ? s.wheel(r8()) : s.col[0];
      if (e.call === 0) { px.fill(bg); e.aux0 = 1; }
      for (let j = 0; j <= Math.floor(L / 15); j++) {
        if (r8() <= s.ix) for (let t = 0; t < 10; t++) {
          const i = r16(L);
          if (e.aux0) { if (px[i] === bg) { let c = color === s.col[0] ? s.cfp(i, true, false, 0) : color; if (s.o2 && c === bg) c ^= 1; px[i] = c; break; } }
          else if (px[i] !== bg) { px[i] = bg; break; }
        }
      }
      let incomplete = 0;
      for (let i = 0; i < L; i++) { s.set(i, px[i]); if (s.o2 && (e.aux0 ? px[i] === bg : px[i] !== bg)) incomplete++; }
      if (e.step > (255 - s.sx) + 15) { e.aux0 = e.aux0 ? 0 : 1; e.step = 0; }
      else if (!s.o2 || incomplete === 0) e.step++;
    },
    20: s => {
      const e = s.env;
      if (!s.o2) for (let i = 0; i < s.vLen; i++) s.set(i, s.cfp(i, true, false, 1));
      const it = Math.floor(NOW / (10 + (255 - s.sx) * 2));
      if (it !== e.step) { e.aux0 = r16(s.vLen); e.step = it; }
      s.set(e.aux0, s.col[0]);
    },
    21: s => {
      const e = s.env;
      if (!s.o2) for (let i = 0; i < s.vLen; i++) s.set(i, s.cfp(i, true, false, 0));
      if (u32(NOW - e.aux0) > e.step) { if (r8((255 - s.ix) >> 4) === 0) s.set(r16(s.vLen), s.col[1]); e.step = NOW; e.aux0 = 255 - s.sx; }
    },
    22: s => {
      const e = s.env;
      if (!s.o2) for (let i = 0; i < s.vLen; i++) s.set(i, s.cfp(i, true, false, 0));
      if (u32(NOW - e.aux0) > e.step) {
        if (r8((255 - s.ix) >> 4) === 0) for (let i = 0, n = Math.max(1, Math.floor(s.vLen / 3)); i < n; i++) s.set(r16(s.vLen), s.col[1]);
        e.step = NOW; e.aux0 = 255 - s.sx;
      }
    },
    23: s => blink(s, s.col[0], s.col[1], true, true),
    28: s => chase(s, s.col[1], s.col[2] ? s.col[2] : s.col[0], s.col[0], true),
    34: s => {
      const e = s.env; let n = 4;
      const cols = [0xFF0000, 0xEEBB00, 0x00EE00, 0x0077CC, 0, 0, 0, 0, 0];
      if (s.ix > 160 || s.pal) {
        if (!s.pal) { n = 3; for (let k = 0; k < 3; k++) cols[k] = s.col[k]; }
        else { let fac = 80; if (s.pal === 52) { n = 5; fac = 61; } for (let k = 0; k < n; k++) cols[k] = s.cfp(k * fac, false, true, 255); }
      } else if (s.ix < 80) { cols[0] = 0xFF8040; cols[1] = 0xE5D241; cols[2] = 0x77FF77; cols[3] = 0x77F0F0; }
      for (let k = n; k < n * 2 - 1; k++) cols[k] = cols[k - n];
      const it = Math.floor(NOW / (50 + 8 * (255 - s.sx)));
      if (it !== e.step) { if (s.sx > 0) e.aux0++; if (e.aux0 >= n) e.aux0 = 0; e.step = it; }
      for (let i = 0; i < s.vLen; i += n) for (let j = 0; j < n; j++) s.set(i + j, cols[e.aux0 + j]);
    },
    37: s => running(s, s.col[0], s.col[1]),
    40: s => {
      const e = s.env, L = s.vLen; if (L <= 1) return FX[0](s);
      const speed = FT * amap(s.sx, 0, 255, 96, 2), pixels = Math.floor(L / speed);
      s.fadeOut(255 - s.ix);
      if (e.step > NOW) return;
      let index = e.aux1 + pixels;
      if (pixels === 0) { const frames = Math.floor(speed / L); if (e.step++ < frames) return; e.step = 0; index++; }
      if (index > L) {
        e.aux0 = e.aux0 ? 0 : 1; e.aux1 = 0;
        e.step = (e.aux0 || s.o2) ? NOW + s.c1 * 25 : 0;
      } else {
        for (let i = e.aux1; i < index; i++) {
          const j = e.aux0 ? i : L - 1 - i, c = s.cfp(j, true, false, 0);
          s.set(j, c); if (s.o1) s.set(L - 1 - j, s.col[2] ? s.col[2] : c);
        }
        e.aux1 = index & 0xFFFF;
      }
    },
    41: s => {
      const e = s.env, L = s.vLen; if (L <= 1) return FX[0](s);
      const counter = (NOW * ((s.sx >> 2) + 1)) & 0xFFFF, index = (counter * L) >>> 16;
      if (e.call === 0) e.aux0 = index;
      s.fadeOut(s.ix);
      s.set(index, s.cfp(index, true, false, 0));
      if (index > e.aux0) { for (let i = e.aux0; i < index; i++) s.set(i, s.cfp(i, true, false, 0)); }
      else if (index < e.aux0 && index < 10) { for (let i = 0; i < index; i++) s.set(i, s.cfp(i, true, false, 0)); }
      e.aux0 = index;
    },
    45: s => {
      const e = s.env, it = Math.floor(NOW / (40 + (255 - s.sx)));
      if (e.step === it) return;
      const c = s.col[0], r = R(c), g = G(c), b = B(c);
      let lum = s.pal === 0 ? Math.max(r, g, b) : 255;
      lum = Math.floor(lum / (Math.floor((256 - s.ix) / 16) + 1));
      for (let i = 0; i < s.vLen; i++) {
        const f = r8(lum);
        s.set(i, s.pal === 0 ? RGB(Math.max(r - f, 0), Math.max(g - f, 0), Math.max(b - f, 0)) : s.cfp(i, true, false, 0, 255 - f));
      }
      e.step = it;
    },
    46: s => gradientBase(s, false),
    47: s => gradientBase(s, true),
    52: s => runningBase(s, false, true),
    63: s => prideBase(s, true),
    64: s => {
      if (s.vLen <= 1) return FX[0](s);
      s.fadeToBlack(192 - Math.floor(3 * s.ix / 4));
      let hue = 0;
      for (let k = 0; k < 8; k++) {
        const index = beatsin88((16 + s.sx) * (k + 7), 0, s.vLen - 1), c = s.get(index);
        const a = s.pal === 0 ? hsvRainbow(hue << 8, 220, 255) : palLookup(s.palette, hue, 255, 1);
        s.set(index, RGB(Math.max(R(c), R(a)), Math.max(G(c), G(a)), Math.max(B(c), B(a))));
        hue = (hue + 32) & 255;
      }
    },
    66: s => {
      const e = s.env, L = s.vLen; if (L <= 1) return FX[0](s);
      const heat = s.data(L), it = NOW >>> 5, ign = Math.max(3, Math.floor(L / 10)) & 255;
      for (let i = 0; i < L; i++) {
        const cool = it !== e.step ? r8((Math.floor(((20 + Math.floor(s.sx / 3)) * 16) / L) + 2) & 255) : r8(4);
        const minT = i < ign ? Math.floor((ign - i) / 4) + 16 : 0, t = qsub8(heat[i], cool);
        heat[i] = t < minT ? minT : t;
      }
      if (it !== e.step) {
        for (let k = L - 1; k > 1; k--) heat[k] = Math.floor((heat[k - 1] + (heat[k - 2] << 1)) / 3);
        if (r8() <= s.ix) {
          const y = r8(ign), boost = Math.floor((17 + s.c3) * (ign - Math.floor(y / 2)) / ign);
          heat[y] = qadd8(heat[y], r8(96 + 2 * boost, 207 + boost));
        }
      }
      for (let j = 0; j < L; j++) s.set(j, palLookup(s.palette, Math.min(heat[j], 240), 255, 0));
      if (it !== e.step) e.step = it;
    },
    67: s => prideBase(s, false),
    68: s => {
      const stp = Math.floor(NOW / 20) & 0xFF, beat = beatsin8(s.sx, 64, 255);
      for (let i = 0; i < s.vLen; i++) s.set(i, s.cfp(stp + i * 2, false, false, 0, beat - stp + i * 10));
    },
    74: s => {
      const e = s.env, L = s.vLen, on = s.data(L);
      if (u32(NOW - e.step) < FT) return;
      e.step = NOW;
      const fu = GBRI > 28 ? 8 + (s.sx >> 2) : 68 - GBRI, fd = GBRI > 28 ? 8 + (s.sx >> 3) : 68 - GBRI;
      for (let i = 0; i < L; i++) {
        const cur = s.get(i);
        if (on[i]) {
          let col = add(cur, fade(cur, fu, true));
          if (R(col) === 255 || G(col) === 255 || B(col) === 255) on[i] = 0;
          if (col === cur) col = add(col, col);
          s.set(i, col);
        } else s.set(i, fade(cur, 255 - fd, false));
      }
      for (let j = 0; j <= Math.floor(L / 50); j++) {
        if (r8() <= s.ix) for (let t = 0; t < 5; t++) {
          const i = r16(L);
          if (s.get(i) === 0) { on[i] = 1; s.set(i, palLookup(s.palette, r8(), GINV[64], 0)); break; }
        }
      }
    },
    75: s => {
      const sp = Math.floor(s.sx / 10), w1 = beatsin8(sp + 2, -64, 64), w2 = beatsin8(sp + 1, -64, 64), w3 = beatsin8(sp + 2, 0, 80);
      for (let i = 0; i < s.vLen; i++) {
        const index = Math.floor(cos8(i * 15 + w1) / 2) + Math.floor(cubicwave8(i * 23 + w2) / 2);
        s.set(i, s.cfp(index, false, false, 0, index > w3 ? index - w3 : 0));
      }
    },
    76: s => {
      const e = s.env, L = s.vLen; if (L <= 1) return FX[0](s);
      const trail = s.data(L), smooth = s.o3, size = 1 + Math.floor(L / 20);
      let mstart;
      if (smooth) mstart = amap((e.step >>> 6) & 0xFF, 0, 255, 0, L - 1);
      else { const c = (NOW * ((s.sx >> 2) + 8)) % 4294967296; mstart = Math.floor(((c * L) % 4294967296) / 65536) & 0xFFFF; }
      const max = s.pal === 5 || !s.o1 ? 240 : 255;
      for (let i = 0; i < L; i++) {
        if (r8() <= 255 - s.ix) {
          let col;
          if (smooth) {
            if (trail[i] > 0) trail[i] = clamp(trail[i] + 4 - r8(24), 0, max);
            col = s.o1 ? s.cfp(i, true, false, 0, trail[i]) : s.cfp(trail[i], false, true, 255);
          } else {
            trail[i] = scale8(trail[i], 128 + r8(127));
            let index = trail[i], idx = 255, bri = s.pal === 35 || s.pal === 36 ? 255 : trail[i];
            if (!s.o1) { idx = 0; index = amap(i, 0, L, 0, max); bri = trail[i]; }
            col = s.cfp(index, false, false, idx, bri);
          }
          s.set(i, col);
        }
      }
      for (let j = 0; j < size; j++) {
        const index = (mstart + j) % L;
        if (smooth) { trail[index] = max; s.set(index, s.o1 ? s.cfp(index, true, false, 0, trail[index]) : s.cfp(trail[index], false, true, 255)); }
        else {
          let idx = 255, ii = trail[index] = max;
          if (!s.o1) { ii = amap(index, 0, L, 0, max); idx = 0; }
          s.set(index, s.cfp(ii, false, false, idx, 255));
        }
      }
      e.step = u32(e.step + s.sx + 1);
    },
    87: s => {
      const L = s.vLen;
      if (!s.o2) {
        const counter = s.sx !== 0 ? ((NOW * ((s.sx >> 3) + 1)) & 0xFFFF) >> 8 : 0;
        for (let i = 0; i < L; i++) {
          let ci = u32(Math.floor(i * 255 / L) - counter);
          if (s.sx === 0) ci = amap(ci, 0, 255, 0, 240);
          s.set(i, s.cfp(ci, false, true, 255));
        }
      }
      if (s.ix > r8()) s.set(r16(L), s.col[2] ? s.col[2] : 0xFFFFFF);
    },
    92: s => {
      const e = s.env; if (s.vLen <= 1) return FX[0](s);
      s.fadeOut(s.ix);
      const pos = beatsin16(Math.floor(s.sx / 10), 0, s.vLen - 1);
      if (e.call === 0) e.aux0 = pos;
      const c1 = s.cfp(pos, true, false, 0);
      s.set(pos, c1);
      if (e.aux0 !== pos) {
        if (e.aux0 < pos) for (let i = e.aux0; i < pos; i++) s.set(i, c1);
        else for (let i = e.aux0; i > pos; i--) s.set(i, c1);
        e.aux0 = pos;
      }
    },
    97: s => {
      const e = s.env;
      if (e.call === 0) e.aux0 = r8(0, 2);
      const p1 = beatsin8(6 + e.aux0, -64, 64), p2 = beatsin8(7 + e.aux0, -64, 64);
      for (let i = 0; i < s.vLen; i++) {
        const ci = Math.floor(cubicwave8((i * (2 + 3 * (s.sx >> 5)) + p1) & 0xFF) / 2) + Math.floor(cos8((i * (1 + 2 * (s.sx >> 5)) + p2) & 0xFF) / 2);
        s.set(i, s.cfp(ci, false, false, 0, qsub8(ci, beatsin8(7, 0, 128 - (s.ix >> 1)))));
      }
    },
    100: s => {
      const e = s.env, bpm = 40 + (s.sx >> 3), msPerBeat = Math.floor(60000 / bpm), second = Math.floor(msPerBeat / 3);
      const timer = u32(NOW - e.step);
      e.aux1 = Math.floor(e.aux1 * 2042 / (2048 + s.ix)) & 0xFFFF;
      if (timer > second && !e.aux0) { e.aux1 = 0xFFFF; e.aux0 = 1; }
      if (timer > msPerBeat) { e.aux1 = 0xFFFF; e.aux0 = 0; e.step = NOW; }
      for (let i = 0; i < s.vLen; i++) s.set(i, blend(s.cfp(i, true, false, 0), s.col[1], (255 - (e.aux1 >> 8)) & 255));
    },
    101: s => {
      const e = s.env, p1 = s.pal ? s.palette : PAC1, p2 = s.pal ? s.palette : PAC2, p3 = s.pal ? s.palette : PAC3;
      let a1 = e.aux0, a2 = e.aux1, a3 = e.step & 0xFFFF, a4 = (e.step >>> 16) & 0xFFFF;
      const dms = (FT >> 2) + ((FT * s.sx) >> 7);
      const d1 = Math.floor(dms * beatsin16(3, 179, 269) / 256), d2 = Math.floor(dms * beatsin16(4, 179, 269) / 256), d21 = Math.floor((d1 + d2) / 2);
      a1 = u32(a1 + d1 * beatsin88(1011, 10, 13)); a2 = u32(a2 - d21 * beatsin88(777, 8, 11));
      a3 = u32(a3 - d1 * beatsin88(501, 5, 7)); a4 = u32(a4 - d2 * beatsin88(257, 4, 6));
      e.aux0 = a1 & 0xFFFF; e.aux1 = a2 & 0xFFFF; e.step = u32(((a4 & 0xFFFF) << 16) | (a3 & 0xFFFF));
      const bth = beatsin8(9, 55, 65);
      let wave = beat8(7);
      const L1 = [beatsin16(3, 11 * 256, 14 * 256), beatsin8(10, 70, 130), (0 - beat16(301)) & 0xFFFF];
      const L2 = [beatsin16(4, 6 * 256, 9 * 256), beatsin8(17, 40, 80), beat16(401)];
      const L3 = [6 * 256, beatsin8(9, 10, 38), (0 - beat16(503)) & 0xFFFF];
      const L4 = [5 * 256, beatsin8(8, 10, 28), beat16(601)];
      for (let i = 0; i < s.vLen; i++) {
        let r = 2, g = 6, b = 10;
        for (const [p, st, Lx] of [[p1, a1, L1], [p2, a2, L2], [p3, a3, L3], [p3, a4, L4]]) {
          const c = pacLayer(s, i, p, st, Lx[0], Lx[1], Lx[2]);
          r = qadd8(r, R(c)); g = qadd8(g, G(c)); b = qadd8(b, B(c));
        }
        const th = scale8(sin8(wave), 20) + bth; wave += 7;
        const l = ((r + g + b) * 21846) >>> 16;
        if (l > th) { const ov = l - th, ov2 = qadd8(ov, ov); r = qadd8(r, ov); g = qadd8(g, ov2); b = qadd8(b, qadd8(ov2, ov2)); }
        s.set(i, RGB(r, g, b));
      }
    },
    108: s => {
      const e = s.env, ci = Math.floor(NOW / 32), freq = s.ix >> 2;
      e.step = u32(e.step + Math.floor(s.sx / 16));
      for (let i = 0; i < s.vLen; i++) s.set(i, blend(s.col[1], s.cfp(Math.floor(i * ci / 255), false, false, 0), cubicwave8((i * freq + e.step) & 255)));
    },
    110: s => {
      const L = s.vLen;
      const counter = s.sx !== 0 ? (((NOW * ((s.sx >> 2) + 1)) % 4294967296) >>> 8) : 0;
      let zones = (s.ix * Math.floor(L / 6)) >> 8;
      if (zones & 1) zones++; if (zones < 2) zones = 2;
      const zl = Math.floor(L / zones); if (zl < 1) return FX[0](s);
      zones = Math.floor((L + zl - 1) / zl) + 2;
      const offset = Math.trunc((L - zones * zl) / 2);
      for (let z = 0; z < zones; z++) {
        const pos = offset + z * zl;
        for (let i = 0; i < zl; i++) {
          const ci = u32(Math.floor(i * 255 / zl) - counter);
          let led = (z & 1) ? i : zl - 1 - i;
          if (s.rev) led = zl - 1 - led;
          s.set(pos + led, s.cfp(ci, false, true, 255));
        }
      }
    },
    115: s => {
      const pl = Math.min(s.vLen, 255), px = s.data(pl + 1, Uint32Array), bs = amap(s.ix, 0, 255, 10, 128);
      let shift = (NOW * ((s.sx >> 3) + 1)) >>> 8;
      for (let i = 0; i < pl; i++) { px[i] = blend(px[i], s.cfp(shift + quadwave8((i + 1) * 16), false, false, 255), bs); shift += 3; }
      let off = 0;
      for (let i = 0; i < s.vLen; i++) { s.set(i, px[off++]); if (off >= pl) off = 0; }
    }
  };
  // Copy Segment's colour adjust (adjust_color in colors.cpp): hue shift, saturation and value change
  function adjustColor(c, hueShift, satChange, valChange) {
    if (!c && valChange <= 0) return 0;
    let r = R(c) / 255, g = G(c) / 255, b = B(c) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    let h = 0; if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h / 6 + hueShift / 256) % 1;
    const sat = clamp((mx ? d / mx : 0) * 255 + satChange, 0, 255) / 255, val = clamp(mx * 255 + valChange, 0, 255) / 255;
    const f = k => { const kk = (k + h * 6) % 6; return val - val * sat * Math.max(0, Math.min(kk, 4 - kk, 1)); };
    return RGB(Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255));
  }
  // 77 Copy Segment (1D): copies segment c3, either from its own buffer or, with FullStack (o2), from the last rendered frame
  FX[77] = s => {
    const src = CUR && CUR.segs[s.c3];
    if (!src || src === s) { s.fadeToBlack(5); return; }
    if (!src.vLen) return;
    const last = CUR.last;
    for (let i = 0; i < s.vLen; i++) {
      const c = s.o2 ? (last && src.start + i < last.length ? last[src.start + i] : 0) : src.get(i);
      s.set(i, (s.ix || s.c1 || s.c2) ? adjustColor(c, s.ix, s.c1, s.c2) : c);
    }
  };
  // Bouncing Balls, Popcorn and Drip (FX.cpp mode_bouncing_balls, mode_popcorn, mode_drip), 1D: one strip per
  // segment. WLED keeps their state as float structs; here as Float64Array fields, rounded to float with fround where
  // WLED stores a float, and the integer fields (Drip's col, colIndex) truncated as their C types do.
  const f32 = Math.fround;
  // 91 Bouncing Balls: up to 16 balls dropped under gravity (Speed), each bounce lower; # of balls is Intensity.
  // Fields per ball: lastBounceTime, impactVelocity, height
  FX[91] = s => {
    const e = s.env, L = s.vLen; if (L <= 1) return FX[0](s);
    const MAX = 16, b = s.data(MAX * 3, Float64Array), hasCol2 = !!s.col[2];
    if (!s.o2) s.fill(hasCol2 ? 0 : s.col[1]);
    const numBalls = Math.floor((s.ix * (MAX - 1)) / 255) + 1, gravity = -9.81, time = NOW;
    if (e.call === 0) for (let i = 0; i < MAX; i++) b[i * 3] = time;
    for (let i = 0; i < numBalls; i++) {
      const k = i * 3;
      const since = Math.floor(u32(time - b[k]) / (Math.floor((255 - s.sx) / 64) + 1)), t = f32(since / 1000);
      b[k + 2] = f32((0.5 * gravity * t + b[k + 1]) * t);
      if (b[k + 2] <= 0) {
        b[k + 2] = 0;
        const damp = f32(0.9 - i / (numBalls * numBalls));
        b[k + 1] = f32(damp * b[k + 1]);
        b[k] = time;
        if (b[k + 1] < 0.015) b[k + 1] = f32(Math.sqrt(-2 * gravity) * r8(5, 11) / 10);
      } else if (b[k + 2] > 1) continue;   // out of bounds: not drawn
      let color = s.col[0];
      if (s.pal) color = s.wheel(i * Math.floor(256 / Math.max(numBalls, 8)));
      else if (hasCol2) color = s.col[i % 3];
      s.set(Math.round(b[k + 2] * (L - 1)), color);
    }
  };
  // 95 Popcorn: kernels pop up from the start of the segment (to half its length or more) and fall back under gravity
  // (Speed); how many is Intensity, up to 21. Fields per kernel: pos, vel, colIndex
  FX[95] = s => {
    const L = s.vLen; if (L <= 1) return FX[0](s);
    const MAX = 21, k = s.data(MAX * 3, Float64Array), hasCol2 = !!s.col[2];
    if (!s.o2) s.fill(hasCol2 ? 0 : s.col[1]);
    const gravity = f32(f32(-0.0001 - s.sx / 200000) * L);
    const numPopcorn = Math.floor(s.ix * MAX / 255) || 1;
    for (let i = 0; i < numPopcorn; i++) {
      const p = i * 3;
      if (k[p] >= 0) { k[p] = f32(k[p] + k[p + 1]); k[p + 1] = f32(k[p + 1] + gravity); }
      else if (r8() < 2) {   // POP!
        k[p] = f32(0.01);
        const peak = ((128 + r8(128)) * (L - 1)) >> 8;
        k[p + 1] = f32(Math.sqrt(-2 * gravity * peak));
        if (s.pal) k[p + 2] = r8();
        else { let c = r8(0, 3); if (!s.col[2] || !s.col[c]) c = 0; k[p + 2] = c; }
      }
      if (k[p] >= 0) {
        let col = s.wheel(k[p + 2]);
        if (!s.pal && k[p + 2] < 3) col = s.col[k[p + 2]];
        const at = Math.floor(k[p]);
        if (at < L) s.set(at, col);
      }
    }
  };
  // 96 Drip: drops swell at the end of the segment, fall to its start under gravity (Speed), bounce once and splash;
  // # of drips is Intensity (1 to 4). Fields per drop: pos, vel, col (uint16), colIndex (state: 0 init, 1 forming,
  // 2 falling, 5 bouncing)
  FX[96] = s => {
    const L = s.vLen; if (L <= 1) return FX[0](s);
    const MAX = 4, d = s.data(MAX * 4, Float64Array), c0 = s.col[0], SOURCE = 12;
    if (!s.o2) s.fill(s.col[1]);
    const numDrops = 1 + (s.ix >> 6);
    const gravity = f32(f32(-0.0005 - s.sx / 50000) * Math.max(1, L - 1));
    for (let j = 0; j < numDrops; j++) {
      const p = j * 4;
      if (d[p + 3] === 0) { d[p] = L - 1; d[p + 1] = 0; d[p + 2] = SOURCE; d[p + 3] = 1; }
      s.set(L - 1, blend(0, c0, SOURCE));   // the water source
      if (d[p + 3] === 1) {
        if (d[p + 2] > 255) d[p + 2] = 255;
        s.set(Math.floor(d[p]) & 0xFFFF, blend(0, c0, d[p + 2] & 255));
        d[p + 2] = (d[p + 2] + amap(s.sx, 0, 255, 1, 6)) & 0xFFFF;   // swelling
        if (r8() < Math.floor(d[p + 2] / 10)) { d[p + 3] = 2; d[p + 2] = 255; }   // it drops
      }
      if (d[p + 3] > 1) {
        if (d[p] > 0) {   // falling until the start of the segment
          d[p] = f32(d[p] + d[p + 1]);
          if (d[p] < 0) d[p] = 0;
          d[p + 1] = f32(d[p + 1] + gravity);
          for (let i = 1; i < 7 - d[p + 3]; i++) {   // a short fading streak behind it (not while bouncing)
            const at = Math.min(Math.max(Math.floor(d[p]) + i, 0), L - 1);
            s.set(at, blend(0, c0, Math.floor(d[p + 2] / i) & 255));
          }
          if (d[p + 3] > 2) s.set(0, blend(c0, 0, d[p + 2] & 255));   // bouncing: some water on the floor
        } else if (d[p + 3] > 2) { d[p + 3] = 0; d[p + 2] = SOURCE; }   // second landing: form a new drop
        else {
          if (d[p + 3] === 2) { d[p + 1] = f32(-d[p + 1] / 4); d[p] = f32(d[p] + d[p + 1]); }   // bounce, damped
          d[p + 2] = SOURCE * 2; d[p + 3] = 5;
        }
      }
    }
  };
  const SUPPORTED = new Set(Object.keys(FX).map(Number));
  const fallback = s => { for (let i = 0; i < s.vLen; i++) s.set(i, s.cfp(i, true, false, 0)); };

  // ---- JSON state (json.cpp deserializeState / deserializeSegment, simplified) ----
  function parseCol(v, prev) {
    if (Array.isArray(v)) return v.length ? RGB(v[0] | 0, v[1] | 0, v[2] | 0) : prev;
    if (typeof v === 'string') {
      if (v === 'r') return hsvRainbow(rnd(65536), 255, 255);
      const h = v.replace('#', '');
      return /^[0-9a-f]{6}/i.test(h) ? parseInt(h.slice(0, 6), 16) : prev;
    }
    if (v && typeof v === 'object') return RGB(v.r ?? R(prev), v.g ?? G(prev), v.b ?? B(prev));
    if (typeof v === 'number' && v > 0) { // colour temperature in kelvin, rough
      const t = clamp(v, 1900, 10091) / 100;
      const r = t <= 66 ? 255 : clamp(329.7 * Math.pow(t - 60, -0.1332), 0, 255);
      const g = t <= 66 ? clamp(99.47 * Math.log(t) - 161.1, 0, 255) : clamp(288.1 * Math.pow(t - 60, -0.0755), 0, 255);
      const b = t >= 66 ? 255 : t <= 19 ? 0 : clamp(138.5 * Math.log(t - 10) - 305, 0, 255);
      return RGB(r, g, b);
    }
    if (v === 0) return 0;
    return prev;
  }
  const bool = (v, d) => (v === undefined ? d : v === 't' ? !d : !!v);

  /* ---- types of the controller-shaped interface (WLED's JSON API), checked by npm test through tsconfig.json ---- */
  /** @typedef {[number, number, number]} WledRgb */
  /**
   * One entry of "seg" in GET /json/state.
   * @typedef {{ id: number, start: number, stop: number, len: number, grp: number, spc: number, of: number,
   *   on: boolean, frz: boolean, bri: number, col: WledRgb[], fx: number, sx: number, ix: number, pal: number,
   *   c1: number, c2: number, c3: number, rev: boolean, mi: boolean, o1: boolean, o2: boolean, o3: boolean,
   *   n?: string }} WledSegment
   */
  /** GET /json/state (the parts simulated). @typedef {{ on: boolean, bri: number, ledmap: number, seg: WledSegment[] }} WledState */
  /**
   * POST /json/state or a preset, with fields as WLED accepts them ("on": "t" toggles, colours as [r,g,b] or hex
   * strings, "stop": 0 deletes a segment, an object instead of an array applies to every segment).
   * @typedef {{ [key: string]: any, on?: boolean | 't', bri?: number, ledmap?: number,
   *   seg?: Record<string, any>[] | Record<string, any> }} WledStateIn
   */
  /**
   * Like /json/info (with its maps list), /json/eff and /json/pal, plus which effects are ported.
   * @typedef {{ ver: string, leds: { count: number }, effects: string[], palettes: string[], ported: number[],
   *   defaultPalette: number[], fxdata: string[], palx: (number | string)[][][], maps: { id: number, n?: string }[] }} WledInfo
   */

  class Sim {
    constructor() { this.n = 0; this.segs = []; this.on = true; this.bri = 128; this.now = 0; this.acc = 0; this.seed();
      // ledmaps: the installed map files by number, the number last asked for, and the one loaded (WLED's currentLedmap)
      this.maps = new Map(); this.mapAsked = 0; this.ledmap = 0; this.map = null; }
    // random effects and the random palette replay exactly for the same seed; no argument picks a fresh one
    seed(n = Math.floor(Math.random() * 4294967296)) { this.rand = mulberry32(n >>> 0); }
    resize(n) { this.n = n; if (!this.segs.length) { const s = new Seg(); s.stop = n; this.segs.push(s); } this.segs.forEach(s => { s.geom(n); }); }
    applySeg(el, it, fromPreset) {
      let id = el.id !== undefined ? el.id | 0 : it;
      if (id >= 32) return;
      let s = this.segs[id];
      const stop = el.stop !== undefined ? el.stop | 0 : -1;
      if (!s) {
        if (stop <= 0 && el.len === undefined) return;
        s = new Seg(); s.stop = this.n; if (fromPreset) s.col[0] = 0xFFA000; this.segs.push(s);
      }
      const prevGeom = [s.start, s.stop, s.grp, s.spc, s.mi].join();
      const start = el.start !== undefined ? el.start | 0 : s.start;
      let st = stop;
      if (st < 0) st = el.len > 0 ? start + (el.len | 0) : s.stop;
      if (el.rpt && st > 0) {
        const len = st - start; let a = start, rev = !!el.rev;
        for (let k = id; k < 32 && a < this.n; k++) {
          this.applySeg(Object.assign({}, el, { id: k, start: a, stop: a + len, rev, rpt: false }), k, fromPreset);
          a += len; rev = !rev;
        }
        return;
      }
      if (stop === 0) { s._del = true; return; }   // WLED marks deleted segments and purges them after the whole update
      s.start = start; s.stop = st;
      if (el.grp !== undefined) s.grp = Math.max(1, el.grp | 0);
      if (el.spc !== undefined) s.spc = Math.max(0, el.spc | 0);
      s.rev = bool(el.rev, s.rev); s.mi = bool(el.mi, s.mi);
      const len = st > start ? st - start : 1;
      if (el.of !== undefined) { let o = Math.abs(el.of | 0); if (o > len - 1) o %= len; if (el.of < 0) o = len - o; s.of = o; }
      if (st > start && s.of > len - 1) s.of = len - 1;
      if (el.n !== undefined) s.n = String(el.n);
      if (el.bri !== undefined) { const b = clamp(el.bri | 0, 0, 255); if (b > 0) s.bri = b; s.on = b > 0; }
      s.on = bool(el.on, s.on); s.frz = bool(el.frz, s.frz);
      if (Array.isArray(el.col)) for (let k = 0; k < 3; k++) if (el.col[k] !== undefined && el.col[k] !== null) s.col[k] = parseCol(el.col[k], s.col[k]);
      if (typeof el.fx === 'number' && el.fx !== s.fx) { s.fx = el.fx | 0; s.reset(); }
      for (const k of ['sx', 'ix', 'c1', 'c2']) if (typeof el[k] === 'number') s[k] = clamp(el[k] | 0, 0, 255);
      if (typeof el.c3 === 'number') s.c3 = clamp(el.c3 | 0, 0, 31);
      if (typeof el.pal === 'number') s.pal = clamp(el.pal | 0, 0, 255);
      for (const k of ['o1', 'o2', 'o3']) s[k] = bool(el[k], s[k]);
      s.geom(this.n);
      if (prevGeom !== [s.start, s.stop, s.grp, s.spc, s.mi].join()) s.reset();
      // reload the palette only when something it depends on changed, so e.g. a speed change keeps a random palette
      const palKey = [s.fx, s.pal, ...s.col].join();
      if (!s.palette || palKey !== s.palKey) { s.palette = loadPalette(s); s.palKey = palKey; }
    }
    apply(st, fromPreset = true) {
      if (!st || typeof st !== 'object') return;
      RAND = this.rand;
      if (st.bri !== undefined) this.bri = clamp(st.bri | 0, 0, 255);
      if (typeof st.ledmap === 'number') this.loadMap(st.ledmap | 0);   // WLED keeps the loaded map until a preset changes it
      this.on = bool(st.on, this.on);
      const sv = st.seg;
      if (Array.isArray(sv)) sv.forEach((el, i) => el && typeof el === 'object' && this.applySeg(el, i, fromPreset));
      else if (sv && typeof sv === 'object') {
        if (sv.id === undefined) this.segs.forEach((_, i) => this.applySeg(Object.assign({}, sv, { id: i }), i, fromPreset));
        else this.applySeg(sv, 0, fromPreset);
      }
      this.segs = this.segs.filter(s => !s._del);
    }
    step(ms) {
      this.acc += ms; let k = 0;
      while (this.acc >= FT && k < 12) { this.acc -= FT; this.now += FT; this.frame(); k++; }
      if (k === 12) this.acc = 0;
    }
    frame() {
      NOW = this.now; GBRI = this.bri; CUR = this; RAND = this.rand;
      for (const s of this.segs) {
        if (!s.vLen || s.frz) continue;
        (FX[s.fx] || fallback)(s);
        s.env.call++;
      }
    }
    // WS2812FX::deserializeMap: a number with no map file means no mapping, and the state reports ledmap 0
    loadMap(k) {
      this.mapAsked = k;
      const m = this.maps.get(k);
      this.ledmap = m ? k : 0; this.map = m ? m.map : null;
    }
    // compose segment buffers into the logical strip (WS2812FX::blendSegment, 1D path, "top" blend mode), then
    // send it out through the ledmap like WS2812FX::show: logical LED i lights physical LED map[i]
    /** @param {Uint32Array} out one entry per LED, physical order @returns {Uint32Array} out, filled */
    render(out) {
      if (!this.lbuf || this.lbuf.length !== out.length) this.lbuf = new Uint32Array(out.length);
      const px = this.lbuf;
      this.last = px;   // Copy Segment's FullStack mode reads the last frame, in logical order like WLED's _pixels
      px.fill(0);
      for (const s of this.segs) {
        if (!s.vLen) continue;
        const o = s.on ? GINV[s.bri] : 0, n = s.vLen, len = s.len, grp = Math.max(1, s.grp), gl = s.gl;
        if (!o) continue;
        const put = (idx, c) => { if (idx >= 0 && idx < px.length) px[idx] = blend(px[idx], c, o); };
        for (let k = 0; k < n; k++) {
          const c = s.buf[k];
          let i = (s.rev ? n - 1 - k : k) * gl;
          const maxI = Math.min(i + grp, len);
          for (; i < maxI; i++) {
            if (s.mi) { let m = s.stop - i - 1 + s.of; if (m >= s.stop) m -= len; put(m, c); }
            let idx = s.start + i + s.of; if (idx >= s.stop) idx -= len;
            put(idx, c);
          }
        }
      }
      const map = this.map, n = out.length;
      if (!map) { out.set(px); return out; }
      out.fill(0);   // physical LEDs that no logical LED reaches (a -1 gap) stay dark
      for (let i = 0; i < n; i++) {
        const p = i < map.length ? map[i] : i;   // past the end of a short map: wiring order
        if (p >= 0 && p < n) out[p] = px[i];
      }
      return out;
    }
    // global brightness as a 0..1 scale for render()'s colours (WLED applies it with gamma in the LED driver)
    outputScale() { return this.on ? GINV[this.bri] / 255 : 0; }

    /* ---- controller-shaped interface: the app uses only these, plus render() and outputScale() above ----
       Their types are the Wled* typedefs above the class, checked by npm test through tsconfig.json.
       Shaped like WLED's JSON API, so a real controller or another engine could stand in for this one. */
    // same JSON as POST /json/state or a preset
    /** @param {WledStateIn} st */
    applyState(st) { this.apply(st); }
    // like GET /json/state: root fields, then active segments (stop > start) with colours as [r, g, b]
    /** @returns {WledState} */
    getState() {
      const rgb = c => [R(c), G(c), B(c)];
      const seg = [];
      this.segs.forEach((s, id) => {
        if (s.stop <= s.start) return;
        const o = { id, start: s.start, stop: s.stop, len: s.stop - s.start, grp: s.grp, spc: s.spc, of: s.of,
          on: s.on, frz: s.frz, bri: s.bri, col: s.col.map(rgb), fx: s.fx, sx: s.sx, ix: s.ix, pal: s.pal,
          c1: s.c1, c2: s.c2, c3: s.c3, rev: s.rev, mi: s.mi, o1: s.o1, o2: s.o2, o3: s.o3 };
        if (s.n) o.n = s.n;
        seg.push(o);
      });
      return { on: this.on, bri: this.bri, ledmap: this.ledmap, seg };
    }
    // advance the clock by ms; runs at most 12 frames per call, so a stalled browser tab doesn't freeze
    /** @param {number} ms */
    tick(ms) { this.step(ms); }
    // back to power-on state: one default segment over every LED, ledmap 0 (brightness and on/off are kept)
    reset() { this.segs = []; this.loadMap(0); this.resize(this.n); }
    // install (map = array) or delete (map = null) ledmap file n: ledmap.json is 0, ledmapN.json is N; entries are
    // physical LED numbers in logical order, -1 for a gap. Replacing the map in use applies it at once.
    /** @param {number} n @param {ArrayLike<number> | null} map @param {string} [name] */
    setLedmap(n, map, name) {
      if (map) this.maps.set(n, { map: Int32Array.from(map), name }); else this.maps.delete(n);
      if (n === this.mapAsked) this.loadMap(n);
    }
    // like /json/info (with its maps list), /json/eff and /json/pal, plus ported effects and default palettes
    /** @returns {WledInfo} */
    info() {
      const top = Math.max(...Object.keys(WFX_NAMES).map(Number));
      const ids = Array.from({ length: top + 1 }, (_, i) => i);
      return { ver: WLED_VER, leds: { count: this.n }, effects: ids.map(i => WFX_NAMES[i] || ''),
        palettes: WPAL_NAMES.slice(), ported: [...SUPPORTED].sort((a, b) => a - b), defaultPalette: ids.map(defaultPal), fxdata: ids.map(i => WFX_DATA[i] || ''),
        palx: PALX.map(p => p.map(st => st.slice())),
        maps: [...this.maps.keys()].sort((a, b) => a - b).map(id => (this.maps.get(id).name ? { id, n: this.maps.get(id).name } : { id })) };
    }
  }

  const fxName = id => WFX_NAMES[id] || `Effect ${id}`;
  const palName = id => (id >= 0 && id < WPAL_NAMES.length ? WPAL_NAMES[id] : `Custom palette ${255 - id}`);
  return { Sim, SUPPORTED, fxName, palName, R, G, B, defaultPal,
    _t: { sin16, sin8, blend, fade, hsvRainbow, palLookup, beat88, setNow: v => { NOW = v; } } };
})();

