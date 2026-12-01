#!/usr/bin/env node
// Downloads the controller's files into controller/ and checks them against the repo (tools/check-controller.js).
//
//   npm run pull -- <address>            e.g. npm run pull -- 192.168.1.50   (or wled.local)
//   node tools/pull.js <address> [dir]   another folder than controller/
//
// cfg.json, presets.json and the four ledmaps (ledmap.json, ledmap1.json to ledmap3.json); a file the controller doesn't have is skipped. Never
// wsec.json (WLED's passwords). controller/cfg.json is gitignored: it holds the Wi-Fi name and network settings.
// Untested against the real controller so far (CLAUDE.md).
const fs = require('fs');
const path = require('path');
const { connect } = require('./wled-client');
const { checkController, DEFAULT_DIR, LEDMAP_FILES } = require('./check-controller');

const FILES = ['cfg.json', 'presets.json', ...LEDMAP_FILES];

/** @returns {Promise<{ got: string[], missing: string[], check: { checked: string[], problems: string[] } }>} */
async function pull({ address, dir = DEFAULT_DIR }) {
  const c = connect(address);
  const texts = {};
  for (const f of FILES) texts[f] = await c.read(f);   // all read before anything is written, so a failure leaves dir as it was
  fs.mkdirSync(dir, { recursive: true });
  const got = [], missing = [];
  for (const f of FILES) {
    if (texts[f] === null) { missing.push(f); continue; }
    fs.writeFileSync(path.join(dir, f), texts[f]);
    got.push(f);
  }
  return { got, missing, check: checkController(dir) };
}

module.exports = { pull, FILES };

if (require.main === module) {
  const [address, dirArg] = process.argv.slice(2);
  const dir = dirArg ? path.resolve(dirArg) : DEFAULT_DIR;
  pull({ address, dir }).then(({ got, missing, check }) => {
    console.log(`downloaded into ${path.relative(process.cwd(), dir) || '.'}: ${got.join(', ') || 'nothing'}`);
    if (missing.length) console.log(`not on the controller: ${missing.join(', ')}`);
    check.problems.forEach(p => console.error('  ' + p));
    if (check.problems.length) process.exit(1);
    console.log('all match the repo');
  }, e => { console.error(e.message); process.exit(1); });
}
