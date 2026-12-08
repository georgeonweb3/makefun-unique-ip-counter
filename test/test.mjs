// Correctness tests + fuzz vs a reference implementation.
// Reference: strict dotted-quad parse (4 octets, digits only, 0-255),
// distinct by numeric value — the semantics main.mjs implements.
import { spawnSync } from 'node:child_process';

const mainFile = new URL('../main.ts', import.meta.url).pathname;
const shimFile = new URL('../main.mjs', import.meta.url).pathname;

function reference(input) {
  const seen = new Set();
  for (const raw of input.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    const parts = line.split('.');
    if (parts.length !== 4) continue;
    let ok = true;
    let key = 0;
    for (const p of parts) {
      if (!/^\d{1,3}$/.test(p)) { ok = false; break; }
      const v = Number(p);
      if (v > 255) { ok = false; break; }
      key = key * 256 + v;
    }
    if (ok) seen.add(key);
  }
  return seen.size;
}

function run(input) {
  const r = spawnSync('node', [mainFile], { input, encoding: 'utf8' });
  if (r.status !== 0) throw new Error('main.mjs failed: ' + r.stderr);
  return Number(r.stdout.trim());
}

let passed = 0;
function check(name, input, expected) {
  const got = run(input);
  const ref = reference(input);
  if (got !== expected || got !== ref) {
    console.error(`FAIL ${name}: main=${got} expected=${expected} reference=${ref}`);
    process.exit(1);
  }
  passed++;
  console.log(`ok ${name} -> ${got}`);
}

check('public sample', '192.168.1.1\n10.0.0.1\n192.168.1.1\n172.16.0.5\n10.0.0.1\n', 3);

// The main.mjs shim (the bounty sample's entrypoint) must agree.
{
  const input = '192.168.1.1\n10.0.0.1\n192.168.1.1\n172.16.0.5\n10.0.0.1\n';
  const r = spawnSync('node', [shimFile], { input, encoding: 'utf8' });
  if (r.status !== 0 || Number(r.stdout.trim()) !== 3) {
    console.error('FAIL main.mjs shim:', r.stdout, r.stderr);
    process.exit(1);
  }
  console.log('ok main.mjs shim -> 3');
}
check('empty input', '', 0);
check('only empty lines', '\n\n\n', 0);
check('single', '1.2.3.4\n', 1);
check('no final newline', '1.2.3.4\n5.6.7.8', 2);
check('all duplicates', '9.9.9.9\n'.repeat(1000), 1);
check('extremes', '0.0.0.0\n255.255.255.255\n0.0.0.0\n255.255.255.255\n', 2);
check('crlf', '1.1.1.1\r\n2.2.2.2\r\n1.1.1.1\r\n', 2);
check('blank lines mixed', '\n1.1.1.1\n\n\n2.2.2.2\n\n', 2);
check('leading zeros decimal', '010.0.0.1\n10.0.0.1\n', 1);
check('surrounding spaces', '  1.2.3.4  \n1.2.3.4\n', 1);
check('malformed skipped', '1.2.3\n1.2.3.4.5\n999.1.1.1\n1.2.3.256\na.b.c.d\n1..2.3\n1.2.3.4\n', 1);
check('malformed spaces inside', '1.2.3.4 5\n1 .2.3.4\n1.2.3.4\n', 1);
check('four-digit octet skipped', '1234.1.1.1\n1.1.1.1\n', 1);

// Fuzz: random lines, valid + malformed mixes, exact match vs reference.
let s = 987654321;
const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; };
for (let trial = 0; trial < 200; trial++) {
  const nLines = 1 + (rnd() % 300);
  let input = '';
  for (let i = 0; i < nLines; i++) {
    const kind = rnd() % 10;
    if (kind < 6) {
      input += `${rnd() % 256}.${rnd() % 256}.${rnd() % 256}.${rnd() % 256}\n`;
    } else if (kind === 6) {
      input += '\n';
    } else if (kind === 7) {
      input += `${rnd() % 300}.${rnd() % 256}.${rnd() % 256}.${rnd() % 256}\n`; // maybe >255
    } else if (kind === 8) {
      input += `${rnd() % 256}.${rnd() % 256}.${rnd() % 256}\n`; // 3 octets
    } else {
      input += `${String(rnd() % 256).padStart(3, '0')}.${rnd() % 256}.${rnd() % 256}.${rnd() % 256}\r\n`;
    }
  }
  if (rnd() % 2) input = input.replace(/\n$/, '');
  const got = run(input);
  const ref = reference(input);
  if (got !== ref) {
    console.error(`FUZZ FAIL trial ${trial}: main=${got} reference=${ref}`);
    console.error(JSON.stringify(input.slice(0, 500)));
    process.exit(1);
  }
}
console.log(`ok fuzz: 200 random trials match reference exactly`);
console.log(`\nAll ${passed} named tests + fuzz passed.`);
