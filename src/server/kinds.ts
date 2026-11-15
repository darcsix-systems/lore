import path from 'node:path';
import type { DocKind } from '../shared/api.ts';

const DOC_EXT: Record<string, DocKind> = {
  '.md': 'markdown', '.markdown': 'markdown', '.mdown': 'markdown',
  '.adoc': 'asciidoc', '.asciidoc': 'asciidoc',
  '.html': 'html', '.htm': 'html',
};
export function docKind(file: string): DocKind | null {
  return DOC_EXT[path.extname(file).toLowerCase()] ?? null;
}

/** The largest document the tool will render, edit, index or export. */
export const MAX_DOC_BYTES = 2_000_000;

/** Files the app will serve besides documents. Everything else is refused. */
export const ASSET_TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
};
/** Extra types a standalone HTML document may load from its own repo. */
export const RAW_EXTRA_TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
};
export const HTML_TYPE = 'text/html; charset=utf-8';
export const assetType = (file: string) => ASSET_TYPES[path.extname(file).toLowerCase()] ?? null;
