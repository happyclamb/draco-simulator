/* ---------- core: layout, LEDs, light transfer, effects ---------- */
const TAU = Math.PI * 2;

// the layout the page starts with, copied from src/sculpture.json (the Layout tab changes this copy)
const withoutNotes = o => JSON.parse(JSON.stringify(o, (k, v) => (k.startsWith('_') ? undefined : v)));
const layout = withoutNotes(SCULPTURE.layout);
const HUB = withoutNotes(SCULPTURE.hub);
// src/sculpture.json and the Layout tab use inches for lengths; the model works in metres (three.js units).
// Density stays per metre, like the strip's spec.
const IN = 0.0254;
// The hubs set the fabric's radius where the tubes meet them: a section's start (r0) and end (r1) at a hub are that
// hub's radius less the rim. Only the nose (the Head's r0) and the tail tip (the Tail's r1) are set on the sections.
function layoutInMetres(L, rim) {
  const hubR = L.hubRadius.map(v => v * IN), last = L.sections.length - 1;
  // each hub: two plywood sheets (hubSheet thick) with hubGap between them, centred where two sections meet
  const hubHalfGap = L.hubGap * IN / 2, hubPly = L.hubSheet * IN;
  return Object.assign({}, L, { standoff: L.standoff * IN, hubInset: L.hubInset * IN, height: L.height * IN,
    stripGapHub: L.stripGapHub * IN, stripGapNose: L.stripGapNose * IN, stripGapTail: L.stripGapTail * IN,
    hubHalfGap, hubPly, hubHalf: hubHalfGap + hubPly,   // half the gap; one sheet; half the hub's thickness
    hubRadius: hubR,
    sections: L.sections.map((s, i) => Object.assign({}, s, { len: s.len * IN,
      r0: i > 0 ? hubR[i - 1] - rim : s.r0 * IN, r1: i < last ? hubR[i] - rim : s.r1 * IN })) });
}
const hubInMetres = H => ({ rim: H.rim * IN, topFin: Object.assign({}, H.topFin, { height: H.topFin.height * IN }),
  lowerFins: Object.assign({}, H.lowerFins, { height: H.lowerFins.height * IN }) });

const state = { fabricOpacity: 0.9, dots: 0.5, internals: false, poles: true, guys: true, glow: 0.5, night: true, identify: null, bare: false, tubeCanvas: true, hubCanvas: true, simSpeed: 1 };

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const LDIR = V(0.35, 0.85, 0.4).normalize();

function frameFor(a) {
  const w = new THREE.Vector3().crossVectors(a, UP).normalize();
  const v = new THREE.Vector3().crossVectors(w, a).normalize();
  return { a: a.clone(), v, w };
}
function radial(fr, th) {
  return fr.v.clone().multiplyScalar(Math.cos(th)).addScaledVector(fr.w, Math.sin(th));
}
function secRadius(sec, t) {
  const r = sec.r0 + (sec.r1 - sec.r0) * t;
  return r + (sec.r1 > 0.1 ? 0.025 : 0.01) * Math.sin(Math.PI * t);
}
/* full: where the 4" tube fits; lit: how far the strips run (they follow the taper toward a tip). */
// where a tube's strips run (metres along the section, measured hub centre to hub centre): the 4" PVC tube runs the
// whole section (it holds the tail up too). The strips stop L.stripGapHub short of each hub's outer plywood face
// (L.hubHalf from the hub's centre), and L.stripGapNose / L.stripGapTail short of the nose and the tail tip. full: the PVC tube; lit: the
// strips. hubBefore / hubAfter: whether a hub sits at the section's start / end.
function tubeRange(sec, L, hubBefore, hubAfter) {
  const start = hubBefore ? L.hubHalf + L.stripGapHub : L.stripGapNose;
  const lit = sec.len - (hubAfter ? L.hubHalf + L.stripGapHub : L.stripGapTail);
  return lit - start > 0.2 ? { start, full: sec.len, lit } : null;
}

function makeGeom(pos, indices) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.length), 3));
  g.setIndex(indices);
  return g;
}

