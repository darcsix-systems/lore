import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { extractText, sectionHeading, snippet } from '../src/server/search.ts';
import { HOST, link, makeApp, makeFixture, type Fixture } from './helpers.ts';

let fx: Fixture, other: Fixture;
let t: Awaited<ReturnType<typeof makeApp>>;
const main = () => t.repos[0]!.id;
const search = async (q: string, repo?: string) =>
  (await (await t.get(`/api/search?q=${encodeURIComponent(q)}${repo ? `&repo=${encodeURIComponent(repo)}` : ''}`)).json()) as { results: Array<{ repo: string; path: string; title: string; snippet: string; kind: string }>; terms: string[] };
const paths = async (q: string, repo?: string) => (await search(q, repo)).results.map(r => `${r.repo}:${r.path}`);

beforeAll(async () => {
  fx = makeFixture({
    '.lore.yaml': 'id: main-docs\n',
    'guide/deploy.md': '---\ntitle: Deploying the platform\n---\n\n# Deploy\n\nRun the kubernetes rollout with `kubectl apply`.\n\n## Rollback\n\nUse the previous release.\n',
    'guide/arch.adoc': '= Architecture Overview\n\n== Queues\n\nMessages pass through the broker before storage.\n\n[source,js]\n----\nconst unusualIdentifier = 1;\n----\n',
    'reference/notes.html': '<html><head><title>Release notes</title><style>.zzstyle{}</style><script>var zzscript = 1</script></head><body><h1>Notes</h1><p>Fixed the &amp; handling of tea&shy;pots.</p></body></html>',
    'README.md': '# Readme\n\nStart here.\n',
    'node_modules/pkg/readme.md': '# vendored\n\nvendoredword\n',
  });
  writeFileSync(path.join(fx.outside, 'secret.md'), '# Secret\n\nTOP-SECRET-OUTSIDE needle\n');
  link(path.join(fx.outside, 'secret.md'), path.join(fx.repo, 'guide/leak.md'));
  other = makeFixture({ '.lore.yaml': 'id: other-docs\n', 'faq.md': '# FAQ\n\nHow do I roll back a kubernetes deploy?\n' });
  t = await makeApp(fx.repo, [other.repo]);
});
afterAll(() => { fx.cleanup(); other.cleanup(); });

describe('text extraction', () => {
  it('uses front matter, then the first heading, for a Markdown title', () => {
    expect(extractText('markdown', '---\ntitle: "Named"\n---\n# Heading\n', 'f.md').title).toBe('Named');
    expect(extractText('markdown', '# Heading\n\ntext', 'f.md').title).toBe('Heading');
    expect(extractText('markdown', 'no heading', 'f.md').title).toBe('f.md');
  });
  it('drops link targets and markup but keeps code', () => {
    const { body } = extractText('markdown', 'See [the docs](https://example.com/secret-url) and `code_here`.\n\n```js\nconst abc = 1;\n```\n', 'f.md');
    expect(body).toContain('the docs');
    expect(body).not.toContain('secret-url');
    expect(body).toContain('code_here');
    expect(body).toContain('const abc');
    expect(body).not.toContain('```');
  });
  it('reads AsciiDoc titles, headings and cross-reference text, and skips comments and attributes', () => {
    const e = extractText('asciidoc', '= Title\n:author: Hidden Name\n// a comment\n\n== Section\n\nSee <<id,the link text>> and link:http://x.example/path[label].\n', 'f.adoc');
    expect(e.title).toBe('Title');
    expect(e.headings).toContain('Section');
    expect(e.body).toContain('the link text');
    expect(e.body).toContain('label');
    expect(e.body).not.toMatch(/Hidden Name|a comment|x\.example/);
  });
  it('strips scripts, styles and tags from HTML and decodes entities', () => {
    const e = extractText('html', '<html><head><title>T &amp; U</title></head><body><script>var s=1</script><style>.x{}</style><p>a &lt;b&gt; &#65;</p></body></html>', 'f.html');
    expect(e.title).toBe('T & U');
    expect(e.body).toBe('a <b> A');
  });
  it('cuts a snippet around the first match', () => {
    const body = `${'word '.repeat(80)}needle${' word'.repeat(80)}`;
    const s = snippet(body, ['needle']);
    expect(s).toContain('needle');
    expect(s.startsWith('…') && s.endsWith('…')).toBe(true);
    expect(s.length).toBeLessThan(260);
  });
});

