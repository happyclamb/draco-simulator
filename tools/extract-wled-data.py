#!/usr/bin/env python3
"""Generate the WLED data block in src/wled-data.js (palettes, effect names, default palettes)
from the WLED sources fetched by tools/fetch-wled.sh.

  python3 tools/extract-wled-data.py            # print the block
  python3 tools/extract-wled-data.py --check    # compare with the block in src/wled-data.js
  python3 tools/extract-wled-data.py --write    # replace it, then run npm run build
"""
import json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, 'wled-src')
INDEX = os.path.join(HERE, '..', 'src', 'wled-data.js')

def read(name):
    with open(os.path.join(SRC, name), encoding='utf-8') as f:
        return f.read()

def build():
    pal, fs, fx_h, fx_cpp = read('palettes.cpp'), read('fastled_slim.h'), read('FX.h'), read('FX.cpp')
    named = {k: int(v, 16) for k, v in re.findall(r'\b(\w+)=(0x[0-9A-Fa-f]+)', fs)}

    def p16(name):
        body = re.search(r'TProgmemRGBPalette16 %s PROGMEM = \{(.*?)\};' % name, pal, re.S).group(1)
        out = [named[a] if a else int(b, 16) for a, b in re.findall(r'CRGB::(\w+)|(0x[0-9A-Fa-f]+)', body)]
        assert len(out) == 16, name
        return out

    fast = [p16(n) for n in ['PartyColors_gc22', 'CloudColors_p', 'LavaColors_p', 'OceanColors_p',
                             'ForestColors_p', 'RainbowColors_gc22', 'RainbowStripeColors_gc22']]
    order = re.search(r'gGradientPalettes\[\] PROGMEM = \{(.*?)\};', pal, re.S).group(1)
    grads, names = [], []
    for gname, label in re.findall(r'(\w+),?\s*//\d+-\d+ ([^\n]+)', order):
        body = re.search(r'(?:uint8_t|byte) %s\[\] PROGMEM = \{(.*?)\};' % gname, pal, re.S).group(1)
        nums = [int(x) for x in re.findall(r'\d+', re.sub(r'//[^\n]*', '', body))]
        assert len(nums) % 4 == 0 and nums[-4] == 255, gname
        grads.append(nums); names.append(label.strip())
    pnames = ['Default', '* Random Cycle', '* Color 1', '* Colors 1&2', '* Color Gradient', '* Colors Only',
              'Party', 'Cloud', 'Lava', 'Ocean', 'Forest', 'Rainbow', 'Rainbow Bands'] + names

    ids = {k: int(v) for k, v in re.findall(r'#define FX_MODE_(\w+)\s+(\d+)', fx_h)}
    data = dict(re.findall(r'_data_FX_MODE_(\w+)\[\] PROGMEM = "([^"]*)"', fx_cpp))
    fx, defpal, fxdata = {0: 'Solid'}, {}, {}
    for key, fn, dkey in re.findall(r'addEffect\(FX_MODE_(\w+),\s*&(\w+),\s*_data_FX_MODE_(\w+)\)', fx_cpp):
        if key not in ids or fn == 'mode_meteor_smooth':
            continue
        d = data.get(dkey, '')
        fx[ids[key]] = d.split('@')[0] or key.title()
        fxdata[ids[key]] = d.split('@', 1)[1] if '@' in d else ''
        parts = d.split(';')
        if len(parts) >= 5:
            kv = dict(x.split('=') for x in parts[4].split(',') if '=' in x)
            if 'pal' in kv:
                defpal[ids[key]] = int(kv['pal'])
    fx = dict(sorted(fx.items()))
    fxdata = {str(k): v for k, v in sorted(fxdata.items())}
    j = lambda o: json.dumps(o, separators=(',', ':'))
    return (f'const WPAL_FAST={j(fast)};\nconst WPAL_GRAD={j(grads)};\nconst WPAL_NAMES={j(pnames)};\n'
            f'const WFX_NAMES={j({str(k): v for k, v in fx.items()})};\nconst WFX_DEFPAL={j({str(k): v for k, v in sorted(defpal.items())})};\n'
            f'const WFX_DATA={j(fxdata)};\n')

BLOCK = re.compile(r'const WPAL_FAST=.*?\nconst WFX_DEFPAL=[^\n]*\nconst WFX_DATA=[^\n]*\n', re.S)

if __name__ == '__main__':
    block = build()
    if '--check' in sys.argv or '--write' in sys.argv:
        html = open(INDEX, encoding='utf-8').read()
        cur = BLOCK.search(html)
        if not cur:
            sys.exit('data block not found in src/wled-data.js')
        def norm(s):  # compare the data, not key order or formatting
            return {m[0]: json.loads(m[1]) for m in re.findall(r'const (\w+)=(.*?);\n', s, re.S)}
        if norm(cur.group(0)) == norm(block):
            print('src/wled-data.js matches WLED', open(os.path.join(SRC, 'VERSION')).read().strip() if os.path.exists(os.path.join(SRC, 'VERSION')) else '')
        elif '--write' in sys.argv:
            open(INDEX, 'w', encoding='utf-8').write(html[:cur.start()] + block + html[cur.end():])
            print('src/wled-data.js updated; run npm run build to update dist/draco-simulator.html')
        else:
            sys.exit('src/wled-data.js differs from these WLED sources; run with --write to update')
    else:
        sys.stdout.write(block)
