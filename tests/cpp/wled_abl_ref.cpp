// The brightness limiter (ABL) from WLED v16.0.1 bus_manager.cpp / bus_manager.h (EUPL-1.2), with the hardware
// parts replaced by a plain pixel buffer, used only to generate expected values for tests/wled-reference.test.js.
// Copied: color_fade (colors.cpp), the current sum in BusDigital::setPixelColor, BusDigital::estimateCurrent,
// BusDigital::applyBriLimit, BusManager::initializeABL and BusManager::applyABL. Stand-ins: the bus list, the
// pixel buffer (PolyBus) and the per-bus settings.
//
// Prints one line per generated case:
//   mode maxMa nBus; len ledma maxpwr c1 c2; ... | npbBri sumAfter; ... ; usedMa
// mode 0 = global limit (maxMa = hw.led.maxpwr), 1 = per output (global 0, each bus's maxpwr). Each bus's pixels
// alternate c1, c2 (colours as sent, after brightness). npbBri is the dimming applyBriLimit applied (255: none);
// sumAfter is the bus's channel sum after it.
#include <cstdint>
#include <cstdio>
#include <vector>
typedef uint8_t byte;

#define MA_FOR_ESP 120
#define R(c) (byte((c) >> 16))
#define G(c) (byte((c) >> 8))
#define B(c) (byte(c))
#define W(c) (byte((c) >> 24))

// --- copied from WLED v16.0.1 colors.cpp ---
uint32_t color_fade(uint32_t c1, uint8_t amount, bool video) {
  if (c1 == 0 || amount == 0) return 0; if (amount == 255) return c1;
  const uint32_t M = 0x00FF00FF; uint32_t rb = c1 & M, wg = (c1 >> 8) & M, rbs, wgs;
  if (video) { rbs = ((rb * amount + 0x007F007F) >> 8) & M; wgs = (wg * amount + 0x007F007F) & ~M;
    uint8_t r = byte(rb>>16), g = byte(wg), b = byte(rb), w = byte(wg>>16);
    uint8_t maxc = (r > g) ? ((r > b) ? r : b) : ((g > b) ? g : b); maxc = (maxc>>2) + 1;
    rbs |= r > maxc ? 0x00010000 : 0; wgs |= g > maxc ? 0x00000100 : 0; rbs |= b > maxc ? 0x00000001 : 0; wgs |= w ? 0x01000000 : 0;
  } else { rbs = ((rb * (amount + 1)) >> 8) & M; wgs = ((wg * (amount + 1)) & ~M); }
  return rbs | wgs; }

struct BusDigital {
  std::vector<uint32_t> px;           // stand-in for the NeoPixelBus buffer
  uint16_t _len;
  uint8_t  _milliAmpsPerLed;
  uint16_t _milliAmpsMax;
  uint16_t _milliAmpsLimit = 0;
  uint32_t _colorSum = 0;
  uint8_t  _NPBbri = 255;
  static uint16_t _milliAmpsTotal;
  static bool _useABL;
  uint16_t getLength() const { return _len; }
  bool hasWhite() const { return false; }
  uint16_t getLEDCurrent() const { return _milliAmpsPerLed; }
  uint16_t getUsedCurrent() const { return _milliAmpsTotal; }
  uint16_t getMaxCurrent() const { return _milliAmpsMax; }
  void setCurrentLimit(uint16_t milliAmps) { _milliAmpsLimit = milliAmps; }

  // --- the current sum from BusDigital::setPixelColor (c already faded by brightness) ---
  void setPixelColor(unsigned pix, uint32_t c) {
    if (_useABL) {
      uint8_t r = R(c), g = G(c), b = B(c);
      if (_milliAmpsPerLed < 255) { _colorSum += r + g + b + W(c); }
      else { _colorSum += ((r > g) ? ((r > b) ? r : b) : ((g > b) ? g : b)); }
    }
    px[pix] = c;
  }

  // --- copied from WLED v16.0.1 bus_manager.cpp ---
  void estimateCurrent() {
    uint32_t actualMilliampsPerLed = _milliAmpsPerLed;
    if (_milliAmpsPerLed == 255) {
      _colorSum *= 3;
      actualMilliampsPerLed = 12;
    }
    uint32_t clrUnitsPerChannel = hasWhite() ? 4*255 : 3*255;
    _milliAmpsTotal = ((uint64_t)_colorSum * actualMilliampsPerLed) / clrUnitsPerChannel + getLength();
  }

  void applyBriLimit(uint8_t newBri) {
    _NPBbri = 255;
    if (newBri == 0) {
      if (_milliAmpsLimit == 0 || _milliAmpsTotal == 0) return;
      newBri = 255;
      if (_milliAmpsLimit > getLength()) {
        if (_milliAmpsTotal > _milliAmpsLimit) {
          newBri = ((uint32_t)_milliAmpsLimit * 255) / _milliAmpsTotal + 1;
          _milliAmpsTotal = _milliAmpsLimit;
        }
      } else {
        newBri = 1;
        _milliAmpsTotal = getLength();
      }
    }
    if (newBri < 255) {
      _NPBbri = newBri;
      for (unsigned i = 0; i < _len; i++) px[i] = color_fade(px[i], newBri, true);   // (CCT and colour order omitted: RGB strip)
    }
    _colorSum = 0;
  }
};
uint16_t BusDigital::_milliAmpsTotal = 0;
bool BusDigital::_useABL = false;

