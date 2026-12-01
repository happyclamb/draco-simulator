// The repo's presets (presets/presets.json, ToDo item 15): the presets the controller runs. The build puts them in the
// page, a first visit starts from them, a browser with its own is offered a newer repo copy, and check-controller
// compares the controller's presets with them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadPage, SRC } = require('./harness');
const { build, PRESETS, checkRepoPresets } = require('../tools/build');
const { checkController } = require('../tools/check-controller');

const KEY = 'sculpture-preview-presets-v1', TAKEN = 'sculpture-preview-presets-repo-v1';
const REPO = fs.readFileSync(PRESETS, 'utf8');
const SAMPLES = fs.readFileSync(path.join(__dirname, 'fixtures', 'sample-presets.json'), 'utf8');
const { samePreset, fmtPresets } = new Function(fs.readFileSync(path.join(SRC, 'preset-json.js'), 'utf8') + '\nreturn { samePreset, fmtPresets };')();
// a repo copy that isn't the samples: Spiral slower, and a preset of the owner's in slot 11
function ownRepo() {
  const d = JSON.parse(SAMPLES);
  d['5'].seg[0].sx = 40;
  d['11'] = { n: 'Owner white', ledmap: 0, on: true, bri: 60, seg: JSON.parse(JSON.stringify(d['1'].seg)) };
  return fmtPresets(d);
}
const offer = p => (p.$('psRepoOffer').hidden ? null : p.$('psRepoOffer').textContent);

test('the build puts presets/presets.json in the page, and a first visit starts from it', () => {
  assert.ok(build().includes(`const REPO_PRESETS = ${JSON.stringify(REPO)};`), 'the file, as it is');
  const p = loadPage({ repoPresets: REPO });
  assert.strictEqual(p.$('psText').value, REPO, 'the repo\'s presets, unchanged by "Update numbering"');
  assert.strictEqual(offer(p), null);
  assert.ok(p.w.localStorage.getItem(TAKEN), 'remembers which repo copy it took');
  const own = ownRepo(), q = loadPage({ repoPresets: own });
  assert.strictEqual(q.$('psText').value, own);
  assert.ok(q.presetButtons().some(b => b.firstChild.textContent === 'Owner white'));
});

test('the build stops on a presets/presets.json the page couldn\'t read', () => {
  assert.throws(() => checkRepoPresets('{ "1": { "n": "A", '), /presets\/presets.json: This isn’t valid JSON/);
  assert.throws(() => checkRepoPresets('{ "n": "One", "seg": [] }'), /must be a whole presets.json/);
  assert.strictEqual(checkRepoPresets(REPO), REPO);
});

test('with no repo presets, a first visit starts from the samples, and Revert goes back to them', () => {
  const p = loadPage();
  assert.strictEqual(p.$('psText').value, SAMPLES);
  const d = JSON.parse(SAMPLES); d['5'].seg[0].sx = 40;
  p.$('psText').value = fmtPresets(d); p.fire(p.$('psText'), 'input');
  p.w.confirm = () => true;
  p.$('psRevert').click();
  assert.strictEqual(p.$('psText').value, SAMPLES);
  assert.match(p.$('psStatus').textContent, /Reverted to the built-in sample presets/);
});

