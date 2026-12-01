// Characterisation test for what the page shows: the colour of every physical LED, after the ledmap, for each
// sample preset. First recorded before the ledmap moved into the engine (ToDo item 3), which left it unchanged;
// it guards later restructuring (e.g. splitting the file) the same way. Uses a seeded page, so random effects replay.
// Presets that light each tube in one colour (Section colours, Drifting sections) can't show a ledmap mistake;
// the others can.
//
// Re-record after an intended change:  UPDATE_FRAMES=1 node --test tests/page-frames.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadPage } = require('./harness');

const FIXTURE = path.join(__dirname, 'fixtures', 'page-frames.json');
const CASES = [
  { preset: 'Full white' },
  { preset: 'Section colours' },
  { preset: 'Drifting sections' },
  { preset: 'Rainbow down the chain' },
  { preset: 'Spiral' },
  { preset: 'Fire tubes, flame-tip hubs' },
  { preset: 'Aurora colourwaves' },
  { preset: 'Rainbow down the chain', mapOff: true },   // no ledmap.json installed: wiring order
  { preset: 'Spiral', spiralLeg: 4 },                   // a different spiral map
  { preset: 'Spine flow' },                             // ledmap 2: Spine
  { preset: 'Rising hubs' },                            // ledmap 3: Hubs by height
  { preset: 'Rising hubs', mapOff: true }               // its map is on the controller whatever ledmap.json is
];
const label = c => c.preset + (c.mapOff ? ', no ledmap.json' : '') + (c.spiralLeg ? `, ${c.spiralLeg} rings per strip` : '');

function shot(c) {
  // started as recorded, on preset 4: the boot preset (the Tour) running first would use up the engine's seeded random
  // numbers differently, and this test is about what each preset draws, not what ran before it
  const p = loadPage({ seed: 1, controller: { bootPreset: null } });
  if (c.mapOff) { p.$('mapOn').checked = false; p.fire(p.$('mapOn'), 'change'); }
  if (c.spiralLeg) { p.$('spiralLeg').value = String(c.spiralLeg); p.fire(p.$('spiralLeg'), 'input'); }
  p.runPreset(c.preset);
  const out = {};
  for (const n of [1, 60]) {
    p.frames(n === 1 ? 0 : 59);
    out[n] = crypto.createHash('sha256').update(Buffer.from(new Float32Array(p.ledColours()).buffer)).digest('hex');
  }
  return out;
}

if (process.env.UPDATE_FRAMES) {
  const rec = {};
  for (const c of CASES) rec[label(c)] = shot(c);
  fs.mkdirSync(path.dirname(FIXTURE), { recursive: true });
  fs.writeFileSync(FIXTURE, JSON.stringify(rec, null, 1) + '\n');
}
const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));

for (const c of CASES) {
  test(`page shows the same LEDs: ${label(c)}`, () => {
    const want = fixture[label(c)], got = shot(c);
    assert.ok(want, 'recorded');
    for (const n of Object.keys(want)) assert.strictEqual(got[n], want[n], `${label(c)}, frame ${n}`);
  });
}
