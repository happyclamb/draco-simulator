# Implemented

Completed ToDo items, moved here from `ToDo.md` once done. Each entry records what was built, how it was checked,
and what was learned along the way. Item numbers match `ToDo.md`.

## 1. Make engine output reproducible (2026-11-29)

Before this, random effects used `Math.random()`, so there was no way to record exact engine output
and catch unintended changes.

**Done**
- [x] Seedable random number generator: `sim.seed(n)` (mulberry32). Each `Sim` gets a fresh random seed unless
      told otherwise, so the app behaves as before. Everything random goes through it: Fire 2012 and other random
      effects, the random palette, random colours.
- [x] Clock: nothing to add. `sim.step(ms)` already advances the engine's own clock independently of the browser.
- [x] Characterisation test (`tests/engine-frames.test.js`): every preset in `presets/presets.json`, seed 1,
      LED colours fingerprinted (SHA-256) at 23 ms, 1 s, 5 s and 20 s, recorded in
      `tests/fixtures/engine-frames.json`. The fixture holds its own copy of the presets, so editing
      `presets/presets.json` doesn't break it. Re-record with
      `UPDATE_FRAMES=1 node --test tests/engine-frames.test.js`.
- [x] A test that the seed controls Fire 2012 (same seed → same frames, different seed → different frames).

**How it was checked**
- Recorded output *before* touching the engine. Five of the six presets matched on repeated runs; Fire tubes
  failed every time, which confirmed the randomness was the problem.
- After the change, the five deterministic recordings were byte-for-byte the same; only Fire's changed
  (now seeded).

**Lessons**
- `step(ms)` runs at most 12 frames (276 ms) per call, so `step(5000)` silently advances only 276 ms. Tests
  must step one 23 ms frame at a time. The cap stops a stalled browser tab from freezing the page, and it
  carries over to `tick(ms)`.
- At 0 ms nothing has been drawn, so every preset fingerprints as the same blank frame. Sample from the first
  frame (23 ms).
- Suspiciously fast test times prompted a check that the recorded frames really change over time; they do.

## 2. Talk to the engine only through WLED's JSON API (2026-11-29)

Before this, the app reached into engine internals in 14 places: the resets set `sim.segs = []` and
`sim.ledmap = 0`, the brightness slider set `sim.bri`, the speed slider set `sx` on each segment, and the
"Segments now" table read `sim.segs`.

