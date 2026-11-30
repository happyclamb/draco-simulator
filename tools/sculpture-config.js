// Reads and checks src/sculpture.json, the sculpture as data. tools/build.js and tools/gen-controller-files.js refuse
// a config with problems, so a typo in a hand edit stops the build with a clear message instead of building
// something subtly wrong. Ranges match the page's Layout tab.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'src', 'sculpture.json');
const { checkSculpture, SECTION_NAMES } = require('./sculpture-check');

// the config the last npm run build accepted (written by tools/build.js; commit it with the rest)
const BASELINE = path.join(__dirname, 'last-build-config.json');
const { configFingerprint, configChanges } = new Function(
  fs.readFileSync(path.join(__dirname, '..', 'src', 'sculpture-json.js'), 'utf8') + '\nreturn { configFingerprint, configChanges };')();

/**
 * A config pasted from the Layout tab's "Copy config" carries "_from": the fingerprint of the config that page was
 * built with. It's accepted if that's the last accepted config (tools/last-build-config.json), or if it's the same "_from" as
 * that config's (the paste was already accepted and the file has been edited since). Otherwise the copy came from an
 * older or different page, and building would silently undo whatever changed since: refuse, listing the changes.
 * @returns {string | null} the reason to refuse, or null
 */
function stalePaste(cfg, baselineFile = BASELINE) {
  if (cfg._from === undefined || !fs.existsSync(baselineFile)) return null;
  const base = JSON.parse(fs.readFileSync(baselineFile, 'utf8'));
  if (cfg._from === configFingerprint(base) || (base._from !== undefined && cfg._from === base._from)) return null;
  const changes = configChanges(base, cfg);
  return `src/sculpture.json was copied from a page built from a different config ("_from": "${cfg._from}"; the last build ` +
    `used ${configFingerprint(base)}). Building would make these changes:\n  ` + (changes.length ? changes.join('\n  ') : '(none)') +
    '\nIf those are what you want, delete the "_from" line and build again. Otherwise open the current page ' +
    '(dist/draco-simulator.html after npm run build), redo the layout change there, and copy the config again.';
}

/** Reads src/sculpture.json; throws with every problem listed if it isn't usable or is a stale paste. */
function readConfig(file = FILE, baselineFile = BASELINE) {
  let cfg;
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`src/sculpture.json isn't valid JSON: ${e.message}`); }
  const problems = checkSculpture(cfg);
  if (problems.length) throw new Error('src/sculpture.json has problems:\n  ' + problems.join('\n  '));
  const stale = stalePaste(cfg, baselineFile);
  if (stale) throw new Error(stale);
  return cfg;
}

module.exports = { checkSculpture, readConfig, stalePaste, configFingerprint, SECTION_NAMES, FILE, BASELINE };
