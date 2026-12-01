// Rubik's Cube solver for make.fun's rubiks-cube-solver-01 (round 1: model + first-solution two-phase).
// Reads /input/<id>/cube.txt (54 facelets, faces U R F D L B), writes /output/<id>/solution.txt.
// Deterministic: every search is bounded by node counts, never by the clock.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// ---------------------------------------------------------------------------------------------------------------
// 1. Sticker geometry. Axes: x points to R, y to U, z to F. Sticker i = 9*face + 3*row + col, each face read
//    row by row as seen from outside (U with F at the bottom, D with F at the top, the side faces with U up).
// ---------------------------------------------------------------------------------------------------------------
type V3 = number[];
const FACE_CHARS = 'URFDLB';
const NORMAL: V3[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

function stickerPos(f: number, r: number, c: number): V3 {
  if (f === 0) return [c - 1, 1, r - 1];
  if (f === 1) return [1, 1 - r, 1 - c];
  if (f === 2) return [c - 1, 1 - r, 1];
  if (f === 3) return [c - 1, -1, 1 - r];
  if (f === 4) return [-1, 1 - r, c - 1];
  return [1 - c, 1 - r, -1];
}
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const same = (a: V3, b: V3) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

const SPOS: V3[] = [];
const SNRM: V3[] = [];
for (let f = 0; f < 6; f++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { SPOS.push(stickerPos(f, r, c)); SNRM.push(NORMAL[f]); }
function stickerAt(p: V3, n: V3): number {
  for (let i = 0; i < 54; i++) if (same(SPOS[i], p) && same(SNRM[i], n)) return i;
  throw new Error('no sticker');
}
// A clockwise quarter turn seen from outside is a -90 degree rotation about the face's outward normal n:
// p -> -(n x p) + n (n . p).
function quarter(n: V3, p: V3): V3 {
  const c = cross(n, p), d = dot(n, p);
  return [-c[0] + n[0] * d, -c[1] + n[1] * d, -c[2] + n[2] * d];
}
// STICKER_TURN[f][i]: where sticker i goes under a clockwise quarter turn of face f.
const STICKER_TURN: number[][] = [];
for (let f = 0; f < 6; f++) {
  const t: number[] = [];
  for (let i = 0; i < 54; i++) t.push(dot(SPOS[i], NORMAL[f]) === 1 ? stickerAt(quarter(NORMAL[f], SPOS[i]), quarter(NORMAL[f], SNRM[i])) : i);
  STICKER_TURN.push(t);
}

// Cubie slots in Kociemba's order: corners URF UFL ULB UBR DFR DLF DBL DRB, edges UR UF UL UB DR DF DL DB FR FL BL BR.
const CORNER_AT: V3[] = [[1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1], [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1]];
const EDGE_AT: V3[] = [[1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1], [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1], [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1]];
// A corner's stickers start at its U or D sticker and go clockwise seen from outside; an edge's start at its U/D
// sticker, or its F/B sticker for the four middle-layer edges. These orders fix what orientation 0 means.
const CORNER_STK: number[][] = CORNER_AT.map((p) => {
  const s = [...Array(54).keys()].filter((i) => same(SPOS[i], p));
  const s0 = s.find((i) => SNRM[i][1] !== 0)!;
  const rest = s.filter((i) => i !== s0);
  const s1 = rest.find((i) => dot(cross(SNRM[s0], SNRM[i]), p) < 0)!;
  return [s0, s1, rest.find((i) => i !== s1)!];
});
const EDGE_STK: number[][] = EDGE_AT.map((p) => {
  const s = [...Array(54).keys()].filter((i) => same(SPOS[i], p));
  const s0 = s.find((i) => SNRM[i][1] !== 0) ?? s.find((i) => SNRM[i][2] !== 0)!;
  return [s0, s.find((i) => i !== s0)!];
});
// The face colours of each cubie, in sticker order, read off the solved cube (sticker i has colour i / 9).
const CORNER_COL = CORNER_STK.map((s) => s.map((i) => (i / 9) | 0));
const EDGE_COL = EDGE_STK.map((s) => s.map((i) => (i / 9) | 0));

// ---------------------------------------------------------------------------------------------------------------
// 2. Cubie cube. cp[i] is the corner in slot i, co[i] its twist (0-2); ep/eo the same for edges.
//    a * b applies b after a: (a*b).cp[i] = a.cp[b.cp[i]], (a*b).co[i] = a.co[b.cp[i]] + b.co[i].
// ---------------------------------------------------------------------------------------------------------------
interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[]; }
const solvedCubie = (): Cubie => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
function mul(a: Cubie, b: Cubie): Cubie {
  const r = solvedCubie();
  for (let i = 0; i < 8; i++) { r.cp[i] = a.cp[b.cp[i]]; r.co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[i] = a.ep[b.ep[i]]; r.eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return r;
}
function inverse(a: Cubie): Cubie {
  const r = solvedCubie();
  for (let i = 0; i < 8; i++) { r.cp[a.cp[i]] = i; r.co[a.cp[i]] = (3 - a.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { r.ep[a.ep[i]] = i; r.eo[a.ep[i]] = a.eo[i]; }
  return r;
}
const isSolved = (a: Cubie) => a.cp.every((v, i) => v === i) && a.co.every((v) => v === 0) && a.ep.every((v, i) => v === i) && a.eo.every((v) => v === 0);

/** Facelet colours (0-5 per sticker) to a cubie cube, or null if they name no reachable-looking cube. */
function fromColours(s: number[]): Cubie | null {
  const c = solvedCubie();
  const seenC = new Set<number>(), seenE = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let o = 0;
    while (o < 3 && s[CORNER_STK[i][o]] !== 0 && s[CORNER_STK[i][o]] !== 3) o++;
    if (o === 3) return null;
    const a = s[CORNER_STK[i][o]], b = s[CORNER_STK[i][(o + 1) % 3]], d = s[CORNER_STK[i][(o + 2) % 3]];
    const j = CORNER_COL.findIndex((cc) => cc[0] === a && cc[1] === b && cc[2] === d);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); c.cp[i] = j; c.co[i] = o;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_STK[i][0]], b = s[EDGE_STK[i][1]];
    let j = EDGE_COL.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
    if (j < 0) { j = EDGE_COL.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); c.ep[i] = j; c.eo[i] = o;
  }
  return c;
}
function toColours(c: Cubie): number[] {
  const s: number[] = new Array(54);
  for (let f = 0; f < 6; f++) s[9 * f + 4] = f;
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) s[CORNER_STK[i][(n + c.co[i]) % 3]] = CORNER_COL[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) s[EDGE_STK[i][(n + c.eo[i]) % 2]] = EDGE_COL[c.ep[i]][n];
  return s;
}