**Done**
- [x] Interface on `WLED.Sim`, shaped like a real controller (`tests/engine-api.test.js`):
  - `applyState(json)` — same JSON as `POST /json/state` or a preset
  - `getState()` — WLED's state JSON: `on`, `bri`, `ledmap`, then active segments only, with `len` and
    `[r,g,b]` colours (checked against `serializeState` in WLED's `json.cpp`)
  - `tick(ms)` — advance the clock (at most 12 frames per call)
  - `render(out)` plus `outputScale()` — segment colours in logical order and the global brightness scale;
    physical order comes with item 3
  - `reset()` — power-on state: one segment over every LED, ledmap 0. WLED's API can't delete every
    segment, so this stands in for rebooting the controller
  - `info()` — WLED version, LED count, effect and palette names, ported effects, default palette per effect
  - `resize(n)` — LED count, as in the controller's LED settings
- [x] Brightness slider sends `{"bri":…}`; speed slider sends `{"seg":[{"id":…,"sx":…}, …]}` for every active segment
- [x] "Segments now" table and the export read `getState()`; effect and palette names come from `info()`
- [x] Resets use `reset()` instead of `sim.segs = []`
- [x] Guard test: fails if the app section uses anything on `sim` or `WLED` outside the interface
      (other than `WLED.Sim` and `WLED.R/G/B`)
- [x] Palettes reload only when `fx`, `pal` or colours change (closer to WLED), so a speed change no longer
      re-rolls a random palette

**How it was checked**
- Interface tests written first and seen failing, then made to pass.
- Round trip: feeding `getState()` into a fresh engine reproduces the same frames, including Fire.
- The palette change left every recorded frame in `engine-frames.json` unchanged.
- New page test drives both sliders. Each slider check was confirmed to fail with that slider's engine call
  removed, and pass with it restored.

**Lessons**
- Fetch WLED's source (`npm run fetch-wled`) before designing anything WLED-shaped. `getState()` follows the
  real `json.cpp`: `ledmap` is in the state, inactive segments are left out, and segments carry `len`.
- A test can pass for the wrong reason. The first speed-slider test re-ran the preset, which reapplied the
  speed already saved in the preset JSON, so it passed even with the slider disconnected. Breaking the code
  on purpose and checking that the test fails caught this.
- Moving a direct field write onto `applyState` can change behaviour in passing: every apply used to reload
  every palette. Look at what the API path does beyond the field being set.
- `// @ts-check` can't check a script inside an HTML file, so the JSDoc types moved to the file-split item (item 4 after the 2026-11-29 reorder).

**Left open, since done (2026-11-29)**
- The "Some segments run past the end of the modelled strip" note could never show, because the engine clamps
  `stop` to the LED count, as WLED does. It now checks the end each segment asked for in the preset's own JSON
  (`stop`, or `start` + `len`). Page test covers both forms, written to fail first.

## 3. Move ledmaps into the engine (2026-11-29)

Before this, the engine produced logical order and the app applied the ledmap itself (`curMap`, in the render loop
and `snapshotColours`), choosing the map from `getState().ledmap`.

**Done**
- [x] Page-level recording first (`tests/page-frames.test.js`, `tests/fixtures/page-frames.json`): the colour of
      every physical LED after the ledmap, for each sample preset, plus "no ledmap.json installed" and a different
      spiral leg. The page harness takes a `seed` (`loadPage({ seed: 1 })`) that replaces the page's `Math.random`.
- [x] `setLedmap(n, map, name)` installs (or with `null` deletes) map file n; the engine loads one whenever a state
      has a `"ledmap"` key, and `reset()` loads map 0 like a boot. Replacing the map in use applies it at once
      (a preview convenience; the real controller reloads on the next preset or reboot)
- [x] `render(out)` now returns physical order: logical LED i lights physical LED `map[i]`, as in `WS2812FX::show`
- [x] WLED's rules (`deserializeMap` in `FX_fcn.cpp`, `getMappedPixelIndex` in `FX.h`): a map number with no file
      means no mapping and `getState()` reports `ledmap: 0`; `-1` entries are gaps (that physical LED stays dark);
      a map shorter than the LED count leaves the rest in wiring order
- [x] `info().maps` lists installed maps as `[{id, n}]`, like `/json/info`
- [x] App: `curMap`, `mapFor` and `updateMap` are gone. `installMaps()` gives the engine `ledmap.json` (Body order, if
      "ledmap.json installed" is ticked) and `ledmap1.json` (Spiral); the render loop and `snapshotColours` use the
      engine's physical output directly
- [x] Copy Segment (FullStack) checked: WLED keeps its pixel buffer in logical order and maps only when sending to
      the LEDs, so the effect reads logical pixels. The engine keeps `last` as its internal logical buffer, unchanged

**How it was checked**
- The page recording was made with the old code and still matches exactly after the move.
- Mutation checks: disabling the old app mapping failed the recording for every preset whose tubes vary in colour;
  skipping the engine map failed 8 tests; reporting a missing map's number instead of 0 failed 2; a subtitle that
  ignores installed maps failed the Spiral page test.
- `engine-frames.json` didn't need re-recording: it installs no maps, so its output is the same as before.

**Lessons**
- Following WLED exactly changed what the state can say: when a preset asks for a missing map, `getState()` reports
  0, so it can no longer tell the app which map was asked for. The app now tracks `mapAsked` itself for the
  "Now running" subtitle ("no such map, wiring order").
- Two older tests asked for ledmap 1 without installing a map file and expected the state to say 1. They encoded the
  preview's old, un-WLED-like behaviour; they now install the map first.
- Presets that light a whole tube in one colour can't reveal a ledmap mistake, since reordering LEDs inside the tube
  changes nothing. Characterisation needs presets that vary along the tube.
- Doing several find-and-replace edits as one script that checks each match count before writing anything stopped
  two bad edits (a string that appeared twice, and a replacement whose new text contained the old string) without
  leaving the file half-edited.

**Left open** (minor, not in `ToDo.md`)
- In WLED, `getPixelColor` returns black for a logical pixel mapped to a gap (`-1`); the port's Copy Segment reads
  the real value. No current map has gaps.
- Physical LEDs that no logical LED reaches are cleared to black each frame; not checked against WLED's bus buffers.

## 4. Split into modules, with a build that inlines them back into one file (2026-11-29)

Before this, `index.html` was the hand-edited source: one 2,483-line file. Tests found the engine inside it by
comment markers.

**Done**
- [x] `src/` holds the source, in load order: `page.html` (HTML and CSS, with a placeholder line for the scripts),
      `core.js`, `wled-data.js`, `wled-engine.js`, `ledmaps.js`, `preset-json.js`, `app/*.js`, `start.js`
- [x] `tools/build.js` (`npm run build`) inlines them into `index.html`, with a "generated, don't edit" banner; no
      bundler. `--check` exits 1 if `index.html` is stale
- [x] Decision: the built file stays at the root as `index.html` and is committed, so the shareable link, downloads
      and GitHub Pages (serving the repo root, no Actions needed) keep working unchanged.
      **Changed the same day:** the build now writes `dist/index.html` (still committed), and the root `index.html` is
      gone; a test fails if one reappears, so nobody opens a stale copy. GitHub Pages can't serve `dist/` straight
      from a branch (only the root or `docs/`), so hosting it needs a Pages workflow
- [x] The app stays one function, `startApp()`. Its sections are separate files in `src/app/` (`scene`, `ui`,
      `export`, `presets`, `speed`, `numbering`, `main`) that the build wraps back into the function, so they share
      its scope. Splitting it into independent modules would mean passing its shared state around: a refactor,
      not a split
- [x] Pure code moved out as real modules: `ledmaps.js` (`makeBodyMap(M)`, `makeSpiralMap(M, leg)`, needed for
      item 5's generator) and `preset-json.js` (`parsePresets`, `fmtPresets`, `fmtSingle`, `presetSegs`). The app
      keeps thin `bodyMap()` / `spiralMap()` wrappers
- [x] Tests load `src/` directly: the engine from `wled-data.js` + `wled-engine.js`, the page through an in-memory
      build. `tests/build.test.js` checks the committed `dist/index.html` matches what `src/` builds
- [x] The interface guard test scans the app files (everything but the engine and its data) instead of finding a
      comment marker, and now also fails if an app file reads the WLED data block (`WPAL_`, `WFX_`) directly
- [x] `tools/extract-wled-data.py` and the reference test read and write `src/wled-data.js`
- [x] JSDoc typedefs for the interface (`WledState`, `WledSegment`, `WledStateIn`, `WledInfo`), checked by TypeScript
      5.6.3 (exact-pinned dev dependency) through `tsconfig.json`; `tests/types.test.js` runs it
- [x] Licence notice in `wled-engine.js`'s header; README, NOTICE.md and CLAUDE.md describe the new layout

**How it was checked**
- The first build, from a purely mechanical cut by line ranges, was byte-identical to the file before the split.
  Only after that were modules extracted and the banner added.
- After extraction, `engine-frames.json` and `page-frames.json` still match: nothing the engine draws or the page
  shows changed.
- Mutation checks: a changed source file fails `build.js --check` and `build.test.js`; `sim.segs` or `WPAL_NAMES`
  in an app file fails the guard test; `getState()` returning `ledmap` as a string fails the type check.

**Lessons**
- Do a large move in two stages: a mechanical cut proven identical, then the real changes, each checked by tests.
  Mixing them would have left no way to tell a cutting mistake from a refactoring one.
- A failure that shows up during a refactor may not come from it. The flame-tip test failed once; running the same
  check 20 times against the old and new files showed it was already flaky (4/20 before, 1/20 after). The cause
  was Copy Segment's one-frame lag (a known gap) while Fire flickers: the test compared a hub with its tip in the
  same frame. It's now seeded and compares with the previous frame, with a 0.02 threshold instead of 0.16, and
  fails when the lag handling or Copy Segment is broken.
- Measure before adopting a tool: a throwaway TypeScript run showed only 6 errors in the engine (fields set by
  `Object.assign`), so enforcing the check was cheap. TypeScript reads JSDoc only in `/** */` comments at statement
  level, and a `@type` comment covers only the first declaration on its line.
- A find-and-replace whose new text contains the old string matches itself on a re-run; order the replacements so
  that can't happen.

**Left open, since done (2026-11-29)**
- `ledmaps.js` and `preset-json.js` are type-checked too, with `Ledmap` and `LedmapBlock` typedefs. The check found
  that the spiral's block list was typed loosely enough to accept a misspelt `kind`; both block lists are now typed.
- Decided not to type-check `core.js` and the app files: that needs DOM types and `@types/three` pinned to 0.147.

## 5. Controller files as generated, checked-in files (2026-11-29)

Before this, `ledmap.json`, `ledmap1.json` and `sculpture_leds.h` existed only as text in the page's LedMap and Export
tabs, copied out by hand. Nothing checked them against WLED's format or against the controller.

**Done**
- [x] `src/controller-files.js`: `ledmapJson(map, name)` and `sculptureHeader(M, map)`, moved out of the export tab.
      The page and the generator both use them; the page's export text was identical before and after the move
- [x] `tools/gen-controller-files.js` (`npm run gen`; `npm run build` runs it too) writes `dist/wled/ledmap.json`,
      `ledmap1.json` and `sculpture_leds.h`. It builds the real model in Node with three.js from node_modules (no
      refactor of `buildModel` needed) and takes the spiral setting from the page's default in `src/page.html`
- [x] Tests (`tests/controller-files.test.js`): the generated files equal what the page's tabs show; `dist/wled` is up
      to date; each ledmap has only `"n"` and `"map"` (no `width`/`height`), a name WLED accepts (under 33 characters)
      and every LED exactly once; the header has one entry per LED
- [x] `tools/check-controller.js` (`npm run check-controller`) compares files downloaded into `controller/` with what
      the repo generates: same ledmaps, no `width`/`height`; `cfg.json` LED outputs (`hw.led.ins`) in the Wiring tab's
      order with the same start and length, the same total, no skipped LEDs; every preset in `presets.json` sets
      `"ledmap"`. Missing files are skipped; `npm test` runs it once `controller/` exists
- [x] `controller/README.md`: what to download from `/edit`, how to check it, and how to upload after a change
- [x] `controller/wsec.json` is in `.gitignore`; `cfg.cpp` added to `npm run fetch-wled`'s file list
- [x] `controller-files.js` is type-checked too

**How it was checked**
- Page export text recorded before the move, compared after: identical. Generated files compared with that
  recording: identical.
- Mutation checks: a `width` key fails the format test; a stale `dist/wled` file fails the up-to-date test; a
  different spiral setting in the generator fails both the page-match and up-to-date tests.
- The controller check is tested on made-up folders: a matching one reports nothing; one with six kinds of mismatch
  (width key, swapped map entries, wrong output length, skipped LEDs, wrong total, preset without `"ledmap"`)
  reports each.

**Lessons**
- Read WLED's source before writing a check: `cfg.cpp` shows the outputs live in `hw.led.ins` with `start`, `len`,
  `skip`, and that passwords are in `wsec.json`, not `cfg.json` (which only stores their lengths). The README's first
  warning about passwords in `cfg.json` was wrong and was corrected after reading it. `util.cpp` shows WLED reads a
  ledmap's `"n"` only for maps 1 and up, at most 32 characters.
- Confirm a mutation actually applied. Three `sed` edits silently did nothing (their patterns contained `$` and `{`)
  and the "mutation checks" passed for that reason. Edits made with a script that asserts the match count caught it.
- Checks for files that don't exist yet can still be proven: write them as functions of a folder and test them on
  made-up folders, then run them on the real one when it appears.

**Left open** (in `ToDo.md`)
- Download the real files into `controller/` (only the owner can) and run `npm run check-controller`.
- The generator uses the layout defaults in `src/core.js`, not changes made in the Layout tab (item 6 fixes this).
- Pins aren't checked: which GPIO each Octa output uses isn't recorded yet.
- No usermod exists yet to use `sculpture_leds.h`.

## 6. Keep the sculpture as data (2026-11-29)

Before this, the layout was a constant in `src/core.js`, the hub outline was numbers inside `buildModel`, the map
settings were `value=` attributes in `page.html`, and the Layout tab's inputs had their own hard-coded defaults.
`npm run gen` found the spiral setting by searching `page.html`. LED counts could only be estimated from lengths.

**Done**
- [x] `src/sculpture.json`: `layout` (density, strips, wrap, strip radius, hub ring inset, zig-zag, controller hub,
      height, sections), `hub` (rim, top fin, lower fins), `maps` (ledmap installed, spiral rings per strip). Keys
      starting with `_` are notes. Moving today's values in left `engine-frames.json`, `page-frames.json` and
      `dist/wled/` exactly as they were
- [x] The build inlines it as `SCULPTURE`; `core.js` copies `layout` from it and draws the hub outline from it;
      `tools/gen-controller-files.js` reads the same file. The page fills the Layout and LedMap inputs from it, and
      their `value=` attributes are gone, so there's one source
- [x] Measured LED counts: `stripLeds` on a section (one number, or one per strip) spaces that many LEDs evenly along
      the lit part of the tube; `layout.hubLeds` (hub 1 first, `null` = estimate) sets hub ring counts. Outputs,
      ledmaps and the header follow; uneven strips in a tube are left out of the ring interleaving
- [x] `tools/sculpture-check.js` checks the config: known keys only (catches typos), ranges as in the Layout tab,
      section names must be the five contract names in order, counts must be whole numbers, `stripLeds` lists one
      count per strip. `tools/sculpture-config.js` reads the file and refuses a bad one, so `npm run build` and
      `npm run gen` stop with every problem listed. The check carries the config's types and is type-checked
- [x] Layout tab "Copy config" (`src/sculpture-json.js`, `fmtSculpture`): the current layout and LedMap settings as
      `sculpture.json`, notes kept. The repo file uses the same format (a test checks), so an unchanged page copies
      the file exactly and a pasted edit is a clean diff
- [x] Page tests, the controller-check test and the engine round-trip test take counts from the config, the model or
      the fixture instead of hard-coding 1,941
- [x] CLAUDE.md: config values are output (rebuild, re-record `page-frames.json`, upload new ledmaps), where measured
      counts go; README lists the config

**How it was checked**
- Today's values moved into the config: both recordings and `dist/wled/` unchanged.
- A simulated measurement (Body 1 strips of 118, Hubs 1 and 4 measured) failed only the 8 page recordings, which is
  the intended change; every page test still passed.
- Mutation checks, each edit asserted to apply: ignoring measured counts, not filling inputs from the config, and not
  refreshing the copy when the spiral setting changes each fail a test. The config check test asserts each kind of
  mistake by its message.

**Lessons**
- A test can hide a missing step behind a later one: the first "Copy config" test changed density after the spiral
  setting, and the rebuild that follows a density change refreshed the copy anyway, so a missing refresh after the
  spiral change went unnoticed. Assert right after each action.
- A test about overrides must start from a config without any, or the repo's own values leak in: the "null keeps the
  estimate" check failed under a simulated measurement until it used a copy with every override removed.
- Rehearse the change the work is for. Simulating real measurements showed which tests would break (only the
  recordings), before any real numbers exist.
- Type-checking files that use Node's built-ins needs `@types/node`; keeping the pure check in its own file avoided
  another dependency.
- A one-off reusable mutation script (apply with an asserted match, run a test file, restore, rebuild) made each
  check one line and removed the risk of a silently unapplied edit.

**Left open** (under Blocked in `ToDo.md`)
- Real counts and lengths, once measured. `npm run gen` and the page now take them from one place.

## 7. Sample presets look effects up by name (2026-11-29)

Before this, `samplePresets()` hard-coded effect ids 0, 8, 9, 41, 66, 67 and 77 and palette 50. Ids change between
WLED versions (77 was Meteor Smooth before WLED 16), so a firmware upgrade could silently give the samples the wrong
effects.

**Done**
- [x] `fxId(name)` and `palId(name)` in `src/app/presets.js` look ids up through the engine's `info()`, and throw for
      a name that isn't a ported effect or a known palette. The samples now say `fx: fxId('Fire 2012')`,
      `pal: palId('Aurora')`; the preset JSON they write still contains ids, as WLED needs
- [x] `tests/sample-presets.test.js`: no numeric effect or palette ids in `samplePresets()` (palette 0, "Default", is
      allowed); every name used is a ported effect or a known palette; and the presets the page writes on a first
      visit equal `tests/fixtures/sample-presets.json`, recorded before the change
- [x] CLAUDE.md says to use names in any new code that picks an effect or palette

**How it was checked**
- The guard tests failed before the change and pass after; the recorded sample JSON is identical, so all 14 effect
  ids and the palette id resolved to what they were.
- Mutations (asserted to apply): a misspelt effect name fails the name check and the recording; a real but wrong
  palette name fails the recording.

**Lessons**
- Record the output before replacing literals with lookups, then require it unchanged: that turns "did every name
  map back to the same id?" into one comparison.
- A misspelt name and a wrong-but-valid name need different tests: the name check catches the first, only the
  recording catches the second.

## 8. Presets survive a round trip between the page and the controller (2026-11-29)

Before this, "Update numbering" (run on every page load) replaced any saved preset whose name matched a sample with
the page's built-in version if it differed at all. A sample tweaked on the controller and pasted back was reverted.

**Done**
- [x] `presetFingerprint(p)` (`src/preset-json.js`): a short hash of a preset's content that ignores what depends on
      the wiring (`start`, `stop`, `grp`, `len`), key order, and what WLED adds when it saves a preset: bookkeeping
      (`lc`, `sel`, `mainseg`), segment fields at WLED's defaults (from the `Segment` constructor in `FX.h`),
      `"ledmap"`, and deletion entries written without an id
- [x] `sampleUpdate(stored, fresh, history)`: `current` (only numbering differs) or `outdated` (matches a past
      built-in version) are replaced; anything else is `edited`
- [x] `SAMPLE_HISTORY` in `src/app/presets.js`: append-only fingerprints of every built-in version of each sample,
      with ledmap.json installed and not. A test fails, printing the fingerprint to add, if a current sample isn't in it
- [x] An edited sample is kept, renumbered from the sample's segments of the same name (keeping sample-specific
      grouping such as the flame-tip hubs'), and gets the sample's `"ledmap"` back if WLED dropped it. The status line
      says "Kept your changes to …"
- [x] Tests (`tests/preset-roundtrip.test.js`): edited Spiral and Fire samples keep their edits and get current
      numbering; a renumbered sample is still refreshed; a sample saved by WLED and pulled back unchanged is
      recognised; one edited and re-saved in WLED's UI keeps the edit and ledmap 1; a preset made in WLED's UI
      (extra fields, unnamed segments, deletion entries) pastes in intact apart from gaining `ledmap: 0`, and runs

**How it was checked**
- Tests written first and seen failing. Five mutations, each asserted to apply, each failed the matching tests:
  always replacing (the old behaviour), generic numbering for edited samples, not restoring the ledmap, not ignoring
  WLED's defaults, and not recognising past versions.
- WLED's preset format was modelled on its source (`serializeSegment` and `serializeState` in `json.cpp`, defaults in
  `FX.h`); it hasn't been checked against a real `presets.json` from the controller yet (Blocked).

**Lessons**
- Reading WLED's serializer for one detail turned up a bigger one: WLED writes `"ledmap"` only for live state, so a
  preset re-saved in its UI loses it, and "Update numbering" would have put Spiral on map 0.
- Recognising "unchanged" across a format conversion needs the converter's rules: field order, defaults written out,
  bookkeeping fields, deletions without ids. Each of these made an unchanged sample look edited until normalised.
- When to regenerate a history and when to append: append when a sample changes; regenerate only when the
  fingerprint definition changes (it did twice here, before anything was released).
- A value filled in only counts if something saves it: restoring the ledmap had to count as a change, or a preset
  whose numbering was already current was never written back.

**Left open**
- Check against a real `controller/presets.json` once it's downloaded (under Blocked in `ToDo.md`).

## 9. The layout config survives a round trip between the page and the repo (2026-11-29)

Before this, "Copy config" started from whatever config the page was built with, so a copy from an older page (the
hosted link, an old download) pasted over `src/sculpture.json` would silently undo newer values such as measured LED
counts. Layout tab edits were lost on reload.

**Done**
- [x] `src/sculpture-json.js`: `configFingerprint` (values only: notes and key order don't count), `configDiffPaths`
      and `configChanges` (what differs, as "layout.density: 60 → 72"), `reapplyChanges` (a three-way merge)
- [x] "Copy config" adds `"_from"`: the fingerprint of the config the page was built with
- [x] `npm run build` saves the config it accepted as `dist/sculpture.json`. `readConfig` (build, gen, tests) refuses a
      paste whose `_from` is neither that config's fingerprint nor its own `_from` (so hand edits after an accepted
      paste still build), and lists every change the paste would make. Deleting `_from` is the override. The build and
      gen print config problems without a stack trace
- [x] Decision on `_from` after acceptance: it stays in the file (fingerprints ignore it), and is what lets later hand
      edits through; the next "Copy config" replaces it
- [x] Layout tab edits are saved in the browser under `sculpture-preview-layout-v1` (never the presets key) with the
      build's fingerprint, the built layout and the edited one; nothing is saved when the layout is the built-in one.
      Same build: restored on the next visit, with "Use the built-in layout". Older build: offered with the list of
      changes, "Restore it" (re-applies only those changes on top of the current config) and "Discard it"
- [x] Tests in `tests/sculpture-config.test.js` for each case; `dist/sculpture.json` up to date

**How it was checked**
- Six mutations, each asserted to apply, each caught: accepting every paste; refusing hand edits after a paste;
  Restore overwriting with the old layout; applying an older build's layout silently; not saving edits; a copy
  without `_from`.
- Rehearsed with the real build: copied a density tweak from today's page, added a measured count to the repo and
  built, pasted the old copy: `npm run build` stopped, listing the density change and the measured count it would
  remove. Files restored afterwards.

**Lessons**
- The obvious rule ("accept only a copy made from the current build") would have refused every hand edit made after
  an accepted paste, because `_from` stays in the file. Walking through the sequence paste, build, edit, build found it
  before any code was written.
- Restoring a saved layout has the same staleness problem as pasting a config. Saving the base along with the edit
  turns "restore" into a three-way merge instead of an overwrite.
- When saving reacts to the page's own startup (a rebuild calls the same render function as a user edit), save only
  from user actions, or startup wipes what it should offer.

**Left open**
- None from this item.

## 10, part 1. Power figures in the Wiring tab (2026-11-29; numbered 11 until the owner swapped 10 and 11)

The owner wanted the power figures calculated and shown now, ahead of the rest of item 10 (which stays in
`ToDo.md`). Strip: WS2815 12 V, 18 W/m at 60/m, so 25 mA per LED at full white (spec sheet). Board: QuinLED Power-7,
10 A at most per output fuse, 50 A in total.

**Done**
- [x] Read WLED's estimate first (`bus_manager.cpp`, now fetched by `npm run fetch-wled`): colours scaled by brightness,
      then per LED either the channel sum × mA per LED ÷ 765 (normal) or the brightest channel at 12 mA (its WS2815
      setting, "from testing an actual strip"), plus 1 mA standby per LED, in whole milliamps per output
- [x] `power` in `src/sculpture.json`: volts, model (`spec` or `ws2815`), mA per LED, standby, fuse limit per
      terminal, board total, supply (`null` until chosen); checked by the config check
- [x] `src/power.js` (pure, type-checked): `outputMilliamps`, `powerEstimate`, `fullWhitePower`
- [x] Wiring tab, Power section: amps now (four times a second, from the frame being drawn), peak since the preset
      started, and full white, per output and in total; values over the fuse, board or supply in red; a note naming
      the model and saying what to do about each problem
- [x] Today's figures (spec model): 50.5 A, 606 W at full white; Tail tube 12.5 A, over the 10 A fuse limit; the total
      just over the board's 50 A. WLED's WS2815 model gives about half (25.2 A)

**How it was checked**
- Module tests for each formula (full white, dark, one colour, brightness, a range; the WS2815 model) and the limit
  flags; page tests for the table, the flags, the note, the live figure following brightness, and the peak resetting
  per preset.
- Six mutations, each asserted to apply, each caught: no standby, brightness ignored, WS2815 model summing channels,
  fuse flag never set (caught by the module test only, since the page test computes its expectation with the same
  function), peak not reset per preset, live figure not updated.

**Lessons**
- WLED's own code changed the numbers: it adds 1 mA standby per LED (48.5 A became 50.5 A, just over the board's
  total), and it has a WS2815-specific model that estimates about half the spec sheet's figure. Showing which model is
  used, and that the other exists, is more honest than one number.
