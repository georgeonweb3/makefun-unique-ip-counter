// Fastest Unique IP Counter — count distinct IPv4 addresses on stdin.
//
// Method (built to beat the naive split+Set baseline; see bench/):
//   1. Synchronous chunked reads from fd 0 into one reused 1 MiB buffer:
//      no async stream overhead, no whole-input string, any input size.
//   2. Byte-level state machine parses each line's four octets directly
//      into a uint32 — zero string allocations, no split, no regex.
//   3. Dedupe adapts to input size (fstatSync(0) estimates the line
//      count before the first byte is read):
//        - small inputs: presized open-addressing hash table in a
//          Uint32Array (multiplicative hash, top bits; occupancy folded
//          into the stored value key+1 so a probe touches one array);
//        - large inputs: collect the uint32 keys and 2-pass 16-bit
//          radix-sort them, then count distinct runs — sequential
//          memory access beats random-access probing once the hash
//          table outgrows cache (bench/ shows the crossover ~250k
//          lines; above ~20M lines the hash returns to bound memory).
//      Pipes (no file size) start on the hash path and grow as needed.
// Lines that are not exactly four octets in 0-255 are skipped; empty
// lines are ignored; CRLF, surrounding spaces/tabs, leading zeros
// (decimal), and a missing final newline are all handled.
import { readSync, writeSync, fstatSync } from 'node:fs';

let estLines = 0;
try {
  const size = fstatSync(0).size;
  if (size > 0) estLines = Math.ceil(size / 8); // a line is >= 8 bytes
} catch { /* pipe: estLines stays 0, hash path with growth */ }
const useRadix = estLines > 250_000 && estLines <= 20_000_000;

// --- hash path state -------------------------------------------------------
let cap = 1 << 16;
if (!useRadix && estLines > 0) {
  while (cap < estLines / 0.7 && cap < (1 << 26)) cap <<= 1;
}
let table = useRadix ? null : new Uint32Array(cap);
let mask = cap - 1;
let shift = 32 - Math.log2(cap);
let count = 0;
let seenMax = false; // 255.255.255.255 maps to the empty sentinel

function grow() {
  const old = table;
  cap <<= 1;
  mask = cap - 1;
  shift = 32 - Math.log2(cap);
  table = new Uint32Array(cap);
  for (let i = 0; i < old.length; i++) {
    const stored = old[i];
    if (stored === 0) continue;
    let idx = (Math.imul(stored - 1, 2654435761) >>> shift) & mask;
    while (table[idx] !== 0) idx = (idx + 1) & mask;
    table[idx] = stored;
  }
}

// --- radix path state ------------------------------------------------------
let keys = useRadix ? new Uint32Array(Math.min(estLines, 1 << 22)) : null;
let nKeys = 0;

// --- byte parser -----------------------------------------------------------
const buf = Buffer.allocUnsafe(1 << 20);
let ip = 0; // accumulated uint32 for the current line
let octet = 0; // value of the octet being read
let digits = 0; // digits seen in the current octet
let dots = 0; // dots seen on the current line
let valid = true; // current line still well-formed
let started = false; // current line has any non-space content
let trail = false; // whitespace seen after a complete address

function endLine() {
  if (started && valid && dots === 3 && digits > 0 && octet <= 255) {
    const key = ((ip << 8) | octet) >>> 0;
    if (useRadix) {
      if (nKeys === keys.length) {
        const bigger = new Uint32Array(keys.length * 2);
        bigger.set(keys);
        keys = bigger;
      }
      keys[nKeys++] = key;
    } else if (key === 0xffffffff) {
      if (!seenMax) { seenMax = true; count++; }
    } else {
      const stored = key + 1;
      let idx = (Math.imul(key, 2654435761) >>> shift) & mask;
      let s = table[idx];
      while (s !== 0 && s !== stored) {
        idx = (idx + 1) & mask;
        s = table[idx];
      }
      if (s === 0) {
        table[idx] = stored;
        count++;
        if (count * 10 > cap * 7) grow();
      }
    }
  }
  ip = 0;
  octet = 0;
  digits = 0;
  dots = 0;
  valid = true;
  started = false;
  trail = false;
}

for (;;) {
  const n = readSync(0, buf, 0, buf.length, null);
  if (n === 0) break;
  for (let i = 0; i < n; i++) {
    const c = buf[i];
    if (c >= 48 && c <= 57) {
      // digit
      if (trail) valid = false;
      started = true;
      octet = octet * 10 + (c - 48);
      digits++;
      if (octet > 255 || digits > 3) valid = false;
    } else if (c === 46) {
      // '.'
      if (trail) valid = false;
      started = true;
      if (digits === 0 || octet > 255 || dots === 3) {
        valid = false;
      } else {
        ip = ((ip << 8) | octet) >>> 0;
      }
      dots++;
      octet = 0;
      digits = 0;
    } else if (c === 10) {
      // '\n'
      endLine();
    } else if (c === 13 || c === 32 || c === 9) {
      // '\r', space, tab: tolerated around the address
      if (started && digits > 0 && dots === 3) {
        trail = true;
      } else if (started) {
        valid = false;
      }
    } else {
      started = true;
      valid = false;
    }
  }
}
endLine(); // final line without a trailing newline

if (useRadix && nKeys > 0) {
  const a = keys.subarray(0, nKeys);
  const b = new Uint32Array(nKeys);
  const cnt = new Uint32Array(65536);
  for (let i = 0; i < nKeys; i++) cnt[a[i] & 0xffff]++;
  let sum = 0;
  for (let i = 0; i < 65536; i++) { const t = cnt[i]; cnt[i] = sum; sum += t; }
  for (let i = 0; i < nKeys; i++) { const v = a[i]; b[cnt[v & 0xffff]++] = v; }
  cnt.fill(0);
  for (let i = 0; i < nKeys; i++) cnt[b[i] >>> 16]++;
  sum = 0;
  for (let i = 0; i < 65536; i++) { const t = cnt[i]; cnt[i] = sum; sum += t; }
  for (let i = 0; i < nKeys; i++) { const v = b[i]; a[cnt[v >>> 16]++] = v; }
  count = 1;
  for (let i = 1; i < nKeys; i++) if (a[i] !== a[i - 1]) count++;
}

writeSync(1, count + '\n');
