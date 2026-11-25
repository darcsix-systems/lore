import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { makeApp, makeFixture, type Fixture } from './helpers.ts';
import { newTarget, relinkSource } from '../src/server/relink.ts';

const md = (src: string, oldDoc = 'index.md', newDoc = oldDoc, from = 'guide/old.md', to = 'manual/new.md') => relinkSource('markdown', src, oldDoc, newDoc, from, to);
const ad = (src: string, oldDoc = 'index.adoc', newDoc = oldDoc, from = 'guide/old.adoc', to = 'manual/new.adoc') => relinkSource('asciidoc', src, oldDoc, newDoc, from, to);

describe('the target of a link after a move', () => {
  it('points at the new place, keeping the fragment, the query and a leading ./', () => {
    expect(newTarget('guide/old.md', false, 'index.md', 'index.md', 'guide/old.md', 'manual/new.md')).toBe('manual/new.md');
    expect(newTarget('./guide/old.md#sec', false, 'index.md', 'index.md', 'guide/old.md', 'manual/new.md')).toBe('./manual/new.md#sec');
    expect(newTarget('old.md?x=1#a', false, 'guide/index.md', 'guide/index.md', 'guide/old.md', 'guide/new.md')).toBe('new.md?x=1#a');
    expect(newTarget('/guide/old.md', false, 'a/b/c.md', 'a/b/c.md', 'guide/old.md', 'manual/new.md')).toBe('/manual/new.md');
    expect(newTarget('../guide/old.md', false, 'sub/index.md', 'sub/index.md', 'guide/old.md', 'x/y/new.md')).toBe('../x/y/new.md');
  });
  it('leaves alone what is not a path to the moved document', () => {
    for (const t of ['https://a.b/guide/old.md', 'mailto:x@y.z', '#top', 'other.md', 'repo://x/guide/old.md', '//cdn/x.md', 'anchor-id', '{partials}/old.md', '../../../outside.md', '']) {
      expect(newTarget(t, false, 'index.md', 'index.md', 'guide/old.md', 'manual/new.md'), t).toBeNull();
    }
  });
  it('encodes what a link cannot hold, unless it is already inside <...> or percent-encoded', () => {
    expect(newTarget('guide/old.md', false, 'index.md', 'index.md', 'guide/old.md', 'my docs/new (1).md')).toBe('my%20docs/new%20%281%29.md');
    expect(newTarget('guide/old.md', true, 'index.md', 'index.md', 'guide/old.md', 'my docs/new.md')).toBe('my docs/new.md');
    expect(newTarget('guide/o%6Cd.md', false, 'index.md', 'index.md', 'guide/old.md', 'my docs/new.md')).toBe('my%20docs/new.md');
  });
  it('recounts every relative link of the document that moves, since it is counted from somewhere else now', () => {
    expect(newTarget('../img/x.png', false, 'docs/a.md', 'docs/deep/a.md', 'docs/a.md', 'docs/deep/a.md')).toBe('../../img/x.png');
    expect(newTarget('a.md', false, 'docs/a.md', 'docs/deep/a.md', 'docs/a.md', 'docs/deep/a.md')).toBeNull();   // a link to itself, which still says a.md
    expect(newTarget('/img/x.png', false, 'docs/a.md', 'docs/deep/a.md', 'docs/a.md', 'docs/deep/a.md')).toBeNull();
  });
});

describe('rewriting a document', () => {
  it('rewrites Markdown links, images, definitions and HTML, and nothing in code', () => {
    const src = '# T\n\n[a](guide/old.md) ![i](guide/old.md) [t](guide/old.md#s "title") <a href="guide/old.md">h</a>\n\n[ref]: guide/old.md\n\n```\n[c](guide/old.md)\n```\n\n`[x](guide/old.md)` [ext](https://a.b/guide/old.md) [self](#top) [o](other.md)\n';
    const { text, edits } = md(src);
    expect(text).toBe(src.replaceAll('(guide/old.md', '(manual/new.md').replace('href="guide/old.md"', 'href="manual/new.md"').replace('[ref]: guide/old.md', '[ref]: manual/new.md').replace('[c](manual/new.md)', '[c](guide/old.md)').replace('`[x](manual/new.md)`', '`[x](guide/old.md)`'));
    expect(edits).toHaveLength(5);
    expect(edits[0]).toMatchObject({ line: 3, before: 'guide/old.md', after: 'manual/new.md' });
  });
  it('copes with brackets in link text, titles, angle brackets and front matter', () => {
    const { text } = md('---\ntitle: "[a](guide/old.md)"\n---\n\n[a [b] c](guide/old.md) [d](<guide/old.md> "t") [e]( guide/old.md )\n');
    expect(text).toBe('---\ntitle: "[a](guide/old.md)"\n---\n\n[a [b] c](manual/new.md) [d](<manual/new.md> "t") [e]( manual/new.md )\n');
  });
  it('rewrites AsciiDoc xrefs, links, images and includes, and nothing in a listing', () => {
    const src = '= T\n\nxref:guide/old.adoc#x[a] link:guide/old.adoc[b] <<guide/old.adoc#s,c>> image:guide/old.adoc[] include::guide/old.adoc[]\n\n<<an-anchor>> xref:anchor[x]\n\n[source]\n----\nxref:guide/old.adoc[no]\n----\n\n....\nlink:guide/old.adoc[no]\n....\n\nlink:guide/old.adoc[yes]\n';
    const { text, edits } = ad(src);
    expect(text).toBe(src.replaceAll('guide/old.adoc', 'manual/new.adoc').replace('xref:manual/new.adoc[no]', 'xref:guide/old.adoc[no]').replace('link:manual/new.adoc[no]', 'link:guide/old.adoc[no]'));
    expect(edits).toHaveLength(6);
    expect(edits.at(-1)).toMatchObject({ line: 16 });
  });
  it('makes no change, and says so, when nothing links to the document', () => {
    expect(md('[a](other.md)\n').edits).toEqual([]);
    expect(relinkSource('html', '<a href="guide/old.md">x</a>', 'a.html', 'a.html', 'guide/old.md', 'x.md').edits).toEqual([]);
  });
});