// The 18 moves m = 3*face + power (power 0 clockwise, 1 half, 2 counter-clockwise), each read off the geometry:
// turn the solved cube's stickers and read the cubies back.
const BASIC: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  const solved = [...Array(54).keys()].map((i) => (i / 9) | 0);
  const turned: number[] = new Array(54);
  for (let i = 0; i < 54; i++) turned[STICKER_TURN[f][i]] = solved[i];
  BASIC.push(fromColours(turned)!);
}
const MOVE: Cubie[] = [];
for (let f = 0; f < 6; f++) { let m = BASIC[f]; for (let p = 0; p < 3; p++) { MOVE.push(m); m = mul(m, BASIC[f]); } }
const moveName = (m: number) => FACE_CHARS[(m / 3) | 0] + ['', '2', "'"][m % 3];
const applyMoves = (c: Cubie, ms: number[]) => ms.reduce((a, m) => mul(a, MOVE[m]), c);

// ---------------------------------------------------------------------------------------------------------------
// 3. Coordinates.
// ---------------------------------------------------------------------------------------------------------------
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_SSORT = 11880, N_PERM8 = 40320, N_SPERM = 24;
const BINOM: number[][] = [];
for (let n = 0; n < 13; n++) { BINOM.push([]); for (let k = 0; k < 5; k++) BINOM[n].push(k === 0 ? 1 : n === 0 ? 0 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]); }
const binom = (n: number, k: number) => BINOM[n][k];

const getTwist = (co: number[]) => { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; };
function setTwist(t: number, co: number[]) { let s = 0; for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; } co[7] = (3 - (s % 3)) % 3; }
const getFlip = (eo: number[]) => { let t = 0; for (let i = 0; i < 11; i++) t = t * 2 + eo[i]; return t; };
function setFlip(t: number, eo: number[]) { let s = 0; for (let i = 10; i >= 0; i--) { eo[i] = t & 1; s += eo[i]; t >>= 1; } eo[11] = s & 1; }

