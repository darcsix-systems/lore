export const DEFAULT_IMAGE_FOLDER = 'images';

/**
 * Checks the folder pasted images go in. A plain name is relative to the document's own folder; a leading `/`
 * means from the repo root. Returns the cleaned value, or null if it is not acceptable: no `..`, no `.git`,
 * no backslashes, drive letters or odd characters, so it can only ever name a folder inside the repo.
 */
export function parseImageFolder(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const v = input.trim().replace(/\/+$/, '');
  if (!v || v.length > 100 || /[\0\\:*?"<>|]/.test(v)) return null;
  const rootRelative = v.startsWith('/');
  const segments = v.slice(rootRelative ? 1 : 0).split('/');
  if (rootRelative && v === '/') return null;
  if (segments.some(s => s === '' || s === '.' || s === '..' || s.toLowerCase() === '.git' || /^\s|\s$/.test(s))) return null;
  return v;
}
