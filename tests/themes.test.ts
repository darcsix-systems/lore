import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GROUPS, TOKENS, contrastRatio, contrastReport, parseColor, validateCustomCss, validateThemeDef, validateTokenValue, specOf } from '../src/shared/theme.ts';
import { ThemeService, loadBuiltinThemes, resolveTheme } from '../src/server/themes.ts';
import { UserConfigStore, userConfigDir } from '../src/server/userconfig.ts';
import { parseArgs } from '../src/server/args.ts';
import { HOST, git, link, makeApp, makeFixture, commitAll, type Fixture } from './helpers.ts';

const themesDir = fileURLToPath(new URL('../themes/', import.meta.url));
const def = (over: Record<string, unknown> = {}) => ({ id: 'mine', name: 'Mine', mode: 'dark', tokens: {}, ...over });

let tmp: string;
beforeEach(() => { tmp = mkdtempSync(path.join(tmpdir(), 'lore-themes-')); });
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

async function service(opts: { team?: string | null; session?: string | null } = {}) {
  const builtin = await loadBuiltinThemes(themesDir);
  const store = new UserConfigStore(path.join(tmp, 'cfg'));
  return { svc: new ThemeService({ builtin, teamDefault: opts.team === undefined ? 'modern-dark' : opts.team, user: store, session: opts.session }), store, builtin };
}

describe('built-in themes', () => {
  it('define every token, and nothing else', async () => {
    for (const t of await loadBuiltinThemes(themesDir)) expect(Object.keys(t.tokens).sort(), t.id).toEqual(TOKENS.map(x => x.key).sort());
  });
  it('include a dark default and a light theme', async () => {
    const themes = await loadBuiltinThemes(themesDir);
    expect(themes.find(t => t.id === 'modern-dark')?.mode).toBe('dark');
    expect(themes.find(t => t.id === 'modern-light')?.mode).toBe('light');
  });
  it('every token belongs to a known group', () => { for (const t of TOKENS) expect(GROUPS as readonly string[]).toContain(t.group); });
  it('pass the contrast checks they are held to', async () => {
    for (const t of await loadBuiltinThemes(themesDir)) {
      const rows = contrastReport(t.tokens);
      expect(rows.length).toBeGreaterThan(20);
      const weak = rows.filter(r => r.ratio < 4.5).map(r => `${r.label} ${r.ratio.toFixed(2)}`);
      expect(weak, `${t.id}: ${weak.join(', ')}`).toEqual([]);
    }
  });
});

describe('validation', () => {
  it('accepts a normal theme', () => {
    expect(validateThemeDef(def({ tokens: { bg: '#101010', accent: 'rgb(10, 20, 30)', 'accent-soft': 'rgba(10, 20, 30, 0.2)', 'font-body': "Inter, 'Segoe UI', sans-serif", 'font-size': '17px', 'line-height': '1.7', 'content-width': '60rem' } })).ok).toBe(true);
  });
  it.each([
    ['an unknown token', { tokens: { nope: '#fff' } }],
    ['a url() colour', { tokens: { bg: 'url(https://evil.example/x)' } }],
    ['a declaration breaker', { tokens: { bg: 'red; } body { display:none' } }],
    ['a named colour', { tokens: { bg: 'red' } }],
    ['alpha on an opaque token', { tokens: { bg: 'rgba(0,0,0,0.5)' } }],
    ['channels out of range', { tokens: { bg: 'rgb(300, 0, 0)' } }],
    ['a font with braces', { tokens: { 'font-body': 'x} body{x:y' } }],
    ['a bad length', { tokens: { radius: '8' } }],
    ['a bad number', { tokens: { 'line-height': '9' } }],
    ['a non-string value', { tokens: { bg: 5 } }],
    ['a bad id', { id: '../evil' }],
    ['an uppercase id', { id: 'Mine' }],
    ['markup in the name', { name: '<b>x</b>' }],
    ['an unknown field', { extra: 1 }],
    ['a bad mode', { mode: 'sepia' }],
    ['tokens as an array', { tokens: [] }],
  ])('rejects %s', (_n, over) => { expect(validateThemeDef(def(over as Record<string, unknown>)).ok).toBe(false); });
  it('rejects non-objects', () => { for (const x of [null, 5, 'x', []]) expect(validateThemeDef(x).ok).toBe(false); });
  it('limits custom CSS', () => {
    expect(validateCustomCss('h1 { letter-spacing: 0.02em; }')).toBeNull();
    expect(validateCustomCss('a { background: url(data:image/png;base64,AAAA) }')).toBeNull();
    for (const bad of ['@import "x.css";', 'a { background: url(https://evil.example/x) }', 'a { background: url(x.png) }', '</style><script>', 'a { width: expression(alert(1)) }', 'a { x: javascript:y }', 'x'.repeat(30_000)]) expect(validateCustomCss(bad), bad.slice(0, 30)).not.toBeNull();
  });
  it('checks values per token type', () => {
    expect(validateTokenValue(specOf('bg')!, '#fff')).toBeNull();
    expect(validateTokenValue(specOf('bg')!, '#ggg')).not.toBeNull();
    expect(validateTokenValue(specOf('line-height')!, '1.5')).toBeNull();
  });
});

