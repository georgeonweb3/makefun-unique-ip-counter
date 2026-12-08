// Final benchmark: shipped main.mjs vs radix vs bitmap256 vs
// presized-hash (occupancy-array version) vs naive Set baseline.
// Interleaved reps (order rotates), median of 3, stdin by file
// redirect — the shape the judge runs. Counts must agree everywhere.
import { spawnSync } from 'node:child_process';
import { openSync, closeSync, writeFileSync, existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';

const dir = new URL('.', import.meta.url).pathname;
const entryDir = dir + '..';

const datasets = [
  { name: '100k lines / 50k unique', lines: 100_000, unique: 50_000, seed: 22, mode: 'uniform' },
  { name: '1M lines / 500k unique', lines: 1_000_000, unique: 500_000, seed: 33, mode: 'uniform' },
  { name: '5M lines / 2M unique', lines: 5_000_000, unique: 2_000_000, seed: 44, mode: 'uniform' },
  { name: '1M lines clustered /16s', lines: 1_000_000, unique: 200_000, seed: 55, mode: 'clustered' },
  { name: '1M lines dup-heavy', lines: 1_000_000, unique: 100_000, seed: 66, mode: 'dup-heavy' },
];

const programs = [
  { name: 'main.mjs (shipped)', file: entryDir + '/main.mjs' },
  { name: 'radix', file: dir + 'radix-variant.mjs' },
  { name: 'bitmap256', file: dir + 'bitmap256-variant.mjs' },
  { name: 'hash-presized', file: dir + 'hash2-variant.mjs' },
  { name: 'naive (Set of strings)', file: dir + 'naive.mjs' },
];

function gen(ds) {
  const path = `/tmp/ipbench/${ds.seed}-${ds.mode}.txt`;
  if (existsSync(path)) return path;
  const r = spawnSync('node', [dir + 'gen.mjs', String(ds.lines), String(ds.unique), String(ds.seed), ds.mode], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error('gen failed: ' + r.stderr);
  writeFileSync(path, r.stdout);
  return path;
}

function runOnce(file, dataPath) {
  const fd = openSync(dataPath, 'r');
  const t0 = performance.now();
  const r = spawnSync('node', [file], { stdio: [fd, 'pipe', 'pipe'], maxBuffer: 1 << 20, encoding: 'utf8' });
  const dt = performance.now() - t0;
  closeSync(fd);
  if (r.status !== 0) throw new Error(`${file} failed: ${r.stderr}`);
  return { ms: dt, out: r.stdout.trim() };
}

const median = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];

console.log('| Dataset | main.mjs (shipped) | radix | bitmap256 | hash-presized | naive Set | speedup vs naive | count |');
console.log('|---|---:|---:|---:|---:|---:|---:|---:|');
for (const ds of datasets) {
  const path = gen(ds);
  const times = programs.map(() => []);
  const outs = programs.map(() => '');
  for (let rep = 0; rep < 3; rep++) {
    const order = programs.map((_, i) => (i + rep) % programs.length);
    for (const idx of order) {
      const r = runOnce(programs[idx].file, path);
      times[idx].push(r.ms);
      outs[idx] = r.out;
    }
  }
  if (new Set(outs).size !== 1) {
    console.error(`COUNT MISMATCH on ${ds.name}:`, outs);
    process.exit(1);
  }
  const med = times.map(median);
  const speedup = (med[4] / med[0]).toFixed(2) + 'x';
  console.log(`| ${ds.name} | ${med[0].toFixed(0)} ms | ${med[1].toFixed(0)} ms | ${med[2].toFixed(0)} ms | ${med[3].toFixed(0)} ms | ${med[4].toFixed(0)} ms | ${speedup} | ${outs[0]} |`);
}
console.log('\nAll counts agree across all five implementations.');
