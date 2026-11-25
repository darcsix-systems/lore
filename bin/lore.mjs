#!/usr/bin/env node
// lore [dir] opens the viewer. lore check | lore doctor | lore export are described in PLAN.md; lore import-wavedrom and lore import-bitfield convert WaveDrom diagrams.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const app = fileURLToPath(new URL('dist/server/cli.mjs', root));
const checker = fileURLToPath(new URL('dist/server/checkCli.mjs', root));
const doctorRepos = fileURLToPath(new URL('dist/server/doctorCli.mjs', root));
const exporter = fileURLToPath(new URL('dist/server/exportCli.mjs', root));
const importer = fileURLToPath(new URL('dist/server/importCli.mjs', root));

/** The pinned PDF engine, as installed by install.sh. */
async function enginePath() {
  const { computeExecutablePath } = await import('@puppeteer/browsers');
  const { browser, buildId } = JSON.parse(readFileSync(new URL('engine.json', root), 'utf8'));
  return computeExecutablePath({ browser, buildId, cacheDir: fileURLToPath(new URL('.engine', root)) });
}

/** import() takes a URL: a bare Windows path (C:\...) is refused. */
const load = file => import(pathToFileURL(file).href);

const [cmd, ...args] = process.argv.slice(2);

function needBuild(file) {
  if (existsSync(file)) return;
  console.error('The app is not built. Run ./install.sh (or npm run build in the tool folder).');
  process.exit(1);
}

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
      const browser = await puppeteer.launch({ executablePath: engine, headless: 'shell', args: process.env.LORE_NO_SANDBOX ? ['--no-sandbox'] : [] });
      const page = await browser.newPage();
      await page.setContent('<p>doctor</p>');
      const pdf = await page.pdf();
      await browser.close();
      check('PDF engine can print', pdf.length > 0, `${pdf.length} bytes`);
    } catch (e) {
      const root = process.getuid?.() === 0 && !process.env.LORE_NO_SANDBOX;
      check('PDF engine can print', false, root ? 'Chrome will not run as root. In a container, set LORE_NO_SANDBOX=1.' : e.message.split('\n')[0]);
    }
  }
  // Problems with the repos that are open are warnings, not failures: lore still works.
  if (existsSync(doctorRepos)) await load(doctorRepos);
  if (!ok) process.exitCode = 1;
}

if (cmd === 'doctor') await doctor();
else if (cmd === 'export') {
  needBuild(exporter);
  process.argv.splice(2, 1);          // the exporter reads its own arguments
  await load(exporter);
} else if (cmd === 'import-wavedrom' || cmd === 'import-bitfield') {
  needBuild(importer);
  process.argv[2] = cmd.slice('import-'.length);          // the importer is told which kind of diagram, then reads its own arguments
  await load(importer);
} else if (cmd === 'check') {
  needBuild(checker);
  process.argv.splice(2, 1);
  await load(checker);
} else if (cmd === undefined || cmd === '-h' || cmd === '--help' || cmd.startsWith('-') || existsSync(cmd) || cmd === '.') {
  needBuild(app);
  await load(app);
} else {
  console.error(`unknown command or directory: ${cmd}\nusage: lore [dir] [--repo <dir>] [--port <n>] [--no-open] | lore check [dir] | lore doctor | lore export <file> | lore import-wavedrom <file> | lore import-bitfield <file>`);
  process.exitCode = 2;
}
