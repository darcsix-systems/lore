import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync, chmodSync, statSync, mkdirSync, symlinkSync } from 'node:fs';
import { markdownTarget, parseImageFolder } from '../src/shared/imageFolder.ts';
import { commitAll, link, makeApp, makeFixture, git, HOST, type Fixture } from './helpers.ts';

// A tiny valid PNG and JPEG header, enough for signature checks.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20)]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

let fx: Fixture;
let t: Awaited<ReturnType<typeof makeApp>>;
const id = () => t.repos[0]!.id;
const src = (rel: string) => `/api/source/${id()}/${rel}`;
const read = (rel: string) => readFileSync(path.join(fx.repo, rel), 'utf8');
const put = (rel: string, body: unknown) => t.send('PUT', src(rel), body);
const load = async (rel: string) => (await (await t.get(src(rel))).json()) as { source: string; hash: string };
const upload = (rel: string, bytes: Buffer, name = 'shot.png', more: Record<string, string> = {}) =>
  t.app.request(`http://${HOST}/api/image/${id()}/${rel}`, { method: 'POST', headers: t.headers({ Origin: `http://${HOST}`, 'Content-Type': 'image/png', 'X-Lore-Filename': name, ...more }), body: new Uint8Array(bytes) });

beforeAll(async () => {
  fx = makeFixture({
    'docs/a.md': '# A\n\ntext\n',
    'docs/guide.adoc': '= Guide\n\ntext\n',
    'docs/page.html': '<html><title>x</title></html>',
    'docs/notes.txt': 'plain',
    'docs/script.js': 'x',
  });
  link(path.join(fx.outside, 'secret.md'), path.join(fx.repo, 'docs/leak.md'));
  link(path.join(fx.repo, 'docs/a.md'), path.join(fx.repo, 'docs/alias.md'));
  link(fx.outside, path.join(fx.repo, 'docs/leakdir'));
  commitAll(fx.repo);
  t = await makeApp(fx.repo);
});
afterAll(() => fx.cleanup());

describe('reading source', () => {
  it('returns text and a version hash', async () => {
    const r = await t.get(src('docs/a.md'));
    expect(r.status).toBe(200);
    const j = await r.json() as any;
    expect(j.source).toBe('# A\n\ntext\n');
    expect(j.kind).toBe('markdown');
    expect(j.hash).toMatch(/^[0-9a-f]{32}$/);
  });
  it('refuses HTML, other types, and anything outside the repo', async () => {
    for (const rel of ['docs/page.html', 'docs/notes.txt', 'docs/script.js', 'docs/leak.md', 'docs/leakdir/secret.md', '../outside/secret.md', '.git/config']) {
      const r = await t.get(src(rel));
      expect([400, 403, 404], rel).toContain(r.status);
      expect(await r.text()).not.toContain('TOP-SECRET');
    }
  });
});

