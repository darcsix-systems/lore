import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const made: string[] = [];

/** A scratch folder in the system temp folder that is removed when the test file finishes (see tests/setup.ts). */
export function scratchDir(prefix: string): string {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), prefix)));   // on Windows the temp folder has a short 8.3 name
  made.push(dir);
  return dir;
}

export function removeScratchDirs() {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
}
