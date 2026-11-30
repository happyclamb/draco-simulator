// Reference implementations copied from WLED v16.0.1 (wled_math.cpp, colors.cpp, fastled_slim; EUPL-1.2 / FastLED MIT)
// used only to generate expected values for tests/wled-reference.test.js.
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
typedef uint8_t byte;
// --- copied from WLED v16.0.1 ---
int16_t sin16_t(uint16_t theta) { int scale = 1; if (theta > 0x7FFF) { theta = 0xFFFF - theta; scale = -1; }
  uint32_t precal = theta * (0x7FFF - theta); uint64_t numerator = (uint64_t)precal * (4 * 0x7FFF);
  int32_t denominator = 1342095361 - precal; int16_t result = numerator / denominator; return result * scale; }
uint8_t sin8_t(uint8_t theta) { int32_t sin16 = sin16_t((uint16_t)theta * 257); sin16 += 0x7FFF + 128; return (sin16 < 0xFFFF ? sin16 : 0xFFFF) >> 8; }
uint32_t color_blend(uint32_t color1, uint32_t color2, uint8_t blend) {
  const uint32_t M = 0x00FF00FF; uint32_t rb1 = color1 & M, wg1 = (color1 >> 8) & M, rb2 = color2 & M, wg2 = (color2 >> 8) & M;
  uint32_t rb3 = ((((rb1 << 8) | rb2) + (rb2 * blend) - (rb1 * blend)) >> 8) & M;
  uint32_t wg3 = ((((wg1 << 8) | wg2) + (wg2 * blend) - (wg1 * blend))) & ~M; return rb3 | wg3; }
uint32_t color_fade(uint32_t c1, uint8_t amount, bool video) {
  if (c1 == 0 || amount == 0) return 0; if (amount == 255) return c1;
  const uint32_t M = 0x00FF00FF; uint32_t rb = c1 & M, wg = (c1 >> 8) & M, rbs, wgs;
  if (video) { rbs = ((rb * amount + 0x007F007F) >> 8) & M; wgs = (wg * amount + 0x007F007F) & ~M;
    uint8_t r = byte(rb>>16), g = byte(wg), b = byte(rb), w = byte(wg>>16);
    uint8_t maxc = (r > g) ? ((r > b) ? r : b) : ((g > b) ? g : b); maxc = (maxc>>2) + 1;
    rbs |= r > maxc ? 0x00010000 : 0; wgs |= g > maxc ? 0x00000100 : 0; rbs |= b > maxc ? 0x00000001 : 0; wgs |= w ? 0x01000000 : 0;
  } else { rbs = ((rb * (amount + 1)) >> 8) & M; wgs = ((wg * (amount + 1)) & ~M); }
  return rbs | wgs; }
void hsv2rgb_rainbow(uint16_t h, uint8_t s, uint8_t v, uint8_t* rgbdata) {
  uint8_t hue = h>>8; uint8_t sat = s; uint32_t val = v; uint32_t offset = h & 0x1FFF; uint32_t third16 = (offset * 21846); uint8_t third = third16 >> 21; uint8_t r, g, b;
  if (!(hue & 0x80)) { if (!(hue & 0x40)) { if (!(hue & 0x20)) { r = 255 - third; g = third; b = 0; } else { r = 171; g = 85 + third; b = 0; } }
    else { if (!(hue & 0x20)) { uint8_t twothirds = third16 >> 20; r = 171 - twothirds; g = 170 + third; b = 0; } else { r = 0; g = 255 - third; b = third; } } }
  else { if (!(hue & 0x40)) { if (!(hue & 0x20)) { r = 0; uint8_t twothirds = third16 >> 20; g = 171 - twothirds; b = 85 + twothirds; } else { r = third; g = 0; b = 255 - third; } }
    else { if (!(hue & 0x20)) { r = 85 + third; g = 0; b = 171 - third; } else { r = 170 + third; g = 0; b = 85 - third; } } }
  if (sat != 255) { if (sat == 0) { r = 255; g = 255; b = 255; } else { uint32_t desat = 255 - sat; desat = (desat * desat); uint8_t brightness_floor = desat >> 8; uint32_t satscale = 0xFFFF - desat;
      if (r) r = ((r * satscale) >> 16); if (g) g = ((g * satscale) >> 16); if (b) b = ((b * satscale) >> 16); r += brightness_floor; g += brightness_floor; b += brightness_floor; } }
  if (val != 255) { if (val == 0) { r = 0; g = 0; b = 0; } else { val = val*val + 512; if (r) r = ((r * val) >> 16) + 1; if (g) g = ((g * val) >> 16) + 1; if (b) b = ((b * val) >> 16) + 1; } }
  rgbdata[0] = r; rgbdata[1] = g; rgbdata[2] = b; }
uint32_t pal[16];
uint32_t ColorFromPalette(unsigned index, uint8_t brightness, int blendType) {
  if (blendType == 2) index = (index * 0xF0) >> 8;
  unsigned hi4 = byte(index) >> 4; unsigned lo4 = (index & 0x0F); unsigned e = hi4;
  unsigned red1 = (pal[e]>>16)&255, green1 = (pal[e]>>8)&255, blue1 = pal[e]&255;
  if (lo4 && blendType != 0) { if (hi4 == 15) e = 0; else ++e; unsigned f2 = (lo4 << 4); unsigned f1 = 256 - f2;
    red1 = (red1 * f1 + ((pal[e]>>16)&255) * f2) >> 8; green1 = (green1 * f1 + ((pal[e]>>8)&255) * f2) >> 8; blue1 = (blue1 * f1 + (pal[e]&255) * f2) >> 8; }
  if (brightness < 255) { uint32_t scale = brightness + 1; red1 = (red1 * scale) >> 8; green1 = (green1 * scale) >> 8; blue1 = (blue1 * scale) >> 8; }
  return (red1<<16)|(green1<<8)|blue1; }
uint16_t beat88(uint32_t ms, uint16_t bpm) { return ((ms) * bpm * 280) >> 16; }
int main() {
  srand(7);
  for (int i = 0; i < 16; i++) pal[i] = ((rand()&255)<<16)|((rand()&255)<<8)|(rand()&255);
  for (int i = 0; i < 16; i++) printf("%u ", pal[i]); printf("\n");
  for (int k = 0; k < 3000; k++) {
    uint32_t a = (rand()&0xFFFFFF), b = (rand()&0xFFFFFF); uint8_t t = rand(); uint16_t h = rand(); uint8_t s = rand(), v = rand(); unsigned idx = rand() & 0xFFFF; int bt = rand()%3; uint32_t ms = rand() % 20000000; uint16_t bpm = rand();
    uint8_t rgb[3]; hsv2rgb_rainbow(h, s, v, rgb);
    printf("%u %u %u %u %u %u %u %u %d %u %u | %d %u %u %u %u %u %u %u\n", a, b, t, h, s, v, idx, ms, bt, bpm, (unsigned)t,
      sin16_t(h), sin8_t(t), color_blend(a, b, t), color_fade(a, t, true), color_fade(a, t, false),
      (unsigned)((rgb[0]<<16)|(rgb[1]<<8)|rgb[2]), ColorFromPalette(idx, v, bt), (unsigned)beat88(ms, bpm));
  }
}