describe('saving', () => {
  it('requires the session and the same-origin header', async () => {
    const noCookie = await t.app.request(`http://${HOST}${src('docs/a.md')}`, { method: 'PUT', headers: { Host: HOST, Origin: `http://${HOST}`, 'Content-Type': 'application/json' }, body: '{}' });
    expect(noCookie.status).toBe(401);
    const forged = await t.app.request(`http://${HOST}${src('docs/a.md')}`, { method: 'PUT', headers: t.headers({ Origin: 'http://evil.example', 'Content-Type': 'application/json' }), body: '{"source":"x","baseHash":"y"}' });
    expect(forged.status).toBe(403);
    const noOrigin = await t.app.request(`http://${HOST}${src('docs/a.md')}`, { method: 'PUT', headers: t.headers({ 'Content-Type': 'application/json' }), body: '{"source":"x","baseHash":"y"}' });
    expect(noOrigin.status).toBe(403);
    expect(read('docs/a.md')).toBe('# A\n\ntext\n');
  });

  it('writes the new text and returns the new version', async () => {
    const v = await load('docs/a.md');
    const r = await put('docs/a.md', { source: '# A\n\nchanged\n', baseHash: v.hash });
    expect(r.status).toBe(200);
    expect(read('docs/a.md')).toBe('# A\n\nchanged\n');
    expect(((await r.json()) as any).hash).toBe((await load('docs/a.md')).hash);
    expect(readdirSync(path.join(fx.repo, 'docs')).filter(f => f.endsWith('.tmp'))).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('keeps the file mode', async () => {
    chmodSync(path.join(fx.repo, 'docs/guide.adoc'), 0o640);
    const v = await load('docs/guide.adoc');
    await put('docs/guide.adoc', { source: '= Guide\n\nnew\n', baseHash: v.hash });
    expect(statSync(path.join(fx.repo, 'docs/guide.adoc')).mode & 0o777).toBe(0o640);
  });

  it('refuses to overwrite a file that changed on disk, and returns the current text', async () => {
    const v = await load('docs/a.md');
    writeFileSync(path.join(fx.repo, 'docs/a.md'), '# A\n\nsomeone else\n');
    const r = await put('docs/a.md', { source: 'mine', baseHash: v.hash });
    expect(r.status).toBe(409);
    const j = await r.json() as any;
    expect(j.conflict.source).toBe('# A\n\nsomeone else\n');
    expect(read('docs/a.md')).toBe('# A\n\nsomeone else\n');
    // Choosing to keep my version writes it.
    const forced = await put('docs/a.md', { source: 'mine\n', baseHash: v.hash, overwrite: true });
    expect(forced.status).toBe(200);
    expect(read('docs/a.md')).toBe('mine\n');
  });

  it('serialises concurrent saves: exactly one wins from the same base', async () => {
    const v = await load('docs/a.md');
    const results = await Promise.all([1, 2, 3, 4].map(n => put('docs/a.md', { source: `v${n}\n`, baseHash: v.hash })));
    expect(results.filter(r => r.status === 200)).toHaveLength(1);
    expect(results.filter(r => r.status === 409)).toHaveLength(3);
  });

  it('writes through a symlink inside the repo and keeps it a symlink', async () => {
    const v = await load('docs/alias.md');
    const r = await put('docs/alias.md', { source: 'via alias\n', baseHash: v.hash });
    expect(r.status).toBe(200);
    expect(lstatSync(path.join(fx.repo, 'docs/alias.md')).isSymbolicLink()).toBe(true);
    expect(read('docs/a.md')).toBe('via alias\n');
  });

  it('never writes outside the repo, into .git, or to other file types', async () => {
    const before = readFileSync(path.join(fx.outside, 'secret.md'), 'utf8');
    for (const rel of ['docs/leak.md', 'docs/leakdir/secret.md', '../outside/secret.md', '.git/config', 'docs/page.html', 'docs/notes.txt', 'docs/script.js', 'docs/new.md']) {
      const r = await put(rel, { source: 'PWNED', baseHash: 'x', overwrite: true });
      expect([400, 403, 404], rel).toContain(r.status);
    }
    expect(readFileSync(path.join(fx.outside, 'secret.md'), 'utf8')).toBe(before);
    expect(existsSync(path.join(fx.repo, 'docs/new.md'))).toBe(false);
    expect(read('docs/notes.txt')).toBe('plain');
  });

  it('rejects bad bodies', async () => {
    const v = await load('docs/guide.adoc');
    expect((await put('docs/guide.adoc', { source: 5, baseHash: v.hash })).status).toBe(400);
    expect((await put('docs/guide.adoc', { source: 'x' })).status).toBe(400);            // no base version
    expect((await put('docs/guide.adoc', { source: 'a\0b', baseHash: v.hash })).status).toBe(400);
    expect((await put('docs/guide.adoc', { source: 'x'.repeat(2_000_001), baseHash: v.hash })).status).toBe(400);
    const wrongType = await t.app.request(`http://${HOST}${src('docs/guide.adoc')}`, { method: 'PUT', headers: t.headers({ Origin: `http://${HOST}`, 'Content-Type': 'text/plain' }), body: 'x' });
    expect(wrongType.status).toBe(400);
  });

  it('is visible to git as a plain modification, and the tool ran no git write', async () => {
    expect(git(fx.repo, 'status', '--porcelain')).toContain('docs/');
    expect(git(fx.repo, 'log', '--oneline').trim().split('\n')).toHaveLength(1);
  });
});

describe('preview', () => {
  const preview = (rel: string, source: unknown) => t.send('POST', `/api/preview/${id()}/${rel}`, { source });
  it('renders unsaved text through the normal pipeline and sanitises it', async () => {
    const r = await preview('docs/a.md', '# Live\n\n<script>window.x=1</script>\n\nhello **there**\n');
    expect(r.status).toBe(200);
    const j = await r.json() as any;
    expect(j.title).toBe('Live');
    expect(j.html).toContain('<strong>there</strong>');
    expect(j.html).not.toContain('<script');
    expect(j.html).toMatch(/data-source-line="1"/);
  });
  it('does not touch the file', async () => {
    const before = read('docs/a.md');
    await preview('docs/a.md', '# Different\n');
    expect(read('docs/a.md')).toBe(before);
  });
  it('renders AsciiDoc and refuses include traversal', async () => {
    const r = await preview('docs/guide.adoc', '= T\n\ninclude::../../outside/secret.md[]\n\ninclude::/etc/passwd[]\n');
    expect(r.status).toBe(200);
    expect(await r.text()).not.toContain('TOP-SECRET');
  });
  it('refuses HTML documents and paths outside the repo', async () => {
    expect((await preview('docs/page.html', 'x')).status).toBe(403);
    expect([403, 404]).toContain((await preview('../outside/secret.md', 'x')).status);
    expect((await preview('docs/a.md', 5)).status).toBe(400);
  });
});

describe('pasted images', () => {
  it('saves next to the document and returns a relative path', async () => {
    const r = await upload('docs/a.md', PNG, 'My Screenshot.png');
    expect(r.status).toBe(200);
    const j = await r.json() as any;
    expect(j.relative).toBe('images/My-Screenshot.png');
    expect(j.path).toBe('docs/images/My-Screenshot.png');
    expect(readFileSync(path.join(fx.repo, j.path)).equals(PNG)).toBe(true);
  });
  it('never replaces an existing file', async () => {
    const again = await (await upload('docs/a.md', Buffer.concat([PNG, Buffer.from('2')]), 'My Screenshot.png')).json() as any;
    expect(again.relative).toBe('images/My-Screenshot-2.png');
    expect(readFileSync(path.join(fx.repo, 'docs/images/My-Screenshot.png')).equals(PNG)).toBe(true);
  });
  it('picks the extension from the bytes and sanitises the name', async () => {
    const j = await (await upload('docs/a.md', JPG, '../../../etc/passwd.svg')).json() as any;
    expect(j.relative).toBe('images/passwd.jpg');
    const k = await (await upload('docs/a.md', JPG, '<script>.png')).json() as any;
    expect(k.relative).toMatch(/^images\/script[\w-]*\.jpg$/);
  });
  it('refuses SVG, HTML and mislabelled content', async () => {
    for (const bytes of [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), Buffer.from('<html>'), Buffer.from('MZ....'), Buffer.alloc(0)]) {
      expect((await upload('docs/a.md', bytes, 'x.png')).status).toBe(400);
    }
  });
  it('refuses oversized images and non-document targets', async () => {
    expect((await upload('docs/a.md', Buffer.concat([PNG, Buffer.alloc(10_000_001)]))).status).toBe(400);
    expect((await upload('docs/page.html', PNG)).status).toBe(403);
    expect([403, 404]).toContain((await upload('../outside/secret.md', PNG)).status);
  });
  it('will not create folders through a symlink out of the repo', async () => {
    // The document sits beside a symlinked "images" folder that points outside the repo.
    const { writeFileSync: w, mkdirSync: mk, symlinkSync } = await import('node:fs');
    mk(path.join(fx.repo, 'trap'));
    w(path.join(fx.repo, 'trap/t.md'), '# t\n');
    symlinkSync(fx.outside, path.join(fx.repo, 'trap/images'));
    const r = await upload('trap/t.md', PNG, 'x.png');
    expect(r.status).toBe(403);
    expect(readdirSync(fx.outside).filter(f => f.endsWith('.png') && f !== 'secret.png')).toEqual([]);
  });
});

describe('images folder setting', () => {
  const setFolder = (folder: unknown) => t.send('PUT', '/api/settings/images', { folder });
  const reset = () => setFolder(null);

  it('accepts folders inside the repo and refuses anything that could leave it', () => {
    for (const ok of ['images', 'assets/img', '/assets', '/docs/media', ' images/ ']) expect(parseImageFolder(ok), ok).not.toBeNull();
    expect(parseImageFolder(' images/ ')).toBe('images');
    for (const bad of ['', ' ', '/', '..', '../x', 'a/../b', '/../x', './x', 'a//b', '.git', '/.git/hooks', 'a/.GIT', 'a\\b', 'C:/x', 'x\0y', 'a*b', 'a'.repeat(101), 5, null, undefined]) {
      expect(parseImageFolder(bad), String(bad)).toBeNull();
    }
  });
  it('starts at the default, and keeps a change in the person\'s own settings only', async () => {
    expect(await (await t.get('/api/settings/images')).json()).toEqual({ folder: 'images', default: 'images' });
    const r = await setFolder('/assets/pics');
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ folder: '/assets/pics', default: 'images' });
    expect(readFileSync(path.join(t.configDir, 'config.yaml'), 'utf8')).toContain('imageFolder: /assets/pics');
    expect(git(fx.repo, 'status', '--porcelain')).not.toMatch(/config\.yaml|assets/);
    await reset();
    expect(await (await t.get('/api/settings/images')).json()).toEqual({ folder: 'images', default: 'images' });
  });
  it('refuses bad folders and bad requests without changing anything', async () => {
    for (const bad of ['../outside', '/..', '.git', 'a\\b', '/']) expect((await setFolder(bad)).status, bad).toBe(400);
    expect((await setFolder(5)).status).toBe(400);
    expect(await (await t.get('/api/settings/images')).json()).toEqual({ folder: 'images', default: 'images' });
    const noOrigin = await t.app.request(`http://${HOST}/api/settings/images`, { method: 'PUT', headers: t.headers({ 'Content-Type': 'application/json' }), body: '{"folder":"x"}' });
    expect(noOrigin.status).toBe(403);
    const noCookie = await t.app.request(`http://${HOST}/api/settings/images`, { headers: { Host: HOST } });
    expect(noCookie.status).toBe(401);
  });
  it('saves pasted images where it says, with the right path to write in the document', async () => {
    await setFolder('media');
    const near = await (await upload('docs/a.md', PNG, 'near.png')).json() as any;
    expect(near).toMatchObject({ path: 'docs/media/near.png', relative: 'media/near.png' });
    await setFolder('/shared/pics');
    const root = await (await upload('docs/a.md', PNG, 'root.png')).json() as any;
    expect(root).toMatchObject({ path: 'shared/pics/root.png', relative: '../shared/pics/root.png' });
    expect(readFileSync(path.join(fx.repo, 'shared/pics/root.png')).equals(PNG)).toBe(true);
    await reset();
  });
  it('still cannot be pointed through a symlink that leaves the repo', async () => {
    const { symlinkSync, mkdirSync: mk } = await import('node:fs');
    mk(path.join(fx.repo, 'shared2'));
    symlinkSync(fx.outside, path.join(fx.repo, 'shared2/out'));
    await setFolder('/shared2/out');
    const r = await upload('docs/a.md', PNG, 'x.png');
    expect(r.status).toBe(403);
    expect(readdirSync(fx.outside).filter(f => f.endsWith('.png') && f !== 'secret.png')).toEqual([]);
    await reset();
  });
  it('ignores a hand-edited setting that is not acceptable', async () => {
    const { writeFileSync: w } = await import('node:fs');
    w(path.join(t.configDir, 'config.yaml'), 'imageFolder: ../../etc\n');
    expect(await (await t.get('/api/settings/images')).json()).toEqual({ folder: 'images', default: 'images' });
    await reset();
  });
});