test('a browser with its own presets keeps them, and is offered a repo copy that differs', () => {
  const own = ownRepo();
  // the same presets as the repo's, saved before the browser knew about the repo: nothing to offer
  let p = loadPage({ repoPresets: own, storage: { [KEY]: own } });
  assert.strictEqual(offer(p), null);
  assert.ok(p.w.localStorage.getItem(TAKEN), 'the same: taken quietly');
  // the browser has the samples; the repo has Spiral slower and Owner white
  p = loadPage({ repoPresets: own, storage: { [KEY]: SAMPLES } });
  assert.strictEqual(p.$('psText').value, SAMPLES, 'kept until asked');
  assert.match(offer(p), /2 differ from this browser’s \(Spiral, Owner white\)/);
  // Keep mine: no offer again for this repo copy
  p.$('psRepoKeep').click();
  assert.strictEqual(offer(p), null);
  const taken = p.w.localStorage.getItem(TAKEN);
  p = loadPage({ repoPresets: own, storage: { [KEY]: SAMPLES, [TAKEN]: taken } });
  assert.strictEqual(offer(p), null, 'kept: not offered again');
  // ...until the repo's copy changes again
  const newer = JSON.parse(own); newer['11'].bri = 80;
  p = loadPage({ repoPresets: fmtPresets(newer), storage: { [KEY]: SAMPLES, [TAKEN]: taken } });
  assert.match(offer(p), /2 differ from this browser’s \(Spiral, Owner white\)/);
  // a browser that already has the older repo copy: only the one changed preset
  const q = loadPage({ repoPresets: fmtPresets(newer), storage: { [KEY]: own, [TAKEN]: taken } });
  assert.match(offer(q), /1 differs from this browser’s \(Owner white\)/);
  // Use the repo's
  p.$('psRepoUse').click();
  assert.strictEqual(p.$('psText').value, fmtPresets(newer));
  assert.strictEqual(JSON.parse(p.w.localStorage.getItem(KEY))['11'].bri, 80, 'saved in this browser');
  assert.strictEqual(offer(p), null);
});

test('presets that only differ in an older numbering aren\'t offered as a change', () => {
  const old = JSON.parse(SAMPLES);
  old['8'].seg.forEach(e => { if ('start' in e) { e.start += 5; e.stop += 5; } });   // saved under an older wiring
  const p = loadPage({ repoPresets: SAMPLES, storage: { [KEY]: fmtPresets(old) } });
  assert.strictEqual(offer(p), null);
});

test('Revert puts the repo\'s presets back, asking first only when it would throw away changes', () => {
  const own = ownRepo(), p = loadPage({ repoPresets: own, storage: { [KEY]: SAMPLES, [TAKEN]: 'old' } });
  p.$('psRepoKeep').click();
  let asked = 0;
  p.w.confirm = () => { asked++; return false; };
  p.$('psRevert').click();
  assert.strictEqual(asked, 1, 'asked: the box differs from the repo\'s');
  assert.strictEqual(p.$('psText').value, SAMPLES, 'said no: nothing changed');
  p.w.confirm = () => { asked++; return true; };
  p.$('psRevert').click();
  assert.strictEqual(p.$('psText').value, own);
  assert.strictEqual(p.w.localStorage.getItem(KEY), own, 'saved in this browser');
  assert.match(p.$('psStatus').textContent, /Reverted to the repo’s presets/);
  p.$('psRevert').click();
  assert.strictEqual(asked, 2, 'already the repo\'s: nothing to lose, so not asked');
});

test('the Presets tab has one preset button, Revert: presets come in by pasting into the box', () => {
  const p = loadPage();
  const pane = p.doc.querySelector('[data-pane="presets"]');
  const buttons = [...pane.querySelectorAll('.btns button')].filter(b => !b.closest('#psRepoOfferBtns')).map(b => b.id);
  assert.deepStrictEqual(buttons, ['briSave', 'psRevert'], 'the brightness one, and Revert');
  assert.strictEqual(p.$('psRevert').textContent, 'Revert');
  for (const id of ['psFix', 'psSample', 'psRepo', 'psSplit', 'psBlank']) assert.strictEqual(p.$(id), null, id);
});

test('after a layout change the presets follow the new numbering by themselves', async () => {
  const p = loadPage();
  const head = () => JSON.parse(p.$('psText').value)['2'].seg.find(e => e.n === 'Body 1').start;   // Section colours
  const before = head();
  const len = p.doc.querySelector('#secTable tbody tr input');                                   // the Head's length
  len.value = String(+len.value + 10); p.fire(len, 'input');
  await new Promise(r => setTimeout(r, 300)); p.frames(2);   // the Layout tab rebuilds after a short delay
  assert.ok(head() > before, `Body 1 starts later once the Head is longer (${before} → ${head()})`);
  assert.doesNotMatch(p.$('nowNote').textContent, /doesn’t match the current wiring/);
});

