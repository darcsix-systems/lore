import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { enginePath } from '../src/server/pdf/engine.ts';
import { exportDocument, type ExportOptions, type ExportRepo } from '../src/server/pdf/export.ts';
import { PdfError } from '../src/server/pdf/errors.ts';
import { buildPage, cssString } from '../src/server/pdf/page.ts';
import { loadPdfTeam } from '../src/server/pdf/team.ts';
import { RepoRegistry } from '../src/server/repos.ts';
import { git, makeApp } from './helpers.ts';

// These tests print real PDFs through the pinned engine, so they need it installed (./install.sh).
const haveEngine = existsSync(enginePath());
const suite = haveEngine ? describe : describe.skip;

const dirs: string[] = [];
const scratch = () => {
  const d = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'lore-pdf-')));
  dirs.push(d);
  return d;
};
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

const write = (root: string, files: Record<string, string>) => {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
};
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const commit = (root: string) => { git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'x'); };
const makeRepo = (files: Record<string, string>, opts: { id?: string; name?: string; tag?: string[] } = {}) => {
  const root = path.join(scratch(), opts.name ?? 'docs-checkout');
  mkdirSync(root, { recursive: true });
  write(root, { ...(opts.id ? { '.lore.yaml': `id: ${opts.id}\n` } : {}), ...files });
  git(root, 'init', '-q', '-b', 'main');
  commit(root);
  for (const t of opts.tag ?? []) git(root, 'tag', t);
  return root;
};
const open = async (root: string): Promise<ExportRepo> => {
  const reg = new RepoRegistry({ current: root });
  await reg.refresh();
  const r = reg.repos[0]!;
  return { name: r.name, root: r.root, hasId: r.hasId };
};
const NO_TEAM: ExportOptions['team'] = { organisation: null, logo: null };
const run = async (root: string, rel: string, o: Partial<ExportOptions> = {}) => exportDocument(await open(root), rel, { team: NO_TEAM, ...o });
const failure = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e as Error; } throw new Error('expected a failure'); };

interface Extract { pages: Array<{ text: string; items: Array<[string, number, number]> }>; info: Record<string, any>; custom: Record<string, string>; text: string }
async function extract(bytes: Uint8Array): Promise<Extract> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
  const pages: Extract['pages'] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    const real = (items as Array<{ str: string; transform: number[] }>).filter(i => i.str.trim());
    pages.push({ text: real.map(i => i.str).join(' '), items: real.map(i => [i.str, +i.transform[4]!.toFixed(1), +i.transform[5]!.toFixed(1)]) });
  }
  const meta = await doc.getMetadata();
  return { pages, info: meta.info as Record<string, any>, custom: ((c: unknown) => (c instanceof Map ? Object.fromEntries(c) : c ?? {}))((meta.info as any).Custom) as Record<string, string>, text: pages.map(p => p.text).join('\n') };
}

// Mermaid draws every diagram by itself when the page finishes loading, unless startOnLoad is already off. If our own
// setup waits for fonts first, a loaded machine can fire the load event in between, and the diagram is then drawn with
// the library's default theme and font while our own run() finds nothing to do. That made PDFs differ from run to run.
// It only shows under load, so the order is checked in the page itself.
describe('the contents of a document with footnotes', () => {
  const page = (headings: Array<{ id: string; text: string; level: number }>) => buildPage({
    title: 'T', html: '<h2 id="a">A</h2>', headings, team: NO_TEAM,
    prov: { repo: 'r', path: 'a.md', commit: 'a'.repeat(40), branch: 'main', tag: '', status: 'clean' },
  });
  it('leaves out the hidden "Footnotes" heading, which has nowhere to point to', () => {
    const html = page([{ id: 'a', text: 'A', level: 2 }, { id: 'footnote-label', text: 'Footnotes', level: 2 }]);
    expect(html).toContain('href="#a"');
    expect(html).not.toContain('footnote-label');
  });
  it('still lists a heading that the author called Footnotes', () => {
    expect(page([{ id: 'footnotes', text: 'Footnotes', level: 2 }])).toContain('href="#footnotes"');
  });
});

