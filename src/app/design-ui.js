// The preset designer's pane: the look's settings, its segment list (kept segments shown but locked), and the editor
  // for one segment. Every change goes through design.js (changeDraft / changeSeg), so the model shows it at once.
  const KEPT_TIP = 'The designer leaves this segment exactly as it is. Edit it in the Presets tab\'s JSON box.';
  const EDIT_TIP = 'Click to edit this segment below. ✕ removes it (its place in the list stays, so later segments keep their numbers).';
  const EXTRAS_TIP = 'Set in the preset and kept as it is: the designer has no control for it. Edit it in the Presets tab\'s JSON box.';
  const COLOUR_TIPS = ['The effect’s main colour (WLED’s colour 1).', 'The second colour (WLED’s colour 2); many effects use it as the background.', 'The third colour (WLED’s colour 3).'];
  const CTL_NAMES = { sx: 'speed slider', ix: 'intensity slider', c1: 'custom slider 1', c2: 'custom slider 2', c3: 'custom slider 3, which runs 0–31', o1: 'option 1', o2: 'option 2', o3: 'option 3' };
  const ctlTip = (key, label, fx) => `${label}: one of ${fx}’s own controls (WLED’s ${CTL_NAMES[key]}). What it changes is in the description under Effect.`;
  // what each ledmap is for, shown under the Ledmap list like an effect's description
  const MAP_DESCRIPTIONS = {
    0: 'Body order: each tube as rings from head to tail, then the four hubs. The everyday map: every part, plus All tubes and All hubs.',
    1: 'Spiral: a light path that corkscrews down the body, then the rest of the tube LEDs, then the hubs. For a single moving light.',
    2: 'Spine: head to tail with each hub between its two tubes, so a full-body effect on Sculpture flows through the vertebrae. No All tubes or All hubs.',
    3: 'Hubs by height: Body order, but each hub rises from the bottom to the top fin, both sides at once. For flames or a fill climbing the vertebrae.'
  };
  const showMapDesc = () => { $('dzMapDesc').textContent = MAP_DESCRIPTIONS[draftMap()] || ''; };
  const NO_SWATCH = 'linear-gradient(90deg, rgb(128, 128, 128), rgb(128, 128, 128))';   // a custom palette: not simulated
  const RANDOM_SWATCH = 'linear-gradient(90deg, rgb(230, 60, 60), rgb(240, 200, 40), rgb(60, 200, 90), rgb(60, 120, 240), rgb(200, 70, 220))';
  // the effects the designer offers: ported, but not Copy Segment (it names a segment by position); Solid first, then by name
  const DESIGN_EFFECTS = INFO.ported.filter(id => id !== DESIGN_FX.copySegment)
    .sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : INFO.effects[a].localeCompare(INFO.effects[b])));
  $('dzFx').innerHTML = '';
  DESIGN_EFFECTS.forEach(id => {
    const o = document.createElement('option');
    o.value = String(id); o.textContent = INFO.effects[id]; o.title = FX_DESCRIPTIONS[INFO.effects[id]] || '';
    $('dzFx').appendChild(o);
  });

  const segById = id => { const segs = segmentsOf(design.draft), i = segs.findIndex((s, k) => segmentId(s, k) === id); return i < 0 ? null : { s: segs[i], i }; };
  const metaOf = s => fxMeta(INFO.fxdata[s.fx | 0] || '');
  // a segment's colours as three [r, g, b] (WLED also takes hex strings; a missing slot is the engine's default)
  function segColours(s) {
    const dflt = [[255, 160, 0], [0, 0, 0], [0, 0, 0]];
    return dflt.map((d, i) => {
      const c = Array.isArray(s.col) ? s.col[i] : undefined;
      if (Array.isArray(c)) return [c[0] | 0, c[1] | 0, c[2] | 0];
      if (typeof c === 'string' && /^[0-9a-f]{6}/i.test(c)) return [0, 2, 4].map(k => parseInt(c.slice(k, k + 2), 16));
      return d.slice();
    });
  }
  const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
  const palOf = s => (typeof s.pal === 'number' ? s.pal : 0);
  const palShown = (s, pal) => (pal === 0 ? INFO.defaultPalette[s.fx | 0] : pal);   // Default is the effect's own
  // Default means the segment's colours, the effect's own palette or the colour wheel, depending on the effect (defaultUse)
  const palLabel = (s, pal) => (pal === 0 ? defaultLabel(s.fx) : palName(pal));
  const palShort = s => { const pal = palOf(s); if (pal) return palName(pal); const u = defaultUse(s.fx);
    return u === 'colours' ? 'segment colours' : u === 'wheel' ? 'colour wheel' : palName(palShown(s, 0)); };
  const WHEEL_SWATCH = 'linear-gradient(90deg, rgb(255, 0, 0), rgb(255, 255, 0), rgb(0, 255, 0), rgb(0, 255, 255), rgb(0, 0, 255), rgb(255, 0, 255), rgb(255, 0, 0))';
  // a CSS gradient of a palette from info().palx, the "* Color" ones filled from the segment's colours
  function swatch(s, pal) {
    const cols = segColours(s);
    if (pal === 0 && defaultUse(s.fx) === 'wheel') return WHEEL_SWATCH;
    if (pal === 0 && defaultUse(s.fx) === 'colours') {
      // the colours the effect uses (the ones it shows pickers for; all three if it names none), side by side
      const shown = metaOf(s).colours.map((l, k) => (l === null ? null : cols[k])).filter(Boolean), use = shown.length ? shown : cols;
      if (use.length === 1) return `linear-gradient(90deg, rgb(${use[0].join(', ')}), rgb(${use[0].join(', ')}))`;
      return `linear-gradient(90deg, ${use.map((c, k) => `rgb(${c.join(', ')}) ${(k * 100 / use.length).toFixed(1)}%, rgb(${c.join(', ')}) ${((k + 1) * 100 / use.length).toFixed(1)}%`).join(', ')})`;
    }
    const id = palShown(s, pal);
    if (id === 1) return RANDOM_SWATCH;
    let stops = INFO.palx[id];
    if (!stops || !stops.length) return NO_SWATCH;
    if (id === 5 && cols[2].every(v => v === 0)) stops = [[0, 'c1'], [127, 'c1'], [128, 'c2'], [255, 'c2']];   // WLED drops a black colour 3
    const rgb = st => (typeof st[1] === 'string' ? cols[+st[1].slice(1) - 1] : st.slice(1, 4));
    return `linear-gradient(90deg, ${stops.map(st => `rgb(${rgb(st).join(', ')}) ${(st[0] / 2.55).toFixed(1)}%`).join(', ')})`;
  }

  function renderDesigner() {
    if (!design) return;
    const pick = $('dzPreset');
    pick.innerHTML = '<option value="new">New preset</option>';
    presetList.filter(x => !x.p.playlist).forEach(x => {
      const o = document.createElement('option');
      o.value = String(x.id); o.textContent = `${x.id === 'pasted' ? 'Pasted' : x.id} · ${x.n}`;
      pick.appendChild(o);
    });
    pick.value = String(design.slot);
    $('dzName').value = design.draft.n || '';
    $('dzMap').value = String(draftMap()); showMapDesc();
    $('dzBri').value = String(typeof design.draft.bri === 'number' ? design.draft.bri : 128);
    $('dzBri').nextElementSibling.textContent = $('dzBri').value;
    renderSegs(); renderEditor(); syncDesignSave();
  }

  // the segment list: "part · effect · palette" for the ones the designer edits; kept ones locked, with the reason
  function renderSegs() {
    const box = $('dzSegs'); box.innerHTML = '';
    segmentsOf(design.draft).forEach((s, i) => {
      const v = draftView(s, i), id = segmentId(s, i);
      if (v.kind === 'empty') return;
      const r = document.createElement('div');
      r.className = 'dzseg' + (v.kind === 'kept' ? ' kept' : ''); r.tabIndex = 0; r.setAttribute('role', 'listitem');
      const span = (cls, text) => { const e = document.createElement(cls === 'nm' ? 'b' : 'span'); e.className = cls; e.textContent = text; r.appendChild(e); return e; };
      if (v.kind === 'kept') {
        span('lock', '🔒').setAttribute('aria-hidden', 'true');
        span('nm', s.n || `Segment ${id}`);
        span('why', v.reason);
        span('tag', 'kept as is');
        r.dataset.tip = KEPT_TIP;
        if (state.identify && state.identify.key === `d${id}`) r.setAttribute('aria-current', 'true');
        r.onclick = () => identifyKept(id, s);
      } else {
        span('dot', '●').setAttribute('aria-hidden', 'true');
        span('nm', v.kind === 'need' ? s.n || `Segment ${id}` : v.part);
        if (v.kind === 'need') span('tag need', 'needs a part');
        const m = metaOf(s);
        span('fxp', fxName(s.fx | 0) + (m.palette ? ` · ${palShort(s)}` : ''));
        const rm = document.createElement('button');
        rm.type = 'button'; rm.className = 'rm'; rm.textContent = '✕'; rm.dataset.tip = 'Remove this segment';
        rm.setAttribute('aria-label', `Remove ${r.querySelector('.nm').textContent}`);
        rm.onclick = e => { e.stopPropagation(); removeDesignSeg(id); };
        r.appendChild(rm);
        r.dataset.tip = EDIT_TIP;
        if (id === selSeg) r.setAttribute('aria-current', 'true');
        r.onclick = () => { selSeg = id; if (state.identify && /^d/.test(state.identify.key)) state.identify = null; renderSegs(); renderEditor(); };
      }
      r.onkeydown = e => { if (e.target === r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); r.onclick(); } };
      box.appendChild(r);
    });
    $('dzAdd').disabled = !canAddSegment(design.draft);
  }

  // a kept segment can't be edited here; a click lights its LEDs on the model, as a Wiring or LedMap row does
  function identifyKept(id, s) {
    const key = `d${id}`, on = !(state.identify && state.identify.key === key);
    document.querySelectorAll('#wireTable tbody tr, #mapTable tbody tr').forEach(r => r.setAttribute('aria-pressed', 'false'));
    if (on) {
      // the map the model is running (as installMaps loads them): logical LED i lights physical LED map[i]
      const map = mapAsked === 0 ? (mapOn() ? bodyMap() : null) : mapById(mapAsked) ? mapById(mapAsked).make() : null, n = M.leds.n;
      const phys = i => (map ? map[i] : i), start = s.start | 0;
      const stop = Math.min(typeof s.stop === 'number' ? s.stop : start + (s.len | 0), map ? map.length : n);
      const mask = new Uint8Array(n);
      for (let i = start; i < stop; i++) { const k = phys(i); if (k >= 0 && k < n) mask[k] = 1; }
      state.identify = { key, mask, first: phys(start), last: phys(stop - 1) };
    } else state.identify = null;
    selSeg = null;
    renderSegs(); renderEditor();
  }

  function removeDesignSeg(id) {
    needsPart.delete(id);
    changeDraft(removeSegment(design.draft, id));
    if (selSeg === id) selSeg = null;
    renderSegs(); renderEditor(); syncDesignSave();
  }

  // the editor for the selected segment: only the controls its effect uses, with WLED's names for them
  function renderEditor() {
    const at = selSeg === null ? null : segById(selSeg);
    const v = at && draftView(at.s, at.i);
    $('dzEdit').hidden = !v || (v.kind !== 'edit' && v.kind !== 'need');
    if ($('dzEdit').hidden) return;
    const s = at.s, parts = designParts(draftMap()), m = metaOf(s);
    $('dzEditTitle').textContent = v.kind === 'edit' ? v.part : 'New part';
    const extras = v.kind === 'edit' ? v.extras : [];
    $('dzExtras').hidden = !extras.length;
    $('dzExtras').textContent = extras.length ? `Also kept: ${extras.join(', ')}` : '';
    $('dzExtras').dataset.tip = EXTRAS_TIP;
    $('dzPart').replaceChildren(...(v.kind === 'need' ? [new Option('Choose a part', '')] : []), ...Object.keys(parts).map(n => new Option(n, n)));
    $('dzPart').value = v.kind === 'need' ? '' : s.n;
    $('dzFx').value = String(s.fx | 0);
    $('dzFxDesc').textContent = FX_DESCRIPTIONS[fxName(s.fx | 0)] || '';
    $('dzPal').hidden = !m.palette;
    renderPal(s);
    const cols = segColours(s), cbox = $('dzCols');
    cbox.innerHTML = '';
    m.colours.forEach((label, k) => {
      if (label === null) return;
      const l = document.createElement('label'), inp = document.createElement('input'), sp = document.createElement('span');
      inp.type = 'color'; inp.value = hex(cols[k]); sp.textContent = label;
      l.dataset.tip = COLOUR_TIPS[k] + (m.palette ? ' The “* Color” palettes are built from these colours.' : '');
      inp.oninput = () => {
        const c = [1, 3, 5].map(j => parseInt(inp.value.slice(j, j + 2), 16));
        changeSeg(selSeg, g => setColour(g, k, c));
        renderPal(segById(selSeg).s); renderSegs();
      };
      l.append(inp, sp); cbox.appendChild(l);
    });
    cbox.hidden = !cbox.children.length;
    const ctl = $('dzCtl'); ctl.innerHTML = '';
    m.sliders.forEach(({ key, label }) => {
      const row = document.createElement('div'), l = document.createElement('label'), inp = document.createElement('input'), out = document.createElement('output');
      // WLED's c3 runs 0-31 (Segment::custom3 is 5 bits); the other sliders 0-255
      row.className = 'row'; inp.type = 'range'; inp.min = '0'; inp.max = key === 'c3' ? '31' : '255'; inp.id = `dzC_${key}`; l.htmlFor = inp.id; l.textContent = label; l.dataset.tip = ctlTip(key, label, fxName(s.fx | 0));
      inp.value = String(typeof s[key] === 'number' ? s[key] : fxDefaults(m)[key]); out.textContent = inp.value;
      inp.oninput = () => { out.textContent = inp.value; changeSeg(selSeg, g => ({ ...g, [key]: +inp.value })); };
      row.append(l, inp, out); ctl.appendChild(row);
    });
    m.checks.forEach(({ key, label }) => {
      const l = document.createElement('label'), inp = document.createElement('input');
      l.className = 'check'; inp.type = 'checkbox'; inp.checked = !!s[key]; l.dataset.tip = ctlTip(key, label, fxName(s.fx | 0));
      inp.onchange = () => changeSeg(selSeg, g => ({ ...g, [key]: inp.checked }));
      l.append(inp, ` ${label}`); ctl.appendChild(l);
    });
    $('dzRev').checked = !!s.rev; $('dzMi').checked = !!s.mi;
  }

  // the palette picker: a button showing the chosen palette, opening a list with a swatch on every choice
  function renderPal(s) {
    const cur = palOf(s), list = $('dzPalList');
    $('dzPalBtn').querySelector('.sw').style.background = swatch(s, cur);
    $('dzPalBtn').querySelector('.nm').textContent = palLabel(s, cur);
    list.innerHTML = '';
    INFO.palettes.forEach((name, id) => {
      const o = document.createElement('div'), sw = document.createElement('span');
      o.id = `dzPal-${id}`; o.setAttribute('role', 'option'); o.dataset.id = String(id);
      o.setAttribute('aria-selected', String(id === cur));
      sw.className = 'sw'; sw.style.background = swatch(s, id); sw.setAttribute('aria-hidden', 'true');
      o.append(sw, palLabel(s, id));
      o.onclick = () => { choosePal(id); closePal(true); };
      list.appendChild(o);
    });
    list.setAttribute('aria-activedescendant', `dzPal-${cur}`);
  }
  function choosePal(id) {
    changeSeg(selSeg, g => ({ ...g, pal: id }));
    const s = segById(selSeg).s;
    $('dzPalBtn').querySelector('.sw').style.background = swatch(s, id);
    $('dzPalBtn').querySelector('.nm').textContent = palLabel(s, id);
    $('dzPalList').querySelectorAll('[role=option]').forEach(o => {
      const on = o.dataset.id === String(id);
      o.setAttribute('aria-selected', String(on)); o.classList.toggle('active', on);
      if (on && o.scrollIntoView) o.scrollIntoView({ block: 'nearest' });
    });
    $('dzPalList').setAttribute('aria-activedescendant', `dzPal-${id}`);
    renderSegs();
  }
  function closePal(focusBtn) {
    $('dzPalList').hidden = true; $('dzPalBtn').setAttribute('aria-expanded', 'false');
    if (focusBtn) $('dzPalBtn').focus();
  }
  $('dzPalBtn').onclick = () => {
    const list = $('dzPalList');
    if (!list.hidden) { closePal(false); return; }
    list.hidden = false; $('dzPalBtn').setAttribute('aria-expanded', 'true');
    const sel = list.querySelector('[aria-selected="true"]');
    if (sel) { sel.classList.add('active'); if (sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' }); }
    list.focus();
  };
  // the keyboard moves through the palettes and plays each on the model, as a select does; Enter or Esc closes the list
  $('dzPalList').onkeydown = e => {
    const at = selSeg === null ? null : segById(selSeg);
    if (!at) return;
    const n = INFO.palettes.length, cur = palOf(at.s);
    const to = { ArrowDown: cur + 1, ArrowUp: cur - 1, Home: 0, End: n - 1, PageDown: cur + 8, PageUp: cur - 8 }[e.key];
    if (to !== undefined) { e.preventDefault(); choosePal(Math.max(0, Math.min(n - 1, to))); }
    else if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' ') { e.preventDefault(); closePal(true); }
    else if (e.key === 'Tab') closePal(false);
  };
  $('dzPalList').addEventListener('focusout', e => { if (!e.relatedTarget || !$('dzPal').contains(e.relatedTarget)) closePal(false); });

  // Save waits until every segment has a part (after a ledmap switch); Save keeps a slot, so a new look has none.
  // Discard needs something to discard. (Saving and Discard are in design.js.)
  function syncDesignSave() {
    const blocked = needsPart.size > 0;
    $('dzSave').disabled = blocked || design.slot === 'new';
    $('dzSaveNew').disabled = blocked;
    $('dzDiscard').disabled = !design.changed;
    $('dzNote').textContent = blocked ? `Choose a part for ${needsPart.size === 1 ? 'the segment' : `the ${needsPart.size} segments`} marked “needs a part” before saving: the new ledmap doesn’t have ${needsPart.size === 1 ? 'its' : 'their'} old one.` : '';
  }

  // a Wiring or LedMap row click takes over the highlight: show that a kept row is no longer lit (runs after the row's own handler)
  ['wireTable', 'mapTable'].forEach(t => ['click', 'keydown'].forEach(ev => $(t).addEventListener(ev, () => { if (design) renderSegs(); })));

  // another look: unsaved changes are only dropped when the owner says so
  $('dzPreset').onchange = () => {
    if (design.changed && !window.confirm(`Discard the unsaved changes to “${design.draft.n || 'this preset'}”?`)) { $('dzPreset').value = String(design.slot); return; }
    openDraft($('dzPreset').value); renderDesigner();
  };
  $('dzName').oninput = () => { changeDraft({ ...design.draft, n: $('dzName').value }); };
  $('dzBri').oninput = () => { $('dzBri').nextElementSibling.textContent = $('dzBri').value; changeDraft({ ...design.draft, bri: +$('dzBri').value }); };
  $('dzMap').onchange = () => {
    const to = +$('dzMap').value, before = designParts(draftMap());
    // only segments the designer edits can need a part: one it keeps as it is stays kept
    const edited = new Set(segmentsOf(design.draft).map((s, i) => (needsPart.has(segmentId(s, i)) || segmentView(s, before, DESIGN_FX).kind === 'edit' ? segmentId(s, i) : -1)));
    const r = switchMap(design.draft, to, designParts(to), DESIGN_FX);
    needsPart = new Set(r.needsPart.filter(id => edited.has(id)));
    if (state.identify && /^d/.test(state.identify.key)) state.identify = null;
    changeDraft(placedDraft(r.preset));   // the parts both maps have move to where the new map has them (Spine's tubes)
    showMapDesc();
    renderSegs(); renderEditor(); syncDesignSave();
  };
  $('dzPart').onchange = () => {
    const name = $('dzPart').value;
    if (!name) return;
    needsPart.delete(selSeg);
    changeSeg(selSeg, g => setPart(g, name, designParts(draftMap())));
    renderSegs(); renderEditor(); syncDesignSave();
  };
  $('dzFx').onchange = () => {
    const id = +$('dzFx').value;
    changeSeg(selSeg, g => setEffect(g, id, fxMeta(INFO.fxdata[id] || '')));
    renderSegs(); renderEditor();
  };
  $('dzRev').onchange = () => changeSeg(selSeg, g => ({ ...g, rev: $('dzRev').checked }));
  $('dzMi').onchange = () => changeSeg(selSeg, g => ({ ...g, mi: $('dzMi').checked }));
  // a new segment goes after the last one in use; it starts on the first part no segment uses yet
  $('dzAdd').onclick = () => {
    const parts = designParts(draftMap()), used = new Set(segmentsOf(design.draft).filter(s => s && s.stop !== 0).map(s => s.n));
    const name = Object.keys(parts).find(n => !used.has(n)) || 'Sculpture';
    const r = addSegment(design.draft, name, parts);
    if ('error' in r) { $('dzNote').textContent = r.error; return; }
    const before = new Set(segmentsOf(design.draft).map((s, i) => (s && s.stop !== 0 ? segmentId(s, i) : -1)));
    changeDraft(r.preset);
    const added = segmentsOf(design.draft).map((s, i) => segmentId(s, i)).find((id, i) => segmentsOf(design.draft)[i].stop !== 0 && !before.has(id));
    if (added !== undefined) selSeg = added;
    renderSegs(); renderEditor();
  };