function buildModel(layoutInches, mats) {
  const HUBM = hubInMetres(HUB), L = layoutInMetres(layoutInches, HUBM.rim);
  const secs = L.sections;
  const Ltot = secs.reduce((a, s) => a + s.len, 0);
  const axisPt = s => V(s - Ltot / 2, L.height + 0.2 * Math.sin(Math.PI * s / Ltot), 0.28 * Math.sin(TAU * s / Ltot));
  const group = new THREE.Group();
  const internals = new THREE.Group();
  const structure = new THREE.Group();   // the poles under the hubs
  const guys = new THREE.Group();        // the guy lines staking each pole
  group.add(internals, structure, guys);

  // frames
  // each section is a straight run of exactly sec.len (hub centre to hub centre), pointing along the body's gentle
  // curve; the next starts where it ends. (Joining points on the curve instead made each run slightly longer than its
  // length, so strips and fabric stopped short of the hubs.)
  const SF = []; let acc = 0, A = axisPt(0);
  secs.forEach(sec => {
    const B = A.clone().add(axisPt(acc + sec.len).sub(A).normalize().multiplyScalar(sec.len));
    SF.push({ A, B, s0: acc, fr: frameFor(B.clone().sub(A).normalize()) });
    A = B; acc += sec.len;
  });
  const HB = [];
  for (let i = 0; i < secs.length - 1; i++) {
    const a = SF[i].fr.a.clone().add(SF[i + 1].fr.a).normalize();
    // rin: the fabric's radius at the hub (both tubes end there); the rim is hub.rim outside it
    HB.push({ C: SF[i].B.clone(), fr: frameFor(a), rin: L.hubRadius[i] - HUBM.rim, sAbs: SF[i].s0 + secs[i].len });
  }
  // hub outline, like a vertebra: a tall fin straight up and two smaller fins at the bottom
  // (about 5 and 7 o'clock), with a narrow rim just outside the fabric in between (layout.hubRadius is that rim)
  const lobe = (th, at, w) => {
    let d = Math.abs(((th - at) % TAU + TAU) % TAU); if (d > Math.PI) d = TAU - d;
    return d < w ? Math.pow(Math.cos(d / w * Math.PI / 2), 1.5) : 0;
  };
  HB.forEach(H => {
    const top = HUBM.topFin, low = HUBM.lowerFins;
    const rim = H.rin + HUBM.rim;   // layout.hubRadius
    H.edge = th => rim + top.height * lobe(th, 0, top.width) +
      low.height * (lobe(th, Math.PI - low.fromBottom, low.width) + lobe(th, Math.PI + low.fromBottom, low.width));
    H.minEdge = rim;
  });

  // ---- LEDs in data order ----
  const leds = [];
  const segments = [];
  const outputs = [], hubLists = [];
  const pushSeg = (name, kind, secIdx, list, extra = {}) => {
    if (!list.length) return;
    const start = leds.length, segIdx = segments.length;
    list.forEach((d, j) => leds.push(Object.assign(d, { seg: segIdx, iis: j, segLen: list.length, sec: secIdx, hub: kind === 'hub' })));
    segments.push(Object.assign({ name, kind, start, stop: leds.length, sec: secIdx }, extra));
  };
  secs.forEach((sec, i) => {
    const F = SF[i];
    const range = sec.tube ? tubeRange(sec, L, i > 0, i < secs.length - 1) : null;
    if (range) {
      const stripR = s => Math.max(0.012, Math.min(L.standoff, secRadius(sec, s / sec.len) - 0.04));
      const steps = [];
      for (let s = range.start; s < range.lit;) {
        const ds = 1 / L.density;   // strips run straight along the battens
        if (s + ds > range.lit) break;
        steps.push([s + ds / 2, stripR(s + ds / 2)]); s += ds;
      }
      // a measured count (sec.stripLeds: one number, or one per strip) replaces the estimate: that many LEDs spaced
      // evenly along the lit part of the tube
      const counted = k => {
        const c = Array.isArray(sec.stripLeds) ? sec.stripLeds[k] : sec.stripLeds;
        if (!(c > 0)) return steps;
        const ds = (range.lit - range.start) / c;
        return Array.from({ length: c }, (_, j) => { const s = range.start + (j + 0.5) * ds; return [s, stripR(s)]; });
      };
      for (let k = 0; k < L.strips; k++) {
        const th0 = TAU * k / L.strips;
        const list = counted(k).map(([s, rr]) => {
          const th = th0, nrm = radial(F.fr, th);
          return { p: F.A.clone().addScaledVector(F.fr.a, s).addScaledVector(nrm, rr), n: nrm, th, u: (F.s0 + s) / Ltot, su: s / sec.len };
        });
        // the chain starts at the end nearest the controller; A runs away from it, B back, C away again
        const headSide = i < L.ctrlHub, away = !L.zigzag || k % 2 === 0;
        const toHead = headSide ? away : !away;
        if (toHead) list.reverse();
        pushSeg(`${sec.name} strip ${'ABCDEF'[k]}`, 'tube', i, list, { secName: sec.name, rev: toHead, out: outputs.length });
      }
      if (segments.length && segments[segments.length - 1].sec === i)
        outputs.push({ name: `${sec.name} tube`, kind: 'tube', segs: segments.map((sg, j) => j).filter(j => segments[j].sec === i && segments[j].kind === 'tube') });
      // tube + battens where the 4" tube fits
      {
        const tl = range.full;   // the PVC tube and battens run the whole section
        const mid = F.A.clone().addScaledVector(F.fr.a, range.full / 2);
        const q = new THREE.Quaternion().setFromUnitVectors(UP, F.fr.a);
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.057, 0.057, tl, 20, 1, true), mats.pvc);
        tube.position.copy(mid); tube.quaternion.copy(q); internals.add(tube);
        for (let k = 0; k < 3; k++) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(0.02, tl, 0.02), mats.wood);
          b.position.copy(mid).addScaledVector(radial(F.fr, TAU * k / 3), 0.066); // strips run along these battens
          b.quaternion.copy(q); internals.add(b);
        }
      }
    }
    if (i < HB.length) {
      const H = HB[i];
      const rr = Math.max(0.08, H.minEdge - L.hubInset); // about 6" in from the rim
      const measured = L.hubLeds && L.hubLeds[i];   // hub i + 1's measured ring count, if known
      const n = measured > 0 ? measured : Math.max(6, Math.round(TAU * rr * L.density));
      const list = [];
      for (let j = 0; j < n; j++) {
        const th = TAU * j / n, nrm = radial(H.fr, th);
        list.push({ p: H.C.clone().addScaledVector(nrm, rr), n: nrm, th, u: H.sAbs / Ltot, su: 0.5 });
      }
      hubLists[i] = list;
    }
  });
  // hubs go two to an output, the hub nearest the controller first; each ring starts at the top fin
  for (let a = 0; a < HB.length; a += 2) {
    const pair = [a, a + 1].filter(h => h < HB.length && hubLists[h])
      .sort((x, y) => Math.abs(x + 1 - L.ctrlHub) - Math.abs(y + 1 - L.ctrlHub) || x - y);
    if (!pair.length) continue;
    const segs = [];
    pair.forEach(h => { pushSeg(`Hub ${h + 1}`, 'hub', h + 0.5, hubLists[h], { out: outputs.length }); segs.push(segments.length - 1); });
    outputs.push({ name: pair.length > 1 ? `Hubs ${pair[0] + 1} and ${pair[1] + 1}` : `Hub ${pair[0] + 1}`, kind: 'hub', segs });
  }
  outputs.forEach(o => { o.start = segments[o.segs[0]].start; o.stop = segments[o.segs[o.segs.length - 1]].stop; });

  const N = leds.length;
  const LD = {
    n: N, pos: new Float32Array(N * 3), nrm: new Float32Array(N * 3), u: new Float32Array(N), th: new Float32Array(N),
    seg: new Int32Array(N), iis: new Int32Array(N), segLen: new Int32Array(N), sec: new Float32Array(N),
    hub: new Uint8Array(N), rnd: new Float32Array(N * 2), su: new Float32Array(N)
  };
  leds.forEach((d, i) => {
    LD.pos.set([d.p.x, d.p.y, d.p.z], i * 3); LD.nrm.set([d.n.x, d.n.y, d.n.z], i * 3);
    LD.u[i] = d.u; LD.th[i] = d.th; LD.seg[i] = d.seg; LD.iis[i] = d.iis; LD.segLen[i] = d.segLen;
    LD.sec[i] = d.sec; LD.su[i] = d.su; LD.hub[i] = d.hub ? 1 : 0; LD.rnd[i * 2] = 0.5 + Math.random(); LD.rnd[i * 2 + 1] = Math.random();
  });

  // ---- lit surfaces ----
  const lits = [];
  // the plywood hubs are solid, so hub LEDs never light the fabric; only the tube strips do
  const tubeOnly = new Uint8Array(LD.n);
  for (let li = 0; li < LD.n; li++) tubeOnly[li] = LD.hub[li] ? 0 : 1;
  const NR = 48;
  secs.forEach((sec, i) => {
    const F = SF[i];
    const NL = Math.max(6, Math.ceil(sec.len * 14));
    // the fabric stops at each hub's outer plywood face (it can't pass through the plywood); the nose and tail tip are open
    const s0 = i > 0 ? L.hubHalf : 0, s1 = sec.len - (i < secs.length - 1 ? L.hubHalf : 0);
    const pos = [], shade = [], idx = [];
    for (let j = 0; j <= NL; j++) {
      const s = s0 + (s1 - s0) * j / NL, r = secRadius(sec, s / sec.len);
      for (let k = 0; k <= NR; k++) {
        const th = TAU * k / NR, n = radial(F.fr, th);
        const p = F.A.clone().addScaledVector(F.fr.a, s).addScaledVector(n, r);
        pos.push(p.x, p.y, p.z); shade.push(0.55 + 0.45 * Math.max(0, n.dot(LDIR)));
      }
    }
    for (let j = 0; j < NL; j++) for (let k = 0; k < NR; k++) {
      const a = j * (NR + 1) + k, b = a + NR + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = makeGeom(pos, idx);
    const mesh = new THREE.Mesh(g, mats.fabric); mesh.renderOrder = 2;
    group.add(mesh);
    lits.push({ geom: g, n: pos.length / 3, shade: new Float32Array(shade), base: [0.88, 0.88, 0.84], allow: tubeOnly });
    if (i === 0) { // the front of the head is a flat, solid plywood disc: no LED light comes through it
      const dp = [], ds = [], di = [], r0 = secRadius(sec, 0) + 0.006;
      const c0 = F.A.clone().addScaledVector(F.fr.a, -0.003), sh = 0.6 + 0.4 * Math.abs(F.fr.a.dot(LDIR));
      dp.push(c0.x, c0.y, c0.z); ds.push(sh);
      for (let k = 0; k <= NR; k++) { const p = c0.clone().addScaledVector(radial(F.fr, TAU * k / NR), r0); dp.push(p.x, p.y, p.z); ds.push(sh); }
      for (let k = 0; k < NR; k++) di.push(0, k + 1, k + 2);
      const dg = makeGeom(dp, di), disc = new THREE.Mesh(dg, mats.hub); disc.renderOrder = 1;
      group.add(disc);
      lits.push({ geom: dg, n: dp.length / 3, shade: new Float32Array(ds), base: [0.82, 0.78, 0.68], allow: new Uint8Array(LD.n), gain: 0 });
    }
  });

  HB.forEach((H, hi) => {
    // Each hub: two 3/4" plywood sheets with a 4" gap. The LED ring sits in the gap and shines out
    // through a band of canvas wrapped around the edge. The plywood is solid, so the outside faces
    // only catch a little glow from the fabric beside them.
    const NA = 120, GAP = L.hubHalfGap, PLY = L.hubPly, HOLE = 0.065, PLYCOL = [0.82, 0.78, 0.68], CANVAS = [0.88, 0.88, 0.84];
    const ringMask = new Uint8Array(LD.n), tubeMask = new Uint8Array(LD.n);
    for (let li = 0; li < LD.n; li++) {
      if (LD.hub[li]) { if (LD.sec[li] === hi + 0.5) ringMask[li] = 1; } else tubeMask[li] = 1;
    }
    const part = (build, allow, gain, base, mat, order) => {
      const pos = [], shade = [], idx = [];
      const ring = (f, rFn, ax) => {
        const start = pos.length / 3;
        for (let k = 0; k <= NA; k++) {
          const th = TAU * k / NA, n = radial(H.fr, th);
          const p = H.C.clone().addScaledVector(H.fr.a, ax).addScaledVector(n, rFn(th));
          pos.push(p.x, p.y, p.z);
          const nn = f === 0 ? n : H.fr.a.clone().multiplyScalar(f);
          shade.push(0.6 + 0.4 * Math.abs(nn.dot(LDIR)));
        }
        return start;
      };
      const strip = (a, b) => { for (let k = 0; k < NA; k++) idx.push(a + k, b + k, a + k + 1, b + k, b + k + 1, a + k + 1); };
      build(ring, strip);
      const g = makeGeom(pos, idx);
      const mesh = new THREE.Mesh(g, mat); mesh.renderOrder = order;
      group.add(mesh);
      lits.push({ geom: g, n: pos.length / 3, shade: new Float32Array(shade), base, allow, gain });
    };
    // inside faces of the two sheets, facing the gap: lit by the ring
    part((ring, strip) => [-1, 1].forEach(f => strip(ring(-f, () => HOLE, f * GAP), ring(-f, th => H.edge(th) - 0.004, f * GAP))),
      ringMask, 1, PLYCOL, mats.hub, 1);
    // outside faces and edges of the plywood
    part((ring, strip) => [-1, 1].forEach(f => {
      strip(ring(f, () => HOLE, f * (GAP + PLY)), ring(f, H.edge, f * (GAP + PLY)));
      strip(ring(0, H.edge, f * GAP), ring(0, H.edge, f * (GAP + PLY)));
    }), tubeMask, 0.45, PLYCOL, mats.hub, 1);
    // canvas band around the edge between the sheets, lit from inside by the ring
    part((ring, strip) => strip(ring(0, th => H.edge(th) - 0.003, -GAP), ring(0, th => H.edge(th) - 0.003, GAP)),
      ringMask, 1, CANVAS, mats.hubCanvas, 2);

    // pole + guy lines
    const foot = V(H.C.x + (hi % 2 ? 0.25 : -0.25), 0, H.C.z + (hi % 2 ? -0.35 : 0.35));
    const top = H.C.clone().addScaledVector(H.fr.v, -H.rin);
    const len = top.distanceTo(foot);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, len, 10), mats.pole);
    pole.position.copy(top).add(foot).multiplyScalar(0.5);
    pole.quaternion.setFromUnitVectors(UP, top.clone().sub(foot).normalize());
    structure.add(pole);
    // guy lines, one each side. The middle hubs' go out sideways; the end hubs' (Hub 1 at the head, the last at the
    // tail) splay out at 45° to the body, towards the head or the tail, staked the same distance from the hub.
    const end = hi === 0 ? -1 : hi === HB.length - 1 ? 1 : 0;
    const ax = new THREE.Vector3(H.fr.a.x, 0, H.fr.a.z).normalize(), across = new THREE.Vector3(-ax.z, 0, ax.x);
    [-1, 1].forEach(sd => {
      const off = end ? across.clone().multiplyScalar(sd).addScaledVector(ax, end).normalize().multiplyScalar(Math.hypot(0.4, 2.6))
        : V(sd * 0.4, 0, sd * 2.6);
      const lg = new THREE.BufferGeometry().setFromPoints([H.C.clone().addScaledVector(H.fr.v, -H.rin * 0.6), V(H.C.x + off.x, 0, H.C.z + off.z)]);
      guys.add(new THREE.Line(lg, mats.line));
    });
  });

  bindLight(lits, LD);
  // in inches: each hub's radius (the rim between the fins), and each section's fabric radius at its two ends
  const inches = m => Math.round(m / IN * 1e6) / 1e6;   // drop the float noise of converting there and back
  const hubs = HB.map(H => ({ radius: inches(H.minEdge) }));
  const fabric = secs.map(s => ({ name: s.name, r0: inches(s.r0), r1: inches(s.r1) }));
  return { group, internals, structure, guys, leds: LD, segments, outputs, lits, Ltot, meters: N / L.density, hubs, fabric };
}