std::vector<BusDigital> busses;
uint16_t _gMilliAmpsUsed = 0;
uint16_t _gMilliAmpsMax = 0;

// --- copied from WLED v16.0.1 bus_manager.cpp (BusManager::) ---
void initializeABL() {
  BusDigital::_useABL = false;
  if (_gMilliAmpsMax > 0) {
    for (auto &bus : busses) {
      if (bus.getLEDCurrent() > 0) { BusDigital::_useABL = true; return; }
    }
  } else {
    unsigned numABLbuses = 0;
    for (auto &bus : busses) {
      if (bus.getLEDCurrent() > 0 && bus.getMaxCurrent() > 0) numABLbuses++;
    }
    if (numABLbuses > 0) {
      BusDigital::_useABL = true;
      uint32_t ESPshare = MA_FOR_ESP / numABLbuses;
      for (auto &busd : busses) {
        uint32_t busLength = busd.getLength();
        uint32_t busDemand = busLength * busd.getLEDCurrent();
        uint32_t busMax    = busd.getMaxCurrent();
        if (busMax > ESPshare)  busMax -= ESPshare;
        if (busMax < busLength) busMax  = busLength;
        if (busDemand == 0) busMax = 0;
        busd.setCurrentLimit(busMax);
      }
    }
  }
}

void applyABL() {
  if (BusDigital::_useABL) {
    unsigned milliAmpsSum = 0;
    unsigned totalLEDs = 0;
    for (auto &busd : busses) {
      busd.estimateCurrent();
      if (_gMilliAmpsMax == 0)
        busd.applyBriLimit(0);
      milliAmpsSum += busd.getUsedCurrent();
      totalLEDs += busd.getLength();
    }
    if (_gMilliAmpsMax > 0) {
      uint8_t  newBri = 255;
      uint32_t globalMax = _gMilliAmpsMax > MA_FOR_ESP ? _gMilliAmpsMax - MA_FOR_ESP : 1;
      if (globalMax > totalLEDs) {
        if (milliAmpsSum > globalMax) {
          newBri = globalMax * 255 / milliAmpsSum + 1;
          milliAmpsSum = globalMax;
        }
      } else {
        newBri = 1;
        milliAmpsSum = totalLEDs;
      }
      for (auto &busd : busses) {
        if (busd.getLEDCurrent() > 0) busd.applyBriLimit(newBri);
      }
    }
    _gMilliAmpsUsed = milliAmpsSum;
  }
  else
    _gMilliAmpsUsed = 0;
}
// --- end of copied code ---

static uint32_t seed = 12345;
static uint32_t rnd(uint32_t n) { seed = seed * 1664525u + 1013904223u; return (uint32_t)(((uint64_t)(seed >> 8) * n) >> 24); }
static uint32_t colour() {
  switch (rnd(4)) { case 0: return 0; case 1: return 0xFFFFFF; default: return rnd(0x1000000); }
}

int main() {
  // 150 mA per LED and 60000 mA limits push the sums past 16 bits, where WLED's uint16_t values wrap
  const uint16_t ledmas[] = { 15, 25, 55, 150, 255 };
  const uint16_t totals[] = { 50, 300, 850, 2000, 5000, 20000, 50000, 65535 };
  const uint16_t perBus[] = { 0, 50, 300, 1000, 5000, 10000, 60000 };
  for (int k = 0; k < 3000; k++) {
    int mode = rnd(2), nBus = 1 + rnd(8);
    busses.assign(nBus, BusDigital());
    _gMilliAmpsMax = mode == 0 ? (rnd(3) ? totals[rnd(8)] : 1 + rnd(65535)) : 0;
    std::vector<uint32_t> c1(nBus), c2(nBus);
    printf("%d %u %d;", mode, _gMilliAmpsMax, nBus);
    for (int j = 0; j < nBus; j++) {
      BusDigital &b = busses[j];
      b._len = 1 + rnd(600);
      b._milliAmpsPerLed = ledmas[rnd(5)];
      b._milliAmpsMax = mode == 1 ? (rnd(3) ? perBus[rnd(7)] : rnd(20000)) : 0;
      b.px.assign(b._len, 0);
      c1[j] = colour(); c2[j] = colour();
      printf(" %u %u %u %u %u;", b._len, b._milliAmpsPerLed, b._milliAmpsMax, c1[j], c2[j]);
    }
    initializeABL();
    for (int j = 0; j < nBus; j++) for (unsigned i = 0; i < busses[j]._len; i++) busses[j].setPixelColor(i, i % 2 ? c2[j] : c1[j]);
    applyABL();
    printf(" |");
    for (auto &b : busses) {
      uint32_t sum = 0;
      for (uint32_t c : b.px) sum += R(c) + G(c) + B(c);
      printf(" %u %u;", b._NPBbri, sum);
    }
    printf(" %u\n", _gMilliAmpsUsed);
  }
  return 0;
}
