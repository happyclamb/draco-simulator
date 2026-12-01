// Design / Config mode: the header button swaps the tabs for the preset designer (#designPane).
  // Config keeps the draft playing (presets.js shows "Design (unsaved)"); coming back plays it again.
  function setDesignMode(on) {
    $('panel').classList.toggle('design-mode', on);
    $('designPane').hidden = !on;
    $('modeBtn').textContent = on ? 'Config' : 'Design';
    $('modeBtn').setAttribute('aria-pressed', String(on));
    if (on) { if (design) playDraft(true); else openDraft('new'); renderDesigner(); }
    else { showBri(); renderNow(); }
  }
  $('modeBtn').onclick = () => setDesignMode(!$('panel').classList.contains('design-mode'));

  // the named parts a look can use, as if ledmap.json is installed on the controller (as it will be), whatever the
  // LedMap tab's "ledmap.json installed" box says: the preset is written for the real controller, not the simulator's toggle
  function designParts(mapId) {
    const all = currentParts(true), spiral = spiralMap().blocks.filter(b => b.kind !== 'hub').map(b => b.name), tips = flameTips(true).map(t => t.n);
    const hubs = sectionGroups(true).filter(g => g.hub).map(g => g.n), secs = sectionGroups(true).filter(g => !g.hub).map(g => g.n);
    if (mapId === 2) return spineParts();   // head to tail with the hubs between the tubes, then Sculpture
    const names = mapId === 1 ? [...spiral, ...hubs, 'All hubs', 'Sculpture'] : [...secs, 'All tubes', ...tips, ...hubs, 'All hubs', 'Sculpture'];
    const out = {};
    names.forEach(n => { out[n] = all[n]; });   // Hubs by height (3) has Body order's parts
    return out;
  }

  // The look being designed is `design` (declared in presets.js): { draft, slot ('new' or the slot it came from),
  // base (fmtSingle of that slot's preset when opened, for the stale check), playing (the model shows the draft),
  // changed (edited since opened or saved), prev (what ran before the draft started: activeId and playlist) }.
  // A changed draft is kept in storage as { draft, slot, base, needsPart }, so it survives a reload; Save and Discard clear it.
  // (needsPart: the flagged segment ids, so a reload mid ledmap switch still holds Save until each has a part)
  // UI-only: the segment being edited (its id), and the segments a ledmap switch left without a part (ids).
  const DESIGN_KEY = 'sculpture-preview-design-v1';
  let selSeg = null, needsPart = new Set();
  // what preset-design.js needs to tell the segments the designer edits from the ones it keeps as they are
  const DESIGN_FX = { ported: PORTED, names: INFO.effects, copySegment: fxId('Copy Segment') };
  const draftMap = () => (typeof design.draft.ledmap === 'number' ? design.draft.ledmap | 0 : 0);
  const draftView = (s, i) => (needsPart.has(segmentId(s, i)) ? { kind: 'need' } : segmentView(s, designParts(draftMap()), DESIGN_FX));
  const singleItem = slot => presetList.find(x => String(x.id) === String(slot) && !x.p.playlist);

  function storeDesign() {
    try { localStorage.setItem(DESIGN_KEY, JSON.stringify({ draft: design.draft, slot: design.slot, base: design.base, needsPart: [...needsPart] })); } catch (e) {}
  }
  function forgetDesign() { try { localStorage.removeItem(DESIGN_KEY); } catch (e) {} }

  // a draft from a saved single preset (by slot), or a new look; unchanged, so not stored
  function startDraft(slot) {
    const item = slot === 'new' ? null : singleItem(slot);
    design = { draft: item ? JSON.parse(JSON.stringify(item.p)) : newPreset('New preset', designParts(0)), slot: item ? item.id : 'new',
      base: item ? fmtSingle(item.p) : '', playing: !!(design && design.playing), prev: design ? design.prev : null, changed: false };
    forgetDesign();
    resetSelection();
  }
  function resetSelection() {
    needsPart = new Set();
    const segs = segmentsOf(design.draft), first = segs.findIndex((s, i) => draftView(s, i).kind === 'edit');
    selSeg = first < 0 ? null : segmentId(segs[first], first);
    if (state.identify && /^d/.test(state.identify.key)) state.identify = null;
  }
  function openDraft(slot) { startDraft(slot); playDraft(true); }
  // after the Presets tab's Revert: the unsaved design is dropped. In design mode the designer reopens its preset as the
  // reverted presets have it (or a new one, if that slot is gone); otherwise the draft is simply forgotten
  function designReverted() {
    if (!design) return;
    const slot = design.slot !== 'new' && singleItem(design.slot) ? design.slot : 'new';
    forgetDesign();
    if ($('designPane').hidden) { design = null; return; }
    openDraft(slot); renderDesigner();
  }

  // the model shows the draft: from power-on state when it's (re)started, else as a live change to what's running.
  // Taking over from a preset or playlist remembers it, for Discard.
  function playDraft(fresh) {
    if (!design.playing) {
      design.prev = { activeId, playlist };
      design.playing = true; showingId = null; extraNotes = []; fresh = true;
    }
    if (fresh) { playlist = null; resetSim(); resetPowerPeak(); }
    mapAsked = draftMap();
    sim.applyState(design.draft);
    if (fresh) { showBri(); syncSpeed(); syncBriSave(); renderPresetButtons(); renderNow(); }
  }
  // every edit goes through here: the new draft is stored and plays at once
  function changeDraft(next) {
    design.draft = next; design.changed = true;
    storeDesign();
    playDraft(false);
    syncDesignSave();
  }
  // one segment changed by fn (a preset-design.js function, or a field set)
  function changeSeg(id, fn) {
    changeDraft({ ...design.draft, seg: segmentsOf(design.draft).map((s, i) => (segmentId(s, i) === id ? fn(s) : s)) });
  }

  // after a reload: design mode opens on the stored draft. One that can't be read opens a new look; one whose slot
  // is gone keeps its work as a new look (Save as new still saves it).
  function restoreDesign() {
    let raw = null;
    try { raw = localStorage.getItem(DESIGN_KEY); } catch (e) {}
    if (raw === null) return;
    let v = null;
    try { v = JSON.parse(raw); } catch (e) {}
    const ok = !!v && typeof v === 'object' && !!v.draft && typeof v.draft === 'object' && !Array.isArray(v.draft) &&
      segmentsOf(v.draft).some(s => s && typeof s === 'object');
    let note = 'Unsaved design restored';
    if (!ok) { startDraft('new'); note = 'The unsaved design stored in this browser couldn’t be read, so this is a new preset.'; }
    else {
      // a slot is 'new', a preset number, or 'pasted' (a single preset in the box); anything else is treated as new
      const slotOk = v.slot === 'pasted' || (typeof v.slot === 'number' && Number.isInteger(v.slot)) || (typeof v.slot === 'string' && /^\d+$/.test(v.slot));
      // presets that can't be read (a JSON error in the box) can't say whether the slot is still there: keep it
      const unread = slotOk && v.slot !== 'pasted' && !!parsePresets($('psText').value).error;
      const item = slotOk && !unread ? singleItem(v.slot) : null;
      const slot = item ? item.id : unread ? (typeof v.slot === 'number' ? v.slot : +v.slot) : 'new';
      design = { draft: v.draft, slot, base: (item || unread) && typeof v.base === 'string' ? v.base : '', playing: false, prev: null, changed: true };
      if (unread) note += `. The presets couldn’t be read (the Presets tab’s JSON has an error), so preset ${v.slot} couldn’t be checked: the draft is kept.`;
      else if (slotOk && !item) note += `. Preset ${v.slot} isn’t in the presets any more: Save as new keeps it.`;
      resetSelection();
      const ids = new Set(segmentsOf(design.draft).map((s, i) => segmentId(s, i)));
      needsPart = new Set((Array.isArray(v.needsPart) ? v.needsPart : []).filter(id => ids.has(id)));
      // a draft stored by an older build (other LED counts) has its named segments put where their parts are now
      design.draft = placedDraft(design.draft);
      storeDesign();
    }
    setDesignMode(true);
    $('dzNote').textContent = note;
  }

  // the presets changed (the box edited, Revert, a renumbering): the picker lists them again, a slot that's gone makes
  // the draft a new look, and a draft that's playing goes on playing (presets.js doesn't run a preset over it)
  function designPresetsChanged() {
    const item = design.slot === 'new' ? null : singleItem(design.slot);
    if (design.slot !== 'new' && !item) {
      design.slot = 'new'; design.base = '';
      if (design.changed) storeDesign();
    } else if (item && !design.changed && fmtSingle(item.p) !== design.base) startDraft(design.slot);   // unchanged: open it as it is now
    if (design.playing) playDraft(true);
    if (!$('designPane').hidden) renderDesigner();
  }
  // a draft's named segments put where their parts are now (the same draft if none moved). Grouping is otherwise
  // left as it is (the designer sets it only when a part is chosen), with fixNumbering's rule for the presets: a
  // grouping that covered its whole segment (a flame-tip hub lit as one) becomes the new length; fixNumbering also
  // keeps a whole multiple of the part's grouping (a doubled Tail, "Also kept: grouping 6"), as the draft does
  function placedDraft(draft) {
    const parts = designParts(typeof draft.ledmap === 'number' ? draft.ledmap | 0 : 0);
    let moved = false;
    const seg = segmentsOf(draft).map(s => {
      const k = s && s.n && s.stop !== 0 && parts[s.n];
      if (!k || (s.start === k.start && s.stop === k.stop)) return s;
      moved = true;
      const len = (s.stop | 0) - (s.start | 0), whole = len > 1 && Number.isInteger(s.grp) && s.grp >= len;
      return { ...s, start: k.start, stop: k.stop, ...(whole ? { grp: Math.max(1, k.stop - k.start) } : {}) };
    });
    return moved ? { ...draft, seg } : draft;
  }
  // after a layout change: the draft's named segments follow their parts, as fixNumbering does for the presets
  function designLayoutChanged() {
    const next = placedDraft(design.draft);
    if (next === design.draft) return;
    design.draft = next;
    if (design.changed) storeDesign();
    if (!$('designPane').hidden) renderDesigner();
  }

  // ---- Save, Save as new, Discard: each ends the draft ----
  const SAVED_NOTE = ['Saved in this browser\'s presets. To make it the controller\'s: Downloads → presets.json into ', ['presets/'], ' in the repo, then ', ['npm run push'], '.'];
  function showNote(first) {
    const box = $('dzNote'); box.textContent = first ? first + ' ' : '';
    SAVED_NOTE.forEach(x => { if (typeof x === 'string') box.append(x); else { const c = document.createElement('code'); c.textContent = x[0]; box.appendChild(c); } });
  }
  function saveDesign(asNew) {
    const r = parsePresets($('psText').value), say = t => { $('dzNote').textContent = t; };
    if (needsPart.size) { syncDesignSave(); return; }   // the note says which segments still need a part
    if (!asNew && design.slot === 'new') return;         // a new look has no slot to save into
    if (r.error) { say('The Presets tab’s JSON has an error. Fix it there, then save.'); return; }
    // what's written: the named segments where their parts are now, and always the ledmap (WLED keeps the last one loaded)
    const draft = { ...placedDraft(design.draft), ledmap: draftMap() };
    let text, slot = design.slot, first = '';
    if (r.single) {
      // the box holds one preset, not a presets.json: Save replaces it; there are no slots to save a new one into
      if (asNew) { say('The Presets tab holds a single preset, so there’s no slot to save a new one into. Paste a whole presets.json there first.'); return; }
      if (fmtSingle(r.obj) !== design.base && !window.confirm('The preset has changed since you opened it (edited or renumbered). Replace it with this design?')) return;
      text = fmtSingle(draft);
    } else if (asNew) {
      // a copy keeps its own name: a second preset with a sample's name would be taken for an old copy of the sample
      const taken = new Set(Object.values(r.obj).map(x => x && x.n).filter(Boolean)), name = draft.n || 'New preset';
      let n = name;
      for (let k = 2; taken.has(n); k++) n = `${name} ${k}`;
      draft.n = n;
      const res = saveAsNew(r.obj, draft, CTL.bootPreset);
      if ('error' in res) { say(res.error); return; }
      const tour = res.joinedTour ? res.doc[CTL.bootPreset] : null;
      slot = res.slot; text = fmtPresets(res.doc);
      first = (tour ? `Saved as preset ${slot} and added to the end of “${tour.n || `preset ${CTL.bootPreset}`}”.` :
        `Saved as preset ${slot}. It didn’t join a playlist: the controller has no boot playlist.`) +
        (n !== name ? ` Named “${n}”: “${name}” is taken.` : '');
    } else {
      const now = r.obj[slot];
      if (!now || typeof now !== 'object' || now.playlist) { say(`Preset ${slot} isn’t in the presets any more. Save as new keeps this design.`); return; }
      if (fmtSingle(now) !== design.base &&
        !window.confirm(`Preset ${slot} (“${now.n || 'no name'}”) has changed since you opened it (edited or renumbered). Replace it with this design?`)) return;
      text = fmtPresets(saveInto(r.obj, slot, draft));
    }
    // written as an edit to the box is, so the renumbering, the repo-presets note and the Downloads note all see it
    $('psText').value = text;
    try { localStorage.setItem(STORE_KEY, text); } catch (e) {}
    design.playing = false;
    forgetDesign();
    activeId = slot; playlist = null;   // loadText runs the saved preset (once), as the one that was running
    loadText(text, true);
    startDraft(slot);   // the designer stays on the saved look, unchanged
    renderDesigner();
    showNote(first);
  }
  $('dzSave').onclick = () => saveDesign(false);
  $('dzSaveNew').onclick = () => saveDesign(true);
  // back to the look as saved, and to what ran before the draft started (a playlist carries on where it was)
  $('dzDiscard').onclick = () => {
    const was = design.playing ? design.prev : null;
    design.playing = false;
    startDraft(design.slot);
    if (was) {
      activeId = was.activeId; playlist = was.playlist;
      if (activeId !== null && presetList.some(x => x.id === activeId)) rerunActive();
      else { activeId = null; playlist = null; if (presetList.length) { resetSim(); runPreset(defaultPreset().id); } }
    }
    renderDesigner();
  };
