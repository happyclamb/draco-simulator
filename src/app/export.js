  /* ---- files for the controller: the LedMap tab and the Downloads menu ---- */
  const flash = (btn, msg) => {
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.textContent = msg; clearTimeout(btn._t);
    btn._t = setTimeout(() => { btn.textContent = btn.dataset.label; }, 1600);
  };
  async function copyFrom(ta, btn) {
    try { await navigator.clipboard.writeText(ta.value); flash(btn, 'Copied'); }
    catch (e) {
      ta.focus(); ta.select();
      let ok = false; try { ok = document.execCommand('copy'); } catch (e2) {}
      flash(btn, ok ? 'Copied' : 'Text selected, press Ctrl+C');
    }
  }

  // ledmaps for the current model (src/ledmaps.js)
  function bodyMap() { return makeBodyMap(M); }
  function spiralMap() { return makeSpiralMap(M, parseInt($('spiralLeg').value, 10)); }
  function spineMap() { return makeSpineMap(M); }
  function hubHeightMap() { return makeHubHeightMap(M); }
  // the maps the controller holds, by number: file name and the name WLED shows (Body order only if installed)
  const MAPS = [
    { id: 0, file: 'ledmap.json', name: 'Body order', make: () => bodyMap() },
    { id: 1, file: 'ledmap1.json', name: 'Spiral', make: () => spiralMap() },
    { id: 2, file: 'ledmap2.json', name: 'Spine', make: () => spineMap() },
    { id: 3, file: 'ledmap3.json', name: 'Hubs by height', make: () => hubHeightMap() }
  ];
  const mapById = id => MAPS.find(m => m.id === id);
  const mapOn = () => $('mapOn').checked;
  let viewMap = 0;
  function renderMapTab() {
    if (!M) return;
    const spiral = viewMap === 1, info = mapById(viewMap), bm = info.make(), tb = document.querySelector('#mapTable tbody');
    document.querySelectorAll('#mapPick button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.m === viewMap)));
    $('mapOnRow').hidden = viewMap !== 0; $('legRow').hidden = !spiral;
    const stepIn = bm.leg / layout.density / IN, turnIn = stepIn * layout.strips;   // density is per metre
    const inch = v => `${v < 10 ? v.toFixed(1) : Math.round(v)}"`;
    $('legNote').textContent = spiral ? inch(stepIn) : '';
    $('mapDesc').textContent = spiral
      ? `A light path that corkscrews down the body. It runs along one strip for ${bm.leg} rings (${inch(stepIn)}), then steps to the next strip round, so a moving light spirals from the nose to the tail tip, one full turn every ${inch(turnIn)}. ` +
        `A ring is the ${layout.strips} LEDs at the same point along a tube, one on each strip. The path skips the hub rings. ` +
        `Run an effect that moves a single light, like Lighthouse (Comet), on the “Spiral path” segment; the rest of the tube LEDs are the “Tube background” segment, then the hubs.`
      : viewMap === 2
      ? 'The creature from head to tail with each hub where it sits, between its two tubes: Head, Hub 1, Body 1, Hub 2 and so on to the Tail. Tubes as rings, as in Body order; hubs from the top fin. A full-body effect on the “Sculpture” segment flows through the vertebrae instead of the hubs coming last. There’s no “All tubes” or “All hubs” here: they aren’t one run in this order. A segment groups its whole length the same way, so an effect stepping ring by ring along a tube takes many steps round each hub.'
      : viewMap === 3
      ? 'Body order, except each hub ring runs from the bottom to the top fin, the two LEDs at the same height on either side next to each other. An effect on a hub rises up both sides of the vertebra at once: Fire 2012 climbs to the top fin, a wipe fills it. Every block is where Body order has it, so presets use the same parts; “All hubs” rises up one hub, then the next.'
      : 'Renumbers the LEDs so WLED sees the sculpture from head to tail. Each tube’s three strips become rings, so they move together, and every strip reads head to tail whichever way it’s wired. The tubes come first, nose to tail tip, then hubs 1 to 4 in order, each starting at its top fin.';
    tb.innerHTML = '';
    const add = (cls, label, start, stop, asSeg) => {
      const tr = document.createElement('tr');
      tr.className = cls; tr.tabIndex = 0; tr.setAttribute('aria-pressed', 'false');
      [label, start, stop - start, asSeg].forEach((t, k) => { const td = document.createElement('td'); td.textContent = t; if (k === 1 || k === 2) td.className = 'num'; tr.appendChild(td); });
      const key = `m${viewMap}:${start}-${stop}`;
      const toggle = () => {
        const on = !(state.identify && state.identify.key === key);
        if (on) {
          const mask = new Uint8Array(M.leds.n);
          for (let li = start; li < stop; li++) mask[bm[li]] = 1;
          state.identify = { key, mask, first: bm[start], last: bm[stop - 1] };
        } else state.identify = null;
        document.querySelectorAll('#wireTable tbody tr, #mapTable tbody tr').forEach(r => r.setAttribute('aria-pressed', String(on && r === tr)));
      };
      tr.onclick = toggle;
      tr.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
      tb.appendChild(tr);
    };
    const hubs = bm.blocks.filter(b => b.kind === 'hub');
    if (spiral) {
      bm.blocks.filter(b => b.kind !== 'hub').forEach(b => add('all', b.kind === 'path' ? 'Spiral path, nose to tail tip' : 'Tube background', b.start, b.stop,
        b.kind === 'path' ? 'one LED per ring' : 'group 1'));
    } else if (viewMap === 2) {
      const ringTxt = b => b.grp > 1 ? `group ${b.grp}: ${(b.stop - b.start) / b.grp} rings` : 'group 1';
      add('all', 'Sculpture, head to tail', 0, bm.length, 'group 1');
      bm.blocks.forEach(b => add(`part ${b.kind}`, b.name, b.start, b.stop, b.kind === 'hub' ? 'from top fin, clockwise' : ringTxt(b)));
    } else {
      const tubes = bm.blocks.filter(b => b.kind === 'tube');
      const ringTxt = b => b.grp > 1 ? `group ${b.grp}: ${(b.stop - b.start) / b.grp} rings` : 'group 1';
      if (tubes.length) {
        add('all', 'All tubes, head to tail', tubes[0].start, tubes[tubes.length - 1].stop, `group ${layout.strips}`);
        tubes.forEach(b => add('part tube', b.name, b.start, b.stop, ringTxt(b)));
      }
    }
    if (hubs.length && viewMap !== 2) {
      add('all', 'All hubs, 1 to 4', hubs[0].start, hubs[hubs.length - 1].stop, 'group 1');
      hubs.forEach(b => add('part hub', b.name, b.start, b.stop, viewMap === 3 ? 'bottom to top fin, both sides' : 'from top fin, clockwise'));
    }
    $('mapFileTitle').textContent = info.file;
    $('exMapOut').value = ledmapJson(bm, info.name);
    $('exMapNote').textContent = viewMap > 0
      ? `Paste into a new file named ${info.file} in WLED’s file editor (/edit on the controller). Presets with "ledmap": ${viewMap} load it.${spiral ? ' If you change the rings per strip, paste the new version over it.' : ''}`
      : `Paste into a new file named ledmap.json in WLED’s file editor (/edit on the controller), then reboot the controller. WLED loads it at startup and whenever a preset has "ledmap": 0.` +
        (bm.skipped.length ? ` Not made into rings: ${bm.skipped.join(', ')}, because its strips have different lengths.` : '');
  }
  document.querySelectorAll('#mapPick button').forEach(b => { b.onclick = () => { viewMap = +b.dataset.m; state.identify = null; renderMapTab(); }; });
  $('spiralLeg').oninput = () => { renderMapTab(); installMaps(); renderConfig(); saveLayout(); renderDownloads(); };
  function setMapOn(v) {
    $('mapOn').checked = v;
    state.identify = null;
    document.querySelectorAll('#wireTable tbody tr, #mapTable tbody tr').forEach(r => r.setAttribute('aria-pressed', 'false'));
    renderFiles(); installMaps(); renderConfig();
    applyFix(true);   // the presets' segments follow the new ledmap
  }
  $('mapOn').onchange = () => { setMapOn($('mapOn').checked); saveLayout(); };
  $('exMapCopy').onclick = e => copyFrom($('exMapOut'), e.currentTarget);

  /* ---- Downloads menu: every file for the controller, one at a time or as one .zip ---- */
  // each file: its text, or why it isn't offered now. ledmap text as npm run gen writes it (src/controller-files.js).
  function controllerFiles() {
    const ps = !presetList.length ? 'No presets loaded (Presets tab).'
      : presetsSingle ? 'The Presets tab holds one preset, not a whole presets.json.'
      : $('psStatus').classList.contains('err') ? 'The presets JSON has an error (Presets tab).' : null;
    return [
      { name: 'ledmap.json', what: 'Body order. Upload, then reboot the controller.',
        why: mapOn() ? null : 'Not used: “ledmap.json installed” is off (LedMap tab).',
        text: () => ledmapJson(bodyMap(), 'Body order') },
      ...MAPS.filter(m => m.id > 0).map(m => ({ name: m.file, what: `${m.name}, for presets with "ledmap": ${m.id}.`, why: null,
        text: () => ledmapJson(m.make(), m.name) })),
      { name: 'presets.json', what: 'The Presets tab’s presets. Uploading it replaces every preset on the controller.', why: ps,
        text: () => fmtPresets(presetsDoc) }
    ];
  }
  function saveFile(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  // after a rebuild or a ledmap setting: the LedMap tab and the menu
  function renderFiles() { renderMapTab(); renderDownloads(); }
  // the menu, if it's open (also after the presets change)
  function renderDownloads() {
    if (!M || $('dlMenu').hidden) return;
    const box = $('dlRows'); box.innerHTML = '';
    const files = controllerFiles();
    files.forEach(f => {
      const row = document.createElement('div'); row.className = 'dlrow';
      const b = document.createElement('b'), sm = document.createElement('small'), btn = document.createElement('button');
      b.textContent = f.name; sm.textContent = f.why || f.what;
      btn.className = 'btn'; btn.textContent = 'Download'; btn.disabled = !!f.why;
      btn.onclick = () => saveFile(f.name, f.text(), 'application/json');
      row.append(b, sm, btn); box.appendChild(row);
    });
    $('dlAll').disabled = !files.some(f => !f.why);
    // the repo's wled-files/ are generated from src/sculpture.json, the config this page was built with
    const changed = configDiffPaths(builtPart(), nowPart()).length > 0;
    const maps = changed
      ? 'The ledmaps are from the layout changed in this browser, so they differ from the repo’s wled-files/. To keep the change, copy the config (Layout tab) into src/sculpture.json and rebuild.'
      : 'The ledmaps match the repo’s wled-files/.';
    // the presets against the repo's presets/presets.json (the ones the controller should run), when they can be
    // downloaded; compared as the repo-presets offer does (src/app/numbering.js), so WLED's re-save quirks don't count
    const ps = files.find(f => f.name === 'presets.json'), diff = ps.why ? null : REPO_PRESETS ? differsFromRepo($('psText').value) : [];
    const presets = !diff ? ''
      : !REPO_PRESETS ? ' The repo has no presets/presets.json yet: save this presets.json there to keep it.'
      : diff.length ? ` The presets differ from the repo’s presets/presets.json (${diff.slice(0, 4).join(', ')}${diff.length > 4 ? '…' : ''}): save them there first if they’re the ones to keep.`
      : ' The presets match the repo’s presets/presets.json.';
    $('dlNote').textContent = maps + presets;
  }
  $('dlAll').onclick = () => {
    const files = controllerFiles().filter(f => !f.why).map(f => ({ name: f.name, text: f.text() }));
    if (files.length) saveFile('draco-controller-files.zip', storeZip(files), 'application/zip');
  };
  const setMenu = open => {
    $('dlMenu').hidden = !open; $('dlOpen').setAttribute('aria-expanded', String(open)); $('panel').classList.toggle('dl-open', open);
    if (open) renderDownloads();
  };
  $('dlOpen').onclick = () => setMenu($('dlMenu').hidden);
  $('dlClose').onclick = () => { setMenu(false); $('dlOpen').focus(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('dlMenu').hidden) setMenu(false); });
