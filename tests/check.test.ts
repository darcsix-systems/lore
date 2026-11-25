import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { RepoRegistry } from '../src/server/repos.ts';
import { checkRepos, type CheckResult } from '../src/server/check.ts';
import { format } from '../src/server/checkCli.ts';
import { makeFixture, type Fixture } from './helpers.ts';

let fx: Fixture, other: Fixture;
let result: CheckResult;
let registry: RepoRegistry;

const issues = (path: string) => result.issues.filter(i => i.path === path);
const has = (path: string, re: RegExp, severity?: string) => issues(path).some(i => re.test(i.message) && (!severity || i.severity === severity));

beforeAll(async () => {
  fx = makeFixture({
    '.lore.yaml': 'id: main-docs\n',
    'clean.md': '# Clean\n\nSee [the guide](guide/intro.md#setup), [self](#clean), [asset](files/data.png) and ![ok](files/data.png).\n',
    'guide/intro.md': '# Intro\n\n## Setup\n\n<a id="custom-anchor"></a>text\n',
    'files/data.png': 'png',
    'broken.md': [
      '# Broken', '',
      '[missing](guide/nope.md)',                      // 3
      '[bad anchor](guide/intro.md#no-such-heading)',  // 4
      '[same page](#nothing-here)',                    // 5
      '[custom](guide/intro.md#custom-anchor)',        // 6, fine
      '![gone](files/missing.png)',                    // 7
      '![remote](https://example.com/x.png)',          // 8
      '[escape](../../etc/passwd)',                    // 9
      '[type](files/data.zip)',                        // 10
      '[far](repo://other-docs/page.md#nope)',         // 11
      '[unknown](repo://not-open/page.md)',            // 12
    ].join('\n'),
    'adoc/page.adoc': '= Page\n\n=== Skipped level\n\ninclude::missing-part.adoc[]\n\nSee <<no-target>> and <<_skipped_level>>.\n',
    'diagrams.md': '# Diagrams\n\n```timing\nsignals:\n  - { name: A, wave: "0 1 0 1 0" }\n  - { name: B, wave: "0 [a very long label that cannot fit] 0" }\n```\n\n```register\nfields:\n  - { name: X, bits: 4 }\n  - { name: X, bits: 4 }\n  - { name: VERYLONGNAMEXYZ, bits: 1, rotate: never }\n```\n',
    'page.html': '<html><head><link rel="stylesheet" href="style.css"></head><body><img src="img/gone.png"><a href="https://example.com">x</a><a href="#top" id="top">t</a></body></html>',
  });
  other = makeFixture({ '.lore.yaml': 'id: other-docs\n', 'page.md': '# Page\n\n## Real heading\n' });
  registry = new RepoRegistry({ current: fx.repo, session: [other.repo] });
  await registry.refresh();
  const lookup = { find: (id: string) => registry.find(id), missing: () => undefined };
  const [main] = await checkRepos(registry.repos.filter(r => r.id === 'main-docs'), lookup);
  result = main!;
});
afterAll(() => { fx.cleanup(); other.cleanup(); });