describe('the PDF page script', () => {
  const page = buildPage({
    title: 'T', html: '<pre class="mermaid">flowchart LR\n  A --> B</pre>', headings: [], team: NO_TEAM,
    prov: { repo: 'r', path: 'a.md', commit: 'a'.repeat(40), branch: 'main', tag: '', status: 'clean' },
  });
  const head = page.slice(0, page.indexOf('</head>'));
  const body = page.slice(page.indexOf('</head>'));
  it('turns off Mermaid\'s render-on-load in the head, straight after the library loads', () => {
    expect(head).toMatch(/mermaid\.min\.js[\s\S]*mermaid\.initialize\(\{[^}]*startOnLoad: false[^}]*theme: 'neutral'/);
  });
  it('leaves only the fonts and run() to the part that waits', () => {
    expect(body).not.toContain('mermaid.initialize');
    expect(body).toMatch(/document\.fonts\.load[\s\S]*mermaid\.run\(\)/);
  });
});

suite('a document with a footnote', () => {
  it('exports, with the note at the end and not in the contents', async () => {
    const root = makeRepo({ 'a.md': '# Notes\n\nA claim.[^1]\n\n## Second part\n\nMore text.\n\n[^1]: The source of the claim.\n' });
    const out = await run(root, 'a.md');
    const x = await extract(out.bytes);
    expect(x.text).toContain('The source of the claim.');
    expect(x.text).toContain('Contents');
    expect(x.text).toContain('Second part');
    expect(x.text).not.toMatch(/Footnotes/);          // the heading is hidden in print, and so is its place in the contents
  });
});

