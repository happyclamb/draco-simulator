  /* ---- presets: paste, list, run ---- */
  const STORE_KEY = 'sculpture-preview-presets-v1';
  let presetList = [], activeId = null, playlist = null, showingId = null, extraNotes = [];
  let presetsDoc = null, presetsSingle = false;
  // the preset designer's look (design.js): null, or { draft, slot, base, playing, changed, prev }. Declared here because
  // these functions read it: while the draft is playing, "Now running" says so and no preset runs over it unasked.
  let design = null;
  const draftPlaying = () => !!(design && design.playing);

  // the map files on the simulated controller: ledmap.json = Body order (if "ledmap.json installed" is ticked),
  // ledmap1.json = Spiral, ledmap2.json = Spine, ledmap3.json = Hubs by height (MAPS in export.js). The engine applies
  // whichever one the running preset asked for.
  // (also for the separate engine that measures each preset's power, so it runs with the same maps)
  function installMaps(engine = sim) { engine.setLedmap(0, mapOn() ? bodyMap() : null); MAPS.filter(m => m.id > 0).forEach(m => engine.setLedmap(m.id, m.make(), m.name)); }
  // the ledmap number the running preset asked for; WLED's state reports 0 when that map file is missing
  let mapAsked = 0;
  function resetSim() { sim.reset(); mapAsked = 0; }

  function sectionGroups(mapInstalled = mapOn()) {
    if (mapInstalled) return bodyMap().blocks.map(b => ({ n: b.name.replace(/ tube$/, ''), sec: b.sec, start: b.start, stop: b.stop, hub: b.kind === 'hub', grp: b.grp }));
    const out = []; let cur = null;
    M.segments.forEach(sg => {
      if (sg.kind === 'hub') { cur = null; out.push({ n: sg.name, start: sg.start, stop: sg.stop, hub: true }); }
      else if (cur && cur.sec === sg.sec) cur.stop = sg.stop;
      else { cur = { n: sg.secName, sec: sg.sec, start: sg.start, stop: sg.stop, hub: false }; out.push(cur); }
    });
    return out;
  }
  // a one-LED spot 85% along each tube (head to tail), where Fire 2012's flames flicker (alight about half the time,
  // as tuned below); hub k follows tube k-1
  function flameTips(mapInstalled = mapOn()) {
    const g = sectionGroups(mapInstalled);
    return g.filter(x => x.hub).map(x => {
      const hubNum = parseInt(x.n.replace('Hub ', ''), 10), tube = g.find(t => !t.hub && t.sec === hubNum - 1);
      if (!tube) return null;
      const grp = tube.grp || 1, rings = Math.floor((tube.stop - tube.start) / grp), at = tube.start + Math.floor(rings * 0.85) * grp;
      return { hub: x.n, n: `${tube.n} flame tip`, start: at, stop: at + 1 };
    }).filter(Boolean);
  }
  // effect and palette ids by name, through the engine's info(): WLED renumbers effects between versions
  // (77 was Meteor Smooth before WLED 16). Throws for a name that isn't a ported effect or a known palette.
  function fxId(name) {
    const id = INFO.effects.indexOf(name);
    if (id < 0 || !PORTED.has(id)) throw new Error(`Sample presets: "${name}" isn't a ported effect`);
    return id;
  }
  // What the "Default" palette (0) really gives an effect, as WLED behaves: an effect that asks for "palette colour n"
  // gets the segment's own colour n when the palette is Default (FX_fcn.cpp color_from_palette), one that draws a
  // palette outright gets its own default palette (info().defaultPalette), and the colour-wheel effects (Rainbow…) get
  // the colour wheel. Found by running the effect: Default against its default palette, and against a different Fx
  // colour, on a small seeded segment. 'colours' | 'palette' | 'wheel', cached per effect.
  const DEFAULT_USE = new Map();
  function defaultUse(fx) {
    fx |= 0;
    if (DEFAULT_USE.has(fx)) return DEFAULT_USE.get(fx);
    const N = 48, cols = [[200, 30, 10], [10, 40, 200], [30, 200, 60]];
    const run = (pal, col) => {
      const e = new WLED.Sim(); e.seed(7); e.resize(N);
      e.applyState({ on: true, bri: 255, seg: [{ id: 0, start: 0, stop: N, fx, sx: 128, ix: 128, pal, col }] });
      const px = new Uint32Array(N); let out = '';
      for (let f = 0; f < 12; f++) { e.tick(23); e.render(px); out += px.join(',') + ';'; }
      return out;
    };
    const asDefault = run(0, cols), def = INFO.defaultPalette[fx] || 6;
    const use = asDefault !== run(0, [[20, 180, 220], cols[1], cols[2]]) ? 'colours' : asDefault === run(def, cols) ? 'palette' : 'wheel';
    DEFAULT_USE.set(fx, use);
    return use;
  }
  // "Default (…)" as the designer and "Segments now" name it
  function defaultLabel(fx) {
    const use = defaultUse(fx);
    return use === 'colours' ? 'Default (segment colours)' : use === 'wheel' ? 'Default (colour wheel)' : `Default (${palName(INFO.defaultPalette[fx | 0] || 6)})`;
  }
  function palId(name) {
    const id = INFO.palettes.indexOf(name);
    if (id < 0) throw new Error(`Sample presets: "${name}" isn't a palette`);
    return id;
  }
  // fingerprints (presetFingerprint) of every built-in version of each sample, with ledmap.json installed and not.
  // Append-only: when a sample changes, add its new fingerprint and keep the old ones, so saved copies of old
  // versions are still recognised and refreshed, while presets the owner edited are kept. A test lists what to add.
  const SAMPLE_HISTORY = {
    "Full white": ["b31fd9ef"],
    "Section colours": ["b7a6a715", "d3ebbda7"],
    "Drifting sections": ["0d568fd2", "a5caa6f4"],
    "Rainbow down the chain": ["35c77a66"],
    "Spiral": ["3d313767"],
    "Fire tubes, flame-tip hubs": ["f01fb4f1", "597431fd", "86aa7ca3", "19462d87"],
    "Aurora colourwaves": ["ef449ca7", "091cc89b"],
    "Spine flow": ["c4e86cb0", "dd5ecf84"],
    "Rising hubs": ["b2232da5", "4fdc51d5"]
  };
  // the same for the sample playlists, which have no segments to fingerprint: every earlier built-in version, as the
  // JSON text of its "playlist". Append-only, like SAMPLE_HISTORY.
  const PLAYLIST_HISTORY = {
    Tour: ['{"ps":[3,4,5,6,7],"dur":[150,120,150,120,150],"transition":7,"repeat":0,"end":0}',
      '{"ps":[3,4,5,6,7],"dur":[1200,1200,1200,1200,1200],"transition":7,"repeat":0,"end":0}',
      '{"ps":[4,5,6,7,3],"dur":[1200,1200,1200,1200,1200],"transition":7,"repeat":0,"end":0}',
      '{"ps":[4,5,6,7,3,9,10],"dur":[1200,1200,1200,1200,1200,1200,1200],"transition":7,"repeat":0,"end":0}']
  };

  function samplePresets() {
    const g = sectionGroups(), N = M.leds.n;
    const base = (x, id) => ({ id, n: x.n, start: x.start, stop: x.stop, grp: x.grp || 1, spc: 0, of: 0, on: true, bri: 255, rev: false, mi: false });
    const clear = k => Array.from({ length: 32 - k }, (_, j) => ({ id: k + j, stop: 0 }));
    const per = fn => [...g.map((x, id) => Object.assign(base(x, id), fn(x, id))), ...clear(g.length)];
    const whole = extra => [Object.assign({ id: 0, n: 'Sculpture', start: 0, stop: N, grp: 1, spc: 0, of: 0, on: true, bri: 255, rev: false, mi: false }, extra), ...clear(1)];
    const hues = [[110, 60, 255], [0, 190, 255], [255, 40, 70], [80, 255, 120], [255, 110, 230]];
    return {
      '0': {},
      // every LED at full white and full brightness: the most the sculpture draws (see the Power tab).
      // Not in the Tour.
      '1': { n: 'Full white', ledmap: 0, on: true, bri: 255, seg: whole({ fx: fxId('Solid'), col: [[255, 255, 255], [0, 0, 0], [0, 0, 0]], pal: 0 }) },
      '2': { n: 'Section colours', ledmap: 0, on: true, bri: 190, seg: per(x => x.hub ? { fx: fxId('Solid'), col: [[255, 90, 20], [0, 0, 0], [0, 0, 0]], pal: 0 } : { fx: fxId('Solid'), col: [hues[x.sec % 5], [0, 0, 0], [0, 0, 0]], pal: 0 }) },
      // the Tour: the controller's boot preset (controller.bootPreset), slot 3 so 1 and 2 stay free for debugging on the
      // real build. Every effect sample for 2 minutes, starting at Rainbow down the chain and ending on the map samples.
      '3': { n: 'Tour', playlist: { ps: [4, 5, 6, 7, 8, 9, 10], dur: [1200, 1200, 1200, 1200, 1200, 1200, 1200], transition: 7, repeat: 0, end: 0 } },
      // one full spectrum along the tubes (Rainbow with intensity 128 spans exactly one cycle), reversed so it drifts
      // head to tail, about 7 s per cycle at speed 30; each hub is its own segment with one full spectrum around
      // the ring, all at the same speed so the four rotate in step (clockwise as seen from the head)
      '4': (() => {
        const pt = currentParts(), t = pt['All tubes'], h = pt['All hubs'];
        const seg0 = { grp: 1, spc: 0, of: 0, on: true, bri: 255, mi: false };
        return { n: 'Rainbow down the chain', ledmap: 0, on: true, bri: 190, seg: [
          Object.assign({ id: 0, n: 'All tubes', start: t.start, stop: t.stop }, seg0, { grp: t.grp, rev: true, fx: fxId('Rainbow'), sx: 30, ix: 128, pal: 0 }),
          ...[1, 2, 3, 4].filter(k => pt[`Hub ${k}`]).map((k, j) => Object.assign({ id: 1 + j, n: `Hub ${k}`, start: pt[`Hub ${k}`].start, stop: pt[`Hub ${k}`].stop }, seg0, { rev: true, fx: fxId('Rainbow'), sx: 30, ix: 128, pal: 0 })),
          ...clear(5)] };
      })(),
      // a bright orange light spiralling from the tail up to the nose over a dim light blue background, hubs dim blue;
      // uses ledmap 1 (Spiral). Lighthouse (Comet) fades its trail toward colour 2, the same blue as the background.
      '5': (() => {
        const sp = spiralMap().blocks, path = sp.find(b => b.kind === 'path'), rest = sp.find(b => b.kind === 'rest'), hubs = sp.filter(b => b.kind === 'hub');
        const blue = [25, 60, 95], seg0 = { grp: 1, spc: 0, of: 0, on: true, bri: 255, mi: false, pal: 0 };
        return { n: 'Spiral', ledmap: 1, on: true, bri: 200, seg: [
          Object.assign({ id: 0, n: 'Spiral path', start: path.start, stop: path.stop }, seg0, { rev: true, fx: fxId('Lighthouse'), sx: 30, ix: 190, col: [[255, 110, 0], blue, [0, 0, 0]] }),
          Object.assign({ id: 1, n: 'Tube background', start: rest.start, stop: rest.stop }, seg0, { rev: false, fx: fxId('Solid'), col: [blue, [0, 0, 0], [0, 0, 0]] }),
          Object.assign({ id: 2, n: 'All hubs', start: hubs[0].start, stop: hubs[hubs.length - 1].stop }, seg0, { rev: false, fx: fxId('Solid'), col: [blue, [0, 0, 0], [0, 0, 0]] }),
          ...clear(3)] };
      })(),
      // Fire 2012 in each tube; each hub is one pixel (grouped) running Copy Segment in FullStack mode, copying the
      // colour at a hidden, switched-off one-LED marker 45% along the tube before it, so it flickers with the flame tips
      '6': (() => {
        // per tube, tuned by measurement (seeded runs of 30 s): the flames typically reach about 85% of the way up and
        // the very end 25-40% of the time, still flickering. Speed is cooling, Intensity the spark rate. Heat climbs a
        // fixed number of pixels per step, so the long Tail is grouped two rings per pixel to behave like the others.
        const FIRE = { Head: [20, 230], 'Body 1': [0, 100], 'Body 2': [5, 230], 'Body 3': [25, 230], Tail: [10, 200] };
        const tips = flameTips(), segs = g.map((x, id) => {
          const [sx, ix] = FIRE[x.n] || [64, 160], s = Object.assign(base(x, id), { fx: fxId('Fire 2012'), sx, ix, c3: 16, pal: 0 });
          if (x.n === 'Tail') s.grp = (x.grp || 1) * 2;
          return s;
        });
        g.forEach((x, id) => {
          if (!x.hub) return;
          const t = tips.findIndex(tp => tp.hub === x.n);
          if (t < 0) { Object.assign(segs[id], { fx: fxId('Solid'), col: [[180, 30, 0], [0, 0, 0], [0, 0, 0]] }); return; }
          Object.assign(segs[id], { grp: x.stop - x.start, fx: fxId('Copy Segment'), ix: 0, c1: 0, c2: 0, c3: g.length + t, o1: false, o2: true, o3: false });
        });
        tips.forEach((tp, t) => segs.push({ id: g.length + t, n: tp.n, start: tp.start, stop: tp.stop, grp: 1, spc: 0, of: 0, on: false, bri: 255, rev: false, mi: false, fx: fxId('Solid'), pal: 0 }));
        return { n: 'Fire tubes, flame-tip hubs', ledmap: 0, on: true, bri: 200, seg: [...segs, ...clear(segs.length)] };
      })(),
      '7': { n: 'Aurora colourwaves', ledmap: 0, on: true, bri: 190, seg: per(x => ({ fx: fxId('Colorwaves'), sx: 70, ix: 128, pal: palId('Aurora') })) },
      // slot 3 until the Tour took it
      '8': { n: 'Drifting sections', ledmap: 0, on: true, bri: 190, seg: per((x, id) => x.hub ? { fx: fxId('Colorloop'), sx: 40, ix: 255, pal: 0 } : { fx: fxId('Colorloop'), sx: 10 + x.sec * 9, ix: [230, 80, 230, 140, 230][x.sec % 5], pal: 0 }) },
      // the Spine map (ledmap 2): a long sine wave in Sherbet's colours over the whole creature, flowing head to tail
      // through the vertebrae instead of the hubs coming last (the owner's design, 2026-11-30)
      '9': { n: 'Spine flow', ledmap: 2, on: true, bri: 190, seg: whole({ fx: fxId('Sine'), sx: 128, ix: 4, pal: palId('Sherbet') }) },
      // the Hubs by height map (ledmap 3): Fire 2012 climbing each hub from the bottom to the top fin, both sides at
      // once (one segment per hub, the same settings), over a dim ember-red beam sweeping the tubes (Lighthouse; the owner's
      // design, 2026-11-30). The parts are Body
      // order's, with ledmap.json's rings whatever "ledmap.json installed" says (ledmap3.json is on the controller anyway).
      '10': (() => {
        const pt = currentParts(true), t = pt['All tubes'], hubs = [1, 2, 3, 4].map(k => `Hub ${k}`).filter(n => pt[n]);
        const seg0 = { spc: 0, of: 0, on: true, bri: 255, rev: false, mi: false, pal: 0 };
        return { n: 'Rising hubs', ledmap: 3, on: true, bri: 200, seg: [
          Object.assign({ id: 0, n: 'All tubes', start: t.start, stop: t.stop, grp: t.grp }, seg0, { fx: fxId('Lighthouse'), sx: 37, ix: 178, col: [[90, 14, 0], [0, 0, 0], [0, 0, 0]] }),
          ...hubs.map((n, j) => Object.assign({ id: 1 + j, n, start: pt[n].start, stop: pt[n].stop, grp: 1 }, seg0, { fx: fxId('Fire 2012'), sx: 64, ix: 160, c3: 16 })),
          ...clear(1 + hubs.length)] };
      })()
    };
  }

  function loadText(text, keepActive) {
    const r = parsePresets(text);
    const st = $('psStatus');
    if (r.error) { st.textContent = r.error; st.classList.add('err'); renderDownloads(); return; }
    st.classList.remove('err');
    presetList = r.list; presetsDoc = r.obj; presetsSingle = !!r.single;
    clearPresetPower('The presets changed since they were measured.');
    const pls = presetList.filter(x => x.p.playlist).length;
    st.textContent = presetList.length ? `${presetList.length} preset${presetList.length === 1 ? '' : 's'} loaded${pls ? `, ${pls} of them playlist${pls === 1 ? '' : 's'}` : ''}. Tap one to run it.` : 'Paste presets to run them on the model.';
    renderPresetButtons(); syncBriSave(); renderDownloads();
    if (design) designPresetsChanged();
    if (draftPlaying()) return;   // the draft goes on playing; a preset takes over only when one is run
    const still = presetList.find(x => x.id === activeId);
    if (keepActive && still) runPreset(still.id);
    else if (presetList.length) {
      activeId = null; playlist = null; resetSim();
      runPreset(defaultPreset().id);
    }
  }

  // the preset that runs when presets load: the controller's boot preset (sculpture.json's controller.bootPreset, the
  // Tour), as the controller starts; without one, number 4 (Rainbow down the chain in the samples) if it's there and
  // isn't a playlist, else the first that isn't a playlist
  const DEFAULT_PRESET = 4;
  const defaultPreset = () => (CTL.bootPreset !== null && presetList.find(x => String(x.id) === String(CTL.bootPreset))) ||
    presetList.find(x => x.id === DEFAULT_PRESET && !x.p.playlist) || presetList.find(x => !x.p.playlist) || presetList[0];

  function renderPresetButtons() {
    const box = $('presetList'); box.innerHTML = '';
    presetList.forEach(x => {
      const b = document.createElement('button');
      b.className = 'preset'; b.type = 'button';
      b.setAttribute('aria-pressed', String(!draftPlaying() && x.id === activeId));
      b.textContent = x.n;
      const sm = document.createElement('small');
      // the boot preset (sculpture.json's controller.bootPreset) runs at power-on
      sm.textContent = (x.id === 'pasted' ? 'Pasted' : `Preset ${x.id}`) + (x.p.playlist ? ', playlist' : '') +
        (CTL.bootPreset !== null && String(x.id) === String(CTL.bootPreset) ? ', at power-on' : '');
      b.appendChild(sm);
      b.onclick = () => runPreset(x.id);
      box.appendChild(b);
    });
  }

  function applyPresetState(item, depth = 0) {
    const p = item.p;
    if (p.win) extraNotes.push(`“${item.n}” uses an HTTP API command, which the preview can’t run.`);
    if (p.ps !== undefined && depth < 3) {
      const ref = presetList.find(x => String(x.id) === String(p.ps));
      if (ref && !ref.p.playlist) applyPresetState(ref, depth + 1);
    }
    if (typeof p.ledmap === 'number') mapAsked = p.ledmap | 0;
    sim.applyState(p);
  }

  function runPreset(id, fromPlaylist = false) {
    resetPowerPeak();   // the Power tab's peak is per preset
    const item = presetList.find(x => x.id === id || String(x.id) === String(id));
    if (!item) return;
    if (!fromPlaylist) { playlist = null; extraNotes = []; if (design) design.playing = false; }
    if (item.p.playlist) {
      if (fromPlaylist) return;
      activeId = item.id;
      startPlaylist(item);
      renderPresetButtons();
      return;
    }
    applyPresetState(item);
    if (!fromPlaylist) activeId = item.id;
    showingId = item.id;
    state.identify = null;
    document.querySelectorAll('#wireTable tbody tr, #mapTable tbody tr').forEach(r => r.setAttribute('aria-pressed', 'false'));
    showBri(); syncSpeed(); syncBriSave(); renderPresetButtons(); renderNow();
  }
  function rerunActive() {
    if (draftPlaying()) { playDraft(true); return; }
    if (activeId === null) return;
    resetSim();
    if (playlist) { const cur = playlist.ps[playlist.idx]; if (cur !== undefined) runPreset(cur, true); }
    else runPreset(activeId);
  }

  function startPlaylist(item) {
    const pl = item.p.playlist, ps = (Array.isArray(pl.ps) ? pl.ps : [pl.ps]).filter(v => v !== undefined && v !== null);
    if (!ps.length) { extraNotes.push(`Playlist “${item.n}” has no presets in it.`); renderNow(); return; }
    const durs = ps.map((_, i) => { const d = Array.isArray(pl.dur) ? pl.dur[Math.min(i, pl.dur.length - 1)] : pl.dur; return d === undefined ? 100 : d; });
    playlist = { name: item.n, ps, durs, idx: 0, left: 0, loops: 0, repeat: pl.repeat | 0, end: pl.end | 0, shuffle: !!pl.r };
    playStep();
  }
  function playStep() {
    const pid = playlist.ps[playlist.idx];
    const ok = presetList.find(x => String(x.id) === String(pid));
    if (!ok) extraNotes = [`Playlist step ${playlist.idx + 1} points at preset ${pid}, which isn’t in the pasted JSON.`];
    else runPreset(pid, true);
    const d = playlist.durs[playlist.idx];
    playlist.left = d > 0 ? d * 100 : Infinity;
    renderNow();
  }
  function tickPlaylist(ms) {
    if (!playlist) return;
    playlist.left -= ms;
    if (playlist.left > 0) { if (Math.floor((playlist.left + ms) / 1000) !== Math.floor(playlist.left / 1000)) renderNowSub(); return; }
    playlist.idx = playlist.shuffle ? Math.floor(Math.random() * playlist.ps.length) : playlist.idx + 1;
    if (playlist.idx >= playlist.ps.length) {
      playlist.idx = 0; playlist.loops++;
      if (playlist.repeat && playlist.loops >= playlist.repeat) {
        const end = playlist.end; playlist = null;
        if (end) runPreset(end); else renderNow();
        return;
      }
    }
    playStep();
  }

  function renderNowSub() {
    const sub = $('nowSub'), st = sim.getState();
    if (playlist) {
      const secs = isFinite(playlist.left) ? `, next in ${Math.max(0, Math.ceil(playlist.left / 1000))} s` : '';
      sub.textContent = `Playlist “${playlist.name}”: step ${playlist.idx + 1} of ${playlist.ps.length}${secs}`;
    } else sub.textContent = st.on ? '' : 'The preset turns the lights off.';
    const k = mapAsked, installed = sim.info().maps.some(m => m.id === k);
    const mapName = !installed ? (k === 0 ? 'none installed, wiring order' : 'no such map, wiring order') : mapById(k) ? mapById(k).name : `ledmap${k}.json`;
    sub.textContent = (sub.textContent ? sub.textContent + '. ' : '') + `Ledmap ${k}: ${mapName}`;
  }
  function renderNow() {
    const item = draftPlaying() ? null : presetList.find(x => String(x.id) === String(showingId));
    $('nowName').textContent = draftPlaying() ? 'Design (unsaved)' : item ? item.n : (playlist ? playlist.name : 'Nothing running');
    renderNowSub();
    const tb = document.querySelector('#nowTable tbody'); tb.innerHTML = '';
    const approx = new Set(), segs = sim.getState().seg;
    segs.forEach(s => {
      const tr = document.createElement('tr');
      const ok = PORTED.has(s.fx);
      if (!ok) approx.add(fxName(s.fx));
      const pal = s.pal === 0 ? defaultLabel(s.fx) : palName(s.pal);
      const cells = [s.n || `Segment ${s.id}`, `${s.start}–${s.stop}`, fxName(s.fx) + (ok ? '' : ' (approx.)'), pal];
      cells.forEach((t, k) => { const td = document.createElement('td'); td.textContent = t; if (k === 1) td.className = 'num'; if (k === 2 && !ok) td.className = 'approx'; tr.appendChild(td); });
      if (!s.on) tr.style.opacity = '.5';
      tb.appendChild(tr);
    });
    const notes = [...extraNotes];
    // spot presets built for an older numbering: a segment named after a part of the sculpture whose range doesn't match it
    const known = {};
    sectionGroups().forEach(g => { known[g.n] = [g.start, g.stop]; });
    if (!mapOn()) M.segments.forEach(sg => { known[sg.name] = [sg.start, sg.stop]; });
    const off = segs.filter(s => known[s.n] &&(known[s.n][0] !== s.start || known[s.n][1] !== s.stop));
    if (off.length) {
      const e = off[0], k = known[e.n];
      notes.unshift(`This preset doesn’t match the current wiring and ledmap. ${e.n} runs ${e.start}–${e.stop} here but is ${k[0]}–${k[1]} now${off.length > 1 ? `, and ${off.length - 1} other segment${off.length > 2 ? 's are' : ' is'} off too` : ''}. Its segments are renumbered automatically when their names match a part of the sculpture; fix the others in the box, or Revert.`);
    }
    if (approx.size) notes.push(`Not ported to the preview yet: ${[...approx].join(', ')}. Those segments show their colours or palette instead of the animation.`);
    // the engine (like WLED) cuts such segments short, so check the end the preset itself asked for
    const askedEnd = e => typeof e.stop === 'number' ? e.stop : typeof e.len === 'number' ? (e.start | 0) + e.len : 0;
    if (item && presetSegs(item.p).some(e => askedEnd(e) > M.leds.n)) notes.push('Some segments run past the end of the modelled strip and are cut short.');
    $('nowNote').textContent = notes.join(' ');
  }


