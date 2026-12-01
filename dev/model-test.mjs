// Dev test: checks the solver's cube model (main.ts, loaded with its I/O stubbed out) against the kit's own
// cube.mjs, the module the checker replays answers with. For random move sequences both must print the same
// facelet string, and every practice cube must parse to a cube whose facelets read back unchanged.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const KIT = '/home/hatch/workspace/makefun-rubiks/kit/rubiks-cube-solver-01-run-20261129-kit';
const kit = await import(pathToFileURL(join(KIT, 'program/scorer/checker/cube.mjs')).href);

// Load main.ts's model section only (everything before the coordinates), types stripped by Node itself.
const src = readFileSync(join(here, '..', 'main.ts'), 'utf8');
const body = stripTypeScriptTypes(src.slice(src.indexOf('type V3'), src.indexOf('// 3. Coordinates.')));
const model = new Function(body + '\nreturn { fromColours, toColours, mul, MOVE, applyMoves, isSolved, inverse, FACE_CHARS };')();

let rng = 12345;
const rand = (n) => { rng = (Math.imul(rng, 1103515245) + 12345) >>> 0; return (rng >>> 8) % n; };
const str = (c) => model.toColours(c).map((x) => 'URFDLB'[x]).join('');
let bad = 0;
for (let t = 0; t < 2000; t++) {
  const len = 1 + rand(25), ms = [];
  for (let i = 0; i < len; i++) ms.push(rand(18));
  const mine = str(model.applyMoves({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: Array(12).fill(0) }, ms));
  const theirs = new kit.Cube().apply(ms).toFacelets();
  if (mine !== theirs) { bad++; if (bad < 5) console.log('mismatch', ms, mine, theirs); }
  const back = model.fromColours([...theirs].map((ch) => 'URFDLB'.indexOf(ch)));
  if (back === null || str(back) !== theirs) { bad++; if (bad < 5) console.log('parse mismatch', ms); }
  const inv = model.mul(back, model.inverse(back));
  if (!model.isSolved(inv)) { bad++; if (bad < 5) console.log('inverse mismatch', ms); }
}
for (let k = 1; k <= 10; k++) {
  const id = 'i' + String(k).padStart(3, '0');
  const s = readFileSync(join(KIT, 'practice/input', id, 'cube.txt'), 'utf8').trim();
  const c = model.fromColours([...s].map((ch) => 'URFDLB'.indexOf(ch)));
  if (c === null || str(c) !== s) { bad++; console.log('practice parse mismatch', id); }
}
console.log(bad === 0 ? 'model OK: 2000 random sequences and 10 practice cubes agree with the kit' : `${bad} mismatches`);
process.exit(bad === 0 ? 0 : 1);