describe('contrast maths', () => {
  it('matches known WCAG values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
  it('lays translucent backgrounds over the page colour', () => {
    // 50% black over white is mid grey (#808080): black text on it is 5.3, white text 3.95.
    expect(contrastRatio('#000000', 'rgba(0,0,0,0.5)', '#ffffff')).toBeCloseTo(5.3, 1);
    expect(contrastRatio('#ffffff', 'rgba(255,255,255,0.5)', '#000000')).toBeCloseTo(3.95, 1);
    expect(contrastRatio('#000000', 'rgba(0,0,0,0.5)', '#000000')).toBeCloseTo(1, 1);
  });
  it('parses hex and rgb forms', () => {
    expect(parseColor('#abc')).toEqual({ r: 170, g: 187, b: 204, a: 1 });
    expect(parseColor('rgba(1, 2, 3, 0.5)')).toEqual({ r: 1, g: 2, b: 3, a: 0.5 });
    expect(parseColor('nonsense')).toBeNull();
  });
  it('flags unreadable combinations', () => {
    const rows = contrastReport({ bg: '#222222', surface: '#222222', text: '#2a2a2a', 'text-muted': '#2a2a2a', heading: '#fff', link: '#fff', accent: '#fff' });
    expect(rows.find(r => r.label === 'Body text on page')?.level).toBe('fail');
    expect(rows.find(r => r.label === 'Headings on page')?.level).toBe('AAA');
  });
});

describe('layers', () => {
  it('uses the built-in default when nothing else is set', async () => {
    const { svc } = await service({ team: null });
    const s = await svc.state();
    expect([s.current.id, s.source]).toEqual(['modern-dark', 'built-in']);
  });
  it('team default, then the person, then the session', async () => {
    const { svc } = await service({ team: 'modern-light' });
    expect(await svc.state()).toMatchObject({ source: 'team', current: { id: 'modern-light', mode: 'light' }, teamDefault: 'modern-light' });
    await svc.select('modern-dark');
    expect(await svc.state()).toMatchObject({ source: 'user', current: { id: 'modern-dark' }, selected: 'modern-dark' });
    const withSession = (await service({ team: 'modern-light', session: 'modern-dark' })).svc;
    await withSession.select(null);          // choosing clears any session override
    expect((await withSession.state()).source).toBe('team');
  });
  it('a session theme wins over the person until they choose in the app', async () => {
    const { svc, store } = await service({ team: 'modern-dark', session: 'modern-light' });
    await store.write({ theme: 'modern-dark' });
    expect(await svc.state()).toMatchObject({ source: 'session', current: { id: 'modern-light' } });
    await svc.select('modern-dark');
    expect(await svc.state()).toMatchObject({ source: 'user', session: null });
  });
  it('falls back, with a note, when a chosen theme is missing', async () => {
    const { svc, store } = await service({ team: 'modern-light' });
    await store.write({ theme: 'gone' });
    const s = await svc.state();
    expect(s.current.id).toBe('modern-light');
    expect(s.problems.join(' ')).toContain('"gone" was not found');
  });
  it('a partial theme takes the rest from the theme it extends', async () => {
    const { svc } = await service();
    await svc.save(def({ extends: 'modern-light', mode: 'light', tokens: { accent: '#aa0000' } }));
    await svc.select('mine');
    const { current } = await svc.state();
    expect(current.tokens.accent).toBe('#aa0000');
    expect(current.tokens.bg).toBe('#ffffff');
    expect(Object.keys(current.tokens).length).toBe(TOKENS.length);
  });
  it('a theme with no parent starts from the built-in theme of its mode', async () => {
    const { svc } = await service();
    await svc.save(def({ id: 'paper', mode: 'light', tokens: { bg: '#fafafa' } }));
    const { resolved } = await svc.get('paper');
    expect(resolved.tokens.bg).toBe('#fafafa');
    expect(resolved.tokens.text).toBe((await loadBuiltinThemes(themesDir)).find(t => t.id === 'modern-light')!.tokens.text);
  });
  it('themes can extend other personal themes, and custom CSS accumulates', async () => {
    const { svc } = await service();
    await svc.save(def({ id: 'base-a', tokens: { accent: '#112233' }, customCss: 'h1 { color: red; }' }));
    await svc.save(def({ id: 'child-b', extends: 'base-a', tokens: { link: '#445566' }, customCss: 'h2 { color: blue; }' }));
    const { resolved } = await svc.get('child-b');
    expect([resolved.tokens.accent, resolved.tokens.link]).toEqual(['#112233', '#445566']);
    expect(resolved.customCss).toBe('h1 { color: red; }\nh2 { color: blue; }');
  });
  it('refuses cycles and missing parents', async () => {
    const { svc } = await service();
    await svc.save(def({ id: 'one', tokens: {} }));
    await svc.save(def({ id: 'two', extends: 'one' }));
    await expect(svc.save(def({ id: 'one', extends: 'two' }))).rejects.toThrow(/itself|deeply/);
    await expect(svc.save(def({ id: 'three', extends: 'missing' }))).rejects.toThrow(/does not exist/);
    await expect(svc.save(def({ id: 'self', extends: 'self' }))).rejects.toThrow();
  });
  it('protects built-in themes and themes that others depend on', async () => {
    const { svc } = await service();
    await expect(svc.save(def({ id: 'modern-dark' }))).rejects.toThrow(/built-in/);
    await expect(svc.remove('modern-dark')).rejects.toThrow(/cannot be deleted/);
    await svc.save(def({ id: 'parent' })); await svc.save(def({ id: 'kid', extends: 'parent' }));
    await expect(svc.remove('parent')).rejects.toThrow(/Used by/);
    await svc.remove('kid'); await svc.remove('parent');
    await expect(svc.remove('parent')).rejects.toThrow(/No such/);
  });
  it('deleting the selected theme resets the choice', async () => {
    const { svc } = await service({ team: 'modern-light' });
    await svc.save(def({ id: 'mine' })); await svc.select('mine');
    await svc.remove('mine');
    expect(await svc.state()).toMatchObject({ source: 'team', selected: null });
  });
  it('skips broken theme files and says why, without losing the good ones', async () => {
    const { svc, store } = await service();
    await svc.save(def({ id: 'good' }));
    const dir = path.join(store.dir, 'themes');
    writeFileSync(path.join(dir, 'broken.json'), '{ nope');
    writeFileSync(path.join(dir, 'bad.json'), JSON.stringify(def({ id: 'bad', tokens: { bg: 'url(x)' } })));
    writeFileSync(path.join(dir, 'wrongname.json'), JSON.stringify(def({ id: 'other' })));
    writeFileSync(path.join(dir, 'modern-dark.json'), JSON.stringify(def({ id: 'modern-dark' })));
    const s = await svc.state();
    expect(s.themes.map(t => t.id)).toContain('good');
    expect(s.themes.filter(t => t.id === 'modern-dark')).toHaveLength(1);
    expect(s.problems.length).toBe(4);
  });
  it('resolves a deep chain only so far', async () => {
    const builtin = await loadBuiltinThemes(themesDir);
    const chain = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, mode: 'dark' as const, tokens: {}, extends: i ? `t${i - 1}` : undefined }));
    expect(() => resolveTheme(chain[7]!, [...builtin, ...chain])).toThrow(/deeply/);
  });
});

