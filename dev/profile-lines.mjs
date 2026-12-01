// Dev tool: summarise a V8 .cpuprofile by source line (self time), for main.ts's top-level table builders.
//   node --cpu-prof --cpu-prof-dir=/tmp/prof main.ts ... ; node dev/profile-lines.mjs /tmp/prof/<file>.cpuprofile
import { readFileSync } from 'node:fs';
const prof = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const byId = new Map(prof.nodes.map((n) => [n.id, n]));
const self = new Map();
const dt = prof.timeDeltas;
for (let i = 0; i < prof.samples.length; i++) {
  const n = byId.get(prof.samples[i]);
  const ticks = n.positionTicks ?? [{ line: n.callFrame.lineNumber + 1, ticks: 1 }];
  const tot = ticks.reduce((a, t) => a + t.ticks, 0);
  for (const t of ticks) {
    const key = `${n.callFrame.functionName || '(top)'} ${n.callFrame.url.split('/').pop()}:${t.line}`;
    self.set(key, (self.get(key) ?? 0) + (dt[i] * t.ticks) / tot / 1000);
  }
}
const rows = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
for (const [k, ms] of rows) console.log(ms.toFixed(0).padStart(7), 'ms ', k);
