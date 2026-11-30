  /* ---- bring presets up to date with the current wiring and ledmap ---- */
  function currentParts() {
    const parts = {}, groups = sectionGroups();
    groups.forEach(g => { parts[g.n] = { start: g.start, stop: g.stop, grp: g.grp || 1 }; });
    if (!mapOn()) M.segments.forEach(sg => { parts[sg.name] = { start: sg.start, stop: sg.stop, grp: 1, rev: !!sg.rev }; });
    const tubes = groups.filter(g => !g.hub), hubs = groups.filter(g => g.hub);
    if (tubes.length) parts['All tubes'] = { start: Math.min(...tubes.map(g => g.start)), stop: Math.max(...tubes.map(g => g.stop)), grp: mapOn() ? Math.min(...tubes.map(g => g.grp || 1)) : 1 };
    if (hubs.length) parts['All hubs'] = { start: Math.min(...hubs.map(g => g.start)), stop: Math.max(...hubs.map(g => g.stop)), grp: 1 };
    parts['Sculpture'] = { start: 0, stop: M.leds.n, grp: 1 };
    spiralMap().blocks.filter(b => b.kind !== 'hub').forEach(b => { parts[b.name] = { start: b.start, stop: b.stop, grp: 1 }; });
    flameTips().forEach(t => { parts[t.n] = { start: t.start, stop: t.stop, grp: 1 }; });
    return parts;
  }
  // returns { changed: number of presets updated, stuck: ["Preset name: reason"], kept: [names of edited samples] }
  function fixNumbering(doc, single) {
    const parts = currentParts(), samples = samplePresets(), byName = {};
    Object.values(samples).forEach(p => { if (p && p.n) byName[p.n] = p; });
    let changed = 0; const stuck = [], kept = [];
    // old samples, the slot they were in, and the sample that replaced them (by name: slots moved when Full white became 1)
    const RETIRED = { Pacifica: { slot: '4', now: 'Spiral' }, 'Fire tubes, breathing hubs': { slot: '5', now: 'Fire tubes, flame-tip hubs' } };
    const fixOne = (p, setP, key) => {
      if (!p || typeof p !== 'object') return;
      // a sample playlist: an earlier built-in version is replaced with the current one; an edited one is kept
      if (p.playlist) {
        const fresh = !single && p.n && byName[p.n];
        if (fresh && fresh.playlist && (PLAYLIST_HISTORY[p.n] || []).includes(JSON.stringify(p.playlist))) { setP(JSON.parse(JSON.stringify(fresh))); changed++; }
        return;
      }
      const gone = !single && p.n && RETIRED[p.n];
      if (gone && gone.slot === key && byName[gone.now]) { setP(JSON.parse(JSON.stringify(byName[gone.now]))); changed++; return; }
      // a preset with a sample's name: replace it if it's that sample (renumbered or an older built-in version);
      // if the owner edited it, keep it and take each segment's numbering from the sample's segment of the same name
      // (the generic repair below would lose sample-specific grouping, like the flame-tip hubs')
      let own = null, mapRestored = false;
      if (!single && p.n && byName[p.n]) {
        const fresh = byName[p.n];
        if (sampleUpdate(p, fresh, SAMPLE_HISTORY[p.n] || []) !== 'edited') {
          if (JSON.stringify(fresh) !== JSON.stringify(p)) { setP(JSON.parse(JSON.stringify(fresh))); changed++; }
          return;
        }
        kept.push(p.n);
        if (p.ledmap === undefined && fresh.ledmap !== undefined) { p.ledmap = fresh.ledmap; mapRestored = true; }   // WLED drops it on re-save
        own = {};
        presetSegs(fresh).forEach(e => { if (e.n) own[e.n] = { start: e.start, stop: e.stop, grp: e.grp || 1 }; });
      }
      let did = mapRestored; const unknown = [];
      presetSegs(p).forEach(e => {
        const k = e.n && ((own && own[e.n]) || parts[e.n]);
        if (!k) { if (e.n) unknown.push(e.n); return; }
        if (e.start !== k.start || e.stop !== k.stop || (e.grp || 1) !== k.grp || (k.rev !== undefined && !!e.rev !== k.rev)) {
          e.start = k.start; e.stop = k.stop; e.grp = k.grp; if (k.rev !== undefined) e.rev = k.rev; did = true;
        }
      });
      // with more than one ledmap, every preset must say which one it uses (WLED otherwise keeps the last one loaded)
      if (p.seg && p.ledmap === undefined) { p.ledmap = 0; did = true; }
      if (did) changed++;
      if (unknown.length) stuck.push(`${p.n || 'Unnamed preset'}: ${unknown.slice(0, 3).join(', ')}${unknown.length > 3 ? '…' : ''}${mapOn() && unknown.some(n => / strip [A-F]$/.test(n)) ? ' (single strips are merged into rings by the ledmap)' : ''}`);
    };
    if (single) fixOne(doc, () => {});
    else Object.keys(doc).forEach(k => fixOne(doc[k], v => { doc[k] = v; }, k));
    return { changed, stuck, kept };
  }
  function applyFix(auto) {
    const r = parsePresets($('psText').value);
    if (r.error || !r.obj) { if (!auto) { $('psStatus').textContent = 'Fix the JSON error first, then the numbering can be updated.'; $('psStatus').classList.add('err'); } return; }
    const res = fixNumbering(r.obj, !!r.single);
    if (res.changed) {
      const t = r.single ? fmtSingle(r.obj) : fmtPresets(r.obj);
      $('psText').value = t;
      try { localStorage.setItem(STORE_KEY, t); } catch (e) {}
      resetSim();
      loadText(t, true);
      if (!presetList.find(x => x.id === activeId) && presetList.length) runPreset(defaultPreset().id);
    }
    const st = $('psStatus');
    if (res.changed || !auto || res.stuck.length || res.kept.length) {
      st.classList.remove('err');
      st.textContent = (res.changed ? `Updated ${res.changed} preset${res.changed === 1 ? '' : 's'} to the current wiring and ledmap.` : 'All presets already match the current wiring and ledmap.') +
        (res.kept.length ? ` Kept your changes to ${res.kept.join(', ')}: ${res.kept.length === 1 ? 'it differs' : 'they differ'} from the built-in sample, so only the numbering was updated.` : '') +
        (res.stuck.length ? ` Couldn’t place some segments because their names don’t match a part of the sculpture: ${res.stuck.join('; ')}. Update those by hand or re-export them.` : '');
    }
  }
  $('psFix').onclick = () => applyFix(false);

  function initPresets() {
    let text = null;
    try { text = localStorage.getItem(STORE_KEY); } catch (e) {}
    if (!text) text = fmtPresets(samplePresets());
    $('psText').value = text;
    loadText(text, false);
    applyFix(true);   // bring saved presets up to the current numbering
  }
  let psTimer = null;
  $('psText').addEventListener('input', () => {
    clearTimeout(psTimer);
    psTimer = setTimeout(() => {
      const t = $('psText').value;
      try { localStorage.setItem(STORE_KEY, t); } catch (e) {}
      loadText(t, true);
    }, 400);
  });
  $('psSample').onclick = () => {
    const t = fmtPresets(samplePresets());
    $('psText').value = t;
    try { localStorage.setItem(STORE_KEY, t); } catch (e) {}
    activeId = null; resetSim();
    loadText(t, false);
  };

