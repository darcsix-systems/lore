// Usage: node compare.mjs a.json b.json. Compares two fingerprint reports.
import { readFileSync } from 'node:fs';
const [a, b] = process.argv.slice(2).map(f => JSON.parse(readFileSync(f, 'utf8')));
console.log(`${a.name} (${a.platform}) vs ${b.name} (${b.platform})`);
let bad = false;
for (const f of Object.keys(a.files)) {
  const A = a.files[f].pages, B = b.files[f]?.pages;
  if (!B) { console.log(f, 'missing'); bad = true; continue; }
  let textDiff = 0, moved = 0, words = 0, max = 0;
  A.forEach((p, i) => {
    const q = B[i]; if (!q) return;
    if (p.text !== q.text) textDiff++;
    p.words.forEach((w, j) => { const v = q.words[j]; words++; if (!v) { moved++; return; }
      const d = Math.max(Math.abs(w[1] - v[1]), Math.abs(w[2] - v[2])); max = Math.max(max, d); if (d > .1) moved++; });
  });
  console.log(`${f}: pages ${A.length}/${B.length}, pages with different text ${textDiff}, runs moved >0.1pt ${moved}/${words}, largest shift ${max.toFixed(2)}pt, same commit ${a.files[f].commit === b.files[f].commit}`);
  bad ||= A.length !== B.length || textDiff > 0;
}
console.log(bad ? 'RESULT: pagination or text differs' : 'RESULT: same pagination and text');
process.exitCode = bad ? 1 : 0;
