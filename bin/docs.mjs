#!/usr/bin/env node
// docs [dir] opens the viewer. docs doctor | docs export are described in PLAN.md.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../dist/server/cli.mjs', import.meta.url));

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
  const { enginePath } = await import('../spikes/phase0/export.mjs');
  const engine = enginePath();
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
  const { exportPdf } = await import('../spikes/phase0/export.mjs');
  const strict = args.includes('--strict');
  const rest = args.filter(a => a !== '--strict');
  const o = rest.indexOf('-o');
  const output = o >= 0 ? rest.splice(o, 2)[1] : rest[0]?.replace(/\.[^.]+$/, '.pdf');
  if (!rest[0]) { console.error('usage: docs export <file> [-o out.pdf] [--strict]'); process.exit(2); }
  try { const r = await exportPdf(rest[0], output, { strict }); console.log(`${r.output} (${r.prov.status})`); }
  catch (e) { console.error(`error: ${e.message}`); process.exitCode = 1; }
} else if (cmd === undefined || cmd === '-h' || cmd === '--help' || cmd.startsWith('-') || existsSync(cmd) || cmd === '.') {
  if (!existsSync(app)) { console.error('The app is not built. Run ./install.sh (or npm run build in the tool folder).'); process.exit(1); }
  await import(app);
} else {
  console.error(`unknown command or directory: ${cmd}\nusage: docs [dir] [--repo <dir>] [--port <n>] [--no-open] | docs doctor | docs export <file>`);
  process.exitCode = 2;
}