describe('new documents', () => {
  const create = (p: unknown) => t.send('POST', `/api/files/${id()}`, { path: p });
  it('creates a small document and returns it ready to edit', async () => {
    const r = await create('guide/new-page_name.md');
    expect(r.status).toBe(200);
    const j = await r.json() as any;
    expect(j).toMatchObject({ path: 'guide/new-page_name.md', kind: 'markdown', source: '# New page name\n' });
    expect(read('guide/new-page_name.md')).toBe('# New page name\n');
    expect(j.hash).toBe((await load('guide/new-page_name.md')).hash);     // so the editor can save straight away
    const a = await (await create('guide/Deep/Setup.adoc')).json() as any;
    expect(a).toMatchObject({ path: 'guide/Deep/Setup.adoc', kind: 'asciidoc', source: '= Setup\n' });
  });
  it('shows up in the file tree and in search once it has text', async () => {
    const tree = JSON.stringify(await (await t.get(`/api/tree/${id()}`)).json());
    expect(tree).toContain('new-page_name.md');
  });
  it('never replaces an existing file, even a link', async () => {
    const before = read('docs/a.md');
    for (const p of ['docs/a.md', 'docs/guide.adoc', 'docs/alias.md', 'docs/leak.md']) expect((await create(p)).status, p).toBe(409);
    expect(read('docs/a.md')).toBe(before);
    expect(readFileSync(path.join(fx.outside, 'secret.md'), 'utf8')).toContain('TOP-SECRET');
  });
  it('accepts only .md and .adoc', async () => {
    for (const p of ['x.html', 'x.txt', 'x.js', 'x.markdown', 'noext', 'x.md.exe', 'x.MD.txt']) expect((await create(p)).status, p).toBe(400);
    expect((await create('upper.MD')).status).toBe(200);
  });
  it('refuses paths that leave the repo, hidden names, odd characters and Windows-reserved names', async () => {
    const bad = ['../x.md', 'a/../../x.md', '/abs.md', '.git/x.md', '.hidden.md', 'a/.hidden/x.md', 'a\\b.md', 'a:b.md', 'a*b.md', 'a?.md', 'a|b.md', 'a<b>.md',
      'a./x.md', 'a /x.md', 'a/ b.md', 'con.md', 'NUL.adoc', 'com1.md', 'lpt9.md', 'node_modules/x.md', 'a/dist/x.md', 'x\0y.md', 'a'.repeat(125) + '.md', ('d/'.repeat(160)) + 'x.md', '', '   ', 5, null];
    for (const p of bad) {
      const r = await create(p);
      expect([400, 403], String(p)).toContain(r.status);
    }
    expect(existsSync(path.join(fx.repo, '.git/x.md'))).toBe(false);
    expect(existsSync(path.join(fx.dir, 'x.md'))).toBe(false);
  });
  it('trims spaces around what was typed', async () => {
    expect(await (await create('  trimmed.md  ')).json()).toMatchObject({ path: 'trimmed.md' });
  });
  it('cannot be steered through a link out of the repo', async () => {
    expect((await create('docs/leakdir/planted.md')).status).toBe(403);
    expect(existsSync(path.join(fx.outside, 'planted.md'))).toBe(false);
    mkdirSync(path.join(fx.repo, 'hop'));
    symlinkSync(path.join(fx.outside), path.join(fx.repo, 'hop/portal'));
    expect((await create('hop/portal/deep/planted.md')).status).toBe(403);
    expect(readdirSync(fx.outside).sort()).not.toContain('deep');
  });
  it('needs the session and a same-origin request', async () => {
    const h = { 'Content-Type': 'application/json' };
    const noCookie = await t.app.request(`http://${HOST}/api/files/${id()}`, { method: 'POST', headers: { Host: HOST, Origin: `http://${HOST}`, ...h }, body: '{"path":"nope.md"}' });
    const forged = await t.app.request(`http://${HOST}/api/files/${id()}`, { method: 'POST', headers: t.headers({ Origin: 'http://evil.example', ...h }), body: '{"path":"nope.md"}' });
    const noOrigin = await t.app.request(`http://${HOST}/api/files/${id()}`, { method: 'POST', headers: t.headers(h), body: '{"path":"nope.md"}' });
    expect([noCookie.status, forged.status, noOrigin.status]).toEqual([401, 403, 403]);
    expect(existsSync(path.join(fx.repo, 'nope.md'))).toBe(false);
    expect((await t.send('POST', '/api/files/no-such-repo', { path: 'x.md' })).status).toBe(404);
  });
  it('refuses a path outside what the repo\'s .lore.yaml shows, because it could not be opened', async () => {
    const scoped = makeFixture({ '.lore.yaml': 'id: scoped\npaths: [docs]\n', 'docs/a.md': '# A\n', 'other/b.md': '# B\n' });
    const app = await makeApp(scoped.repo);
    const sid = app.repos[0]!.id;
    try {
      expect((await app.send('POST', `/api/files/${sid}`, { path: 'other/new.md' })).status).toBe(400);
      expect(existsSync(path.join(scoped.repo, 'other/new.md'))).toBe(false);
      expect((await app.send('POST', `/api/files/${sid}`, { path: 'docs/new.md' })).status).toBe(200);
      expect((await app.send('POST', `/api/rename/${sid}`, { from: 'docs/a.md', to: 'other/a.md' })).status).toBe(400);
      expect(existsSync(path.join(scoped.repo, 'docs/a.md'))).toBe(true);
    } finally { scoped.cleanup(); }
  });
});

