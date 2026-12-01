// Effect metadata: WLED's fxdata strings (as /json/fxdata) and how the preset designer reads them (src/fx-meta.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadEngine, SRC } = require('./harness');

const { fxMeta, fxDefaults } = new Function(fs.readFileSync(path.join(SRC, 'fx-meta.js'), 'utf8') + '\nreturn { fxMeta, fxDefaults };')();

test('fxdata is WLED\'s metadata, as /json/fxdata', () => {
  const W = loadEngine(), info = new W.Sim().info();
  assert.strictEqual(info.fxdata[info.effects.indexOf('Fire 2012')], 'Cooling,Spark rate,,2D Blur,Boost;;!;1;pal=35,sx=64,ix=160,m12=1,c2=128');
  assert.strictEqual(info.fxdata[0], '');   // Solid has no '@'
});
test('fxMeta: labels, hidden controls, colours, palette, defaults', () => {
  const f = fxMeta('Cooling,Spark rate,,2D Blur,Boost;;!;1;pal=35,sx=64,ix=160,m12=1,c2=128');
  assert.deepStrictEqual(f.sliders, [{ key: 'sx', label: 'Cooling' }, { key: 'ix', label: 'Spark rate' }, { key: 'c3', label: 'Boost' }]);
  assert.deepStrictEqual(f.colours, [null, null, null]);
  assert.strictEqual(f.palette, true);
  assert.deepStrictEqual(fxDefaults(f), { sx: 64, ix: 160, c1: 128, c2: 128, c3: 16, o1: false, o2: false, o3: false, pal: 35 });
  const cw = fxMeta('!,Hue;!;!;;pal=26');
  assert.deepStrictEqual(cw.sliders, [{ key: 'sx', label: 'Speed' }, { key: 'ix', label: 'Hue' }]);
  assert.deepStrictEqual(cw.colours, ['Fx', null, null]);
  const tf = fxMeta('!,Twinkle rate,,,,Cool;!,!;!');
  assert.deepStrictEqual(tf.checks, [{ key: 'o1', label: 'Cool' }]);
  assert.deepStrictEqual(tf.colours, ['Fx', 'Bg', null]);
  const solid = fxMeta('');
  assert.deepStrictEqual(solid.sliders, []);
  assert.deepStrictEqual(solid.colours, ['Fx', 'Bg', 'Cs']);
  assert.strictEqual(solid.palette, true);
  assert.strictEqual(fxMeta(',Color shift,Lighten,Brighten,ID,Axis(2D),FullStack(last frame);;;12;ix=0').palette, false);
});

test('fxMeta edge cases', () => {
  const cases = [
    ['a "!" colour entry past a short list is hidden', () => fxMeta('!;!;!').colours, ['Fx', null, null]],
    ['"!" entries fill their defaults', () => fxMeta('!;!,,!;!').colours, ['Fx', null, 'Cs']],
    ['trailing commas add nothing', () => fxMeta('Speed,Hue,,,,;!,;!').sliders.map(s => s.key), ['sx', 'ix']],
    ['trailing commas in colours', () => fxMeta('!;!,!,;!').colours, ['Fx', 'Bg', null]],
    ['o2 and o3 checks', () => fxMeta('!,!,,,,,Two,Three;;!').checks, [{ key: 'o2', label: 'Two' }, { key: 'o3', label: 'Three' }]],
    ['a 2D label on a check is hidden', () => fxMeta('!,!,,,,One,Mirror(2D),Three;;!').checks.map(c => c.key), ['o1', 'o3']],
    ['o1=1 default is true', () => fxDefaults(fxMeta('!;;!;;o1=1')).o1, true],
    ['an empty default value is ignored, not NaN', () => { const m = fxMeta('!;;!;;m12=,sx=10'); return [m.defaults, fxDefaults(m).sx]; }, [{ sx: 10 }, 10]],
    ['labels are trimmed', () => fxMeta('Speed, Blur ,,,;;!').sliders.map(s => s.label), ['Speed', 'Blur']],
    ['Julia: " Blur" trimmed', () => fxMeta('Y center, Blur;;!').sliders[1].label, 'Blur'],
  ];
  for (const [name, run, want] of cases) assert.deepStrictEqual(run(), want, name);
});

const { FX_DESCRIPTIONS } = new Function(fs.readFileSync(path.join(SRC, 'fx-descriptions.js'), 'utf8') + '\nreturn { FX_DESCRIPTIONS };')();
test('every effect the designer offers has a description, and only those', () => {
  const W = loadEngine(), info = new W.Sim().info();
  const offered = info.ported.map(i => info.effects[i]).filter(n => n !== 'Copy Segment').sort();
  assert.deepStrictEqual(Object.keys(FX_DESCRIPTIONS).sort(), offered);
  for (const [n, d] of Object.entries(FX_DESCRIPTIONS)) assert.ok(d.length >= 20 && d.length <= 160 && !d.includes('\n'), n);
});
