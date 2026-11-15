#!/usr/bin/env node
// docs [dir] opens the viewer. docs check | docs doctor | docs export are described in PLAN.md.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const app = fileURLToPath(new URL('dist/server/cli.mjs', root));
const checker = fileURLToPath(new URL('dist/server/checkCli.mjs', root));
const exporter = fileURLToPath(new URL('dist/server/exportCli.mjs', root));

/** The pinned PDF engine, as installed by install.sh. */
async function enginePath() {
  const { computeExecutablePath } = await import('@puppeteer/browsers');
  const { browser, buildId } = JSON.parse(readFileSync(new URL('engine.json', root), 'utf8'));
  return computeExecutablePath({ browser, buildId, cacheDir: fileURLToPath(new URL('.engine', root)) });
}

const [cmd, ...args] = process.argv.slice(2);

async function doctor() {
  let ok = true;
  const check = (name, pass, detail = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); ok &&= pass; };
  const major = +process.versions.node.split('.')[0];
  check('Node 22 or newer', major >= 22, process.version);
  let gitVersion = '';
  try { gitVersion = execFileSync('git', ['--version'], { encoding: 'utf8' }).trim(); } catch {}
  check('Git', !!gitVersion, gitVersion);
  check('App is built', existsSync(app), existsSync(app) ? '' : 'run npm run build, or ./install.sh');
  const engine = await enginePath();
  check('PDF engine installed', existsSync(engine), engine);
  if (existsSync(engine)) {
    try {
      const puppeteer = (await import('puppeteer-core')).default;
      const browser = await puppeteer.launch({ executablePath: engine, headless: 'shell', args: process.env.DOCS_NO_SANDBOX ? ['--no-sandbox'] : [] });
      const page = await browser.newPage();
      await page.setContent('<p>doctor</p>');
      const pdf = await page.pdf();
      await browser.close();
      check('PDF engine can print', pdf.length > 0, `${pdf.length} bytes`);
    } catch (e) {
      const root = process.getuid?.() === 0 && !process.env.DOCS_NO_SANDBOX;
      check('PDF engine can print', false, root ? 'Chrome will not run as root. In a container, set DOCS_NO_SANDBOX=1.' : e.message.split('\n')[0]);
    }
  }
  if (!ok) process.exitCode = 1;
}

if (cmd === 'doctor') await doctor();
else if (cmd === 'export') {
  if (!existsSync(exporter)) { console.error('The app is not built. Run ./install.sh (or npm run build in the tool folder).'); process.exit(1); }
  process.argv.splice(2, 1);          // the exporter reads its own arguments
  await import(exporter);
} else if (cmd === 'check') {
  if (!existsSync(checker)) { console.error('The app is not built. Run ./install.sh (or npm run build in the tool folder).'); process.exit(1); }
  process.argv.splice(2, 1);
  await import(checker);
} else if (cmd === undefined || cmd === '-h' || cmd === '--help' || cmd.startsWith('-') || existsSync(cmd) || cmd === '.') {
  if (!existsSync(app)) { console.error('The app is not built. Run ./install.sh (or npm run build in the tool folder).'); process.exit(1); }
  await import(app);
} else {
  console.error(`unknown command or directory: ${cmd}\nusage: docs [dir] [--repo <dir>] [--port <n>] [--no-open] | docs check [dir] | docs doctor | docs export <file>`);
  process.exitCode = 2;
}