describe('renaming documents', () => {
  const rename = (from: unknown, to: unknown) => t.send('POST', `/api/rename/${id()}`, { from, to });
  const seed = (rel: string, text = '# R\n') => { mkdirSync(path.dirname(path.join(fx.repo, rel)), { recursive: true }); writeFileSync(path.join(fx.repo, rel), text); };

  it.skipIf(process.platform === 'win32')('renames in place and moves into a new folder, keeping the content and the mode', async () => {
    seed('r/one.md', '# One\n\nbody\n'); chmodSync(path.join(fx.repo, 'r/one.md'), 0o640);
    const a = await rename('r/one.md', 'r/two.md');
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual({ path: 'r/two.md', from: 'r/one.md' });
    expect(existsSync(path.join(fx.repo, 'r/one.md'))).toBe(false);
    expect(read('r/two.md')).toBe('# One\n\nbody\n');
    expect(statSync(path.join(fx.repo, 'r/two.md')).mode & 0o777).toBe(0o640);
    expect((await rename('r/two.md', 'moved/deeper/three.md')).status).toBe(200);
    expect(read('moved/deeper/three.md')).toBe('# One\n\nbody\n');
  });
  it('is one file afterwards, not a copy', async () => {
    seed('r/solo.md');
    await rename('r/solo.md', 'r/solo2.md');
    expect(statSync(path.join(fx.repo, 'r/solo2.md')).nlink).toBe(1);
  });
  it('never replaces a file that is there, and leaves both untouched', async () => {
    seed('r/src.md', '# SRC\n'); seed('r/dst.md', '# DST\n');
    const r = await rename('r/src.md', 'r/dst.md');
    expect(r.status).toBe(409);
    expect(read('r/src.md')).toBe('# SRC\n');
    expect(read('r/dst.md')).toBe('# DST\n');
    expect((await rename('r/src.md', 'docs/leak.md')).status).toBe(409);
    expect(readFileSync(path.join(fx.outside, 'secret.md'), 'utf8')).toContain('TOP-SECRET');
  });
  it('keeps the extension, and refuses the same name', async () => {
    seed('r/ext.md');
    expect((await rename('r/ext.md', 'r/ext.adoc')).status).toBe(400);
    expect((await rename('r/ext.md', 'r/ext.txt')).status).toBe(400);
    expect((await rename('r/ext.md', 'r/ext')).status).toBe(400);
    expect((await rename('r/ext.md', 'r/ext.md')).status).toBe(400);
    expect(existsSync(path.join(fx.repo, 'r/ext.md'))).toBe(true);
  });
  it('allows a change of letter case', async () => {
    seed('r/case.md');
    expect((await rename('r/case.md', 'r/Case.md')).status).toBe(200);
    expect(readdirSync(path.join(fx.repo, 'r'))).toContain('Case.md');
    expect(readdirSync(path.join(fx.repo, 'r'))).not.toContain('case.md');
  });
  it('refuses to rename a link, a missing file, HTML, other types, or anything outside the repo', async () => {
    for (const from of ['docs/alias.md', 'docs/leak.md', 'docs/leakdir/secret.md', 'docs/nothing.md', 'docs/page.html', 'docs/notes.txt', '../outside/secret.md', '.git/config', 5, null]) {
      const r = await rename(from, 'r/target.md');
      expect([400, 403, 404], String(from)).toContain(r.status);
    }
    expect(existsSync(path.join(fx.repo, 'r/target.md'))).toBe(false);
    expect(lstatSync(path.join(fx.repo, 'docs/alias.md')).isSymbolicLink()).toBe(true);
    expect(readFileSync(path.join(fx.outside, 'secret.md'), 'utf8')).toContain('TOP-SECRET');
  });
  it('refuses new names that leave the repo or are not allowed', async () => {
    seed('r/dest.md');
    for (const to of ['../x.md', '/abs.md', '.git/x.md', '.hid.md', 'a\\b.md', 'con.md', 'node_modules/x.md', 'docs/leakdir/x.md', '', 5, null]) {
      const r = await rename('r/dest.md', to);
      expect([400, 403], String(to)).toContain(r.status);
    }
    expect(existsSync(path.join(fx.repo, 'r/dest.md'))).toBe(true);
    expect(existsSync(path.join(fx.outside, 'x.md'))).toBe(false);
  });
  it('a save and a rename of the same file do not interleave: the saved text moves with it', async () => {
    seed('r/race.md', '# Race\n');
    const v = await load('r/race.md');
    const [save, mv] = await Promise.all([put('r/race.md', { source: '# Saved\n', baseHash: v.hash }), rename('r/race.md', 'r/race2.md')]);
    expect([200, 404]).toContain(save.status);
    expect(mv.status).toBe(200);
    const text = read('r/race2.md');
    expect(['# Race\n', '# Saved\n']).toContain(text);
    expect(existsSync(path.join(fx.repo, 'r/race.md'))).toBe(false);
  });
  it('needs the session and a same-origin request', async () => {
    seed('r/auth.md');
    const h = { 'Content-Type': 'application/json' };
    const body = '{"from":"r/auth.md","to":"r/auth2.md"}';
    const a = await t.app.request(`http://${HOST}/api/rename/${id()}`, { method: 'POST', headers: { Host: HOST, Origin: `http://${HOST}`, ...h }, body });
    const b = await t.app.request(`http://${HOST}/api/rename/${id()}`, { method: 'POST', headers: t.headers({ Origin: 'http://evil.example', ...h }), body });
    expect([a.status, b.status]).toEqual([401, 403]);
    expect(existsSync(path.join(fx.repo, 'r/auth.md'))).toBe(true);
  });
});

