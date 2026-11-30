# ToDo: decouple the WLED engine from the rest of the simulator

Goal: changes to the WLED port shouldn't ripple through the app, and the engine should be swappable
(this JavaScript port, a future WebAssembly build of WLED's real code, or a live controller).
The source is in `src/`; `npm run build` writes `dist/draco-simulator.html` and `wled-files/`.

Items that can be done now come first, in the order to do them. Work that's waiting on something outside the repo
is under **Blocked** at the end, grouped by what it's waiting for. Finished items move to `Implemented.md`, keeping
their numbers.

## 1–9. Done — see `Implemented.md`

1. Make engine output reproducible
2. Talk to the engine only through WLED's JSON API
3. Move ledmaps into the engine
4. Split into modules, with a build that inlines them back into one file
5. Controller files as generated, checked-in files (open parts are under Blocked)
6. Keep the sculpture as data (`src/sculpture.json`)
7. Sample presets look effects up by name
8. Presets survive a round trip between the page and the controller
9. The layout config survives a round trip between the page and the repo

## 10. Power consumption estimate

The strip's spec sheet gives 18 W/m at 60 LEDs/m, 12 V: 0.3 W, 25 mA per LED at full white (see Hardware facts in
CLAUDE.md). With WLED's 1 mA standby per LED, today's estimated counts (2,000 LEDs with the Tail at 124", strips
to 1" from each hub's plywood face, hubs 15/16/14/13") give 52.0 A at full white, the Tail output alone (543 LEDs) 14.1 A. Parts 1 and 2 are done (see `Implemented.md`): the Wiring tab shows now, peak and full-white amps
per output and in total, and measures every preset's peak and average over a seeded 30 s run.

The Power-7's limits (CLAUDE.md, Hardware facts) make two cases matter at full white: the Tail tube (about 14.4 A) is
over one output's 10 A fuse maximum, and the whole sculpture (about 52.0 A) is over the board's 50 A total and the
suggested 50 A supply. Each output stays on one Power-7 terminal (owner, 2026-11-29): the Tail won't be split; it
will likely be shortened to get under the limit, and the Wiring tab's power note now says how short (88" or less
today, from 124"), or how far its strips could stop from the tip instead (37"). WLED's brightness limiter covers the
board total.

- [x] Read WLED's power code first (`bus_manager.cpp`, now in `npm run fetch-wled`): estimate and limiter (part 1)
- [x] Power settings in `src/sculpture.json` (volts, model, mA per LED, standby, fuse limit, board total, supply),
      checked like the rest (part 1)
- [x] Each output on one terminal; for an output over the fuse limit, the power note gives the longest its tube can
      be (`longestTube` in `src/power.js`, tested by rebuilding the model at that length)
- [ ] Still to add: which Power-7 terminal feeds which output (once the board's in hand), wire gauge and run lengths
- [x] Current per frame for each Octa output and in total, using WLED's model (part 1). Decided to compute it from
      the engine's physical output in `src/power.js`, like WLED's bus layer does after the ledmap, so the engine
      interface didn't need to change
- [ ] Simulate WLED's brightness limiter so the preview dims as the controller will (`applyABL` in
      `bus_manager.cpp`: per output, or a total cap minus 120 mA for the ESP32); off by default, so
      `engine-frames.json` and `page-frames.json` don't change
- [x] Page: live amps per output and in total, the peak since the preset started, and full white, flagged against
      the fuse, the board and the supply, with a note saying what to do (part 1)
- [x] Peak and average for every preset over a fixed seeded run, listed together, with presets over a limit flagged
      (part 2, Wiring tab "Power per preset")
- [ ] Voltage drop along each output at the estimated peak current, with power injected at the hubs only (owner,
      2026-11-29): a 12V feed reaches every hub, and each tube is powered from the hub at one or both of its ends, with
      no injection partway along a tube.
      Wire gauge isn't decided: suggest a gauge per run instead of assuming one. The Tail tube (552 LEDs, fed only from
      Hub 4) is the first case to check
- [ ] Export: recommended WLED LED settings per output (mA per LED and a current cap); `check-controller` compares
      them with `cfg.json`'s `ledma` and `maxpwr`
- [x] Tests: full white on a known count gives the expected amps (part 1, `tests/power.test.js`)
- [ ] Tests: the limiter matches WLED's code for a few cases (compiled from WLED's source like
      `tests/wled-reference.test.js`, if practical); each proven by breaking it

## 11. Push and pull files to and from the controller

`npm run push -- <address>` uploads `wled-files/ledmap.json` and `ledmap1.json`; `npm run pull -- <address>`
downloads `cfg.json`, `presets.json` and the ledmaps into `controller/` and runs `npm run check-controller`.
Buildable now against a stand-in; trying them on the real Octa is under Blocked.

- [ ] Read WLED's server code first (add `wled_server.cpp` to `npm run fetch-wled`): the upload endpoint `/edit`
      uses, the file list and download URLs, and what WLED does after a ledmap upload (reload or reboot)
- [ ] Push shows what it will upload and asks before sending; uploads only files from `wled-files/`, never `wsec.json`
- [ ] Pull never downloads `wsec.json`
- [ ] Test both against a small stand-in WLED server started by the test (same endpoints, files in a temp folder),
      including a refused upload and an unreachable address; prove each test by breaking the code it guards
- [ ] Mark them in CLAUDE.md as untested against the real controller until they've been tried

---

# Blocked

## Waiting for the controller on the network

The controller hasn't been bought yet (2026-11-29).


