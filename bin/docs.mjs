#!/usr/bin/env node
// Phase 0 CLI: only doctor and export exist so far.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const [cmd, ...args] = process.argv.slice(2);

async function doctor() {
  let ok = true;
  const check = (name, pass, detail = '') => { console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`); ok &&= pass; };
  const major = +process.versions.node.split('.')[0];
  check('Node 22 or newer', major >= 22, process.version);
  let gitVersion = '';
  try { gitVersion = execFileSync('git', ['--version'], { encoding: 'utf8' }).trim(); } catch {}
  check('Git', !!gitVersion, gitVersion);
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
    } catch (e) { check('PDF engine can print', false, e.message.split('\n')[0]); }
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
} else {
  console.error('usage: docs doctor | docs export <file> [-o out.pdf] [--strict]');
  process.exitCode = 2;
}