describe('where settings are stored', () => {
  it('uses the platform config folder, or the override', () => {
    expect(userConfigDir({ LORE_CONFIG_DIR: '/x/y' } as never)).toBe(path.resolve('/x/y'));
    const dir = userConfigDir({ XDG_CONFIG_HOME: '/xdg' } as never);
    if (process.platform === 'win32') expect(path.basename(dir)).toBe('lore'); else expect(dir).toBe('/xdg/lore');
  });
  it('writes only inside the config folder, and leaves no temporary files', async () => {
    const { svc, store } = await service();
    await svc.save(def({ id: 'a-theme' })); await svc.select('a-theme');
    expect(readdirSync(store.dir).sort()).toEqual(['config.yaml', 'themes']);
    expect(readdirSync(path.join(store.dir, 'themes'))).toEqual(['a-theme.json']);
    expect(readFileSync(path.join(store.dir, 'config.yaml'), 'utf8').trim()).toBe('theme: a-theme');
  });
  it('writes valid, readable JSON', async () => {
    const { svc, store } = await service();
    await svc.save(def({ id: 'rt', tokens: { bg: '#010203' }, customCss: 'p { margin: 0; }' }));
    const back = JSON.parse(readFileSync(path.join(store.dir, 'themes', 'rt.json'), 'utf8'));
    expect(validateThemeDef(back).ok).toBe(true);
    expect(back.tokens.bg).toBe('#010203');
  });
});

