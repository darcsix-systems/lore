import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync, chmodSync, statSync } from 'node:fs';
import { parseImageFolder } from '../src/shared/imageFolder.ts';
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

  it('keeps the file mode', async () => {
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
    const writers = /\b(writeFile|appendFile|mkdir|rename|unlink|rm|copyFile|createWriteStream|symlink|truncate|open)(Sync)?\b/;
    const offenders = files.filter(f => {
      if (allowed.has(f)) return false;
      const imports = [...rf(new URL(`../src/server/${f}`, import.meta.url), 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'node:fs(?:\/promises)?'/g)].map(m => m[1]!);
      return imports.some(list => list.split(',').some(n => writers.test(n.trim().split(/\s+as\s+/)[0]!)));
    });
    expect(offenders).toEqual([]);
  });
});
