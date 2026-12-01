// Dev runner: solve practice cubes one at a time with a given node budget and print the improvement trace.
//   node dev/one.mjs <budget> i008 [i009 ...]
globalThis.RUBIKS_LAB = true;
import { readFileSync } from 'node:fs';
const KIT = '/home/hatch/workspace/makefun-rubiks/kit/rubiks-cube-solver-01-run-20261129-kit';
const t0 = performance.now();
const { lab } = await import('../main.ts');
console.log(`tables ${(performance.now() - t0).toFixed(0)} ms`);
const budget = Number(process.argv[2]);
const keys = Object.fromEntries(JSON.parse(readFileSync(`${KIT}/practice/reference/manifest.json`, 'utf8')).instances.map((i) => [i.id, i.key]));
for (const id of process.argv.slice(3)) {
  const s = readFileSync(`${KIT}/practice/input/${id}/cube.txt`, 'utf8').trim();
  const colours = [...s].map((ch) => 'URFDLB'.indexOf(ch));
  const t1 = performance.now();
  const moves = lab.solve(colours, budget, 0);
  const st = lab.stats();
  console.log(`${id} L ${keys[id].L}: ${moves.length} moves in ${((performance.now() - t1) / 1000).toFixed(2)} s, ${st.nodes} nodes, d1 ${st.d1}  [${st.trace.join(' ')}]`);
}
