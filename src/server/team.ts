import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { REPO_ID_RE, type TeamRepo } from './repos.ts';

/**
 * Clone URLs are shown to the person as a command to copy, so they must be safe to paste:
 * a known form, no spaces, quotes, or shell characters, and nothing that git would read as an option.
 */
const CLONE_URL = /^(?:(?:https?|ssh|git):\/\/[A-Za-z0-9._~:/@%+=-]+|[A-Za-z0-9._-]+@[A-Za-z0-9.-]+:[A-Za-z0-9._~/%+=-]+)$/;

export async function loadTeamRepos(file: string): Promise<{ repos: TeamRepo[]; problems: string[] }> {
  const repos: TeamRepo[] = [], problems: string[] = [];
  let raw: unknown;
  try { raw = (parse(await readFile(file, 'utf8'), { maxAliasCount: 0 }) as { repos?: unknown } | null)?.repos; } catch { return { repos, problems }; }
  if (raw === undefined) return { repos, problems };
  if (!Array.isArray(raw)) return { repos, problems: ['team.yaml: repos must be a list'] };
  for (const item of raw) {
    const { id, url } = (item ?? {}) as { id?: unknown; url?: unknown };
    if (typeof id !== 'string' || !REPO_ID_RE.test(id)) { problems.push('team.yaml: a repo has a missing or invalid id'); continue; }
    if (typeof url !== 'string' || !CLONE_URL.test(url)) { problems.push(`team.yaml: repo ${id} has a missing or unsafe clone URL`); continue; }
    if (repos.some(r => r.id === id)) { problems.push(`team.yaml: repo ${id} is listed twice`); continue; }
    repos.push({ id, url });
  }
  return { repos, problems };
}
