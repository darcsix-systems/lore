// Exports the samples from an identical temporary repo and records layout, so
// results from different machines can be compared with compare.mjs.
import { mkdtempSync, cpSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir, platform, arch, release } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { fileURLToPath } from 'node:url';

// Uses the real exporter (`docs export`), so this measures what the tool produces.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

async function layout(file) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const { items } = await page.getTextContent();
    const words = items.filter(i => i.str.trim()).map(i => [i.str, +i.transform[4].toFixed(2), +i.transform[5].toFixed(2), +i.width.toFixed(2)]);
    const lines = [...new Set(words.map(w => w[2]))].length;
    pages.push({ lines, text: words.map(w => w[0]).join(' '), words });
  }
  return pages;
}

const name = process.argv[2] ?? `${platform()}-${arch()}`;
const dir = mkdtempSync(join(tmpdir(), 'docs-tool-fp-'));
try {
  cpSync(join(ROOT, 'spikes/phase0/samples'), dir, { recursive: true });
  writeFileSync(join(dir, '.docs.yaml'), 'id: spike-docs\n');
  const when = '2026-01-01T00:00:00+00:00';
  const env = { ...process.env, GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
  const g = (...a) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=spike', '-c', 'user.email=spike@example.invalid', '-c', 'commit.gpgsign=false', '-C', dir, ...a], { env, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main'); g('add', '.'); g('commit', '-q', '-m', 'samples'); g('tag', 'v1.0');
  const result = { name, platform: platform(), arch: arch(), release: release(), node: process.version, files: {} };
  const outDir = join(ROOT, 'out', 'fingerprint', name);
  mkdirSync(outDir, { recursive: true });
  for (const f of readdirSync(dir).filter(f => f.startsWith('sample.'))) {
    const out = join(outDir, f.replace('.', '-') + '.pdf');
    const started = Date.now();
    execFileSync('node', [join(ROOT, 'bin/docs.mjs'), 'export', join(dir, f), '-o', out], { stdio: ['ignore', 'ignore', 'inherit'] });
    result.files[f] = { commit: g('rev-parse', 'HEAD'), pages: await layout(out) };
    console.log(f, result.files[f].pages.length, 'pages', Date.now() - started, 'ms');
  }
  const report = join(ROOT, 'out', 'fingerprint', `${name}.json`);
  writeFileSync(report, JSON.stringify(result));
  console.log(`Wrote ${report}`);
} finally { rmSync(dir, { recursive: true, force: true }); }
