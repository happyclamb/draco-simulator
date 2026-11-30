  /* ---- export: segments, ledmap, outputs, positions ---- */
  const inClaude = !!(window.claude && typeof window.claude.use === 'function');
  $('exSend').hidden = inClaude; // the hosted page can't reach your home network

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

  const hostBase = () => {
    const h = $('exHost').value.trim();
    if (!h) return null;
    return (/^https?:\/\//i.test(h) ? h : 'http://' + h).replace(/\/+$/, '');
  };
  const hostLabel = () => $('exHost').value.trim() || '<controller>';

  function segGroups() {
    const style = $('exStyle').value;
    if (style === 'whole') return [{ name: 'Sculpture', start: 0, stop: M.leds.n, grp: 1, rev: false }];
    if (mapOn()) {
      const bl = bodyMap().blocks, tubes = bl.filter(b => b.kind === 'tube'), hubs = bl.filter(b => b.kind === 'hub');
      if (style === 'tubeshubs') return [
        { name: 'All tubes', start: tubes[0].start, stop: tubes[tubes.length - 1].stop, grp: Math.min(...tubes.map(b => b.grp)), rev: false },
        { name: 'All hubs', start: hubs[0].start, stop: hubs[hubs.length - 1].stop, grp: 1, rev: false }];
      return bl.map(b => ({ name: b.name.replace(/ tube$/, ''), start: b.start, stop: b.stop, grp: b.grp, rev: false }));
    }
    if (style === 'strip') return M.segments.map(sg => ({ name: sg.name, start: sg.start, stop: sg.stop, grp: 1, rev: !!sg.rev }));
    const out = []; let cur = null;
    M.segments.forEach(sg => {
      if (sg.kind === 'hub') { cur = null; out.push({ name: sg.name, start: sg.start, stop: sg.stop, grp: 1, rev: false }); return; }
      if (cur && cur.sec === sg.sec) cur.stop = sg.stop;
      else { cur = { name: sg.secName, sec: sg.sec, start: sg.start, stop: sg.stop, grp: 1, rev: false }; out.push(cur); }
    });
    if (style === 'tubeshubs') {
      // without the map, tubes and hubs are each one unbroken block in wiring order
      const t = out.filter(o => o.sec !== undefined), h = out.filter(o => o.sec === undefined);
      return [{ name: 'All tubes', start: t[0].start, stop: t[t.length - 1].stop, grp: 1, rev: false }, { name: 'All hubs', start: h[0].start, stop: h[h.length - 1].stop, grp: 1, rev: false }];
    }
    return out;
  }

  // ledmaps for the current model (src/ledmaps.js)
  function bodyMap() { return makeBodyMap(M); }
  function spiralMap() { return makeSpiralMap(M, parseInt($('spiralLeg').value, 10)); }
  const mapOn = () => $('mapOn').checked;
  function buildLedmap() { return mapOn() ? bodyMap() : null; }

  function snapshotColours() {
    const tmp = new Float32Array(M.leds.n * 3);
    for (let p = 0; p < M.leds.n; p++) {
      const c = physical[p];
      tmp[p * 3] = WLED.R(c) / 255; tmp[p * 3 + 1] = WLED.G(c) / 255; tmp[p * 3 + 2] = WLED.B(c) / 255;
    }
    return tmp;
  }

  function buildSegments(map) {
    const groups = segGroups(), withCol = $('exColours').checked;
    const snap = withCol ? snapshotColours() : null;
    const seg = groups.map((g, id) => {
      const o = { id, n: g.name, start: g.start, stop: g.stop, grp: g.grp, spc: 0, of: 0, on: true, bri: 255, rev: g.rev, mi: false, sel: id === 0 };
      if (snap) {
        let r = 0, gg = 0, b = 0;
        for (let li = g.start; li < g.stop; li++) {
          const i = map ? map[li] : li;
          r += snap[i * 3]; gg += snap[i * 3 + 1]; b += snap[i * 3 + 2];
        }
        const c = g.stop - g.start || 1, to = v => Math.max(0, Math.min(255, Math.round(v / c * 255)));
        o.col = [[to(r), to(gg), to(b)], [0, 0, 0], [0, 0, 0]];
        o.fx = 0;
      }
      return o;
    });
    for (let id = seg.length; id < 32; id++) seg.push({ id, stop: 0 }); // clear any older segments
    return seg;
  }

  const fmtSeg = seg => '[\n' + seg.map(o => '    ' + JSON.stringify(o)).join(',\n') + '\n  ]';
  const slot = () => Math.max(1, Math.min(250, parseInt($('exSlot').value, 10) || 1));
  const bri = () => Math.max(1, sim.getState().bri);

  let lastState = null;
  function renderExport() {
    if (!M) return;
    const map = buildLedmap();
    const seg = buildSegments(map);
    const name = $('exName').value.trim() || 'Sculpture segments';
    lastState = { on: true, bri: bri(), seg };
    if ($('exFormat').value === 'state') {
      $('exSegOut').value = `{\n  "on": true,\n  "bri": ${bri()},\n  "seg": ${fmtSeg(seg)}\n}\n`;
      $('exSegNote').textContent = 'In WLED, add a preset, untick “Use current state” and paste this into the API command box.';
    } else {
      $('exSegOut').value = `"${slot()}": {\n  "n": ${JSON.stringify(name)},\n  "on": true,\n  "bri": ${bri()},\n  "mainseg": 0,\n  "seg": ${fmtSeg(seg)}\n}\n`;
      $('exSegNote').textContent = `Paste this entry into presets.json (get the current one from http://${hostLabel()}/presets.json), then upload it at http://${hostLabel()}/edit. Uploading replaces every preset, so keep your others in the file.`;
    }
    $('exCapture').hidden = !$('exColours').checked;

    renderMapTab();

    // outputs, as wired (see the Wiring tab)
    const n = M.leds.n;
    const tb = document.querySelector('#exOutTable tbody'); tb.innerHTML = '';
    const rec = recommendedLimits(M.outputs.map(o => ({ name: o.name, start: o.start, stop: o.stop })), POWER);
    M.outputs.forEach((o, j) => {
      const len = o.stop - o.start, fps = Math.floor(1e6 / (len * 30 + 300)), r = rec.outputs[j];
      const tr = document.createElement('tr');
      tr.innerHTML = `<td></td><td class="num">${o.start}</td><td class="num">${len}</td><td class="num">${r.ledma}</td><td class="num">${r.maxpwr}</td><td class="num">${fps}</td>`;
      tr.firstChild.textContent = `${j + 1}: ${o.name}`;
      tb.appendChild(tr);
    });
    const capped = rec.outputs.filter(r => r.dims);
    $('exOutNote').textContent = 'These come from the Wiring tab. In WLED’s LED preferences, add one output per row with this start and length. ' +
      `Tick “Enable automatic brightness limiter” and “Use per-output limiter”, then give each output its LED current (Custom, ${rec.ledma} mA) and max current. ` +
      (capped.length ? `${capped.map(r => `The ${r.name} draws ${fmtA(r.fullWhite)} A at full white, so its max current is ${r.maxpwr} mA, not ${POWER.outputFuseA * 1000}: WLED’s limiter settles a little above its setting (each LED’s 1 mA standby isn’t dimmed), and this keeps it at ${fmtA(r.limited)} A.`).join(' ')} ` : '') +
      `With these, full white draws ${fmtA(rec.limited)} A` + (rec.overBoard || rec.overSupply ? `, over ${rec.overSupply ? `the ${POWER.supplyA} A supply` : `the Power-7’s ${POWER.boardMaxA} A total`}: the per-output limiter can’t cap the total too, so lower some outputs’ max current.` : ` in all, within ${POWER.supplyA === null ? `the Power-7’s ${POWER.boardMaxA} A` : `the ${POWER.supplyA} A supply`}.`) +
      ' Frame rates assume WS2815 timing of about 30 µs per LED.';

    // positions header, in WLED's addressing order (src/controller-files.js)
    $('exPosOut').value = sculptureHeader(M, map);
  }

  ['exStyle', 'exFormat', 'exColours', 'exSlot', 'exName', 'exHost'].forEach(id => {
    $(id).addEventListener(id === 'exColours' || id === 'exStyle' || id === 'exFormat' ? 'change' : 'input', renderExport);
  });

  let viewMap = 0;
  function renderMapTab() {
    if (!M) return;
    const spiral = viewMap === 1, bm = spiral ? spiralMap() : bodyMap(), tb = document.querySelector('#mapTable tbody');
    document.querySelectorAll('#mapPick button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.m === viewMap)));
    $('mapOnRow').hidden = spiral; $('legRow').hidden = !spiral;
    const stepIn = bm.leg / layout.density / IN, turnIn = stepIn * layout.strips;   // density is per metre
    const inch = v => `${v < 10 ? v.toFixed(1) : Math.round(v)}"`;
    $('legNote').textContent = spiral ? inch(stepIn) : '';
    $('mapDesc').textContent = spiral
      ? `A light path that corkscrews down the body. It runs along one strip for ${bm.leg} rings (${inch(stepIn)}), then steps to the next strip round, so a moving light spirals from the nose to the tail tip, one full turn every ${inch(turnIn)}. ` +
        `A ring is the ${layout.strips} LEDs at the same point along a tube, one on each strip. The path skips the hub rings. ` +
        `Run an effect that moves a single light, like Lighthouse (Comet), on the “Spiral path” segment; the rest of the tube LEDs are the “Tube background” segment, then the hubs.`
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
    } else {
      const tubes = bm.blocks.filter(b => b.kind === 'tube');
      const ringTxt = b => b.grp > 1 ? `group ${b.grp}: ${(b.stop - b.start) / b.grp} rings` : 'group 1';
      if (tubes.length) {
        add('all', 'All tubes, head to tail', tubes[0].start, tubes[tubes.length - 1].stop, `group ${layout.strips}`);
        tubes.forEach(b => add('part tube', b.name, b.start, b.stop, ringTxt(b)));
      }
    }
    if (hubs.length) {
      add('all', 'All hubs, 1 to 4', hubs[0].start, hubs[hubs.length - 1].stop, 'group 1');
      hubs.forEach(b => add('part hub', b.name, b.start, b.stop, 'from top fin, clockwise'));
    }
    const file = spiral ? 'ledmap1.json' : 'ledmap.json';
    $('mapFileTitle').textContent = file;
    $('exMapOut').value = ledmapJson(bm, spiral ? 'Spiral' : 'Body order');
    $('exMapNote').textContent = spiral
      ? `Paste into a new file named ledmap1.json in WLED’s file editor (http://${hostLabel()}/edit). Presets with "ledmap": 1 load it. If you change the rings per strip, paste the new version over it.`
      : `Paste into a new file named ledmap.json in WLED’s file editor (http://${hostLabel()}/edit), then reboot the controller. WLED loads it at startup and whenever a preset has "ledmap": 0.` +
        (bm.skipped.length ? ` Not made into rings: ${bm.skipped.join(', ')}, because its strips have different lengths.` : '');
  }
  document.querySelectorAll('#mapPick button').forEach(b => { b.onclick = () => { viewMap = +b.dataset.m; state.identify = null; renderMapTab(); }; });
  $('spiralLeg').oninput = () => { renderMapTab(); installMaps(); renderConfig(); saveLayout(); };
  function setMapOn(v) {
    $('mapOn').checked = v;
    const stripOpt = $('exStyle').querySelector('option[value="strip"]');
    stripOpt.disabled = v;
    if (v && $('exStyle').value === 'strip') $('exStyle').value = 'section';
    state.identify = null;
    document.querySelectorAll('#wireTable tbody tr, #mapTable tbody tr').forEach(r => r.setAttribute('aria-pressed', 'false'));
    renderExport(); installMaps(); renderConfig();
  }
  $('mapOn').onchange = () => { setMapOn($('mapOn').checked); saveLayout(); };
  $('exStyle').querySelector('option[value="strip"]').disabled = $('mapOn').checked;
  $('exCapture').onclick = renderExport;
  $('exSegCopy').onclick = e => copyFrom($('exSegOut'), e.currentTarget);
  $('exMapCopy').onclick = e => copyFrom($('exMapOut'), e.currentTarget);
  $('exPosCopy').onclick = e => copyFrom($('exPosOut'), e.currentTarget);
  $('exSend').onclick = async e => {
    const btn = e.currentTarget, base = hostBase();
    if (!base) { $('exSegNote').textContent = 'Enter the controller’s address first.'; $('exHost').focus(); return; }
    renderExport();
    const post = body => fetch(base + '/json/state', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(r => { if (!r.ok) throw new Error('the controller answered ' + r.status); return r; });
    btn.disabled = true;
    try {
      await post(lastState);
      await post({ psave: slot(), n: $('exName').value.trim() || 'Sculpture segments', ib: true, sb: true });
      $('exSegNote').textContent = `Segments applied and saved as preset ${slot()} on ${hostLabel()}.`;
      flash(btn, 'Sent');
    } catch (err) {
      $('exSegNote').textContent = `Couldn’t reach ${hostLabel()} (${err.message}). Check the address and that this computer is on the same network, or use the curl command.`;
    } finally { btn.disabled = false; }
  };

