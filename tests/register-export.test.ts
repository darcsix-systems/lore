import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { HOST, makeApp, makeFixture, type Fixture } from './helpers.ts';
import { standaloneRegister, registerFileName } from '../src/server/render/register/standalone.ts';
import { exportTimeline, listTimelines, pickTimeline } from '../src/server/timelines.ts';
import { registerCssFor, registerDarkOverrides } from '../src/shared/registerCss.ts';

const SMALL = `id: ctrl
title: Control & <Status>
bits: 16
fields:
  - { name: EN, bits: 1, type: control, attr: RW }
  - { name: MODE, bits: 3, type: control, value: 5 }
  - { bits: 4 }
  - { name: DIV, bits: 8, color: "#0a8" }
`;
const OTHER = 'title: Second\nfields:\n  - { name: A, bits: 8 }\n';
const BROKEN = 'fields:\n  - { name: A, bits: 0 }\n';
const md = (...blocks: string[]) => `# Doc\n\n${blocks.map(b => `\`\`\`register\n${b}\`\`\`\n`).join('\ntext between\n\n')}`;
const adoc = (...blocks: string[]) => `= Doc\n\n${blocks.map(b => `[source,register]\n----\n${b}----\n`).join('\ntext between\n\n')}`;

let fx: Fixture;
beforeAll(() => {
  fx = makeFixture({
    'docs/one.md': md(SMALL),
    'docs/two.md': md(SMALL, OTHER),
    'docs/none.md': '# No diagrams here',
    'docs/mixed.md': md(BROKEN, SMALL),
    'docs/plan.adoc': adoc(SMALL, OTHER),
    'docs/all.md': '# All\n\n```timeline\nrows:\n  - milestones: [{ name: M, date: 2026-02-01 }]\n```\n\n```timing\nsignals:\n  - { name: A, wave: "0 1" }\n```\n\n```register\nfields:\n  - { name: A, bits: 8 }\n```\n',
  });
  writeFileSync(path.join(fx.outside, 'secret.md'), md(SMALL));
});
afterAll(() => fx.cleanup());

describe('standalone register files', () => {
  const html = standaloneRegister(SMALL, 'html');
  const svg = standaloneRegister(SMALL, 'svg');
  it('makes a page that needs nothing else, with a transparent background and no colour-scheme', () => {
    expect(html.text).toMatch(/^<!doctype html>/);
    expect(html.text).toContain('background:transparent');
    expect(html.text).not.toMatch(/<script|<link|<img|@import|url\(\s*["']?https?:|src="https?:|href="https?:/i);
    expect(html.text).not.toMatch(/<meta[^>]*color-scheme|[\s;{]color-scheme\s*:/);
    expect(html.text).toContain('<title>Control &amp; &lt;Status&gt;</title>');
    expect(html.text).toContain('prefers-color-scheme:dark');
  });
  it('fixes the scheme with the palette for it', () => {
    const dark = standaloneRegister(SMALL, 'html', { scheme: 'dark' }).text;
    const light = standaloneRegister(SMALL, 'html', { scheme: 'light' }).text;
    expect(dark).not.toContain('prefers-color-scheme');
    expect(dark).toContain('--tm-c0:#8fc7f2');
    expect(light).toContain('--tm-c0:#2f78b5');
  });
  it('makes an SVG with its style sheet inside, no variables, and nothing that runs', () => {
    expect(svg.contentType).toBe('image/svg+xml; charset=utf-8');
    expect(svg.text).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    expect(svg.text).toContain('<g class="register">');
    expect(svg.text).not.toMatch(/<script|<foreignObject|<image|\son[a-z]+=/i);
    expect(svg.text).not.toMatch(/var\(|--tm-/);
    expect(svg.text).toContain('style="color:#00aa88"');
  });
  const xmllint = (() => { try { execFileSync('xmllint', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } })();
  it.skipIf(!xmllint)('makes an SVG that is well-formed XML, even with hostile text', () => {
    const evil = standaloneRegister(`title: ${JSON.stringify('<![CDATA[ ]]> & </style><script>x</script>')}\nfields:\n  - { name: ${JSON.stringify('a&b <c> "d"')}, bits: 4, attr: ${JSON.stringify('l<>&')} }\n`, 'svg');
    for (const file of [svg, evil]) expect(() => execFileSync('xmllint', ['--noout', '-'], { input: file.text, stdio: 'pipe' })).not.toThrow();
  });
  it('writes the colours out for each scheme, and says only what differs for dark under the media query', () => {
    expect(registerCssFor('pastel', 'light')).toContain('.tm-c0{color:#2f78b5}');
    expect(registerCssFor('pastel', 'dark')).toContain('.tm-c0{color:#8fc7f2}');
    expect(svg.text.match(/@media \(prefers-color-scheme:dark\)/g)).toHaveLength(1);
    expect(registerDarkOverrides('pastel')).toContain('fill:#e2e8f0');
    for (const scheme of ['light', 'dark'] as const) for (const p of ['pastel', 'vivid'] as const) expect(registerCssFor(p, scheme)).not.toMatch(/var\(|--tm-/);
  });
  it('refuses a diagram with a mistake, and names files with safe characters', () => {
    expect(() => standaloneRegister(BROKEN, 'svg')).toThrow(/whole number/);
    expect(registerFileName('Ctrl regs', 'ctrl', 'svg')).toBe('ctrl-regs-ctrl.svg');
    expect(registerFileName('', '', 'html')).toBe('register.html');
  });
});

describe('finding and exporting register diagrams', () => {
  it('lists them in order from 1, in Markdown and AsciiDoc, apart from the other kinds', async () => {
    const m = await listTimelines(fx.repo, 'docs/two.md', 'r', 'register');
    expect(m.timelines.map(t => [t.number, t.id, t.title])).toEqual([[1, 'ctrl', 'Control & <Status>'], [2, '', 'Second']]);
    expect((await listTimelines(fx.repo, 'docs/plan.adoc', 'r', 'register')).timelines).toHaveLength(2);
    for (const kind of ['timeline', 'timing', 'register'] as const) expect((await listTimelines(fx.repo, 'docs/all.md', 'r', kind)).timelines, kind).toHaveLength(1);
    const mixed = (await listTimelines(fx.repo, 'docs/mixed.md', 'r', 'register')).timelines;
    expect(mixed.map(t => [t.number, !!t.error])).toEqual([[1, true], [2, false]]);
  });
  it('says "register diagram" in what it refuses', async () => {
    expect(() => pickTimeline([], undefined, 'register')).toThrow(/no register diagram/);
    const two = (await listTimelines(fx.repo, 'docs/two.md', 'r', 'register')).timelines;
    expect(() => pickTimeline(two, undefined, 'register')).toThrow(/2 register diagrams/);
    await expect(listTimelines(fx.repo, '../outside/secret.md', 'r', 'register')).rejects.toThrow(/leaves the repository/);
  });
  it('writes the chosen one, named after the document and id, and refuses a stale page', async () => {
    const out = await exportTimeline(fx.repo, 'docs/two.md', 'ctrl', 'svg', 'auto', 'r', undefined, 'register');
    expect(out.filename).toBe('two-ctrl.svg');
    const { timelines } = await listTimelines(fx.repo, 'docs/two.md', 'r', 'register');
    await expect(exportTimeline(fx.repo, 'docs/two.md', '2', 'html', 'auto', 'r', timelines[0]!.key, 'register')).rejects.toMatchObject({ status: 409, message: expect.stringContaining('register diagram may not be') });
  });
});

describe('the API and the command line', () => {
  let t: Awaited<ReturnType<typeof makeApp>>;
  beforeAll(async () => { t = await makeApp(fx.repo); });
  const url = (rel: string, q = '') => `/api/register/${t.repos[0]!.id}/${rel}${q}`;
  it('sends the file as a download, and needs the session', async () => {
    const res = await t.send('POST', url('docs/two.md', '?n=2&format=svg&scheme=light'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toBe('attachment; filename="two-2.svg"');
    expect(await res.text()).toContain('class="register"');
    expect((await t.app.request(`http://${HOST}${url('docs/one.md')}`, { method: 'POST', headers: { Host: HOST, Origin: `http://${HOST}` } })).status).toBe(401);
    expect((await t.get(url('docs/one.md'))).status).toBeGreaterThanOrEqual(400);
  });
  const built = (() => { try { execFileSync('test', ['-f', 'dist/server/exportCli.mjs']); return true; } catch { return false; } })();
  it.skipIf(!built)('lists and exports from lore export', () => {
    const run = (...args: string[]) => spawnSync('node', ['bin/lore.mjs', 'export', path.join(fx.repo, 'docs/two.md'), ...args], { encoding: 'utf8' });
    const list = run('--list-registers');
    expect(list.status).toBe(0);
    expect(list.stdout).toContain('1\tctrl\tControl & <Status>');
    expect(run('--register', '2', '--format', 'pdf').status).toBe(2);
    expect(run('--register', '1', '--timing', '1').status).toBe(2);
  });
});