- A test's assumption about the app can be wrong rather than the code: starting a preset applies its own brightness,
  so "dim, then start another preset" didn't test the peak reset until the check used the first sample after the
  start, and a preset known to start dimmer.

**Left open** (item 10 in `ToDo.md`)
- Which terminals feed what (and splitting the Tail), the brightness limiter simulation, a per-preset table of peak
  and average, voltage drop and wire gauge, recommended WLED settings in the export, and meter readings to calibrate.

## 10, part 2. Power per preset (2026-11-30)

**Done**
- [x] `powerOverRun` in `src/power.js` (type-checked): steps an engine that's already set up one WLED frame (23 ms,
      42 fps) at a time and keeps each output's and the total's peak and average, with the limits checked on the peak
- [x] Wiring tab, "Power per preset": a "Measure every preset" button runs each preset for 30 s on a separate engine
      (same LED count and ledmaps, seed 1, the page's brightness for a preset that sets none), one preset per step so
      the page stays responsive. The table lists peak, average and the output with the highest peak, in red over the
      fuse, the board or the supply; a playlist shows its presets' highest peak and their average weighted by `dur`.
      The note names the presets over a limit
- [x] The table is cleared, with a note, when the layout is rebuilt, the brightness changes or the preset list changes
- [x] `seed` added to the engine interface the app may use (`tests/engine-api.test.js`, CLAUDE.md); `installMaps`
      takes the engine to set up
- [x] Today's figures (spec model): Full white 52.0 A (Tail 14.1 A), the only preset over a limit. Section colours
      19.8 A, Drifting sections 14.4 A peak / 10.7 A average, Rainbow 10.3 A, Spiral 4.55 A, Fire 12.8 / 11.2 A, Aurora
      4.90 / 3.81 A, Tour 14.4 / 7.90 A. The Tail tube is the busiest output in every preset

**How it was checked**
- Module test with a stand-in engine (full white on alternate frames): frame count, per-output and total peak and
  average, limit flags. Page tests: one row per preset, Full white equal to the full-white figure, a changing preset
  averaging below its peak, the Tour against its presets, a repeat run identical (seeded), a playlist whose highest
  peak comes second, a preset without `"bri"` at the page's brightness, and the three clears.
- Ten mutations, each asserted to apply, each caught: average over frames − 1, output peak not kept, fuse checked on
  the average, playlist durations ignored, playlist peak from its first preset, no seed, page brightness ignored, and
  each of the three clears removed.
- In a browser (dist served locally): the same figures as the Node run, about a second for all eight presets.

**Lessons**
- The sample Tour happens to start with its busiest preset, so "peak = first preset" passed every test until one
  used a playlist ordered the other way. Check that a test's data can tell the right answer from a plausible wrong one.
- Opening `dist/draco-simulator.html` as a file in the preview pane gives an offline snapshot, without three.js from
  the CDN, so the app doesn't start; serve `dist/` over http to try it.

**Left open** (item 10 in `ToDo.md`)
- The brightness limiter, so the table can also show the figures after WLED dims; recommended WLED settings in the
  export; voltage drop and wire gauge; terminal mapping; the limiter test against WLED's code.

## 10, part 3. The brightness limiter (2026-11-30)

**Done**
- [x] `limiterBri` in `src/power.js`: a port of WLED 16's `initializeABL`, `applyABL` and `applyBriLimit`
      (`bus_manager.cpp`). Total mode: 120 mA kept for the ESP32, every output dimmed by
      `left × 255 ÷ estimate + 1`. Per output: each output's limit less its share of the 120 mA, only the outputs over
      it dimmed. WLED's 16-bit values are kept, overflow included. `powerEstimate` and `powerOverRun` take the limiter
      and estimate each output again from the dimmed frame
- [x] In the bus-layer model, not the engine: WLED dims after rendering, frame by frame, with nothing carried over, so
      the engine and its recorded frames are untouched
- [x] Wiring tab: a Limiter control (Off / Total / Per output) and the limit in mA, as entered in WLED, starting at
      the supply (or the board's 50 A) or the fuse limit. The model is dimmed output by output in the render loop, the
      live figures and the per-preset table are after the limiter, and a note says which outputs it's dimming. Off by
      default and not saved; changing it resets the peak and clears the per-preset table
- [x] Fixed part 1's brightness maths: WLED's video-mode `color_fade` ORs in the lowest bit of a channel above a
      quarter of the brightest; `power.js` added 1. Full white at brightness 128 is 127 per channel, not 128. Presets
      below full brightness read slightly lower: Section colours 19.7 A (was 19.8), Spiral 4.42 A peak (4.55), Aurora
      4.87 / 3.78 A (4.90 / 3.81), Tour average 7.84 A (7.90)

**Today's figures**, Full white: with the limiter at a 50,000 mA total it dims to 245/255 and draws 50.0 A (Tail
13.6 A, still over its fuse); per output at 10,000 mA only the Tail dims, to 71%, and draws 10.2 A, total 48.1 A.
Every effect preset stays under both limits, so the limiter never acts on them.

**How it was checked**
- `tests/cpp/wled_abl_ref.cpp`: WLED's limiter code copied with a pixel buffer in place of the hardware, run on 3,000
  generated cases (1–8 outputs, both modes, limits from 1 mA to 65,535, four strip models, 16-bit overflows). For every
  case the port's dimming per output, the channel sums after it and the current WLED reports match exactly.
- Module tests for each mode's arithmetic and the re-estimate; page tests: off by default, defaults from the config,
  per output dimming only the Tail on the model and in the figures, total dimming every output, the notes, the
  per-preset figures after the limiter, and a change clearing them.
- Thirteen mutations, each asserted to apply, each caught: no ESP32 reserve, no +1, no per-output share, no
  "limit too low" rule, the reported current or an output's estimate not kept to 16 bits, figures not re-estimated,
  the fade adding 1, the model not dimmed or dimmed alike in per-output mode, the live figures or the per-preset run
  ignoring the limiter, and a change not clearing the table. The two 16-bit ones survived until the generated cases
  included strips and limits big enough to overflow.
- In a browser: Full white with the per-output limiter dims the Tail on the model, 10.2 A in red, no console errors.

**Lessons**
- Checking against WLED's own code found a bug in the earlier power model, not in the new code: the per-channel
  "+1" was an OR. Hand-worked expectations in part 1's test had the same mistake, so they agreed with the code. A
  reference compiled from the source is worth more than expectations worked out by hand.
- WLED's limiter settles above its own limit, because it scales an estimate that includes standby current dimming
  can't reduce. The limit to enter in WLED has to be lower than the fuse or board figure; that's for the export item.
- Generated cases only test what they reach: overflow handling passed untested until the generator could overflow.

**Left open** (item 10 in `ToDo.md`)
- Recommended WLED settings in the export, including a cap low enough for the overshoot; meter readings to calibrate.

## 10, part 4. Recommended WLED LED settings (2026-11-30); item 10 complete

**Done**
- [x] `recommendedLimits` in `src/power.js`: WLED's per-output limiter, each output's LED current (`ledma`: the
      config's mA per LED, or 255 for WLED's WS2815 model) and the highest max current (`maxpwr`) that keeps it within
      its fuse once the limiter has dimmed it, found with `limiterBri` and the re-estimate (from the fuse figure down,
      then back up by 1 mA). Checked at full brightness on full white and four uniform colours. Every output gets a
      max current, so each takes an equal share of the ESP32's 120 mA, as WLED would
- [x] Export tab, Outputs: "LED mA" and "Max mA" columns and a note on the WLED settings to tick, why the Tail's max
      current is below its fuse, and full white's total with them
- [x] Wiring tab: a "Recommended" limiter choice, per output with those max currents
- [x] `npm run check-controller` (and `ledSettings()` in `tools/gen-controller-files.js`): `cfg.json` uses the
      per-output limiter (`hw.led.maxpwr` 0), each output's `ledma` matches, and its `maxpwr` is set and no higher than
      recommended (lower is fine)

**Today's figures**: LED current 25 mA for every output; max current 10,000 mA, except the Tail tube at 9,871 mA
(full white 14.1 A dims to 9.97 A; 10,000 would leave it at 10.18 A). Full white with these draws 47.8 A in all, within
the Power-7's 50 A.

**How it was checked**
- Module test: an output over the fuse is capped where it fits and one more mA wouldn't; the fuse figure itself would
  overshoot; an output under the fuse keeps it; the WS2815 model gives 255. Page tests: the Export table equals
  `ledSettings()`, the note names the Tail's cap, and the Recommended limiter leaves no output over its fuse at full
  white. Controller test: the total limiter, a wrong LED current, a missing max current and one over the cap are each
  reported; a lower max current isn't.
- Eleven mutations, each asserted to apply, each caught: no search, no upward pass, the upward pass off by one, the
  WS2815 setting ignored, the Export tab or the Recommended limiter using the fuse figure, and five in the controller
  check (each rule removed, an over-cap value allowed, a lower one flagged).
- In a browser: the Export tab's table and note.

**Lessons**
- The overshoot found in part 3 turned "enter the fuse figure" into a small search, and the test that proves it
  checks both sides: the cap fits, and one more mA doesn't.

**Item 10 complete.** Still waiting outside the repo (under Blocked in `ToDo.md`): meter readings to calibrate the
estimate, which terminal feeds what, the fuses fitted, wire gauge and run lengths, and the power supply.

## 11. Remove the usermod header (2026-11-30)

The owner has no usermod planned; if one comes, it will be designed then, for a particular use. `sculpture_leds.h`
(every LED's position, for custom C++ effects) was made ahead of any use, so it's gone; git history has it.

**Done**
- [x] `sculptureHeader` removed from `src/controller-files.js` and `tools/gen-controller-files.js`;
      `wled-files/sculpture_leds.h` deleted. `npm run gen` writes only the two ledmaps
- [x] Export tab: the "LED positions for your usermod" section removed (`src/page.html`, `src/app/export.js`)
- [x] Tests: the header's checks removed; the ledmap test takes the LED count from the outputs instead of the header
- [x] ToDo: the "Waiting for a usermod" Blocked section removed. README and CLAUDE.md updated

**How it was checked**
- 122 tests pass. New: `wled-files/` must hold only the files `npm run gen` writes, so a stale copy of a dropped
  file fails the build test (proved by putting `sculpture_leds.h` back). A ledmap missing its last LED still fails.
- No mention of the header or usermods left in `src/`, `tools/`, `tests/` or the docs.

**Lessons**
- `npm run gen` writes files but never deletes them, so dropping a generated file needs the folder check above.

## 12. Downloads menu, and remove the Export tab (2026-11-30)

The controller files were spread over three tabs, and the Export tab mostly repeated others or had bugs (a segments
preset with no `"ledmap"`, a default slot that overwrote Full white, and "Send to WLED" on an `https://` page that
can't reach the controller). Downloading works from the published page, so the files went into a menu and the rest
of Export to the tab it belongs to.

**Done**
- [x] "Downloads" button by "Reset view", opening a box tinted with the accent colour, with a "Downloads" title and a ×
      close button so it reads as a popup: `ledmap.json`, `ledmap1.json` and `presets.json` (the Presets tab's JSON,
      warning that uploading replaces every preset), each on its own or all as one `.zip`. A file the controller
      won't use is greyed out with the reason (`ledmap.json` with "ledmap.json installed" off; `presets.json` with
      no presets, one preset, or a JSON error). A line says whether the ledmaps match the repo's `wled-files/` (no
      layout or LedMap change in this browser). Escape closes it; on a phone it takes the tabs' place while open
- [x] `storeZip` in `src/controller-files.js`: files stored uncompressed, with its own CRC-32 and UTF-8 encoder (the
      type checker's ES-only lib has no `TextEncoder`), so the page needs no zip library
- [x] Wiring tab: each output's data GPIO (`OCTA_GPIO`, as read from QuinLED's v4 pinout, marked unchecked), and the
      LED type (WS281x) and colour order (GRB, WLED's default; change it if red and green swap). The Power table has a
      "Max mA" column, and a note says what to set in WLED, as the Export tab's did
- [x] Export tab removed, with the segments export, "Include colours", "Send to WLED" and the controller address
      field. The LedMap tab's notes say "/edit on the controller" instead of the address
- [x] Presets tab: "New preset" with the old split choice adds the sculpture split into named segments (solid white,
      to finish in WLED) at the next free number, with `"ledmap": 0` and the other 32 segments cleared, and runs it.
      "Each strip" only without ledmap.json. Refused with a JSON error or a single preset in the box
- [x] The stale-numbering note on the Presets tab points to "Update numbering" instead of re-exporting
- [x] Docs: README (the Downloads button, Wiring, Presets), CLAUDE.md (`export.js`; the never-tested list loses the
      "Send to WLED" button, `psave` and the API-command paste, all gone with the Export tab), `controller/README.md`,
      `check-controller` and `gen-controller-files` comments

**How it was checked**
- New `tests/downloads.test.js`: a zip reader written from the format (central directory, local headers, CRCs checked
  with Node's `zlib.crc32`) opens `storeZip`'s output, with UTF-8 text; the menu's ledmaps equal what `npm run gen`
  writes and `presets.json` the JSON box; "Download all" holds the same files; unused files are greyed out and left
  out of the zip; the repo note follows a LedMap change; Escape; the Wiring GPIO and note; no Export tab; "New preset"
  for each split (names, next free number, `"ledmap"`, 32 segments, slot 1 untouched, it runs with no stale-numbering
  note), strips with their directions, and the two refusals. The Export-table test now checks the Power table.
- 24 mutations, each asserted to apply, each caught: four in the zip, eleven in the menu, Wiring and Power figures,
  and nine in "New preset" and the menu's refresh.
- In a browser at desktop and phone width: the menu, its note, the Wiring and Power tables. The download buttons
  weren't clicked there (that would save files on this machine); the tests read what they produce.
- 130 tests pass.

**Lessons**
- The menu missed a JSON error in the presets box: `loadText` returned early on an error, before refreshing it. A test
  that set a bad JSON found it.
- On a phone the panel is half the screen: a menu above the tabs either pushed its last button out of reach or was
  squeezed to nothing, so there it replaces the tabs while open.

## 13. Power tab, after Presets (2026-11-30)

The Wiring tab did two jobs, how the sculpture is connected and what it draws, and power had grown to most of it.
Power measures the presets running on the LEDs as wired and mapped, so its tab comes after Presets. Tabs now:
Layout · Wiring · LedMap · Presets · Power · View.

**Done**
- [x] Power tab between Presets and View: "Current draw" (amps now, peak, full white, per output, the Max mA column,
      the limiter and its WLED note) and "Power per preset". Wiring keeps the outputs and Reels and cuts. Element ids
      unchanged, so the app code and the power tests needed no change beyond wording
- [x] Wording: the Wiring note points to the Power tab for the LED and max current; the "Save brightness to preset"
      tip, comments in `ui.js`, `presets.js` and the tools, README (a Power row in the tab table), CLAUDE.md and
      `controller/README.md`
- [x] Tab bar: each tab sizes to its label (it was equal widths), with a little less padding on a phone, so six fit

**How it was checked**
- Page test: the tab order; the Power tab holds the current draw, limiter and Power per preset, and Wiring none of
  them; the Wiring note points to the Power tab; the live figures update while the Power tab is hidden. Four
  mutations caught (no tab button, the groups not in a Power pane, the old note, the old heading).
- In a browser at desktop and phone width. With equal-width tabs, "LedMap" and "Presets" were clipped on a phone;
  fixed as above, and nothing is clipped now.
- 131 tests pass.

## 14. LED settings as data, and the fragment push will send (2026-11-30)

The ledmaps and presets only work if the controller's LED settings match the build. Those were typed into WLED by
hand, and the board facts were a constant in the app. Now they're data, and `npm run gen` writes the part of
`cfg.json` that holds them, for item 16's push.

**Found first** (WLED 16.0.1's code, and QuinLED's and Worldsemi's documents; also in CLAUDE.md and item 16):
- A POST to `/json/cfg` changes only what's sent and saves; `hw.led.ins` rebuilds every output (no reboot) and
  reloads `ledmap.json`; `def.ps` is the boot preset. An output sent without a `pin` is dropped, and every output
  field left out goes back to its default, so push has to lay the repo's fields over the board's own outputs. Never
  send `hw.led.matrix` (2D). Each config post clears ESP-NOW linked remotes
- Dig-Octa v4 data pins: GPIO 1–5, 12, 13, 14 (QuinLED's pinout guide, read from its HTML). WS2815B: GRB (datasheet)

**Done**
- [x] `src/sculpture.json`: a `controller` section (`gpio` for the 8 outputs, `gpioConfirmed` false, `ledType`
      "WS281x", `colourOrder` "GRB", `bootPreset` 8, the Tour), checked by the config check (8 pins, ESP32 range, each
      once; known type and order; boot preset 1–250 or null). Replaces `OCTA_GPIO` in `src/app/ui.js`
- [x] `cfgLedJson` in `src/controller-files.js` and `wled-files/cfg-led.json` (`npm run gen`): `hw.led.total`, the
      per-output limiter (`maxpwr` 0), and per output its start, length, pin, type (22), order (0), `rev` false,
      `skip` 0, `ledma` and `maxpwr` (`recommendedLimits`); `def.ps` only once a boot preset is chosen. Only the fields
      the repo owns: no `matrix`, no `drv`/`freq`/`rgbwm`/`ref`/`text`, nothing from the network settings
- [x] Wiring tab: "LED settings for WLED", that text with a Copy button and a note (enter it in WLED's LED
      preferences or let push set it; pins not yet checked; boot preset or none). The Wiring note's LED type, colour
      order and "not yet checked" come from the section. The Presets tab marks the boot preset "at power-on"
- [x] `check-controller`: each output's pin, LED type (missing = 22, as WLED reads it) and colour order (the low
      nibble; the high one is a white swap), and the boot preset once chosen; `checkController(dir, ctl)` takes a
      controller section for tests
- [x] `tests/harness.js`: `loadPage({ controller })` lays values over the config's controller section
- [x] Docs: README, CLAUDE.md, `controller/README.md`

**How it was checked**
- Tests: the config check's controller mistakes; the Wiring text equals `wled-files/cfg-led.json`, matches the
  Wiring table, has a pin on every output and only the owned fields; a chosen boot preset reaches the text, the note
  and the Presets tab; the WLED code tables agree between `sculpture-check.js` and `controller-files.js`;
  `check-controller` reports a wrong pin, type and colour order, ignores the white-swap nibble and a missing type,
  and checks the boot preset only once one is chosen. 136 tests pass.
- 26 mutations, each asserted to apply, each caught (eight in the fragment, gen, seven in the config check, six in
  `check-controller`, four on the page).
- In a browser: the Wiring tab's new section.

**Boot preset and the Tour** (owner's choice, same day): the board starts on the Tour (`controller.bootPreset` 8),
and the Tour now plays its five presets (3–7: Drifting sections, Rainbow down the chain, Spiral, Fire tubes, Aurora
colourwaves) for 2 minutes each (`dur` 1200: WLED counts tenths of a second), instead of 12–15 s. The sample fixture
was re-recorded (one line, the Tour). "Update numbering" used to skip playlists, so a browser's saved copy of the old
Tour would have kept the old timing: it now replaces a sample playlist that matches an earlier built-in version
(`PLAYLIST_HISTORY` in `src/app/presets.js`) and keeps an edited one. Tests: an old Tour is refreshed on load, an
edited one and a playlist with another name are kept, the Tour's timing, and the boot preset in `cfg-led.json` and
`check-controller` (four mutations caught). The Tour's Power per preset average now weights its presets equally;
the weighting itself is still tested with unequal durations. 137 tests pass.

**Left open**
- The pins and colour order on the real board and strip (Blocked, "Waiting for the controller").
- Adding the section changed the config's fingerprint, so a layout saved in a browser by an earlier build is offered
  (Restore) rather than restored.

## 15. Presets in the repo (2026-11-30)

For the repo to be the source of truth for the controller, the presets had to live in it, not only in a browser.

**Done**
- [x] `presets/presets.json` reseeded from the current samples (owner's choice): the old file was the first
      prototype's (old slots, old LED numbering, the old fast Tour). `presets/README.md` says how changes get in:
      edit in the page (or paste the controller's presets there), save the Downloads menu's `presets.json` over it,
      rebuild
- [x] The build checks it (`checkRepoPresets` in `tools/build.js`: the page can parse it, and it's a whole
      presets.json) and puts it in the page as `REPO_PRESETS`
- [x] A first visit starts from it (falling back to the samples if there's none). A browser with its own presets
      keeps them; when the repo's copy has changed since the browser took or turned it down, the Presets tab offers
      it ("Use the repo's" / "Keep mine"), naming the presets that differ. Compared after "Update numbering", with
      `samePreset`, so old numbering and WLED's re-save quirks don't count. Which repo copy was taken is kept under
      a new key, `sculpture-preview-presets-repo-v1`; the presets key is unchanged. "Use the repo's presets" button
- [x] `samePreset` in `src/preset-json.js`: the same fingerprint and the same numbering
- [x] `check-controller` compares the controller's presets with the repo's, slot by slot: only on the controller (a
      push would remove it), missing from it, or different
- [x] Tests run without the repo's presets (`loadPage` sets `REPO_PRESETS` to '' unless given `repoPresets`), so
      editing the file doesn't break unrelated tests. The engine-frames test re-records the presets in its own
      fixture, no longer `presets/presets.json`
- [x] Docs: `presets/README.md`, README, CLAUDE.md (where the owner's presets live; the new storage key),
      `controller/README.md`

**How it was checked**
- New `tests/repo-presets.test.js`: the build carries the file; a first visit starts from it and remembers the copy;
  the build refuses an unreadable file or a single preset; no repo presets falls back to the samples; a browser's own
  presets are kept, the same ones taken quietly, a different repo copy offered with the differing names, "Keep mine"
  not asked again until the repo changes, "Use the repo's" loading and saving it; old numbering isn't a change;
  `samePreset` against a WLED re-save, a moved segment and a changed setting; `check-controller`'s comparison.
  145 tests pass.
- 15 mutations, each asserted to apply, each caught.
- In a browser: a fresh visit starts from the repo's presets; a browser with Spiral changed is offered the repo's
  ("1 differs … (Spiral)"), and "Use the repo's" loads and saves them. The engine-frames fixture re-records unchanged.

**Afterwards, same day (owner's request): one preset button.** New presets come in only by pasting into the JSON
box, so the Presets tab's buttons became one, "Revert" (to the repo's presets, or the samples if the repo has none;
it asks first when the box differs, and says what it reverted to). Gone: "Update numbering" (the renumbering now
also runs by itself after a layout or ledmap change while the page is open, not only on load; the spiral setting
doesn't move any segment, so it doesn't need it), "Use the
repo's presets" (Revert does it), "Replace with sample presets", and item 12's "New preset" with its split choice.
The stale-numbering note now says segments are renumbered automatically when their names match a part. Tests:
Revert asks only when changes would be lost and keeps the box if told no; the tab has only that button; a longer
Head moves Body 1's start in the presets by itself; the round-trip history test relies on that renumbering instead of
"Replace with sample presets". Six mutations caught. One intended change in `page-frames.json`: "Rainbow down the
chain, no ledmap.json" was recorded with the preset still numbered for the ledmap; it's now renumbered for the
wiring order when ledmap.json is turned off, so that case was re-recorded (the only one that changed).

**Afterwards: the Downloads menu compares the presets too.** Its note said only whether the ledmaps match the repo's
`wled-files/`; it now also says whether the presets it would save match `presets/presets.json` (naming the ones that
differ, with "save them there first if they're the ones to keep"), or that the repo has none yet, and says nothing
about presets it can't offer (a JSON error, an empty box). Same comparison as the repo-presets offer. Test and three
mutations caught; a fourth showed a redundant guard, now removed.

**Afterwards: the Wiring tab's LED settings no longer look like a file.** "LED settings for WLED" showed the
`cfg.json` text with a Copy button, though there's nowhere in WLED to paste it (LED Preferences is a form). Now it's
"What push will set": a note saying where each value to type by hand is (start, length and GPIO in the outputs
table, LED type and colour order, the Power tab's limiter and currents, "Apply preset 8 at boot"), and the
`cfg.json` text folded under "Show as cfg.json" for reference, with no Copy button. Tests updated; three mutations
caught.

**Afterwards: the page starts on the Tour.** The owner left the page open expecting the Tour to move on; it never
did, because the page opened on its own default, preset 4 (Rainbow), not the controller's boot preset. The page now
starts on `controller.bootPreset` (the Tour), as the board does, and falls back to preset 4 only without one. Tests:
the page opens on the Tour, still on step 1 at 119 s and on step 2 just after 2 minutes; without a boot preset, the
old rule (one mutation caught). The page-frames recordings now start with no boot preset, as recorded: running the
Tour first uses up the engine's seeded random numbers differently (as WLED's single random generator would), which
changed Spiral and Aurora's frames without anything being wrong.

Then (owner's request) the Tour starts at preset 4: `ps` is 4, 5, 6, 7, 3 (Rainbow down the chain, Spiral, Fire,
Aurora, then Drifting sections), still 2 minutes each. The previous Tour went into `PLAYLIST_HISTORY`, so saved copies
of it are refreshed; the sample fixture and `presets/presets.json` (still the samples) were re-recorded, one line each.
Tests: the page opens on Rainbow and is on Spiral after 2 minutes; the previous Tour is refreshed (dropping it from the
history fails that test).

**Lessons**
- The offer first said "1 differ"; the browser check caught it.
- Building the repo's presets into every page test would have made the owner's preset edits break unrelated tests:
  tests opt in to them instead.

## 16. Push and pull files to and from the controller (2026-11-30)

The repo is the source of truth for the Octa; these send it there and bring the controller's files back to check.
The controller isn't bought yet, so they're tested only against a stand-in WLED server.

**Found first** (WLED 16.0.1's `wled_server.cpp`, now in `npm run fetch-wled` with `wled.cpp`): files go up as a
multipart `POST /upload` (the part's filename is where it's saved) and come down from `/edit?func=edit&path=/<file>`
(404 if missing; `/edit?func=list` lists them). WLED itself refuses `wsec.json` there (403) and leaves it out of the
list. A settings PIN makes `/edit` and `/upload` answer 401. Uploading `cfg.json` reboots the board (push never does);
a ledmap upload reloads nothing, but setting the outputs does (item 14), so push sets them last.

**Done**
- [x] `tools/wled-client.js`: list, read, upload and set part of `cfg.json`, with an 8 s timeout and plain messages
      for an unreachable address, a PIN-locked controller and a refused request. It refuses `wsec.json` whatever WLED
      would allow
- [x] `npm run pull -- <address>` (`tools/pull.js`): `cfg.json`, `presets.json` and both ledmaps into `controller/`,
      all read before any is written (a failure partway leaves the folder as it was), then `check-controller`
- [x] `npm run push -- <address>` (`tools/push.js`): reads the board first and builds the plan: the three files the
      Downloads menu offers, each new, replacing, or already the same; the LED settings laid over the board's own
      outputs (the repo's fields over the rest, so `drv`, `freq` and the like keep the board's values; the board's own
      pins while the GPIO is unconfirmed; outputs past the sculpture's removed); the presets on the controller it
      would replace (`comparePresets`, now shared with `check-controller`). Shows every change, old and new, and asks
      (`--yes` to skip; without a terminal it won't ask, it refuses). Uploads the files, then sets the LED settings.
      Nothing to send: says so and asks nothing
- [x] Docs: README (scripts, files), CLAUDE.md (commands; push and pull on the never-tested list), `controller/README.md`.
      ToDo: the optional page buttons and a `--take-presets` for pull went to a new item 17

**How it was checked**
- `tests/push-pull.test.js`, against a stand-in WLED (an HTTP server with WLED's endpoints and its behaviour where it
  matters: `wsec.json` refused, a posted `ins` rebuilding the outputs and dropping any without a pin, a settings PIN,
  a refused upload, a refused config, a failing download): pull's files and its check; the client refusing
  `wsec.json`; unreachable, locked and half-failed pulls writing nothing; push sending nothing until confirmed, with
  every expected line in its plan; the uploads then the LED settings, in that order; the network settings, `wsec.json`
  and the board's pins and drivers untouched; nothing to push the second time; confirmed pins set; a refused upload
  stopping it before the settings; a refused config reported; the files equal to the Downloads menu's. 154 tests pass.
- 19 mutations, each asserted to apply, each caught (one only after a test with the controller refusing the LED
  settings was added).
- From the command line: no address, an unknown host and a refused port each give a plain message.

**Left open**
- Trying them on the Octa (Blocked, "Waiting for the controller"), then taking them off CLAUDE.md's never-tested list.
- Item 17: push and pull from the page; pull's presets straight into `presets/presets.json`.

## What the Default palette really is (2026-11-30, owner's request)

Not a ToDo item: the designer called Lighthouse's Default palette "Default (Party)", but with Default WLED gives an
effect that asks for colour 1–3 the segment's own colour instead (`FX_fcn.cpp` `color_from_palette`: palette 0 and
`mcol` < 3 returns the colour). So Lighthouse with Default draws its Fx colour, not Party.

**Done**
- [x] `defaultUse(fx)` in `src/app/presets.js` finds what Default gives each effect by running it on a small seeded
      segment: against its own default palette, and with a different Fx colour. 'colours' (most effects: Lighthouse, Sine,
      the bouncing ones…), 'palette' (Fire 2012, Twinkle, Scanner, Pride 2015…) or 'wheel' (Rainbow, Colorloop, Juggle,
      Pacifica…). Through the engine's interface only (`WLED.Sim`, `applyState`, `tick`, `render`), cached per effect
- [x] The designer's palette picker, its swatch and the segment rows, and the Presets tab's "Segments now", say
      "Default (segment colours)" (swatch: the colours the effect uses), "Default (colour wheel)" or "Default (<palette>)".
      This also closes the known gap where "Segments now" showed Rainbow's palette as "Default (Party)"
- [x] The Palette label's hover help explains Default
- [x] Revert on the Presets tab also throws away an unsaved design (owner's request), asking first when there is one
      (even if the presets themselves match the repo's); the reverted presets run, and the designer starts afresh

**How it was checked**
- `tests/design.test.js`: Lighthouse → segment colours (and its swatch and row), Fire 2012 → Default (Fire), Rainbow →
  colour wheel, and "Segments now" for Rainbow down the chain. Forcing every effect to 'palette' fails it.

## Bouncing Balls, Popcorn and Drip (2026-11-30, owner's request)

Not a ToDo item: the owner asked for a bounce effect. WLED has three, none of them ported, so the designer didn't offer
them and the preview drew them as "approx.".

**Done**
- [x] `src/wled-engine.js`: `FX[91]` Bouncing Balls, `FX[95]` Popcorn, `FX[96]` Drip, line by line from WLED 16.0.1's
      `mode_bouncing_balls`, `mode_popcorn` and `mode_drip` (1D: one strip per segment). Their float state is kept in
      `Float64Array`s, rounded with `Math.fround` where WLED stores a float, and Drip's integer fields truncated as their
      C types do. 50 effects are now ported; the designer offers 49 (not Copy Segment)
- [x] One-line descriptions in `src/fx-descriptions.js` (the designer's test requires one for every ported effect)

**How it was checked**
- `tests/bounce-effects.test.js`, seeded on a 60-LED segment: balls land at the start and leap more than halfway up, with
  more balls at a higher Intensity; popcorn pops at least halfway and falls back; Drip's source is always lit, drops fall
  through the middle and splash at the start; Overlay leaves the background alone. Breaking each effect once (no source
  drop, no pops, balls stuck at 0, Overlay ignored) fails a test.
- `tests/engine.test.js` runs every ported effect in many segment settings without bad pixels, now these three too.

**Left open**
- Not frame-checked against WLED's own C++ (the reference tests cover maths and palettes, not effects).
- They suit the Hubs by height map: the balls, kernels and drops then move up and down each vertebra.

## 19. Two more ledmaps: Spine and Hubs by height, and the Tour in slot 3 (2026-11-30)

Two maps added to Body order and Spiral, each with a sample preset that shows it off. Additions, not replacements: Body
order stays `ledmap.json`, the only map where "All tubes" and "All hubs" are single segments.

**Done**
- [x] `src/ledmaps.js`: `makeSpineMap(M)` (`ledmap2.json`): Head, Hub 1, Body 1, … Hub 4, Tail, each hub ring between
      its two tubes, tubes as rings, hubs from the top fin. `makeHubHeightMap(M)` (`ledmap3.json`): Body order with each
      hub ring sorted by height (millimetres), the two sides at the same height next to each other (owner's choice:
      each hub on its own, not all four by one shared height). Body order's tube and hub code is shared (`tubeRings`,
      `hubRing`), and Body order's output is unchanged
- [x] The page's maps are one list, `MAPS` in `src/app/export.js`: the engine installs maps 1–3 always (map 0 only with
      "ledmap.json installed"), the LedMap tab shows each with its blocks and a description, and the Downloads menu,
      `npm run gen`, `push`, `pull` and `check-controller` (`LEDMAP_FILES`) handle all four files
- [x] Parts by map: the renumbering looks a preset's parts up by its own `"ledmap"` (`partsForMap`): Spine has its own
      (the tube and hub names at Spine's places, and Sculpture; no All tubes or All hubs), Hubs by height has Body order's.
      The designer's Ledmap list offers both, with each map's description under the list (owner's request), and a map
      switch moves the parts both maps share to the new map's places
- [x] Samples: 9 "Spine flow" (a Sine wave in the Sherbet palette over the whole Spine, Speed 128, Scale 4: the owner's design, first Pacifica) and 10 "Rising hubs" (Fire 2012 up each hub on Hubs by
      height, a dim ember-red Lighthouse beam sweeping the tubes at Speed 37, Fade rate 178: the owner's design, first Breathe), added to the end of the Tour at 2 minutes each. The old Tour is in
      `PLAYLIST_HISTORY`, the new samples' fingerprints in `SAMPLE_HISTORY`; `tests/fixtures/sample-presets.json` and
      `presets/presets.json` re-recorded (they were identical, and still are)
- [x] The Tour moved to slot 3 (owner's request: presets 1 and 2 are for debugging on the real build), swapping with
      Drifting sections, now in 8; the Tour plays 4 to 10, the same looks in the same order, and is the boot preset
      (`controller.bootPreset` 3, so `cfg-led.json` changed). Saved presets with the built-in Tour still in 8 get the two
      swapped on load (`moveTour`); an edited Tour, or anything of the owner's in 3, is left alone, and a sample playlist
      is never refreshed into one that lists itself
- [x] A refreshed Tour brings in the samples it lists that a browser's saved presets lack (9 and 10 here), into their
      own slots if free and no preset has the sample's name. Before, the Tour was updated to list 9 and 10 while the
      presets themselves were missing, so the last two steps pointed at nothing (found by the owner)
- [x] Found on the way and fixed: Save as new kept the source's name, so a copy of a sample was taken for an old copy of
      that sample on the next load and replaced. A copy now gets a free name ("Section colours 2", said in the note).
      And a sample saved on another map was renumbered from the sample's own segments; a sample's name now only counts on
      the sample's map

**How it was checked**
- `tests/ledmaps.test.js`: both maps are permutations; Spine's blocks hold Body order's LEDs in Spine's order; Hubs by
  height keeps every block where Body order has it and each hub rises, with both sides in its lower half. Breaking the
  height sort fails it.
- `tests/design.test.js`: the Spine part list, a Body → Spine switch moving the parts and surviving a reload, All tubes
  flagged on Spine, nothing flagged on Hubs by height, the LedMap tab's blocks, the map descriptions, the copy's name.
  Looking Spine parts up in Body order instead fails two of them.
- Downloads, controller-files, push/pull tests extended to four ledmaps; `tests/page-frames.test.js` records Spine flow,
  Rising hubs and Rising hubs without ledmap.json (the old cases unchanged).
- In the browser: Rising hubs' flames climb each hub ring from the bottom.

**Lessons learned**
- The same part names at different places in different maps need a per-map lookup; the renumbering had relied on every
  name meaning one range.
- The Tour lists slots, so adding samples or moving the Tour touches every test that assumed a slot (the first free
  one, the Tour's own). And updating a playlist sample without the samples it lists leaves it pointing at nothing:
  a playlist and the presets it lists have to be brought up to date together.

**Left open**
- Not tried on the real controller (nothing is): loading `ledmap2.json` and `ledmap3.json` from a preset.
- "All hubs" on Hubs by height rises one hub after another; all four at once needs a segment per hub.

## 18. Preset designer (2026-11-30)

A Design mode for building one look at a time by eye on the live model, and saving it as a preset. Spec:
`docs/superpowers/specs/2026-11-30-preset-designer-design.md`. The header's button toggles Design / Config; Design swaps
the tabs for the designer.

**Done**
- [x] Data: `extract-wled-data.py` also emits `WFX_DATA` (each effect's metadata string from `FX.cpp`, checked with
      `--check` like the palettes). `info()` gained `fxdata` and `palx` (palette gradient stops, as WLED's `/json/palx`).
      `src/fx-meta.js` (`fxMeta`, `fxDefaults`) turns a metadata string into the controls an effect uses, with WLED's labels
      and defaults; `src/fx-descriptions.js` holds the project's own one-line descriptions
- [x] `src/preset-design.js`, pure preset editing: kept segments (anything the designer can't show is kept as is), `setPart`,
      `setEffect`, `setColour`, `addSegment`/`canAddSegment`, `removeSegment` in place, `switchMap`, `newPreset`,
      `nextFreeSlot`, `saveInto`, `saveAsNew`. Segments are only ever the named parts, so `fixNumbering` can repair them
- [x] `src/app/design.js` (the `#modeBtn` Design / Config toggle, state, picker, storage, saving) and `src/app/design-ui.js` (the pane's controls):
      effect list limited to the ported effects (46: all 47 but Copy Segment) with descriptions, palettes with swatches, only the controls an effect
      uses under WLED's labels, colour slots where used. Save writes the slot back; Save as new takes the next free slot
      and appends it to the Tour. The draft is stored under `sculpture-preview-design-v1` (`{ draft, slot, base, needsPart }`),
      survives a reload and keeps playing in Config mode
- [x] Reset view moved to the View tab's "Reset" button; double-clicking the model resets the camera too
- [x] Owner's requests after the first review: Save, Save as new and Discard changes sit at the top of the designer; the
      picker is labelled "Preset" (first option "New preset", also the default name); the Segments heading explains on hover
      why segments can't be reordered (their order is WLED's numbering: later segments draw on top, and Copy Segment finds
      its source by number)
- [x] Hover help on every label, button and segment row in the designer, including the sliders and options built for each
      effect (which WLED control each is; the effect's description says what it changes). `ui.js`'s tooltips are now one
      delegated handler, so controls built after startup get theirs too
- [x] `fixNumbering` keeps a deliberate grouping on presets that aren't samples (samples still take their own numbering): a
      `grp` that covered its whole segment becomes the part's new length (a hub flaring as one ring stays whole when its LED
      count changes), and a whole multiple of the part's `grp` is kept (the Tail's rings two at a time). Any other `grp` is
      reset to the part's, as before. The designer's open draft follows the same rule after a layout change
- [x] How a look reaches the controller: Save in the designer, then Downloads, `presets.json` into `presets/`, then `npm run push`
      (README)

**How it was checked**
- `tests/preset-design.test.js` (the pure editing) and `tests/design.test.js` (the designer in jsdom: picker, controls per
  effect, map switching, draft across reloads, Save, Save as new, the Tour). `tests/types.test.js` covers the three new modules.
  Each task's reviewer ran it; mutations were applied and caught as in the other items.
- `python3 tools/extract-wled-data.py --check` matches WLED; `tests/engine-api.test.js` still holds (the app reads WLED's
  data only through `info()`).

**Lessons learned**
- Descriptions first written from effect names alone were wrong for 11 effects (Twinkle, Heartbeat, Plasma, Flow, Scanner,
  Rainbow, Loading, Sparkle+, Chase 2, Meteor, Sweep) until each was checked against the engine's code. Check against the code.
- WLED's third custom-colour slider (`c3`) runs 0 to 31, not 0 to 255; the first version used 255.
- `tests/engine-api.test.js` forbids `WPAL_`/`WFX_` outside the engine, so palette swatches had to come through a new
  `info().palx` instead of reading the palette tables. The interface grew; the app didn't reach around it.
- A reload in the middle of a map switch must keep the "needs a part" flags (`needsPart`), or ranges from the other map
  become saveable. They are stored with the draft.
- The picker must ask before dropping unsaved work; the first version dropped it silently.
- A renamed copy of a sample lost its hand-tuned grouping (the Tail's doubled rings, the hubs lit as one) on the next load:
  the renumbering reset every `grp` to the part's. Keeping a deliberate grouping has to be a rule in `fixNumbering`, and it
  has to follow the part's new length, not freeze the old number, or it breaks when real LED counts land.
- Tooltips bound once at startup miss controls built later (the designer rebuilds its sliders per effect); one delegated
  handler covers both.

**Left open** (user-visible minors, deferred in review)
- Some effect descriptions are loose: Running Dual (the second colour in colour 3 only without a palette), Plasma ("Phase"),
  Gradient (fading into the background only by default), Sine ("Scale" is ambiguous; higher means more waves)
- Save as new leaves a playlist's `transition` array as it was, and a `dur` longer than `ps` misaligns
- A colour slot given as an 8-digit hex loses its white when the colour picker sets it
- Editing the JSON box while a draft is playing restarts the draft
- A double-tap on a touch screen resets the camera
- If the strips per tube change, a kept multiple of the part's grouping means a different number of rings
- The Design/Config button relabels and also sets `aria-pressed`, which is confusing to screen readers; `#collapse`'s
  `aria-controls` leaves out the designer pane; clicking an editable row doesn't clear a Wiring highlight
- Not tried on the real controller (nothing is: see CLAUDE.md)

## Inches, and strips to 1" from each tube end (2026-11-29, owner's request)

Not a ToDo item: two changes the owner asked for.

**Done**
- [x] `src/sculpture.json` and the Layout tab use inches for every length (section lengths and radii, strip radius,
      ring inset, height, hub rim and fins). Density and wrap stay per metre, like the strip's spec. The model still
      works in metres: `buildModel` converts with `layoutInMetres` / `hubInMetres` (`IN = 0.0254`). The strip total
      shows in feet; the spiral note in inches. The config check's ranges are in inches. The browser's saved-layout key
      is now `sculpture-preview-layout-v2` (v1 held metres)
- [x] `layout.stripEndGap` (1"): strips run from 1" after each tube's start to 1" before its end, on every tube. The
      owner confirmed the Tail's PVC tube runs to the tip (it holds the tail up), so the Tail is treated like the others
      and the old rule (strips follow the taper past the end of a shorter PVC tube) is gone; the PVC tube is drawn the
      full length of each section
- [x] New estimate: 2,133 LEDs (was 1,941), 117 ft of strip; per strip Head 86, Body 1 122, Body 2 116, Body 3 80,
      Tail 188. Full white 55.5 A (spec model); the Tail output 14.7 A

**How it was checked**
- The conversion first, alone: with exact inch values (m ÷ 0.0254), every generated file and all three recordings
  were bit-for-bit identical to before. Rounding the estimates to 0.01" then moved three counts by one LED, because the
  old code scanned each tube in 1 cm floating-point steps; the 1" change replaced that scan.
- After the strip change, the samples' fingerprints (which ignore numbering) were unchanged: same content, renumbered.
  `page-frames.json` and `sample-presets.json` were re-recorded as intended changes; `engine-frames.json` didn't change.

**Lessons**
- Prove a unit conversion separately from rounding: exact values showed the conversion is right, so the count changes
  could be put down to rounding and a fragile scan, not a conversion bug.
- A rename can miss a use: `legCm` appeared twice, and the second use broke the LedMap tab's Spiral view. The test that
  compares the page's exports with the generated files caught it (the Spiral map silently stayed on Body order).
- Unit changes touch saved state: the browser's saved layout held metres, so its storage key changed rather than
  misreading old values as inches.

**Left open** (in `ToDo.md`, Blocked)
- The Tail tip's radius (0.79" in the config) is narrower than the 4" tube that now reaches it; needs measuring.

**Follow-up, same day: whole inches.** At the owner's request every inch value in `src/sculpture.json` was rounded to a
whole number (e.g. Head 59.06" → 59", strip radius 3.15" → 3", ring inset 5.91" → 6", Tail tip 0.79" → 1"), and the
Layout tab's inch inputs now step by 1" (the config check's strip radius minimum is 2"). New estimate: 2,126 LEDs,
116 ft; per strip Head 86, Body 1 123, Body 2 117, Body 3 80, Tail 188; hubs 100, 91, 81, 72; full white 55.3 A. The
samples changed only in numbering; `page-frames.json` and `sample-presets.json` were re-recorded. One test's tolerance
was too tight for rounded display values (a cell shows 1 decimal above 10 A), and now allows 0.05 A per output.

**Follow-up, same day: wrap removed.** At the owner's request the Layout tab's "Wrap" slider (strips spiralling around
the tube, in turns per metre) is gone, along with `layout.turns` in `src/sculpture.json`, its config check, and the
helix maths in `buildModel`: the strips run straight along the battens. Wrap was 0, so nothing changed: `dist/wled/`
and every recording were identical without re-recording.

**Follow-up, same day: Layout tab hover tips and a Hubs section.** Every Layout tab label now has a hover
description, like the View tab's (`data-tip`), including the totals and the section table's headings; a test checks
every label has one and that hovering shows it. Writing them found a mislabelled total: "segments" showed the number of
Octa outputs, so it now says "outputs". A new Hubs section has a radius for each hub (`layout.hubRadius`, whole
inches from the centre to the rim between the fins, checked 4–40"), empty meaning the size from the fabric (shown as
the input's greyed placeholder: 15, 16, 14 and 13" today; the sizes are 15.47–13.47", fabric radius + 0.47" gap +
1" rim, so they round down); Ring inset moved there. A hub's radius sets its outline and
its LED ring (Hub 2 at 20" grows its ring from 100 to 134 LEDs). With no radius set, nothing changed (`dist/wled/`
identical). Five mutations were each caught.

**Follow-up, same day: the hubs set the tubes' size.** At the owner's request the hub radii are set values
(`layout.hubRadius`: 15, 16, 14, 13", today's sizes rounded) and drive everything else: the fabric meets each hub at its
radius less `hub.rim`, so the two tubes either side of a hub end at the same radius, and changing a hub reshapes the
hub, its LED ring and both tubes. Sections keep only the nose radius (Head `r0`) and the tail tip (Tail `r1`); the
config check refuses a joint radius on a section and names the hub that sets it. The Hubs inputs now hold values (no
"empty means automatic"; an empty box is ignored); saved layouts in the browser moved to a v3 key. The old 0.47" gap
between the fabric and the hub rim went, so the hub rings are a few LEDs smaller: 96, 86, 77, 67; total 2,108 LEDs,
115 ft, 54.8 A at full white. Samples only renumbered; `page-frames.json` and `sample-presets.json` re-recorded. Four
mutations each caught. Two test failures on the way were the tests' own: a pattern that missed a section renamed
earlier in the same test, and float noise from converting inches to metres and back (the model now rounds the inch
values it reports to a millionth).

**Follow-up, same day: tab order.** The tabs now run Layout, Wiring, LedMap, Presets, View, Export (Layout first,
since it drives everything), and the page still opens on Presets; the panes are in the same order in
`src/page.html`, and the README's table follows. A page test checks the order, that only Presets is selected and
visible on load, and that switching works; marking Layout selected instead fails it.

**Follow-up, same day: reels to order.** The Layout tab's totals gain "reels": the fewest 5 m (300-LED) reels that hold
every tube strip and hub ring in one piece, no joins (`src/reels.js`, `layout.reelMetres` in the config). Its tooltip is
the cutting list, naming each piece, and says whether joining offcuts could save any. Largest-first packing needed 9
reels for today's pieces; an exhaustive search (quick for a few dozen pieces, with largest-first as the fallback if it
ever runs long) found 8, which is also the minimum with joins (2,108 LEDs ÷ 300). Lesson: check a "good enough"
heuristic against the exact answer when the exact answer is cheap; here it saved a reel. Four mutations each caught.

**Follow-up, same day: a cutting list in the Wiring tab.** The cuts moved from the "reels" tooltip into a "Reels and
cuts" table on the Wiring tab: one row per piece (name, LEDs, length in inches), grouped by reel, with each reel's
offcut, and a note with the total left over (292 LEDs, 16 ft today) and advice to count LEDs rather than measure. One
`reelPlan()` feeds both the Layout total and the table. A test checks every strip and hub ring is cut exactly once,
lengths follow the LED count, and pieces plus offcut fill each reel; three mutations each caught.

**Follow-up, same day: the Spiral map explained, and 5 rings per strip.** The LedMap tab's Spiral description was
rewritten around what you see: a light path that corkscrews down the body, running along one strip for N rings then
stepping to the next, with "ring" defined (the LEDs at the same point along a tube, one per strip) and which segments to
use. "Rings per strip" got a hover tip, and the step and turn lengths are worked out unrounded (3.3" and 9.8" at 5).
The default (`maps.spiralRingsPerStrip`) is now 5, a tighter corkscrew; only the Spiral recording changed and was
re-recorded.

**Follow-up, same day: supports in the View tab.** Poles and guy lines have their own "Supports" section with a
checkbox each (they were one "Show poles and guy lines" box): the model keeps the guy lines in their own group
(`M.guys`) next to the poles (`M.structure`). The head and tail hubs' guy lines now splay out at 45° to the body,
towards the head or the tail (measured from the body's axis at that hub, staked the same distance away); the middle
hubs' still go out sideways. The page harness now records lines as well as meshes; tests check each checkbox hides
only its own part and the guy line angles; three mutations each caught. Nothing the LEDs do changed.

**Follow-up, same day: hubs have thickness.** With the hub canvas hidden, the tube canvas showed running through the
plywood: the model measures sections hub centre to hub centre and drew the fabric over the whole length, but each hub is
5.5" thick. Now:
- The tube fabric stops at each hub's outer plywood face (the nose and tail tip stay open).
- The strips stop 1" outside each hub's plywood face (owner's choice), not 1" from the hub's centre, which had put
  their first 1.75" inside the hub between the sheets.
- The hub's build is in the config, `layout.hubGap` (4") and `layout.hubSheet` (3/4"), with "Sheet gap" and "Plywood"
  inputs in the Layout tab's Hubs section (with hover tips); it sets the hubs' drawing, where the fabric stops and where
  the strips start.
- An older error the new fabric test found: each section was drawn as a straight run between two points on the body's
  curve, which is slightly longer than the section, so fabric and strips stopped up to 0.4" short of every hub. Each
  section is now a straight run of exactly its length along the curve's direction.

New estimate: per strip Head 82, Body 1 115, Body 2 108, Body 3 72, Tail 184; 2,009 LEDs, 110 ft, 7 reels; full white
52.2 A, the Tail output 552 LEDs and 14.4 A. Samples only renumbered; recordings re-recorded. Two test mistakes on the
way: averaging a fabric ring's 49 points counted the seam point twice and shifted the centre; and the fabric test was
first run while another project's test run was holding the machine, which a safety hook rightly blocked until it ended.

**Follow-up, same day: one terminal per output.** The owner decided each output stays on one Power-7 terminal (no
splitting the Tail) and the Tail will likely be shortened. The power note no longer suggests feeding an output from two
terminals; for a tube over the 10 A fuse limit it gives the longest that tube can be (`longestTube` in `src/power.js`:
the fuse's LEDs at full white, shared over the strips, plus the end gaps and half a hub at each hub end). Today: the
Tail at 88" or less (it's 126"). A test rebuilds the model with the Tail at that length (within 10 A) and 2" longer
(over), so the figure is both safe and tight; two mutations each caught.

**Follow-up, same day: where the strips stop, three settings.** The single 1" gap (`stripEndGap`) became
`stripGapHub` (from each hub's plywood face), `stripGapNose` and `stripGapTail`, all 1" by default (so nothing changed:
`dist/wled/` identical), with "Gap at hubs", "Gap at nose" and "Gap at tail tip" in the Layout tab's Strips section.
The Tail's gap gives a second way to stay within the fuse: the power note now also says how far the Tail's strips would
have to stop from the tip at its full length (39" today, `freeEndGap` in `src/power.js`). Tests: each gap moves only
its own strip ends; the suggested tip gap is within 10 A and 2" less is over; the inputs reach Copy config. Three
mutations each caught.

**Follow-up, same day: a Full white preset.** Sample preset 1 is now "Full white": one segment over every LED, Solid
white, brightness 255, Body order map, for checking the power figures (the Wiring tab's "now" then equals "at full
white"; a test checks it). It isn't in the Tour. The other samples moved up one slot (2–8) and the Tour's list moved
with them. The rule replacing two retired samples worked by slot number, so it now names the replacement (Pacifica in
its old slot 4 becomes Spiral); it had no test before, and has one now. Full white's fingerprint was appended to
`SAMPLE_HISTORY`; the other samples' content didn't change. A browser with saved presets keeps them, so Full white
appears there only after loading the sample presets again (which replaces the saved list).

**Follow-up, same day: brightness and the power estimate.** Asked whether the Presets brightness affects power, the
answer exposed a mistake: the estimate scaled colours by the screen's brightness curve (`outputScale`, a 1/2.2 curve
that makes the preview look right on a monitor) and skipped WLED's colour gamma, so it overstated everything except full
white at full brightness (Full white at 50% read 38.6 A, 74%). WLED 16 by default gamma-corrects each pixel's colour
(2.2, `gamma32` in `WS2812FX::show`), then applies the global brightness linearly (`color_fade`, video mode; brightness
gamma is off by default in `cfg.cpp`), then estimates the current. `src/power.js` now does the same, with WLED's gamma
table and fade arithmetic; `power.colourGamma` (2.2) is in the config. Full white: 52.2 A at 100%, 27.2 A at 50%,
14.8 A at 25%; the effect presets now read 3–20 A instead of up to twice that. The drawing didn't change. Tests use
values worked by hand from WLED's formulas (one hand calculation was wrong at first, (255×128+127)>>8 is 127, not 128);
three mutations each caught. Lesson: one number served two purposes (screen display and LED output); they need
different curves.

**Follow-up, same day: peak per brightness, and a Reset peak button.** The Wiring tab's peak now starts again when the
Presets brightness changes (it's the peak for this preset at this brightness; restarting the preset couldn't do that,
since it reapplies the preset's own brightness), and a "Reset peak" button in the Power section starts it again at any
time. Tests: lowering the brightness gives a lower peak, raising it back restores it, and Reset peak drops a peak above
the current reading to that reading. The first version of the button test used Spiral, whose current only rises at the
start, so its peak already equalled "now" and a button that did nothing still passed; it now waits for a moment below
the peak in Drifting sections. Two mutations each caught.

**Follow-up, same day: Tail 124".** At the owner's request the Tail is 124" (was 126"), which makes the total exactly
2,000 LEDs (Tail 181 per strip); 109 ft, 7 reels, 52.0 A at full white, the Tail output 14.1 A (shorten to 88" or leave
37" of the tip unlit to stay within its 10 A fuse). Checked first: 125" gives 2,006, 123" gives 1,997. Samples only
renumbered; recordings re-recorded.

**Follow-up, same day: build outputs moved.** At the owner's request `dist/` holds only the page, renamed
`dist/draco-simulator.html` (was `dist/index.html`). The controller files moved to `wled-files/` (next to `controller/`,
the files downloaded from it), and the build's config baseline to `tools/last-build-config.json`. The build, generator,
config check, tests and docs follow; a test fails if `dist/` holds anything else. Earlier entries in this file mention
the old paths as they were at the time. GitHub Pages would need the page as `index.html` or a redirect.

**Follow-up, same day: the page starts on preset 4.** On load the page runs preset 4 (Rainbow down the chain in the
samples) if it's there and isn't a playlist, else the first non-playlist preset as before (`defaultPreset` in
`src/app/presets.js`, used on first load and after "Update numbering"). A test covers both cases. Two Spiral recordings
changed and were re-recorded: Spiral's comet trail fades out of what was shown before, which is now Rainbow rather than
Full white, so the page recordings depend on the starting preset.

**Follow-up, same day: taller flames in the Fire preset.** The owner saw the flames rarely reach the end of the tubes.
Measured (seeded, 30 s, reach = furthest pixel with heat 80+): at the old settings (Speed 64, Intensity 160 for every
tube) flames typically reached 44-56% of each tube and never the last 10%. One setting can't fix it, because Fire 2012
carries heat up a fixed number of pixels per step and the tubes run from 72 to 181 rings: low cooling turned the short
tubes into a solid wall while the Tail still reached only 75%. So the preset now sets each tube on its own (Head 20/230,
Body 1 0/100, Body 2 5/230, Body 3 25/230, Tail 10/200, as Speed/Intensity), and groups the Tail two rings per pixel so
it behaves like a 90-pixel tube. Result, consistent over three seeds: flames typically reach 82-87% and the last 10%
25-42% of the time, still flickering. The hubs' flame-tip markers moved from 45% to 85% along each tube, where the new
flames flicker (alight about half the time). The sample's new fingerprints were appended to `SAMPLE_HISTORY`, so saved
copies of the old Fire are still refreshed. A test runs the preset and requires every tube to reach 80%+ typically and
the end 15-70% of the time; reverting the settings or the Tail's grouping each fail it. Lesson: cooling moves in steps
(`floor((20 + speed/3) × 16 / pixels) + 2`), so for some tubes the spark rate was the only fine control.

**Follow-up, 2026-11-30: published with GitHub Pages.** `.github/workflows/pages.yml` runs `npm ci` and `npm test`
on every push to `main` (or by hand), then publishes `dist/draco-simulator.html`, also as `index.html`, to
https://happyclamb.github.io/draco-simulator/. The test job includes the check that `dist/` matches `src/`, so a stale
or broken page is never published. Checked locally: the YAML parses, the lockfile matches `package.json`, every file
the tests read is committed, and the site step produces both files. Not yet run on GitHub: it needs the workflow pushed
and Settings → Pages → Source set to "GitHub Actions".

**Follow-up, 2026-11-30: tests on pull requests.** `.github/workflows/test.yml` runs `npm ci` and `npm test` on every
pull request into `main` (and by hand), as the status check "npm test". `pages.yml` now calls it instead of repeating
the steps, so pull requests and publishing run the same tests. Requiring the check before merging is a branch ruleset
on `main`, set in the repo's settings (not by a workflow).

**Follow-up, 2026-11-30: repo housekeeping (branch `repo-setup`).** A `LICENSE` with the EUPL v1.2 (GitHub's template
text), and `"license": "EUPL-1.2"` in `package.json`; NOTICE, README and CLAUDE.md say the project is under it.
`controller/cfg.json` is ignored (it holds the Wi-Fi network name, BSSID and fixed IPs; the repo is public).
`.gitattributes` marks `dist/`, `wled-files/` and `tools/last-build-config.json` as generated, so pull requests collapse
them. `.nvmrc` sets Node 26, `package.json` declares `engines`, and `test.yml` reads `.nvmrc`, so CI uses the same
Node as local work (it was 22). Checked: git ignores `cfg.json`, the attributes apply only to the generated paths, the
lockfile change is just the new metadata, and 107 tests pass on Node 26 locally.

## Save brightness to preset (2026-11-30, owner's request)

Not a ToDo item. The owner set Full white to 10% with the slider, measured Power per preset, and saw no change: every
sample preset saves its own `"bri"`, and the table measures each preset at that brightness, as WLED runs it on load.
Tying the slider to the preset was ruled out (WLED's slider changes only what's lit, and a nudge would silently turn a
sample into an owner's edit); an explicit button instead.

**Done**
- [x] Presets tab: "Save N% to “preset”" under the Brightness slider writes the slider into the running preset's `"bri"`
      (in a playlist, the step showing), in the JSON box and the browser's saved presets, and clears Power per preset.
      Disabled with no preset running or when the slider already matches. A JSON error in the box saves nothing.
- [x] The speed slider's save into the JSON moved into a shared `savePresetsText()` in `src/app/speed.js`

**How it was checked**
- Page tests: the label and disabled states, the saved `bri` in the box and in storage (other presets unchanged), the
  table cleared and re-measured at a fraction of full white's current, the slider alone undone by re-running the
  preset, a JSON error refused, a playlist's step targeted, nothing loaded.
- Seven mutations, each asserted to apply, each caught. Two survived at first: the playlist guard (unreachable, since
  the preset showing is never a playlist; removed) and the table clear (the slider had already cleared it; the test
  now measures between moving the slider and saving).
- In a browser: the button's label, the save, and the status line.

**Lessons**
- The button started enabled before any preset loaded; it's now `disabled` in the HTML until a preset runs.
