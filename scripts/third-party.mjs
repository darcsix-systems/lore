#!/usr/bin/env node
// Lists the third-party packages that ship with Lore (the production dependencies, from package-lock.json) and their licences.
//
//   node scripts/third-party.mjs            write THIRD_PARTY_NOTICES.md
//   node scripts/third-party.mjs --check    fail if THIRD_PARTY_NOTICES.md is out of date
//   node scripts/third-party.mjs --texts    also write THIRD_PARTY_LICENSES.txt, the licence text of each package (not committed:
//                                           it is made for a release package)
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));

const licenceOf = (v, meta) => {
  const l = v.license ?? meta?.license ?? (Array.isArray(meta?.licenses) ? meta.licenses.map(x => x.type).join(' OR ') : meta?.licenses?.type);
  return typeof l === 'string' ? l : l?.type ?? 'UNKNOWN';
};
const repoOf = meta => {
  const r = typeof meta?.repository === 'string' ? meta.repository : meta?.repository?.url;
  return r ? r.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/^ssh:\/\/git@/, 'https://').replace(/\.git$/, '').replace(/^github:/, 'https://github.com/') : (meta?.homepage ?? '');
};

/** The production packages, once each (a package installed at several versions is listed at each). */
export function packages() {
  const out = [];
  for (const [key, v] of Object.entries(lock.packages)) {
    if (!key || v.dev) continue;
    const dir = path.join(root, key);
    // A package built for one platform (os or cpu in the lockfile) is installed only on that platform, so its own package.json is not
    // read: the list must come out the same on every machine. Its licence comes from the lockfile.
    const forOnePlatform = Boolean(v.os || v.cpu);
    const meta = !forOnePlatform && existsSync(path.join(dir, 'package.json')) ? JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) : null;
    let licence = licenceOf(v, meta);
    // A package that declares no licence but ships a licence file: the file says which.
    if (licence === 'UNKNOWN' && !forOnePlatform && existsSync(dir)) {
      const f = readdirSync(dir).find(n => /^licen[sc]e/i.test(n));
      const head = f ? readFileSync(path.join(dir, f), 'utf8').slice(0, 200) : '';
      if (/MIT License/i.test(head)) licence = 'MIT';
    }
    out.push({ name: key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length), version: v.version, licence, repo: repoOf(meta), dir });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

const HEADER = `# Third-party notices

Lore is licensed under the Apache License 2.0 (see [LICENSE](LICENSE) and [NOTICE](NOTICE)). It uses the open-source packages below, each under
its own licence. This file is made by \`node scripts/third-party.mjs\` from \`package-lock.json\`; a test keeps it current. The full licence texts
are collected by \`npm run licenses\` into \`THIRD_PARTY_LICENSES.txt\`, which is part of every release package.

Not in the list, because they are not part of this repository:

- **The PDF engine**, a pinned build of Chromium's headless shell (BSD-style licences and others, see its own notices), is downloaded when Lore is installed and is run as a separate program.
- **The fonts** Inter and JetBrains Mono (SIL Open Font License 1.1) come from the \`@fontsource\` packages below and are copied into the app and into PDFs.

**Copyleft.** \`elkjs\` (used by Mermaid) is offered under the Eclipse Public License 2.0 or the GPL 3.0 or later. Lore uses it unmodified, under the EPL-2.0, as a separate library: it is not copied into this repository.

| Package | Version | Licence | Source |
|---|---|---|---|
`;

export function notices() {
  return HEADER + packages().map(p => `| ${p.name} | ${p.version} | ${p.licence} | ${p.repo ? `<${p.repo}>` : ''} |`).join('\n') + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = path.join(root, 'THIRD_PARTY_NOTICES.md');
  const text = notices();
  if (process.argv.includes('--check')) {
    if (!existsSync(file) || readFileSync(file, 'utf8') !== text) { console.error('THIRD_PARTY_NOTICES.md is out of date: run node scripts/third-party.mjs'); process.exit(1); }
    console.log('THIRD_PARTY_NOTICES.md is up to date');
  } else {
    writeFileSync(file, text);
    console.log(`Wrote ${file}`);
  }
  if (process.argv.includes('--texts')) {
    let out = 'Licences of the third-party packages that ship with Lore.\n';
    for (const p of packages()) {
      const names = existsSync(p.dir) ? readdirSync(p.dir).filter(f => /^(licen[sc]e|copying|notice)/i.test(f)) : [];
      out += `\n${'='.repeat(78)}\n${p.name} ${p.version} (${p.licence})${p.repo ? `\n${p.repo}` : ''}\n${'='.repeat(78)}\n`;
      out += names.length ? names.map(n => readFileSync(path.join(p.dir, n), 'utf8').trim()).join('\n\n') + '\n' : `(No licence file in the package; it declares ${p.licence}.)\n`;
    }
    writeFileSync(path.join(root, 'THIRD_PARTY_LICENSES.txt'), out);
    console.log(`Wrote THIRD_PARTY_LICENSES.txt (${(out.length / 1024).toFixed(0)} KB)`);
  }
}
