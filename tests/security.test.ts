import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { HOST, PORT, commitAll, link, makeApp, makeFixture, type Fixture } from './helpers.ts';

let fx: Fixture;
let t: Awaited<ReturnType<typeof makeApp>>;

beforeAll(async () => {
  fx = makeFixture({
    'docs/a.md': '# A\n\ntext',
    'docs/page.html': '<!doctype html><html><head><title>Page</title><script>alert(1)</script></head><body><h1>Hi</h1></body></html>',
    'docs/style.css': 'body{color:red}',
    'docs/app.js': 'alert(1)',
    'docs/logo.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    'docs/notes.txt': 'plain',
    '.git-like/x.md': '# x',
  });
  link(path.join(fx.outside, 'secret.txt'), path.join(fx.repo, 'docs/leak.txt'));
  link(path.join(fx.outside, 'secret.png'), path.join(fx.repo, 'docs/leak.png'));
  link(path.join(fx.outside, 'secret.md'), path.join(fx.repo, 'docs/leak.md'));
  link(fx.outside, path.join(fx.repo, 'docs/leakdir'));
  link(path.join(fx.repo, 'docs/a.md'), path.join(fx.repo, 'docs/inside-link.md'));
  commitAll(fx.repo);
  t = await makeApp(fx.repo);
});
afterAll(() => fx.cleanup());

const id = () => t.repos[0]!.id;

