// Dev harness: runs main.ts on the kit's practice set (or another input dir), scores the answers with the kit's
// sealed scorer, and prints per-cube lengths against par, the score and the wall time.
//   node dev/eval.mjs [--input <dir>] [--reference <dir>] [--twice]
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const KIT = '/home/hatch/workspace/makefun-rubiks/kit/rubiks-cube-solver-01-run-20261129-kit';
const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const input = opt('--input', join(KIT, 'practice/input'));
const reference = opt('--reference', join(KIT, 'practice/reference'));
const main = opt('--main', join(here, '..', 'main.ts'));

function run() {
  const out = mkdtempSync(join(tmpdir(), 'rubiks-out-'));
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [main, ...(opt('--budget') ? [opt('--budget')] : [])], { env: { ...process.env, MAKEFUN_INPUT_DIR: input, MAKEFUN_OUTPUT_DIR: out }, encoding: 'utf8', maxBuffer: 1 << 26 });
  const secs = Number(process.hrtime.bigint() - t0) / 1e9;
  if (r.status !== 0) { console.error(r.stderr); throw new Error('main.ts exited ' + r.status); }
  return { out, secs, log: r.stderr };
}

const a = run();
process.stdout.write(a.log);
const scores = mkdtempSync(join(tmpdir(), 'rubiks-scores-'));
execFileSync(process.execPath, [join(KIT, 'program/scorer/score.ts')], { env: { ...process.env, MAKEFUN_OUTPUT_DIR: a.out, MAKEFUN_REFERENCE_DIR: reference, MAKEFUN_SCORES_DIR: scores } });
const s = JSON.parse(readFileSync(join(scores, 'scores.json'), 'utf8'));
const checks = JSON.parse(readFileSync(join(scores, 'checks.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(reference, 'manifest.json'), 'utf8'));
let line = '';
for (const inst of manifest.instances) {
  const sol = readFileSync(join(a.out, inst.id, 'solution.txt'), 'utf8').trim();
  const n = sol === '' ? 0 : sol.split(/\s+/).length;
  const c = checks.find((x) => x.key === inst.id);
  line += `${inst.id}: ${n} (par ${inst.key.par}, L ${inst.key.L}) ${Math.round(c.earned)}${c.pass ? '' : ' FAIL'}\n`;
}
process.stdout.write(line);
console.log(`score ${s.score} passed ${s.passed} answered ${s.answered}  wall ${a.secs.toFixed(2)} s`);
if (args.includes('--twice')) {
  const b = run();
  const same = readdirSync(a.out).every((id) => readFileSync(join(a.out, id, 'solution.txt'), 'utf8') === readFileSync(join(b.out, id, 'solution.txt'), 'utf8'));
  console.log(`second run ${b.secs.toFixed(2)} s, outputs ${same ? 'identical' : 'DIFFER'}`);
}
