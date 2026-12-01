# Files from the real controller

Copies of the files on the WLED controller (the Dig-Octa in Hub 2), kept here as a backup and so the repo can
check them against what it generates. Download them, don't edit them here.

## Getting them

`npm run pull -- <controller address>` downloads them all into this folder and checks them (never `wsec.json`).
Or by hand: open `http://<controller address>/edit` in a browser. For each file below, select it and download it into this folder
with the same name:

| File | What it is |
|---|---|
| `cfg.json` | LED outputs and other settings (WLED's Config pages) |
| `presets.json` | The presets saved on the controller |
| `ledmap.json` | Map 0, Body order (uploaded from `wled-files/ledmap.json`) |
| `ledmap1.json` | Map 1, Spiral (uploaded from `wled-files/ledmap1.json`) |

Never download `wsec.json`: that's where WLED keeps the Wi-Fi, access point, MQTT and OTA passwords. `cfg.json`
stores only their lengths (`pskl`), but it does include the Wi-Fi network name, BSSID and any static IP settings, so
think twice before making the repo public with it.

## Checking them

```sh
npm run check-controller
```

This compares what's here with what the repo generates (`npm run gen` writes `wled-files/`):

- `ledmap.json`, `ledmap1.json`: the same map, and no `width`/`height` (WLED would treat the strip as a 2D matrix)
- `cfg.json`: each LED output's start and length match the Wiring tab, in order, and the total LED count matches;
  no output skips LEDs; the brightness limiter is per output, and each output's LED current and max current are as
  the Power tab recommends (a lower max current is fine); each output's data pin, LED type and colour order, and the
  boot preset once one is chosen, as `src/sculpture.json`'s `controller` section says
- `presets.json`: every preset with segments sets `"ledmap"`; and the same presets as the repo's
  `presets/presets.json`, slot by slot (only on the controller, missing from it, or different; WLED's re-save quirks
  don't count)

Missing files are skipped. `npm test` runs the same check when this folder exists.

## Going the other way

After a layout or wiring change: `npm run build`, then upload `wled-files/ledmap.json` and `ledmap1.json` through the
same `/edit` page, set the outputs in WLED's LED preferences to the Wiring tab's starts and lengths, reboot, and
download the files here again.
