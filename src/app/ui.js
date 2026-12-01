  /* ---- UI ---- */
  const $ = id => document.getElementById(id);
  const hex2rgb = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255);
  const bindRange = (id, key, fmt, after) => {
    const el = $(id), out = document.querySelector(`output[for="${id}"]`);
    const upd = () => { state[key] = parseFloat(el.value); if (out) out.textContent = fmt(state[key]); if (after) after(); };
    el.oninput = upd; upd();
  };
  const pct = v => Math.round(v * 100) + '%';
  bindRange('glow', 'glow', v => v.toFixed(2), applyView);
  bindRange('fabricOp', 'fabricOpacity', pct, applyView);
  bindRange('dots', 'dots', pct);
  bindRange('simSpeed', 'simSpeed', v => v.toFixed(2) + '×');
  const briOut = document.querySelector('output[for="bright"]');
  const showBri = () => { const b = sim.getState().bri; $('bright').value = b; briOut.textContent = Math.round(b / 2.55) + '%'; };
  // a new brightness starts a new peak on the Power tab: the peak is for this preset at this brightness
  $('bright').oninput = () => { sim.applyState({ bri: parseInt($('bright').value, 10) }); showBri(); resetPowerPeak(); clearPresetPower('The brightness changed since the presets were measured.'); syncBriSave(); };
  $('internals').onchange = e => { state.internals = e.target.checked; applyView(); };
  $('poles').onchange = e => { state.poles = e.target.checked; applyView(); };
  $('guys').onchange = e => { state.guys = e.target.checked; applyView(); };
  $('bare').onchange = e => { state.bare = e.target.checked; applyView(); };
  $('tubeCanvas').onchange = e => { state.tubeCanvas = e.target.checked; applyView(); };
  $('hubCanvas').onchange = e => { state.hubCanvas = e.target.checked; applyView(); };
  document.querySelectorAll('#dayNight button').forEach(b => b.onclick = () => {
    state.night = b.dataset.v === 'night';
    document.querySelectorAll('#dayNight button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    applyView();
  });

  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
    document.querySelectorAll('.pane').forEach(p => { p.hidden = p.dataset.pane !== b.dataset.tab; });
    if (b.dataset.tab === 'ledmap') renderMapTab();
    if (b.dataset.tab === 'presets') renderNow();
  });
  $('collapse').onclick = () => {
    const c = $('panel').classList.toggle('collapsed');
    $('collapse').textContent = c ? 'Show' : 'Hide';
    $('collapse').setAttribute('aria-expanded', String(!c));
  };
  $('resetView').onclick = resetView;
  $('stage').addEventListener('dblclick', resetView);

  // hover descriptions for controls marked with data-tip
  const tip = document.createElement('div');
  tip.id = 'tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  // delegated, so controls built later (the designer's sliders and segment rows) get their descriptions too
  let tipFor = null;
  document.addEventListener('mouseover', e => {
    const el = e.target instanceof Element ? e.target.closest('[data-tip]') : null;
    if (el === tipFor) return;
    tipFor = el;
    if (!el || !el.dataset.tip) { tip.hidden = true; return; }
    tip.textContent = el.dataset.tip; tip.hidden = false;
    const r = el.getBoundingClientRect();
    let top = r.bottom + 6;
    if (top + tip.offsetHeight > window.innerHeight - 8) top = r.top - tip.offsetHeight - 6;
    tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(8, top) + 'px';
  });
  document.addEventListener('mouseout', e => { if (!e.relatedTarget) { tipFor = null; tip.hidden = true; } });

  // ---- Layout tab values: src/sculpture.json (layout is core.js's copy of it), or the layout saved in this browser ----
  // the Layout tab's edits; never the presets key. v3: hub radii always set (v2 allowed empty; v1 was in metres)
  const LAYOUT_KEY = 'sculpture-preview-layout-v3';
  const BUILT_FROM = configFingerprint(SCULPTURE);    // which config this page was built with
  const builtPart = () => ({ layout: withoutNotes(SCULPTURE.layout), maps: withoutNotes(SCULPTURE.maps) });
  const nowPart = () => ({ layout: JSON.parse(JSON.stringify(layout)),
    maps: { ledmapInstalled: $('mapOn').checked, spiralRingsPerStrip: parseInt($('spiralLeg').value, 10) || SCULPTURE.maps.spiralRingsPerStrip } });
  function fillLayoutInputs(part) {
    Object.keys(layout).forEach(k => { delete layout[k]; });
    Object.assign(layout, JSON.parse(JSON.stringify(part.layout)));
    $('density').value = layout.density; $('strips').value = layout.strips;
    $('standoff').value = layout.standoff; $('hubRing').value = layout.hubInset;
    $('hubGap').value = layout.hubGap; $('hubSheet').value = layout.hubSheet;
    $('gapHub').value = layout.stripGapHub; $('gapNose').value = layout.stripGapNose; $('gapTail').value = layout.stripGapTail;
    $('ctrlHub').value = String(layout.ctrlHub); $('zigzag').checked = layout.zigzag;
    [1, 2, 3, 4].forEach(k => { $(`hubR${k}`).value = layout.hubRadius[k - 1]; });
    $('mapOn').checked = part.maps.ledmapInstalled; $('spiralLeg').value = part.maps.spiralRingsPerStrip;
  }
  // saved: { from: BUILT_FROM of the page that saved it, base: that page's built layout, now: the layout tried }
  const readSaved = () => { try { const v = JSON.parse(localStorage.getItem(LAYOUT_KEY)); return v && v.base && v.now ? v : null; } catch (e) { return null; } };
  let offered = null;   // a layout saved by a page built from an older config, waiting for Restore or Discard
  function showSaved(text, buttons) {
    $('layoutSaved').hidden = !text; $('layoutSaved').textContent = text || '';
    $('layoutSavedBtns').hidden = !buttons.length;
    ['layoutRestore', 'layoutDiscard', 'layoutBuiltIn'].forEach(id => { $(id).hidden = !buttons.includes(id); });
  }
  // after any edit in the Layout or LedMap tab: keep it in this browser, or forget it if it's the built-in layout again
  function saveLayout() {
    offered = null;
    const base = builtPart(), now = nowPart();
    try {
      if (!configDiffPaths(base, now).length) { localStorage.removeItem(LAYOUT_KEY); showSaved('', []); return; }
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({ from: BUILT_FROM, base, now }));
    } catch (e) { return; }
    showSaved('This layout is saved in this browser. Copy the config below to keep it in the repo.', ['layoutBuiltIn']);
  }
  function applyLayoutNow(part) {   // after the page has started: inputs, sections table, model, ledmaps
    fillLayoutInputs(part); renderSections(); rebuild(false); setMapOn($('mapOn').checked);
  }
  {
    const saved = readSaved(), changes = saved ? configChanges(saved.base, saved.now) : [];
    if (saved && changes.length && saved.from === BUILT_FROM) {
      fillLayoutInputs(reapplyChanges(builtPart(), saved.base, saved.now));
      showSaved(`Restored the layout you were trying, saved in this browser: ${changes.join('; ')}.`, ['layoutBuiltIn']);
    } else {
      fillLayoutInputs(builtPart());
      if (saved && changes.length) {
        offered = saved;
        showSaved(`This browser has a layout you tried with an earlier version of this page: ${changes.join('; ')}. ` +
          'Restore applies just those changes to the current layout. Changing the layout here replaces it.', ['layoutRestore', 'layoutDiscard']);
      }
    }
  }
  $('layoutRestore').onclick = () => { if (!offered) return; const o = offered; applyLayoutNow(reapplyChanges(builtPart(), o.base, o.now)); saveLayout(); };
  $('layoutDiscard').onclick = () => { offered = null; try { localStorage.removeItem(LAYOUT_KEY); } catch (e) {} showSaved('', []); };
  $('layoutBuiltIn').onclick = () => { try { localStorage.removeItem(LAYOUT_KEY); } catch (e) {} applyLayoutNow(builtPart()); showSaved('', []); };

  // "Copy config": this layout and the LedMap tab's settings as src/sculpture.json (notes kept from the original)
  function currentConfig() {
    const cfg = JSON.parse(JSON.stringify(SCULPTURE));
    Object.assign(cfg.layout, JSON.parse(JSON.stringify(layout)));
    cfg.maps.ledmapInstalled = $('mapOn').checked;
    cfg.maps.spiralRingsPerStrip = parseInt($('spiralLeg').value, 10) || SCULPTURE.maps.spiralRingsPerStrip;
    return cfg;
  }
  // "_from" is the fingerprint of the config this page was built with, so the build can refuse a copy from an older page
  const withFrom = cfg => { const { _about, _from, ...rest } = cfg; return Object.assign(_about !== undefined ? { _about } : {}, { _from: BUILT_FROM }, rest); };
  function renderConfig() { $('cfgOut').value = fmtSculpture(withFrom(currentConfig())); }
  $('cfgCopy').onclick = e => copyFrom($('cfgOut'), e.currentTarget);

  let rebuildTimer = null;
  // a Layout tab edit: save it in this browser now, rebuild the model shortly
  const scheduleRebuild = () => { saveLayout(); clearTimeout(rebuildTimer); rebuildTimer = setTimeout(() => rebuild(false), 180); };
  const bindNum = (id, key, min, max, isInt) => {
    $(id).oninput = e => {
      let v = parseFloat(e.target.value); if (isNaN(v)) return;
      v = Math.min(max, Math.max(min, isInt ? Math.round(v) : v));
      layout[key] = v; scheduleRebuild();
    };
  };
  bindNum('density', 'density', 10, 144, true);
  bindNum('strips', 'strips', 1, 6, true);
  bindNum('standoff', 'standoff', 2, 8, true);   // whole inches, like src/sculpture.json
  bindNum('hubRing', 'hubInset', 2, 16, true);
  bindNum('hubGap', 'hubGap', 1, 12, true);      // whole inches
  bindNum('gapHub', 'stripGapHub', 0, 12, true);  // where the strips stop: from each hub's plywood face,
  bindNum('gapNose', 'stripGapNose', 0, 120, true);   // from the nose,
  bindNum('gapTail', 'stripGapTail', 0, 120, true);   // and from the tail tip
  bindNum('hubSheet', 'hubSheet', 0.25, 2);      // plywood comes in fractions of an inch
  $('zigzag').onchange = e => { layout.zigzag = e.target.checked; scheduleRebuild(); };
  // hub radius per hub, whole inches (layout.hubRadius): sets the hub, its LED ring, and where both tubes meet it
  [1, 2, 3, 4].forEach(k => {
    $(`hubR${k}`).oninput = e => {
      const v = parseFloat(e.target.value);
      if (isNaN(v) || v < 4 || v > 40) return;   // keep the last valid value while typing
      layout.hubRadius[k - 1] = Math.round(v);
      scheduleRebuild();
    };
  });
  $('ctrlHub').onchange = e => { layout.ctrlHub = parseInt(e.target.value, 10); scheduleRebuild(); };

  const secBody = document.querySelector('#secTable tbody');
  function renderSections() {
    secBody.innerHTML = '';
    layout.sections.forEach((s, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${s.name}</td><td><input type="number" min="20" max="200" step="1" value="${s.len}" aria-label="${s.name} length in inches"></td><td><input type="checkbox" ${s.tube ? 'checked' : ''} aria-label="${s.name} has an LED tube"></td>`;
      tr.querySelector('input[type=number]').oninput = e => { const v = parseFloat(e.target.value); if (v >= 20 && v <= 200) { s.len = Math.round(v); scheduleRebuild(); } };
      tr.querySelector('input[type=checkbox]').onchange = e => { s.tube = e.target.checked; scheduleRebuild(); };
      secBody.appendChild(tr);
    });
  }
  renderSections();

  // ---- power (src/power.js): now, peak since the preset started, and at full white, per output and in total ----
  const POWER = withoutNotes(SCULPTURE.power);
  const fmtA = a => a.toFixed(a < 10 ? 2 : 1);
  let pwFull = null, pwPeak = null, pwNext = 0;
  // WLED's brightness limiter as the page simulates it (src/power.js limiterBri): off unless chosen here; not saved.
  // "Recommended" is the per-output limiter with each output's max current from the Power table's Max mA column
  const limiter = { mode: /** @type {'off' | 'total' | 'output'} */ ('off'), maxMa: /** @type {number | number[]} */ (0) };
  const recommendedCaps = () => recommendedLimits(M.outputs.map(o => ({ name: o.name, start: o.start, stop: o.stop })), POWER).outputs.map(r => r.maxpwr);
  const limiterLabel = () => Array.isArray(limiter.maxMa) ? 'recommended per output' : `${limiter.mode === 'total' ? 'total' : 'per output'}, ${limiter.maxMa} mA`;
  const limiterDefault = mode => Math.min(65000, Math.round((mode === 'total' ? (POWER.supplyA === null ? POWER.boardMaxA : POWER.supplyA) : POWER.outputFuseA) * 1000));
  // why a limited figure can still be over: WLED scales its whole estimate, which includes each LED's standby current
  // that dimming doesn't reduce, so the LEDs settle a little above the limit
  const LIMIT_OVERSHOOT = 'WLED’s limiter scales an estimate that includes each LED’s 1 mA standby, which dimming doesn’t reduce, ' +
    'so it settles a little above its limit: set the limit lower.';
  function limiterChanged() {
    resetPowerPeak(); clearPresetPower('The limiter changed since the presets were measured.');
    if (limiter.mode === 'off') $('pwAbl').textContent = '';
  }
  $('ablMode').onchange = () => {
    const v = $('ablMode').value, rec = v === 'recommended';
    limiter.mode = rec ? 'output' : /** @type {any} */ (v);
    limiter.maxMa = rec ? recommendedCaps() : limiter.mode === 'off' ? 0 : limiterDefault(limiter.mode);
    $('ablMa').value = limiter.mode === 'off' || rec ? '' : String(limiter.maxMa);
    $('ablMa').placeholder = rec ? 'per output (Max mA column)' : ''; $('ablMa').disabled = limiter.mode === 'off' || rec;
    limiterChanged();
  };
  $('ablMa').oninput = () => {
    const v = parseInt($('ablMa').value, 10);
    if (v >= 0 && v <= 65000) { limiter.maxMa = v; limiterChanged(); }
  };
  // the limiter's dimming for each output this frame (255: none), for drawing; null when it's off
  function limiterDimming(px) {
    if (limiter.mode === 'off') return null;
    const bri = sim.getState(), b = bri.on ? bri.bri : 0;
    const ma = M.outputs.map(o => outputMilliamps(px, o.start, o.stop, b, POWER));
    return limiterBri(ma, M.outputs.map(o => o.stop - o.start), limiter.mode, limiter.maxMa).bri;
  }
  // the peak starts again from the next reading: on a new preset, a new brightness, or the Reset peak button
  function resetPowerPeak() { pwPeak = null; pwNext = 0; }
  $('pwReset').onclick = () => resetPowerPeak();
  // the controller's LED settings: sculpture.json's controller section (data GPIO per output, LED type, colour order,
  // boot preset); cfg-led.json is made from it (src/controller-files.js)
  const CTL = SCULPTURE.controller;

  // after each rebuild: the table's rows, the full-white figures and what they mean
  function renderPowerTable() {
    const outs = M.outputs.map(o => ({ name: o.name, start: o.start, stop: o.stop }));
    pwFull = fullWhitePower(outs, POWER); resetPowerPeak(); clearPresetPower('The layout changed since the presets were measured.');
    if (Array.isArray(limiter.maxMa)) limiter.maxMa = recommendedCaps();   // new LED counts: new recommended caps
    const tb = document.querySelector('#pwTable tbody'); tb.innerHTML = '';
    const rec = recommendedLimits(outs, POWER);
    pwFull.outputs.forEach((o, j) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td></td><td class="num">${o.leds}</td><td class="num"></td><td class="num"></td><td class="num${o.overFuse ? ' over' : ''}">${fmtA(o.amps)} A</td><td class="num">${rec.outputs[j].maxpwr}</td>`;
      tr.firstChild.textContent = `${j + 1}: ${o.name}`;
      tb.appendChild(tr);
    });
    $('pwFull').textContent = fmtA(pwFull.amps); $('pwFull').classList.toggle('over', pwFull.overBoard || pwFull.overSupply);
    const notes = [];
    const model = POWER.model === 'ws2815' ? 'WLED’s WS2815 estimate: 12 mA per LED at its brightest colour'
      : `the strip’s spec sheet: ${POWER.mAPerLed} mA per LED at full white`;
    notes.push(`Estimated as WLED does, from ${model}, plus ${POWER.standbyMa} mA standby per LED, at ${POWER.volts} V. ` +
      `Full white is ${fmtA(pwFull.amps)} A (${Math.round(pwFull.watts)} W).` +
      (POWER.model === 'spec' ? ' WLED’s WS2815 setting estimates about half; a meter reading will tell which is closer.' : ''));
    const over = pwFull.outputs.filter(o => o.overFuse);
    // each output stays on one Power-7 terminal (owner's choice): say how to get an over-limit output under the fuse
    over.forEach(o => {
      const i = layout.sections.findIndex(sec => `${sec.name} tube` === o.name), last = layout.sections.length - 1;
      const head = `At full white the ${o.name} draws ${fmtA(o.amps)} A, over the ${POWER.outputFuseA} A fuse limit per Power-7 terminal.`;
      if (i < 0) { notes.push(`${head} Cap that output in WLED’s LED settings.`); return; }
      // inches with no strip at each end: half a hub plus the hub gap, or the nose / tail tip gap
      const atHub = layout.hubGap / 2 + layout.hubSheet + layout.stripGapHub, sec = layout.sections[i];
      const before = i > 0 ? atHub : layout.stripGapNose, after = i < last ? atHub : layout.stripGapTail;
      const t = { strips: layout.strips, density: layout.density };
      const max = longestTube(POWER, Object.assign({ before, after }, t));
      // a tube with a free end (the nose or the tail tip) can instead leave that end unlit
      const free = i === last ? { end: 'tail tip', gap: freeEndGap(POWER, Object.assign({ before }, t), sec.len) }
        : i === 0 ? { end: 'nose', gap: freeEndGap(POWER, Object.assign({ before: after }, t), sec.len) } : null;
      notes.push(`${head} To keep it on one terminal, shorten the ${sec.name} to ${max}" or less (it’s ${sec.len}")` +
        (free ? `, or keep its length and stop its strips ${free.gap}" from the ${free.end} (Gap at ${free.end === 'nose' ? 'nose' : 'tail tip'} in the Layout tab)` : '') +
        `, or cap that output in WLED’s LED settings.`);
    });
    if (pwFull.overBoard) notes.push(`Full white is over the Power-7’s ${POWER.boardMaxA} A total: set WLED’s brightness limiter below that.`);
    notes.push(POWER.supplyA === null ? `No power supply chosen yet, so these are checked against the board’s ${POWER.boardMaxA} A only.`
      : pwFull.overSupply ? `Full white is over the ${POWER.supplyA} A supply.` : `Supply: ${POWER.supplyA} A.`);
    $('pwNote').textContent = notes.join(' ');
    // what to set in WLED's LED preferences for the Max mA column
    const capped = rec.outputs.filter(r => r.dims);
    $('pwWled').textContent = 'In WLED’s LED preferences: tick “Enable automatic brightness limiter” and “Use per-output limiter”, ' +
      `then give each output its LED current (Custom, ${rec.ledma} mA) and its Max mA from the table. ` +
      (capped.length ? `${capped.map(r => `The ${r.name} draws ${fmtA(r.fullWhite)} A at full white, so its max current is ${r.maxpwr} mA, not ${POWER.outputFuseA * 1000}: WLED’s limiter settles a little above its setting (each LED’s 1 mA standby isn’t dimmed), and this keeps it at ${fmtA(r.limited)} A.`).join(' ')} ` : '') +
      `With these, full white draws ${fmtA(rec.limited)} A` + (rec.overBoard || rec.overSupply ? `, over ${rec.overSupply ? `the ${POWER.supplyA} A supply` : `the Power-7’s ${POWER.boardMaxA} A total`}: the per-output limiter can’t cap the total too, so lower some outputs’ max current.` : ` in all, within ${POWER.supplyA === null ? `the Power-7’s ${POWER.boardMaxA} A` : `the ${POWER.supplyA} A supply`}.`);
  }
  // from the render loop: the frame just drawn, four times a second, at the brightness WLED applies (linear; the
  // screen's brightness curve is only for drawing)
  function renderPower(px, now) {
    if (!pwFull || now < pwNext) return;
    pwNext = now + 250;
    const st = sim.getState();
    const est = powerEstimate(px, M.outputs.map(o => ({ name: o.name, start: o.start, stop: o.stop })), st.on ? st.bri : 0, POWER, limiter);
    if (limiter.mode !== 'off') {
      const dimmed = est.outputs.filter(o => o.limiterBri < 255);
      $('pwAbl').textContent = !dimmed.length ? 'Limiter: not dimming anything now.'
        : limiter.mode === 'total' ? `Limiter: every output dimmed to ${Math.round(dimmed[0].limiterBri / 255 * 100)}% now.`
        : `Limiter now: ${dimmed.map(o => `${o.name} dimmed to ${Math.round(o.limiterBri / 255 * 100)}%`).join(', ')}.`;
      const still = est.outputs.filter(o => o.overFuse && o.limiterBri < 255).map(o => o.name);
      if (still.length || (est.overBoard && dimmed.length)) $('pwAbl').textContent += ` Still over after dimming: ${still.concat(est.overBoard ? ['the board total'] : []).join(', ')}. ${LIMIT_OVERSHOOT}`;
    }
    if (!pwPeak) pwPeak = { amps: 0, outputs: est.outputs.map(() => 0) };
    pwPeak.amps = Math.max(pwPeak.amps, est.amps);
    const rows = document.querySelectorAll('#pwTable tbody tr');
    est.outputs.forEach((o, j) => {
      pwPeak.outputs[j] = Math.max(pwPeak.outputs[j], o.amps);
      const cells = rows[j] && rows[j].children; if (!cells) return;
      cells[2].textContent = `${fmtA(o.amps)} A`; cells[2].classList.toggle('over', o.overFuse);
      cells[3].textContent = `${fmtA(pwPeak.outputs[j])} A`; cells[3].classList.toggle('over', pwPeak.outputs[j] > POWER.outputFuseA);
    });
    $('pwNow').textContent = fmtA(est.amps); $('pwNow').classList.toggle('over', est.overBoard || est.overSupply);
    $('pwPeak').textContent = fmtA(pwPeak.amps);
    $('pwPeak').classList.toggle('over', pwPeak.amps > POWER.boardMaxA || (POWER.supplyA !== null && pwPeak.amps > POWER.supplyA));
  }

  // ---- power per preset: each preset run for 30 s from the same seeded start on a separate engine, so the figures
  // are reproducible and the preview keeps running. Measured on request (a button): about a second per preset ----
  const PRESET_RUN = { seconds: 30, frameMs: 23, seed: 1 };   // 23 ms: one frame at WLED's default 42 fps
  let ppJob = 0;   // a newer measurement or a layout change abandons one in progress
  // the table no longer matches: after a rebuild (new LED counts), a new brightness, or a changed preset list
  function clearPresetPower(why) {
    ppJob++;
    if ($('ppTable').hidden && !$('ppNote').textContent) return;
    $('ppTable').hidden = true; $('ppNote').textContent = why ? `${why} Measure again to update.` : '';
  }
  // one preset on a fresh engine: the same LED count, ledmaps and brightness as the preview, then the preset
  function measurePreset(item, outs, pageBri) {
    const sim = new WLED.Sim();
    sim.resize(M.leds.n); sim.seed(PRESET_RUN.seed); installMaps(sim);
    sim.applyState({ on: true, bri: pageBri });   // a preset without "bri" keeps the page's
    const chain = [], seen = new Set();
    for (let x = item; x && !seen.has(x) && chain.length < 4; x = x.p.ps !== undefined ? presetList.find(y => String(y.id) === String(x.p.ps) && !y.p.playlist) : null) { seen.add(x); chain.unshift(x); }
    chain.forEach(x => sim.applyState(x.p));
    const st = sim.getState();
    return powerOverRun(sim, outs, st.on ? st.bri : 0, POWER, PRESET_RUN, limiter);
  }
  // a playlist: the highest peak of its presets, and their averages weighted by how long each plays (WLED's "dur",
  // tenths of a second, 100 when missing)
  function playlistPower(item, byId) {
    const pl = item.p.playlist, ps = (Array.isArray(pl.ps) ? pl.ps : [pl.ps]).filter(v => v !== undefined && v !== null);
    const parts = ps.map((id, i) => ({ r: byId.get(String(id)), d: Array.isArray(pl.dur) ? pl.dur[Math.min(i, pl.dur.length - 1)] : pl.dur }))
      .filter(x => x.r).map(x => ({ r: x.r, d: x.d === undefined ? 100 : Math.max(1, x.d) }));
    if (!parts.length) return null;
    const time = parts.reduce((a, x) => a + x.d, 0);
    const outputs = parts[0].r.outputs.map((o, j) => {
      const peak = Math.max(...parts.map(x => x.r.outputs[j].peak));
      return { name: o.name, peak, avg: parts.reduce((a, x) => a + x.r.outputs[j].avg * x.d, 0) / time, overFuse: peak > POWER.outputFuseA };
    });
    const peak = Math.max(...parts.map(x => x.r.peak));
    return { peak, avg: parts.reduce((a, x) => a + x.r.avg * x.d, 0) / time, outputs, playlist: true,
      overBoard: parts.some(x => x.r.overBoard), overSupply: parts.some(x => x.r.overSupply) };
  }
  function renderPresetPower(rows, pageBri) {
    const tb = document.querySelector('#ppTable tbody'); tb.innerHTML = '';
    rows.forEach(({ item, r }) => {
      const tr = document.createElement('tr');
      if (!r) { tr.innerHTML = '<td></td><td class="num">–</td><td class="num">–</td><td colspan="2">no presets to play</td>'; }
      else {
        const top = r.outputs.reduce((a, o) => (o.peak > a.peak ? o : a));
        tr.innerHTML = `<td></td><td class="num${r.overBoard || r.overSupply ? ' over' : ''}">${fmtA(r.peak)} A</td>` +
          `<td class="num">${fmtA(r.avg)} A</td><td></td><td class="num${top.overFuse ? ' over' : ''}">${fmtA(top.peak)} A</td>`;
        tr.children[3].textContent = top.name;
      }
      tr.firstChild.textContent = `${item.id}: ${item.n}${item.p.playlist ? ' (playlist)' : ''}`;
      tb.appendChild(tr);
    });
    $('ppTable').hidden = false;
    const measured = rows.filter(x => x.r);
    const overFuse = measured.filter(x => x.r.outputs.some(o => o.overFuse)), overTotal = measured.filter(x => x.r.overBoard || x.r.overSupply);
    const names = list => list.map(x => `“${x.item.n}”`).join(', ');
    const limit = POWER.supplyA === null ? `the Power-7’s ${POWER.boardMaxA} A total` : `the ${POWER.supplyA} A supply or the Power-7’s ${POWER.boardMaxA} A total`;
    const notes = [`Each preset ran for ${PRESET_RUN.seconds} s from the same seeded start, at the brightness it sets ` +
      `(or the page’s, ${pageBri}, if it sets none)` + (limiter.mode === 'off' ? ', with the limiter off.'
        : `, with the limiter on (${limiterLabel()}): figures after it dims.`)];
    notes.push(overFuse.length ? `Over the ${POWER.outputFuseA} A fuse limit on an output: ${names(overFuse)}.` : `No preset goes over the ${POWER.outputFuseA} A fuse limit on any output.`);
    notes.push(overTotal.length ? `Over ${limit}: ${names(overTotal)}` + (limiter.mode === 'off' ? `; WLED’s brightness limiter would dim ${overTotal.length === 1 ? 'it' : 'them'}.` : '.') : `None goes over ${limit}.`);
    if (limiter.mode !== 'off' && (overFuse.length || overTotal.length)) notes.push(LIMIT_OVERSHOOT);
    if (measured.some(x => x.item.p.playlist)) notes.push('A playlist shows the highest peak of its presets and their average weighted by how long each one plays.');
    $('ppNote').textContent = notes.join(' ');
  }
  // one preset per step, so the page stays responsive; a newer job (or a change) stops this one
  function measurePresetPower() {
    const job = ++ppJob, outs = M.outputs.map(o => ({ name: o.name, start: o.start, stop: o.stop })), pageBri = sim.getState().bri;
    const items = presetList.slice(), byId = new Map(), rows = [];
    const single = items.filter(x => !x.p.playlist);
    $('ppRun').disabled = true;
    let i = 0;
    const step = () => {
      if (job !== ppJob) { $('ppRun').disabled = false; return; }
      if (i < single.length) {
        $('ppNote').textContent = `Measuring “${single[i].n}” (${i + 1} of ${single.length})…`;
        byId.set(String(single[i].id), measurePreset(single[i], outs, pageBri)); i++;
        setTimeout(step, 0); return;
      }
      items.forEach(item => rows.push({ item, r: item.p.playlist ? playlistPower(item, byId) : byId.get(String(item.id)) }));
      $('ppRun').disabled = false;
      renderPresetPower(rows, pageBri);
    };
    step();
  }
  $('ppRun').onclick = () => measurePresetPower();

  // ---- reels and cuts (src/reels.js): each strip and hub ring cut from a reel in one piece ----
  // the Layout tab's "reels" total, and the Wiring tab's cutting list
  function reelPlan() {
    const perReel = Math.round(layout.reelMetres * layout.density);
    const pack = packReels(M.segments.map(s => s.stop - s.start), perReel);
    // name each cut: pieces of the same length are interchangeable, so take names in model order
    const byLen = {};
    M.segments.forEach(s => { (byLen[s.stop - s.start] = byLen[s.stop - s.start] || []).push(s.name); });
    const reels = pack.reels.map(r => r.map(n => ({ name: byLen[n].shift(), leds: n })));
    return { perReel, pack, reels, count: pack.reels.length + pack.tooLong.length };
  }
  const ledInches = n => n / layout.density / IN;   // a piece's length: density is LEDs per metre
  function renderReels() {
    const plan = reelPlan(), { perReel, pack, count } = plan;
    const reelFt = (layout.reelMetres / 0.3048).toFixed(1);
    $('totReels').textContent = count;
    $('totReels').nextElementSibling.dataset.tip = `${layout.reelMetres} m (${reelFt} ft) reels of ${perReel} LEDs to order, with every tube strip ` +
      `and hub ring cut from a reel in one piece (no joins). ` +
      (count === pack.minimum ? 'That’s the fewest possible. ' : `Joining offcuts could save ${count - pack.minimum} (at least ${pack.minimum}). `) +
      (pack.exact ? '' : 'Too many pieces to search them all, so this is a quick estimate and may be one or two high. ') +
      'The Wiring tab lists what to cut from each reel.';
    // Wiring tab: one row per piece, grouped by reel, then what's left on that reel
    const tb = document.querySelector('#reelTable tbody'); tb.innerHTML = '';
    let spare = 0;
    plan.reels.forEach((r, i) => {
      r.forEach((p, j) => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${j === 0 ? i + 1 : ''}</td><td></td><td class="num">${p.leds}</td><td class="num">${ledInches(p.leds).toFixed(1)}"</td>`;
        tr.children[1].textContent = p.name;
        tb.appendChild(tr);
      });
      const left = perReel - r.reduce((a, p) => a + p.leds, 0); spare += left;
      const tr = document.createElement('tr'); tr.className = 'offcut';
      tr.innerHTML = `<td></td><td>Offcut</td><td class="num">${left}</td><td class="num">${ledInches(left).toFixed(1)}"</td>`;
      tb.appendChild(tr);
    });
    $('reelNote').textContent = `${count} reel${count === 1 ? '' : 's'} of ${layout.reelMetres} m (${perReel} LEDs). Count LEDs rather than measuring: cut on ` +
      `the marked line after the last LED of each piece (lengths assume ${layout.density} LEDs per metre). ${spare} LEDs (${(ledInches(spare) / 12).toFixed(1)} ft) left over.` +
      (count === pack.minimum ? ' That’s the fewest reels possible, even with joins.' : ` Joining offcuts could save ${count - pack.minimum} reel${count - pack.minimum === 1 ? '' : 's'}.`) +
      (pack.tooLong.length ? ` Longer than a reel, needing a join: ${pack.tooLong.join(', ')} LEDs.` : '') +
      (pack.exact ? '' : ' Too many pieces to search them all, so this plan may use one or two reels more than needed.');
  }

  function renderTables() {
    const n = M.leds.n;
    $('totLeds').textContent = n.toLocaleString();
    $('totM').textContent = (M.meters / 0.3048).toFixed(0);   // feet of strip
    $('totSeg').textContent = M.outputs.length;
    renderReels();
    $('headCount').textContent = `${n.toLocaleString()} LEDs on ${M.outputs.length} outputs`;
    const tb = document.querySelector('#wireTable tbody');
    tb.innerHTML = '';
    const rows = [];
    const add = (cls, label, start, stop, runs) => {
      const tr = document.createElement('tr');
      tr.className = cls; tr.tabIndex = 0; tr.setAttribute('aria-pressed', 'false');
      [label, start, stop - start, runs].forEach((t, k) => { const td = document.createElement('td'); td.textContent = t; if (k === 1 || k === 2) td.className = 'num'; tr.appendChild(td); });
      const toggle = () => {
        const on = !(state.identify && state.identify.key === `w${start}-${stop}`);
        state.identify = on ? { key: `w${start}-${stop}`, a: start, b: stop, first: start, last: stop - 1 } : null;
        document.querySelectorAll('#wireTable tbody tr, #mapTable tbody tr').forEach(r => r.setAttribute('aria-pressed', String(on && r === tr)));
      };
      tr.onclick = toggle;
      tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
      tb.appendChild(tr); rows.push(tr);
    };
    M.outputs.forEach((o, k) => {
      const len = o.stop - o.start, fps = Math.floor(1e6 / (len * 30 + 300));
      add('out', `Output ${k + 1}: ${o.name}`, o.start, o.stop, `GPIO ${CTL.gpio[k]}, up to ${fps} fps`);
      o.segs.forEach(j => {
        const sg = M.segments[j];
        add('part ' + sg.kind, sg.kind === 'hub' ? sg.name : sg.name.replace(`${sg.secName} `, '').replace(/^strip/, 'Strip'), sg.start, sg.stop,
          sg.kind === 'hub' ? 'from top fin, clockwise' : (sg.rev ? 'toward head' : 'toward tail'));
      });
    });
    const unused = 8 - M.outputs.length;
    $('wireNote').textContent = `${M.outputs.length} outputs in use${unused > 0 ? `, ${unused} spare on an 8-output controller` : ''}. “Clockwise” is as seen from the head end. ` +
      `In WLED, each output is LED type ${CTL.ledType}, colour order ${CTL.colourOrder} (if red and green swap on the real strip, change it), and the data GPIO listed` +
      (CTL.gpioConfirmed ? '. ' : ', from QuinLED’s Dig-Octa v4 pinout and not yet checked on the board. ') +
      'Each output’s LED current and max current are on the Power tab. Frame rates assume WS2815 timing of about 30 µs per LED.';
    // what push will set: the values to enter by hand are in the tables (here and on the Power tab); the cfg.json form
    // (npm run gen writes the same text to wled-files/cfg-led.json) is folded away, for reference: there's nowhere in
    // WLED to paste it
    const outs = M.outputs.map(o => ({ start: o.start, stop: o.stop }));
    $('cfgLedOut').value = cfgLedJson(outs, recommendedLimits(outs, POWER), CTL);
    $('cfgLedNote').textContent = 'To set these by hand in WLED’s LED Preferences: each output’s start, length and GPIO from the table above, ' +
      `LED type ${CTL.ledType}, colour order ${CTL.colourOrder}, and from the Power tab the per-output limiter with each output’s LED current and max current` +
      (CTL.bootPreset === null ? '. ' : `, and “Apply preset ${CTL.bootPreset} at boot”. `) +
      'npm run push will set them for you once it’s written, and never the network settings. ' +
      (CTL.gpioConfirmed ? '' : 'The pins aren’t checked on the board yet, so push will keep the board’s own until they are. ') +
      (CTL.bootPreset === null ? 'No boot preset chosen (src/sculpture.json, controller.bootPreset), so the board keeps its own.' : `Boot preset: ${CTL.bootPreset}, the preset that runs at power-on.`);
  }

