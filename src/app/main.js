  rebuild(true);
  restoreDesign();   // an unsaved design from before a reload opens design mode on it
  resize();

  let last = performance.now();
  function loop(now) {
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now;
    phase += dt;
    sim.tick(dt * 1000 * state.simSpeed);
    tickPlaylist(dt * 1000);
    sim.render(physical);
    const k = sim.outputScale(), n = M.leds.n;
    renderPower(physical, now);
    for (let p = 0; p < n; p++) {
      const c = physical[p];
      simOut[p * 3] = WLED.R(c) / 255; simOut[p * 3 + 1] = WLED.G(c) / 255; simOut[p * 3 + 2] = WLED.B(c) / 255;
    }
    for (let i = 0; i < led.length; i++) led[i] = simOut[i] * k;
    // WLED's brightness limiter, if it's on: each output dimmed as the controller would
    const abl = limiterDimming(physical);
    if (abl) M.outputs.forEach((o, j) => { if (abl[j] < 255) for (let i = o.start * 3; i < o.stop * 3; i++) led[i] *= abl[j] / 255; });
    if (state.identify) {
      const idf = state.identify, pulse = 0.7 + 0.3 * Math.sin(phase * 4);
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        if (idf.mask ? idf.mask[i] : (i >= idf.a && i < idf.b)) {
          const first = i === idf.first, last = i === idf.last;
          led[o] = first ? 0 : last ? 1 : pulse; led[o + 1] = first ? 1 : last ? 0.05 : pulse; led[o + 2] = first ? 0.2 : last ? 0.05 : pulse;
        } else { led[o] *= 0.05; led[o + 1] *= 0.05; led[o + 2] *= 0.05; }
      }
    }
    const dk = state.bare ? 1 : state.dots * (state.night ? 1 : 0.5);
    let ar = 0, ag = 0, ab = 0;
    for (let i = 0; i < led.length; i += 3) {
      dotCol[i] = led[i] * dk; dotCol[i + 1] = led[i + 1] * dk; dotCol[i + 2] = led[i + 2] * dk;
      ar += led[i]; ag += led[i + 1]; ab += led[i + 2];
    }
    dots.geometry.attributes.color.needsUpdate = true;
    dots.visible = state.bare || state.dots > 0.01;
    const nn = Math.max(1, M.leds.n), pk = state.night ? 0.45 : 0.05;
    pool.material.color.setRGB(ar / nn * pk, ag / nn * pk, ab / nn * pk);
    shadeLits(M.lits, led, state);
    controls.update();
    composer.render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
