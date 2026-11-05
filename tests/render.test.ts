import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { unified } from 'unified';
import rehypeParse from 'rehype-parse';
import { writeFileSync } from 'node:fs';
import { newContext, renderDocument } from '../src/server/render/index.ts';
import { link, makeFixture, type Fixture } from './helpers.ts';

let fx: Fixture;
beforeAll(() => {
  fx = makeFixture({
    'docs/a.md': '# A', 'docs/b.adoc': '= B', 'docs/pic.png': 'x', 'docs/inc.adoc': 'included-text',
    'docs/tags.adoc': 'before\n// tag::a[]\nin-a\n// end::a[]\n// tag::b[]\nin-b\n// end::b[]\nafter\n',
    'shared/common.adoc': 'shared-text', 'docs/sub/x.adoc': 'sub-text',
  });
  link(path.join(fx.outside, 'secret.txt'), path.join(fx.repo, 'docs/leak.txt'));
  link(fx.outside, path.join(fx.repo, 'docs/leakdir'));
  writeFileSync(path.join(fx.repo, 'docs/loop.adoc'), 'include::loop.adoc[]\n');
});
afterAll(() => fx.cleanup());

const md = (src: string, doc = 'docs/a.md') => renderDocument('markdown', src, newContext('r', fx.repo, doc));
const ad = (src: string, doc = 'docs/b.adoc') => renderDocument('asciidoc', src, newContext('r', fx.repo, doc));

// Each payload must come out inert in both formats.
const XSS = [
  '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<a href="javascript:alert(1)">x</a>',
  '<a href="JaVaScRiPt:alert(1)">x</a>', '<a href="&#106;avascript:alert(1)">x</a>', '[x](javascript:alert(1))',
  '<iframe src="https://evil.example"></iframe>', '<iframe srcdoc="<script>1</script>"></iframe>',
  '<svg onload=alert(1)><circle/></svg>', '<math><mi xlink:href="javascript:alert(1)">x</mi></math>',
  '<object data="x"></object>', '<embed src="x">', '<form action="https://evil.example"><input name=a></form>',
  '<style>body{display:none}</style>', '<div style="position:fixed;top:0;left:0;width:100%;height:100%">x</div>',
  '<link rel=stylesheet href="https://evil.example/x.css">', '<meta http-equiv="refresh" content="0;url=https://evil.example">',
  '<base href="https://evil.example/">', '<button onclick=alert(1)>x</button>', '<details open ontoggle=alert(1)>x</details>',
  '<a href="data:text/html,<script>alert(1)</script>">x</a>', '<img src="javascript:alert(1)">',
  '<img srcset="https://evil.example/x.png 1x" src="a.png">', '<video src=x onerror=alert(1)></video>',
  '<input autofocus onfocus=alert(1)>', '<textarea><script>alert(1)</script></textarea>',
  '<noscript><p title="</noscript><img src=x onerror=alert(1)>">', '<a href="vbscript:x">x</a>', '<a href="file:///etc/passwd">x</a>',
];
const BAD_TAGS = new Set(['script', 'iframe', 'style', 'object', 'embed', 'form', 'link', 'meta', 'base', 'noscript', 'template', 'textarea',
  'video', 'audio', 'source', 'picture', 'frame', 'frameset', 'applet', 'button', 'select', 'option', 'dialog']);
const URL_PROPS = ['href', 'src', 'action', 'formAction', 'data', 'xLinkHref', 'poster', 'srcSet', 'ping', 'background'];
const GENERATED = /\b(katex|katex-display|shiki)\b/;

