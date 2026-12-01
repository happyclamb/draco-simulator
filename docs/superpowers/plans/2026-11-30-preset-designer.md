# Preset Designer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Design mode in the page for building and editing single WLED presets on the live model, saved into the Presets JSON box (ToDo item 18).

**Architecture:** WLED's per-effect metadata strings are extracted into `src/wled-data.js` and exposed through the engine's `info()` (as WLED's `/json/fxdata`). Two new pure modules hold the logic: `src/fx-meta.js` parses metadata into the controls an effect uses, and `src/preset-design.js` edits a preset object (segments by named part, kept-as-is segments, saving into the presets document and the Tour). A new app section `src/app/design.js` is the UI: a header toggle swaps the tabs for the designer, the draft drives the live model and lives in `localStorage`.

**Tech Stack:** Plain browser JavaScript inlined by `tools/build.js`; Python extractor `tools/extract-wled-data.py`; tests with `node --test` and jsdom (`tests/harness.js`, `loadPage`).

**Spec:** `docs/superpowers/specs/2026-11-30-preset-designer-design.md`

## Global Constraints

- The owner does all git work: no `git add`, `commit`, `branch` or `push` steps. Each task ends with `npm run build` and `npm test` green.
- Never edit `src/wled-data.js` by hand: change `tools/extract-wled-data.py`, run `--write`, then `--check` must print "matches WLED".
- App files use the engine only through `applyState`, `getState`, `tick`, `render`, `outputScale`, `reset`, `resize`, `info`, `setLedmap`, `seed` (`tests/engine-api.test.js`).
- Effect and palette ids are looked up by name (`fxId`, `palId` in `src/app/presets.js`); no numeric ids in new code.
- New pure files go in `SCRIPTS` in `tools/build.js` and in `tsconfig.json`'s `files`; new app files go in `APP`.
- Segments are only ever named parts; designer-written segments carry `n`, `start`, `stop`, `grp` from the part.
- Presets keep their slot numbers; the boot preset is `controller.bootPreset` (8, the Tour).
- New storage key: `sculpture-preview-design-v1`. Existing keys unchanged.
- Every preset written sets `"ledmap"`.
- Effect descriptions are written for this project, never copied from WLED's documentation.
- Prove each new test once: break the code it guards, see it fail, restore (edit with a script that checks the match count).
- Copy fixed by the spec (exact strings): "Design", "Config", "Reset", "Design (unsaved)", "Unsaved design restored",
  "kept as is", "switched off", "copies segment N", "effect not in the designer", "not a part name", "no name",
  "The designer leaves this segment exactly as it is. Edit it in the Presets tab's JSON box.",
  "Also kept: grouping N", "Saved in this browser's presets. To make it the controller's: Downloads → presets.json into `presets/` in the repo, then `npm run push`."

## Review Focus

1. A preset whose segments have no `id` fields (pasted from elsewhere): positions are then array indexes; the designer must treat index as id and never reorder. Test in Task 4.
2. Opening a preset whose `seg` is a single object, not an array (WLED allows it): the designer must still list it. Test in Task 4.
3. The draft in storage is corrupt JSON or names a slot that no longer exists: design mode opens on New without throwing. Test in Task 7.
4. Save as new when slots 1–250 are all used: refuse with a message, change nothing. Test in Task 4.
5. A segment whose name is a part of the other ledmap (e.g. `Head` in a Spiral preset): shown kept as is with reason "not a part name", not silently re-ranged. Test in Task 4.

---

### Task 1: Effect metadata from WLED, parsed

**Files:**
- Modify: `tools/extract-wled-data.py` (emit `WFX_DATA`, extend `BLOCK` regex to end at it)
- Modify: `src/wled-data.js` (regenerated with `--write`)
- Modify: `src/wled-engine.js` (`info()` gains `fxdata`; `WledInfo` typedef)
- Create: `src/fx-meta.js`
- Modify: `tools/build.js` (`SCRIPTS` gains `'fx-meta.js'` after `'wled-engine.js'`), `tsconfig.json`
- Test: `tests/fx-meta.test.js`

**Interfaces:**
- Produces: `const WFX_DATA` — `{ [id: string]: string }`, the text after `@` in each effect's `_data_FX_MODE_…` string (`''` when there's no `@`), same ids as `WFX_NAMES`.
- Produces: `sim.info().fxdata: string[]` indexed by effect id, like WLED's `/json/fxdata` (`''` for gaps).
- Produces: `fxMeta(data: string) => FxMeta` in `src/fx-meta.js`:
  `FxMeta = { sliders: { key: 'sx'|'ix'|'c1'|'c2'|'c3', label: string }[], checks: { key: 'o1'|'o2'|'o3', label: string }[], colours: (string|null)[] /* length 3, null = hidden */, palette: boolean, defaults: { [k: string]: number } }`
  and `fxDefaults(meta: FxMeta) => { sx, ix, c1, c2, c3, o1, o2, o3, pal? }`.

