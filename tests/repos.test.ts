import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RepoRegistry, scopeMatcher } from '../src/server/repos.ts';
import { loadTeamRepos } from '../src/server/team.ts';
import { UserConfigStore } from '../src/server/userconfig.ts';
import { git, makeApp } from './helpers.ts';

const cleanups: Array<() => void> = [];
afterEach(() => { while (cleanups.length) cleanups.pop()!(); });

const scratch = () => {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'docs-multi-')));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
/** A git repo with committed files. */
const makeRepo = (parent: string, name: string, files: Record<string, string> = { 'README.md': `# ${name}` }) => {
  const root = path.join(parent, name);
  mkdirSync(root, { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  git(root, 'init', '-q', '-b', 'main'); git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', 'x');
  return root;
};
const json = async (res: Response) => (await res.json()) as any;

describe('.lore.yaml', () => {
  it('gives a repo a stable id, and the folder name is only a fallback', async () => {
    const d = scratch();
    const a = makeRepo(d, 'checkout-one', { 'README.md': '# a', '.lore.yaml': 'id: platform-docs\n' });
    const b = makeRepo(d, 'Some Folder');
    const reg = new RepoRegistry({ current: a, session: [b] });
    await reg.refresh();
    expect(reg.repos.map(r => [r.id, r.hasId])).toEqual([['platform-docs', true], ['some-folder', false]]);
  });
  it('ignores an invalid id and anything it does not know about', async () => {
    const d = scratch();
    const a = makeRepo(d, 'plain', { 'README.md': '# a', '.lore.yaml': 'id: "../../etc"\ntheme: evil\npdf:\n  organisation: X\nrun: rm -rf /\n' });
    const reg = new RepoRegistry({ current: a });
    await reg.refresh();
    expect(reg.repos[0]).toMatchObject({ id: 'plain', hasId: false, scope: [] });
  });
  it('survives a hostile yaml file', async () => {
    const d = scratch();
    const a = makeRepo(d, 'bomb', { 'README.md': '# a', '.lore.yaml': 'a: &a [x, x]\nid: *a\npaths: *a\n' });
    const reg = new RepoRegistry({ current: a });
    await reg.refresh();
    expect(reg.repos[0]!.id).toBe('bomb');
  });
  it('keeps two repos with the same id apart', async () => {
    const d = scratch();
    const a = makeRepo(d, 'a', { 'README.md': '# a', '.lore.yaml': 'id: same\n' });
    const b = makeRepo(d, 'b', { 'README.md': '# b', '.lore.yaml': 'id: same\n' });
    const reg = new RepoRegistry({ current: a, session: [b] });
    await reg.refresh();
    expect(reg.repos.map(r => r.id)).toEqual(['same', 'same-2']);
  });
  it('limits the tree to the paths it lists', async () => {
    const d = scratch();
    const a = makeRepo(d, 'scoped', { 'docs/guide.md': '# g', 'docs/deep/more.md': '# m', 'notes/private.md': '# p', 'README.md': '# r', '.lore.yaml': 'paths: ["docs/**"]\n' });
    const t = await makeApp(a);
    const tree = await json(await t.get(`/api/tree/${t.repos[0]!.id}`));
    expect(JSON.stringify(tree)).toContain('guide.md');
    expect(JSON.stringify(tree)).toContain('more.md');
    expect(JSON.stringify(tree)).not.toContain('private.md');
    expect(JSON.stringify(tree)).not.toContain('README.md');
  });
  it('matches globs', () => {
    const m = scopeMatcher(['docs/**', '*.adoc', 'guide']);
    expect(['docs/a.md', 'docs/x/y.md', 'top.adoc', 'guide/a.md'].map(m)).toEqual([true, true, true, true]);
    expect(['src/a.md', 'x/top.adoc', 'docsx/a.md', 'README.md'].map(m)).toEqual([false, false, false, false]);
    expect(scopeMatcher([])('anything.md')).toBe(true);
  });
});

describe('workspace and user repos', () => {
  it('shows every git checkout in the workspace, and skips the rest', async () => {
    const d = scratch();
    const ws = path.join(d, 'ws'); mkdirSync(ws);
    makeRepo(ws, 'one'); makeRepo(ws, 'two');
    mkdirSync(path.join(ws, 'not-a-repo')); writeFileSync(path.join(ws, 'not-a-repo', 'x.md'), '# x');
    mkdirSync(path.join(ws, '.hidden')); mkdirSync(path.join(ws, '.hidden', '.git'));
    const elsewhere = makeRepo(d, 'elsewhere');
    symlinkSync(elsewhere, path.join(ws, 'linked'));
    const reg = new RepoRegistry({ settings: async () => ({ repos: [], workspace: ws }) });
    await reg.refresh();
    expect(reg.repos.map(r => r.id).sort()).toEqual(['one', 'two']);
    expect(reg.repos.every(r => r.tier === 'user')).toBe(true);
  });
  it('picks up a repo cloned later without a restart', async () => {
    const d = scratch();
    const ws = path.join(d, 'ws'); mkdirSync(ws);
    makeRepo(ws, 'first');
    const reg = new RepoRegistry({ settings: async () => ({ repos: [], workspace: ws }) });
    await reg.refresh();
    expect(reg.repos).toHaveLength(1);
    makeRepo(ws, 'second');
    await reg.refresh();
    expect(reg.repos).toHaveLength(2);
  });
  it('reports a missing workspace or folder without failing', async () => {
    const d = scratch();
    const reg = new RepoRegistry({ current: makeRepo(d, 'ok'), settings: async () => ({ repos: [path.join(d, 'gone')], workspace: path.join(d, 'nowhere') }) });
    await reg.refresh();
    expect(reg.repos).toHaveLength(1);
    expect(reg.problems.join('\n')).toContain('Workspace folder not found');
    expect(reg.problems.join('\n')).toContain('Folder not found');
  });
  it('lists the first tier to name a folder, and one entry per folder', async () => {
    const d = scratch();
    const a = makeRepo(d, 'a');
    const reg = new RepoRegistry({ current: a, session: [a], settings: async () => ({ repos: [a], workspace: d }) });
    await reg.refresh();
    expect(reg.repos.map(r => [r.id, r.tier])).toEqual([['a', 'current']]);
  });
});

describe('team repos', () => {
  const team = [{ id: 'platform-docs', url: 'git@gitlab.example.com:acme/platform-docs.git' }];
  it('lists a team repo that is not cloned, with a command to copy', async () => {
    const d = scratch();
    const reg = new RepoRegistry({ current: makeRepo(d, 'mine'), team });
    await reg.refresh();
    expect(reg.notCloned).toEqual([{ id: 'platform-docs', url: team[0]!.url, command: `git clone ${team[0]!.url}` }]);
  });
  it('stops listing it once a local repo has that id, wherever it was found', async () => {
    const d = scratch();
    const local = makeRepo(d, 'whatever-name', { 'README.md': '# x', '.lore.yaml': 'id: platform-docs\n' });
    const reg = new RepoRegistry({ current: makeRepo(d, 'mine'), settings: async () => ({ repos: [local], workspace: null }), team });
    await reg.refresh();
    expect(reg.notCloned).toEqual([]);
    expect(reg.find('platform-docs')).toMatchObject({ team: true, tier: 'user' });
  });
  it('refuses clone URLs that are not safe to paste into a terminal', async () => {
    const d = scratch();
    const file = path.join(d, 'team.yaml');
    const bad = ['--upload-pack=touch /tmp/x', 'https://x.example/a b', 'https://x.example/a;rm -rf ~', 'https://x.example/$(id)', "https://x.example/'a'", 'file:///etc', '-oProxyCommand=x', 'https://x.example/a\nb'];
    writeFileSync(file, 'repos:\n' + bad.map((u, i) => `  - id: r${i}\n    url: ${JSON.stringify(u)}\n`).join('') +
      '  - id: ok\n    url: https://gitlab.example.com/acme/ok.git\n  - id: "bad id"\n    url: https://x.example/a.git\n  - id: ok\n    url: https://x.example/dup.git\n');
    const { repos, problems } = await loadTeamRepos(file);
    expect(repos).toEqual([{ id: 'ok', url: 'https://gitlab.example.com/acme/ok.git' }]);
    expect(problems.length).toBe(bad.length + 2);
  });
  it('reads the real team file', async () => {
    expect((await loadTeamRepos(path.resolve('config/team.yaml'))).problems).toEqual([]);
  });
});

describe('managing repos through the API', () => {
  it('a temporary repo exists only for this run', async () => {
    const d = scratch();
    const t = await makeApp(makeRepo(d, 'main-repo'));
    const other = makeRepo(d, 'other');
    const res = await t.send('POST', '/api/repos', { path: other });
    expect(res.status).toBe(200);
    expect((await json(res)).map((r: any) => [r.id, r.tier])).toEqual([['main-repo', 'current'], ['other', 'session']]);
    expect(await t.store.read()).toEqual({ theme: undefined, repos: undefined, workspace: undefined });
    const again = await makeApp(path.join(d, 'main-repo'), { configDir: t.configDir });
    expect(again.repos.map(r => r.id)).toEqual(['main-repo']);
    expect((await t.send('DELETE', '/api/repos/other')).status).toBe(200);
    expect((await json(await t.get('/api/repos'))).map((r: any) => r.id)).toEqual(['main-repo']);
  });
  it('keeping a temporary repo saves it to the person\'s settings, and it stays after a restart', async () => {
    const d = scratch();
    const t = await makeApp(makeRepo(d, 'main-repo'));
    const other = makeRepo(d, 'other');
    await t.send('POST', '/api/repos', { path: other });
    const res = await t.send('POST', '/api/repos/other/keep');
    expect((await json(res)).find((r: any) => r.id === 'other').tier).toBe('user');
    expect((await t.store.read()).repos).toEqual([other]);
    const again = await makeApp(path.join(d, 'main-repo'), { configDir: t.configDir });
    expect(again.repos.map(r => [r.id, r.tier])).toEqual([['main-repo', 'current'], ['other', 'user']]);
    expect((await again.send('DELETE', '/api/repos/other')).status).toBe(200);
    expect((await again.store.read()).repos).toBeUndefined();
  });
  it('can add a repo and keep it in one step', async () => {
    const d = scratch();
    const t = await makeApp(makeRepo(d, 'a'));
    await t.send('POST', '/api/repos', { path: makeRepo(d, 'b'), keep: true });
    expect((await t.store.read()).repos).toHaveLength(1);
    expect(t.registry.repos.map(r => r.tier)).toEqual(['current', 'user']);
  });
  it('refuses to remove the current repo or one found in the workspace', async () => {
    const d = scratch();
    const ws = path.join(d, 'ws'); mkdirSync(ws); makeRepo(ws, 'wsrepo');
    const t = await makeApp(makeRepo(d, 'main-repo'), { user: { workspace: ws } });
    await t.get('/api/repos');
    expect((await t.send('DELETE', '/api/repos/main-repo')).status).toBe(403);
    expect((await t.send('DELETE', '/api/repos/wsrepo')).status).toBe(403);
    expect((await t.send('POST', '/api/repos/main-repo/keep')).status).toBe(400);
  });
  it('sets and clears the workspace, and finds repos in it', async () => {
    const d = scratch();
    const ws = path.join(d, 'ws'); mkdirSync(ws); makeRepo(ws, 'wsrepo');
    const t = await makeApp(makeRepo(d, 'main-repo'));
    const res = await json(await t.send('PUT', '/api/workspace', { path: ws }));
    expect(res.repos.map((r: any) => r.id)).toEqual(['main-repo', 'wsrepo']);
    expect(res.overview.workspace).toBe(ws);
    const cleared = await json(await t.send('PUT', '/api/workspace', { path: null }));
    expect(cleared.repos.map((r: any) => r.id)).toEqual(['main-repo']);
    expect((await t.send('PUT', '/api/workspace', { path: path.join(d, 'missing') })).status).toBe(400);
    expect((await t.send('PUT', '/api/workspace', { path: 'relative/dir' })).status).toBe(400);
  });
  it('rejects bad folders', async () => {
    const d = scratch();
    const t = await makeApp(makeRepo(d, 'main-repo'));
    for (const p of ['', 'relative', path.join(d, 'nope'), path.join(d, 'main-repo', 'README.md'), 'a\0b', 5, null]) {
      expect((await t.send('POST', '/api/repos', { path: p })).status, String(p)).toBe(400);
    }
  });
  it('needs the session cookie and a same-origin Origin header to change anything', async () => {
    const d = scratch();
    const t = await makeApp(makeRepo(d, 'main-repo'));
    const other = makeRepo(d, 'other');
    const post = (headers: Record<string, string>) => t.app.request('http://127.0.0.1:4321/api/repos', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ path: other }) });
    expect((await post({ Host: '127.0.0.1:4321', Cookie: `lore_session=${t.session}` })).status).toBe(403);
    expect((await post({ Host: '127.0.0.1:4321', Cookie: `lore_session=${t.session}`, Origin: 'http://evil.example' })).status).toBe(403);
    expect((await post({ Host: '127.0.0.1:4321', Origin: 'http://127.0.0.1:4321' })).status).toBe(401);
    expect(t.registry.repos).toHaveLength(1);
  });
  it('lists not-cloned repos and problems in the overview', async () => {
    const d = scratch();
    const t = await makeApp(makeRepo(d, 'main-repo'), { team: [{ id: 'platform-docs', url: 'https://gitlab.example.com/acme/p.git' }] });
    const o = await json(await t.get('/api/repo-overview'));
    expect(o.notCloned).toEqual([{ id: 'platform-docs', url: 'https://gitlab.example.com/acme/p.git', command: 'git clone https://gitlab.example.com/acme/p.git' }]);
  });
  it('never changes a docs repo', async () => {
    const d = scratch();
    const a = makeRepo(d, 'main-repo');
    const b = makeRepo(d, 'other');
    const t = await makeApp(a);
    await t.send('POST', '/api/repos', { path: b });
    await t.send('POST', '/api/repos/other/keep');
    await t.send('PUT', '/api/workspace', { path: d });
    await t.send('PUT', '/api/theme/selection', { id: 'modern-light' });
    for (const r of [a, b]) expect(git(r, 'status', '--porcelain')).toBe('');
    expect(readFileSync(path.join(t.configDir, 'config.yaml'), 'utf8')).toContain('modern-light');
  });
  it('a theme change keeps the repo settings, and the reverse', async () => {
    const d = scratch();
    const t = await makeApp(makeRepo(d, 'main-repo'));
    await t.send('POST', '/api/repos', { path: makeRepo(d, 'other'), keep: true });
    await t.send('PUT', '/api/theme/selection', { id: 'modern-light' });
    await Promise.all([t.send('PUT', '/api/workspace', { path: d }), t.send('PUT', '/api/theme/selection', { id: 'modern-dark' })]);
    const cfg = await new UserConfigStore(t.configDir).read();
    expect(cfg.theme).toBe('modern-dark');
    expect(cfg.workspace).toBe(d);
    expect(cfg.repos).toHaveLength(1);
  });
});