/** Parses the output the way a browser would and reports anything that could execute or load. */
function problems(html: string): string[] {
  const found: string[] = [];
  const walk = (node: any, trusted: boolean) => {
    if (node.type === 'element') {
      const cls = Array.isArray(node.properties?.className) ? node.properties.className.join(' ') : '';
      const inGenerated = trusted || GENERATED.test(cls);   // KaTeX and Shiki output is produced by trusted code
      if (BAD_TAGS.has(node.tagName)) found.push(`<${node.tagName}>`);
      if (!inGenerated && (node.tagName === 'svg' || node.tagName === 'math')) found.push(`<${node.tagName}>`);
      for (const [k, v] of Object.entries<any>(node.properties ?? {})) {
        if (/^on/i.test(k)) found.push(`attribute ${k}`);
        if (k === 'style' && !inGenerated && !(node.tagName === 'col' && /^width:\s*[\d.]+%;?$/.test(String(v)))) found.push(`style on <${node.tagName}>`);
        if (URL_PROPS.includes(k) && /^\s*(javascript|vbscript|data:text|data:application|file):/i.test(String(v))) found.push(`${k}=${v}`);
        if (['href', 'src'].includes(k) && /^\s*(https?:)?\/\//i.test(String(v)) && node.tagName !== 'a') found.push(`remote ${k} on <${node.tagName}>`);
      }
      for (const c of node.children ?? []) walk(c, inGenerated);
    } else for (const c of node.children ?? []) walk(c, trusted);
  };
  walk(unified().use(rehypeParse, { fragment: true }).parse(html), false);
  return found;
}

describe('the sanitiser check', () => {
  it('catches dangerous markup, so a pass means something', () => {
    expect(problems('<img src=x onerror=alert(1)>')).toContain('attribute onError');
    expect(problems('<a href="javascript:alert(1)">x</a>').length).toBe(1);
    expect(problems('<div style="position:fixed">x</div>').length).toBe(1);
    expect(problems('<script>1</script>')).toContain('<script>');
    expect(problems('<img src="https://evil.example/x.png">').length).toBe(1);
    expect(problems('<p>fine</p>')).toEqual([]);
  });
});

describe('sanitising', () => {
  for (const payload of XSS) {
    it(`markdown: ${payload.slice(0, 50)}`, async () => {
      const { html } = await md(`# t\n\n${payload}\n\nafter\n`);
      expect(problems(html)).toEqual([]);
    });
    it(`asciidoc: ${payload.slice(0, 50)}`, async () => {
      const { html } = await ad(`= t\n\n++++\n${payload}\n++++\n\npass:[${payload}]\n`);
      expect(problems(html)).toEqual([]);
    });
  }
  it('drops attributes that could clobber or style', async () => {
    const { html } = await md('<div class="ok x-1" id="a" style="color:red" name="n" onclick="x()" data-x="1">hi</div>');
    expect(html).toContain('class="ok x-1"');
    expect(html).not.toMatch(/style=|name=|onclick|data-x/);
  });
  it('refuses odd class tokens', async () => {
    const { html } = await md('<div class="a;b{c}">hi</div>');
    expect(html).not.toContain('a;b');
  });
  it('shows math input text, not markup, when it is invalid', async () => {
    const { html } = await md('$\\href{javascript:alert(1)}{x}$');
    expect(html).not.toMatch(/href="javascript/i);
  });
});

describe('links and images', () => {
  it('rewrites relative links to app routes and marks broken ones', async () => {
    const { html } = await md('[ok](b.adoc#sec) [up](../docs/a.md) [gone](nope.md) [out](../../x.md) [file](pic.png) [txt](leak.txt)');
    expect(html).toContain('href="/view/r/docs/b.adoc#sec"');
    expect(html).toContain('href="/view/r/docs/a.md"');
    expect(html).toContain('title="Not found: docs/nope.md"');
    expect(html).toContain('Link leaves the repository');
    expect(html).toContain('href="/api/asset/r/docs/pic.png"');
    expect(html).toMatch(/class="broken-link"[^>]*>txt|title="This file type is not served"/);
  });
  it('opens external links safely', async () => {
    const { html } = await md('[x](https://example.com)');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
  it('blocks remote images and reports them', async () => {
    const r = await md('![a](https://example.com/t.png)\n\n![b](//example.com/t.png)\n\n![c](data:image/svg+xml;base64,PHN2Zz4=)');
    expect(r.html).not.toMatch(/<img/);
    expect(r.blocked).toEqual(['https://example.com/t.png', '//example.com/t.png', 'data: image']);
    expect(r.html).toContain('remote image blocked: example.com');
  });
  it('serves local images through the asset route, and never symlinked-out ones', async () => {
    const r = await md('![ok](pic.png)\n\n![bad](leak.txt)\n\n![bad2](leakdir/secret.png)');
    expect(r.html).toContain('src="/api/asset/r/docs/pic.png"');
    expect(r.html).not.toContain('/api/asset/r/docs/leak');
    expect(r.html).not.toContain('TOP-SECRET');
    expect(r.html.match(/image not found/g)).toHaveLength(2);
  });
  it('keeps in-page anchors and heading ids in step', async () => {
    const r = await md('# Top\n\n## Sub Heading\n\n[go](#sub-heading)');
    expect(r.html).toContain('id="sub-heading"');
    expect(r.html).toContain('href="#sub-heading"');
    expect(r.headings.map(h => h.id)).toEqual(['top', 'sub-heading']);
  });
});

describe('content features', () => {
  it('renders inline and display maths', async () => {
    const r = await md('Inline $a^2$.\n\n$$\n\\int_0^1 x\\,dx\n$$\n');
    expect(r.html).toContain('class="katex"');
    expect(r.html).toContain('katex-display');
  });
  it('renders AsciiDoc stem maths', async () => {
    const r = await ad('= T\n\nInline stem:[a^2] here.\n\n[stem]\n++++\n\\int_0^1 x\\,dx\n++++\n');
    expect(r.html).toContain('class="katex"');
    expect(r.html).toContain('katex-display');
  });
  it('does not turn maths-like text in code into maths', async () => {
    const r = await ad('= T\n\n----\n\\(a\\) and \\[b\\]\n----\n');
    expect(r.html).not.toContain('katex');
  });
  it('highlights code with theme variables and marks Mermaid for the client', async () => {
    const r = await md('```ts\nconst x: number = 1;\n```\n\n```mermaid\ngraph TD; A-->B\n```\n\n```nosuchlang\nplain\n```');
    expect(r.html).toContain('class="shiki"');
    expect(r.html).toContain('var(--shiki-token-keyword)');
    expect(r.html).toContain('<pre class="mermaid">graph TD; A-->B');
    expect(r.html).toContain('plain');
  });
  it('highlights and marks the same in AsciiDoc', async () => {
    const r = await ad('= T\n\n[source,ts]\n----\nconst x = 1;\n----\n\n[source,mermaid]\n----\ngraph TD; A-->B\n----\n');
    expect(r.html).toContain('class="shiki"');
    expect(r.html).toContain('class="mermaid"');
  });
  it('builds a heading list and picks a title', async () => {
    expect((await md('---\ntitle: From Front Matter\n---\n# Heading\n')).title).toBe('From Front Matter');
    expect((await md('---\ntitle: X\n---\n# Heading\n')).html).not.toContain('title: X');
    expect((await md('text only', 'docs/a.md')).title).toBe('a.md');
    const r = await ad('= Doc Title\n\n== One\n\n=== Two\n');
    expect(r.title).toBe('Doc Title');
    expect(r.headings.map(h => [h.level, h.text])).toEqual([[1, 'Doc Title'], [2, 'One'], [3, 'Two']]);
  });
  it('renders tables, task lists and footnotes', async () => {
    const r = await md('| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\nNote[^1].\n\n[^1]: the note\n');
    expect(r.html).toContain('<table>');
    expect(r.html).toContain('type="checkbox"');
    expect(r.html).toContain('the note');
  });
});

describe('AsciiDoc includes', () => {
  it('includes files relative to the including document', async () => {
    expect((await ad('= T\n\ninclude::inc.adoc[]\n')).html).toContain('included-text');
    expect((await ad('= T\n\ninclude::sub/x.adoc[]\n')).html).toContain('sub-text');
    expect((await ad('= T\n\ninclude::../shared/common.adoc[]\n')).html).toContain('shared-text');
  });
  it('supports lines= and tag=', async () => {
    const lines = (await ad('= T\n\ninclude::tags.adoc[lines=2..3]\n')).html;
    expect(lines).toContain('in-a');
    expect(lines).not.toContain('before');
    const tag = (await ad('= T\n\ninclude::tags.adoc[tag=b]\n')).html;
    expect(tag).toContain('in-b');
    expect(tag).not.toContain('in-a');
    expect(tag).not.toContain('tag::');
  });
  it('refuses to read outside the repo, by path, absolute path or symlink', async () => {
    for (const target of ['../../outside/secret.txt', '../outside/secret.txt', '/etc/hostname', 'leak.txt', 'leakdir/secret.txt', '{docdir}/../outside/secret.txt', `${fx.outside}/secret.txt`]) {
      const { html } = await ad(`= T\n\ninclude::${target}[]\n`);
      expect(html, target).not.toContain('TOP-SECRET');
      expect(html, target).toContain('Unresolved include');
    }
  });
  it('never fetches remote includes, even if the document asks for it', async () => {
    const { html } = await ad('= T\n:allow-uri-read:\n\ninclude::https://example.com/x.txt[]\n');
    expect(html).toContain('remote includes are disabled');
  });
  it('stops circular includes', async () => {
    const { html } = await ad('= T\n\ninclude::loop.adoc[]\n');
    expect(html).toContain('Unresolved include (too deep)');
  });
  it('does not inline local images as data URIs', async () => {
    const { html } = await ad('= T\n:data-uri:\n\nimage::pic.png[]\n');
    expect(html).not.toContain('data:image');
    expect(html).not.toContain('blocked-image');
    expect(html).toContain('/api/asset/r/docs/pic.png');
  });
});