describe('renaming with the links updated', () => {
  let fx: Fixture;
  let t: Awaited<ReturnType<typeof makeApp>>;
  const read = (rel: string) => readFileSync(path.join(fx.repo, rel), 'utf8');
  const id = () => t.repos[0]!.id;
  beforeAll(async () => {
    fx = makeFixture({
      'guide/old.md': '# Old\n\nSee [index](../index.md) and ![pic](../img/p.png) and [self](#top).\n',
      'index.md': '# Index\n\n[old](guide/old.md#intro) and [other](guide/other.md)\n',
      'guide/other.md': '# Other\n\n[old](old.md) and [up](../index.md)\n',
      'notes.adoc': '= Notes\n\nxref:guide/old.md[old]\n',
      'unrelated.md': '# Nothing\n\n[x](guide/other.md)\n',
      'img/p.png': 'png',
    });
    t = await makeApp(fx.repo);
  });
  afterAll(() => fx.cleanup());

  it('lists what would change without changing anything', async () => {
    const res = await t.send('POST', `/api/rename/${id()}/links`, { from: 'guide/old.md', to: 'manual/new.md' });
    expect(res.status).toBe(200);
    const plan = await res.json();
    expect(plan.files.map((f: { path: string; count: number }) => [f.path, f.count]).sort()).toEqual([['guide/other.md', 1], ['index.md', 1], ['notes.adoc', 1]]);
    expect(plan.files[0].edits[0]).toHaveProperty('before');
    expect(read('index.md')).toContain('guide/old.md#intro');
    expect(existsSync(path.join(fx.repo, 'manual/new.md'))).toBe(false);
  });
  it('moves the document and rewrites the links the person agreed to, and only those', async () => {
    const plan = await (await t.send('POST', `/api/rename/${id()}/links`, { from: 'guide/old.md', to: 'manual/new.md' })).json();
    const agreed = plan.files.filter((f: { path: string }) => f.path !== 'guide/other.md').map((f: { path: string; hash: string }) => ({ path: f.path, hash: f.hash }));
    const res = await t.send('POST', `/api/rename/${id()}`, { from: 'guide/old.md', to: 'manual/new.md', links: agreed });
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out).toMatchObject({ path: 'manual/new.md', from: 'guide/old.md', links: { updated: ['index.md', 'notes.adoc'], skipped: [] } });
    expect(read('index.md')).toBe('# Index\n\n[old](manual/new.md#intro) and [other](guide/other.md)\n');
    expect(read('notes.adoc')).toBe('= Notes\n\nxref:manual/new.md[old]\n');
    expect(read('manual/new.md')).toBe('# Old\n\nSee [index](../index.md) and ![pic](../img/p.png) and [self](#top).\n');   // same depth, so unchanged
    expect(read('guide/other.md')).toContain('[old](old.md)');                    // not agreed to: left alone
    expect(read('unrelated.md')).toContain('guide/other.md');
  });
  it('refuses to rewrite a document that changed after the list was made, and still moves the file', async () => {
    const plan = await (await t.send('POST', `/api/rename/${id()}/links`, { from: 'manual/new.md', to: 'deeper/still/n.md' })).json();
    writeFileSync(path.join(fx.repo, 'index.md'), read('index.md') + '\nEdited meanwhile.\n');
    const res = await t.send('POST', `/api/rename/${id()}`, { from: 'manual/new.md', to: 'deeper/still/n.md', links: plan.files.map((f: { path: string; hash: string }) => ({ path: f.path, hash: f.hash })) });
    const out = await res.json();
    expect(out.path).toBe('deeper/still/n.md');
    expect(out.links.skipped).toEqual([{ path: 'index.md', reason: 'it changed after the links were listed' }]);
    expect(out.links.updated).toEqual(expect.arrayContaining(['deeper/still/n.md']));
    expect(out.links.skipped).toHaveLength(1);
    expect(read('index.md')).toContain('[old](manual/new.md#intro)');            // untouched
    expect(read('deeper/still/n.md')).toContain('[index](../../index.md)');   // the moved document's own links are recounted
    expect(read('deeper/still/n.md')).toContain('![pic](../../img/p.png)');
  });
  it('does nothing with the links when none are agreed to, as before', async () => {
    const res = await t.send('POST', `/api/rename/${id()}`, { from: 'unrelated.md', to: 'renamed.md' });
    expect(await res.json()).toEqual({ path: 'renamed.md', from: 'unrelated.md' });
  });
  it('cannot be used to write anywhere else: a listed path must be a document in the repo', async () => {
    const res = await t.send('POST', `/api/rename/${id()}`, { from: 'notes.adoc', to: 'n2.adoc', links: [{ path: '../outside/secret.md', hash: 'x' }, { path: 'img/p.png', hash: 'x' }] });
    const out = await res.json();
    expect(out.links.updated).toEqual([]);
    expect(out.links.skipped).toHaveLength(2);
    expect(readFileSync(path.join(fx.outside, 'secret.md'), 'utf8')).toBe('# TOP-SECRET-OUTSIDE');
  });
});
