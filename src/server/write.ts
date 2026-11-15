// The only code that writes into a docs repo. Two operations, both narrow:
//   saveDocument  replaces the text of an existing Markdown or AsciiDoc file
//   saveImage     adds a new image file, never replacing one
// Both go through resolveSafe or an equivalent check, so nothing outside the repo or inside .git is touched.
import { createHash, randomBytes } from 'node:crypto';
import { chmod, lstat, mkdir, open, readFile, realpath, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_IMAGE_FOLDER, parseImageFolder } from '../shared/imageFolder.ts';
import { MAX_DOC_BYTES, docKind } from './kinds.ts';
import { PathError, inside, parseRelPath, resolveSafe } from './paths.ts';

export const MAX_IMAGE_BYTES = 10_000_000;

/** Thrown when the file on disk is no longer the version the editor started from. */
export class ConflictError extends Error {
  readonly status = 409;
  readonly current: { source: string; hash: string };
  constructor(current: { source: string; hash: string }) { super('The file changed on disk since you opened it'); this.current = current; }
}

export const hashSource = (text: string | Buffer) => createHash('sha256').update(text).digest('hex').slice(0, 32);

/** Only prose formats are editable; standalone HTML is shown, not edited. */
export function editableKind(rel: string) {
  const kind = docKind(rel);
  if (kind !== 'markdown' && kind !== 'asciidoc') throw new PathError('Only Markdown and AsciiDoc files can be edited', 403);
  return kind;
}

export async function readSource(rootReal: string, rel: string) {
  const { abs, rel: safe } = await resolveSafe(rootReal, rel);
  const kind = editableKind(safe);
  const info = await stat(abs);
  if (!info.isFile()) throw new PathError('Not a document', 404);
  if (info.size > MAX_DOC_BYTES) throw new PathError('Document is too large to edit', 400);
  const source = await readFile(abs, 'utf8');
  return { path: safe, kind, source, hash: hashSource(source) };
}

function checkText(text: unknown): string {
  if (typeof text !== 'string') throw new PathError('Send the document text');
  if (Buffer.byteLength(text) > MAX_DOC_BYTES) throw new PathError('Document is too large to save', 400);
  if (text.includes('\0')) throw new PathError('Documents cannot contain NUL characters');
  return text;
}

// Saves to one file at a time, so two requests for the same file can't interleave the check and the write.
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).catch(() => undefined).then(job);
  queues.set(key, run);
  void run.finally(() => { if (queues.get(key) === run) queues.delete(key); }).catch(() => undefined);
  return run;
}

/**
 * Replaces an existing document. `baseHash` is the hash of the text the editor started from;
 * if the file no longer matches it, nothing is written and a ConflictError carries the current text.
 * `overwrite` skips that check, for a person who chose to keep their version.
 */
export async function saveDocument(rootReal: string, rel: string, text: unknown, baseHash: unknown, overwrite = false) {
  const content = checkText(text);
  if (!overwrite && (typeof baseHash !== 'string' || !baseHash)) throw new PathError('Say which version you started from');
  const { abs, rel: safe } = await resolveSafe(rootReal, rel);
  editableKind(safe);
  return serial(abs, async () => {
    const before = await stat(abs);
    if (!before.isFile()) throw new PathError('Not a document', 404);
    const current = await readFile(abs, 'utf8');
    const currentHash = hashSource(current);
    if (!overwrite && currentHash !== baseHash) throw new ConflictError({ source: current, hash: currentHash });

    // Write a sibling file, then rename it over the original, so a crash never leaves half a document.
    // `abs` is the real path, so a symlinked document is replaced at its target, not turned into a plain file.
    const tmp = path.join(path.dirname(abs), `.${path.basename(abs)}.${randomBytes(6).toString('hex')}.tmp`);
    let handle;
    try {
      handle = await open(tmp, 'wx', before.mode & 0o777);
      await handle.writeFile(content, 'utf8');
      await handle.sync();
      await handle.close(); handle = undefined;
      await chmod(tmp, before.mode & 0o777).catch(() => undefined);
      await rename(tmp, abs);
    } catch (e) {
      await handle?.close().catch(() => undefined);
      await unlink(tmp).catch(() => undefined);
      throw e;
    }
    return { path: safe, hash: hashSource(content) };
  });
}

// ---- Images ----

const SIGNATURES: Array<{ ext: string; type: string; test: (b: Buffer) => boolean }> = [
  { ext: '.png', type: 'image/png', test: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: '.jpg', type: 'image/jpeg', test: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: '.gif', type: 'image/gif', test: b => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  { ext: '.webp', type: 'image/webp', test: b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
];

/** Identifies a pasted image from its bytes, not its claimed type. SVG is refused: it can carry script. */
export function sniffImage(bytes: Buffer) {
  return SIGNATURES.find(s => s.test(bytes)) ?? null;
}

const safeStem = (name: string) => {
  const stem = path.posix.basename(name.replace(/\\/g, '/')).replace(/\.[^.]*$/, '')
    .normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return stem || 'image';
};

/** Checks that every existing folder on the way to `rel` stays inside the repo, then creates the missing ones. */
async function ensureFolder(rootReal: string, segments: string[]): Promise<string> {
  let dir = rootReal;
  for (const seg of segments) {
    const next = path.join(dir, seg);
    const info = await lstat(next).catch(() => null);
    if (!info) await mkdir(next);
    else if (!info.isDirectory() && !info.isSymbolicLink()) throw new PathError(`${seg} is not a folder`);
    const real = await realpath(next);
    if (!inside(rootReal, real)) throw new PathError('Path leaves the repository', 403);
    dir = real;
  }
  return dir;
}

/**
 * Stores a pasted or dropped image in `folder`: relative to the document's own folder by default (`images`),
 * or from the repo root when it starts with `/`. The file name is made safe and unique; an existing file is
 * never replaced. Returns the file's repo path and the path to write in the document, relative to it.
 */
export async function saveImage(rootReal: string, docRel: string, bytes: Buffer, suggestedName: string, folder: string = DEFAULT_IMAGE_FOLDER) {
  const { rel: docSafe } = await resolveSafe(rootReal, docRel);
  editableKind(docSafe);
  if (bytes.length === 0) throw new PathError('The image is empty');
  if (bytes.length > MAX_IMAGE_BYTES) throw new PathError('The image is too large', 400);
  const kind = sniffImage(bytes);
  if (!kind) throw new PathError('Only PNG, JPEG, GIF and WebP images can be pasted');

  const docDir = path.posix.dirname(docSafe);
  const clean = parseImageFolder(folder);
  if (!clean) throw new PathError('That is not a usable images folder', 400);
  const fromRoot = clean.startsWith('/');
  const folderSegments = parseRelPath(fromRoot ? clean.slice(1) : clean);      // rejects .., .git, absolute paths
  const segments = [...(fromRoot || docDir === '.' ? [] : docDir.split('/')), ...folderSegments];
  const dir = await ensureFolder(rootReal, segments);
  const stem = safeStem(suggestedName);

  for (let n = 0; n < 50; n++) {
    const file = `${stem}${n ? `-${n + 1}` : ''}${kind.ext}`;
    try {
      const handle = await open(path.join(dir, file), 'wx', 0o644);          // fails if the name is taken
      try { await handle.writeFile(bytes); await handle.sync(); } finally { await handle.close(); }
      const repoPath = path.posix.join(...segments, file);
      return { path: repoPath, relative: path.posix.relative(docDir, repoPath), type: kind.type };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  throw new PathError('Could not find a free file name');
}
