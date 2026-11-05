import { readFile } from 'node:fs/promises';
import type { ThemeResponse } from '../shared/api.ts';

const KEY_RE = /^[a-z][a-z0-9-]{0,40}$/;
// Values become CSS custom properties, so anything that could end a declaration
// or pull in a resource is refused.
const VALUE_RE = /^[^;{}<>\\@]{0,200}$/;
const FORBIDDEN = /url\s*\(|expression|import|\/\*|\*\//i;

export function validateTheme(theme: ThemeResponse): ThemeResponse {
  for (const [k, v] of Object.entries(theme.tokens)) {
    if (!KEY_RE.test(k)) throw new Error(`Invalid theme token name: ${k}`);
    if (typeof v !== 'string' || !VALUE_RE.test(v) || FORBIDDEN.test(v)) throw new Error(`Invalid value for theme token ${k}`);
  }
  if (theme.mode !== 'dark' && theme.mode !== 'light') throw new Error('Theme mode must be dark or light');
  return theme;
}

export async function loadDefaultTheme(): Promise<ThemeResponse> {
  const file = new URL('../../themes/modern-dark.json', import.meta.url);
  return validateTheme(JSON.parse(await readFile(file, 'utf8')));
}
