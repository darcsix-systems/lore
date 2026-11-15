import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import { parseImageFolder } from '../shared/imageFolder.ts';
import { ID_RE, validateThemeDef, type ThemeDef } from '../shared/theme.ts';

/** Where a person's own settings live. Never inside a docs repo, so they can't be committed by accident. */
export function userConfigDir(env = process.env): string {
  if (env.LORE_CONFIG_DIR) return path.resolve(env.LORE_CONFIG_DIR);
  if (process.platform === 'win32') return path.join(env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming'), 'lore');
  return path.join(env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'lore');
}

async function writeAtomic(file: string, text: string) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, text, 'utf8');
  await rename(tmp, file);
}

export interface UserConfig {
  theme?: string;
  /** Folders the person keeps. */ repos?: string[];
  /** A folder whose git checkouts all appear. */ workspace?: string;
  /** Where pasted images go: relative to the document, or from the repo root with a leading `/`. */ imageFolder?: string;
}

export class UserConfigStore {
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  private get file() { return path.join(this.dir, 'config.yaml'); }
  private get themeDir() { return path.join(this.dir, 'themes'); }

  async read(): Promise<UserConfig> {
    try {
      const raw = parse(await readFile(this.file, 'utf8'), { maxAliasCount: 0 }) as Record<string, unknown> | null;
      const theme = raw?.theme;
      const folder = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 1000 && !v.includes('\0');
      return {
        theme: typeof theme === 'string' && ID_RE.test(theme) ? theme : undefined,
        repos: Array.isArray(raw?.repos) ? raw.repos.filter(folder) : undefined,
        workspace: folder(raw?.workspace) ? raw.workspace : undefined,
        imageFolder: parseImageFolder(raw?.imageFolder) ?? undefined,
      };
    } catch { return {}; }
  }
  async write(cfg: UserConfig) {
    const clean: Record<string, unknown> = {};
    if (cfg.theme) clean.theme = cfg.theme;
    if (cfg.workspace) clean.workspace = cfg.workspace;
    if (cfg.repos?.length) clean.repos = cfg.repos;
    if (cfg.imageFolder) clean.imageFolder = cfg.imageFolder;
    await writeAtomic(this.file, stringify(clean));
  }
  private queue: Promise<unknown> = Promise.resolve();
  /** Changes some settings and keeps the rest. Updates run one at a time so none are lost. */
  update(change: (cfg: UserConfig) => UserConfig): Promise<UserConfig> {
    const run = this.queue.then(async () => { const next = change(await this.read()); await this.write(next); return next; });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Valid themes, plus a note for each file that could not be used. */
  async themes(): Promise<{ themes: ThemeDef[]; problems: string[] }> {
    const themes: ThemeDef[] = [], problems: string[] = [];
    let names: string[] = [];
    try { names = (await readdir(this.themeDir)).filter(n => n.endsWith('.json')).sort(); } catch { return { themes, problems }; }
    for (const name of names) {
      try {
        const parsed = validateThemeDef(JSON.parse(await readFile(path.join(this.themeDir, name), 'utf8')));
        if (!parsed.ok) problems.push(`${name}: ${parsed.errors.join('; ')}`);
        else if (`${parsed.theme.id}.json` !== name) problems.push(`${name}: the id "${parsed.theme.id}" must match the file name`);
        else themes.push(parsed.theme);
      } catch (e) { problems.push(`${name}: ${(e as Error).message}`); }
    }
    return { themes, problems };
  }
  async saveTheme(theme: ThemeDef) {
    if (!ID_RE.test(theme.id)) throw new Error('Invalid theme id');
    await writeAtomic(path.join(this.themeDir, `${theme.id}.json`), JSON.stringify(theme, null, 2) + '\n');
  }
  async deleteTheme(id: string) {
    if (!ID_RE.test(id)) throw new Error('Invalid theme id');
    await rm(path.join(this.themeDir, `${id}.json`), { force: true });
  }
}