/** Lehmer rank of a[off..off+n-1], a permutation of base..base+n-1. */
function permRank(a: number[], off: number, n: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) { let less = 0; for (let j = i + 1; j < n; j++) if (a[off + j] < a[off + i]) less++; r = r * (n - i) + less; }
  return r;
}
function permUnrank(r: number, n: number, out: number[], off: number, base: number) {
  const d: number[] = new Array(n);
  for (let i = n - 1; i >= 0; i--) { d[i] = r % (n - i); r = Math.floor(r / (n - i)); }
  const avail: number[] = []; for (let i = 0; i < n; i++) avail.push(base + i);
  for (let i = 0; i < n; i++) out[off + i] = avail.splice(d[i], 1)[0];
}
/** Positions of the middle-layer edges (8-11) and their order: comb (colex rank of the 4 slots) * 24 + order. */
function getSliceSorted(ep: number[]): number {
  let comb = 0, k = 0; const order: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { k++; comb += binom(i, k); order.push(ep[i]); }
  return comb * 24 + permRank(order, 0, 4);
}
function setSliceSorted(x: number, ep: number[]) {
  let comb = (x / 24) | 0; const order: number[] = []; permUnrank(x % 24, 4, order, 0, 8);
  ep.fill(0);
  const slots: number[] = [];
  for (let k = 4; k >= 1; k--) { let p = k - 1; while (binom(p + 1, k) <= comb) p++; slots.push(p); comb -= binom(p, k); }
  slots.reverse();
  for (let k = 0; k < 4; k++) ep[slots[k]] = order[k];
}
const SLICE_SOLVED = getSliceSorted([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]); // 494 * 24 + 0

// ---------------------------------------------------------------------------------------------------------------
// 4. Move tables.
// ---------------------------------------------------------------------------------------------------------------
const P2_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2: the moves that keep G1
const IS_P2 = new Uint8Array(18); for (const m of P2_MOVES) IS_P2[m] = 1;

const twistMove = new Uint16Array(N_TWIST * 18);
const flipMove = new Uint16Array(N_FLIP * 18);
const ssortMove = new Uint16Array(N_SSORT * 18);
const cpermMove = new Uint16Array(N_PERM8 * 18);
const epermMove = new Uint16Array(N_PERM8 * 10);
const spermMove = new Uint8Array(N_SPERM * 10);
{
  const co = [0, 0, 0, 0, 0, 0, 0, 0], co2 = co.slice();
  for (let t = 0; t < N_TWIST; t++) {
    setTwist(t, co);
    for (let m = 0; m < 18; m++) { const M = MOVE[m]; for (let i = 0; i < 8; i++) co2[i] = (co[M.cp[i]] + M.co[i]) % 3; twistMove[t * 18 + m] = getTwist(co2); }
  }
  const eo = new Array(12).fill(0), eo2 = eo.slice();
  for (let t = 0; t < N_FLIP; t++) {
    setFlip(t, eo);
    for (let m = 0; m < 18; m++) { const M = MOVE[m]; for (let i = 0; i < 12; i++) eo2[i] = (eo[M.ep[i]] + M.eo[i]) % 2; flipMove[t * 18 + m] = getFlip(eo2); }
  }
  const ep = new Array(12).fill(0), ep2 = ep.slice();
  for (let t = 0; t < N_SSORT; t++) {
    setSliceSorted(t, ep);
    for (let m = 0; m < 18; m++) { const M = MOVE[m]; for (let i = 0; i < 12; i++) ep2[i] = ep[M.ep[i]]; ssortMove[t * 18 + m] = getSliceSorted(ep2); }
  }
  const cp = new Array(8).fill(0), cp2 = cp.slice();
  for (let t = 0; t < N_PERM8; t++) {
    permUnrank(t, 8, cp, 0, 0);
    for (let m = 0; m < 18; m++) { const M = MOVE[m]; for (let i = 0; i < 8; i++) cp2[i] = cp[M.cp[i]]; cpermMove[t * 18 + m] = permRank(cp2, 0, 8); }
  }
  const e = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], e2 = e.slice();
  for (let t = 0; t < N_PERM8; t++) {
    permUnrank(t, 8, e, 0, 0);
    for (let k = 0; k < 10; k++) { const M = MOVE[P2_MOVES[k]]; for (let i = 0; i < 12; i++) e2[i] = e[M.ep[i]]; epermMove[t * 10 + k] = permRank(e2, 0, 8); }
  }
  for (let t = 0; t < N_SPERM; t++) for (let k = 0; k < 10; k++) spermMove[t * 10 + k] = ssortMove[(SLICE_SOLVED + t) * 18 + P2_MOVES[k]] - SLICE_SOLVED;
}

