// Test helpers: load the WLED engine on its own, or the whole page in jsdom with the WebGL parts stubbed out.
const fs = require('fs');
const path = require('path');

const { build } = require('../tools/build');

const SRC = path.join(__dirname, '..', 'src');
// The page as the build makes it from src/ (tests check src/, and build.test.js checks dist/draco-simulator.html matches it).
const html = () => build();
const appScript = () => html().split('<script>')[1].split('</script>')[0];

// The engine on its own: the WLED data and engine files, which only need each other.
function loadEngine() {
  const read = f => fs.readFileSync(path.join(SRC, f), 'utf8');
  return new Function(read('wled-data.js') + read('wled-engine.js') + '\nreturn WLED;')();
}

// Load the full page. Returns the DOM plus helpers to advance time and read the model.
// seed: replaces the page's Math.random with a seeded generator, so the engine (seeded from it) and the
// rest of the page are reproducible.
function loadPage({ storage, seed, controller, repoPresets = '' } = {}) {
  const { JSDOM } = require('jsdom');
  const T = require('three');
  const src = html().replace(/<script src=[^>]+><\/script>/g, '');
  const dom = new JSDOM(src, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://example.test/' });
  const w = dom.window;
  const THREE = Object.assign({}, T);
  class Dummy { constructor() { this.domElement = w.document.createElement('canvas'); } setPixelRatio() {} setSize() {} render() {} addPass() {} update() {} }
  THREE.WebGLRenderer = Dummy; THREE.EffectComposer = Dummy; THREE.RenderPass = Dummy;
  THREE.UnrealBloomPass = class extends Dummy { constructor() { super(); this.strength = 0; } };
  let controlsInst = null;
  THREE.OrbitControls = class extends Dummy { constructor() { super(); this.target = new T.Vector3(); controlsInst = this; } };
  THREE.CanvasTexture = class {};
  let points = null; const meshes = [];
  THREE.Points = class extends T.Points { constructor(g, m) { super(g, m); points = this; } };
  THREE.Mesh = class extends T.Mesh { constructor(g, m) { super(g, m); meshes.push(this); } };
  const lines = [];
  THREE.Line = class extends T.Line { constructor(g, m) { super(g, m); lines.push(this); } };
  w.THREE = THREE;
  w.HTMLCanvasElement.prototype.getContext = () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} });
  let raf = null; w.requestAnimationFrame = cb => { raf = cb; return 1; };
  if (storage) for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  if (seed !== undefined) {
    let a = seed | 0;   // mulberry32, as in the engine
    w.Math.random = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // controller: values laid over the config's controller section (e.g. a boot preset), as if src/sculpture.json said so
  let script = appScript();
  // repoPresets: the text the page has as the repo's presets/presets.json. '' by default, so page tests start from the
  // sample presets whatever the repo's file holds (tests/repo-presets.test.js covers the real file)
  const at = script.indexOf('const REPO_PRESETS = ');
  script = script.slice(0, at) + `const REPO_PRESETS = ${JSON.stringify(repoPresets)};` + script.slice(script.indexOf('\n', at));
  if (controller) {
    const at = script.indexOf('\n};\n', script.indexOf('const SCULPTURE = ')) + 4;
    script = script.slice(0, at) + `Object.assign(SCULPTURE.controller, ${JSON.stringify(controller)});\n` + script.slice(at);
  }
  w.eval(script);

  let clock = 1000;
  const frames = (n, ms = 16.7) => { for (let i = 0; i < n; i++) { clock += ms; const cb = raf; raf = null; if (cb) cb(clock); } };
  const $ = id => w.document.getElementById(id);
  const fire = (el, type) => el.dispatchEvent(new w.Event(type));
  const presetButtons = () => [...w.document.querySelectorAll('#presetList .preset')];
  const runPreset = name => { const b = presetButtons().find(x => x.firstChild.textContent === name); if (!b) throw new Error('no preset ' + name); b.click(); frames(5); };
  const ledColours = () => points.geometry.attributes.color.array;   // physical LED order, 0..1
  const canvasMeshes = () => meshes.filter(m => m.renderOrder === 2); // tube canvas (5) then hub canvas
  const avgColour = m => { const a = m.geometry.attributes.color.array; const s = [0, 0, 0]; for (let i = 0; i < a.length; i += 3) { s[0] += a[i]; s[1] += a[i + 1]; s[2] += a[i + 2]; } return s.map(v => v / (a.length / 3)); };
  frames(2);
  return { w, doc: w.document, $, fire, frames, presetButtons, runPreset, ledColours, canvasMeshes, avgColour, meshes: () => meshes, lines: () => lines, controls: () => controlsInst };
}

module.exports = { loadEngine, loadPage, SRC };
