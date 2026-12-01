// Dev test for main.ts's symmetry layer and full phase-1 table:
//  1. cubie-level conj() agrees with conjugating at facelet level (move every sticker, rename colours), all 16 syms;
//  2. SYM_INV undoes each symmetry;  3. the class count;  4. p1dist is symmetric, consistent between neighbours
//  (|h(x) - h(x m)| <= 1), never above a random walk's length from G1, and at least max(twist x slice, flip x slice);
//  5. the mean of p1dist over random phase-1 states.
globalThis.RUBIKS_LAB = true;
const t0 = performance.now();
const { lab } = await import('../main.ts');
console.log('main.ts tables built in', (performance.now() - t0).toFixed(0), 'ms; classes', lab.N_FSC, '; P1_DEPTH', lab.P1_DEPTH);
const L = lab;
let bad = 0;
const fail = (m) => { bad++; if (bad < 10) console.log('FAIL', m); };

let rng = 99;
const rand = (n) => { rng = (Math.imul(rng, 1103515245) + 12345) >>> 0; return (rng >>> 4) % n; };
const solved = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: Array(8).fill(0), ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: Array(12).fill(0) });
const randomCube = (n) => { const ms = []; for (let i = 0; i < n; i++) ms.push(rand(18)); return L.applyMoves(solved(), ms); };
const eq = (a, b) => ['cp', 'co', 'ep', 'eo'].every((k) => a[k].every((v, i) => v === b[k][i]));

for (let t = 0; t < 300; t++) {
  const c = randomCube(30);
  for (let s = 0; s < 16; s++) {
    const viaFacelets = L.fromColours(L.rotateColours(L.toColours(c), L.SYM16[s]));
    const viaCubies = L.conj(c, L.SYMS[s]);
    if (viaFacelets === null || !eq(viaFacelets, viaCubies)) fail(`conj mismatch sym ${s}`);
    if (!eq(L.conj(viaCubies, L.SYMS[L.SYM_INV[s]]), c)) fail(`inverse sym ${s}`);
  }
}
for (let s = 0; s < 16; s++) {
  const f = L.SYMS[s].eF;
  if (f.slice(0, 8).some((x) => x !== 0) || new Set(f.slice(8)).size !== 1) fail(`edge flips of sym ${s} not uniform: ${f}`);
}
if (L.N_FSC !== 64430) fail(`class count ${L.N_FSC}, expected 64430`);

// Projections for the dominance check.
const TS = L.bfs(L.N_TWIST, L.N_SLICE, L.twistMove, 18, L.sliceMove, 18, L.ALL18, 0, L.SLICE_G1);
const FS = L.bfs(L.N_FLIP, L.N_SLICE, L.flipMove, 18, L.sliceMove, 18, L.ALL18, 0, L.SLICE_G1);
const hist = new Array(16).fill(0);
let sum = 0;
const N = 200000;
for (let t = 0; t < N; t++) {
  const tw = rand(L.N_TWIST), fl = rand(L.N_FLIP), s = rand(L.N_SLICE);
  const h = L.p1dist(tw, fl, s);
  hist[h]++; sum += h;
  if (h < Math.max(TS[tw * L.N_SLICE + s], FS[fl * L.N_SLICE + s])) fail(`h ${h} below projections`);
  for (let m = 0; m < 18; m++) {
    const h2 = L.p1dist(L.twistMove[tw * 18 + m], L.flipMove[fl * 18 + m], L.sliceMove[s * 18 + m]);
    if (Math.abs(h2 - h) > 1) fail(`neighbour jump ${h} -> ${h2}`);
  }
  if (t < 3000) {
    // symmetry invariance on a concrete cube with these coordinates
    const c = solved(); L.setTwist(tw, c.co); L.setFlip(fl, c.eo); L.setSliceSorted(s * 24, c.ep);
    for (let k = 0; k < 12; k++) if (c.ep[k] === 0) c.ep[k] = -1;
    let next = 0; for (let k = 0; k < 12; k++) if (c.ep[k] === -1) c.ep[k] = next++;
    for (let sy = 0; sy < 16; sy++) {
      const d = L.conj(c, L.SYMS[sy]);
      const h3 = L.p1dist(L.getTwist(d.co), L.getFlip(d.eo), (L.getSliceSorted(d.ep) / 24) | 0);
      if (h3 !== h) fail(`symmetry ${sy} changes h ${h} -> ${h3}`);
    }
  }
}
for (let t = 0; t < 20000; t++) {
  const k = 1 + rand(12), c = randomCube(k);
  const h = L.p1dist(L.getTwist(c.co), L.getFlip(c.eo), (L.getSliceSorted(c.ep) / 24) | 0);
  if (h > k) fail(`h ${h} above walk length ${k}`);
}
// Axis frames: a move m on a cube is move AXM[a*18+m] on the cube turned by ROTATIONS[a+1].
for (let t = 0; t < 2000; t++) {
  const c = randomCube(20), m = rand(18);
  for (let a = 0; a < 2; a++) {
    const Q = L.ROTATIONS[a + 1];
    const turnedThenMoved = L.applyMoves(L.fromColours(L.rotateColours(L.toColours(c), Q)), [L.AXM[a * 18 + m]]);
    const movedThenTurned = L.fromColours(L.rotateColours(L.toColours(L.applyMoves(c, [m])), Q));
    if (!eq(turnedThenMoved, movedThenTurned)) fail(`axis ${a} move map for move ${m}`);
  }
}
console.log('random phase-1 states: mean p1dist', (sum / N).toFixed(3), 'histogram', hist.slice(0, 13).join(' '));
console.log(bad === 0 ? 'symmetry and phase-1 table OK' : `${bad} failures`);
process.exit(bad === 0 ? 0 : 1);