// ---------------------------------------------------------------------------------------------------------------
// 5. Pruning tables: exact distances in a product of two coordinates, by breadth-first search.
// ---------------------------------------------------------------------------------------------------------------
function bfs(nA: number, nB: number, moveA: ArrayLike<number>, strideA: number, moveB: ArrayLike<number>, strideB: number, moves: number[], startA: number, startB: number, mapB?: (b: number) => number): Uint8Array {
  const n = nA * nB, t = new Uint8Array(n).fill(255);
  t[startA * nB + startB] = 0;
  let filled = 1;
  for (let d = 0; filled < n; d++) {
    let grew = 0;
    for (let i = 0; i < n; i++) {
      if (t[i] !== d) continue;
      const a = (i / nB) | 0, b = i - a * nB;
      for (let k = 0; k < moves.length; k++) {
        const j = moveA[a * strideA + moves[k]] * nB + moveB[b * strideB + moves[k]];
        if (t[j] === 255) { t[j] = d + 1; filled++; grew++; }
      }
    }
    if (grew === 0) break;
  }
  return t;
}
const ALL18 = [...Array(18).keys()];
// Phase 1 uses the slice combination alone (the sorted coordinate divided by 24).
const sliceMove = new Uint16Array(N_SLICE * 18);
for (let s = 0; s < N_SLICE; s++) for (let m = 0; m < 18; m++) sliceMove[s * 18 + m] = (ssortMove[s * 24 * 18 + m] / 24) | 0;
const SLICE_G1 = (SLICE_SOLVED / 24) | 0;
const cpermMove2 = new Uint16Array(N_PERM8 * 10);
for (let c = 0; c < N_PERM8; c++) for (let k = 0; k < 10; k++) cpermMove2[c * 10 + k] = cpermMove[c * 18 + P2_MOVES[k]];
const K10 = [...Array(10).keys()];
const pruneCS = bfs(N_PERM8, N_SPERM, cpermMove2, 10, spermMove, 10, K10, 0, 0);
const pruneES = bfs(N_PERM8, N_SPERM, epermMove, 10, spermMove, 10, K10, 0, 0);