describe('repo:// links', () => {
  const setup = async () => {
    const d = scratch();
    const here = makeRepo(d, 'here', {
      'README.md': [
        '[ok](repo://platform-docs/guide/start.md#install)',
        '[nofile](repo://platform-docs/nope.md)',
        '[notopen](repo://stranger/a.md)',
        '[uncloned](repo://team-only/a.md)',
        '[escape](repo://platform-docs/../here/README.md)',
        '[encoded](repo://platform-docs/%2e%2e/here/README.md)',
        '[nondoc](repo://platform-docs/guide/data.json)',
        '[noid](repo:///etc/passwd.md)',
      ].join('\n\n'),
    });
    const other = makeRepo(d, 'platform-checkout', { 'guide/start.md': '# Start', 'guide/data.json': '{}', '.lore.yaml': 'id: platform-docs\n' });
    const t = await makeApp(here, { extra: [other], team: [{ id: 'team-only', url: 'https://gitlab.example.com/acme/t.git' }] });
    const html = ((await json(await t.get('/api/doc/here/README.md'))).html) as string;
    const anchor = (text: string) => html.match(new RegExp(`<a[^>]*>${text}</a>`))![0];
    return { html, anchor };
  };
  it('links into another open repo by its id', async () => {
    const { anchor } = await setup();
    expect(anchor('ok')).toContain('href="/view/platform-docs/guide/start.md#install"');
    expect(anchor('ok')).toContain('data-doc');
  });
  it('marks links that cannot be followed, and says why', async () => {
    const { anchor } = await setup();
    for (const t of ['nofile', 'notopen', 'uncloned', 'escape', 'encoded', 'nondoc', 'noid']) {
      expect(anchor(t), t).toContain('broken-link');
      expect(anchor(t), t).not.toContain('href=');
    }
    expect(anchor('notopen')).toContain('is not open');
    expect(anchor('uncloned')).toContain('git clone https://gitlab.example.com/acme/t.git');
  });
});

describe('scopeMatcher with hostile patterns', () => {
  it('stays fast with many wildcards', () => {
    const m = scopeMatcher([Array(60).fill('**').join('/') + '/x', Array(60).fill('*a').join('') + 'b']);
    const t = Date.now();
    expect(m(Array(40).fill('d').join('/') + '/y.md')).toBe(false);
    expect(m('a'.repeat(100) + '/z.md')).toBe(false);
    expect(Date.now() - t).toBeLessThan(500);
    expect(m('d/d/x/q.md')).toBe(true);
  });
});
