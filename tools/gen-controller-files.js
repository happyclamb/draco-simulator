#!/usr/bin/env node
// Writes the files the WLED controller needs, from the same code the page uses:
//   wled-files/ledmap.json      Body order (ledmap 0)
//   wled-files/ledmap1.json     Spiral (ledmap 1)
//   wled-files/ledmap2.json     Spine (ledmap 2)
//   wled-files/ledmap3.json     Hubs by height (ledmap 3)
//   wled-files/cfg-led.json     the LED settings in cfg.json the files rely on (outputs, limiter, boot preset)
//
//   node tools/gen-controller-files.js           write them (npm run gen; npm run build also runs this)
//   node tools/gen-controller-files.js --check   exit 1 if they aren't what src/ generates
//
// Uses src/sculpture.json, i.e. what the page shows on a first visit. To use a layout tried in the page's Layout tab,
// copy it into src/sculpture.json with the tab's "Copy config" button.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'wled-files');

const { readConfig } = require('./sculpture-config');   // checked: a bad hand edit stops here with a clear message

// load the model code with three.js from node_modules; buildModel makes meshes too, which work without WebGL.
// config defaults to src/sculpture.json; tests pass edited copies.
function loadModelCode(config = readConfig()) {
  const THREE = require('three');
  const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
  return new Function('THREE', 'SCULPTURE', read('core.js') + read('ledmaps.js') + read('controller-files.js') +
    '\nreturn { layout, buildModel, makeBodyMap, makeSpiralMap, makeSpineMap, makeHubHeightMap, ledmapJson, cfgLedJson };')(THREE, config);
}

// the sculpture model, built once: LED positions and wiring (no materials needed)
let cached = null;
function model() {
  if (!cached) { const c = loadModelCode(); cached = { c, M: c.buildModel(c.layout, {}) }; }
  return cached;
}

// the controller's LED outputs as the Wiring tab lists them: one per Octa output in use, in order
function outputs() {
  return model().M.outputs.map(o => ({ name: o.name, start: o.start, len: o.stop - o.start }));
}

function generate() {
  const { c, M } = model();
  const body = c.makeBodyMap(M), spiral = c.makeSpiralMap(M, readConfig().maps.spiralRingsPerStrip);
  return {
    'ledmap.json': c.ledmapJson(body, 'Body order'),
    'ledmap1.json': c.ledmapJson(spiral, 'Spiral'),
    'ledmap2.json': c.ledmapJson(c.makeSpineMap(M), 'Spine'),
    'ledmap3.json': c.ledmapJson(c.makeHubHeightMap(M), 'Hubs by height'),
    'cfg-led.json': c.cfgLedJson(M.outputs, ledSettings(), readConfig().controller)
  };
}

// the LED settings to enter in WLED (src/power.js recommendedLimits, as the Power tab shows them): per-output limiter,
// each output's LED current (ledma) and max current (maxpwr)
function ledSettings() {
  const P = new Function(fs.readFileSync(path.join(SRC, 'power.js'), 'utf8') + '\nreturn { recommendedLimits };')();
  const power = JSON.parse(JSON.stringify(readConfig().power, (k, v) => (k.startsWith('_') ? undefined : v)));
  return P.recommendedLimits(model().M.outputs.map(o => ({ name: o.name, start: o.start, stop: o.stop })), power);
}

// the model for a given config (for tests): LED positions, segments, outputs
function modelFor(config) { const c = loadModelCode(config); return { c, M: c.buildModel(c.layout, {}) }; }

module.exports = { generate, outputs, ledSettings, modelFor, readConfig, OUT };

if (require.main === module) {
  let files;
  try { files = generate(); } catch (e) { console.error(e.message); process.exit(1); }
  if (process.argv.includes('--check')) {
    const stale = Object.keys(files).filter(f => !fs.existsSync(path.join(OUT, f)) || fs.readFileSync(path.join(OUT, f), 'utf8') !== files[f]);
    if (stale.length) { console.error(`out of date in wled-files: ${stale.join(', ')} (run npm run gen)`); process.exit(1); }
    console.log('wled-files is up to date');
  } else {
    fs.mkdirSync(OUT, { recursive: true });
    for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(OUT, f), text);
    console.log(`wrote wled-files: ${Object.keys(files).join(', ')}`);
  }
}