// ---------------------------------------------------------------------------------------------------------------
// 5b. The 16 symmetries that keep the U-D axis (quarter turns about it, the U-D swap, mirrors), read off the
//     geometry like the moves, and with them the full phase-1 distance table: (flip, slice) up to symmetry x twist.
// ---------------------------------------------------------------------------------------------------------------
const rot = (Q: V3[], v: V3): V3 => [dot(Q[0], v), dot(Q[1], v), dot(Q[2], v)];
const faceOf = (n: V3) => NORMAL.findIndex((x) => same(x, n));
const matMul = (A: V3[], B: V3[]): V3[] => A.map((row) => [0, 1, 2].map((j) => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
const SYM16: V3[][] = [];
{
  const Y: V3[] = [[0, 0, 1], [0, 1, 0], [-1, 0, 0]], X2: V3[] = [[1, 0, 0], [0, -1, 0], [0, 0, -1]], MX: V3[] = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let a: V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let i = 0; i < 4; i++, a = matMul(a, Y)) {
    for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) { let q = a; if (b) q = matMul(q, X2); if (c) q = matMul(q, MX); SYM16.push(q); }
  }
}
// A symmetry at cubie level: slot i goes to slot cPos[i] (ePos[i]); a corner's sticker k lands on sticker cA[i] + k
// of its new slot (cA[i] - k for a mirror), an edge's reference sticker on sticker eF[i].
interface Sym { cPos: number[]; cA: number[]; refl: boolean; ePos: number[]; eF: number[]; }
function symOf(Q: V3[]): Sym {
  const refl = dot(Q[0], cross(Q[1], Q[2])) < 0;
  const img = (i: number) => stickerAt(rot(Q, SPOS[i]), rot(Q, SNRM[i]));
  const cPos: number[] = [], cA: number[] = [], ePos: number[] = [], eF: number[] = [];
  for (let i = 0; i < 8; i++) {
    const j = CORNER_AT.findIndex((p) => same(p, rot(Q, CORNER_AT[i])));
    const a = CORNER_STK[j].indexOf(img(CORNER_STK[i][0]));
    for (let k = 1; k < 3; k++) if (CORNER_STK[j].indexOf(img(CORNER_STK[i][k])) !== (refl ? a + 3 - k : a + k) % 3) throw new Error('corner symmetry');
    cPos.push(j); cA.push(a);
  }
  for (let i = 0; i < 12; i++) {
    const j = EDGE_AT.findIndex((p) => same(p, rot(Q, EDGE_AT[i])));
    ePos.push(j); eF.push(EDGE_STK[j].indexOf(img(EDGE_STK[i][0])));
  }
  return { cPos, cA, refl, ePos, eF };
}
const SYMS = SYM16.map(symOf);
const SYM_INV = SYM16.map((Q) => SYM16.findIndex((P) => matMul(P, Q).every((row, i) => same(row, [0, 1, 2].map((j) => (i === j ? 1 : 0))))));
/** The cube seen through a symmetry: every sticker moved by it, the colours renamed so the centres stay put. */
function conj(c: Cubie, s: Sym): Cubie {
  const r = solvedCubie();
  for (let i = 0; i < 8; i++) { const j = s.cPos[i], x = c.cp[i]; r.cp[j] = s.cPos[x]; r.co[j] = ((s.refl ? s.cA[i] - c.co[i] : s.cA[i] + c.co[i]) - s.cA[x] + 6) % 3; }
  for (let i = 0; i < 12; i++) { const j = s.ePos[i], x = c.ep[i]; r.ep[j] = s.ePos[x]; r.eo[j] = c.eo[i] ^ s.eF[i] ^ s.eF[x]; }
  return r;
}
// The twist seen through each symmetry (these 16 keep U/D stickers on U/D, so the twist maps on its own).
const twistConj = new Uint16Array(N_TWIST * 16);
{
  const c = solvedCubie();
  for (let t = 0; t < N_TWIST; t++) { setTwist(t, c.co); for (let s = 0; s < 16; s++) twistConj[t * 16 + s] = getTwist(conj(c, SYMS[s]).co); }
}
// Classes of fs = slice * 2048 + flip under the symmetries: fsClassSym[fs] = class << 4 | sym, where the sym takes
// fs to its class's representative (the smallest fs of the class); fsStab[class] is the representative's stabiliser.
const N_FS = N_SLICE * N_FLIP;
const fsClassSym = new Uint32Array(N_FS).fill(0xffffffff);
const fsRep: number[] = [], fsStab: number[] = [];
{
  const ep = new Array(12).fill(0), eo = new Array(12).fill(0), mark = new Array(12).fill(0), eo2 = new Array(12).fill(0);
  for (let x = 0; x < N_FS; x++) {
    if (fsClassSym[x] !== 0xffffffff) continue;
    const cls = fsRep.length, slice = (x / N_FLIP) | 0;
    fsRep.push(x);
    setSliceSorted(slice * 24, ep); setFlip(x - slice * N_FLIP, eo);
    let stab = 0;
    for (let s = 0; s < 16; s++) {
      const S = SYMS[s];
      for (let i = 0; i < 12; i++) { const j = S.ePos[i], e = ep[i]; mark[j] = e >= 8 ? 1 : 0; eo2[j] = eo[i] ^ S.eF[i] ^ S.eF[e]; }
      let comb = 0, k = 0;
      for (let i = 0; i < 12; i++) if (mark[i]) { k++; comb += BINOM[i][k]; }
      const y = comb * N_FLIP + getFlip(eo2);
      if (y === x) stab |= 1 << s;
      if (fsClassSym[y] === 0xffffffff) fsClassSym[y] = (cls << 4) | SYM_INV[s];
    }
    fsStab.push(stab);
  }
}
const N_FSC = fsRep.length;
const fsClassMove = new Uint32Array(N_FSC * 18);
for (let c = 0; c < N_FSC; c++) {
  const x = fsRep[c], slice = (x / N_FLIP) | 0, flip = x - slice * N_FLIP;
  for (let m = 0; m < 18; m++) fsClassMove[c * 18 + m] = fsClassSym[sliceMove[slice * 18 + m] * N_FLIP + flipMove[flip * 18 + m]];
}
// Phase-1 distances, 4 bits an entry, index class * 2187 + twist seen through the class's symmetry. A forward
// breadth-first search fills the exact distance up to P1_DEPTH; every other entry keeps P1_DEPTH + 1, a lower bound.
const P1_DEPTH = 9;
const N_P1 = N_FSC * N_TWIST;
const P1_UNSET = P1_DEPTH + 1;
const p1 = new Uint8Array((N_P1 + 1) >> 1).fill(P1_UNSET * 17);
const fsStabT = Uint16Array.from(fsStab);
const p1Next = new Uint32Array(1 << 20), p1Count = new Int32Array(1);
/** Gives every unset neighbour of entry (class c, twist tw) distance d + 1, with its symmetric twins in its row. */
function p1Expand(c: number, tw: number, d: number, keep: boolean) {
  for (let m = 0; m < 18; m++) {
    const cs = fsClassMove[c * 18 + m], c2 = cs >>> 4;
    const tw2 = twistConj[twistMove[tw * 18 + m] * 16 + (cs & 15)];
    const base = c2 * N_TWIST, j = base + tw2, sh = (j & 1) << 2;
    if (((p1[j >> 1] >> sh) & 15) !== P1_UNSET) continue;
    const st = fsStabT[c2];
    if (st === 1) {
      p1[j >> 1] ^= (P1_UNSET ^ (d + 1)) << sh;
      if (keep) p1Next[p1Count[0]++] = j;
      continue;
    }
    for (let u = 0; u < 16; u++) {
      if (((st >> u) & 1) === 0) continue;
      const k = base + twistConj[tw2 * 16 + u], s2 = (k & 1) << 2;
      if (((p1[k >> 1] >> s2) & 15) !== P1_UNSET) continue;
      p1[k >> 1] ^= (P1_UNSET ^ (d + 1)) << s2;
      if (keep) p1Next[p1Count[0]++] = k;
    }
  }
}
{
  // Levels below SCAN_FROM expand a sorted frontier list; later ones scan the table in index order, so the entries
  // of one class are expanded together and each move's targets fall in one class row that stays in cache.
  const SCAN_FROM = 7, UNSET2 = P1_UNSET * 17;
  const start = (fsClassSym[SLICE_G1 * N_FLIP] >>> 4) * N_TWIST;
  p1[start >> 1] ^= P1_UNSET << ((start & 1) << 2);
  let cur = Uint32Array.of(start);
  for (let d = 0; d < P1_DEPTH; d++) {
    const keep = d + 1 < SCAN_FROM;
    p1Count[0] = 0;
    if (d < SCAN_FROM) {
      cur.sort();
      for (let k = 0; k < cur.length; k++) { const c = (cur[k] / N_TWIST) | 0; p1Expand(c, cur[k] - c * N_TWIST, d, keep); }
      cur = p1Next.slice(0, p1Count[0]);
    } else {
      for (let b = 0, n = p1.length; b < n; b++) {
        const v = p1[b];
        if (v === UNSET2) continue;
        if ((v & 15) === d) { const i = b << 1, c = (i / N_TWIST) | 0; p1Expand(c, i - c * N_TWIST, d, false); }
        if ((v >> 4) === d) { const i = (b << 1) | 1, c = (i / N_TWIST) | 0; p1Expand(c, i - c * N_TWIST, d, false); }
      }
    }
  }
}
/** Phase-1 distance (exact up to P1_DEPTH, else P1_DEPTH + 1) of twist tw, flip fl, slice combination s. */
function p1dist(tw: number, fl: number, s: number): number {
  const cs = fsClassSym[s * N_FLIP + fl], j = (cs >>> 4) * N_TWIST + twistConj[tw * 16 + (cs & 15)];
  return (p1[j >> 1] >> ((j & 1) << 2)) & 15;
}