suite('PDF export', () => {
  describe('a clean Markdown document', () => {
    let root: string, out: Awaited<ReturnType<typeof run>>, x: Extract;
    beforeAll(async () => {
      root = makeRepo({
        'docs/guide.md': ['---', 'title: The Guide', '---', '', '# The Guide', '', 'Intro paragraph.', '', '## First part', '', 'Inline maths $x^2 + y^2$ here.', '',
          '```mermaid', 'flowchart LR', '  Alpha --> Beta', '```', '', '```ts', 'const answer: number = 42;', '```', '', '## Second part', '', '### Detail', '', 'More text with a [local link](other.md) and an [outside link](https://example.org/x).', ''].join('\n'),
        'docs/other.md': '# Other',
      }, { id: 'team-docs', name: 'checkout-folder', tag: ['v2.1', 'v2.1-rc'] });
      out = await run(root, 'docs/guide.md');
      x = await extract(out.bytes);
    });
    it('is clean and named after the document', () => {
      expect(out.prov.status).toBe('clean');
      expect(out.filename).toBe('guide.pdf');
    });
    it('has a cover, numbered contents, and the body', () => {
      expect(x.pages[0]!.text).toContain('The Guide');
      expect(x.pages[0]!.text).toContain('team-docs');
      expect(x.pages[1]!.text).toContain('Contents');
      expect(x.text).toContain('Intro paragraph.');
      const toc = x.pages[1]!.items.map(i => i[0]);
      expect(toc).toEqual(expect.arrayContaining(['First part', 'Second part', 'Detail']));
      // The numbers on the contents page are the pages the headings are really on.
      const pageOf = (h: string) => x.pages.findIndex((p, i) => i >= 2 && p.text.includes(h)) + 1;
      const numberFor = (h: string) => { const i = x.pages[1]!.items.findIndex(t => t[0] === h); return Number(x.pages[1]!.items.slice(i + 1).find(t => /^\d+$/.test(t[0]))![0]); };
      for (const h of ['First part', 'Second part', 'Detail']) expect(numberFor(h), h).toBe(pageOf(h));
    });
    it('draws maths, diagrams and highlighted code', () => {
      expect(x.text).toMatch(/Alpha/);
      expect(x.text).toMatch(/Beta/);
      expect(x.text).toContain('answer');
      expect(x.text).not.toContain('$');
      expect(x.text).toMatch(/x\s*\+\s*2\s*y/);
    });
    it('puts the audit trail on every page and in the metadata', () => {
      const sha = out.prov.commit;
      expect(sha).toMatch(/^[0-9a-f]{40}$/);
      for (const p of x.pages.slice(1)) expect(p.text).toContain(`team-docs · docs/guide.md · main · v2.1, v2.1-rc · ${sha.slice(0, 12)}`);
      expect(x.custom).toMatchObject({ LoreRepo: 'team-docs', LorePath: 'docs/guide.md', LoreCommit: sha, LoreBranch: 'main', LoreTag: 'v2.1, v2.1-rc', LoreStatus: 'clean' });
      expect(x.info.Title).toBe('The Guide');
      expect(x.info.Subject).toBe('team-docs/docs/guide.md');
    });
    it('uses the .lore.yaml id, not the folder name, and does not warn about it', () => {
      expect(out.prov.repo).toBe('team-docs');
      expect(out.warnings.join('\n')).not.toContain('.lore.yaml');
    });
    it('does not carry names, emails or URLs', () => {
      expect(x.text).not.toMatch(/@|https?:\/\/(?!example\.org)/);
      expect(JSON.stringify(x.custom)).not.toMatch(/@/);
      expect(x.info.Author ?? '').toBe('');
    });
    it('is tagged and has bookmarks', async () => {
      const doc = await pdfjs.getDocument({ data: new Uint8Array(out.bytes), verbosity: 0 }).promise;
      expect((await doc.getOutline())?.length).toBeGreaterThan(0);
      expect(Buffer.from(out.bytes).includes('/StructTreeRoot')).toBe(true);
    });
    it('exports the same layout every time', async () => {
      const again = await extract((await run(root, 'docs/guide.md')).bytes);
      expect(again.pages).toEqual(x.pages);
    });
  });

  describe('tags and branches', () => {
    it('leaves the tag blank when nothing points at the commit', async () => {
      const root = makeRepo({ 'a.md': '# A\n\ntext' }, { id: 'r', tag: [] });
      git(root, 'tag', 'old'); write(root, { 'b.md': 'more' }); commit(root);
      const out = await run(root, 'a.md');
      expect(out.prov.tag).toBe('');
      expect((await extract(out.bytes)).custom.LoreTag).toBe('');
    });
    it('says detached when HEAD is not on a branch', async () => {
      const root = makeRepo({ 'a.md': '# A\n\ntext' }, { id: 'r' });
      git(root, 'checkout', '-q', '--detach');
      expect((await run(root, 'a.md')).prov.branch).toBe('detached');
    });
  });

  describe('draft handling', () => {
    const base = { 'docs/a.md': '# A\n\ntext\n\n![pic](pic.png)\n', 'docs/pic.png': PNG as unknown as string, 'docs/b.adoc': '= B\n\ninclude::part.adoc[]\n', 'docs/part.adoc': 'included text', 'other/unrelated.md': '# U' };
    const fresh = () => {
      const root = makeRepo({}, { id: 'r' });
      write(root, { ...base, 'docs/pic.png': '' }); writeFileSync(path.join(root, 'docs/pic.png'), PNG);
      writeFileSync(path.join(root, '.gitignore'), 'ignored.png\n');
      commit(root);
      return root;
    };
    it('is clean when everything it uses is committed', async () => {
      expect((await run(fresh(), 'docs/a.md')).prov.status).toBe('clean');
    });
    it('is a draft, and says so on the page and in the metadata, when the document has uncommitted edits', async () => {
      const root = fresh();
      writeFileSync(path.join(root, 'docs/a.md'), '# A\n\nchanged\n');
      const out = await run(root, 'docs/a.md');
      const x = await extract(out.bytes);
      expect(out.prov.status).toBe('draft');
      expect(x.custom.LoreStatus).toBe('draft');
      expect(x.text).toContain('DRAFT');
      for (const p of x.pages.slice(1)) expect(p.text).toContain('DRAFT');
      expect(out.warnings.join('\n')).toContain('docs/a.md');
    });
    it('is a draft when an image it shows has changed', async () => {
      const root = fresh();
      writeFileSync(path.join(root, 'docs/pic.png'), Buffer.concat([PNG, Buffer.from('x')]));
      expect((await run(root, 'docs/a.md')).prov.status).toBe('draft');
    });
    it('is a draft when a file it includes has changed', async () => {
      const root = fresh();
      writeFileSync(path.join(root, 'docs/part.adoc'), 'edited include');
      expect((await run(root, 'docs/b.adoc')).prov.status).toBe('draft');
    });
    it('is a draft when it shows an image that is not committed, or is ignored', async () => {
      for (const name of ['new.png', 'ignored.png']) {
        const root = fresh();
        writeFileSync(path.join(root, '.gitignore'), 'docs/ignored.png\n');
        write(root, { 'docs/c.md': `# C\n\n![x](${name})\n` });
        writeFileSync(path.join(root, 'docs', name), PNG);
        git(root, 'add', '.gitignore', 'docs/c.md'); git(root, 'commit', '-q', '-m', 'doc only');   // the image is in no commit
        expect((await run(root, 'docs/c.md')).prov.status, name).toBe('draft');
      }
    });
    it('is a draft when the document itself is untracked', async () => {
      const root = fresh();
      write(root, { 'docs/untracked.md': '# U\n' });
      expect((await run(root, 'docs/untracked.md')).prov.status).toBe('draft');
    });
    it('ignores changes to files the document does not use', async () => {
      const root = fresh();
      writeFileSync(path.join(root, 'other/unrelated.md'), '# changed');
      expect((await run(root, 'docs/a.md')).prov.status).toBe('clean');
    });
    it('--strict refuses a draft and accepts a clean document', async () => {
      const root = fresh();
      expect((await run(root, 'docs/a.md', { strict: true })).prov.status).toBe('clean');
      writeFileSync(path.join(root, 'docs/a.md'), '# A\n\nchanged\n');
      const e = await failure(run(root, 'docs/a.md', { strict: true }));
      expect(e).toBeInstanceOf(PdfError);
      expect(e.message).toContain('--strict');
    });
  });

  describe('sources that cannot be identified', () => {
    it('refuses a folder that is not a git repository', async () => {
      const root = path.join(scratch(), 'plain'); mkdirSync(root); write(root, { 'a.md': '# A' });
      const e = await failure(exportDocument({ name: 'plain', root, hasId: false }, 'a.md', { team: NO_TEAM }));
      expect(e).toBeInstanceOf(PdfError);
      expect(e.message).toContain('not a git repository');
    });
    it('refuses a repository with no commits', async () => {
      const root = path.join(scratch(), 'empty'); mkdirSync(root); write(root, { 'a.md': '# A' });
      git(root, 'init', '-q', '-b', 'main');
      expect((await failure(exportDocument({ name: 'empty', root, hasId: false }, 'a.md', { team: NO_TEAM }))).message).toContain('no commits');
    });
    it('warns, but exports, when the repo has no .lore.yaml id', async () => {
      const root = makeRepo({ 'a.md': '# A\n\ntext' }, { name: 'Some Folder' });
      const out = await run(root, 'a.md');
      expect(out.prov.repo).toBe('Some Folder');
      expect(out.warnings.join('\n')).toContain('no .lore.yaml id');
    });
  });

  describe('what the document may reach', () => {
    it('does not load remote images, and says which', async () => {
      const root = makeRepo({ 'a.md': '# A\n\n![t](https://tracker.example.net/p.png)\n' }, { id: 'r' });
      const out = await run(root, 'a.md');
      expect(out.warnings.join('\n')).toContain('tracker.example.net');
      expect((await extract(out.bytes)).text).toContain('remote image blocked');
    });
    it('does not embed files outside the repo, through ../ or a symlink', async () => {
      const parent = scratch();
      writeFileSync(path.join(parent, 'secret.png'), PNG);
      const root = path.join(parent, 'repo'); mkdirSync(root);
      write(root, { 'a.md': '# A\n\n![up](../secret.png)\n\n![link](leak.png)\n' });
      symlinkSync(path.join(parent, 'secret.png'), path.join(root, 'leak.png'));
      git(root, 'init', '-q', '-b', 'main'); commit(root);
      const out = await run(root, 'a.md');
      const w = out.warnings.join('\n');
      expect(w).toContain('Image not found: ../secret.png');
      expect(w).toContain('Image not found: leak.png');
      expect(Buffer.from(out.bytes).includes('/Subtype /Image')).toBe(false);
    });
    it('shows text from a hostile title and path without it taking effect', async () => {
      const root = makeRepo({ 'x"</style><script>window.__pwned=1</script>.md': '# Title </style><script>document.title="pwn"</script> "quoted" \\ back\n\n## Sec\n\ntext' }, { id: 'r' });
      const out = await run(root, 'x"</style><script>window.__pwned=1</script>.md');
      const x = await extract(out.bytes);
      expect(x.pages[1]!.text).toContain('</style><script>window.__pwned=1</script>');   // shown literally in the footer
      expect(x.pages[0]!.text).toContain('Title "quoted" \\ back');   // quotes and backslashes survive; the markup in the title was removed by the sanitiser
    });
    it('keeps a stylesheet string from ending its style element', () => {
      const s = cssString('a</style><script>x</script>" \\ & \n b');
      expect(s).not.toMatch(/[<>&]/);
      expect(s.startsWith('"')).toBe(true);
      expect(s.endsWith('"')).toBe(true);
      expect(s.slice(1, -1)).not.toMatch(/["\n]/);
    });
    it('refuses paths that leave the repo, and files that are not documents', async () => {
      const root = makeRepo({ 'a.md': '# A', 'data.json': '{}' }, { id: 'r' });
      expect((await failure(run(root, '../etc/passwd'))).message).toBeTruthy();
      expect((await failure(run(root, 'data.json'))).message).toContain('Only Markdown');
      expect((await failure(run(root, 'missing.md')))).toBeInstanceOf(PdfError);
    });
  });

  describe('standalone HTML', () => {
    const html = (extra = '') => `<!doctype html><html><head><meta charset="utf-8"><title>Release Notes</title><link rel="stylesheet" href="site.css">
<style>body{font-family:Georgia,serif}</style><script>document.write('<p>SCRIPT RAN</p>')</script></head><body><h1>Release Notes</h1><p>Plain body text.</p>
<img src="https://tracker.example.net/t.png" alt="remote"><img src="logo.png" alt="local">${extra}</body></html>`;
    const fresh = () => {
      const root = makeRepo({ 'notes.html': html(), 'site.css': 'h1 { color: #7a1f5c }' }, { id: 'r' });
      writeFileSync(path.join(root, 'logo.png'), PNG); commit(root);
      return root;
    };
    it('shows the document as authored, with scripts off and no cover or contents', async () => {
      const out = await run(fresh(), 'notes.html');
      const x = await extract(out.bytes);
      expect(x.pages).toHaveLength(1);
      expect(x.text).toContain('Plain body text.');
      expect(x.text).not.toContain('SCRIPT RAN');
      expect(x.text).not.toContain('Contents');
      expect(x.text).toContain(`r · notes.html · main · ${out.prov.commit.slice(0, 12)}`);
      expect(x.custom).toMatchObject({ LoreRepo: 'r', LorePath: 'notes.html', LoreStatus: 'clean' });
      expect(x.info.Title).toBe('Release Notes');
    });
    it('warns about blocked remote resources and about fonts that come from the computer', async () => {
      const out = await run(fresh(), 'notes.html');
      expect(out.warnings.join('\n')).toContain('Blocked: tracker.example.net');
      expect(out.warnings.join('\n')).toMatch(/fonts from the computer \(.+\)/);
    });
    it('is a draft when a stylesheet it loads has changed', async () => {
      const root = fresh();
      writeFileSync(path.join(root, 'site.css'), 'h1 { color: red }');
      const out = await run(root, 'notes.html');
      expect(out.prov.status).toBe('draft');
      expect((await extract(out.bytes)).text).toContain('DRAFT');
    });
    it('does not read files outside the repo through the page', async () => {
      const parent = scratch();
      writeFileSync(path.join(parent, 'outside.css'), 'body{}');
      const root = path.join(parent, 'repo'); mkdirSync(root);
      write(root, { 'a.html': '<!doctype html><title>t</title><link rel="stylesheet" href="../outside.css"><p>hi</p>' });
      git(root, 'init', '-q', '-b', 'main'); commit(root);
      const out = await run(root, 'a.html');
      expect(out.warnings.join('\n')).toContain('Blocked');
      expect(out.prov.status).toBe('clean');
    });
  });

  describe('the cover', () => {
    it('shows the organisation and logo from the team config, and nothing else configurable', async () => {
      const dir = scratch();
      const team = path.join(dir, 'team.yaml');
      writeFileSync(team, 'pdf:\n  organisation: Acme Ltd\n  logo: pdf-style/../themes/../engine.json\n');
      const bad = await loadPdfTeam(team, path.resolve('.'));
      expect(bad.logo).toBeNull();
      expect(bad.problems.join()).toContain('SVG, PNG or JPEG');
      writeFileSync(team, 'pdf:\n  organisation: Acme Ltd\n  logo: ../../etc/hostname\n');
      expect((await loadPdfTeam(team, path.resolve('.'))).problems.join()).toMatch(/inside the tool folder|not found/);
      const withLogo = path.join(dir, 'tool'); mkdirSync(path.join(withLogo, 'assets'), { recursive: true });
      writeFileSync(path.join(withLogo, 'assets/logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
      writeFileSync(team, 'pdf:\n  organisation: Acme Ltd\n  logo: assets/logo.svg\n');
      const t = await loadPdfTeam(team, withLogo);
      expect(t.organisation).toBe('Acme Ltd');
      expect(t.logo?.dataUri).toMatch(/^data:image\/svg\+xml;base64,/);
      const root = makeRepo({ 'a.md': '# A\n\n## B\n\ntext' }, { id: 'r' });
      const x = await extract((await run(root, 'a.md', { team: t })).bytes);
      expect(x.pages[0]!.text).toContain('Acme Ltd');
    });
    it('puts the logo at the left by default, or the right when asked, and refuses another word', async () => {
      const dir = scratch();
      const tool = path.join(dir, 'tool'); mkdirSync(path.join(tool, 'assets'), { recursive: true });
      writeFileSync(path.join(tool, 'assets/logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
      const team = path.join(dir, 'team.yaml');
      const load = async (extra: string) => { writeFileSync(team, `pdf:\n  logo: assets/logo.svg\n${extra}`); return loadPdfTeam(team, tool); };
      expect((await load('')).logo?.position).toBe('left');
      expect((await load('  logo-position: right\n')).logo?.position).toBe('right');
      const odd = await load('  logo-position: centre\n');
      expect(odd.logo?.position).toBe('left');
      expect(odd.problems.join()).toContain('logo-position must be left or right');
      const prov = { status: 'clean', repo: 'r', document: 'a.md', branch: 'main', commit: 'abc', tag: null } as never;
      const page = (t: Awaited<ReturnType<typeof load>>) => buildPage({ title: 'A', html: '<h1>A</h1>', headings: [], prov, team: t });
      expect(page(await load('  logo-position: right\n'))).toContain('class="logo right"');
      expect(page(await load(''))).toContain('class="logo"');
    });
  });

  describe('independence from screen settings', () => {
    it('does not read themes, user settings or repo config in the PDF code', () => {
      const files = readdirSync('src/server/pdf').map(f => path.join('src/server/pdf', f));
      for (const f of files) {
        const src = readFileSync(f, 'utf8');
        expect(src, f).not.toMatch(/themes?(\.ts|\/)|userconfig|UserConfig|\.docs\.yaml'\)|readRepoConfig/);
        expect(src, f).not.toMatch(/\bthemes\b.*from|from.*\bthemes\b/);
      }
      expect(readFileSync('pdf-style/official.css', 'utf8')).not.toContain('--t-');
    });
    it('gives the same PDF whatever theme the person or the team has chosen', async () => {
      const root = makeRepo({ 'a.md': '# A\n\n## B\n\n```ts\nconst x = 1;\n```\n\ntext **bold**\n' }, { id: 'r' });
      const dir = scratch();
      const teamLight = path.join(dir, 'light.yaml'); writeFileSync(teamLight, 'theme:\n  default: modern-light\n');
      const [a, b] = [
        await makeApp(root, { theme: { teamFile: teamLight } }),
        await makeApp(root, { user: {} }),
      ];
      await b.send('PUT', '/api/theme/selection', { id: 'modern-dark' });
      const post = (t: typeof a) => t.send('POST', '/api/pdf/r/a.md');
      const [ra, rb] = [await post(a), await post(b)];
      expect(ra.status).toBe(200); expect(rb.status).toBe(200);
      const [xa, xb] = [await extract(new Uint8Array(await ra.arrayBuffer())), await extract(new Uint8Array(await rb.arrayBuffer()))];
      expect(xa.pages).toEqual(xb.pages);
      expect(xa.custom).toEqual(xb.custom);
      expect(xa.info.Title).toBe(xb.info.Title);
    });
  });

  describe('the API', () => {
    it('returns a PDF with its status and warnings, and needs a same-origin request', async () => {
      const root = makeRepo({ 'a.md': '# A\n\ntext' }, { name: 'Plain Name' });
      const t = await makeApp(root);
      const id = t.repos[0]!.id;
      expect((await t.app.request(`http://127.0.0.1:4321/api/pdf/${id}/a.md`, { method: 'POST', headers: { Host: '127.0.0.1:4321', Cookie: `lore_session=${t.session}` } })).status).toBe(403);
      expect((await t.get(`/api/pdf/${id}/a.md`)).status).toBeGreaterThanOrEqual(400);     // GET is not an export
      const res = await t.send('POST', `/api/pdf/${id}/a.md`);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/pdf');
      expect(res.headers.get('content-disposition')).toBe('attachment; filename="a.pdf"');
      expect(res.headers.get('x-lore-status')).toBe('clean');
      expect(JSON.parse(decodeURIComponent(res.headers.get('x-lore-warnings')!)).join()).toContain('no .lore.yaml id');
      expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    });
    it('explains refusals as JSON', async () => {
      const root = path.join(scratch(), 'plain'); mkdirSync(root); write(root, { 'a.md': '# A', 'x.txt': 'x' });
      const t = await makeApp(root);
      const id = t.repos[0]!.id;
      const notGit = await t.send('POST', `/api/pdf/${id}/a.md`);
      expect(notGit.status).toBe(422);
      expect((await notGit.json() as any).error).toContain('not a git repository');
      expect((await t.send('POST', `/api/pdf/${id}/x.txt`)).status).toBe(400);
      expect((await t.send('POST', `/api/pdf/${id}/missing.md`)).status).toBe(404);
      expect((await t.send('POST', '/api/pdf/nope/a.md')).status).toBe(404);
    });
    it('does not write into the docs repo', async () => {
      const root = makeRepo({ 'a.md': '# A\n\ntext' }, { id: 'r' });
      const t = await makeApp(root);
      await t.send('POST', '/api/pdf/r/a.md');
      expect(git(root, 'status', '--porcelain')).toBe('');
    });
  });

  describe('layout reference', () => {
    // Text and positions of the sample docs, captured on Linux with the pinned engine. A change here
    // means the PDF layout changed. If that was intended, regenerate with UPDATE_GOLDEN=1 npx vitest run tests/pdf.test.ts
    const norm = (s: string) => s.replace(/[0-9a-f]{12,40}/g, 'HASH');
    const snapshot = (x: Extract) => x.pages.map(p => ({ items: p.items.map(([s, px, py]) => [norm(s), px, py]) }));
    for (const file of ['README.md', 'guide/architecture.adoc']) {
      it(`${file} keeps its layout`, async () => {
        const root = path.join(scratch(), 'sample-docs');
        cpSync('tests/fixtures/sample-docs', root, { recursive: true });
        git(root, 'init', '-q', '-b', 'main'); commit(root);
        const got = snapshot(await extract((await run(root, file)).bytes));
        const golden = path.join('tests/golden', `${file.replace(/[^\w.-]/g, '_')}.json`);
        if (process.env.UPDATE_GOLDEN) { writeFileSync(golden, JSON.stringify(got)); return; }
        const want = JSON.parse(readFileSync(golden, 'utf8')) as typeof got;
        expect(got.length).toBe(want.length);
        got.forEach((page, i) => {
          expect(page.items.map(t => t[0]), `page ${i + 1} text`).toEqual(want[i]!.items.map(t => t[0]));
          page.items.forEach((t, j) => {
            expect(Math.abs((t[1] as number) - (want[i]!.items[j]![1] as number)), `page ${i + 1} item ${j} x`).toBeLessThan(0.6);
            expect(Math.abs((t[2] as number) - (want[i]!.items[j]![2] as number)), `page ${i + 1} item ${j} y`).toBeLessThan(0.6);
          });
        });
      });
    }
  });
});
