// `lore lsp` (PLAN.md section 11): framing, the follow hub, the language server, the follow routes, and the real process.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { HOST, makeApp, makeFixture, type Fixture } from './helpers.ts';
import { scratchDir } from './tmp.ts';
import { FollowHub } from '../src/server/follow.ts';
import { BodyError, Codes, FrameError, FrameReader, encode, type Message } from '../src/server/lsp/jsonrpc.ts';
import { LanguageServer, PROTOCOL_VERSION, serve } from '../src/server/lsp/server.ts';
import { RepoRegistry } from '../src/server/repos.ts';

const frame = (m: object) => encode({ jsonrpc: '2.0', ...m } as Message);

describe('framing', () => {
  const collect = () => {
    const got: Message[] = [], bad: BodyError[] = [];
    return { got, bad, reader: new FrameReader(m => got.push(m), e => bad.push(e)) };
  };

  it('reads messages split across chunks, and several in one chunk', () => {
    const { got, reader } = collect();
    const bytes = Buffer.concat([frame({ id: 1, method: 'a' }), frame({ method: 'b' })]);
    for (let i = 0; i < bytes.length; i += 3) reader.push(bytes.subarray(i, i + 3));
    reader.push(Buffer.concat([frame({ method: 'c' }), frame({ method: 'd' })]));
    expect(got.map(m => m.method)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('counts the length in bytes, not characters', () => {
    const { got, reader } = collect();
    reader.push(frame({ method: 'x', params: { text: 'naïve — 日本 🎉' } }));
    expect((got[0]!.params as { text: string }).text).toBe('naïve — 日本 🎉');
  });

  it('accepts a Content-Type header and header names in any case', () => {
    const { got, reader } = collect();
    const body = JSON.stringify({ jsonrpc: '2.0', method: 'y' });
    reader.push(Buffer.from(`content-length: ${body.length}\r\nContent-Type: application/vscode-jsonrpc; charset=utf-8\r\n\r\n${body}`));
    expect(got[0]!.method).toBe('y');
  });

  it('skips a body that is not a JSON-RPC message and reads the next one', () => {
    const { got, bad, reader } = collect();
    reader.push(Buffer.concat([Buffer.from('Content-Length: 5\r\n\r\n{nope'), frame({ jsonrpc: '1.0' }), frame({ method: 'ok' })]));
    expect(bad).toHaveLength(2);
    expect(got.map(m => m.method)).toEqual(['ok']);
  });

  it('refuses a header it cannot use, since it cannot find the next message', () => {
    expect(() => collect().reader.push(Buffer.from('Content-Type: x\r\n\r\n{}'))).toThrow(FrameError);
    expect(() => collect().reader.push(Buffer.from('Content-Length: -1\r\n\r\n'))).toThrow(FrameError);
    expect(() => collect().reader.push(Buffer.from('Content-Length: 99999999999\r\n\r\n'))).toThrow(FrameError);
    expect(() => collect().reader.push(Buffer.from('garbage\r\n\r\n'))).toThrow(FrameError);
    expect(() => collect().reader.push(Buffer.alloc(9000, 'a'))).toThrow(FrameError);
  });
});

describe('follow hub', () => {
  const doc = (n: number) => ({ uri: `file:///r/${n}.md`, repo: 'r', path: `${n}.md`, kind: 'markdown' as const, text: `# ${n}\n\ntext` });

  it('shows the first document opened until another is changed or moved in', () => {
    const hub = new FollowHub();
    expect(hub.state().doc).toBeNull();
    hub.open(doc(1)); hub.open(doc(2));
    expect(hub.state().doc).toMatchObject({ path: '1.md', line: 1, lines: 3 });
    hub.cursor(doc(2).uri, 3);
    expect(hub.state().doc).toMatchObject({ path: '2.md', line: 3 });
    hub.change(doc(1).uri, 'one line');
    expect(hub.state().doc).toMatchObject({ path: '1.md', lines: 1 });
  });

  it('moves the revision on for text, not for the cursor, and tells listeners about both', () => {
    const hub = new FollowHub();
    let calls = 0;
    const off = hub.subscribe(() => calls++);
    hub.open(doc(1));
    const rev = hub.state().doc!.rev;
    hub.cursor(doc(1).uri, 2);
    expect(hub.state().doc!.rev).toBe(rev);
    hub.change(doc(1).uri, 'new');
    expect(hub.state().doc!.rev).toBe(rev + 1);
    expect(calls).toBe(3);
    off(); hub.change(doc(1).uri, 'again');
    expect(calls).toBe(3);
  });

  it('falls back to another open document when the one shown is closed, and ignores unknown ones', () => {
    const hub = new FollowHub();
    hub.open(doc(1)); hub.open(doc(2));
    hub.change('file:///unknown.md', 'x'); hub.cursor('file:///unknown.md', 4);
    expect(hub.state().doc!.path).toBe('1.md');
    hub.close(doc(1).uri);
    expect(hub.state().doc!.path).toBe('2.md');
    hub.close(doc(2).uri);
    expect(hub.state().doc).toBeNull();
    expect(hub.select(doc(1).uri)).toBe(false);
  });

  it('reports the end', () => {
    const hub = new FollowHub();
    hub.end();
    expect(hub.state().ended).toBe(true);
  });
});

/** A server on in-memory streams, with a client that sends messages and waits for replies. */
function connect(registry: RepoRegistry, hub = new FollowHub()) {
  const input = new PassThrough(), output = new PassThrough();
  const logs: string[] = [];
  let previews = 0;
  const server = new LanguageServer({ registry, hub, version: '9.9.9', log: m => logs.push(m), openPreview: async () => `http://preview/${++previews}` });
  const exit = serve(input, output, server, m => logs.push(m));
  const replies: Message[] = [];
  const waiting = new Map<number | string | null, (m: Message) => void>();
  const reader = new FrameReader(m => { replies.push(m); const w = waiting.get(m.id ?? null); if (w) { waiting.delete(m.id ?? null); w(m); } }, () => undefined);
  output.on('data', (c: Buffer) => reader.push(c));
  let next = 1;
  const request = (method: string, params?: unknown) => new Promise<Message>(resolve => {
    const id = next++;
    waiting.set(id, resolve);
    input.write(frame({ id, method, params }));
  });
  const notify = (method: string, params?: unknown) => { input.write(frame({ method, params })); };
  return { input, hub, logs, exit, request, notify, replies, waiting };
}

describe('language server', () => {
  let fx: Fixture;
  let registry: RepoRegistry;
  const uri = (rel: string) => pathToFileURL(path.join(fx.repo, rel)).href;

  beforeAll(async () => {
    fx = makeFixture({ 'docs/a.md': '# A\n', 'docs/b.adoc': '= B\n', 'docs/c.txt': 'plain', 'other/x.md': '# X' });
    registry = new RepoRegistry({});
    await registry.refresh();
  });
  afterAll(() => fx.cleanup());

  it('refuses requests before initialize, then reports its protocol version and commands', async () => {
    const c = connect(registry);
    const early = await c.request('shutdown');
    expect(early.error?.code).toBe(Codes.ServerNotInitialized);
    const init = await c.request('initialize', { processId: null, rootUri: null, capabilities: {} });
    expect(init.result).toMatchObject({
      capabilities: { textDocumentSync: { openClose: true, change: 1 }, executeCommandProvider: { commands: ['lore.openPreview'] }, experimental: { lore: { protocolVersion: PROTOCOL_VERSION } } },
      serverInfo: { name: 'lore', version: '9.9.9' },
    });
    expect((await c.request('initialize', {})).error?.code).toBe(Codes.InvalidRequest);
  });

  it('follows Markdown and AsciiDoc documents in their git repo, and ignores other files and schemes', async () => {
    const c = connect(registry);
    await c.request('initialize', {});
    c.notify('initialized', {});
    c.notify('textDocument/didOpen', { textDocument: { uri: uri('docs/c.txt'), languageId: 'text', version: 1, text: 'plain' } });
    c.notify('textDocument/didOpen', { textDocument: { uri: 'untitled:Untitled-1', languageId: 'markdown', version: 1, text: '# u' } });
    c.notify('textDocument/didOpen', { textDocument: { uri: uri('docs/a.md'), languageId: 'markdown', version: 1, text: '# A\n' } });
    c.notify('textDocument/didChange', { textDocument: { uri: uri('docs/c.txt'), version: 2 }, contentChanges: [{ text: 'changed' }] });
    c.notify('textDocument/didChange', { textDocument: { uri: uri('docs/a.md'), version: 2 }, contentChanges: [{ text: '# A\n\nunsaved\n' }] });
    c.notify('lore/cursor', { textDocument: { uri: uri('docs/a.md') }, line: 2 });
    await c.request('shutdown');          // replies come in order, so everything before it has been handled
    const now = c.hub.current()!;
    expect(now.doc).toMatchObject({ path: 'docs/a.md', kind: 'markdown', text: '# A\n\nunsaved\n', line: 3 });
    expect(registry.repos.find(r => r.root === fx.repo)?.tier).toBe('session');
  });

  it('switches to an AsciiDoc document and back, and stops following a closed one', async () => {
    const c = connect(registry);
    await c.request('initialize', {});
    c.notify('textDocument/didOpen', { textDocument: { uri: uri('docs/a.md'), version: 1, text: '# A' } });
    c.notify('textDocument/didOpen', { textDocument: { uri: uri('docs/b.adoc'), version: 1, text: '= B' } });
    c.notify('lore/cursor', { textDocument: { uri: uri('docs/b.adoc') }, line: 0 });
    await c.request('shutdown');
    expect(c.hub.current()!.doc).toMatchObject({ path: 'docs/b.adoc', kind: 'asciidoc' });
    c.notify('textDocument/didClose', { textDocument: { uri: uri('docs/b.adoc') } });
    await c.request('workspace/executeCommand', { command: 'lore.openPreview', arguments: [] });
    expect(c.hub.current()!.doc.path).toBe('docs/a.md');
  });

  it('respects a .lore.yaml that limits the paths a repo shows', async () => {
    const scoped = makeFixture({ '.lore.yaml': 'id: scoped\npaths: ["docs/**"]\n', 'docs/in.md': '# in', 'notes/out.md': '# out' });
    try {
      const c = connect(registry);
      await c.request('initialize', {});
      const u = (rel: string) => pathToFileURL(path.join(scoped.repo, rel)).href;
      c.notify('textDocument/didOpen', { textDocument: { uri: u('notes/out.md'), version: 1, text: '# out' } });
      await c.request('shutdown');
      expect(c.hub.current()).toBeNull();
      c.notify('textDocument/didOpen', { textDocument: { uri: u('docs/in.md'), version: 1, text: '# in' } });
      await c.request('shutdown');
      expect(c.hub.current()!.doc).toMatchObject({ repo: 'scoped', path: 'docs/in.md' });
    } finally { scoped.cleanup(); }
  });

  it('opens a folder that is not a git repo as its own repo', async () => {
    const dir = scratchDir('lore-plain-');
    mkdirSync(path.join(dir, 'notes'));
    writeFileSync(path.join(dir, 'notes', 'n.md'), '# n');
    const c = connect(registry);
    await c.request('initialize', {});
    c.notify('textDocument/didOpen', { textDocument: { uri: pathToFileURL(path.join(dir, 'notes', 'n.md')).href, version: 1, text: '# n' } });
    await c.request('shutdown');
    const repo = registry.repos.find(r => r.id === c.hub.current()!.doc.repo)!;
    expect(repo.isGit).toBe(false);
    expect(c.hub.current()!.doc.path).toBe('n.md');
  });

  it('returns a new preview link each time, showing the document it names', async () => {
    const c = connect(registry);
    await c.request('initialize', {});
    c.notify('textDocument/didOpen', { textDocument: { uri: uri('docs/a.md'), version: 1, text: '# A' } });
    c.notify('textDocument/didOpen', { textDocument: { uri: uri('other/x.md'), version: 1, text: '# X' } });
    const one = await c.request('workspace/executeCommand', { command: 'lore.openPreview', arguments: [uri('other/x.md')] });
    const two = await c.request('workspace/executeCommand', { command: 'lore.openPreview' });
    expect(one.result).toEqual({ url: 'http://preview/1' });
    expect(two.result).toEqual({ url: 'http://preview/2' });
    expect(c.hub.current()!.doc.path).toBe('other/x.md');
  });

  it('answers mistakes with errors and carries on', async () => {
    const c = connect(registry);
    await c.request('initialize', {});
    expect((await c.request('textDocument/hover', {})).error?.code).toBe(Codes.MethodNotFound);
    expect((await c.request('workspace/executeCommand', { command: 'lore.nothing' })).error?.code).toBe(Codes.InvalidParams);
    c.notify('lore/cursor', { textDocument: { uri: uri('docs/a.md') }, line: -1 });
    c.notify('textDocument/didChange', { textDocument: { uri: uri('docs/a.md') }, contentChanges: [{ range: {}, text: 'x' }] });
    c.notify('$/cancelRequest', { id: 1 });
    c.input.write('Content-Length: 4\r\n\r\nnope');
    const ok = await c.request('shutdown');
    expect(ok.result).toBeNull();
    expect(c.replies.some(r => r.id === null && r.error?.code === Codes.ParseError)).toBe(true);
    expect(c.logs.some(l => l.includes('line must be'))).toBe(true);
  });

  it('exits with 0 after shutdown and exit, 1 for exit alone or a closed input', async () => {
    const a = connect(registry);
    await a.request('initialize', {});
    await a.request('shutdown');
    expect(a.hub.state().ended).toBe(true);
    a.notify('exit');
    expect(await a.exit).toBe(0);
    const b = connect(registry);
    await b.request('initialize', {});
    b.notify('exit');
    expect(await b.exit).toBe(1);
    const d = connect(registry);
    d.input.end();
    expect(await d.exit).toBe(1);
  });

  it('stops at a header it cannot read', async () => {
    const c = connect(registry);
    c.input.write('nonsense\r\n\r\n');
    expect(await c.exit).toBe(1);
    expect(c.logs.join('\n')).toMatch(/cannot read from the editor/);
  });
});

describe('follow routes', () => {
  let fx: Fixture;
  let t: Awaited<ReturnType<typeof makeApp>>;
  const hub = new FollowHub();

  beforeAll(async () => {
    fx = makeFixture({ 'docs/a.md': '# On disk\n', 'docs/img.png': 'x' });
    t = await makeApp(fx.repo, { follow: hub });
  });
  afterAll(() => fx.cleanup());

  it('has nothing to show until the editor opens a document', async () => {
    expect((await t.get('/api/follow/doc')).status).toBe(404);
  });

  it('renders the unsaved text through the usual pipeline, with source lines for scrolling', async () => {
    const repo = t.repos[0]!.id;
    hub.open({ uri: 'file:///a', repo, path: 'docs/a.md', kind: 'markdown', text: '# Unsaved\n\n<script>alert(1)</script>\n\nPara\n' });
    const res = await t.get('/api/follow/doc');
    expect(res.status).toBe(200);
    const body = await res.json() as { rev: number; doc: { title: string; html: string; path: string } };
    expect(body.rev).toBe(hub.state().doc!.rev);
    expect(body.doc).toMatchObject({ title: 'Unsaved', path: 'docs/a.md' });
    expect(body.doc.html).toContain('data-source-line="5"');
    expect(body.doc.html).not.toContain('<script');
  });

  it('refuses a document path that leads out of the repo', async () => {
    hub.open({ uri: 'file:///evil', repo: t.repos[0]!.id, path: '../outside/secret.md', kind: 'markdown', text: '# x' });
    hub.select('file:///evil');
    const res = await t.get('/api/follow/doc');
    expect(res.status).toBeGreaterThanOrEqual(400);
    hub.close('file:///evil');
  });

  it('needs the session cookie', async () => {
    for (const url of ['/api/follow/doc', '/api/follow/events']) {
      expect((await t.app.request(`http://${HOST}${url}`, { headers: { Host: HOST } })).status, url).toBe(401);
    }
  });

  it('streams the state, and closes the stream when the editor has gone', async () => {
    const own = new FollowHub();
    const app = await makeApp(fx.repo, { follow: own });
    own.open({ uri: 'file:///a', repo: app.repos[0]!.id, path: 'docs/a.md', kind: 'markdown', text: 'one\ntwo' });
    const res = await app.get('/api/follow/events');
    expect(res.headers.get('content-type')).toMatch(/text\/event-stream/);
    const reader = res.body!.getReader();
    const first = new TextDecoder().decode((await reader.read()).value);
    expect(JSON.parse(first.replace(/^data: /, ''))).toMatchObject({ doc: { path: 'docs/a.md', lines: 2, line: 1 }, ended: false });
    own.cursor('file:///a', 2);
    const second = new TextDecoder().decode((await reader.read()).value);
    expect(JSON.parse(second.replace(/^data: /, ''))).toMatchObject({ doc: { line: 2 } });
    own.end();
    let rest = '';
    for (;;) { const r = await reader.read(); if (r.done) break; rest += new TextDecoder().decode(r.value); }
    expect(rest).toContain('"ended":true');
  });

  it('is not there at all without lore lsp', async () => {
    const plain = await makeApp(fx.repo);
    expect((await plain.get('/api/follow/doc')).status).toBe(404);
  });

  it('makes extra one-time links that lead to the follow page, without spoiling the first', async () => {
    const fresh = await makeApp(fx.repo, { follow: new FollowHub() });
    const open = (secret: string) => fresh.app.request(`http://${HOST}/?t=${secret}`, { headers: { Host: HOST } });
    const a = fresh.newLink('/follow'), b = fresh.newLink('/follow');
    expect(a).not.toBe(b);
    const ra = await open(a);
    expect(ra.status).toBe(302);
    expect(ra.headers.get('location')).toBe('/follow');
    expect(ra.headers.get('set-cookie')).toMatch(/HttpOnly/);
    expect((await open(a)).status).toBe(401);
    expect((await open(b)).headers.get('location')).toBe('/follow');
    expect((await open(fresh.token)).headers.get('location')).toBe('/');
  });
});

describe('lore lsp, the process', () => {
  const built = existsSync('dist/server/lspCli.mjs') && existsSync('dist/client/index.html');
  let fx: Fixture;
  beforeAll(() => { fx = makeFixture({ 'guide.md': '# Guide\n\nsaved text\n' }); });
  afterAll(() => fx?.cleanup());

  it.skipIf(!built)('speaks only the protocol on standard output, serves the follow page, and exits cleanly', async () => {
    const child = spawn('node', ['bin/lore.mjs', 'lsp'], { env: { ...process.env, LORE_CONFIG_DIR: scratchDir('lore-cfg-') }, stdio: ['pipe', 'pipe', 'pipe'] });
    const replies = new Map<number, Message>();
    const waiters = new Map<number, (m: Message) => void>();
    let junk = '';
    const reader = new FrameReader(m => { if (typeof m.id === 'number') { replies.set(m.id, m); waiters.get(m.id)?.(m); } }, e => { junk += e.message; });
    child.stdout.on('data', (c: Buffer) => { try { reader.push(c); } catch (e) { junk += (e as Error).message; } });
    let stderr = '';
    child.stderr.on('data', (c: Buffer) => { stderr += c.toString(); });
    const exited = new Promise<number | null>(r => child.on('exit', code => r(code)));
    let id = 0;
    const request = (method: string, params?: unknown) => new Promise<Message>(resolve => { const n = ++id; waiters.set(n, resolve); child.stdin.write(frame({ id: n, method, params })); });
    const notify = (method: string, params?: unknown) => child.stdin.write(frame({ method, params }));

    const init = await request('initialize', { processId: process.pid, rootUri: null, capabilities: {} });
    expect(init.result).toMatchObject({ capabilities: { experimental: { lore: { protocolVersion: 1 } } } });
    const docUri = pathToFileURL(path.join(fx.repo, 'guide.md')).href;
    notify('initialized', {});
    notify('textDocument/didOpen', { textDocument: { uri: docUri, languageId: 'markdown', version: 1, text: '# Guide\n\nUNSAVED-EDIT\n' } });
    const preview = await request('workspace/executeCommand', { command: 'lore.openPreview', arguments: [docUri] });
    const url = new URL((preview.result as { url: string }).url);
    expect(url.hostname).toBe('127.0.0.1');

    const login = await fetch(url, { redirect: 'manual' });
    expect(login.status).toBe(302);
    expect(login.headers.get('location')).toBe('/follow');
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const page = await fetch(new URL('/follow', url), { headers: { Cookie: cookie } });
    expect(await page.text()).toContain('<div id="root">');
    const doc = await (await fetch(new URL('/api/follow/doc', url), { headers: { Cookie: cookie } })).json() as { doc: { html: string } };
    expect(doc.doc.html).toContain('UNSAVED-EDIT');
    expect((await fetch(url, { redirect: 'manual' })).status).toBe(401);

    await request('shutdown');
    notify('exit');
    expect(await exited).toBe(0);
    expect(junk).toBe('');
    expect(stderr).not.toMatch(/error/i);
  }, 30_000);

  it.skipIf(!built)('says how it is used, on standard error', async () => {
    const child = spawn('node', ['bin/lore.mjs', 'lsp', '--help']);
    let out = '', err = '';
    child.stdout.on('data', (c: Buffer) => { out += c; });
    child.stderr.on('data', (c: Buffer) => { err += c; });
    expect(await new Promise(r => child.on('exit', r))).toBe(0);
    expect(out).toBe('');
    expect(err).toMatch(/usage: lore lsp/);
  });
});
