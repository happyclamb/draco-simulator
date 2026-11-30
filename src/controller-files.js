/* ---------- controller files: the text of ledmap.json and ledmap1.json ----------
   Pure functions, used by the page's LedMap tab and by tools/gen-controller-files.js (npm run gen), so both
   produce the same files. */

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
