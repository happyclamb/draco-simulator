# Notices

The effect engine in `src/wled-engine.js`, with its data in `src/wled-data.js` (both inlined into
`dist/draco-simulator.html` by the build), is a JavaScript port of
[WLED](https://github.com/wled/WLED) v16.0.1 — `FX.cpp`, `FX_fcn.cpp`, `colors.cpp`, `palettes.cpp` and `json.cpp`.

- **WLED** — Copyright (c) 2016-present Christian Schwinne and individual WLED contributors.
  Licensed under the European Union Public Licence (EUPL) v1.2 or later.
- **FastLED** — maths helpers and palettes used by WLED (via its `fastled_slim`). Copyright (c) 2013 FastLED. MIT License.
- **Gradient palettes** — many originate from the cpt-city collection, as noted in WLED's `palettes.cpp`.

`tests/cpp/` contains short excerpts of WLED/FastLED source used only to generate reference values for tests.

The project as a whole is licensed under the EUPL v1.2 (see `LICENSE`), as the WLED-derived engine requires.
