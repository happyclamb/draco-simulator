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
