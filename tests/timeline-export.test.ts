import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { unified } from 'unified';
import rehypeParse from 'rehype-parse';
import { visit } from 'unist-util-visit';
import { HOST, makeApp, makeFixture, type Fixture } from './helpers.ts';
import { newContext, renderDocument } from '../src/server/render/index.ts';
import { standaloneTimeline, timelineFileName } from '../src/server/render/timeline/standalone.ts';
import { ExportError, chooseTimelineFormat, exportTimeline, listTimelines, pickTimeline, type TimelineInfo } from '../src/server/timelines.ts';
import { toDay } from '../src/shared/timeline/dates.ts';
import { resolveCssVars, timelineCssFor, timelineDarkOverrides } from '../src/shared/timelineCss.ts';

const NOW = toDay(2026, 6, 15);
const SMALL = `id: alpha
title: Alpha & <Beta>
rows:
  - label: Board
    start: 2026-01
    phases: [{ name: Design, end: 2026-04 }, { name: Build, duration: 8w, margin: 1w }]
    milestones: [{ name: Ship, date: 2026-06-01 }]
`;
const OTHER = 'title: Second\nrows:\n  - milestones: [{ name: Only, date: 2026-03-01 }]\n';
const BROKEN = 'rows:\n  - phasez: []\n';

