// Naive baseline: read all stdin as text, split lines, Set of strings.
import { readFileSync } from 'node:fs';
const text = readFileSync(0, 'utf8');
const seen = new Set();
for (const line of text.split('\n')) {
  const t = line.trim();
  if (t !== '') seen.add(t);
}
process.stdout.write(seen.size + '\n');