describe('--theme', () => {
  it('is parsed and validated', () => {
    expect(parseArgs(['--theme', 'modern-light']).theme).toBe('modern-light');
    expect(() => parseArgs(['--theme'])).toThrow();
    expect(() => parseArgs(['--theme', '../x'])).toThrow();
  });
});

describe('theme API', () => {
  let fx: Fixture;
  beforeEach(() => { fx = makeFixture({ 'a.md': '# A' }); commitAll(fx.repo); });
  afterEach(() => fx.cleanup());
  const json = (method: string, body?: unknown, extra: Record<string, string> = {}) => ({ method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'Content-Type': 'application/json', Origin: `http://${HOST}`, ...extra } });
  const call = async (t: Awaited<ReturnType<typeof makeApp>>, url: string, init: ReturnType<typeof json>, cookie = true) =>
    t.app.request(`http://${HOST}${url}`, { ...init, headers: { Host: HOST, ...(cookie ? { Cookie: `lore_session=${t.session}` } : {}), ...init.headers } });

  it('requires the session for reads and writes', async () => {
    const t = await makeApp(fx.repo);
    expect((await call(t, '/api/theme', json('GET'), false)).status).toBe(401);
    expect((await call(t, '/api/theme/selection', json('PUT', { id: 'modern-light' }), false)).status).toBe(401);
  });
  it('refuses writes without a same-origin Origin', async () => {
    const t = await makeApp(fx.repo);
    for (const origin of [undefined, 'http://evil.example', 'null']) {
      const init = json('PUT', { id: 'modern-light' });
      if (origin) init.headers.Origin = origin; else delete (init.headers as Record<string, string>).Origin;
      expect((await call(t, '/api/theme/selection', init)).status, String(origin)).toBe(403);
    }
    expect((await call(t, '/api/themes/x', json('DELETE', undefined, { Origin: 'http://evil.example' }))).status).toBe(403);
  });
  it('refuses non-JSON bodies, bad JSON and oversized bodies', async () => {
    const t = await makeApp(fx.repo);
    expect((await call(t, '/api/theme/selection', { ...json('PUT'), body: 'id=x', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: `http://${HOST}` } })).status).toBe(400);
    expect((await call(t, '/api/theme/selection', { ...json('PUT'), body: '{ bad' })).status).toBe(400);
    expect((await call(t, '/api/themes/big', json('PUT', def({ id: 'big', customCss: 'x'.repeat(200_000) })))).status).toBe(400);
  });
  it('chooses, creates, reads and deletes themes', async () => {
    const t = await makeApp(fx.repo);
    const first = await (await call(t, '/api/theme', json('GET'))).json() as { current: { id: string }; themes: Array<{ id: string }> };
    expect(first.current.id).toBe('modern-dark');
    expect(first.themes.map(x => x.id)).toEqual(expect.arrayContaining(['modern-dark', 'modern-light']));
    expect((await call(t, '/api/themes/mine', json('PUT', def({ tokens: { accent: '#123456' } })))).status).toBe(200);
    const sel = await (await call(t, '/api/theme/selection', json('PUT', { id: 'mine' }))).json() as { current: { id: string; tokens: Record<string, string> }; source: string };
    expect([sel.current.id, sel.source, sel.current.tokens.accent]).toEqual(['mine', 'user', '#123456']);
    const one = await (await call(t, '/api/themes/mine', json('GET'))).json() as { source: string; def: { extends?: string } };
    expect(one.source).toBe('user');
    expect((await call(t, '/api/themes/mine', json('DELETE'))).status).toBe(200);
    expect((await call(t, '/api/themes/mine', json('GET'))).status).toBe(404);
  });
  it('rejects bad themes, mismatched ids and unknown ids', async () => {
    const t = await makeApp(fx.repo);
    expect((await call(t, '/api/themes/mine', json('PUT', def({ tokens: { bg: 'url(x)' } })))).status).toBe(400);
    expect((await call(t, '/api/themes/other', json('PUT', def()))).status).toBe(400);
    expect((await call(t, '/api/themes/modern-dark', json('PUT', def({ id: 'modern-dark' })))).status).toBe(409);
    expect((await call(t, '/api/theme/selection', json('PUT', { id: 'nope' }))).status).toBe(404);
    expect((await call(t, '/api/themes/..%2f..%2fetc', json('GET'))).status).toBeGreaterThanOrEqual(400);
    expect((await call(t, '/api/themes/MINE', json('GET'))).status).toBe(400);
  });
  it('never changes the docs repo', async () => {
    const t = await makeApp(fx.repo);
    await call(t, '/api/themes/mine', json('PUT', def()));
    await call(t, '/api/theme/selection', json('PUT', { id: 'mine' }));
    expect(git(fx.repo, 'status', '--porcelain').trim()).toBe('');
    expect(readdirSync(fx.repo).sort()).toEqual(['.git', 'a.md', 'docs']);   // docs/ is the fixture's empty folder
  });
  it('is not influenced by anything in a docs repo', async () => {
    mkdirSync(path.join(fx.repo, 'themes'), { recursive: true });
    writeFileSync(path.join(fx.repo, 'themes', 'evil.json'), JSON.stringify(def({ id: 'evil' })));
    writeFileSync(path.join(fx.repo, '.lore.yaml'), 'id: x\ntheme: evil\n');
    link(path.join(fx.outside, 'secret.txt'), path.join(fx.repo, 'themes', 'link.json'));
    const t = await makeApp(fx.repo);
    const s = await (await call(t, '/api/theme', json('GET'))).json() as { themes: Array<{ id: string }>; current: { id: string } };
    expect(s.themes.map(x => x.id)).not.toContain('evil');
    expect(s.current.id).toBe('modern-dark');
  });
});

describe('a settings file that cannot be read', () => {
  it('is left alone by a change, and the change is refused', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lore-cfg-'));
    try {
      const store = new UserConfigStore(dir);
      const broken = 'repos: [one\n  workspace: ~/x\ntheme: : :\n';
      writeFileSync(path.join(dir, 'config.yaml'), broken);
      await expect(store.update(c => ({ ...c, theme: 'modern-light' }))).rejects.toThrow(/nothing was changed/);
      expect(readFileSync(path.join(dir, 'config.yaml'), 'utf8')).toBe(broken);
      expect(await store.read()).toEqual({});
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('is no problem when the file does not exist yet', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'lore-cfg-'));
    try {
      const next = await new UserConfigStore(dir).update(c => ({ ...c, theme: 'modern-light' }));
      expect(next.theme).toBe('modern-light');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
