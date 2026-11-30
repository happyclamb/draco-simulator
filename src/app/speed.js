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
      const st = $('psStatus');
      if (st.classList.contains('err')) { st.textContent = 'Fix the JSON error first, then the new speed can be saved into it.'; return; }
      const t = presetsSingle ? fmtSingle(presetsDoc) : fmtPresets(presetsDoc);
      $('psText').value = t;
      try { localStorage.setItem(STORE_KEY, t); } catch (e) {}
      st.textContent = `Speed ${v} saved into “${item.n}” in the JSON below.`;
    }, 300);
  };

