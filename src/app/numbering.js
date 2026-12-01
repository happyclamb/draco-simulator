  /* ---- bring presets up to date with the current wiring and ledmap ---- */
  function currentParts(mapInstalled = mapOn()) {
    const parts = {}, groups = sectionGroups(mapInstalled);
    groups.forEach(g => { parts[g.n] = { start: g.start, stop: g.stop, grp: g.grp || 1 }; });
    if (!mapInstalled) M.segments.forEach(sg => { parts[sg.name] = { start: sg.start, stop: sg.stop, grp: 1, rev: !!sg.rev }; });
    const tubes = groups.filter(g => !g.hub), hubs = groups.filter(g => g.hub);
    if (tubes.length) parts['All tubes'] = { start: Math.min(...tubes.map(g => g.start)), stop: Math.max(...tubes.map(g => g.stop)), grp: mapInstalled ? Math.min(...tubes.map(g => g.grp || 1)) : 1 };
    if (hubs.length) parts['All hubs'] = { start: Math.min(...hubs.map(g => g.start)), stop: Math.max(...hubs.map(g => g.stop)), grp: 1 };
    parts['Sculpture'] = { start: 0, stop: M.leds.n, grp: 1 };
    spiralMap().blocks.filter(b => b.kind !== 'hub').forEach(b => { parts[b.name] = { start: b.start, stop: b.stop, grp: 1 }; });
    flameTips(mapInstalled).forEach(t => { parts[t.n] = { start: t.start, stop: t.stop, grp: 1 }; });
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
        const fromSample = !!(own && own[e.n]), k = e.n && (fromSample ? own[e.n] : parts[e.n]);
        if (!k) { if (e.n) unknown.push(e.n); return; }
        // the generic repair keeps two kinds of grouping the designer leaves alone ("Also kept: grouping N"):
        // a grouping that covered its whole segment (a flame-tip hub lit as one) becomes the part's new length, so it
        // stays whole when LED counts change; a whole multiple of the part's grouping (a tube's rings two at a time)
        // is kept. Any other grouping is the part's. A sample's segment takes the sample's numbering as it is.
        const len = (e.stop | 0) - (e.start | 0), whole = len > 1 && Number.isInteger(e.grp) && e.grp >= len;
        const grp = fromSample ? k.grp : whole ? Math.max(1, k.stop - k.start) :
          k.grp > 1 && Number.isInteger(e.grp) && e.grp > k.grp && e.grp % k.grp === 0 ? e.grp : k.grp;
        if (e.start !== k.start || e.stop !== k.stop || (e.grp || 1) !== grp || (k.rev !== undefined && !!e.rev !== k.rev)) {
          e.start = k.start; e.stop = k.stop; e.grp = grp; if (k.rev !== undefined) e.rev = k.rev; did = true;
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
      if (!draftPlaying() && !presetList.find(x => x.id === activeId) && presetList.length) runPreset(defaultPreset().id);
    }
    const st = $('psStatus');
    if (res.changed || !auto || res.stuck.length || res.kept.length) {
      st.classList.remove('err');
      st.textContent = (res.changed ? `Updated ${res.changed} preset${res.changed === 1 ? '' : 's'} to the current wiring and ledmap.` : 'All presets already match the current wiring and ledmap.') +
        (res.kept.length ? ` Kept your changes to ${res.kept.join(', ')}: ${res.kept.length === 1 ? 'it differs' : 'they differ'} from the built-in sample, so only the numbering was updated.` : '') +
        (res.stuck.length ? ` Couldn’t place some segments because their names don’t match a part of the sculpture: ${res.stuck.join('; ')}. Update those by hand or re-export them.` : '');
    }
  }

  // ---- the repo's presets (presets/presets.json, built in as REPO_PRESETS): the presets the controller runs ----
  // A first visit starts from them. A browser with presets of its own keeps them; when the repo's copy has changed since
  // this browser took it (or turned it down), it's offered, as the Layout tab offers a newer saved layout. TAKEN_KEY
  // remembers which repo copy that was; the presets key itself is never changed (CLAUDE.md, Storage keys).
  const TAKEN_KEY = 'sculpture-preview-presets-repo-v1';
  const REPO_FROM = REPO_PRESETS ? configFingerprint(parsePresets(REPO_PRESETS).obj) : null;
  const setTaken = () => { try { localStorage.setItem(TAKEN_KEY, REPO_FROM); } catch (e) {} };
  // the presets in `text` that the repo's copy doesn't have the same (samePreset: WLED's re-save quirks don't count)
  function differsFromRepo(text) {
    const mine = parsePresets(text), repo = parsePresets(REPO_PRESETS).obj;
    if (mine.error || mine.single) return null;
    const keys = [...new Set([...Object.keys(mine.obj), ...Object.keys(repo)])].filter(k => /^\d+$/.test(k));
    return keys.filter(k => {
      const a = mine.obj[k], b = repo[k], empty = v => !v || typeof v !== 'object' || !Object.keys(v).length;
      return empty(a) !== empty(b) || (!empty(a) && !samePreset(a, b));
    }).map(k => (mine.obj[k] && mine.obj[k].n) || (repo[k] && repo[k].n) || `preset ${k}`);
  }
  function showRepoOffer(names) {
    $('psRepoOffer').hidden = $('psRepoOfferBtns').hidden = !names;
    $('psRepoOffer').textContent = names ? `The repo’s presets (the ones the controller runs) changed since this browser took them: ${names.length} ${names.length === 1 ? 'differs' : 'differ'} from this browser’s` +
      ` (${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}). “Use the repo’s” replaces this browser’s presets; “Keep mine” keeps them until the repo’s change again.` : '';
  }
  // the repo's presets, or the built-in samples if the repo has none
  const basePresets = () => REPO_PRESETS || fmtPresets(samplePresets());
  function useRepoPresets() {
    const t = basePresets();
    $('psText').value = t;
    try { localStorage.setItem(STORE_KEY, t); } catch (e) {}
    if (REPO_PRESETS) setTaken();
    showRepoOffer(null);
    activeId = null; resetSim();
    loadText(t, false);
    applyFix(true);
  }
  $('psRepoUse').onclick = useRepoPresets;
  // Revert: the only preset button (new presets come in by pasting into the box). Asks before throwing away changes.
  $('psRevert').onclick = () => {
    const mine = parsePresets($('psText').value), base = parsePresets(basePresets()).obj;
    const same = !mine.error && !mine.single && Object.keys({ ...mine.obj, ...base }).every(k => !/^\d+$/.test(k) ||
      JSON.stringify(mine.obj[k] || {}) === JSON.stringify(base[k] || {}) || (mine.obj[k] && base[k] && samePreset(mine.obj[k], base[k])));
    const what = REPO_PRESETS ? 'the repo’s presets (presets/presets.json)' : 'the built-in sample presets';
    if (!same && !window.confirm(`Replace the presets here with ${what}? Changes made in this browser will be lost.`)) return;
    useRepoPresets();
    $('psStatus').textContent = `Reverted to ${what}.`;
  };
  $('psRepoKeep').onclick = () => { setTaken(); showRepoOffer(null); };

  function initPresets() {
    let text = null, taken = null;
    try { text = localStorage.getItem(STORE_KEY); taken = localStorage.getItem(TAKEN_KEY); } catch (e) {}
    const own = !!text;
    if (!own) { text = REPO_PRESETS || fmtPresets(samplePresets()); if (REPO_PRESETS) setTaken(); }
    $('psText').value = text;
    loadText(text, false);
    applyFix(true);   // bring saved presets up to the current numbering
    // compared after that, so presets that only differ in an older numbering aren't offered a "change"
    let offer = null;
    if (own && REPO_PRESETS && taken !== REPO_FROM) {
      const names = differsFromRepo($('psText').value);
      if (names && names.length) offer = names; else if (names) setTaken();   // the same presets: nothing to offer
    }
    showRepoOffer(offer);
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

