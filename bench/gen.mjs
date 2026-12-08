// Dataset generator: node gen.mjs <lines> <unique> <seed> [mode]
// mode: uniform (default) | clustered (few /16s) | dup-heavy (80% repeats of 100 hot IPs)
import { writeSync } from 'node:fs';
const lines = Number(process.argv[2]);
const unique = Number(process.argv[3]);
const seed = Number(process.argv[4] || 1);
const mode = process.argv[5] || 'uniform';
let s = seed >>> 0;
const rnd = () => {
  s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
  return s;
};
const pool = new Uint32Array(unique);
const seen = new Set();
for (let i = 0; i < unique; i++) {
  let v;
  do {
    if (mode === 'clustered') v = ((10 << 24) | ((rnd() % 8) << 16) | (rnd() & 0xffff)) >>> 0;
    else v = rnd();
  } while (seen.has(v));
  seen.add(v);
  pool[i] = v;
}
const hot = Math.min(100, unique);
let out = '';
for (let i = 0; i < lines; i++) {
  const v = mode === 'dup-heavy' && rnd() % 100 < 80 ? pool[rnd() % hot] : pool[rnd() % unique];
  out += `${v >>> 24}.${(v >>> 16) & 255}.${(v >>> 8) & 255}.${v & 255}\n`;
  if (out.length > 1 << 20) { writeSync(1, out); out = ''; }
}
if (out) writeSync(1, out);
