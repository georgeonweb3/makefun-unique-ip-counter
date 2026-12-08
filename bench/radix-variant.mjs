// Variant: parse to uint32s in a growable Uint32Array, then 2-pass
// 16-bit LSD radix sort, then count distinct runs. No hashing, no
// probing; per-line work is one store.
import { readSync, writeSync } from 'node:fs';

const buf = Buffer.allocUnsafe(1 << 20);
let keys = new Uint32Array(1 << 16);
let nKeys = 0;

function push(key) {
  if (nKeys === keys.length) {
    const bigger = new Uint32Array(keys.length * 2);
    bigger.set(keys);
    keys = bigger;
  }
  keys[nKeys++] = key;
}

let ip = 0, octet = 0, digits = 0, dots = 0;
let valid = true, started = false, trail = false;

function endLine() {
  if (started && valid && dots === 3 && digits > 0 && octet <= 255) {
    push(((ip << 8) | octet) >>> 0);
  }
  ip = 0; octet = 0; digits = 0; dots = 0;
  valid = true; started = false; trail = false;
}

for (;;) {
  const n = readSync(0, buf, 0, buf.length, null);
  if (n === 0) break;
  for (let i = 0; i < n; i++) {
    const c = buf[i];
    if (c >= 48 && c <= 57) {
      if (trail) valid = false;
      started = true;
      octet = octet * 10 + (c - 48);
      digits++;
      if (octet > 255 || digits > 3) valid = false;
    } else if (c === 46) {
      if (trail) valid = false;
      started = true;
      if (digits === 0 || octet > 255 || dots === 3) valid = false;
      else ip = ((ip << 8) | octet) >>> 0;
      dots++;
      octet = 0; digits = 0;
    } else if (c === 10) {
      endLine();
    } else if (c === 13 || c === 32 || c === 9) {
      if (started && digits > 0 && dots === 3) trail = true;
      else if (started) valid = false;
    } else {
      started = true;
      valid = false;
    }
  }
}
endLine();

let count = 0;
if (nKeys > 0) {
  const a = keys.subarray(0, nKeys);
  const b = new Uint32Array(nKeys);
  const cnt = new Uint32Array(65536);
  // pass 1: low 16 bits, a -> b
  for (let i = 0; i < nKeys; i++) cnt[a[i] & 0xffff]++;
  let sum = 0;
  for (let i = 0; i < 65536; i++) { const t = cnt[i]; cnt[i] = sum; sum += t; }
  for (let i = 0; i < nKeys; i++) { const v = a[i]; b[cnt[v & 0xffff]++] = v; }
  // pass 2: high 16 bits, b -> a
  cnt.fill(0);
  for (let i = 0; i < nKeys; i++) cnt[b[i] >>> 16]++;
  sum = 0;
  for (let i = 0; i < 65536; i++) { const t = cnt[i]; cnt[i] = sum; sum += t; }
  for (let i = 0; i < nKeys; i++) { const v = b[i]; a[cnt[v >>> 16]++] = v; }
  count = 1;
  for (let i = 1; i < nKeys; i++) if (a[i] !== a[i - 1]) count++;
}
writeSync(1, count + '\n');