describe('lore check', () => {
  it('finds nothing wrong in a clean document', () => {
    expect(issues('clean.md')).toEqual([]);
    expect(issues('guide/intro.md')).toEqual([]);
  });

  it('reports broken Markdown links with their line numbers', () => {
    const at = (line: number) => issues('broken.md').filter(i => i.line === line).map(i => i.message).join('|');
    expect(at(3)).toMatch(/Not found: guide\/nope\.md/);
    expect(at(4)).toMatch(/No heading or anchor "no-such-heading" in guide\/intro\.md/);
    expect(at(5)).toMatch(/No heading or anchor "nothing-here" in broken\.md/);
    expect(at(6)).toBe('');                                  // an explicit <a id> counts as an anchor
    expect(at(7)).toMatch(/Image not found: files\/missing\.png/);
    expect(at(9)).toMatch(/leaves the repository/);
    expect(at(10)).toMatch(/file type is not served/);
  });

  it('warns about diagrams that draw but are probably wrong, with the line of the block', () => {
    const w = issues('diagrams.md');
    expect(w.map(i => [i.kind, i.severity, i.line])).toEqual([['timing', 'warning', 3], ['register', 'warning', 9], ['register', 'warning', 9]]);
    expect(w[0]!.message).toMatch(/bus label "a very long label that cannot fit" on B/);
    const text = w.map(i => i.message).join('\n');
    expect(text).toMatch(/Two fields are called X/);
    expect(text).toMatch(/field name VERYLONGNAMEXYZ is cut short/);
  });

  it('treats a remote image as a warning, not an error', () => {
    const remote = issues('broken.md').find(i => i.line === 8)!;
    expect(remote.severity).toBe('warning');
    expect(remote.kind).toBe('remote');
  });

  it('checks anchors in other open repos, and warns when a repo is not open', async () => {
    // other-docs is not part of this run's targets, but it is open, so the link is followed.
    expect(has('broken.md', /not-open is not open/, 'warning')).toBe(true);
    const both = await checkRepos(registry.repos, { find: id => registry.find(id), missing: () => undefined });
    const main = both.find(r => r.repo === 'main-docs')!;
    expect(main.issues.some(i => i.line === 11 && /No heading or anchor "nope" in other-docs\/page\.md/.test(i.message))).toBe(true);
    expect(both.find(r => r.repo === 'other-docs')!.issues).toEqual([]);
  });

  it('reports AsciiDoc includes, warnings and cross-references', () => {
    expect(has('adoc/page.adoc', /Include not resolved .*missing-part\.adoc/, 'error')).toBe(true);
    expect(has('adoc/page.adoc', /section title out of sequence/, 'warning')).toBe(true);
    expect(has('adoc/page.adoc', /No heading or anchor "no-target"/, 'error')).toBe(true);
    expect(has('adoc/page.adoc', /_skipped_level/)).toBe(false);          // a real section id is found
  });

  it('checks the local files an HTML document uses, and ignores remote links and fragments', () => {
    const msgs = issues('page.html').map(i => i.message).sort();
    expect(msgs).toEqual(['Not found: img/gone.png', 'Not found: style.css']);
  });

  it('keeps Asciidoctor\'s logger out of normal rendering', async () => {
    const { newContext, renderDocument } = await import('../src/server/render/index.ts');
    const ctx = newContext('main-docs', fx.repo, 'adoc/page.adoc');
    await renderDocument('asciidoc', '= T\n\n=== skipped\n', ctx);
    expect(ctx.problems).toBeUndefined();
  });

  it('formats a summary and decides the exit status', () => {
    const out = format([result], false);
    expect(out.text).toMatch(/broken\.md:3 {2}error {2}Not found/);
    expect(out.text).toMatch(/\d+ errors?, \d+ warnings? in \d+ documents/);
    expect(out.failed).toBe(true);
    const warnOnly: CheckResult = { repo: 'r', name: 'r', documents: 1, issues: [{ repo: 'r', path: 'a.md', severity: 'warning', kind: 'remote', message: 'x' }] };
    expect(format([warnOnly], false).failed).toBe(false);
    expect(format([warnOnly], true).failed).toBe(true);
    expect(format([{ repo: 'r', name: 'r', documents: 2, issues: [] }], true)).toEqual({ text: 'r: 2 documents\n  no problems\n\n0 errors, 0 warnings in 2 documents', failed: false });
  });
});

describe('the tool\'s own documents', () => {
  it('have no broken links, anchors or includes', async () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const reg = new RepoRegistry({ current: root });
    await reg.refresh();
    const mine = reg.repos[0]!;
    expect(mine.id).toBe('lore');
    const [r] = await checkRepos([mine], { find: id => reg.find(id), missing: () => undefined });
    expect(r!.documents).toBeGreaterThanOrEqual(6);
    expect(r!.issues).toEqual([]);
  });
});