describe('section of a match', () => {
  const md = '# Guide\n\nIntro words.\n\n## Install\n\nRun the installer.\n\n## **Rollback** plan\n\nUse the previous release.\n\n### Details\n\nMore on `rollback_steps`.\n';
  const ex = extractText('markdown', md, 'g.md');
  const at = (term: string) => sectionHeading(ex.body, ex.headingList, [term]);
  it('lists headings as plain text, in order', () => {
    expect(ex.headingList).toEqual(['Guide', 'Install', 'Rollback plan', 'Details']);
  });
  it('names the section that holds the match', () => {
    expect(at('installer')).toBe('Install');
    expect(at('previous')).toBe('Rollback plan');
    expect(at('rollback_steps')).toBe('Details');
  });
  it('names the heading itself when the match is in it', () => {
    expect(at('Install')).toBe('Install');
    expect(at('plan')).toBe('Rollback plan');
  });
  it('gives the title for text under it, and nothing when there is no match', () => {
    expect(at('intro')).toBe('Guide');
    expect(at('nonexistent')).toBeUndefined();
    expect(sectionHeading('text before any heading', [], ['text'])).toBeUndefined();
  });
  it('works for AsciiDoc and HTML too', () => {
    const a = extractText('asciidoc', '= Title\n\nlead\n\n== Queues\n\nbroker text\n\n== Storage\n\ndisk text\n', 'a.adoc');
    expect(sectionHeading(a.body, a.headingList, ['disk'])).toBe('Storage');
    const h = extractText('html', '<h1>Notes</h1><p>alpha</p><h2>Fixes</h2><p>beta gamma</p>', 'n.html');
    expect(sectionHeading(h.body, h.headingList, ['gamma'])).toBe('Fixes');
  });
  it('skips a heading it cannot locate instead of losing its place', () => {
    expect(sectionHeading('one two three', ['zzz', 'two'], ['three'])).toBe('two');
  });
});

describe('search API', () => {
  it('requires the session', async () => {
    const r = await t.app.request(`http://${HOST}/api/search?q=kubernetes`, { headers: { Host: HOST } });
    expect(r.status).toBe(401);
  });
  it('finds words in the body, and ranks a title match first', async () => {
    expect(await paths('kubernetes', main())).toEqual(['main-docs:guide/deploy.md']);
    const r = await search('architecture');
    expect(r.results[0]).toMatchObject({ path: 'guide/arch.adoc', title: 'Architecture Overview', kind: 'asciidoc' });
  });
  it('finds words by prefix, ignores case, and tolerates a typo in longer words', async () => {
    expect(await paths('KUBERN', main())).toContain('main-docs:guide/deploy.md');
    expect(await paths('kubernetse', main())).toContain('main-docs:guide/deploy.md');
  });
  it('needs every word to match', async () => {
    expect(await paths('kubernetes rollout', main())).toEqual(['main-docs:guide/deploy.md']);
    expect(await paths('kubernetes broker', main())).toEqual([]);
  });
  it('finds code identifiers and HTML text, but not script or style content', async () => {
    expect(await paths('unusualIdentifier', main())).toEqual(['main-docs:guide/arch.adoc']);
    expect(await paths('handling', main())).toEqual(['main-docs:reference/notes.html']);
    expect(await paths('zzscript', main())).toEqual([]);
    expect(await paths('zzstyle', main())).toEqual([]);
  });
  it('returns a plain-text snippet and the matched terms', async () => {
    const r = await search('rollout', main());
    expect(r.results[0]!.snippet).toContain('kubernetes rollout');
    expect(r.terms).toContain('rollout');
    expect(r.results[0]!.snippet).not.toMatch(/[`*#]/);
  });
  it('returns the section a result is in', async () => {
    const r = await search('rollback', main());
    expect(r.results[0]).toMatchObject({ path: 'guide/deploy.md', heading: 'Rollback' });
    const q = await search('broker', main());
    expect(q.results[0]).toMatchObject({ path: 'guide/arch.adoc', heading: 'Queues' });
  });
  it('searches every open repo unless one is named', async () => {
    expect((await paths('kubernetes')).sort()).toEqual(['main-docs:guide/deploy.md', 'other-docs:faq.md']);
    expect(await paths('kubernetes', 'other-docs')).toEqual(['other-docs:faq.md']);
  });
  it('searches only what the viewer would list: no symlinks, vendored folders or outside files', async () => {
    expect(await paths('vendoredword')).toEqual([]);
    expect(await paths('TOP-SECRET-OUTSIDE')).toEqual([]);
    expect(await paths('needle')).toEqual([]);
  });
  it('handles empty, punctuation-only, oversized and unknown-repo requests', async () => {
    expect((await search('')).results).toEqual([]);
    expect((await search('   ')).results).toEqual([]);
    expect((await search('***')).results).toEqual([]);
    expect((await t.get(`/api/search?q=${'a'.repeat(500)}`)).status).toBe(400);
    expect((await t.get('/api/search?q=x&repo=nope')).status).toBe(404);
  });
  it('picks up edits, new files and deletions', async () => {
    const rel = (p: string) => path.join(fx.repo, p);
    writeFileSync(rel('README.md'), '# Readme\n\nfreshlyadded content\n');
    // Searches within two seconds reuse the last scan, so move the clock on by waiting it out.
    await new Promise(r => setTimeout(r, 2100));
    expect(await paths('freshlyadded', main())).toEqual(['main-docs:README.md']);
    mkdirSync(rel('new'), { recursive: true });
    writeFileSync(rel('new/page.md'), '# New\n\nbrandnewword\n');
    rmSync(rel('guide/deploy.md'));
    await new Promise(r => setTimeout(r, 2100));
    expect(await paths('brandnewword', main())).toEqual(['main-docs:new/page.md']);
    expect(await paths('kubernetes', main())).toEqual([]);
    utimesSync(rel('README.md'), new Date(), new Date());
  }, 15000);
});
