// The only code that writes into a docs repo. Two operations, both narrow:
//   saveDocument  replaces the text of an existing Markdown or AsciiDoc file
//   saveImage     adds a new image file, never replacing one
// Both go through resolveSafe or an equivalent check, so nothing outside the repo or inside .git is touched.
import { createHash, randomBytes } from 'node:crypto';
import { chmod, link, lstat, mkdir, open, readFile, realpath, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_IMAGE_FOLDER, parseImageFolder } from '../shared/imageFolder.ts';
import { MAX_DOC_BYTES, docKind } from './kinds.ts';
import { PathError, inside, parseRelPath, resolveSafe } from './paths.ts';
import { SKIP_DIRS } from './repos.ts';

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

/** Reads a document as text, refusing one that is not valid UTF-8: saving it would replace the odd bytes with U+FFFD. */
export async function readText(abs: string): Promise<string> {
  const bytes = await readFile(abs);
  const text = bytes.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(bytes)) throw new PathError('This file is not valid UTF-8, so it cannot be edited here without damaging it', 400);
  return text;
}

export async function readSource(rootReal: string, rel: string) {
  const { abs, rel: safe } = await resolveSafe(rootReal, rel);
  const kind = editableKind(safe);
  const info = await stat(abs);
  if (!info.isFile()) throw new PathError('Not a document', 404);
  if (info.size > MAX_DOC_BYTES) throw new PathError('Document is too large to edit', 400);
  const source = await readText(abs);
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
    const current = await readText(abs);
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
    // A link inside the repo can still lead into .git, which nothing here may write to.
    if (path.relative(rootReal, real).split(path.sep).some(s => s.toLowerCase() === '.git')) throw new PathError('Not available', 403);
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

// ---- New and renamed documents ----

const NEW_EXTENSIONS = new Set(['.md', '.adoc']);
const BAD_NAME = /[\0-\x1f\\:*?"<>|]/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;     // not usable as names on Windows

/**
 * Checks a path typed by a person for a document that does not exist yet. It must stay inside the repo, be
 * visible to the sidebar (no hidden or build folders), and be a name that works on every platform.
 * Returns the cleaned segments.
 */
export function documentSegments(input: unknown): string[] {
  if (typeof input !== 'string' || !input.trim()) throw new PathError('Give a file name, such as guide/setup.md');
  if (input.length > 300) throw new PathError('That path is too long');
  const segments = parseRelPath(input.trim());                  // rejects .., .git, absolute paths and backslashes
  if (segments.length === 0) throw new PathError('Give a file name, such as guide/setup.md');
  for (const seg of segments) {
    if (seg.length > 120) throw new PathError('A name in that path is too long');
    if (seg.startsWith('.')) throw new PathError('Names cannot start with a dot: hidden files and folders are not shown');
    if (BAD_NAME.test(seg) || /[ .]$/.test(seg) || /^\s/.test(seg)) throw new PathError(`"${seg}" has characters that are not allowed in a file name`);
    if (RESERVED.test(seg)) throw new PathError(`"${seg}" is a reserved name on Windows`);
  }
  if (segments.slice(0, -1).some(s => SKIP_DIRS.has(s))) throw new PathError('Folders such as node_modules, build and dist are not shown, so documents cannot go there');
  return segments;
}

const titleFrom = (file: string) => {
  const words = file.replace(/\.[^.]*$/, '').replace(/[-_]+/g, ' ').trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'Untitled';
};

/** Creates a new, small Markdown or AsciiDoc document. It never replaces a file that is already there. */
export async function createDocument(rootReal: string, input: unknown) {
  const segments = documentSegments(input);
  const file = segments.at(-1)!;
  const ext = path.extname(file).toLowerCase();
  if (!NEW_EXTENSIONS.has(ext)) throw new PathError('A new document must end in .md or .adoc');
  const dir = await ensureFolder(rootReal, segments.slice(0, -1));
  const target = path.join(dir, file);
  const first = ext === '.md' ? `# ${titleFrom(file)}\n` : `= ${titleFrom(file)}\n`;
  let handle;
  try {
    handle = await open(target, 'wx', 0o644);                    // fails if anything is there, even a link
    await handle.writeFile(first, 'utf8');
    await handle.sync();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'EEXIST') throw new PathError('A file with that name already exists', 409);
    throw e;
  } finally { await handle?.close(); }
  return { path: segments.join('/'), kind: ext === '.md' ? 'markdown' as const : 'asciidoc' as const, source: first, hash: hashSource(first) };
}

/**
 * Renames or moves an existing document. The extension must stay the same, a link cannot be renamed, and nothing
 * is ever replaced: the new name is claimed with a hard link first, and the old one removed only once that worked.
 * Links in other documents are not updated here: relink.ts does that, only when the person agrees, through `saveDocument`.
 */
export async function renameDocument(rootReal: string, fromInput: unknown, toInput: unknown) {
  if (typeof fromInput !== 'string') throw new PathError('Say which document to rename');
  const { abs, rel: fromSafe } = await resolveSafe(rootReal, fromInput);
  editableKind(fromSafe);
  // resolveSafe follows links; renaming a link would move whatever it points at, so refuse.
  const lexical = path.join(rootReal, ...parseRelPath(fromInput));
  if ((await lstat(lexical)).isSymbolicLink()) throw new PathError('A link cannot be renamed here', 403);

  const segments = documentSegments(toInput);
  const file = segments.at(-1)!;
  if (path.extname(file).toLowerCase() !== path.extname(fromSafe).toLowerCase()) throw new PathError(`The new name must keep the ${path.extname(fromSafe)} extension`);
  const toRel = segments.join('/');
  if (toRel === fromSafe) throw new PathError('That is already its name');

  return serial(abs, async () => {
    const dir = await ensureFolder(rootReal, segments.slice(0, -1));
    const target = path.join(dir, file);
    const there = await lstat(target).catch(() => null);
    if (there) {
      // Only a change of letter case on a case-insensitive disk is allowed to land on "itself".
      const same = !there.isSymbolicLink() && await realpath(target).then(r => r === abs, () => false);
      if (!same) throw new PathError('A file with that name already exists', 409);
      await rename(abs, target);
    } else {
      try { await link(abs, target); await unlink(abs); }
      catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'EEXIST') throw new PathError('A file with that name already exists', 409);
        if (!['EPERM', 'ENOTSUP', 'EXDEV', 'EMLINK', 'ENOSYS', 'EACCES'].includes(code ?? '')) throw e;
        // This disk cannot make hard links: fall back to a plain rename, having just checked the name is free.
        if (await lstat(target).catch(() => null)) throw new PathError('A file with that name already exists', 409);
        await rename(abs, target);
      }
    }
    return { path: toRel, from: fromSafe };
  });
}
