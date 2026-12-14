import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { notices, packages } from '../scripts/third-party.mjs';

// Every package that ships with Lore must be under a licence we can distribute with an Apache-2.0 project, and the list of them must be current.
const ALLOWED = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Unlicense', 'OFL-1.1', 'MIT AND Zlib', '(MIT AND Zlib)', '(MPL-2.0 OR Apache-2.0)', 'MPL-2.0 OR Apache-2.0', 'EPL-2.0 OR GPL-3.0-or-later']);

describe('licences', () => {
  it('every production dependency has a licence we accept, so a new copyleft or unknown one is noticed', () => {
    const odd = packages().filter(p => !ALLOWED.has(p.licence)).map(p => `${p.name}@${p.version}: ${p.licence}`);
    expect(odd).toEqual([]);
  });
  it('lists them all in THIRD_PARTY_NOTICES.md, which is current', () => {
    expect(readFileSync('THIRD_PARTY_NOTICES.md', 'utf8')).toBe(notices());
  });
  it('lists a package built for one platform from the lockfile alone, so the list is the same on Linux, macOS and Windows', () => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    const platform = Object.entries(lock.packages as Record<string, { os?: string[]; cpu?: string[]; dev?: boolean }>)
      .filter(([k, v]) => k && !v.dev && (v.os || v.cpu)).map(([k]) => k.slice(k.lastIndexOf('node_modules/') + 13));
    expect(platform.length).toBeGreaterThan(0);
    for (const p of packages().filter(p => platform.includes(p.name))) expect(p.repo, p.name).toBe('');
    expect(readFileSync('.gitattributes', 'utf8')).toMatch(/^THIRD_PARTY_NOTICES\.md text eol=lf$/m);
  });
  it('is Apache-2.0, with the licence text, a notice and the package fields', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
    expect(pkg.license).toBe('Apache-2.0');
    expect(pkg.repository.url).toContain('darcsix-systems/lore');
    expect(readFileSync('LICENSE', 'utf8')).toMatch(/Apache License\s+Version 2\.0, January 2004/);
    expect(readFileSync('NOTICE', 'utf8')).toContain('Copyright 2026 darcsix-systems');
    for (const f of ['SECURITY.md', 'CODE_OF_CONDUCT.md', '.github/pull_request_template.md', '.github/ISSUE_TEMPLATE/bug_report.md']) expect(existsSync(f), f).toBe(true);
  });
});
