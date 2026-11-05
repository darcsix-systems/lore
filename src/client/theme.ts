import type { ThemeResponse } from '../shared/api.ts';

/** Turns theme tokens into CSS custom properties on the page (they inherit into document content). */
export function applyTheme(theme: ThemeResponse) {
  const rules = Object.entries(theme.tokens).map(([k, v]) => `--t-${k}:${v};`).join('');
  let style = document.getElementById('theme') as HTMLStyleElement | null;
  if (!style) { style = document.createElement('style'); style.id = 'theme'; document.head.append(style); }
  style.textContent = `:root{color-scheme:${theme.mode};${rules}}`;
}

export const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--t-${name}`).trim();