describe('change stream', () => {
  it('reports the document version and sends the first event right away', async () => {
    const ac = new AbortController();
    const res = await t.app.request(`http://${HOST}/api/events/${id()}/docs/guide.adoc`, { headers: t.headers(), signal: ac.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    ac.abort(); await reader.cancel().catch(() => undefined);
    const data = JSON.parse(first.split('\n').find(l => l.startsWith('data:'))!.slice(5));
    expect(data.doc.hash).toBe((await load('docs/guide.adoc')).hash);
  });
  it('needs the session', async () => {
    const res = await t.app.request(`http://${HOST}/api/events/${id()}/docs/a.md`, { headers: { Host: HOST } });
    expect(res.status).toBe(401);
  });
});

describe('where the tool may write', () => {
  it('only write.ts, userconfig.ts and the PDF command line touch the file system for writing', async () => {
    const { readdirSync: ls, readFileSync: rf } = await import('node:fs');
    const files = (ls(new URL('../src/server', import.meta.url), { recursive: true }) as string[]).filter(f => f.endsWith('.ts'));
    const allowed = new Set(['write.ts', 'userconfig.ts', 'exportCli.ts']);
    // Anything that imports a writing function from node:fs is on the list; everything else only reads.
    const writers = /\b(writeFile|appendFile|mkdir|rename|link|unlink|rm|copyFile|createWriteStream|symlink|truncate|open)(Sync)?\b/;
    const offenders = files.filter(f => {
      if (allowed.has(f)) return false;
      const imports = [...rf(new URL(`../src/server/${f}`, import.meta.url), 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'node:fs(?:\/promises)?'/g)].map(m => m[1]!);
      return imports.some(list => list.split(',').some(n => writers.test(n.trim().split(/\s+as\s+/)[0]!)));
    });
    expect(offenders).toEqual([]);
  });
});

describe('a file that is not valid UTF-8', () => {
  it('is not opened for editing and is never overwritten with replacement characters', async () => {
    const bytes = Buffer.from([0x23, 0x20, 0x63, 0x61, 0x66, 0xe9, 0x0a]);       // "# caf\xe9\n" in Latin-1
    writeFileSync(path.join(fx.repo, 'docs/latin1.md'), bytes);
    expect((await t.get(src('docs/latin1.md'))).status).toBe(400);
    const r = await put('docs/latin1.md', { source: '# new\n', overwrite: true });
    expect(r.status).toBe(400);
    expect(readFileSync(path.join(fx.repo, 'docs/latin1.md')).equals(bytes)).toBe(true);
  });
});

describe('a link that leads into .git', () => {
  it('is not followed by an image paste or a new document', async () => {
    mkdirSync(path.join(fx.repo, 'sub'), { recursive: true });
    symlinkSync(path.join(fx.repo, '.git'), path.join(fx.repo, 'sub/images'));
    symlinkSync(path.join(fx.repo, '.git'), path.join(fx.repo, 'sub/gitlink'));
    writeFileSync(path.join(fx.repo, 'sub/page.md'), '# p\n');
    expect((await upload('sub/page.md', PNG)).status).toBe(403);
    expect((await t.send('POST', `/api/files/${id()}`, { path: 'sub/gitlink/new.md' })).status).toBeGreaterThanOrEqual(400);
    expect(readdirSync(path.join(fx.repo, '.git')).filter(f => f.endsWith('.png') || f === 'new.md')).toEqual([]);
  });
});

describe('image paths written into Markdown', () => {
  it('keep spaces and brackets from ending the link', () => {
    expect(markdownTarget('../my images/pic (1).png')).toBe('../my%20images/pic%20%281%29.png');
    expect(markdownTarget('images/pasted-1.png')).toBe('images/pasted-1.png');
  });
});

describe('renaming onto a link to itself', () => {
  it('does not replace the link', async () => {
    writeFileSync(path.join(fx.repo, 'docs/orig.md'), '# o\n');
    symlinkSync(path.join(fx.repo, 'docs/orig.md'), path.join(fx.repo, 'docs/twin.md'));
    const r = await t.send('POST', `/api/rename/${id()}`, { from: 'docs/orig.md', to: 'docs/twin.md' });
    expect(r.status).toBe(409);
    expect(lstatSync(path.join(fx.repo, 'docs/twin.md')).isSymbolicLink()).toBe(true);
    expect(existsSync(path.join(fx.repo, 'docs/orig.md'))).toBe(true);
  });
});

describe('image upload requests', () => {
  it('answer a malformed file name with a plain 400, not a 500', async () => {
    expect((await upload('docs/a.md', PNG, '%E0%A4%A')).status).toBe(400);
  });
  it('stop reading a body that has no length and is too big', async () => {
    const big = new ReadableStream<Uint8Array>({ pull(ctl) { ctl.enqueue(new Uint8Array(1_000_000)); } });
    const res = await t.app.request(`http://${HOST}/api/image/${id()}/docs/a.md`, {
      method: 'POST', headers: t.headers({ Origin: `http://${HOST}`, 'Content-Type': 'image/png' }), body: big, duplex: 'half',
    } as RequestInit);
    expect(res.status).toBe(400);
  });
});
