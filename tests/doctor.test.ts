import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { repoFindings } from '../src/server/doctor.ts';
import { RepoRegistry } from '../src/server/repos.ts';
import { makeFixture, type Fixture } from './helpers.ts';

let withId: Fixture, noId: Fixture, plain: Fixture;
beforeAll(() => {
  withId = makeFixture({ '.lore.yaml': 'id: has-id\n', 'a.md': '# A\n' });
  noId = makeFixture({ 'a.md': '# A\n' });
  plain = makeFixture({ 'a.md': '# A\n' });
  mkdirSync(path.join(plain.dir, 'nogit'));
  writeFileSync(path.join(plain.dir, 'nogit', 'a.md'), '# A\n');
});
afterAll(() => { withId.cleanup(); noId.cleanup(); plain.cleanup(); });

const findings = async (opts: ConstructorParameters<typeof RepoRegistry>[0]) => {
  const reg = new RepoRegistry(opts);
  await reg.refresh();
  return repoFindings(reg);
};

describe('lore doctor: repos', () => {
  it('is quiet about a repo that has an id', async () => {
    const f = await findings({ current: withId.repo });
    expect(f).toEqual([{ level: 'ok', text: '1 repository open: has-id' }]);
  });
  it('warns about a repo without an id, and says what to add and where', async () => {
    const f = await findings({ current: noId.repo });
    const w = f.find(x => x.level === 'warn')!;
    expect(w.text).toMatch(/has no \.lore\.yaml id/);
    expect(w.text).toContain('id: repo');
    expect(w.text).toContain(noId.repo);
  });
  it('warns about a folder that is not a git repository', async () => {
    const f = await findings({ current: path.join(plain.dir, 'nogit') });
    expect(f.some(x => x.level === 'warn' && /not a git repository/.test(x.text))).toBe(true);
  });
  it('mentions a team repo that is not cloned, with its command, as a note and not a warning', async () => {
    const f = await findings({ current: withId.repo, team: [{ id: 'team-only', url: 'git@example.invalid:acme/team-only.git' }] });
    const n = f.find(x => x.text.includes('team-only'))!;
    expect(n.level).toBe('info');
    expect(n.text).toContain('git clone git@example.invalid:acme/team-only.git');
  });
  it('passes on problems the registry found, such as a missing workspace folder', async () => {
    const f = await findings({ current: withId.repo, settings: async () => ({ repos: [], workspace: '/no/such/folder' }) });
    expect(f.some(x => x.level === 'warn' && /Workspace folder not found/.test(x.text))).toBe(true);
  });
  it('counts several repos', async () => {
    const f = await findings({ current: withId.repo, session: [noId.repo] });
    expect(f[0]!.text).toMatch(/^2 repositories open: has-id, repo/);
  });
});