- [ ] Download `cfg.json`, `presets.json`, `ledmap.json` and `ledmap1.json` from the controller's `/edit` page into
      `controller/` (see `controller/README.md`), or with `npm run pull` once item 11 is done, then run
      `npm run check-controller`
- [ ] Try `npm run push` and `npm run pull` (item 11) on the Octa; record the result in CLAUDE.md
- [ ] Paste the real `controller/presets.json` into the page and check item 8's handling: WLED-made presets intact,
      samples recognised or kept as edits, `"ledmap"` restored where WLED dropped it
- [ ] Confirm the data GPIO for each output against QuinLED's v4 pinout table (CLAUDE.md lists them as read, possibly
      garbled), then check `cfg.json`'s `pin` values too
- [ ] Try the workflows CLAUDE.md lists as never tested: the preset "API command" paste, `psave` with `ib`/`sb`,
      the "Send to WLED" button's cross-origin requests, and loading `ledmap1.json` from a preset
- [ ] Confirm the firmware version is WLED 16.0.1 (`/json/info` → `ver`); if not, see "Waiting for a WLED upgrade"
- [ ] Measure frame rate and current on the Octa, to replace the estimates

## Waiting for power hardware details

- [ ] Power supply: not chosen yet (2026-11-29). QuinLED suggests a Mean Well LRS-600-12 (12 V, 50 A) for the Power-7,
      and only one supply per board. Until it's chosen, the page uses the board's 50 A as the limit and says so
- [ ] The fuse fitted on each Power-7 terminal: ATO blade, 10 A at most (QuinLED). The as-shipped value isn't
      published; record what's fitted, and which terminal feeds which tube or hub (the Power-7 ports guide on
      quinled.info shows the terminals)
- [ ] Wire gauge: not decided (2026-11-29); item 10 suggests one per run. Run lengths from the supply to the Octa and
      to each hub's injection point are still needed

## Waiting for real measurements from the build

Each is a change to `src/sculpture.json` (or the Layout tab, then "Copy config"); see "Config values are output"
in CLAUDE.md for what to do after.

- [ ] Per-strip LED counts (`stripLeds` on each section, `layout.hubLeds`), section lengths, hub radii and fin sizes,
      replacing the estimates from photos (totals of 2,000 LEDs and 109 ft will change; the owner plans a smaller
      sculpture, which also brings it under QuinLED's suggested ~2,000 LEDs)
- [ ] The Tail's tip size: the PVC tube runs to the tip, but `sculpture.json` gives the Tail's end radius as 1",
      narrower than the tube, so the model pinches the last strip LEDs inwards. Measure the tip and set `r1`
- [ ] Where each hub ring starts and which way it runs (assumed: top fin, clockwise seen from the head), and the hub
      order on each hub output (assumed: 2 then 1, 3 then 4). These are rules in `buildModel`, not config values
      yet: if the build differs, add settings for them to `src/sculpture.json` and the config check
- [ ] Measure real current with a meter at full white and on a few presets, and calibrate item 10's estimate (the
      spec sheet's 25 mA per LED is a maximum)
- [ ] For each change: re-record `page-frames.json`, rebuild `wled-files/`, upload the new ledmaps, and move the
      confirmed fact from "Assumptions" to "Hardware facts" in CLAUDE.md

## Waiting for a WLED upgrade past 16.0.1

Pays off only when the firmware moves on; until then the port matches the controller.

- [ ] One function per effect, named after WLED's (`mode_pride_2015`, …), each noting the WLED version it was ported from
- [ ] Manifest: effect id → WLED function → version ported
- [ ] On a new WLED release: diff `FX.cpp` between tags; the manifest shows which ported effects changed. Then
      `npm run fetch-wled -- <tag>`, `extract-wled-data.py --write`, and re-record the frame fixtures only for
      effects that really changed

## Waiting for a usermod

- [ ] When a usermod is written (e.g. a custom spiral effect), it includes `wled-files/sculpture_leds.h`, and the
      repo's tests check the header it was built against is the current one

## Parked: test against WLED itself, frame by frame

Not blocked, just not worth it yet: maths and palettes are already checked against WLED's C++
(`tests/wled-reference.test.js`), and the preview doesn't need frame-exact output. Revisit if exactness matters
or for the WebAssembly option.

- [ ] Native test build of WLED's effect code with stand-ins for the ESP32/Arduino parts, dumping frames for fixed inputs
- [ ] Compare the JS port frame by frame; run in CI (GitHub Actions)

## Parked: upgrade three.js past 0.147.0

Not blocked, just not worth it yet: 0.147.0 is the last version with the non-module `examples/js` scripts the page
loads (`src/page.html`: three, OrbitControls, EffectComposer, UnrealBloomPass and the passes and shaders they need),
and an old copy of a rendering library is no risk on a static page. `.github/dependabot.yml` ignores `three` so it
doesn't propose the upgrade. Revisit if a newer three.js has something the preview needs (bloom or post-processing,
a renderer fix, WebGPU), or if the CDN stops serving 0.147.0.

- [ ] Load three.js and its add-ons as ES modules through an import map, pinned to exact versions like today
- [ ] The app's `THREE.OrbitControls`-style globals become imports; the build (`tools/build.js`) and the page's
      script order change to match
- [ ] Tests: `tests/harness.js` strips the page's CDN scripts and puts the `three` package on `window.THREE` with
      stand-ins for the renderer, controls and passes; rework it for the module version, and bump the `three`
      devDependency to the same version
- [ ] Check: `page-frames.json` and the render-order and lighting tests unchanged; compare the page by eye in a
      browser (bloom and colour handling changed across versions, so the look may shift)
- [ ] Remove the `three` ignore from `.github/dependabot.yml` and update the pin note in CLAUDE.md
