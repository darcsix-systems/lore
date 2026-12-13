#!/usr/bin/env node
// lore [dir] opens the viewer. lore check | lore doctor | lore export | lore lsp are described in PLAN.md; lore import-wavedrom and lore import-bitfield convert WaveDrom diagrams.
// lore --version says which version this is; lore update brings this copy up to date (see docs/installing.md).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const app = fileURLToPath(new URL('dist/server/cli.mjs', root));
const checker = fileURLToPath(new URL('dist/server/checkCli.mjs', root));
const doctorRepos = fileURLToPath(new URL('dist/server/doctorCli.mjs', root));
const exporter = fileURLToPath(new URL('dist/server/exportCli.mjs', root));
const importer = fileURLToPath(new URL('dist/server/importCli.mjs', root));
const lsp = fileURLToPath(new URL('dist/server/lspCli.mjs', root));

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

const git = (...a) => execFileSync('git', ['-C', fileURLToPath(root), ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function version() {
  const { version: v } = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  let commit = '';
  try { commit = git('rev-parse', '--short', 'HEAD'); } catch { /* not a git clone */ }
  console.log(`lore ${v}${commit ? ` (${commit})` : ''}`);
}

/**
 * Brings this copy of lore up to date: fetch, fast-forward, and run the installer again. It works on lore's own folder only, never on
 * a docs repo, and only when you ask. `--check` says whether there is anything new and changes nothing. Other options go to the
 * installer, so a copy linked somewhere else is linked there again: `lore update --bin-dir /usr/local/bin`.
 */
function update(options) {
  const check = options.includes('--check');
  const installerArgs = options.filter(o => o !== '--check');
  const fail = (m) => { console.error(`error: ${m}`); process.exitCode = 1; };
  if (!existsSync(new URL('.git', root))) return fail('This copy of lore is not a git clone, so it cannot update itself. Clone the repository again, or see docs/installing.md.');
  try {
    if (git('status', '--porcelain')) return fail('This copy of lore has local changes, so it will not update itself. Commit or discard them first.');
    if (!git('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}')) return fail('This copy of lore does not follow a branch.');
    git('fetch', '--quiet');
    const behind = Number(git('rev-list', '--count', 'HEAD..@{u}'));
    if (behind === 0) { console.log('lore is up to date.'); return; }
    if (check) { console.log(`${behind} new change${behind === 1 ? '' : 's'} to install. Run: lore update`); return; }
    git('pull', '--ff-only', '--quiet');
  } catch (e) {
    const text = `${e.stderr ?? ''}${e.message}`.trim().split('\n')[0];
    return fail(`${text}\nUpdating needs write access to ${fileURLToPath(root)} and a way to reach the repository. See docs/installing.md.`);
  }
  console.log('Updated. Installing...');
  const win = process.platform === 'win32';
  const r = win
    ? spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('install.ps1', root)), ...installerArgs], { stdio: 'inherit' })
    : spawnSync('sh', [fileURLToPath(new URL('install.sh', root)), ...installerArgs], { stdio: 'inherit' });
  if (r.status !== 0) process.exitCode = r.status ?? 1;
}

if (cmd === '--version' || cmd === 'version' || cmd === '-v') version();
else if (cmd === 'update') update(args);
else if (cmd === 'doctor') await doctor();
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
} else if (cmd === 'lsp') {
  needBuild(lsp);          // its messages go to standard error: standard output belongs to the editor
  process.argv.splice(2, 1);
  await load(lsp);
} else if (cmd === undefined || cmd === '-h' || cmd === '--help' || cmd.startsWith('-') || existsSync(cmd) || cmd === '.') {
  needBuild(app);
  await load(app);
} else {
  console.error(`unknown command or directory: ${cmd}\nusage: lore [dir] [--repo <dir>] [--port <n>] [--no-open] | lore check [dir] | lore lsp | lore doctor | lore export <file> | lore import-wavedrom <file> | lore import-bitfield <file> | lore update | lore --version`);
  process.exitCode = 2;
}
