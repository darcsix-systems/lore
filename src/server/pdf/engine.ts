import { existsSync } from 'node:fs';
import path from 'node:path';
import { computeExecutablePath } from '@puppeteer/browsers';
import puppeteer, { type Browser } from 'puppeteer-core';
import { readFileSync } from 'node:fs';
import { TOOL_ROOT } from '../toolRoot.ts';
import { PdfError } from './errors.ts';

/** The pinned PDF engine. engine.json decides the version; install.sh downloads it. */
export function enginePath(): string {
  const { browser, buildId } = JSON.parse(readFileSync(path.join(TOOL_ROOT, 'engine.json'), 'utf8')) as { browser: 'chrome-headless-shell'; buildId: string };
  return computeExecutablePath({ browser: browser as never, buildId, cacheDir: path.join(TOOL_ROOT, '.engine') });
}

export async function launchEngine(): Promise<Browser> {
  const executablePath = enginePath();
  if (!existsSync(executablePath)) throw new PdfError('The PDF engine is not installed. Run ./install.sh (or lore doctor to see what is missing).', 503);
  try {
    return await puppeteer.launch({
      executablePath, headless: 'shell',
      // These keep text layout the same from machine to machine.
      args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-device-scale-factor=1', ...(process.env.LORE_NO_SANDBOX ? ['--no-sandbox'] : [])],
    });
  } catch (e) {
    const root = process.getuid?.() === 0 && !process.env.LORE_NO_SANDBOX;
    throw new PdfError(root ? 'The PDF engine will not run as root. In a container, set LORE_NO_SANDBOX=1.' : `The PDF engine could not start: ${(e as Error).message.split('\n')[0]}`, 503);
  }
}

let queue: Promise<unknown> = Promise.resolve();
/** Exports run one at a time: each starts a browser, and a burst of requests must not exhaust the machine. */
export function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}