- [ ] **Step 1: Write the failing tests** in `tests/fx-meta.test.js` (load `fx-meta.js` with the `new Function` pattern used in `tests/downloads.test.js`; engine through `loadEngine()`):

```js
test('fxdata is WLED\'s metadata, as /json/fxdata', () => {
  const W = loadEngine(), info = new W.Sim().info();
  assert.strictEqual(info.fxdata[info.effects.indexOf('Fire 2012')], 'Cooling,Spark rate,,2D Blur,Boost;;!;1;pal=35,sx=64,ix=160,m12=1,c2=128');
  assert.strictEqual(info.fxdata[0], '');   // Solid has no '@'
});
test('fxMeta: labels, hidden controls, colours, palette, defaults', () => {
  const f = fxMeta('Cooling,Spark rate,,2D Blur,Boost;;!;1;pal=35,sx=64,ix=160,m12=1,c2=128');
  assert.deepStrictEqual(f.sliders, [{ key: 'sx', label: 'Cooling' }, { key: 'ix', label: 'Spark rate' }, { key: 'c3', label: 'Boost' }]);
  assert.deepStrictEqual(f.colours, [null, null, null]);
  assert.strictEqual(f.palette, true);
  assert.deepStrictEqual(fxDefaults(f), { sx: 64, ix: 160, c1: 128, c2: 128, c3: 16, o1: false, o2: false, o3: false, pal: 35 });
  const cw = fxMeta('!,Hue;!;!;;pal=26');
  assert.deepStrictEqual(cw.sliders, [{ key: 'sx', label: 'Speed' }, { key: 'ix', label: 'Hue' }]);
  assert.deepStrictEqual(cw.colours, ['Fx', null, null]);
  const tf = fxMeta('!,Twinkle rate,,,,Cool;!,!;!');
  assert.deepStrictEqual(tf.checks, [{ key: 'o1', label: 'Cool' }]);
  assert.deepStrictEqual(tf.colours, ['Fx', 'Bg', null]);
  const solid = fxMeta('');
  assert.deepStrictEqual(solid.sliders, []);
  assert.deepStrictEqual(solid.colours, ['Fx', 'Bg', 'Cs']);
  assert.strictEqual(solid.palette, true);
  assert.strictEqual(fxMeta(',Color shift,Lighten,Brighten,ID,Axis(2D),FullStack(last frame);;;12;ix=0').palette, false);
});
```

- [ ] **Step 2: Run** `node --test tests/fx-meta.test.js` — expect FAIL (`fxdata` undefined, `fxMeta` not defined).

