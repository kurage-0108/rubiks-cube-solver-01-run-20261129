// Dev probe: how strong are candidate phase-1 heuristics? Prints each table's depth distribution and the mean of
// max-combinations over random phase-1 states (uniform twist, flip, slice).
globalThis.RUBIKS_LAB = true;
const { lab } = await import('../main.ts');
const { pruneTS, pruneFS, twistMove, flipMove, bfs, N_TWIST, N_FLIP, N_SLICE, SLICE_G1, ALL18 } = lab;

function dist(t, name) {
  const c = new Array(16).fill(0);
  for (const v of t) c[v === 255 ? 15 : v]++;
  let mean = 0; for (let d = 0; d < 15; d++) mean += d * c[d];
  console.log(name.padEnd(4), 'mean', (mean / t.length).toFixed(3), 'counts', c.slice(0, 13).join(' '));
}
dist(pruneTS, 'TS');
dist(pruneFS, 'FS');
let t0 = performance.now();
const pruneTF = bfs(N_TWIST, N_FLIP, twistMove, 18, flipMove, 18, ALL18, 0, 0);
console.log('TF built in', (performance.now() - t0).toFixed(0), 'ms');
dist(pruneTF, 'TF');

let rng = 7;
const rand = (n) => { rng = (Math.imul(rng, 1103515245) + 12345) >>> 0; return (rng >>> 4) % n; };
let a = 0, b = 0, n = 200000;
for (let i = 0; i < n; i++) {
  const tw = rand(N_TWIST), fl = rand(N_FLIP), s = rand(N_SLICE);
  const h2 = Math.max(pruneTS[tw * N_SLICE + s], pruneFS[fl * N_SLICE + s]);
  a += h2; b += Math.max(h2, pruneTF[tw * N_FLIP + fl]);
}
console.log('random phase-1 states: mean max(TS,FS)', (a / n).toFixed(3), ' mean max(TS,FS,TF)', (b / n).toFixed(3));
