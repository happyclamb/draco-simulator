  const stage = document.getElementById('stage');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true }); }
  catch (err) {
    // WebGL is off (graphics acceleration disabled, or the browser's GPU process has crashed): say so instead of a blank page
    const msg = document.createElement('div');
    msg.setAttribute('role', 'alert');
    msg.style.cssText = 'position:fixed;left:24px;top:24px;max-width:460px;padding:16px 18px;border-radius:12px;background:var(--panel);border:1px solid var(--line);color:var(--ink);font-size:14px;line-height:1.5;z-index:30';
    msg.innerHTML = '<b>The 3D view can’t start because this browser has WebGL turned off.</b><br>Quit and reopen the browser, and check that graphics (hardware) acceleration is switched on in its settings. In Chrome, <code>chrome://gpu</code> shows whether WebGL is available.';
    document.body.appendChild(msg);
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  stage.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 200);
  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.53; controls.minDistance = 0.6; controls.maxDistance = 40;

  const hemi = new THREE.HemisphereLight(0xdfe8ff, 0x3a4a2a, 0.1); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 0.1); sun.position.set(4, 10, 6); scene.add(sun);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshLambertMaterial({ color: 0x4f6b35 }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);

  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const cx = cv.getContext('2d'), gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
  const sprite = new THREE.CanvasTexture(cv);

  const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 48),
    new THREE.MeshBasicMaterial({ map: sprite, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, color: 0x000000 }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = 0.01; scene.add(pool);

  const mats = {
    fabric: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: state.fabricOpacity, side: THREE.DoubleSide, depthWrite: false }),
    hubCanvas: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: state.fabricOpacity, side: THREE.DoubleSide, depthWrite: false }),
    hub: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    pvc: new THREE.MeshLambertMaterial({ color: 0xe6e2d6, side: THREE.DoubleSide }),
    wood: new THREE.MeshLambertMaterial({ color: 0xc49a5e }),
    pole: new THREE.MeshLambertMaterial({ color: 0x8f7050 }),
    line: new THREE.LineBasicMaterial({ color: 0xd8d2c4, transparent: true, opacity: 0.45 })
  };
  const dotMat = new THREE.PointsMaterial({ size: 0.05, map: sprite, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });

  const composer = new THREE.EffectComposer(renderer);
  composer.addPass(new THREE.RenderPass(scene, camera));
  const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(512, 512), 0.85, 0.55, 0.12);
  composer.addPass(bloom);

  let M = null, led = null, dotCol = null, dots = null, phase = 0;
  // the engine: reached only through applyState / getState / tick / render / reset / info (tests check this)
  const sim = new WLED.Sim();
  const INFO = sim.info();
  const PORTED = new Set(INFO.ported);
  const fxName = id => INFO.effects[id] || `Effect ${id}`;
  const palName = id => (id >= 0 && id < INFO.palettes.length ? INFO.palettes[id] : `Custom palette ${255 - id}`);
  let physical = null, simOut = null;   // engine output (physical LED order) and the same as 0..1 RGB

  function disposeTree(obj) { obj.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }

  function rebuild(first) {
    if (M) { scene.remove(M.group); disposeTree(M.group); }
    if (dots) { scene.remove(dots); dots.geometry.dispose(); }
    state.identify = null;
    M = buildModel(layout, mats);
    scene.add(M.group);
    led = new Float32Array(M.leds.n * 3);
    physical = new Uint32Array(M.leds.n);
    simOut = new Float32Array(M.leds.n * 3);
    sim.resize(M.leds.n);
    dotCol = new Float32Array(M.leds.n * 3);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(M.leds.pos, 3));
    dg.setAttribute('color', new THREE.BufferAttribute(dotCol, 3));
    dots = new THREE.Points(dg, dotMat); dots.renderOrder = 3; scene.add(dots);
    pool.scale.set(M.Ltot * 0.6, 2.2, 1);
    applyView();
    renderTables();
    renderPowerTable();
    renderFiles();
    installMaps();
    renderConfig();
    // after a layout change the presets' segments follow the new numbering (as on every page load)
    if (first) { resetView(); initPresets(); } else { applyFix(true); if (design) designLayoutChanged(); rerunActive(); }
  }

  function resetView() {
    const L = M ? M.Ltot : 9;
    camera.position.set(-L * 0.28, 1.6, L * 0.85);
    controls.target.set(0, layout.height * IN - 0.2, 0);   // layout is in inches
    controls.update();
  }

  function applyView() {
    const day = !state.night;
    scene.background = new THREE.Color(day ? 0xb8c6d3 : 0x060813);
    scene.fog = new THREE.Fog(day ? 0xb8c6d3 : 0x060813, 18, 60);
    hemi.intensity = day ? 0.95 : 0.06; sun.intensity = day ? 0.7 : 0.03;
    ground.material.color.set(day ? 0x5e7d3d : 0x2b3b22);
    mats.fabric.opacity = state.fabricOpacity;
    mats.hubCanvas.opacity = state.fabricOpacity;
    mats.fabric.visible = !state.bare && state.tubeCanvas && state.fabricOpacity > 0.01;
    mats.hubCanvas.visible = !state.bare && state.hubCanvas && state.fabricOpacity > 0.01;
    document.getElementById('tubeCanvas').disabled = state.bare;
    document.getElementById('hubCanvas').disabled = state.bare;
    mats.hub.visible = true;
    mats.hub.transparent = state.bare;          // see-through hub shells so their LED rings show
    mats.hub.opacity = state.bare ? 0.3 : 1;
    mats.hub.depthWrite = !state.bare;
    mats.hub.needsUpdate = true;
    dotMat.size = state.bare ? 0.022 : 0.05;
    document.getElementById('fabricOp').disabled = state.bare;
    document.getElementById('dots').disabled = state.bare;
    bloom.strength = state.glow * (day ? 0.18 : 1);
    bloom.threshold = day ? 0.85 : 0.12;
    if (M) { M.internals.visible = state.internals; M.structure.visible = state.poles; M.guys.visible = state.guys; }
    document.getElementById('hint').classList.toggle('day', day);
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h); composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