const md = (...blocks: string[]) => `# Doc\n\n${blocks.map(b => `\`\`\`timeline\n${b}\`\`\`\n`).join('\ntext between\n\n')}`;
const adoc = (...blocks: string[]) => `= Doc\n\n${blocks.map(b => `[source,timeline]\n----\n${b}----\n`).join('\ntext between\n\n')}`;

let fx: Fixture;
beforeAll(() => {
  fx = makeFixture({
    'docs/one.md': md(SMALL),
    'docs/two.md': md(SMALL, OTHER),
    'docs/same.md': md(SMALL, SMALL),
    'docs/none.md': '# No timelines here',
    'docs/mixed.md': md(BROKEN, SMALL),
    'docs/plan.adoc': adoc(SMALL, OTHER),
    'docs/inc.adoc': `= Inc\n\ninclude::part.adoc[]\n`,
    'docs/part.adoc': `[source,timeline]\n----\n${SMALL}----\n`,
    'docs/page.html': '<h1>html</h1>',
  });
  writeFileSync(path.join(fx.outside, 'secret.md'), md(SMALL));
});
afterAll(() => fx.cleanup());

describe('standalone files', () => {
  const html = standaloneTimeline(SMALL, 'html', { now: NOW });
  const svg = standaloneTimeline(SMALL, 'svg', { now: NOW });

  it('makes a page that needs nothing else and has a transparent background', () => {
    expect(html.text).toMatch(/^<!doctype html>/);
    expect(html.contentType).toBe('text/html; charset=utf-8');
    expect(html.text).toContain('background:transparent');
    expect(html.text).not.toMatch(/<script|<link|<img|@import|url\(\s*["']?https?:|src="https?:|href="https?:/i);
    // A colour-scheme declaration would make a framed page opaque on a host with a different scheme.
    expect(html.text).not.toMatch(/<meta[^>]*color-scheme|[\s;{]color-scheme\s*:/);
  });
  it('escapes the title in the page head', () => {
    expect(html.text).toContain('<title>Alpha &amp; &lt;Beta&gt;</title>');
    const tree = unified().use(rehypeParse).parse(html.text);
    const tags = new Set<string>();
    visit(tree, 'element', (e: any) => { tags.add(e.tagName); });
    expect(tags.has('beta')).toBe(false);
  });
  it('follows the viewer by default, or fixes the scheme', () => {
    expect(html.text).toContain('prefers-color-scheme:dark');
    const dark = standaloneTimeline(SMALL, 'html', { scheme: 'dark', now: NOW }).text;
    const light = standaloneTimeline(SMALL, 'html', { scheme: 'light', now: NOW }).text;
    for (const fixed of [dark, light]) expect(fixed).not.toContain('prefers-color-scheme');
    expect(dark).toContain('--tl-text:#e2e8f0');
    expect(light).toContain('--tl-text:#1e293b');
  });
  it('makes an SVG with its style sheet inside, and nothing that runs', () => {
    expect(svg.contentType).toBe('image/svg+xml; charset=utf-8');
    expect(svg.text).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg.text).toMatch(/<style>[^<]*\.tl-ms\.tl-ms-c0/);
    expect(svg.text).toContain('<g class="timeline">');
    expect(svg.text).not.toMatch(/<script|<foreignObject|<image|\son[a-z]+=/i);
  });
  const xmllint = (() => { try { execFileSync('xmllint', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } })();
  it.skipIf(!xmllint)('makes an SVG that is well-formed XML, even with hostile text', () => {
    const evil = standaloneTimeline(`title: ${JSON.stringify('<![CDATA[ ]]> & </style><script>x</script>')}\nrows:\n  - label: ${JSON.stringify('a&b <c> "d"')}\n    milestones: [{ name: ${JSON.stringify('x</text>&amp;')}, date: 2026-02-01 }]`, 'svg', { now: NOW });
    for (const file of [svg, evil]) {
      expect(() => execFileSync('xmllint', ['--noout', '-'], { input: file.text, stdio: 'pipe' })).not.toThrow();
    }
  });
  it('drops characters XML cannot hold, so the SVG file always opens', () => {
    const file = standaloneTimeline('title: "a\\u0001b\\u0008c"\nrows:\n  - milestones: [{ name: "x\\u000By", date: 2026-02-01 }]', 'svg', { now: NOW });
    expect(file.text).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    expect(file.text).toContain('abc');
  });
  it('gives the same file for the same text, so exports can be compared', () => {
    expect(standaloneTimeline(SMALL, 'html', { now: NOW }).text).toBe(html.text);
  });
  it('refuses a timeline with a mistake', () => {
    expect(() => standaloneTimeline(BROKEN, 'svg')).toThrow(/Unknown key/);
  });
  it('names files with safe characters', () => {
    expect(timelineFileName('Chip X plan', 'chip-x', 'svg')).toBe('chip-x-plan-chip-x.svg');
    expect(timelineFileName('../../etc/passwd', '"><x>', 'html')).toBe('etc-passwd-x.html');
    expect(timelineFileName('', '', 'html')).toBe('timeline.html');
  });
});

describe('finding timelines in documents', () => {
  it('lists them in document order, numbered from 1, in Markdown and AsciiDoc', async () => {
    const m = await listTimelines(fx.repo, 'docs/two.md');
    expect(m.timelines.map(t => [t.number, t.id, t.title])).toEqual([[1, 'alpha', 'Alpha & <Beta>'], [2, '', 'Second']]);
    const a = await listTimelines(fx.repo, 'docs/plan.adoc');
    expect(a.timelines.map(t => t.number)).toEqual([1, 2]);
  });
  it('finds one that comes in through an include', async () => {
    expect((await listTimelines(fx.repo, 'docs/inc.adoc')).timelines).toHaveLength(1);
  });
  it('keeps a mistake in the list, so the numbers match what the viewer shows', async () => {
    const { timelines } = await listTimelines(fx.repo, 'docs/mixed.md');
    expect(timelines.map(t => [t.number, !!t.error])).toEqual([[1, true], [2, false]]);
  });
  it('refuses what is not a Markdown or AsciiDoc document, or is outside the repository', async () => {
    await expect(listTimelines(fx.repo, 'docs/page.html')).rejects.toThrow(ExportError);
    await expect(listTimelines(fx.repo, '../outside/secret.md')).rejects.toThrow(/leaves the repository/);
    await expect(listTimelines(fx.repo, 'docs/missing.md')).rejects.toMatchObject({ status: 404 });
  });
  it('marks each timeline in the page with its number, for the app to ask for it', async () => {
    const ctx = newContext('r', fx.repo, 'docs/two.md');
    ctx.sourceLines = true;
    const { html } = await renderDocument('markdown', md(SMALL, OTHER), ctx);
    expect([...html.matchAll(/data-timeline="(\d+)"/g)].map(m => m[1])).toEqual(['0', '1']);
    const tag = html.match(/<div class="timeline"[^>]*>/)![0];     // the scroll-sync marker is still there, whatever the order
    expect(tag).toMatch(/data-source-line="\d+"/);
    expect(tag).toMatch(/data-timeline-key="[0-9a-f]{12}"/);
  });
});

describe('choosing one', () => {
  const t = (number: number, id = '', error?: string): TimelineInfo => ({ number, id, title: `T${number}`, key: `k${number}`, source: '', error });
  it('takes the only one when nothing is said', () => { expect(pickTimeline([t(1)]).number).toBe(1); });
  it('asks which, naming them, when there are several', () => {
    expect(() => pickTimeline([t(1, 'a'), t(2)])).toThrow(/2 timelines.*1: a; 2: T2/);
  });
  it('takes a number or an id', () => {
    expect(pickTimeline([t(1, 'a'), t(2, 'b')], '2').id).toBe('b');
    expect(pickTimeline([t(1, 'a'), t(2, 'b')], 'a').number).toBe(1);
  });
  it('says so when it is not there, or the id is not unique, or it has a mistake', () => {
    expect(() => pickTimeline([t(1)], '5')).toThrow(/no timeline number 5/);
    expect(() => pickTimeline([t(1, 'a')], 'zzz')).toThrow(/No timeline has the id "zzz"/);
    expect(() => pickTimeline([t(1, 'a'), t(2, 'a')], 'a')).toThrow(/More than one/);
    expect(() => pickTimeline([t(1, '', 'bad key')], '1')).toThrow(/mistake: bad key/);
    expect(() => pickTimeline([], undefined)).toThrow(/no timeline/);
  });
});

describe('exporting from a document', () => {
  it('writes the chosen timeline, named after the document and id', async () => {
    const out = await exportTimeline(fx.repo, 'docs/two.md', 'alpha', 'svg');
    expect(out.filename).toBe('two-alpha.svg');
    expect(out.text).toMatch(/aria-label="Alpha &#x26; Beta"/);
    const only = await exportTimeline(fx.repo, 'docs/one.md', undefined, 'html', 'dark');
    expect(only.filename).toBe('one-alpha.html');
    expect(only.text).toContain('--tl-text:#e2e8f0');
  });
  it('works from AsciiDoc', async () => {
    expect((await exportTimeline(fx.repo, 'docs/plan.adoc', '2', 'html')).text).toContain('Second');
  });
  it('does not export by an id that two timelines share', async () => {
    await expect(exportTimeline(fx.repo, 'docs/same.md', 'alpha', 'html')).rejects.toThrow(/More than one/);
    expect((await exportTimeline(fx.repo, 'docs/same.md', '2', 'html')).filename).toBe('same-2.html');
  });
});

describe('SVG files that open outside a browser', () => {
  const light = standaloneTimeline(SMALL, 'svg', { scheme: 'light', now: NOW }).text;
  const dark = standaloneTimeline(SMALL, 'svg', { scheme: 'dark', now: NOW }).text;
  const auto = standaloneTimeline(SMALL, 'svg', { now: NOW }).text;
  it('carry no custom properties, oklch() or rgba() colours, which many readers cannot use', () => {
    for (const file of [light, dark, auto]) expect(file).not.toMatch(/var\(|oklch\(|rgba?\(|--tl-/);
  });
  it('keep the look of the translucent lines with a separate opacity', () => {
    expect(light).toMatch(/\.tl-grid\{stroke:#64748b;stroke-width:1;shape-rendering:crispEdges;stroke-opacity:\.2\}|\.tl-grid\{stroke-opacity:\.2\}/);
    expect(light).toMatch(/\.tl-ms\{[^}]*stroke:#0f172a;stroke-opacity:\.8/);
  });
  it('use no rgba() anywhere, in the page either', () => {
    expect(standaloneTimeline(SMALL, 'html', { now: NOW }).text).not.toMatch(/rgba?\(/);
  });
  it('write out the colours of the chosen scheme', () => {
    expect(light).toContain('fill:#1e293b');
    expect(dark).toContain('fill:#e2e8f0');
    expect(light).not.toContain('prefers-color-scheme');
    expect(dark).not.toContain('prefers-color-scheme');
    expect(light).toContain('.tl-ms.tl-ms-c0{fill:#5862e1}');
  });
  it('follow the viewer when asked, with the dark colours under one media query', () => {
    expect(auto.match(/@media \(prefers-color-scheme:dark\)/g)).toHaveLength(1);
    expect(auto.indexOf('fill:#1e293b')).toBeLessThan(auto.indexOf('@media'));
    expect(auto.slice(auto.indexOf('@media'))).toContain('fill:#e2e8f0');
  });
  it('leave the HTML page on custom properties, which every browser has', () => {
    expect(standaloneTimeline(SMALL, 'html', { now: NOW }).text).toContain('var(--tl-text)');
  });
});

describe('the style sheet written out for SVG files', () => {
  it('keeps major grid lines stronger than minor ones, whatever the order of the rules', () => {
    const css = timelineCssFor('light');
    expect(css).toContain('.timeline .tl-grid{stroke-opacity:.2}');
    // a major line has both classes, so its rule must be the more specific one
    expect(css).toContain('.timeline .tl-grid.tl-grid-major{stroke-opacity:.35}');
  });
  it('resolves a variable, its fallback, and a fallback that contains parentheses', () => {
    const values = new Map([['--a', 'red']]);
    expect(resolveCssVars('x{c:var(--a)}', values)).toBe('x{c:red}');
    expect(resolveCssVars('x{c:var(--b,blue)}', values)).toBe('x{c:blue}');
    expect(resolveCssVars('x{c:var(--b,rgb(0 0 0))}y{d:var(--a)}', values)).toBe('x{c:rgb(0 0 0)}y{d:red}');
    expect(resolveCssVars('x{f:var(--f,system-ui,"A B",sans-serif)}', values)).toBe('x{f:system-ui,"A B",sans-serif}');
  });
  it('refuses a variable with no value and no fallback, and an unclosed one, instead of writing a broken rule', () => {
    expect(() => resolveCssVars('x{c:var(--nope)}', new Map())).toThrow(/--nope, which has no value/);
    expect(() => resolveCssVars('x{c:var(--a', new Map([['--a', 'r']]))).toThrow(/Unclosed/);
  });
  it('leaves no variable unresolved in either scheme', () => {
    for (const scheme of ['light', 'dark'] as const) expect(timelineCssFor(scheme)).not.toMatch(/var\(|--tl-/);
  });
  it('says only what differs for dark under the media query, so an auto file is not twice the size', () => {
    const over = timelineDarkOverrides();
    expect(over).toContain('fill:#e2e8f0');                  // the text colour changes
    expect(over).not.toContain('.tl-ms.tl-ms-c0');             // the palette does not
    expect(over.length).toBeLessThan(timelineCssFor('dark').length / 2);
    const auto = standaloneTimeline(SMALL, 'svg', { now: NOW }).text;
    const light = standaloneTimeline(SMALL, 'svg', { scheme: 'light', now: NOW }).text;
    expect(auto.length).toBeLessThan(light.length * 1.2);
    expect(auto.match(/\.tl-ms\.tl-ms-c0\{/g)).toHaveLength(1);
  });
});

describe('a saved timeline\'s name and format', () => {
  it('takes the format from the name, or from --format when they agree', () => {
    expect(chooseTimelineFormat(undefined, undefined)).toBe('html');
    expect(chooseTimelineFormat('a.svg', undefined)).toBe('svg');
    expect(chooseTimelineFormat('a.HTML', undefined)).toBe('html');
    expect(chooseTimelineFormat('a.htm', 'html')).toBe('html');
    expect(chooseTimelineFormat(undefined, 'svg')).toBe('svg');
  });
  it('refuses a name that says it is something else, or disagrees with --format', () => {
    for (const bad of ['chart.pdf', 'chart', 'chart.gif', 'chart.html.txt']) expect(() => chooseTimelineFormat(bad, undefined), bad).toThrow(/\.html, \.htm, \.svg or \.png/);
    expect(() => chooseTimelineFormat('a.svg', 'html')).toThrow(/does not match/);
    expect(() => chooseTimelineFormat('a.html', 'svg')).toThrow(/does not match/);
    expect(() => chooseTimelineFormat(undefined, 'pdf')).toThrow(/html, svg or png/);
    try { chooseTimelineFormat('x.pdf', undefined); } catch (e) { expect((e as ExportError).status).toBe(400); }
  });
});

describe('a request for a timeline the page no longer matches', () => {
  it('is refused when the file has changed since the page was drawn', async () => {
    const { timelines } = await listTimelines(fx.repo, 'docs/two.md');
    const ok = await exportTimeline(fx.repo, 'docs/two.md', '2', 'html', 'auto', 'r', timelines[1]!.key);
    expect(ok.text).toContain('Second');
    await expect(exportTimeline(fx.repo, 'docs/two.md', '2', 'html', 'auto', 'r', timelines[0]!.key)).rejects.toMatchObject({ status: 409, message: expect.stringContaining('has changed') });
  });
  it('says the document changed, not that the timeline is missing, when its place is gone', async () => {
    // two.md has two timelines; the page was drawn when it had a third
    await expect(exportTimeline(fx.repo, 'docs/two.md', '3', 'html', 'auto', 'r', 'abcabcabcabc')).rejects.toMatchObject({ status: 409 });
    // mixed.md has a mistake at 1 and a good one at 2; a page drawn before that held the good one at 1
    const good = (await listTimelines(fx.repo, 'docs/mixed.md')).timelines[1]!.key;
    await expect(exportTimeline(fx.repo, 'docs/mixed.md', '1', 'html', 'auto', 'r', good)).rejects.toMatchObject({ status: 409 });
  });
  it('is not checked when no key is given, as on the command line', async () => {
    await expect(exportTimeline(fx.repo, 'docs/two.md', '2', 'html')).resolves.toBeTruthy();
  });
  it('gives the page the key of each timeline, matching what the server computes', async () => {
    const { html } = await renderDocument('markdown', md(SMALL, OTHER), newContext('r', fx.repo, 'docs/two.md'));
    const keys = [...html.matchAll(/data-timeline-key="([0-9a-f]{12})"/g)].map(m => m[1]);
    expect(keys).toEqual((await listTimelines(fx.repo, 'docs/two.md')).timelines.map(t => t.key));
  });
});

describe('the API', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => { t = await makeApp(fx.repo); });
  const url = (rel: string, q = '') => `/api/timeline/${t.repos[0]!.id}/${rel}${q}`;

  it('sends the file as a download', async () => {
    const res = await t.send('POST', url('docs/two.md', '?n=2&format=svg&scheme=light'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="two-2.svg"');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toContain('<svg');
  });
  it('makes HTML by default', async () => {
    const res = await t.send('POST', url('docs/one.md'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  });
  it('needs the session and a same-origin POST, and a GET is not an export', async () => {
    expect((await t.app.request(`http://${HOST}${url('docs/one.md')}`, { method: 'POST', headers: { Host: HOST, Origin: `http://${HOST}` } })).status).toBe(401);
    expect((await t.app.request(`http://${HOST}${url('docs/one.md')}`, { method: 'POST', headers: { Host: HOST } })).status).toBeGreaterThanOrEqual(400);
    expect((await t.app.request(`http://${HOST}${url('docs/one.md')}`, { method: 'POST', headers: { Host: HOST, Cookie: `lore_session=${t.session}` } })).status).toBe(403);
    expect((await t.get(url('docs/one.md'))).status).toBeGreaterThanOrEqual(400);
  });
  it('refuses a stale request with 409, and accepts the key the page was drawn with', async () => {
    const keys = (await listTimelines(fx.repo, 'docs/two.md')).timelines.map(x => x.key);
    expect((await t.send('POST', url('docs/two.md', `?n=1&key=${keys[0]}`))).status).toBe(200);
    const stale = await t.send('POST', url('docs/two.md', `?n=1&key=${keys[1]}`));
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { error: string }).error).toMatch(/has changed/);
  });
  it('says what is wrong in words', async () => {
    const say = async (rel: string, q: string) => { const r = await t.send('POST', url(rel, q)); return [r.status, ((await r.json()) as { error: string }).error] as const; };
    expect(await say('docs/one.md', '?format=pdf')).toEqual([400, 'format must be html, svg or png']);
    expect(await say('docs/one.md', '?scheme=blue')).toEqual([400, 'scheme must be auto, light or dark']);
    expect((await say('docs/two.md', ''))[0]).toBe(400);               // which one?
    expect((await say('docs/two.md', '?n=7'))[0]).toBe(404);
    expect((await say('docs/none.md', ''))[0]).toBe(404);
    expect((await say('docs/mixed.md', '?n=1'))[0]).toBe(422);
    expect((await say('docs/page.html', ''))[0]).toBe(400);
  });
  it('will not reach outside the repository, even through a link', async () => {
    const res = await t.send('POST', url('../outside/secret.md'));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(await res.text()).not.toContain('<svg');
  });
});
