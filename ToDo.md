# ToDo: decouple the WLED engine from the rest of the simulator

Goal: changes to the WLED port shouldn't ripple through the app, and the engine should be swappable
(this JavaScript port, a future WebAssembly build of WLED's real code, or a live controller).
The source is in `src/`; `npm run build` writes `dist/draco-simulator.html` and `wled-files/`.

Items that can be done now come first, in the order to do them. Work that's waiting on something outside the repo
is under **Blocked** at the end, grouped by what it's waiting for. Finished items move to `Implemented.md`, keeping
their numbers.

## 1–12. Done — see `Implemented.md`

1. Make engine output reproducible
2. Talk to the engine only through WLED's JSON API
3. Move ledmaps into the engine
4. Split into modules, with a build that inlines them back into one file
5. Controller files as generated, checked-in files (open parts are under Blocked)
6. Keep the sculpture as data (`src/sculpture.json`)
7. Sample presets look effects up by name
8. Presets survive a round trip between the page and the controller
9. The layout config survives a round trip between the page and the repo
10. Power consumption estimate (parts 1–4: figures, per preset, the brightness limiter, recommended WLED settings)
11. Remove the usermod header
12. Downloads menu, and remove the Export tab

## 13. Power tab, after Presets

The Wiring tab has grown into two jobs: how the sculpture is connected (outputs and parts, reels and cuts) and what it
draws (Power, the limiter, Power per preset), and the power part now makes up most of it. Power measures the presets
running on the LEDs as wired and mapped, so it comes last of the working tabs. Tabs after items 12 and 13:
Layout · Wiring · LedMap · Presets · Power · View.

- [ ] New Power tab between Presets and View, holding the Power section (amps now, peak, full white, per output), the
      limiter and Power per preset; Reels and cuts stays on Wiring. Element ids stay as they are
- [ ] The Max mA column and the WLED note item 12 put in the Power section come along with it
- [ ] Wording: page notes, comments and docs that say "the Wiring tab's Power section" or similar (`src/app/ui.js`,
      `src/power.js`, `src/app/presets.js`, README, CLAUDE.md)
- [ ] Tests: the power tests find their controls on the Power tab; the LED and max current tests (`tests/power.test.js`) find them
      there; a check that Wiring no longer holds the power sections; prove each by breaking
      the code. In a browser at desktop and phone width

## 14. Push and pull files to and from the controller

`npm run push -- <address>` uploads `wled-files/ledmap.json` and `ledmap1.json`; `npm run pull -- <address>`
downloads `cfg.json`, `presets.json` and the ledmaps into `controller/` and runs `npm run check-controller`.
Buildable now against a stand-in; trying them on the real Octa is under Blocked.

- [ ] Read WLED's server code first (add `wled_server.cpp` to `npm run fetch-wled`): the upload endpoint `/edit`
      uses, the file list and download URLs, and what WLED does after a ledmap upload (reload or reboot)
- [ ] Push shows what it will upload and asks before sending; uploads only files from `wled-files/`, never `wsec.json`
- [ ] Pull never downloads `wsec.json`
- [ ] Test both against a small stand-in WLED server started by the test (same endpoints, files in a temp folder),
      including a refused upload and an unreachable address; prove each test by breaking the code it guards
- [ ] Push uploads the same files as the Downloads menu (item 12), so the page and the script agree
- [ ] Check whether WLED takes LED settings through `/json/cfg` (outputs, LED current, max current); if so, push could
      set them without uploading a whole `cfg.json`
- [ ] Mark them in CLAUDE.md as untested against the real controller until they've been tried
- [ ] Later, if wanted: push and pull buttons on the page, for a copy opened from disk (the published `https://` page
      can't reach the controller), with a note saying so

---

# Blocked

## Waiting for the controller on the network

The controller hasn't been bought yet (2026-11-29).


- [ ] Download `cfg.json`, `presets.json`, `ledmap.json` and `ledmap1.json` from the controller's `/edit` page into
      `controller/` (see `controller/README.md`), or with `npm run pull` once item 14 is done, then run
      `npm run check-controller`
- [ ] Try `npm run push` and `npm run pull` (item 14) on the Octa; record the result in CLAUDE.md
- [ ] Paste the real `controller/presets.json` into the page and check item 8's handling: WLED-made presets intact,
      samples recognised or kept as edits, `"ledmap"` restored where WLED dropped it
- [ ] Confirm the data GPIO for each output against QuinLED's v4 pinout table (CLAUDE.md lists them as read, possibly
      garbled), then check `cfg.json`'s `pin` values too
- [ ] Try the workflows CLAUDE.md lists as never tested: loading `ledmap1.json` from a preset, and uploading the
      Downloads menu's `presets.json` over the controller's
- [ ] Confirm the firmware version is WLED 16.0.1 (`/json/info` → `ver`); if not, see "Waiting for a WLED upgrade"
- [ ] Measure frame rate and current on the Octa, to replace the estimates

## Waiting for power hardware details

- [ ] Power supply: not chosen yet (2026-11-29). QuinLED suggests a Mean Well LRS-600-12 (12 V, 50 A) for the Power-7,
      and only one supply per board. Until it's chosen, the page uses the board's 50 A as the limit and says so
- [ ] The fuse fitted on each Power-7 terminal: ATO blade, 10 A at most (QuinLED). The as-shipped value isn't
      published; record what's fitted, and which terminal feeds which tube or hub (the Power-7 ports guide on
      quinled.info shows the terminals)
- [ ] Wire gauge: not decided (2026-11-29). Run lengths from the supply to the Octa and to each hub's injection point
      are still needed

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
