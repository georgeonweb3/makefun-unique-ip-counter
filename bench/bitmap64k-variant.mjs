// Fastest Unique IP Counter — count distinct IPv4 addresses on stdin.
//
// Method (built to beat the naive split+Set baseline):
//   1. Synchronous chunked reads from fd 0 into one reused 1 MiB buffer:
//      no async stream overhead, no whole-input string, any input size.
//   2. Byte-level state machine parses each line's four octets directly
//      into a uint32 — zero string allocations, no split, no regex.
//   3. Dedupe with a two-level bitmap: 65536 pages (top 16 bits) of
//      8 KiB each (low 16 bits), allocated on demand; a bit test/set
//      replaces Set hashing entirely.
// Lines that are not exactly four octets in 0-255 are skipped; empty
// lines are ignored; CRLF, surrounding spaces/tabs, leading zeros
// (decimal), and a missing final newline are all handled.
import { readSync, writeSync } from 'node:fs';

const buf = Buffer.allocUnsafe(1 << 20);
const pages = new Array(65536).fill(null);
let count = 0;

// Parser state, carried across chunk boundaries.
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
    const hi = key >>> 16;
    const lo = key & 0xffff;
    let page = pages[hi];
    if (page === null) {
      page = new Uint8Array(8192);
      pages[hi] = page;
    }
    const byteIdx = lo >> 3;
    const mask = 1 << (lo & 7);
    if ((page[byteIdx] & mask) === 0) {
      page[byteIdx] |= mask;
      count++;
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
        trail = true; // trailing whitespace after a complete address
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

writeSync(1, count + '\n');
