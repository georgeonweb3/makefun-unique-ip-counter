// Variant: two-level bitmap with 256 pages of 2 MiB (top 8 bits ->
// page, low 24 bits -> bit). Only 256 allocations worst case.
import { readSync, writeSync } from 'node:fs';

const buf = Buffer.allocUnsafe(1 << 20);
const pages = new Array(256).fill(null);
let count = 0;
let ip = 0, octet = 0, digits = 0, dots = 0;
let valid = true, started = false, trail = false;

function endLine() {
  if (started && valid && dots === 3 && digits > 0 && octet <= 255) {
    const key = ((ip << 8) | octet) >>> 0;
    const hi = key >>> 24;
    const lo = key & 0xffffff;
    let page = pages[hi];
    if (page === null) {
      page = new Uint8Array(1 << 21);
      pages[hi] = page;
    }
    const byteIdx = lo >> 3;
    const mask = 1 << (lo & 7);
    if ((page[byteIdx] & mask) === 0) {
      page[byteIdx] |= mask;
      count++;
    }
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
