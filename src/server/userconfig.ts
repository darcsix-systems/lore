import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { parse, stringify } from 'yaml';
import { ID_RE, validateThemeDef, type ThemeDef } from '../shared/theme.ts';

/** Where a person's own settings live. Never inside a docs repo, so they can't be committed by accident. */
export function userConfigDir(env = process.env): string {
  if (env.DOCS_TOOL_CONFIG_DIR) return path.resolve(env.DOCS_TOOL_CONFIG_DIR);
  if (process.platform === 'win32') return path.join(env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming'), 'docs-tool');
  return path.join(env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'docs-tool');
}

async function writeAtomic(file: string, text: string) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, text, 'utf8');
  await rename(tmp, file);
}

export interface UserConfig { theme?: string }

export class UserConfigStore {
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; }
  private get file() { return path.join(this.dir, 'config.yaml'); }
  private get themeDir() { return path.join(this.dir, 'themes'); }

  async read(): Promise<UserConfig> {
    try {
      const raw = parse(await readFile(this.file, 'utf8')) as Record<string, unknown> | null;
      const theme = raw?.theme;
      return { theme: typeof theme === 'string' && ID_RE.test(theme) ? theme : undefined };
    } catch { return {}; }
  }
  async write(cfg: UserConfig) {
    const clean: Record<string, unknown> = {};
    if (cfg.theme) clean.theme = cfg.theme;
    await writeAtomic(this.file, stringify(clean));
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