// ---------------------------------------------------------------------------------------------------------------
// 6. Views. The cube is searched from three axes (whole-cube rotations bringing R or F to the top) and as its
//    inverse: six views, each a cube in the standard frame whose solutions map back to the original's.
// ---------------------------------------------------------------------------------------------------------------
const ROTATIONS: V3[][] = [
  [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  [[0, -1, 0], [1, 0, 0], [0, 0, 1]], // R comes to U
  [[1, 0, 0], [0, 0, 1], [0, -1, 0]], // F comes to U
];
// FACE_BACK[r][f]: the original face sitting at face f once the cube is turned by rotation r.
const FACE_BACK = ROTATIONS.map((Q) => { const b: number[] = new Array(6); for (let f = 0; f < 6; f++) b[faceOf(rot(Q, NORMAL[f]))] = f; return b; });
function rotateColours(s: number[], Q: V3[]): number[] {
  const out: number[] = new Array(54);
  for (let i = 0; i < 54; i++) out[stickerAt(rot(Q, SPOS[i]), rot(Q, SNRM[i]))] = faceOf(rot(Q, NORMAL[s[i]]));
  return out;
}

// The other two axes of a view: its cube turned by ROTATIONS[1] (axis A) and ROTATIONS[2] (axis B). A move m of
// the view is move AXM[m] in axis A's frame and AXM[18 + m] in axis B's; each axis's phase-1 distance bounds the
// distance to solved, so a search in one axis prunes with the other two.
const AXM = new Int8Array(36);
for (let a = 0; a < 2; a++) for (let m = 0; m < 18; m++) AXM[a * 18 + m] = faceOf(rot(ROTATIONS[a + 1], NORMAL[(m / 3) | 0])) * 3 + (m % 3);

interface View { rot: number; inv: boolean; tw: number; fl: number; sl: number; cp: number; ep: number[]; h1: number; ax: number[]; }
function makeView(colours: number[], r: number, inv: boolean): View {
  let c = fromColours(rotateColours(colours, ROTATIONS[r]))!;
  if (inv) c = inverse(c);
  const tw = getTwist(c.co), fl = getFlip(c.eo), sl = getSliceSorted(c.ep), s = (sl / 24) | 0;
  const ax: number[] = [];
  for (let a = 1; a < 3; a++) {
    const d = fromColours(rotateColours(toColours(c), ROTATIONS[a]))!;
    ax.push(getTwist(d.co), getFlip(d.eo), (getSliceSorted(d.ep) / 24) | 0);
  }
  return { rot: r, inv, tw, fl, sl, cp: permRank(c.cp, 0, 8), ep: c.ep.slice(), h1: p1dist(tw, fl, s), ax };
}
/** A view's solution as moves of the original cube: undo the inverse (reverse, invert), then rename the faces. */
function toOriginal(v: View, seq: number[]): number[] {
  const s = v.inv ? seq.slice().reverse().map((m) => m - 2 * (m % 3) + 2) : seq;
  return s.map((m) => FACE_BACK[v.rot][(m / 3) | 0] * 3 + (m % 3));
}

// ---------------------------------------------------------------------------------------------------------------
// 7. Two-phase search over the six views, improving the best solution until the target or the node budget.
//    Phase 1 runs IDA* to G1 at one exact depth d1 per view, d1 rising; each phase-1 solution gets a phase-2
//    IDA* bounded by best - 1 - d1, so every solution found is shorter than the one before.
// ---------------------------------------------------------------------------------------------------------------
const MAXD = 40;
const path = new Int8Array(MAXD);
const cpAt = new Int32Array(MAXD + 1); // corner permutation after k phase-1 moves, filled lazily
const epAt = new Int8Array((MAXD + 1) * 12); // edge permutation after k phase-1 moves, filled lazily
let cpValid = 0, epValid = 0;
const MOVE_EP = new Int8Array(18 * 12);
for (let m = 0; m < 18; m++) for (let i = 0; i < 12; i++) MOVE_EP[m * 12 + i] = MOVE[m].ep[i];

let nodes = 0, budget = 0, aborted = false, target = 0;
let statP1 = 0, statCS = 0, statP2 = 0, statD1 = 0;
let best = 99, bestMoves: number[] | null = null;
let view: View;
const P2_CAP = 12;
const trace: string[] = [];

function rank8(a: Int8Array, off: number): number {
  let r = 0;
  for (let i = 0; i < 7; i++) { const x = a[off + i]; let less = 0; for (let j = i + 1; j < 8; j++) if (a[off + j] < x) less++; r = r * (8 - i) + less; }
  return r;
}

function phase2(cp: number, ep: number, sp: number, togo: number, g: number, lastFace: number): boolean {
  if (togo === 0) return cp === 0 && ep === 0 && sp === 0;
  for (let k = 0; k < 10; k++) {
    const m = P2_MOVES[k], f = (m / 3) | 0;
    if (f === lastFace || f === lastFace - 3) continue;
    const cp2 = cpermMove2[cp * 10 + k], ep2 = epermMove[ep * 10 + k], sp2 = spermMove[sp * 10 + k];
    nodes++;
    if (pruneCS[cp2 * 24 + sp2] >= togo || pruneES[ep2 * 24 + sp2] >= togo) continue;
    path[g] = m;
    if (phase2(cp2, ep2, sp2, togo - 1, g + 1, f)) return true;
  }
  return false;
}

/** A phase-1 solution of length d1 is on the path: look for a phase 2 that beats the best. True stops the search. */
function tryPhase2(d1: number, sl: number): boolean {
  const maxD2 = Math.min(best - 1 - d1, P2_CAP);
  if (maxD2 < 0) return false;
  for (let k = cpValid; k < d1; k++) cpAt[k + 1] = cpermMove[cpAt[k] * 18 + path[k]];
  cpValid = d1;
  const cp = cpAt[d1], sp = sl - SLICE_SOLVED;
  const hc = pruneCS[cp * 24 + sp];
  statP1++;
  if (hc > maxD2) return false;
  statCS++;
  for (let k = epValid; k < d1; k++) {
    const a = k * 12, b = a + 12, mo = path[k] * 12;
    for (let i = 0; i < 12; i++) epAt[b + i] = epAt[a + MOVE_EP[mo + i]];
  }
  epValid = d1;
  const ep = rank8(epAt, d1 * 12);
  const he = pruneES[ep * 24 + sp];
  if (he > maxD2) return false;
  statP2++;
  const lastFace = d1 > 0 ? (path[d1 - 1] / 3) | 0 : -1;
  for (let d2 = Math.max(hc, he); d2 <= maxD2; d2++) {
    if (phase2(cp, ep, sp, d2, d1, lastFace)) {
      best = d1 + d2;
      bestMoves = toOriginal(view, Array.from(path.subarray(0, best)));
      trace.push(`${best}@${nodes}`);
      return best <= target;
    }
  }
  return false;
}

/** Phase-1 IDA* node: own axis (tw, fl, sl sorted), axes A and B (twist, flip, slice combination each). */
function phase1(tw: number, fl: number, sl: number, ta: number, fa: number, sa: number, tb: number, fb: number, sb: number, togo: number, g: number, lastFace: number): boolean {
  if (togo === 0) return tryPhase2(g, sl);
  const allow = best - 2 - g; // moves left after the next one, for a total under the best
  for (let f = 0; f < 6; f++) {
    if (f === lastFace || f === lastFace - 3) continue;
    for (let p = 0; p < 3; p++) {
      const m = f * 3 + p;
      if (++nodes > budget && bestMoves !== null) { aborted = true; return true; }
      if (togo === 1 && IS_P2[m]) continue; // a phase-1 solution never ends on a G1 move (found one depth earlier)
      const tw2 = twistMove[tw * 18 + m], fl2 = flipMove[fl * 18 + m], sl2 = ssortMove[sl * 18 + m];
      let cs = fsClassSym[((sl2 / 24) | 0) * N_FLIP + fl2], j = (cs >>> 4) * N_TWIST + twistConj[tw2 * 16 + (cs & 15)];
      if (((p1[j >> 1] >> ((j & 1) << 2)) & 15) >= togo) continue;
      const ma = AXM[m], mb = AXM[18 + m];
      const ta2 = twistMove[ta * 18 + ma], fa2 = flipMove[fa * 18 + ma], sa2 = sliceMove[sa * 18 + ma];
      const tb2 = twistMove[tb * 18 + mb], fb2 = flipMove[fb * 18 + mb], sb2 = sliceMove[sb * 18 + mb];
      if (allow < P1_UNSET) {
        cs = fsClassSym[sa2 * N_FLIP + fa2]; j = (cs >>> 4) * N_TWIST + twistConj[ta2 * 16 + (cs & 15)];
        if (((p1[j >> 1] >> ((j & 1) << 2)) & 15) > allow) continue;
        cs = fsClassSym[sb2 * N_FLIP + fb2]; j = (cs >>> 4) * N_TWIST + twistConj[tb2 * 16 + (cs & 15)];
        if (((p1[j >> 1] >> ((j & 1) << 2)) & 15) > allow) continue;
      }
      path[g] = m;
      if (cpValid > g) cpValid = g;
      if (epValid > g) epValid = g;
      if (phase1(tw2, fl2, sl2, ta2, fa2, sa2, tb2, fb2, sb2, togo - 1, g + 1, f)) return true;
    }
  }
  return false;
}

function solve(colours: number[], nodeBudget: number, tgt: number): number[] {
  const views: View[] = [];
  for (let r = 0; r < 3; r++) for (const inv of [false, true]) views.push(makeView(colours, r, inv));
  best = 99; bestMoves = null; nodes = 0; budget = nodeBudget; aborted = false; target = tgt; trace.length = 0;
  statP1 = statCS = statP2 = 0;
  for (let d1 = 0; d1 < best && !aborted && best > target; d1++) {
    statD1 = d1;
    for (const v of views) {
      if (v.h1 > d1) continue;
      view = v; cpAt[0] = v.cp; for (let i = 0; i < 12; i++) epAt[i] = v.ep[i]; cpValid = 0; epValid = 0;
      if (phase1(v.tw, v.fl, v.sl, v.ax[0], v.ax[1], v.ax[2], v.ax[3], v.ax[4], v.ax[5], d1, 0, -1)) break;
    }
  }
  return bestMoves!;
}

// ---------------------------------------------------------------------------------------------------------------
// 8. Main: every instance in sorted order.
// ---------------------------------------------------------------------------------------------------------------
const NODE_BUDGET = Number(process.argv[2] ?? 30_000_000);
function main() {
  const ids = readdirSync(INPUT).filter((d) => /^i\d{3}$/.test(d)).sort();
  for (const id of ids) {
    const text = readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim();
    const colours = [...text].map((ch) => FACE_CHARS.indexOf(ch));
    const cube = colours.length === 54 && colours.every((x) => x >= 0) ? fromColours(colours) : null;
    let moves: number[] = [];
    if (cube !== null && !isSolved(cube)) {
      moves = solve(colours, NODE_BUDGET, 0);
      if (!isSolved(applyMoves(cube, moves))) throw new Error(id + ': solution does not solve the cube');
    }
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
    process.stderr.write(`${id} ${moves.length} moves, ${nodes} nodes, d1 ${statD1}, p1sol ${statP1} cs ${statCS} p2 ${statP2} [${trace.join(' ')}]\n`);
  }
}

// Dev scripts set globalThis.RUBIKS_LAB before importing this file to reach the internals without a run.
export const lab = { stats: () => ({ nodes, d1: statD1, trace: trace.slice() }), AXM, ROTATIONS, MOVE, mul, inverse, isSolved, applyMoves, fromColours, toColours, rotateColours, getTwist, getFlip, getSliceSorted, setTwist, setFlip, setSliceSorted, permRank, twistMove, flipMove, ssortMove, sliceMove, cpermMove, pruneCS, pruneES, bfs, solve, SYM16, SYMS, SYM_INV, conj, twistConj, fsClassSym, fsRep, fsStab, N_FSC, p1dist, P1_DEPTH, N_TWIST, N_FLIP, N_SLICE, SLICE_G1, ALL18 };
if (!(globalThis as { RUBIKS_LAB?: boolean }).RUBIKS_LAB) main();
