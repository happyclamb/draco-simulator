# presets/

`presets.json` here is the set of presets the controller runs: the repo is the source of truth for them, as it is for
the ledmaps and the LED settings (`wled-files/`).

- **The page starts from it.** The build puts it into `dist/draco-simulator.html`, and a browser with no presets of
  its own starts from it. A browser with its own presets keeps them; when this file has changed since that browser
  took it, the Presets tab offers it ("Use the repo's" or "Keep mine"). "Revert" puts it back at any time.
- **The build checks it** and stops on a file the page couldn't read, or on a single preset (it must be a whole
  presets.json of numbered presets).
- **The Downloads menu** says whether the presets it's about to save match this file, naming the ones that differ.
- **`npm run check-controller`** compares the controller's `presets.json` (downloaded into `controller/`) with this
  file, slot by slot, and lists any preset that's only on the controller, missing from it, or different. What WLED
  changes when it re-saves a preset (bookkeeping fields, defaults, a dropped `"ledmap"`) doesn't count as different.
  The ToDo's push (item 16) uploads this file and replaces every preset on the controller.

## Changing the presets

1. Edit presets in the page's JSON box (Presets tab): paste in new ones (a preset, or WLED's whole `presets.json` to
   bring in presets made in WLED's own UI), or change the ones there.
2. Downloads menu → `presets.json`, and save it over `presets/presets.json`.
3. `npm run build` (the page then carries the new presets), and commit `presets/presets.json` with `dist/`.

To start again from the built-in samples: copy `tests/fixtures/sample-presets.json` over `presets/presets.json`
and rebuild (or, with no `presets/presets.json`, the page's "Revert" gives the samples).
