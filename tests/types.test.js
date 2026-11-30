// The engine's interface types (JSDoc in src/wled-engine.js) are checked by TypeScript, configured in tsconfig.json.
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');

const tsc = path.join(__dirname, '..', 'node_modules', 'typescript', 'bin', 'tsc');
test('the engine type-checks (tsconfig.json)', { skip: !fs.existsSync(tsc) && 'typescript not installed (npm install)' }, () => {
  try {
    execFileSync(process.execPath, [tsc, '-p', path.join(__dirname, '..', 'tsconfig.json')], { encoding: 'utf8' });
  } catch (e) {
    assert.fail('type errors:\n' + (e.stdout || e.message));
  }
});
