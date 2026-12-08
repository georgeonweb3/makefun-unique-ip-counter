// Variant: same byte parser as main.mjs, dedupe via open-addressing
// hash table in a Uint32Array (multiplicative hash, linear probing,
// grow x2 at 70% load). Raced against the bitmap in bench.mjs.
import { readSync, writeSync } from 'node:fs';

const buf = Buffer.allocUnsafe(1 << 20);
let cap = 1 << 16;
let table = new Uint32Array(cap);
let occupied = new Uint8Array(cap);
let mask = cap - 1;
let count = 0;

function insert(key) {
  let idx = (Math.imul(key, 2654435761) >>> (32 - Math.log2(cap))) & mask;
  while (occupied[idx]) {
    if (table[idx] === key) return;
    idx = (idx + 1) & mask;
  }
  occupied[idx] = 1;
  table[idx] = key;
  count++;
  if (count * 10 > cap * 7) {
    const oldTable = table;
    const oldOcc = occupied;
    cap <<= 1;
    mask = cap - 1;
    table = new Uint32Array(cap);
    occupied = new Uint8Array(cap);
    const saved = count;
    count = 0;
    for (let i = 0; i < oldTable.length; i++) {
      if (oldOcc[i]) insert(oldTable[i]);
    }
    count = saved;
  }
}

let ip = 0, octet = 0, digits = 0, dots = 0;
let valid = true, started = false, trail = false;

function endLine() {
  if (started && valid && dots === 3 && digits > 0 && octet <= 255) {
    insert(((ip << 8) | octet) >>> 0);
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
writeSync(1, count + '\n');
