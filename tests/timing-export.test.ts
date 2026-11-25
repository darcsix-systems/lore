import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { HOST, makeApp, makeFixture, type Fixture } from './helpers.ts';
import { standaloneTiming, timingFileName } from '../src/server/render/timing/standalone.ts';
import { ExportError, exportTimeline, listTimelines, pickTimeline } from '../src/server/timelines.ts';
import { timingCssFor, timingDarkOverrides } from '../src/shared/timingCss.ts';
import { resolveCssVars } from '../src/shared/timelineCss.ts';

const SMALL = `id: write
title: Write & <Read>
signals:
  - { name: clk, clock: rising }
  - { name: D, type: data, wave: "x [A] . x" }
  - { name: E, wave: "0 1 . 0", color: "#0a8" }
regions: ["1..3: SETUP"]
marks: [clk@1]
arrows: ["D@1 -> E@2: go"]
legend: [{ mark: true, text: edge }]
`;
const OTHER = 'title: Second\nsignals:\n  - { name: A, wave: "0 1" }\n';
const BROKEN = 'signals:\n  - { name: A, wave: "0 q" }\n';
const md = (...blocks: string[]) => `# Doc\n\n${blocks.map(b => `\`\`\`timing\n${b}\`\`\`\n`).join('\ntext between\n\n')}`;
const adoc = (...blocks: string[]) => `= Doc\n\n${blocks.map(b => `[source,timing]\n----\n${b}----\n`).join('\ntext between\n\n')}`;

let fx: Fixture;
beforeAll(() => {
  fx = makeFixture({
    'docs/one.md': md(SMALL),
    'docs/two.md': md(SMALL, OTHER),
    'docs/same.md': md(SMALL, SMALL),
    'docs/none.md': '# No diagrams here',
    'docs/mixed.md': md(BROKEN, SMALL),
    'docs/plan.adoc': adoc(SMALL, OTHER),
    'docs/both.md': '# Both\n\n```timeline\nrows:\n  - milestones: [{ name: M, date: 2026-02-01 }]\n```\n\n```timing\nsignals:\n  - { name: A, wave: "0 1" }\n```\n',
  });
  writeFileSync(path.join(fx.outside, 'secret.md'), md(SMALL));
});
afterAll(() => fx.cleanup());

describe('standalone timing files', () => {
  const html = standaloneTiming(SMALL, 'html');
  const svg = standaloneTiming(SMALL, 'svg');
  it('makes a page that needs nothing else, with a transparent background and no colour-scheme', () => {
    expect(html.text).toMatch(/^<!doctype html>/);
    expect(html.text).toContain('background:transparent');
    expect(html.text).not.toMatch(/<script|<link|<img|@import|url\(\s*["']?https?:|src="https?:|href="https?:/i);
    expect(html.text).not.toMatch(/<meta[^>]*color-scheme|[\s;{]color-scheme\s*:/);
    expect(html.text).toContain('<title>Write &amp; &lt;Read&gt;</title>');
  });
  it('follows the viewer by default, or fixes the scheme, with the palette for it', () => {
    expect(html.text).toContain('prefers-color-scheme:dark');
    const dark = standaloneTiming(SMALL, 'html', { scheme: 'dark' }).text;
    const light = standaloneTiming(SMALL, 'html', { scheme: 'light' }).text;
    expect(dark).not.toContain('prefers-color-scheme');
    expect(dark).toContain('--tm-c0:#8fc7f2');                // pastel sky for a dark page
    expect(light).toContain('--tm-c0:#2f78b5');               // deeper for a light one
  });
  it('makes an SVG with its style sheet inside, and nothing that runs', () => {
    expect(svg.contentType).toBe('image/svg+xml; charset=utf-8');
    expect(svg.text).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg.text).toContain('<g class="timing">');
    expect(svg.text).not.toMatch(/<script|<foreignObject|<image|\son[a-z]+=/i);
    expect(svg.text).not.toMatch(/var\(|--tm-/);
  });
  const xmllint = (() => { try { execFileSync('xmllint', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } })();
  it.skipIf(!xmllint)('makes an SVG that is well-formed XML, even with hostile text', () => {
    const evil = standaloneTiming(`title: ${JSON.stringify('<![CDATA[ ]]> & </style><script>x</script>')}\nsignals:\n  - { name: ${JSON.stringify('a&b <c> "d"')}, wave: "[x</text>&amp;]" }\nlegend: [${JSON.stringify('l<>&')}]\n`, 'svg');
    for (const file of [svg, evil]) expect(() => execFileSync('xmllint', ['--noout', '-'], { input: file.text, stdio: 'pipe' })).not.toThrow();
  });
  it('drops characters XML cannot hold', () => {
    const file = standaloneTiming('title: "a\\u0001b"\nsignals:\n  - { name: "x\\u000By", wave: "0" }\n', 'svg');
    expect(file.text).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
  });
  it('writes the colours out for each scheme, and says only what differs for dark under the media query', () => {
    const light = standaloneTiming(SMALL, 'svg', { scheme: 'light' }).text;
    const dark = standaloneTiming(SMALL, 'svg', { scheme: 'dark' }).text;
    const auto = svg.text;
    expect(light).toContain('.tm-c0{color:#2f78b5}');
    expect(dark).toContain('.tm-c0{color:#8fc7f2}');
    expect(auto.match(/@media \(prefers-color-scheme:dark\)/g)).toHaveLength(1);
    expect(auto.length).toBeLessThan(light.length * 1.3);
    expect(timingDarkOverrides('pastel')).toContain('fill:#e2e8f0');
    for (const scheme of ['light', 'dark'] as const) for (const p of ['pastel', 'vivid'] as const) expect(timingCssFor(p, scheme)).not.toMatch(/var\(|--tm-/);
  });
  it('keeps a chosen hex colour inline, and the same file for the same text', () => {
    expect(svg.text).toContain('style="color:#00aa88"');
    expect(standaloneTiming(SMALL, 'html').text).toBe(html.text);
  });
  it('refuses a diagram with a mistake, and names files with safe characters', () => {
    expect(() => standaloneTiming(BROKEN, 'svg')).toThrow(/"q" is not a wave entry/);
    expect(timingFileName('Bus plan', 'write', 'svg')).toBe('bus-plan-write.svg');
    expect(timingFileName('../../etc/passwd', '"><x>', 'html')).toBe('etc-passwd-x.html');
    expect(timingFileName('', '', 'html')).toBe('timing.html');
  });
  it('resolves variables the same way as for timelines', () => {
    expect(resolveCssVars('x{c:var(--tm-a,red)}', new Map())).toBe('x{c:red}');
  });
});

describe('finding timing diagrams in documents', () => {
  it('lists them in order from 1, in Markdown and AsciiDoc, and apart from timelines', async () => {
    const m = await listTimelines(fx.repo, 'docs/two.md', 'r', 'timing');
    expect(m.timelines.map(t => [t.number, t.id, t.title])).toEqual([[1, 'write', 'Write & <Read>'], [2, '', 'Second']]);
    expect((await listTimelines(fx.repo, 'docs/plan.adoc', 'r', 'timing')).timelines.map(t => t.number)).toEqual([1, 2]);
    const both = 'docs/both.md';
    expect((await listTimelines(fx.repo, both, 'r', 'timing')).timelines).toHaveLength(1);
    expect((await listTimelines(fx.repo, both, 'r', 'timeline')).timelines).toHaveLength(1);
  });
  it('keeps a mistake in the list, so the numbers match what the viewer shows', async () => {
    const { timelines } = await listTimelines(fx.repo, 'docs/mixed.md', 'r', 'timing');
    expect(timelines.map(t => [t.number, !!t.error])).toEqual([[1, true], [2, false]]);
  });
  it('says "timing diagram" in what it refuses', async () => {
    const { timelines } = await listTimelines(fx.repo, 'docs/none.md', 'r', 'timing');
    expect(() => pickTimeline(timelines, undefined, 'timing')).toThrow(/no timing diagram/);
    const two = (await listTimelines(fx.repo, 'docs/two.md', 'r', 'timing')).timelines;
    expect(() => pickTimeline(two, undefined, 'timing')).toThrow(/2 timing diagrams/);
    expect(() => pickTimeline(two, '9', 'timing')).toThrow(/no timing diagram number 9/);
    await expect(listTimelines(fx.repo, '../outside/secret.md', 'r', 'timing')).rejects.toThrow(/leaves the repository/);
  });
});

describe('exporting a timing diagram from a document', () => {
  it('writes the chosen one, named after the document and id', async () => {
    const out = await exportTimeline(fx.repo, 'docs/two.md', 'write', 'svg', 'auto', 'r', undefined, 'timing');
    expect(out.filename).toBe('two-write.svg');
    expect(out.text).toMatch(/aria-label="Write &#x26; Read"/);
    expect((await exportTimeline(fx.repo, 'docs/one.md', undefined, 'html', 'dark', 'r', undefined, 'timing')).filename).toBe('one-write.html');
    expect((await exportTimeline(fx.repo, 'docs/plan.adoc', '2', 'html', 'auto', 'r', undefined, 'timing')).text).toContain('Second');
  });
  it('is refused when the file has changed since the page was drawn', async () => {
    const { timelines } = await listTimelines(fx.repo, 'docs/two.md', 'r', 'timing');
    expect((await exportTimeline(fx.repo, 'docs/two.md', '2', 'html', 'auto', 'r', timelines[1]!.key, 'timing')).text).toContain('Second');
    await expect(exportTimeline(fx.repo, 'docs/two.md', '2', 'html', 'auto', 'r', timelines[0]!.key, 'timing')).rejects.toMatchObject({ status: 409, message: expect.stringContaining('timing diagram may not be') });
  });
  it('does not export a timeline when a timing diagram was asked for', async () => {
    await expect(exportTimeline(fx.repo, 'docs/one.md', undefined, 'html', 'auto', 'r', undefined, 'timeline')).rejects.toBeInstanceOf(ExportError);
  });
});

describe('the API', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => { t = await makeApp(fx.repo); });
  const url = (rel: string, q = '') => `/api/timing/${t.repos[0]!.id}/${rel}${q}`;

  it('sends the file as a download', async () => {
    const res = await t.send('POST', url('docs/two.md', '?n=2&format=svg&scheme=light'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="two-2.svg"');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.text()).toContain('class="timing"');
  });
  it('needs the session and a same-origin POST, and a GET is not an export', async () => {
    expect((await t.app.request(`http://${HOST}${url('docs/one.md')}`, { method: 'POST', headers: { Host: HOST, Origin: `http://${HOST}` } })).status).toBe(401);
    expect((await t.app.request(`http://${HOST}${url('docs/one.md')}`, { method: 'POST', headers: { Host: HOST, Cookie: `lore_session=${t.session}` } })).status).toBe(403);
    expect((await t.get(url('docs/one.md'))).status).toBeGreaterThanOrEqual(400);
  });
  it('refuses a stale request with 409, and says what is wrong in words', async () => {
    const keys = (await listTimelines(fx.repo, 'docs/two.md', 'r', 'timing')).timelines.map(x => x.key);
    expect((await t.send('POST', url('docs/two.md', `?n=1&key=${keys[0]}`))).status).toBe(200);
    expect((await t.send('POST', url('docs/two.md', `?n=1&key=${keys[1]}`))).status).toBe(409);
    const say = async (rel: string, q: string) => { const r = await t.send('POST', url(rel, q)); return [r.status, ((await r.json()) as { error: string }).error] as const; };
    expect(await say('docs/one.md', '?format=pdf')).toEqual([400, 'format must be html, svg or png']);
    expect((await say('docs/none.md', ''))[0]).toBe(404);
    expect((await say('docs/mixed.md', '?n=1'))[0]).toBe(422);
  });
  it('does not take a timeline for a timing diagram', async () => {
    expect((await t.send('POST', url('docs/both.md'))).status).toBe(200);      // the one timing block, though the page also has a timeline
    expect(((await (await t.send('POST', `/api/timeline/${t.repos[0]!.id}/docs/both.md`)).text())).includes('class="timeline"')).toBe(true);
  });
});
