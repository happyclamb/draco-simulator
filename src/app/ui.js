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
  // a new brightness starts a new peak in the Wiring tab: the peak is for this preset at this brightness
  $('bright').oninput = () => { sim.applyState({ bri: parseInt($('bright').value, 10) }); showBri(); resetPowerPeak(); };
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
    if (b.dataset.tab === 'export') renderExport();
    if (b.dataset.tab === 'ledmap') renderMapTab();
    if (b.dataset.tab === 'presets') renderNow();
  });
  $('collapse').onclick = () => {
    const c = $('panel').classList.toggle('collapsed');
    $('collapse').textContent = c ? 'Show' : 'Hide';
    $('collapse').setAttribute('aria-expanded', String(!c));
  };
  $('resetView').onclick = resetView;

  // hover descriptions for controls marked with data-tip
  const tip = document.createElement('div');
  tip.id = 'tip'; tip.hidden = true; tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  document.querySelectorAll('[data-tip]').forEach(el => {
    el.addEventListener('mouseenter', () => {
      tip.textContent = el.dataset.tip; tip.hidden = false;
      const r = el.getBoundingClientRect();
      let top = r.bottom + 6;
      if (top + tip.offsetHeight > window.innerHeight - 8) top = r.top - tip.offsetHeight - 6;
      tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - tip.offsetWidth - 8)) + 'px';
      tip.style.top = Math.max(8, top) + 'px';
    });
    el.addEventListener('mouseleave', () => { tip.hidden = true; });
  });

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
  // the peak starts again from the next reading: on a new preset, a new brightness, or the Reset peak button
  function resetPowerPeak() { pwPeak = null; pwNext = 0; }
  $('pwReset').onclick = () => resetPowerPeak();
  // after each rebuild: the table's rows, the full-white figures and what they mean
  function renderPowerTable() {
    const outs = M.outputs.map(o => ({ name: o.name, start: o.start, stop: o.stop }));
    pwFull = fullWhitePower(outs, POWER); resetPowerPeak();
    const tb = document.querySelector('#pwTable tbody'); tb.innerHTML = '';
    pwFull.outputs.forEach((o, j) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td></td><td class="num">${o.leds}</td><td class="num"></td><td class="num"></td><td class="num${o.overFuse ? ' over' : ''}">${fmtA(o.amps)} A</td>`;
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
  }
  // from the render loop: the frame just drawn, four times a second, at the brightness WLED applies (linear; the
  // screen's brightness curve is only for drawing)
  function renderPower(px, now) {
    if (!pwFull || now < pwNext) return;
    pwNext = now + 250;
    const st = sim.getState();
    const est = powerEstimate(px, M.outputs.map(o => ({ name: o.name, start: o.start, stop: o.stop })), st.on ? st.bri : 0, POWER);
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
      add('out', `Output ${k + 1}: ${o.name}`, o.start, o.stop, `up to ${fps} fps`);
      o.segs.forEach(j => {
        const sg = M.segments[j];
        add('part ' + sg.kind, sg.kind === 'hub' ? sg.name : sg.name.replace(`${sg.secName} `, '').replace(/^strip/, 'Strip'), sg.start, sg.stop,
          sg.kind === 'hub' ? 'from top fin, clockwise' : (sg.rev ? 'toward head' : 'toward tail'));
      });
    });
    const unused = 8 - M.outputs.length;
    $('wireNote').textContent = `${M.outputs.length} outputs in use${unused > 0 ? `, ${unused} spare on an 8-output controller` : ''}. “Clockwise” is as seen from the head end. Frame rates assume WS2815 timing of about 30 µs per LED.`;
  }