/* Each lit vertex keeps its K nearest LEDs with falloff weights, normalised so a
   fully lit uniform colour reads as that colour near the strips and fades away from them. */
function bindLight(lits, LD) {
  const K = 20, SIG2 = 0.32 * 0.32, BIN = 0.3, REACH = 1.0;
  const N = LD.n;
  if (!N) { lits.forEach(l => { l.idx = new Int32Array(l.n * K).fill(-1); l.w = new Float32Array(l.n * K); }); return; }
  let minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < N; i++) { const x = LD.pos[i * 3]; if (x < minX) minX = x; if (x > maxX) maxX = x; }
  const nb = Math.floor((maxX - minX) / BIN) + 1;
  const bins = Array.from({ length: nb }, () => []);
  for (let i = 0; i < N; i++) bins[Math.floor((LD.pos[i * 3] - minX) / BIN)].push(i);
  const bd = new Float32Array(K), bi = new Int32Array(K);
  const allS = [];
  for (const L of lits) {
    const P = L.geom.attributes.position.array;
    L.idx = new Int32Array(L.n * K).fill(-1); L.w = new Float32Array(L.n * K); L.S = new Float32Array(L.n);
    for (let v = 0; v < L.n; v++) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      bd.fill(Infinity); bi.fill(-1);
      const b0 = Math.max(0, Math.floor((x - REACH - minX) / BIN)), b1 = Math.min(nb - 1, Math.floor((x + REACH - minX) / BIN));
      for (let b = b0; b <= b1; b++) {
        const list = bins[b];
        for (let q = 0; q < list.length; q++) {
          const li = list[q];
          if (L.allow && !L.allow[li]) continue;
          const dx = x - LD.pos[li * 3], dy = y - LD.pos[li * 3 + 1], dz = z - LD.pos[li * 3 + 2];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < bd[K - 1]) {
            let j = K - 1;
            while (j > 0 && bd[j - 1] > d2) { bd[j] = bd[j - 1]; bi[j] = bi[j - 1]; j--; }
            bd[j] = d2; bi[j] = li;
          }
        }
      }
      let S = 0;
      for (let k = 0; k < K; k++) {
        const li = bi[k]; if (li < 0) break;
        const d = Math.sqrt(bd[k]) || 1e-4;
        const dot = ((x - LD.pos[li * 3]) * LD.nrm[li * 3] + (y - LD.pos[li * 3 + 1]) * LD.nrm[li * 3 + 1] + (z - LD.pos[li * 3 + 2]) * LD.nrm[li * 3 + 2]) / d;
        const w = Math.exp(-bd[k] / SIG2) * (0.2 + 0.8 * Math.max(0, dot));
        L.idx[v * K + k] = li; L.w[v * K + k] = w; S += w;
      }
      L.S[v] = S; allS.push(S);
    }
  }
  allS.sort((a, b) => a - b);
  const ref = allS[Math.floor(allS.length * 0.7)] || 1;
  for (const L of lits) for (let v = 0; v < L.n; v++) {
    const g = (L.gain ?? 1) / Math.max(L.S[v], ref * 0.6, 1e-6);
    for (let k = 0; k < K; k++) L.w[v * K + k] *= g;
  }
  lits.K = K;
}

function shadeLits(lits, led, S) {
  const K = lits.K || 20;
  const amb = S.night ? (S.bare ? 0.2 : 0.03) : 0.9, gf = S.night ? 1.0 : 0.22;
  for (const L of lits) {
    const col = L.geom.attributes.color.array, idx = L.idx, w = L.w, sh = L.shade, base = L.base;
    for (let v = 0; v < L.n; v++) {
      let r = 0, g = 0, b = 0;
      const o0 = v * K;
      for (let k = 0; k < K; k++) {
        const li = idx[o0 + k]; if (li < 0) break;
        const ww = w[o0 + k];
        r += ww * led[li * 3]; g += ww * led[li * 3 + 1]; b += ww * led[li * 3 + 2];
      }
      const a = amb * sh[v];
      col[v * 3] = Math.min(1.25, a * base[0] + gf * r);
      col[v * 3 + 1] = Math.min(1.25, a * base[1] + gf * g);
      col[v * 3 + 2] = Math.min(1.25, a * base[2] + gf * b);
    }
    L.geom.attributes.color.needsUpdate = true;
  }
}

