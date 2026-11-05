import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { TOKENS, ID_RE, validateThemeDef, type ResolvedTheme, type ThemeDef } from '../shared/theme.ts';
import type { ThemeState, ThemeSummary } from '../shared/api.ts';
import type { UserConfigStore } from './userconfig.ts';

export const FALLBACK_THEME = 'modern-dark';
const MAX_CHAIN = 6;

export class ThemeError extends Error {
  readonly status: 400 | 404 | 409;
  constructor(message: string, status: 400 | 404 | 409 = 400) { super(message); this.status = status; }
}

/** Themes that ship with the tool. They must define every token. */
export async function loadBuiltinThemes(dir: string): Promise<ThemeDef[]> {
  const themes: ThemeDef[] = [];
  for (const name of (await readdir(dir)).filter(n => n.endsWith('.json')).sort()) {
    const parsed = validateThemeDef(JSON.parse(await readFile(path.join(dir, name), 'utf8')));
    if (!parsed.ok) throw new Error(`${name}: ${parsed.errors.join('; ')}`);
    const missing = TOKENS.filter(t => !(t.key in parsed.theme.tokens)).map(t => t.key);
    if (!parsed.theme.extends && missing.length) throw new Error(`${name} is missing tokens: ${missing.join(', ')}`);
    themes.push(parsed.theme);
  }
  return themes;
}

export async function loadTeamDefault(file: string): Promise<string | null> {
  try {
    const id = (parse(await readFile(file, 'utf8')) as { theme?: { default?: unknown } } | null)?.theme?.default;
    return typeof id === 'string' && ID_RE.test(id) ? id : null;
  } catch { return null; }
}

/**
 * Layers: built-in tokens, then the theme it extends, then the theme itself.
 * A theme without `extends` starts from the built-in theme of the same mode.
 */
export function resolveTheme(def: ThemeDef, all: ThemeDef[]): ResolvedTheme {
  const chain: ThemeDef[] = [];
  let cur: ThemeDef | undefined = def;
  while (cur) {
    if (chain.some(c => c.id === cur!.id) || chain.length >= MAX_CHAIN) throw new ThemeError(`Theme "${def.id}" extends itself or is nested too deeply`);
    chain.unshift(cur);
    if (!cur.extends) break;
    const next: ThemeDef | undefined = all.find(t => t.id === cur!.extends);
    if (!next) throw new ThemeError(`Theme "${cur.id}" extends "${cur.extends}", which does not exist`);
    cur = next;
  }
  const root = chain[0]!;
  const base = all.find(t => t.id === (root.mode === 'dark' ? 'modern-dark' : 'modern-light') && !t.extends);
  const layers = base && root.id !== base.id ? [base, ...chain] : chain;
  const tokens: Record<string, string> = {};
  for (const l of layers) Object.assign(tokens, l.tokens);
  const customCss = chain.map(c => c.customCss ?? '').filter(Boolean).join('\n');
  return { id: def.id, name: def.name, mode: def.mode, tokens, customCss };
}

export interface ThemeServiceOptions { builtin: ThemeDef[]; teamDefault: string | null; user: UserConfigStore; session?: string | null }

export class ThemeService {
  private builtin: ThemeDef[];
  private teamDefault: string | null;
  private user: UserConfigStore;
  /** A theme chosen for this run only (docs --theme). Lasts until the user picks one in the app. */
  private session: string | null;
  constructor(o: ThemeServiceOptions) { this.builtin = o.builtin; this.teamDefault = o.teamDefault; this.user = o.user; this.session = o.session ?? null; }

  private async all() {
    const { themes, problems } = await this.user.themes();
    const builtinIds = new Set(this.builtin.map(t => t.id));
    const mine = themes.filter(t => !builtinIds.has(t.id));
    return { all: [...this.builtin, ...mine], mine, problems: [...problems, ...themes.filter(t => builtinIds.has(t.id)).map(t => `${t.id}.json: the id belongs to a built-in theme`)] };
  }

  async state(): Promise<ThemeState> {
    const { all, mine, problems } = await this.all();
    const selected = (await this.user.read()).theme ?? null;
    const usable = (id: string | null | undefined) => !!id && all.some(t => t.id === id);
    const layers: Array<[ThemeState['source'], string | null | undefined]> = [['session', this.session], ['user', selected], ['team', this.teamDefault]];
    const hit = layers.find(([, id]) => usable(id));
    const source: ThemeState['source'] = hit ? hit[0] : 'built-in';
    const effective = hit ? hit[1]! : FALLBACK_THEME;
    const def = all.find(t => t.id === effective) ?? all.find(t => t.id === FALLBACK_THEME)!;
    const summaries: ThemeSummary[] = all.map(t => ({ id: t.id, name: t.name, mode: t.mode, source: mine.includes(t) ? 'user' : 'built-in' }));
    const notes = [...problems];
    if (selected && !usable(selected)) notes.push(`Your chosen theme "${selected}" was not found, so the team default is used.`);
    if (this.session && !usable(this.session)) notes.push(`--theme "${this.session}" was not found.`);
    if (this.teamDefault && !usable(this.teamDefault)) notes.push(`The team default theme "${this.teamDefault}" was not found.`);
    return { current: resolveTheme(def, all), source, selected, teamDefault: this.teamDefault, session: this.session, themes: summaries, problems: notes };
  }

  async get(id: string): Promise<{ def: ThemeDef; resolved: ResolvedTheme; source: 'built-in' | 'user' }> {
    const { all, mine } = await this.all();
    const def = all.find(t => t.id === id);
    if (!def) throw new ThemeError('No such theme', 404);
    return { def, resolved: resolveTheme(def, all), source: mine.includes(def) ? 'user' : 'built-in' };
  }

  async select(id: string | null) {
    if (id !== null) { const { all } = await this.all(); if (!all.some(t => t.id === id)) throw new ThemeError('No such theme', 404); }
    this.session = null;
    await this.user.write({ ...(await this.user.read()), theme: id ?? undefined });
  }

  async save(input: unknown) {
    const parsed = validateThemeDef(input);
    if (!parsed.ok) throw new ThemeError(parsed.errors.join('; '));
    const theme = parsed.theme;
    if (this.builtin.some(t => t.id === theme.id)) throw new ThemeError('That id belongs to a built-in theme. Choose another.', 409);
    const { all } = await this.all();
    const without = all.filter(t => t.id !== theme.id);
    resolveTheme(theme, [...without, theme]);      // rejects missing parents and cycles
    if (all.some(t => t.extends === theme.id && t.id !== theme.id)) {
      // Saving must not create a loop through a theme that extends this one.
      for (const t of all.filter(x => x.extends === theme.id)) resolveTheme(t, [...without, theme]);
    }
    await this.user.saveTheme(theme);
    return theme;
  }

  async remove(id: string) {
    const { all, mine } = await this.all();
    if (this.builtin.some(t => t.id === id)) throw new ThemeError('Built-in themes cannot be deleted', 409);
    if (!mine.some(t => t.id === id)) throw new ThemeError('No such theme', 404);
    const dependants = all.filter(t => t.extends === id).map(t => t.name);
    if (dependants.length) throw new ThemeError(`Used by ${dependants.join(', ')}. Change or delete those first.`, 409);
    await this.user.deleteTheme(id);
    if ((await this.user.read()).theme === id) await this.user.write({});
  }
}