test('samePreset ignores what WLED changes when it saves a preset, not what the owner changed', () => {
  const s = JSON.parse(SAMPLES)['5'];
  const resaved = JSON.parse(JSON.stringify(s));
  delete resaved.ledmap; resaved.mainseg = 0;
  resaved.seg.forEach(e => { if ('start' in e) Object.assign(e, { lc: 1, sel: false, frz: false, cct: 127 }); });
  assert.ok(samePreset(s, resaved), 'WLED\'s re-save');
  const moved = JSON.parse(JSON.stringify(s)); moved.seg[0].stop -= 3;
  assert.ok(!samePreset(s, moved), 'a moved segment');
  const slower = JSON.parse(JSON.stringify(s)); slower.seg[0].sx = 40;
  assert.ok(!samePreset(s, slower), 'a changed effect setting');
});

test('check-controller lists the controller\'s presets that differ from the repo\'s, or are only on one side', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'draco-presets-'));
  try {
    const repoFile = path.join(dir, 'repo-presets.json');
    fs.writeFileSync(repoFile, SAMPLES);
    const board = JSON.parse(SAMPLES);
    delete board['7'].ledmap; board['7'].mainseg = 0;                              // re-saved in WLED, unchanged
    board['5'].seg[0].sx = 40;                                                     // Spiral changed in WLED
    board['11'] = { n: 'Made in WLED', ledmap: 0, seg: [{ id: 0, start: 0, stop: 10 }] };
    delete board['2'];                                                             // deleted on the controller
    fs.writeFileSync(path.join(dir, 'presets.json'), JSON.stringify(board));
    const ctl = { gpio: [1, 2, 3, 4, 5, 12, 13, 14], gpioConfirmed: false, ledType: 'WS281x', colourOrder: 'GRB', bootPreset: null };
    const p = checkController(dir, ctl, repoFile).problems.filter(x => x.startsWith('presets.json'));
    assert.deepStrictEqual(p, [
      'presets.json: preset 7 (Aurora colourwaves) doesn\'t set "ledmap"',   // a separate check, reported first
      'presets.json: preset 2 (Section colours) from presets/presets.json isn\'t on the controller',
      'presets.json: preset 5 (Spiral) differs from presets/presets.json',
      'presets.json: preset 11 (Made in WLED) is only on the controller, not in presets/presets.json (a push would remove it)'
    ], 'the re-saved Aurora matches apart from its missing "ledmap"');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the Downloads menu says whether the presets match the repo\'s presets/presets.json', async () => {
  const note = p => { if (p.$('dlMenu').hidden) p.$('dlOpen').click(); return p.$('dlNote').textContent; };
  // the same as the repo's
  const p = loadPage({ repoPresets: SAMPLES });
  assert.match(note(p), /The ledmaps match the repo’s wled-files\/\. The presets match the repo’s presets\/presets\.json\.$/);
  // edited here: named, with what to do; and the note follows the edit
  const d = JSON.parse(SAMPLES); d['5'].seg[0].sx = 40;
  p.$('psText').value = fmtPresets(d); p.fire(p.$('psText'), 'input');
  await new Promise(r => setTimeout(r, 450));
  assert.match(note(p), /The presets differ from the repo’s presets\/presets\.json \(Spiral\): save them there first/);
  // no repo copy at all
  assert.match(note(loadPage()), /The repo has no presets\/presets\.json yet: save this presets\.json there to keep it\./);
  // presets that can't be downloaded: nothing said about them
  for (const text of ['{ not json', '']) {   // a JSON error, or an empty box
    p.$('psText').value = text; p.fire(p.$('psText'), 'input');
    await new Promise(r => setTimeout(r, 450));
    assert.doesNotMatch(note(p), /presets\/presets\.json/, JSON.stringify(text));
  }
});
