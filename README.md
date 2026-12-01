# Draco simulator

A 3D browser preview of the Draco LED sculpture — five fabric-covered tubes and four plywood hubs on poles,
driven by a QuinLED Dig-Octa running WLED. It runs WLED presets on the model using a JavaScript port of
WLED's effect engine, and generates the wiring, ledmaps and segment JSON for the real controller.

## Run it

Online: **https://happyclamb.github.io/draco-simulator/**, published from `dist/` on every push to `main` (see
`.github/workflows/pages.yml`).

Or open `dist/draco-simulator.html` in a browser (it loads three.js and a font from CDNs, so it needs a connection).
It's one self-contained file built from `src/`, so it can be shared or hosted on its own.
WebGL must be enabled — in Chrome, check `chrome://gpu`.

## What's in it

The page opens in Config mode, on the Presets tab. The header's **Design** button swaps the tabs for the preset designer (below); it reads **Config** while designing. The **Downloads** button at the top gives the files for the controller:
the four ledmaps (`ledmap.json`, `ledmap1.json` to `ledmap3.json`) and `presets.json`, one at a time or as one `.zip`, in a shaded box closed with × or Esc, and says whether the ledmaps match
the repo's `wled-files/`.

| Tab | What it does |
|---|---|
| Layout | Totals (LEDs, feet of strip, outputs, reels to order); strip density, strips per tube, strip radius, where the strips stop (at hubs, nose, tail tip), controller hub, zig-zag; hub radius and ring inset per hub; section lengths (inches). Hover a label for what it means. "Copy config" gives it as `src/sculpture.json` |
| Wiring | Octa outputs with what WLED's LED preferences ask for: start, length, data GPIO (unconfirmed), LED type and colour order; tap to light a part. What push will set: where to find each LED setting to enter by hand in WLED's LED Preferences, with the same settings as `cfg.json` holds them folded away for reference (`wled-files/cfg-led.json`). Reels and cuts: what to cut from each reel, with lengths and offcuts |
| LedMap | `ledmap.json` (0: Body order), `ledmap1.json` (1: Spiral), `ledmap2.json` (2: Spine: head to tail with each hub between its tubes) and `ledmap3.json` (3: Hubs by height: Body order with each hub rising bottom to top) |
| Presets | Starts from the repo's presets (`presets/presets.json`, the ones the controller runs), running the controller's boot preset (the Tour) as the board would, and offers a newer repo copy. New presets come in by pasting into the JSON box (`presets.json`, one preset, or an API command); "Revert" puts the box back to the repo's presets (asking first if that loses changes). Run presets and playlists, adjust speed (saved into the preset); brightness changes only what's lit, as in WLED, until "Save brightness to preset" writes it into the running preset (Power per preset uses each preset's saved brightness). Presets built for an older wiring or ledmap are renumbered automatically, on load and after a layout change |
| Power | Current draw: amps now, peak this preset and at full white, per output and in total, checked against the Power-7's fuses and total, with each output's recommended max current and the limiter settings to enter in WLED. Brightness limiter (off, total, per output, or the recommended settings, as WLED's): dims the model and the figures as the controller would. Power per preset: every preset's peak and average over a seeded 30 s run |
| View | Night/day, playback speed, glow, canvas, bare LEDs, tubes/battens; Supports: poles and guy lines, each on its own; Reset puts the camera back (double-clicking the model does too) |

### Design mode

For making one look at a time by eye. Pick a single preset to edit, or start a new one; the model shows the draft live. Segments are the named parts (Head, Body 1…, Hubs, All tubes…), so a saved look is still repaired by the renumbering when real LED counts land. Effects come with a one-line description, palettes with a swatch, and each effect shows only the controls it really uses, under WLED's own labels (from its metadata), with colour slots only where it uses them. Only the ported effects are listed: 49 of the 50, as Copy Segment (which copies another segment) isn't offered. Playlists (the Tour) aren't edited here.

- **Save** writes the look back into its slot (anything the designer can't show is kept as it was). **Save as new** uses the next free slot and adds it to the Tour. Both save into this browser's presets (the Presets tab's JSON box).
- The draft survives a reload and keeps playing in Config mode; changing the picked preset with unsaved work asks first.
- To get a look onto the controller: Save in the designer, then Downloads → `presets.json` into `presets/`, then `npm run push -- <address>`.

## Layout of the code

The source is in `src/`. `npm run build` inlines it into `dist/draco-simulator.html`; don't edit that file directly.

1. **`page.html`** — the HTML and CSS.
2. **`sculpture.json`** — the sculpture as data: layout, measured LED counts (`stripLeds`, `hubLeds`), hub outline,
   map settings. Checked by every build; the Layout tab's "Copy config" writes this file's format. A copy from an older
   page (built before the file last changed) is refused with a list of what it would undo; the Layout tab keeps your
   edits in the browser between visits.
3. **`core.js`** — sculpture geometry, LED placement, wiring outputs, light transfer to the canvas.
4. **`wled-data.js`** — palettes and effect names, generated from WLED source by `tools/extract-wled-data.py`.
5. **`wled-engine.js`** — port of WLED's 1D segment pipeline and 50 effects (`WLED.Sim`), used only through a
   WLED-shaped interface (`applyState`, `getState`, `tick`, `render`, `setLedmap`, `info`…).
6. **`ledmaps.js`, `preset-json.js`, `controller-files.js`, `sculpture-json.js`** — ledmap generators, presets.json,
   the controller files' text, and the config's text (pure functions).
7. **`fx-meta.js`, `fx-descriptions.js`, `preset-design.js`** — the designer's data and logic: which controls each effect uses (from WLED's metadata), the project's own effect descriptions, and pure preset editing.
8. **`app/`** — three.js scene, UI, presets, the designer, export (sections of one function; the build joins them).

## Scripts

Run each with `npm run <name>`; arguments for the script go after `--`. Node 26 (`.nvmrc`), after `npm install`.

| Script | What it does | When to run it |
|---|---|---|
| `build` | Checks `src/sculpture.json`, inlines `src/` into `dist/draco-simulator.html`, saves the config it accepted as `tools/last-build-config.json`, then does what `gen` does | After any change in `src/`. Commit `dist/` and `wled-files/` with it, or the build test fails |
| `gen` | Writes only the controller files into `wled-files/`: `ledmap.json`, `ledmap1.json` to `ledmap3.json` and `cfg-led.json` | When you only need the controller files (`build` already does this) |
| `check-controller` | Compares the files downloaded from the controller into `controller/` (`cfg.json`, including the brightness limiter settings, `presets.json`, the ledmaps) with what the repo generates, and lists every mismatch. Files that aren't there are skipped. Another folder: `npm run check-controller -- <dir>` | After downloading the controller's files (see `controller/README.md`) |
| `pull` | Downloads the controller's `cfg.json`, `presets.json` and ledmaps into `controller/` (never `wsec.json`, WLED's passwords) and runs `check-controller` on them: `npm run pull -- 192.168.1.50` | To see what the controller has and how it differs from the repo |
| `push` | Makes the controller match the repo: uploads the four ledmaps and `presets/presets.json` (replacing every preset there), then sets the LED settings from `wled-files/cfg-led.json` through WLED's `/json/cfg`, laid over the board's own (never the network settings or `wsec.json`; the board keeps its pins until they're confirmed). Shows every change, old and new, and the controller's presets it would replace, and asks first: `npm run push -- 192.168.1.50` (`--yes` to skip asking) | After changing the layout, the presets or the controller settings, and checking them in the page |
| `test` | Runs every test in `tests/` with Node's test runner (listed below) | After every change; pull requests must pass it |
| `fetch-wled` | Downloads the WLED source files the engine port follows into `tools/wled-src/` (not committed). Takes a tag: `npm run fetch-wled -- v16.0.1` (the default). Needs `curl` and a connection | Before checking the port against WLED, or moving to a newer WLED |
| `extract-data` | Reads palettes, effect names and default palettes from the fetched WLED sources. `-- --check` compares them with `src/wled-data.js`; `-- --write` replaces that file (then run `build`); no argument prints them | After `fetch-wled`, to confirm `src/wled-data.js` matches WLED or to update it |

## Tests

```sh
npm install
npm run build   # after changing anything in src/: writes dist/draco-simulator.html and wled-files/
npm test
```

- `tests/engine.test.js` — every ported effect runs cleanly; segment mapping and deletion behave like WLED.
- `tests/wled-reference.test.js` — compiles WLED's own maths, palette and brightness-limiter code (needs `g++`) and checks the port matches exactly.
- `tests/page.test.js` — loads the page in jsdom: first visit, presets, ledmaps, flame-tip hubs, numbering fixes, sliders.
- `tests/engine-api.test.js` — the engine's WLED-shaped interface, ledmap rules, and that the app uses nothing else.
- `tests/engine-frames.test.js`, `tests/page-frames.test.js` — recorded output for every preset (engine, and every
  physical LED on the page), so unintended changes show up.
- `tests/controller-files.test.js` — `wled-files/` matches the page's ledmaps and WLED's ledmap format; the
  `controller/` check finds each kind of mismatch, and runs on the real files once they're downloaded.
- `tests/sample-presets.test.js` — sample presets name their effects and palettes, every name is ported, and the
  presets are unchanged (`tests/fixtures/sample-presets.json`; re-record it only when a sample is changed on purpose).
- `tests/preset-roundtrip.test.js` — presets survive the trip to the controller and back: edited samples are kept,
  outdated ones refreshed, and presets in WLED's own format paste in intact.
- `tests/sculpture-config.test.js` — the config is valid, the check catches each kind of mistake, measured counts
  take effect, and "Copy config" round-trips.
- `tests/power.test.js` — the power estimate follows WLED's model, and the Power tab shows and flags it, live and per preset.
- `tests/downloads.test.js` — the Downloads menu's files and zip (read back with a reader written from the format),
  the Wiring tab's WLED settings, and the Presets tab's "New preset".
- `tests/repo-presets.test.js` — `presets/presets.json` reaches the page, a browser's own presets are kept and a newer
  repo copy offered, and `check-controller` compares the controller's presets with it.
- `tests/push-pull.test.js` — `npm run push` and `pull` against a stand-in WLED server: what's sent, in what order, what's
  kept from the board, refusals (a locked controller, a refused upload, an unreachable address), and never `wsec.json`.
- `tests/fx-meta.test.js` — WLED's per-effect metadata (`fxdata`) is read into the right controls, labels, colour slots and defaults.
- `tests/preset-design.test.js`, `tests/design.test.js` — the designer's pure editing (parts, effect, colours, segments, saving) and the designer in the page (picker, controls, draft across reloads, Save, Save as new).
- `tests/build.test.js` — `dist/draco-simulator.html` is what `src/` builds. `tests/types.test.js` — the engine and pure modules type-check.

## Files for the controller

`npm run build` (or `npm run gen`) writes `wled-files/ledmap.json` and `ledmap1.json` to `ledmap3.json`, the same
files the LedMap tab shows, and `cfg-led.json`, the LED settings they rely on (outputs, pins, LED type, colour
order, the per-output limiter, the boot preset once chosen) as WLED's `cfg.json` holds them, from
`src/sculpture.json`'s `controller` section. Upload the ledmaps through WLED's `/edit` page; enter the LED
settings in WLED's LED Preferences from the Wiring and Power tabs (never upload `cfg-led.json` as `cfg.json`: that would replace the network
settings too). The presets the controller runs are `presets/presets.json` (see `presets/README.md`): the page
starts from them, and the Downloads menu's `presets.json` saved over it is how changes get in. `npm run push -- <address>` sends all of it to the controller, and `npm run pull -- <address>` brings the
controller's files back to check (both untested against the real controller so far). Copies of the
controller's own files go in `controller/`; `npm run check-controller` compares them with what the repo generates (see
`controller/README.md`).

## Updating to a newer WLED

```sh
npm run fetch-wled -- v16.0.1        # or a newer tag; sources go to tools/wled-src (not committed)
npm run extract-data -- --check     # or --write to update src/wled-data.js, then npm run build
```

Then diff `FX.cpp` between tags for the effects listed in `WLED.SUPPORTED` and re-port any that changed.

## Licence

EUPL v1.2 (see `LICENSE`): the effect engine is a port of WLED's code, which is EUPL v1.2. `NOTICE.md` credits
WLED and FastLED.