describe('session and headers', () => {
  it('rejects requests without the session cookie', async () => {
    for (const url of ['/api/repos', `/api/doc/${id()}/docs/a.md`, `/api/tree/${id()}`, '/api/theme']) {
      const res = await t.app.request(`http://${HOST}${url}`, { headers: { Host: HOST } });
      expect(res.status, url).toBe(401);
    }
  });
  it('rejects a wrong cookie and a wrong login token', async () => {
    const bad = await t.app.request(`http://${HOST}/api/repos`, { headers: { Host: HOST, Cookie: 'docs_session=nope' } });
    expect(bad.status).toBe(401);
    const login = await t.app.request(`http://${HOST}/?t=wrong`, { headers: { Host: HOST } });
    expect(login.status).toBe(401);
    expect(login.headers.get('set-cookie')).toBeNull();
  });
  it('a valid login link sets an HttpOnly, SameSite=Strict cookie and redirects', async () => {
    const fresh = await makeApp(fx.repo);
    const res = await fresh.app.request(`http://${HOST}/?t=${fresh.token}`, { headers: { Host: HOST } });
    expect(res.status).toBe(302);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(res.headers.get('location')).toBe('/');
  });
  it('the login link works once, and the cookie is not the link secret', async () => {
    const fresh = await makeApp(fx.repo);
    const first = await fresh.app.request(`http://${HOST}/?t=${fresh.token}`, { headers: { Host: HOST } });
    const cookie = first.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`docs_session=${fresh.session}`);
    expect(cookie).not.toContain(fresh.token);
    const again = await fresh.app.request(`http://${HOST}/?t=${fresh.token}`, { headers: { Host: HOST } });
    expect(again.status).toBe(401);
    expect(again.headers.get('set-cookie')).toBeNull();
    expect(await again.text()).toContain('already been used');
  });
  it('the link secret cannot be used as a session cookie', async () => {
    const res = await t.app.request(`http://${HOST}/api/repos`, { headers: { Host: HOST, Cookie: `docs_session=${t.token}` } });
    expect(res.status).toBe(401);
  });
  it('an unused link expires', async () => {
    const { createApp } = await import('../src/server/app.ts');
    const { createThemeService } = await import('../src/server/themeSetup.ts');
    const { app } = createApp({ registry: t.registry, store: t.store, themes: await createThemeService({ configDir: fx.dir }), clientDir: new URL('../dist/client/', import.meta.url), port: () => PORT, token: 'x-token', linkLifetimeMs: -1 });
    const res = await app.request(`http://${HOST}/?t=x-token`, { headers: { Host: HOST } });
    expect(res.status).toBe(401);
    expect(await res.text()).toContain('expired');
  });
  it('refuses unexpected Host headers (DNS rebinding)', async () => {
    for (const host of ['evil.example', `evil.example:${PORT}`, '127.0.0.1', `127.0.0.1.evil.example:${PORT}`, '']) {
      const res = await t.app.request(`http://${HOST}/api/repos`, { headers: { Host: host, Cookie: `docs_session=${t.session}` } });
      expect(res.status, `Host: ${host}`).toBe(403);
    }
    expect((await t.get('/api/repos', { Host: `localhost:${PORT}` })).status).toBe(200);
  });
  it('refuses state-changing methods without a same-origin Origin', async () => {
    for (const origin of [undefined, 'http://evil.example', 'null', `http://${HOST}.evil.example`]) {
      const res = await t.app.request(`http://${HOST}/api/repos`, { method: 'POST', headers: { ...t.headers(), ...(origin ? { Origin: origin } : {}) } });
      expect(res.status, String(origin)).toBe(403);
    }
  });
  it('sends a CSP without inline scripts, and nosniff, on app pages', async () => {
    const res = await t.app.request(`http://${HOST}/nonexistent`, { headers: { Host: HOST } });
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
  it('does not allow cross-origin reads (no CORS headers)', async () => {
    const res = await t.get('/api/repos', { Origin: 'http://evil.example' });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('path handling', () => {
  const attacks = [
    '../outside/secret.txt', '..%2foutside%2fsecret.txt', '%2e%2e/outside/secret.md', '%2e%2e%2foutside%2fsecret.md',
    '..%5coutside%5csecret.md', 'docs/..%2f..%2foutside%2fsecret.md', '%2fetc%2fpasswd', 'docs/%00.md', 'C:%2fWindows%2fwin.ini',
    '.git/config', 'docs/../.git/HEAD', '.GIT/config', '%252e%252e/outside/secret.md',
  ];
  for (const kind of ['doc', 'asset']) {
    it(`/api/${kind} never serves anything outside the repo`, async () => {
      for (const a of attacks) {
        const res = await t.get(`/api/${kind}/${id()}/${a}`);
        const body = await res.text();
        expect(res.status, a).toBeGreaterThanOrEqual(400);
        expect(body, a).not.toContain('TOP-SECRET');
      }
    });
  }
  it('refuses symlinks that lead outside the repo', async () => {
    for (const p of ['docs/leak.md', 'docs/leak.png', 'docs/leakdir/secret.md', 'docs/leakdir/secret.png']) {
      for (const kind of ['doc', 'asset']) {
        const res = await t.get(`/api/${kind}/${id()}/${p}`);
        expect(res.status, `${kind} ${p}`).toBe(403);
        expect(await res.text()).not.toContain('TOP-SECRET');
      }
    }
  });
  it('follows symlinks that stay inside the repo', async () => {
    const res = await t.get(`/api/doc/${id()}/docs/inside-link.md`);
    expect(res.status).toBe(200);
  });
  it('rejects an unknown repo and malformed encodings', async () => {
    expect((await t.get('/api/doc/nope/docs/a.md')).status).toBe(404);
    expect((await t.get(`/api/doc/${id()}/%E0%A4%A`)).status).toBe(400);
  });
  it('the tree does not list symlinks, hidden folders or files outside the repo', async () => {
    const tree = JSON.stringify(await (await t.get(`/api/tree/${id()}`)).json());
    expect(tree).toContain('a.md');
    expect(tree).not.toContain('leak');
    expect(tree).not.toContain('git-like');
    expect(tree).not.toContain('secret');
  });
});

describe('served file types', () => {
  it('only serves images and PDFs as assets', async () => {
    expect((await t.get(`/api/asset/${id()}/docs/notes.txt`)).status).toBe(403);
    expect((await t.get(`/api/asset/${id()}/docs/app.js`)).status).toBe(403);
    expect((await t.get(`/api/asset/${id()}/docs/a.md`)).status).toBe(403);
  });
  it('serves SVG with a sandboxing CSP so it cannot run script when opened directly', async () => {
    const res = await t.get(`/api/asset/${id()}/docs/logo.svg`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('content-type')).toBe('image/svg+xml');
  });
});

describe('standalone HTML', () => {
  it('is not rendered inline: the API returns a frame URL', async () => {
    const body = await (await t.get(`/api/doc/${id()}/docs/page.html`)).json() as { kind: string; rawUrl: string; html?: string };
    expect(body.kind).toBe('html');
    expect(body.html).toBeUndefined();
    expect(body.rawUrl).toMatch(new RegExp(`^/raw/[\\w-]+/${id()}/docs/page\\.html$`));
  });
  it('is served sandboxed, script-free and with no remote loads', async () => {
    const { rawUrl } = await (await t.get(`/api/doc/${id()}/docs/page.html`)).json() as { rawUrl: string };
    const res = await t.app.request(`http://${HOST}${rawUrl}`, { headers: { Host: HOST } });   // no cookie needed
    expect(res.status).toBe(200);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain('sandbox');
    expect(csp).toContain("default-src 'none'");
    expect(csp).not.toContain('script-src');
    expect(csp).not.toMatch(/https?:/);
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(res.headers.get('content-type')).toContain('text/html');
  });
  it('rejects a wrong frame token, and serves no scripts', async () => {
    expect((await t.app.request(`http://${HOST}/raw/wrong/${id()}/docs/page.html`, { headers: { Host: HOST } })).status).toBe(403);
    const { rawUrl } = await (await t.get(`/api/doc/${id()}/docs/page.html`)).json() as { rawUrl: string };
    const js = await t.app.request(`http://${HOST}${rawUrl.replace('page.html', 'app.js')}`, { headers: { Host: HOST } });
    expect(js.status).toBe(403);
  });
  it('keeps frame paths inside the repo too', async () => {
    const { rawUrl } = await (await t.get(`/api/doc/${id()}/docs/page.html`)).json() as { rawUrl: string };
    const prefix = rawUrl.slice(0, rawUrl.indexOf(`/${id()}/`));
    for (const p of ['docs/leak.png', 'docs/leakdir/secret.png', '..%2foutside%2fsecret.png']) {
      const res = await t.app.request(`http://${HOST}${prefix}/${id()}/${p}`, { headers: { Host: HOST } });
      expect(res.status, p).toBeGreaterThanOrEqual(400);
      expect(await res.text()).not.toContain('TOP-SECRET');
    }
  });
  it('does not include the frame token in the main app responses', async () => {
    const res = await t.app.request(`http://${HOST}/nonexistent`, { headers: { Host: HOST } });
    expect(await res.text()).not.toMatch(/\/raw\//);
  });
});

describe('modified documents', () => {
  it('reports uncommitted edits', async () => {
    writeFileSync(path.join(fx.repo, 'docs/a.md'), '# A edited');
    await t.get(`/api/git/${id()}`);   // refresh the cache
    const doc = await (await t.get(`/api/doc/${id()}/docs/a.md`)).json() as { fileStatus: string };
    expect(doc.fileStatus).toBe('modified');
  });
});
