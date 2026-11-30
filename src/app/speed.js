  /* ---- effect speed: sets sx on the running preset and writes it back into the JSON ---- */
  const showingItem = () => presetList.find(x => String(x.id) === String(showingId));
  function syncSpeed() {
    const item = showingItem(), segs = item ? presetSegs(item.p) : [];
    const el = $('fxSpeed'), out = document.querySelector('output[for="fxSpeed"]'), note = $('fxSpeedNote');
    el.disabled = !segs.length;
    if (!segs.length) { out.textContent = '—'; note.hidden = true; return; }
    const vals = sim.getState().seg.map(s => s.sx);
    const v = vals.length ? vals[0] : 128;
    el.value = v; out.textContent = v;
    const mixed = new Set(vals).size > 1;
    note.hidden = !mixed;
    note.textContent = mixed ? 'Segments in this preset run at different speeds. Moving the slider sets them all to the same speed.' : '';
  }
  // the presets JSON, after an edit to a preset in it: into the text box and the browser's storage. Returns an
  // error message instead if the box has a JSON error (the edit then can't be written into it).
  function savePresetsText() {
    if ($('psStatus').classList.contains('err')) return 'Fix the JSON error first';
    const t = presetsSingle ? fmtSingle(presetsDoc) : fmtPresets(presetsDoc);
    $('psText').value = t;
    try { localStorage.setItem(STORE_KEY, t); } catch (e) {}
    return null;
  }
  let speedTimer = null;
  $('fxSpeed').oninput = () => {
    const v = parseInt($('fxSpeed').value, 10), item = showingItem();
    document.querySelector('output[for="fxSpeed"]').textContent = v;
    $('fxSpeedNote').hidden = true;
    sim.applyState({ seg: sim.getState().seg.map(s => ({ id: s.id, sx: v })) });
    if (!item) return;
    presetSegs(item.p).forEach(e => { e.sx = v; });
    clearTimeout(speedTimer);
    speedTimer = setTimeout(() => {
      const st = $('psStatus'), err = savePresetsText();
      st.textContent = err ? `${err}, then the new speed can be saved into it.` : `Speed ${v} saved into “${item.n}” in the JSON below.`;
    }, 300);
  };


  /* ---- brightness: the slider changes only what's lit now (as in WLED); this button saves it into the preset ---- */
  // enabled when a preset is showing (in a playlist, the step running now) and its saved "bri" differs from the slider's
  function syncBriSave() {
    const item = showingItem(), b = sim.getState().bri, btn = $('briSave');
    btn.disabled = !item || item.p.bri === b;
    btn.textContent = item ? `Save ${Math.round(b / 2.55)}% to “${item.n}”` : 'Save brightness to preset';
  }
  $('briSave').onclick = () => {
    const item = showingItem();
    if (!item) return;
    const b = sim.getState().bri, st = $('psStatus'), old = item.p.bri;
    item.p.bri = b;
    const err = savePresetsText();
    if (err) { if (old === undefined) delete item.p.bri; else item.p.bri = old; st.textContent = `${err}, then the brightness can be saved into it.`; return; }
    clearPresetPower('The presets changed since they were measured.');
    st.textContent = `Brightness ${b} (${Math.round(b / 2.55)}%) saved into “${item.n}” in the JSON below.`;
    syncBriSave();
  };

  /* ---- New preset: the sculpture split into named segments, to finish in WLED ---- */
  // the segments for each split, with the names "Update numbering" knows (CLAUDE.md, "Names are a contract")
  function splitGroups(style) {
    if (style === 'whole') return [{ n: 'Sculpture', start: 0, stop: M.leds.n, grp: 1 }];
    const g = sectionGroups();
    if (style === 'tubeshubs') {
      // tubes and hubs are each one unbroken block, with or without ledmap.json
      const t = g.filter(x => !x.hub), h = g.filter(x => x.hub);
      return [{ n: 'All tubes', start: t[0].start, stop: t[t.length - 1].stop, grp: Math.min(...t.map(x => x.grp || 1)) },
        { n: 'All hubs', start: h[0].start, stop: h[h.length - 1].stop, grp: 1 }];
    }
    // each strip: only without ledmap.json (with it, a tube's strips are interleaved as rings)
    if (style === 'strip' && !mapOn()) return M.segments.map(sg => ({ n: sg.name, start: sg.start, stop: sg.stop, grp: 1, rev: !!sg.rev }));
    return g.map(x => ({ n: x.n, start: x.start, stop: x.stop, grp: x.grp || 1 }));
  }
  const SPLIT_NAMES = { strip: 'each strip and hub', section: 'each section and hub', tubeshubs: 'all tubes, all hubs', whole: 'one segment' };
  $('psBlank').onclick = () => {
    const st = $('psStatus');
    if (st.classList.contains('err')) { st.textContent = 'Fix the JSON error first, then the new preset can be added to it.'; return; }
    if (!presetsDoc || presetsSingle) { st.textContent = 'The box holds one preset, not a presets.json: replace it with the sample presets or paste your presets.json first.'; return; }
    let id = 1; while (id <= 250 && presetsDoc[String(id)] !== undefined) id++;
    if (id > 250) { st.textContent = 'Every preset number (1–250) is taken.'; return; }
    const style = $('psSplit').value, groups = splitGroups(style);
    const seg = groups.map((x, k) => ({ id: k, n: x.n, start: x.start, stop: x.stop, grp: x.grp, spc: 0, of: 0, on: true, bri: 255,
      rev: !!x.rev, mi: false, sel: k === 0, fx: fxId('Solid'), col: [[255, 255, 255], [0, 0, 0], [0, 0, 0]], pal: 0 }));
    for (let k = seg.length; k < 32; k++) seg.push({ id: k, stop: 0 });   // clears segments a preset before it left
    const name = `New preset (${SPLIT_NAMES[style]})`;
    presetsDoc[String(id)] = { n: name, ledmap: 0, on: true, bri: 128, seg };
    const t = fmtPresets(presetsDoc);
    $('psText').value = t;
    try { localStorage.setItem(STORE_KEY, t); } catch (e) {}
    loadText(t, false);
    runPreset(id);
    st.textContent = `Added “${name}” as preset ${id}. Upload presets.json (Downloads menu), then pick each segment’s effect in WLED and save.`;
  };
