/* ---------- controller files: the text of ledmap.json, ledmap1.json and cfg-led.json, and a zip to download them in ----------
   Pure functions, used by the page (LedMap tab, Downloads menu) and by tools/gen-controller-files.js (npm run gen), so
   both produce the same files. */

/**
 * A ledmap file as WLED reads it: "n" names maps 1 and up in WLED's UI (map 0's name is ignored), "map" lists the
 * physical LED for each logical LED. Never add "width" or "height": WLED would then treat the strip as a 2D matrix.
 * @param {ArrayLike<number>} map @param {string} name @returns {string}
 */
function ledmapJson(map, name) {
  const lines = [];
  for (let i = 0; i < map.length; i += 24) lines.push('  ' + Array.prototype.slice.call(map, i, i + 24).join(','));
  return `{"n":${JSON.stringify(name)},"map":[\n${lines.join(',\n')}\n]}\n`;
}

// WLED's codes for the names in sculpture.json's controller section (WLED const.h: TYPE_WS2812_RGB, COL_ORDER_*)
const WLED_LED_TYPES = { WS281x: 22 };
const WLED_COLOUR_ORDERS = { GRB: 0, RGB: 1, BRG: 2, RBG: 3, BGR: 4, GBR: 5 };

/**
 * The LED settings the controller's files rely on, as cfg.json holds them: only the fields the repo owns, for a POST to
 * WLED's /json/cfg. WLED rebuilds every output from hw.led.ins, so push lays these over the board's own outputs (the
 * fields not here, like drv and freq, keep the board's values). hw.led.maxpwr 0 is WLED's per-output limiter; each
 * output's ledma and maxpwr come from recommendedLimits (src/power.js). def.ps (the boot preset) only once chosen.
 * Never hw.led.matrix: it would turn on 2D.
 * @param {{ start: number, stop: number }[]} outputs @param {{ outputs: { ledma: number, maxpwr: number }[] }} limits
 * @param {{ gpio: number[], ledType: string, colourOrder: string, bootPreset: number | null }} ctl
 * @returns {string}
 */
function cfgLedJson(outputs, limits, ctl) {
  const total = outputs.reduce((a, o) => a + o.stop - o.start, 0);
  const ins = outputs.map((o, j) => JSON.stringify({ start: o.start, len: o.stop - o.start, pin: [ctl.gpio[j]],
    type: WLED_LED_TYPES[ctl.ledType], order: WLED_COLOUR_ORDERS[ctl.colourOrder], rev: false, skip: 0,
    ledma: limits.outputs[j].ledma, maxpwr: limits.outputs[j].maxpwr }).replace(/,"/g, ', "').replace(/":/g, '": '));
  return `{
  "hw": { "led": {
    "total": ${total},
    "maxpwr": 0,
    "ins": [
      ${ins.join(',\n      ')}
    ]
  } }` +
    (ctl.bootPreset === null ? '' : `,
  "def": { "ps": ${ctl.bootPreset} }`) + '\n}\n';
}

/** CRC-32 (the one zip uses), for storeZip. @param {Uint8Array} bytes @returns {number} */
function crc32(bytes) {
  let c = ~0;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** UTF-8 bytes of a string (TextEncoder isn't in the type checker's ES-only lib). @param {string} s @returns {Uint8Array} */
function utf8(s) {
  const out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

/**
 * A .zip of text files, stored without compression (the files are small, and this keeps the page free of a zip
 * library). Names are ASCII; the UTF-8 flag is set anyway.
 * @param {{ name: string, text: string }[]} files @param {Date} [date] the files' modification time
 * @returns {Uint8Array}
 */
function storeZip(files, date = new Date()) {
  const parts = [], central = [];
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  let offset = 0;
  const header = (size, fill) => { const b = new Uint8Array(size), v = new DataView(b.buffer); fill(v); return b; };
  for (const f of files) {
    const name = utf8(f.name), data = utf8(f.text), crc = crc32(data);
    const common = v => {   // the fields local and central headers share, from "version needed" on
      v.setUint16(0, 20, true); v.setUint16(2, 0x0800, true); v.setUint16(4, 0, true);
      v.setUint16(6, time, true); v.setUint16(8, day, true); v.setUint32(10, crc, true);
      v.setUint32(14, data.length, true); v.setUint32(18, data.length, true); v.setUint16(22, name.length, true);
    };
    const local = header(30, v => { v.setUint32(0, 0x04034b50, true); common(new DataView(v.buffer, 4)); });
    central.push(header(46, v => {
      v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); common(new DataView(v.buffer, 6));
      v.setUint32(42, offset, true);
    }), name);
    parts.push(local, name, data);
    offset += local.length + name.length + data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = header(22, v => {
    v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true);
    v.setUint32(12, cdSize, true); v.setUint32(16, offset, true);
  });
  const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0; for (const b of all) { out.set(b, at); at += b.length; }
  return out;
}
