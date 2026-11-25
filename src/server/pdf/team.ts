import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import { inside } from '../paths.ts';
import { TOOL_ROOT } from '../toolRoot.ts';

/** The organisation details for the cover, from the `pdf:` block of the tool's own team config. */
export interface PdfTeam { organisation: string | null; logo: { dataUri: string; position: 'left' | 'right' } | null }

const LOGO_TYPES: Record<string, string> = { '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
const MAX_LOGO = 500_000;

export async function loadPdfTeam(file: string, toolRoot = TOOL_ROOT): Promise<PdfTeam & { problems: string[] }> {
  const none = { organisation: null, logo: null, problems: [] as string[] };
  let pdf: { organisation?: unknown; logo?: unknown; 'logo-position'?: unknown } | undefined;
  try { pdf = (parse(await readFile(file, 'utf8'), { maxAliasCount: 0 }) as { pdf?: typeof pdf } | null)?.pdf; } catch { return none; }
  if (!pdf || typeof pdf !== 'object') return none;
  const problems: string[] = [];
  const organisation = typeof pdf.organisation === 'string' && pdf.organisation.trim() ? pdf.organisation.trim().slice(0, 120) : null;
  let logo: PdfTeam['logo'] = null;
  let position: 'left' | 'right' = 'left';
  if (pdf['logo-position'] !== undefined) {
    if (pdf['logo-position'] === 'left' || pdf['logo-position'] === 'right') position = pdf['logo-position'];
    else problems.push('team.yaml: logo-position must be left or right');
  }
  if (typeof pdf.logo === 'string') {
    try {
      const rootReal = await realpath(toolRoot);
      const real = await realpath(path.resolve(rootReal, pdf.logo));
      const type = LOGO_TYPES[path.extname(real).toLowerCase()];
      if (!inside(rootReal, real)) problems.push('team.yaml: the PDF logo must be inside the tool folder');
      else if (!type) problems.push('team.yaml: the PDF logo must be an SVG, PNG or JPEG');
      else if ((await stat(real)).size > MAX_LOGO) problems.push('team.yaml: the PDF logo is larger than 500 KB');
      else logo = { dataUri: `data:${type};base64,${(await readFile(real)).toString('base64')}`, position };
    } catch { problems.push('team.yaml: the PDF logo file was not found'); }
  }
  return { organisation, logo, problems };
}