- [ ] **Step 3: Implement.** Extractor: `WFX_DATA` = `d.split('@',1)[1]` per id, emitted after `WFX_DEFPAL`; `BLOCK` ends at the `WFX_DATA` line; `--write` then `--check`. Engine: `fxdata: ids.map(i => WFX_DATA[i] || '')`. `fxMeta` rules (WLED 16's UI, `index.js` `setEffectParameters`): sections split on `;` = sliders, colours, palette, flags, defaults. Slider/check list split on `,` in order `sx, ix, c1, c2, c3, o1, o2, o3`; an empty entry or a missing one is hidden; `!` means the default label (`Speed`, `Intensity`, `Custom 1`, `Custom 2`, `Custom 3`, `Option 1`…); hide any whose label contains `2D` (the sculpture is 1D). Colours: section missing → all three shown with defaults `Fx`, `Bg`, `Cs`; present and empty → none; else per entry, `!` → default, empty → hidden. Palette: section missing or non-empty → shown; present and empty → hidden. Defaults from the `k=v` section; `fxDefaults` fills `sx`/`ix`/`c1`/`c2` 128, `c3` 16, checks `false` (WLED `FX.h` `DEFAULT_*`, `Segment::setMode`), and includes `pal` only when given.

- [ ] **Step 4: Run** `python3 tools/extract-wled-data.py --check` (prints "matches WLED"), `npm run build`, `npm test` — all pass.

### Task 2: Effect descriptions

**Files:**
- Create: `src/fx-descriptions.js` (`const FX_DESCRIPTIONS = { 'Fire 2012': '…', … }`, keyed by effect name)
- Modify: `tools/build.js` (`SCRIPTS`, after `'fx-meta.js'`), `tsconfig.json`, `NOTICE.md` (only if it lists data sources: say the descriptions are the project's own)
- Test: `tests/fx-meta.test.js`

**Interfaces:**
- Produces: `FX_DESCRIPTIONS: { [effectName: string]: string }`, one line each, for every ported effect except `Copy Segment`.

- [ ] **Step 1: Write the failing test**

```js
test('every effect the designer offers has a description, and only those', () => {
  const W = loadEngine(), info = new W.Sim().info();
  const offered = info.ported.map(i => info.effects[i]).filter(n => n !== 'Copy Segment').sort();
  assert.deepStrictEqual(Object.keys(FX_DESCRIPTIONS).sort(), offered);
  for (const [n, d] of Object.entries(FX_DESCRIPTIONS)) assert.ok(d.length >= 20 && d.length <= 160 && !d.includes('\n'), n);
});
```

- [ ] **Step 2: Run** `node --test tests/fx-meta.test.js` — FAIL (`FX_DESCRIPTIONS` not defined).
- [ ] **Step 3: Write the 46 descriptions**: how the effect looks on a tube, and what its labelled sliders change (read each in `src/wled-engine.js`; e.g. "Flames rising from the start of the segment; Cooling sets how high they reach, Spark rate how often they flare.").
- [ ] **Step 4: Run** `npm run build && npm test` — pass.

### Task 3: Header toggle, Reset in View, empty design pane

**Files:**
- Modify: `src/page.html` (header: `resetView` button becomes `<button class="iconbtn" id="modeBtn" aria-pressed="false">Design</button>`; View pane gets `<button class="btn" id="resetView">Reset</button>` in a `.btns` row at the top of its first group; new `<section id="designPane" hidden>` after `#panelBody`; CSS `#panel.design-mode .tabs, #panel.design-mode .body {display:none}`, also inside the 720px media query)
- Modify: `src/app/ui.js` (`resetView` binding stays on the moved button; `stage` `dblclick` → `resetView()`)
- Create: `src/app/design.js` (mode toggle only in this task); Modify: `tools/build.js` (`APP` gains `'design.js'` after `'numbering.js'`)
- Modify: `src/app/presets.js` (top: `let design = null;` shared state, see Task 7)
- Test: `tests/design.test.js`

**Interfaces:**
- Produces: `setDesignMode(on: boolean)` in `design.js`; `$('panel').classList.contains('design-mode')` is the mode; `$('modeBtn')` text is `Design` in Config mode, `Config` in design mode, `aria-pressed` matches.

- [ ] **Step 1: Write the failing tests**

```js
test('Design / Config swaps the tabs for the designer', () => {
  const p = loadPage();
  assert.strictEqual(p.$('modeBtn').textContent, 'Design');
  p.$('modeBtn').click();
  assert.ok(p.$('panel').classList.contains('design-mode') && !p.$('designPane').hidden);
  assert.strictEqual(p.$('modeBtn').textContent, 'Config');
  assert.strictEqual(p.$('modeBtn').getAttribute('aria-pressed'), 'true');
  p.$('modeBtn').click();
  assert.ok(!p.$('panel').classList.contains('design-mode') && p.$('designPane').hidden);
});
test('Reset is in the View tab, and double-clicking the model resets the camera', () => {
  const p = loadPage();
  assert.ok(p.$('resetView').closest('[data-pane="view"]'));
  assert.strictEqual(p.$('resetView').textContent, 'Reset');
  const t = p.controls().target, home = t.clone();
  t.set(9, 9, 9); p.fire(p.$('stage'), 'dblclick');
  assert.ok(t.equals(home), 'double-click puts the camera back');
  t.set(9, 9, 9); p.$('resetView').click();
  assert.ok(t.equals(home), 'so does Reset');
});
```
  Add to `tests/harness.js`: the `OrbitControls` stub records its instance, returned by a new `controls()` helper.

- [ ] **Step 2: Run** `node --test tests/design.test.js` — FAIL.
- [ ] **Step 3: Implement** markup, CSS and `setDesignMode`. Downloads keeps working in both modes (opening it in design mode hides the designer like it hides the tabs: extend the `dl-open` rule to `#designPane`).
- [ ] **Step 4: Run** `npm run build && npm test` — pass, including the existing Downloads and page tests.

### Task 4: Preset editing logic (pure)

**Files:**
- Create: `src/preset-design.js`; Modify: `tools/build.js` (`SCRIPTS`, after `'preset-json.js'`), `tsconfig.json`
- Test: `tests/preset-design.test.js`

**Interfaces:**
- Consumes: `fxMeta`, `fxDefaults` (Task 1).
- Produces (all pure; presets as WLED JSON objects; `parts` is `{ [name]: { start, stop, grp } }` for one ledmap; `fx` is `{ ported: Set<number>, names: string[], copySegment: number }`):
  - `segmentsOf(preset) => object[]` — `seg` as an array (a lone object becomes `[obj]`); each entry's id is `seg.id ?? index`.
  - `segmentView(seg, parts, fx) => { kind: 'edit', part: string, extras: string[] } | { kind: 'kept', reason: string } | { kind: 'empty' }` — `empty` for `stop: 0`; `kept` reasons in this order: no `n` → `no name`; `on === false` → `switched off`; `fx === fx.copySegment` → `copies segment ${seg.c3}`; `!fx.ported.has(seg.fx)` → `effect not in the designer`; `!(seg.n in parts)` → `not a part name`. `extras`: `grouping ${grp}` when `grp` differs from the part's, `spacing ${spc}` when non-zero, `offset ${of}` when non-zero, `brightness ${bri}` when not 255.
  - `setPart(seg, name, parts) => seg` — new object with `n`, `start`, `stop`, `grp` from the part.
  - `setEffect(seg, fxIdNum, meta) => seg` — `fx` plus `fxDefaults(meta)` (palette only when the defaults have one).
  - `addSegment(preset, name, parts) => preset` — id = highest live id + 1 (≤ 31), placed on that id's `{stop:0}` entry or appended; Solid, colours `[[255,160,60],[0,0,0],[0,0,0]]`.
  - `removeSegment(preset, id) => preset` — entry becomes `{ id, stop: 0 }` in place.
  - `switchMap(preset, mapId, partsForNewMap) => { preset, needsPart: number[] }` — sets `ledmap`; editable segments whose part isn't in the new map are listed in `needsPart` (ids) and left as they are.
  - `newPreset(name, parts) => preset` — `{ n: name, on: true, bri: 128, ledmap: 0, seg: [Sculpture Solid, then {id,stop:0} to 31] }`.
  - `nextFreeSlot(doc) => number | null` — lowest 1…250 not a key of `doc` (key `"0"` ignored); `null` when full.
  - `saveInto(doc, slot, preset) => doc` and `saveAsNew(doc, preset, tourSlot) => { doc, slot, joinedTour: boolean } | { error: string }` — appends `slot` to the Tour's `playlist.ps` and, when `playlist.dur` is an array, the last entry's duration to it; `joinedTour` false when `tourSlot` is null or not a playlist.

- [ ] **Step 1: Write the failing tests** (build `parts` and a doc from `tests/fixtures/sample-presets.json`; `fx` from `loadEngine()`'s `info()`):
  - `segmentView` on "Fire tubes, flame-tip hubs": the flame-tip markers are `kept` / `switched off`; the hubs are `kept` / `copies segment N` with N = their `c3`; the Tail is `edit` with extras `['grouping 6']` (the doubled `grp`; use the fixture's actual value).
  - Review Focus 1: a preset with segments lacking `id` — `removeSegment(p, 1)` leaves index 1 as `{ id: 1, stop: 0 }` and index 2 unchanged.
  - Review Focus 2: `segmentsOf({ seg: { n: 'Sculpture', start: 0, stop: 10 } })` has length 1.
  - Review Focus 4: `nextFreeSlot` on a doc with keys 1…250 returns `null`; `saveAsNew` returns `{ error }` and the doc is unchanged.
  - Review Focus 5: a `Head` segment checked against Spiral parts → `{ kind: 'kept', reason: 'not a part name' }`.
  - `saveAsNew` on the samples doc with tour 8: new slot is the lowest free one, `doc[8].playlist.ps` ends with it, `dur` ends with `1200`; with `tourSlot` 4 (not a playlist) → `joinedTour: false`, Tour untouched.
  - `setEffect` to Fire 2012 sets `sx 64, ix 160, c2 128, pal 35`; to Rainbow (no `pal` default) leaves `pal` as it was.
  - `addSegment` after removing the last live segment reuses ids in order; never inserts below an existing live id.
  - `switchMap` from Body to Spiral on "Section colours": `needsPart` lists the tube segments, hub segments not listed.
- [ ] **Step 2: Run** `node --test tests/preset-design.test.js` — FAIL.
- [ ] **Step 3: Implement** the functions; every function returns new objects (no mutation of its arguments); unknown fields are copied through untouched.
- [ ] **Step 4: Run** `npm run build && npm test` — pass (type check included).

### Task 5: Parts per ledmap, assuming ledmap.json is installed

**Files:**
- Modify: `src/app/presets.js` (`sectionGroups(mapInstalled = mapOn())`, `flameTips(mapInstalled = mapOn())`)
- Modify: `src/app/numbering.js` (`currentParts(mapInstalled = mapOn())`, unchanged behaviour by default)
- Modify: `src/app/design.js` (`designParts(mapId: 0|1) => parts`)
- Modify: `src/page.html` (`#designPane` gets the Part select `#dzPart`, for the draft's selected segment; New's draft is enough here)
- Test: `tests/design.test.js`

**Interfaces:**
- Produces: `#dzPart` options = `Object.keys(designParts(draft.ledmap))`.
- Produces: `designParts(0)` = section names (`Head`…`Tail`), `All tubes`, the flame tips, `Hub 1`…`Hub 4`, `All hubs`, `Sculpture`; `designParts(1)` = `Spiral path`, `Tube background`, the hubs, `All hubs`, `Sculpture`. Both computed with the ledmap installed, whatever `#mapOn` says; never the `… strip A` parts.

- [ ] **Step 1: Write the failing test**: uncheck `#mapOn` (fire `change`), click `#modeBtn`; `#dzPart`'s option texts equal the Body list above (no name ending ` strip A`/`B`/`C`), in that order. The Spiral list is asserted in Task 6, once `#dzMap` exists; `Head`'s `grp` 3 is asserted in Task 7 through the saved JSON.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; `bodyMap()` is used for the installed case even when the toggle is off.
- [ ] **Step 4: Run** `npm run build && npm test` — pass; `tests/page-frames.test.js` unchanged.

### Task 6: The designer UI

**Files:**
- Modify: `src/page.html` (`#designPane` content and CSS), `src/app/design.js`
- Test: `tests/design.test.js`

**Interfaces:**
- Consumes: `fxMeta`, `FX_DESCRIPTIONS`, Task 4's functions, `designParts`, `presetsDoc`, `presetList`, `fxId`/`palId`, `INFO`, `WPAL_*` through `info()` only for names (swatches computed from the engine via a palette preview: add `sim`-free helper `paletteStops(id, cols)` in `src/fx-meta.js` built from `WPAL_FAST`/`WPAL_GRAD` — both are data in `SCRIPTS`, not the engine).
- Produces element ids: `#dzPreset` (select: `New`, then single presets as `"<slot> · <name>"`), `#dzName`, `#dzMap` (Body order / Spiral), `#dzBri`, `#dzSegs` (list; rows `.dzseg`, kept rows `.dzseg.kept` with `.tag` "kept as is" and `.why`), `#dzAdd`, `#dzPart`, `#dzFx`, `#dzPal`, `#dzCols`, `#dzCtl`, `#dzRev`, `#dzMi`, `#dzExtras`, `#dzSave`, `#dzSaveNew`, `#dzDiscard`, `#dzNote`.

- [ ] **Step 1: Write the failing tests**:
  - Open "Fire tubes, flame-tip hubs": kept rows show "kept as is", reasons "switched off" and "copies segment N", the tooltip text from Global Constraints; clicking a kept row sets the same identify highlight a Wiring row does (compare `ledColours()` with a Wiring row click) and shows no editor; the Tail's editor shows "Also kept: grouping N".
  - `#dzFx` options: ported effects minus Copy Segment, each option's `title` (or the line under the select) is its description.
  - Choosing Fire 2012 shows sliders labelled Cooling, Spark rate and Boost and no colour pickers; Colorwaves shows Speed, Hue and one colour labelled Fx.
  - `#dzPal` hidden for an effect whose palette section is empty; each palette option has a swatch (a `linear-gradient` style built from `paletteStops`).
  - Changing a control changes the model on the next frames (`ledColours()` differs).
  - With `#dzMap` on Spiral, `#dzPart` offers exactly the Spiral list from Task 5.
  - `#dzMap` switch flags tube segments ("needs a part"), and `#dzSave` is disabled until each has one.
- [ ] **Step 2: Run** `node --test tests/design.test.js` — FAIL.
- [ ] **Step 3: Implement.** Kept rows: muted grey, dashed border, 🔒, from the theme's existing muted colour in both colour schemes. Every change goes through Task 4's functions into the draft, then `sim.applyState(draft)` (set `mapAsked` from `draft.ledmap` the way `applyPresetState` does).
- [ ] **Step 4: Run** `npm run build && npm test` — pass. Check in a browser (temporary `.claude/launch.json` on port 8765, deleted after): desktop and 375 px phone width, light and dark.

### Task 7: Draft storage, Config keeps it playing, saving

**Files:**
- Modify: `src/app/design.js`, `src/app/presets.js` (`renderNow`, `renderPresetButtons`, `runPreset`)
- Test: `tests/design.test.js`

**Interfaces:**
- Consumes: shared `design` (declared in `presets.js` so `presets.js` can read it before `design.js` runs): `null`, or `{ draft, slot: number|'new', base: string /* fmtSingle of the slot's preset when opened */, playing: boolean }`.
- Produces: storage `sculpture-preview-design-v1` = `JSON.stringify({ draft, slot, base })`, written on every change, removed on Save/Save as new/Discard.

- [ ] **Step 1: Write the failing tests**:
  - Edit a look, switch to Config: the model still shows the draft; `#nowName` reads "Design (unsaved)"; no preset button has `aria-pressed="true"`. Clicking a preset runs it; switching back to Design plays the draft again.
  - Reload (`loadPage({ storage })` with the stored draft): design mode opens on it with "Unsaved design restored".
  - Review Focus 3: storage holding `'{oops'`, or a draft whose slot isn't in the doc and isn't `'new'` → opens on New, no exception.
  - Save keeps the slot: `parsePresets($('psText').value).obj[slot]` equals the draft (a segment set to `Head` in Body order has `grp` 3); the stored draft is gone; the saved preset runs; `#dzNote` has the "Saved in this browser's presets…" text.
  - Stale check: edit slot 5's JSON in the box after opening it in the designer → Save calls `window.confirm` (stub it); `false` changes nothing.
  - Save as new: lowest free slot, appended to the Tour (slot 8) with duration 1200; with `controller: { bootPreset: null }` the note says it didn't join a playlist.
  - Discard: draft cleared; what ran before the draft started runs again (`activeId` restored via `rerunActive`).
  - The saved preset survives a layout change (`fixNumbering`): change a section length in the Layout tab, the saved segment's `start`/`stop` follow the part.
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement.** Writing goes through `fmtPresets(saveInto(...))` into `#psText` then `loadText(text, true)`, so the renumbering, the repo-presets note and the Downloads note all update.
- [ ] **Step 4: Run** `npm run build && npm test` — pass; `tests/page-frames.test.js` and `tests/engine-frames.test.js` unchanged (no re-record).

### Task 8: Docs

**Files:**
- Modify: `README.md` (Design mode, how a look reaches the controller), `CLAUDE.md` (code layout: `fx-meta.js`, `fx-descriptions.js`, `preset-design.js`, `app/design.js`; storage key `sculpture-preview-design-v1`; Reset moved), `ToDo.md` (item 18 to Done), `Implemented.md` (item 18: what, how checked, lessons, open ends)

- [ ] **Step 1:** Update the four files.
- [ ] **Step 2: Run** `npm run build && npm test` — pass; `python3 tools/extract-wled-data.py --check` — "matches WLED".
