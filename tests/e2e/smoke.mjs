// End-to-end check: starts the real server on a copy of the sample docs and drives it in the pinned browser.
// Run with: npm run build && npm run e2e
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { computeExecutablePath } from '@puppeteer/browsers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const enginePath = () => { const { browser, buildId } = JSON.parse(readFileSync(path.join(root, 'engine.json'), 'utf8')); return computeExecutablePath({ browser, buildId, cacheDir: path.join(root, '.engine') }); };
const shots = path.join(root, 'out', 'e2e');
mkdirSync(shots, { recursive: true });
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';   // CodeMirror's Mod- is Cmd on a Mac
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd, stdio: 'pipe' });

const dir = mkdtempSync(path.join(tmpdir(), 'lore-e2e-'));
const repo = path.join(dir, 'sample-docs');
cpSync(path.join(root, 'tests/fixtures/sample-docs'), repo, { recursive: true });
writeFileSync(path.join(repo, 'xss.md'), '# XSS probe\n\n<script>window.__pwned = 1</script>\n<img src=x onerror="window.__pwned = 2">\n<a href="javascript:window.__pwned=3" id="evil">click</a>\n<iframe src="javascript:window.__pwned=4"></iframe>\n');
writeFileSync(path.join(repo, 'roadmap.md'), '# Roadmap\n\nSchedule overview.\n\n```timeline\nid: roadmap\ntitle: Product roadmap\ntoday: 2026-06-15\naxis: { labels: [month, quarter, year] }\nrows:\n  - label: Chip X\n    start: 2026-01-05\n    phases:\n      - { name: Development, end: 2026-09-30, margin: 2w }\n      - { name: Manufacture, duration: 4m, margin: -1w/+3w }\n    milestones:\n      - { name: Tape-out, date: 2026-09-30, margin: 1w, symbol: flag }\n```\n');
writeFileSync(path.join(repo, 'charts.md'), '# Charts\n\n```mermaid\npie showData\n  title Area\n  "A" : 40\n  "B" : 30\n  "C" : 20\n  "D" : 10\n```\n\n```mermaid\nxychart-beta\n  title "Rate"\n  x-axis [a, b, c]\n  y-axis "n" 0 --> 10\n  bar [3, 6, 9]\n```\n\n```mermaid\npacket-beta\ntitle Header\n0-15: "Source"\n16-31: "Destination"\n```\n');
writeFileSync(path.join(repo, 'roadmap-broken.md'), '# Broken roadmap\n\n```timeline\nrows:\n  - phasez: []\n```\n');
writeFileSync(path.join(repo, 'apb.md'), '# APB\n\nA write transfer.\n\n```timing\ntitle: APB write\nticks: 6\nsignals:\n  - { name: PCLK, clock: rising }\n  - { name: PSEL, type: control, wave: "0 1 . . 0 0" }\n  - { name: PADDR, type: data, wave: "x [0x40] . . x x" }\narrows:\n  - "PSEL@1 -> PADDR@2: setup"\n```\n');
writeFileSync(path.join(repo, 'apb-broken.md'), '# Broken\n\n```timing\nsignals:\n  - { name: A, wave: "0 q" }\n```\n');
writeFileSync(path.join(repo, 'reg.md'), '# Reg\n\nA register.\n\n```register\ntitle: CTRL\nbits: 16\nfields:\n  - { name: EN, bits: 1, type: control, attr: RW }\n  - { name: MODE, bits: 3, type: control, value: 5 }\n  - { bits: 4 }\n  - { name: DIV, bits: 8, type: data }\n```\n');
writeFileSync(path.join(repo, 'regmap.md'), '# Map\n\n```regmap\ntitle: Block registers\nbase: 0x4000_0000\nregisters:\n  - name: CTRL\n    offset: 0x0\n    fields:\n      - { name: EN, bits: 1, type: RW, access: RW, reset: 1, desc: Enable. }\n      - { name: MODE, bits: 3, type: RW, access: RW, reset: 0 }\n  - { name: STATUS, offset: 0x4, access: RO, reset: 0 }\n```\n\n[Jump to CTRL](#regmap0-ctrl)\n');
writeFileSync(path.join(repo, 'mem.md'), '# Mem\n\n```memory\nid: soc\ntitle: SoC map\nregions:\n  - { name: ROM, base: 0x0, size: 64K, type: rom }\n  - { name: RAM, base: 0x2000_0000, size: 256K, type: ram }\n```\n');
writeFileSync(path.join(repo, 'graphs.md'), '# Graphs\n\n```block\nid: soc\nblocks:\n  - CPU\n  - Bus\n  - { name: Mem, type: memory }\nlinks:\n  - CPU <-> Bus: AXI\n  - Bus -> Mem\n```\n\n```state\nid: fsm\nstates: [Idle, Run]\ntransitions:\n  - (*) -> Idle\n  - Idle -> Run: go\n  - Run -> Run: tick\n```\n');
writeFileSync(path.join(repo, 'logic.md'), '# Logic\n\n```logic\nparts:\n  - { kind: input, name: a }\n  - { kind: input, name: b }\n  - { kind: nand, name: g }\n  - { kind: output, name: y }\nwires:\n  - a -> g\n  - b -> g\n  - g -> y\n```\n');
writeFileSync(path.join(repo, 'reg-broken.md'), '# Broken\n\n```register\nfields:\n  - { name: A, bits: 0 }\n```\n');
git(repo, 'init', '-q', '-b', 'main'); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'sample'); git(repo, 'tag', 'v2.1');

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? `: ${detail}` : ''}`); };

const cfgDir = path.join(dir, 'config');            // the person's settings, kept apart from the docs repo
const teamFile = path.join(dir, 'team.yaml');
writeFileSync(teamFile, 'theme:\n  default: modern-dark\n');
const servers = [];
async function startServer(extraArgs = [], env = {}) {
  const server = spawn('node', [path.join(root, 'bin/lore.mjs'), repo, '--no-open', ...extraArgs], {
    stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, LORE_CONFIG_DIR: cfgDir, LORE_TEAM_FILE: teamFile, ...env } });
  servers.push(server);
  const url = await new Promise((resolve, reject) => {
    let out = '';
    server.stdout.on('data', d => { out += d; const m = out.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=\S+/); if (m) resolve(m[0]); });
    server.on('exit', c => reject(new Error(`server exited with ${c}`)));
    setTimeout(() => reject(new Error('server did not start')), 20000);
  });
  return { url, stop: () => server.kill() };
}
const main = await startServer();
const url = main.url;
const origin = new URL(url).origin;

process.on('unhandledRejection', e => { console.error('unhandled:', e); for (const sv of servers) sv.kill(); process.exit(2); });
const browser = await puppeteer.launch({ executablePath: enginePath(), headless: 'shell', args: process.env.LORE_NO_SANDBOX ? ['--no-sandbox'] : [], defaultViewport: { width: 1440, height: 900 } });
try {
  const page = await browser.newPage();
  const problems = [];
  let probing = false;
  const expected = [];   // the sandbox and CSP report what they block; that is the protection working
  page.on('console', m => {
    if (probing || (m.type() !== 'error' && m.type() !== 'warning')) return;
    (/\/raw\/|tracker\.png|\/api\/(files|rename)\//.test(m.text() + (m.location()?.url ?? '')) ? expected : problems).push(`console ${m.type()}: ${m.text()} ${m.location()?.url ?? ''}`);
  });
  page.on('pageerror', e => problems.push(`page error: ${e.message}`));
  // Event streams are cut off when a page moves on (and the follow page closes its own when the editor goes): not a fault.
  page.on('requestfailed', r => (/tracker\.png|\/api\/events\/|\/api\/follow\/events/.test(r.url()) ? expected : problems).push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
  let acceptDialog = null;      // set by a step that expects a confirm() and wants to accept it
  page.on('dialog', d => {
    if (acceptDialog && d.message().includes(acceptDialog)) { acceptDialog = null; void d.accept(); return; }
    problems.push(`dialog: ${d.message()}`); void d.dismiss();
  });
  await page.evaluateOnNewDocument(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  const shadow = fn => page.evaluate(`(() => { const r = document.querySelector('.doc-host').shadowRoot; return (${fn})(r); })()`);
  const shot = name => page.screenshot({ path: path.join(shots, `${name}.png`) });

  // 1. Unauthenticated access is refused.
  const anon = await browser.createBrowserContext();
  const anonPage = await anon.newPage();
  const anonRes = await anonPage.goto(`${origin}/api/repos`);
  check('API refuses a browser without the session', anonRes.status() === 401);
  await anon.close();

  // 2. Log in through the printed link and land on the README.
  await page.goto(url, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('login redirects to the app without the token in the URL', !page.url().includes('t='), page.url());
  const second = await browser.createBrowserContext();
  const secondPage = await second.newPage();
  const reuse = await secondPage.goto(url);
  check('the login link cannot be used a second time', reuse.status() === 401, String(reuse.status()));
  await second.close();
  check('opens the README by default', page.url().endsWith('/view/sample-docs/README.md'), page.url());
  check('page title comes from front matter', (await page.title()).startsWith('Platform Documentation'), await page.title());
  check('heading rendered inside a shadow root', await shadow(r => r.querySelector('h1')?.textContent === 'Platform Documentation'));
  check('broken link is marked', await shadow(r => !!r.querySelector('a.broken-link')));
  check('remote image is blocked, with a notice', await shadow(r => !r.querySelector('img[src^="http"]') && !!r.querySelector('.blocked-image')) && (await page.$('.notice.info')) !== null);
  check('local image goes through the asset route', await shadow(r => r.querySelector('img')?.getAttribute('src') === '/api/asset/sample-docs/assets/diagram.svg'));
  check('local image actually loaded', await shadow(r => { const i = r.querySelector('img'); return !!i && i.complete && i.naturalWidth > 0; }));
  check('code is highlighted', await shadow(r => !!r.querySelector('pre.shiki span[style*="--shiki"]')));
  check('git chip shows branch, tag and clean state', await page.evaluate(() => { const t = document.querySelector('.git').textContent; return t.includes('main') && t.includes('v2.1') && t.includes('clean'); }));
  check('file tree lists the documents', await page.evaluate(() => [...document.querySelectorAll('.tree .file')].length >= 5));
  await shot('01-readme');

  // 3. Navigate to AsciiDoc by clicking a link inside the document.
  await page.evaluate(() => document.querySelector('.doc-host').shadowRoot.querySelector('a[data-doc][href*="architecture"]').click());
  await page.waitForFunction(() => location.pathname.endsWith('architecture.adoc') && document.querySelector('.doc-host')?.shadowRoot?.querySelector('h1')?.textContent === 'Architecture Overview', { timeout: 15000 });
  check('in-document link navigates without a page load', true);
  check('AsciiDoc admonitions render', await shadow(r => r.querySelectorAll('.admonitionblock').length >= 3));
  check('AsciiDoc include is expanded (with level offset)', await shadow(r => /Connections: 500/.test(r.textContent) && r.querySelector('#_limits')?.tagName === 'H3'));
  check('AsciiDoc maths rendered', await shadow(r => r.querySelectorAll('.katex').length >= 2));
  await page.waitForFunction(() => document.querySelector('.doc-host').shadowRoot.querySelector('pre.mermaid.rendered svg'), { timeout: 30000 }).catch(() => {});
  check('Mermaid diagram drawn', await shadow(r => !!r.querySelector('pre.mermaid.rendered svg')));
  check('contents list follows the headings', await page.evaluate(() => [...document.querySelectorAll('.toc li')].map(l => l.textContent).join('|').includes('Failure Handling')));
  await shot('02-architecture');

  // 4. Contents link sets a deep link and scrolls.
  await page.evaluate(() => [...document.querySelectorAll('.toc a')].find(a => a.textContent === 'Failure Handling').click());
  await page.waitForFunction(() => location.hash === '#_failure_handling');
  await new Promise(r => setTimeout(r, 400));
  check('contents link scrolls the heading into view', await shadow(r => { const top = r.getElementById('_failure_handling').getBoundingClientRect().top; return top >= 40 && top < 800; }));
  check('contents list highlights the active section', await page.evaluate(() => document.querySelector('.toc li.active')?.textContent === 'Failure Handling'));
  await page.goto(`${origin}/view/sample-docs/guide/architecture.adoc#_failure_handling`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  await new Promise(r => setTimeout(r, 800));
  check('a deep link opens at its heading after a full load', await shadow(r => { const top = r.getElementById('_failure_handling').getBoundingClientRect().top; return top >= 0 && top < 500; }));

  // 5. Markdown features and maths.
  await page.goto(`${origin}/view/sample-docs/guide/api.md`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.querySelector('.doc-host')?.shadowRoot?.querySelector('pre.mermaid.rendered svg'), { timeout: 30000 }).catch(() => {});
  check('Markdown maths, tables, task lists and footnotes', await shadow(r => !!r.querySelector('.katex-display') && !!r.querySelector('table') && r.querySelectorAll('input[type=checkbox]').length === 3 && !!r.querySelector('.footnotes')));
  check('Mermaid sequence diagram drawn', await shadow(r => !!r.querySelector('pre.mermaid.rendered svg')));
  await shot('03-api');

  // 6. Standalone HTML runs in a sandbox.
  await page.goto(`${origin}/view/sample-docs/reference/release-notes.html`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.html-frame iframe');
  const sandbox = await page.$eval('.html-frame iframe', f => f.getAttribute('sandbox'));
  check('HTML is framed with an empty sandbox attribute', sandbox === '', String(sandbox));
  await new Promise(r => setTimeout(r, 500));
  const frame = page.frames().find(f => f.url().includes('/raw/'));
  const text = frame ? await frame.evaluate(() => document.body.innerText).catch(() => '') : '';
  check('HTML content is shown', text.includes('Release Notes 2.1'), text.slice(0, 80));
  check('the HTML page script did not run', !text.includes('SCRIPT RAN'));
  await shot('04-html');

  // 7. Hostile markup is inert.
  await page.goto(`${origin}/view/sample-docs/xss.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  await shadow(r => r.querySelector('#evil')?.click());
  await new Promise(r => setTimeout(r, 500));
  check('injected script, handlers and javascript: links did nothing', (await page.evaluate(() => window.__pwned)) === undefined);
  check('no iframe or script elements in the document', await shadow(r => !r.querySelector('iframe, script, [onerror], [onclick]')));

  // 8. The API has no way to change anything. (Cross-origin and Host attacks are covered in tests/security.test.ts.)
  probing = true;
  const hostile = await page.evaluate(async origin => {
    const r1 = await fetch(`${origin}/api/repos`, { headers: { Accept: 'application/json' } });
    const r2 = await fetch(`${origin}/api/doc/sample-docs/README.md`, { method: 'POST' }).catch(() => ({ status: 0 }));
    return { get: r1.status, post: r2.status };
  }, origin);
  probing = false;
  check('the document API is read-only: GET works, POST has no route', hostile.get === 200 && hostile.post === 404, JSON.stringify(hostile));

  check('the sandbox blocked the page script and the CSP blocked the remote image', expected.some(e => /sandboxed/.test(e)) && expected.some(e => /tracker\.png/.test(e)), expected.join('\n   '));

  // 8b. Theming: choose, customise, preview, save, import, and the layers.
  const setField = async (sel, value) => { await page.$eval(sel, e => { e.focus(); e.select(); }); await page.keyboard.type(value); };
  const css = name => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  const bodyBg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.goto(`${origin}/view/sample-docs/guide/architecture.adoc`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => document.querySelector('.doc-host')?.shadowRoot?.querySelector('pre.mermaid.rendered svg'), { timeout: 30000 });
  check('the default theme is the modern dark one', (await bodyBg()) === 'rgb(14, 17, 22)' && (await css('--t-accent')) === '#6cb6ff', await bodyBg());
  const diagramBefore = await shadow(r => r.querySelector('pre.mermaid.rendered').innerHTML);
  await page.click('button[aria-label="Theme settings"]');
  await page.waitForSelector('.theme-panel select');
  check('the panel names the team default', await page.$eval('.theme-panel select', s => s.selectedOptions[0].textContent.includes('Team default (Modern Dark)')));
  await page.select('.theme-panel select', 'modern-light');
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(255, 255, 255)');
  check('choosing a built-in theme restyles the page and document', await shadow(r => getComputedStyle(r.querySelector('.doc')).color === 'rgb(31, 41, 55)'));
  await page.waitForFunction(b => { const d = document.querySelector('.doc-host').shadowRoot.querySelector('pre.mermaid.rendered svg'); return d && d.parentElement.innerHTML !== b; }, { timeout: 15000 }, diagramBefore).catch(() => {});
  check('diagrams are drawn again in the new theme', await shadow(r => r.querySelector('pre.mermaid.rendered svg') !== null) && (await shadow(r => r.querySelector('pre.mermaid.rendered').innerHTML)) !== diagramBefore);
  await shot('05-light');
  check('the choice is saved in the person\'s settings, not the repo', readFileSync(path.join(cfgDir, 'config.yaml'), 'utf8').includes('theme: modern-light'));
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(255, 255, 255)', { timeout: 8000 }).catch(() => undefined);   // a slow machine paints late
  check('the choice survives a reload', (await bodyBg()) === 'rgb(255, 255, 255)');

  await page.click('button[aria-label="Theme settings"]');
  await page.waitForSelector('.theme-panel .box');
  await page.type('.theme-panel .box input[type=text]', 'Team Blue');
  await page.click('.theme-panel .box button.primary');
  await page.waitForSelector('.theme-panel .editor');
  await page.evaluate(() => document.querySelectorAll('.theme-panel .editor details').forEach(d => { d.open = true; }));
  check('a built-in theme is copied rather than edited', await page.$eval('.theme-panel select', s => s.selectedOptions[0].textContent === 'Team Blue'));
  await shot('06a-theme-panel');
  const accentField = '#tok-accent';
  await setField(accentField, '#cc0000');
  await new Promise(r => setTimeout(r, 200));
  check('edits preview live', (await css('--t-accent')) === '#cc0000');
  check('the panel shows unsaved changes', await page.$eval('.theme-panel footer .status', e => e.textContent === 'Unsaved changes'));
  await setField(accentField, 'red; }');
  check('an invalid value is flagged and not applied', (await css('--t-accent')) === '#cc0000' && (await page.$('.field .error')) !== null);
  await setField(accentField, '#cc0000');
  // Unreadable body text raises the contrast warning.
  await setField('#tok-text', '#f4f4f4');
  await new Promise(r => setTimeout(r, 200));
  check('low contrast is reported', await page.$eval('.theme-panel .contrast summary', e => /below 4\.5:1/.test(e.textContent)));
  await page.click('.theme-panel footer button:not(.primary)');   // Revert
  await new Promise(r => setTimeout(r, 200));
  check('revert restores the saved values', (await css('--t-accent')) === '#0b63c5' && (await css('--t-text')) === '#1f2937', await css('--t-accent'));
  await setField(accentField, '#cc0000');
  await page.type('.theme-panel textarea', 'h1 { color: rgb(204, 0, 0); } @import "x";');
  check('unsafe custom CSS is refused and not applied', (await page.$('.theme-panel textarea[aria-invalid="true"]')) !== null && await shadow(r => getComputedStyle(r.querySelector('h1')).color !== 'rgb(204, 0, 0)'));
  await setField('.theme-panel textarea', 'h1 { color: rgb(204, 0, 0); }');
  await new Promise(r => setTimeout(r, 200));
  check('custom CSS applies to the document but not the app', await shadow(r => getComputedStyle(r.querySelector('h1')).color === 'rgb(204, 0, 0)') && await page.$eval('.brand', e => getComputedStyle(e).color !== 'rgb(204, 0, 0)'));
  await page.click('.theme-panel footer button.primary');
  await page.waitForFunction(() => document.querySelector('.theme-panel footer .status')?.textContent === 'Saved');
  const saved = JSON.parse(readFileSync(path.join(cfgDir, 'themes', 'team-blue.json'), 'utf8'));
  check('saving writes only the changes, as a theme file in the settings folder', saved.extends === 'modern-light' && saved.tokens.accent === '#cc0000' && Object.keys(saved.tokens).length === 1 && saved.customCss.includes('204, 0, 0'), JSON.stringify(saved));
  await shot('06-custom-theme');

  const importFile = path.join(dir, 'imported.json');
  writeFileSync(importFile, JSON.stringify({ id: 'ocean', name: 'Ocean', mode: 'dark', tokens: { bg: '#06202e', surface: '#0a2c3f', text: '#dcecf5' } }));
  await (await page.$('.theme-panel input[type=file]')).uploadFile(importFile);
  await page.waitForFunction(() => document.querySelector('.theme-panel select')?.selectedOptions[0]?.textContent === 'Ocean', { timeout: 10000 });
  check('an imported theme is added and applied', (await bodyBg()) === 'rgb(6, 32, 46)', await bodyBg());
  const badFile = path.join(dir, 'bad.json');
  writeFileSync(badFile, JSON.stringify({ id: 'evil', name: 'Evil', mode: 'dark', tokens: { bg: 'url(https://evil.example/x)' } }));
  await (await page.$('.theme-panel input[type=file]')).uploadFile(badFile);
  await page.waitForSelector('.theme-panel .note.error');
  check('an invalid import is refused with a reason', await page.$eval('.theme-panel .note.error', e => e.textContent.includes('Not a valid theme')));
  acceptDialog = 'Delete';
  await page.click('.theme-panel button.danger');
  await page.waitForFunction(() => ![...document.querySelectorAll('.theme-panel select option')].some(o => o.textContent === 'Ocean'));
  check('a personal theme can be deleted', true);
  await page.select('.theme-panel select', '__team__');
  await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgb(14, 17, 22)');
  check('choosing the team default goes back to it', !readFileSync(path.join(cfgDir, 'config.yaml'), 'utf8').includes('theme:'));
  const repoStatus = execFileSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' });
  check('the docs repo is untouched by theming', repoStatus.trim() === '?? xss.md'.replace('?? xss.md', '').trim() || repoStatus.trim() === '', repoStatus);

  // The layers: team default, person, session.
  const light = path.join(dir, 'light-team.yaml');
  writeFileSync(light, 'theme:\n  default: modern-light\n');
  const fresh = path.join(dir, 'config2');
  const themeOf = async (u) => {
    const ctx = await browser.createBrowserContext(); const p = await ctx.newPage();
    await p.goto(u, { waitUntil: 'networkidle2' }); await p.waitForSelector('.doc-host');
    const mode = await p.evaluate(() => document.documentElement.dataset.mode); await ctx.close(); return mode;
  };
  const teamRun = await startServer([], { LORE_TEAM_FILE: light, LORE_CONFIG_DIR: fresh });
  check('the team default applies when the person has no choice', (await themeOf(teamRun.url)) === 'light');
  teamRun.stop();
  const sessionRun = await startServer(['--theme', 'modern-dark'], { LORE_TEAM_FILE: light, LORE_CONFIG_DIR: fresh });
  check('--theme overrides it for one run', (await themeOf(sessionRun.url)) === 'dark');
  sessionRun.stop();

  // PDF export from the browser: a clean document, then the same one with an uncommitted edit.
  const dl = path.join(dir, 'downloads'); mkdirSync(dl);
  const cdp = await page.createCDPSession();
  await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dl });
  const downloaded = async (name, ms = 30000) => {
    const file = path.join(dl, name);
    for (const t = Date.now(); Date.now() - t < ms;) {
      try { const b = readFileSync(file); if (b.length > 1000 && b.subarray(-6).toString().includes('EOF')) return b; } catch { /* not yet */ }
      await new Promise(r => setTimeout(r, 200));
    }
    return null;
  };
  await page.goto(`${origin}/view/sample-docs/README.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('the PDF button is offered for a document in a git repo', await page.$eval('.pdf-button', b => !b.disabled));
  await page.click('.pdf-button');
  const pdf1 = await downloaded('README.pdf');
  check('the PDF button downloads a PDF', pdf1 !== null && pdf1.subarray(0, 5).toString() === '%PDF-');
  await page.waitForSelector('[data-testid=pdf-note]');
  const note1 = await page.$eval('[data-testid=pdf-note]', n => n.textContent);
  check('a clean export is reported as made, not as a draft', note1.includes('README.pdf was made.') && !note1.includes('DRAFT'), note1);
  check('the button is usable again afterwards', await page.$eval('.pdf-button', b => !b.disabled));
  rmSync(path.join(dl, 'README.pdf'));
  const readme = path.join(repo, 'README.md');
  const original = readFileSync(readme, 'utf8');
  writeFileSync(readme, original + '\nAn uncommitted line.\n');
  await page.reload({ waitUntil: 'networkidle2' }); await page.waitForSelector('.doc-host');
  await page.click('.pdf-button');
  check('an uncommitted edit still exports, and is marked DRAFT', await downloaded('README.pdf') !== null
    && (await page.waitForSelector('[data-testid=pdf-note]').then(() => page.$eval('[data-testid=pdf-note]', n => n.textContent))).includes('marked DRAFT'));
  writeFileSync(readme, original);
  check('exporting left the docs repo as it was', execFileSync('git', ['-C', repo, 'status', '--porcelain']).toString().trim() === '');

  // Timeline diagrams: drawn in the page, and saved as standalone files from the strip over each one.
  await page.goto(`${origin}/view/sample-docs/roadmap.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a timeline block is drawn as an SVG, with no script and no painted background',
    await shadow(r => { const t = r.querySelector('.timeline[data-timeline="0"] svg.tl'); return !!t && !t.querySelector('script, foreignObject') && !r.querySelector('code.language-timeline') && getComputedStyle(t).backgroundColor === 'rgba(0, 0, 0, 0)'; }));
  check('its text takes the colour of the document text, so it follows the theme',
    await shadow(r => getComputedStyle(r.querySelector('.tl-title')).fill === getComputedStyle(r.querySelector('p')).color));
  check('it shows its phases, milestone and uncertainty', await shadow(r => r.querySelectorAll('.tl-seg').length >= 2 && !!r.querySelector('.tl-ms') && !!r.querySelector('.tl-hatch') && !!r.querySelector('.tl-today')));
  check('the export strip is offered over it', await shadow(r => [...r.querySelectorAll('.timeline-tools button')].map(b => b.textContent).join() === 'HTML,SVG,PNG' && !!r.querySelector('.timeline-tools select')));
  await shot('timeline');
  const fileNamed = async (name, ms = 10000) => {
    for (const t = Date.now(); Date.now() - t < ms;) {
      try { const b = readFileSync(path.join(dl, name), 'utf8'); if (b.length > 1000) return b; } catch { /* not yet */ }
      await new Promise(r => setTimeout(r, 150));
    }
    return null;
  };
  const press = (label, scheme) => page.evaluate(`(() => { const r = document.querySelector('.doc-host').shadowRoot;
    const s = r.querySelector('.timeline-tools select'); s.value = ${JSON.stringify(scheme)}; s.dispatchEvent(new Event('change'));
    [...r.querySelectorAll('.timeline-tools button')].find(b => b.textContent === ${JSON.stringify(label)}).click(); })()`);
  await press('HTML', 'dark');
  const tlHtml = await fileNamed('roadmap-roadmap.html');
  check('HTML is saved as a page that needs nothing else', tlHtml !== null && tlHtml.startsWith('<!doctype html>') && tlHtml.includes('<svg') && !/<script|<link|https?:\/\/(?!www\.w3\.org)/.test(tlHtml));
  check('the scheme chosen in the strip is used, and the strip itself is not in the file', tlHtml !== null && tlHtml.includes('--tl-text:#e2e8f0') && !tlHtml.includes('prefers-color-scheme') && !tlHtml.includes('timeline-tools'));
  await press('SVG', 'auto');
  const tlSvg = await fileNamed('roadmap-roadmap.svg');
  check('SVG is saved with its style sheet inside, following the viewer', tlSvg !== null && tlSvg.startsWith('<?xml') && tlSvg.includes('xmlns="http://www.w3.org/2000/svg"') && tlSvg.includes('prefers-color-scheme:dark') && !tlSvg.includes('timeline-tools'));
  if (tlSvg !== null) {
    // The saved SVG must open on its own, in the browser, as an image with a transparent background.
    const page2 = await browser.newPage();
    await page2.setContent(`<body style="margin:0;background:#123456"><img id="i" src="data:image/svg+xml;base64,${Buffer.from(tlSvg).toString('base64')}">`);
    await page2.waitForFunction(() => document.getElementById('i').complete);
    check('the saved SVG loads as an image', await page2.evaluate(() => document.getElementById('i').naturalWidth === 960));
    await page2.close();
  }
  await page.goto(`${origin}/view/sample-docs/roadmap-broken.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a mistake in a timeline is shown above its source, with no export strip', await shadow(r => /Timeline error: Unknown key "phasez"/.test(r.querySelector('.diagram-error')?.textContent ?? '') && !r.querySelector('.timeline-tools') && !!r.querySelector('.timeline-failed pre')));
  check('exporting left the docs repo as it was (timelines)', execFileSync('git', ['-C', repo, 'status', '--porcelain']).toString().trim() === '');

  // Timing diagrams: drawn in the page, with the palette for the theme and no painted background.
  await page.goto(`${origin}/view/sample-docs/apb.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a timing block is drawn as an SVG, with no script and no painted background',
    await shadow(r => { const t = r.querySelector('.timing[data-timing="0"] svg.tm'); return !!t && !t.querySelector('script, foreignObject') && !r.querySelector('code.language-timing') && getComputedStyle(t).backgroundColor === 'rgba(0, 0, 0, 0)'; }));
  check('it shows the waves, a bus label and an arrow', await shadow(r => r.querySelectorAll('.tm-wave').length === 3 && r.querySelector('.tm-bus-text')?.textContent === '0x40' && !!r.querySelector('.tm-head')));
  check('its text takes the colour of the document text, and a typed signal the pastel colour', await shadow(r => getComputedStyle(r.querySelector('.tm-name')).fill === getComputedStyle(r.querySelector('p')).color
    && getComputedStyle(r.querySelector('.tm-sig.tm-c0')).color === 'rgb(143, 199, 242)'));
  check('the export strip is offered over it', await shadow(r => [...r.querySelectorAll('.timing .timeline-tools button')].map(b => b.textContent).join() === 'HTML,SVG,PNG'));
  await page.hover('.doc-host');
  await page.evaluate(() => { document.querySelector('.doc-host').shadowRoot.querySelector('.timing').scrollIntoView({ block: 'center' }); });
  { const box = await page.evaluate(() => { const r = document.querySelector('.doc-host').shadowRoot.querySelector('.timing svg').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(box.x, box.y); await new Promise(r => setTimeout(r, 400));
    check('the export strip shows when the pointer is over a timing diagram', await shadow(r => getComputedStyle(r.querySelector('.timing .timeline-tools')).opacity === '1')); }
  await shot('timing');
  const pressTiming = (label, scheme) => page.evaluate(`(() => { const r = document.querySelector('.doc-host').shadowRoot;
    const s = r.querySelector('.timing .timeline-tools select'); s.value = ${JSON.stringify(scheme)}; s.dispatchEvent(new Event('change'));
    [...r.querySelectorAll('.timing .timeline-tools button')].find(b => b.textContent === ${JSON.stringify(label)}).click(); })()`);
  await pressTiming('SVG', 'dark');
  const tmSvg = await fileNamed('apb.svg');
  check('a timing diagram is saved as SVG with its colours written out for the chosen scheme, and no strip',
    tmSvg !== null && tmSvg.startsWith('<?xml') && tmSvg.includes('.tm-c0{color:#8fc7f2}') && !tmSvg.includes('var(') && !tmSvg.includes('prefers-color-scheme') && !tmSvg.includes('timeline-tools'));
  if (tmSvg !== null) {
    const page3 = await browser.newPage();
    await page3.setContent(`<body style="margin:0;background:#123456"><img id="i" src="data:image/svg+xml;base64,${Buffer.from(tmSvg).toString('base64')}">`);
    await page3.waitForFunction(() => document.getElementById('i').complete);
    check('the saved timing SVG loads as an image', await page3.evaluate(() => document.getElementById('i').naturalWidth > 100));
    await page3.close();
  }
  await pressTiming('HTML', 'light');
  const tmHtml = await fileNamed('apb.html');
  check('a timing diagram is saved as a page that needs nothing else', tmHtml !== null && tmHtml.startsWith('<!doctype html>') && tmHtml.includes('--tm-c0:#2f78b5') && !/<script|<link|https?:\/\/(?!www\.w3\.org)/.test(tmHtml));
  check('exporting left the docs repo as it was (timing diagrams)', !execFileSync('git', ['-C', repo, 'status', '--porcelain']).toString().split(String.fromCharCode(10)).some(l => /^( M|M |D | D)/.test(l)));
  // Register diagrams: drawn in the page like the others.
  await page.goto(`${origin}/view/sample-docs/reg.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a register block is drawn as an SVG, with no script and no painted background',
    await shadow(r => { const t = r.querySelector('.register[data-register="0"] svg.rg'); return !!t && !t.querySelector('script, foreignObject') && !r.querySelector('code.language-register') && getComputedStyle(t).backgroundColor === 'rgba(0, 0, 0, 0)'; }));
  check('it shows its fields, bit numbers, a reserved field and a value', await shadow(r => r.querySelectorAll('.rg-box').length === 4 && !!r.querySelector('.rg-hatch') && r.querySelectorAll('.rg-value').length === 3 && [...r.querySelectorAll('.rg-bitno')].some(x => x.textContent === '15')));
  check('its text takes the colour of the document text, and a typed field the pastel colour', await shadow(r => getComputedStyle(r.querySelector('.rg-name')).fill === getComputedStyle(r.querySelector('p')).color
    && getComputedStyle(r.querySelector('.rg-field.tm-c0')).color === 'rgb(143, 199, 242)'));
  await shot('register');
  check('the export strip is offered over it', await shadow(r => [...r.querySelectorAll('.register .timeline-tools button')].map(b => b.textContent).join() === 'HTML,SVG,PNG'));
  await page.evaluate(() => { document.querySelector('.doc-host').shadowRoot.querySelector('.register').scrollIntoView({ block: 'center' }); });
  { const box = await page.evaluate(() => { const r = document.querySelector('.doc-host').shadowRoot.querySelector('.register svg').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await page.mouse.move(box.x, box.y); await new Promise(r => setTimeout(r, 400));
    check('the export strip shows when the pointer is over a register diagram', await shadow(r => getComputedStyle(r.querySelector('.register .timeline-tools')).opacity === '1')); }
  const pressRegister = (label, scheme) => page.evaluate(`(() => { const r = document.querySelector('.doc-host').shadowRoot;
    const s = r.querySelector('.register .timeline-tools select'); s.value = ${JSON.stringify(scheme)}; s.dispatchEvent(new Event('change'));
    [...r.querySelectorAll('.register .timeline-tools button')].find(b => b.textContent === ${JSON.stringify(label)}).click(); })()`);
  await pressRegister('SVG', 'dark');
  const rgSvg = await fileNamed('reg.svg');
  check('a register diagram is saved as SVG with its colours written out for the chosen scheme, and no strip',
    rgSvg !== null && rgSvg.startsWith('<?xml') && rgSvg.includes('.tm-c0{color:#8fc7f2}') && !rgSvg.includes('var(') && !rgSvg.includes('prefers-color-scheme') && !rgSvg.includes('timeline-tools'));
  await pressRegister('PNG', 'dark');
  { const png = await (async () => { for (const t = Date.now(); Date.now() - t < 15000;) { try { const b = readFileSync(path.join(dl, 'reg.png')); if (b.length > 200) return b; } catch { /* not yet */ } await new Promise(r => setTimeout(r, 200)); } return null; })();
    check('a register diagram is saved as a PNG with an alpha channel', png !== null && png.subarray(1, 4).toString() === 'PNG' && png[25] === 6); }
  await cdp.detach();
  await page.goto(`${origin}/view/sample-docs/reg-broken.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a mistake in a register diagram is shown above its source', await shadow(r => /Register diagram error: .*whole number/.test(r.querySelector('.diagram-error')?.textContent ?? '') && !!r.querySelector('.register-failed pre')));
  await page.goto(`${origin}/view/sample-docs/mem.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a memory map is drawn as an SVG, with its regions, the gap between them, and no painted background',
    await shadow(r => { const t = r.querySelector('.memory[data-memory="0"] svg.mm'); return !!t && t.querySelectorAll('.mm-region').length === 2 && !!t.querySelector('.mm-gap') && !t.querySelector('script, foreignObject') && !r.querySelector('.memory').style.background; }));
  check('the export strip is offered over a memory map', await shadow(r => [...r.querySelectorAll('.memory .timeline-tools button')].map(b => b.textContent).join() === 'HTML,SVG,PNG'));
  await shot('memory');
  await page.goto(`${origin}/view/sample-docs/graphs.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a block diagram and a state machine are drawn as SVG, with arrows, frames of boxes, and no painted background',
    await shadow(r => { const b = r.querySelector('.graph.block[data-block="0"] svg.gr'), t = r.querySelector('.graph.state[data-state="0"] svg.gr');
      return !!b && !!t && b.querySelectorAll('.gr-node').length === 3 && b.querySelectorAll('.gr-edge').length === 2 && t.querySelectorAll('.gr-mark').length === 1 && !b.querySelector('script, foreignObject') && !r.querySelector('.graph').style.background && !/NaN/.test(b.outerHTML + t.outerHTML); }));
  check('the export strip is offered over each of them', await shadow(r => [...r.querySelectorAll('.graph .timeline-tools')].length === 2 && [...r.querySelectorAll('.graph .timeline-tools button')].map(x => x.textContent).join() === 'HTML,SVG,PNG,HTML,SVG,PNG'));
  await shot('graphs');
  await page.goto(`${origin}/view/sample-docs/logic.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a logic diagram is drawn as SVG with symbols, wires and no painted background',
    await shadow(r => { const t = r.querySelector('.logic[data-logic="0"] svg.lg'); return !!t && t.querySelectorAll('.lg-part').length === 4 && t.querySelectorAll('.lg-net').length === 3 && !t.querySelector('script, foreignObject') && !r.querySelector('.logic').style.background && !/NaN/.test(t.outerHTML); }));
  check('the export strip is offered over it', await shadow(r => [...r.querySelectorAll('.logic .timeline-tools button')].map(x => x.textContent).join() === 'HTML,SVG,PNG'));
  await shot('logic');
  await page.goto(`${origin}/view/sample-docs/regmap.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a register map is drawn as a table, with a diagram and a field table for the register that has fields',
    await shadow(r => r.querySelectorAll('.regmap-table tbody tr').length === 2 && r.querySelectorAll('.regmap-reg svg.rg').length === 1 && r.querySelectorAll('.regmap-fields tbody tr').length === 3 && /0x40000000/.test(r.querySelector('.regmap-table').textContent)));
  check('a register map has no export strip, and no painted background in its diagram', await shadow(r => !r.querySelector('.regmap .timeline-tools') && !r.querySelector('.regmap svg.rg rect[fill]:not([fill="none"])')));
  await shot('regmap');
  await page.evaluate(() => { document.querySelector('.doc-host').shadowRoot.querySelector('.doc > p:last-child a').click(); });
  await page.waitForFunction(() => { const r = document.querySelector('.doc-host').shadowRoot.querySelector('#regmap0-ctrl'); const b = r.getBoundingClientRect(); return b.top >= 0 && b.top < 400; }, { timeout: 5000 });
  check('a link to a register in a map scrolls to it', true);
  await page.goto(`${origin}/view/sample-docs/apb-broken.md`, { waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-host');
  check('a mistake in a timing diagram is shown above its source', await shadow(r => /Timing diagram error: .*"q"/.test(r.querySelector('.diagram-error')?.textContent ?? '') && !!r.querySelector('.timing-failed pre')));

  // Mermaid pie, bar and packet diagrams get colours that show on the page, in a dark theme.
  await page.goto(`${origin}/view/sample-docs/charts.md`, { waitUntil: 'networkidle2' });
  await page.waitForFunction(() => { const r = document.querySelector('.doc-host')?.shadowRoot; const p = r ? [...r.querySelectorAll('pre.mermaid')] : []; return p.length === 3 && p.every(x => x.classList.contains('rendered') || x.classList.contains('failed')); }, { timeout: 60000 });
  const charts = await shadow(r => {
    const light = c => { const m = /rgb\((\d+), (\d+), (\d+)/.exec(c); return m ? Math.max(+m[1], +m[2], +m[3]) : 0; };
    const fills = [...r.querySelectorAll('path.pieCircle')].map(e => getComputedStyle(e).fill);
    const pk = [...r.querySelectorAll('pre.mermaid.rendered')].find(p => /packet/.test(p.dataset.source ?? ''));
    const bars = [...r.querySelectorAll('g.bar-plot-0 rect')].map(e => e.getAttribute('fill'));
    return { failed: r.querySelectorAll('pre.mermaid.failed').length, slices: fills.length, distinct: new Set(fills).size, dimmest: Math.min(...fills.map(light)),
      bars: bars.length, barColour: bars[0], packetText: Math.min(...[...pk.querySelectorAll('text')].map(t => light(getComputedStyle(t).fill))) };
  });
  check('pie, bar and packet diagrams are drawn', charts.failed === 0 && charts.slices === 4 && charts.bars === 3, JSON.stringify(charts));
  check('pie slices are told apart and none is nearly black on the dark page', charts.distinct === 4 && charts.dimmest > 80, JSON.stringify(charts));
  check('bars use a palette colour, and packet labels are light text on the dark page', charts.barColour === '#5862e1' && charts.packetText > 120, JSON.stringify(charts));

  // Multi-repo: temporary, kept, and team repos; not-cloned hints; links between repos.
  const mk = (name, files) => {
    const r = path.join(dir, name);
    for (const [rel, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(r, rel)), { recursive: true }); writeFileSync(path.join(r, rel), text); }
    git(r, 'init', '-q', '-b', 'main'); git(r, 'add', '-A'); git(r, 'commit', '-q', '-m', 'x');
    return r;
  };
  const hub = mk('hub', { 'links.md': '# Hub\n\n[to guide](repo://platform-docs/guide.md#top-of-guide)\n\n[to nowhere](repo://team-only/a.md)\n' });
  const platform = mk('platform-checkout', { 'guide.md': '# Platform guide\n\nHello from the other repo.\n', '.lore.yaml': 'id: platform-docs\n' });
  const spare = mk('spare-docs', { 'README.md': '# Spare\n' });
  const multiTeam = path.join(dir, 'multi-team.yaml');
  writeFileSync(multiTeam, 'repos:\n  - id: platform-docs\n    url: https://gitlab.example.com/acme/platform-docs.git\n  - id: team-only\n    url: git@gitlab.example.com:acme/team-only.git\n');
  const multiCfg = path.join(dir, 'config-multi');
  const multiEnv = { LORE_TEAM_FILE: multiTeam, LORE_CONFIG_DIR: multiCfg };
  const multi = await startServer(['--repo', hub, '--repo', platform], multiEnv);
  const mctx = await browser.createBrowserContext();
  const mp = await mctx.newPage();
  const mproblems = [];
  mp.on('pageerror', e => mproblems.push(e.message));
  await mp.goto(multi.url, { waitUntil: 'networkidle2' });
  await mp.waitForSelector('.sidebar');
  const options = await mp.$$eval('select[aria-label="Repository"] option', o => o.map(x => x.value));
  check('all repos open together, named by their .lore.yaml id', options.join() === 'sample-docs,hub,platform-docs', options.join());
  const groups = await mp.$$eval('select[aria-label="Repository"] optgroup', g => g.map(x => x.label));
  check('the repo picker groups by where each repo came from', groups.join() === 'This folder,Temporary', groups.join());

  await mp.click('button[aria-label="Manage repositories"]');
  await mp.waitForSelector('.repo-panel .not-cloned');
  const notCloned = await mp.$eval('.repo-panel .not-cloned', el => el.textContent);
  check('a team repo with no local copy is shown as not cloned, with its command', notCloned.includes('team-only') && notCloned.includes('git clone git@gitlab.example.com:acme/team-only.git'), notCloned);
  check('a team repo that is cloned is not listed as missing', !notCloned.includes('platform-docs'));
  check('the cloned team repo is marked as a team repo', (await mp.$$eval('.repo-panel .chip.tag', e => e.length)) === 1);
  await mp.screenshot({ path: path.join(shots, 'repos-panel.png') });
  await mp.click('button[aria-label="Close"]');

  await mp.goto(new URL(`/view/hub/links.md`, multi.url).href.replace(/\?.*/, ''), { waitUntil: 'networkidle2' });
  await mp.waitForSelector('.doc-host');
  const hrefs = await mp.evaluate(() => [...document.querySelector('.doc-host').shadowRoot.querySelectorAll('a')].map(a => [a.textContent, a.getAttribute('href'), a.className]));
  check('a repo:// link points at the other repo', hrefs.find(h => h[0] === 'to guide')?.[1] === '/view/platform-docs/guide.md#top-of-guide', JSON.stringify(hrefs));
  check('a link to an uncloned repo is disabled', hrefs.find(h => h[0] === 'to nowhere')?.[2].includes('broken-link'));
  await mp.evaluate(() => [...document.querySelector('.doc-host').shadowRoot.querySelectorAll('a')].find(a => a.textContent === 'to guide').click());
  await mp.waitForFunction(() => document.querySelector('.doc-host')?.shadowRoot?.textContent.includes('Hello from the other repo'));
  check('following it opens the other repo without a page reload', new URL(mp.url()).pathname === '/view/platform-docs/guide.md');

  // A temporary repo, then keep it.
  await mp.click('button[aria-label="Manage repositories"]');
  await mp.type('#repo-path', spare);
  await mp.click('.repo-add button[type=submit]');
  await mp.waitForFunction(() => [...document.querySelectorAll('.repo-list li')].some(li => li.textContent.includes('spare-docs')));
  check('a folder can be opened as a temporary repo', true);
  const kept = () => { try { return readFileSync(path.join(multiCfg, 'config.yaml'), 'utf8'); } catch { return ''; } };
  check('a temporary repo is not saved', !kept().includes('spare-docs'));
  await mp.waitForFunction(() => { const b = [...document.querySelectorAll('.repo-list li')].find(li => li.textContent.includes('spare-docs'))?.querySelector('.repo-actions button'); return b && !b.disabled; });
  await mp.evaluate(() => [...document.querySelectorAll('.repo-list li')].find(li => li.textContent.includes('spare-docs')).querySelector('.repo-actions button').click());
  await mp.waitForFunction(() => [...document.querySelectorAll('.repo-list li')].some(li => li.textContent.includes('spare-docs') && li.textContent.includes('Yours')))
  check('Keep saves it to the person\'s settings', kept().includes('spare-docs'), kept());
  await mctx.close();
  multi.stop();

  // A temporary repo given on the command line disappears; a kept one stays.
  const again = await startServer(['--repo', hub], multiEnv);
  const actx = await browser.createBrowserContext(); const ap = await actx.newPage();
  await ap.goto(again.url, { waitUntil: 'networkidle2' }); await ap.waitForSelector('.sidebar');
  const after = await ap.$$eval('select[aria-label="Repository"] option', o => o.map(x => x.value));
  check('after a restart the kept repo is back and the temporary ones are gone', after.join() === 'sample-docs,hub,spare-docs', after.join());
  check('repos from every tier left the docs repos untouched', [hub, platform, spare].every(r => execFileSync('git', ['-C', r, 'status', '--porcelain']).toString().trim() === ''));
  check('no page errors in the multi-repo run', mproblems.length === 0, mproblems.join('; '));
  await actx.close();
  again.stop();

  // 8b. Authoring: edit with a live preview, save, follow outside changes, paste an image.
  {
    const docPath = path.join(repo, 'edit-me.md');
    const sections = Array.from({ length: 60 }, (_, i) => `## Section ${i + 1}\n\nParagraph for section ${i + 1}. `.concat('Lorem ipsum dolor sit amet. '.repeat(8))).join('\n\n');
    writeFileSync(docPath, `# Edit me\n\nFirst paragraph.\n\n${sections}\n`);
    git(repo, 'add', 'edit-me.md'); git(repo, 'commit', '-q', '-m', 'add edit-me');
    const disk = () => readFileSync(docPath, 'utf8');
    const editorText = () => page.evaluate(() => document.querySelector('.cm-content')?.cmView?.view?.state.doc.toString() ?? [...document.querySelectorAll('.cm-line')].map(l => l.textContent).join('\n'));
    const waitEditor = (needle, timeout = 8000) => page.waitForFunction(n => [...document.querySelectorAll('.cm-line')].some(l => l.textContent.includes(n)), { timeout }, needle);
    const chip = () => page.$eval('[data-testid=edit-state]', e => e.textContent);
    const previewHas = needle => page.waitForFunction(n => document.querySelector('.preview-pane .doc-host')?.shadowRoot?.textContent.includes(n), { timeout: 8000 }, needle);

    await page.goto(`${origin}/view/sample-docs/edit-me.md`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.doc-host');
    check('an Edit button is offered for Markdown', (await page.$$eval('.topbar button', b => b.some(x => x.textContent.trim() === 'Edit'))));
    await page.evaluate(() => [...document.querySelectorAll('.topbar button')].find(x => x.textContent.trim() === 'Edit').click());
    await page.waitForSelector('.cm-content');
    await previewHas('First paragraph');
    check('the editor opens beside a live preview', (await page.$('.preview-pane .doc-host')) !== null && (await editorText()).includes('# Edit me'));
    check('the editor starts with no unsaved changes', (await chip()) === 'No changes', await chip());
    await shot('08-editor');

    // Typing updates the preview and marks the document unsaved, without writing anything.
    await page.click('.cm-content');
    await page.keyboard.down(MOD); await page.keyboard.press('Home'); await page.keyboard.up(MOD);
    await page.keyboard.press('End');
    await page.keyboard.type(' Typed headline');
    await previewHas('Typed headline');
    check('the preview follows typing', true);
    check('typing marks the document unsaved', (await chip()) === 'Unsaved changes', await chip());
    check('nothing is written until saved', !disk().includes('Typed headline'));

    // Ctrl+S saves; git then sees a modified file.
    await page.keyboard.down(MOD); await page.keyboard.press('KeyS'); await page.keyboard.up(MOD);
    await page.waitForFunction(() => document.querySelector('[data-testid=edit-state]')?.textContent === 'Saved', { timeout: 8000 });
    check('Ctrl+S saves to the file', disk().startsWith('# Edit me Typed headline'), disk().slice(0, 40));
    await page.waitForFunction(() => [...document.querySelectorAll('.topbar .chip.warn')].some(c => c.textContent === 'modified'), { timeout: 8000 });
    check('the toolbar shows the file as modified', true);
    check('the editor left no temporary files behind', !readdirSync(repo).some(f => f.endsWith('.tmp')));

    // Scroll sync: scrolling the editor moves the preview.
    await page.evaluate(() => { const s = document.querySelector('.cm-scroller'); s.dispatchEvent(new WheelEvent('wheel', { bubbles: true })); });
    await page.hover('.cm-content');
    await page.mouse.wheel({ deltaY: 4000 });
    await page.waitForFunction(() => document.querySelector('.preview-pane').scrollTop > 200, { timeout: 5000 }).catch(() => {});
    check('scrolling the editor scrolls the preview', await page.evaluate(() => document.querySelector('.preview-pane').scrollTop > 200));

    // A change from another editor, with no unsaved edits, is picked up.
    writeFileSync(docPath, disk().replace('First paragraph.', 'First paragraph, edited elsewhere.'));
    await waitEditor('edited elsewhere');
    check('a change made elsewhere is loaded when there are no unsaved edits', true);

    // With unsaved edits, the person chooses.
    await page.click('.cm-content');
    await page.keyboard.down(MOD); await page.keyboard.press('Home'); await page.keyboard.up(MOD);
    await page.keyboard.type('MINE ');
    writeFileSync(docPath, disk().replace('# Edit me', '# Edit me THEIRS'));
    await page.waitForSelector('[data-testid=external]', { timeout: 8000 });
    check('an outside change during unsaved edits asks first', (await editorText()).includes('MINE '));
    await page.evaluate(() => [...document.querySelectorAll('[data-testid=external] button')].find(b => b.textContent.startsWith('Use the disk')).click());
    await waitEditor('THEIRS');
    check('choosing the disk version replaces the edits', !(await editorText()).includes('MINE '));
    await page.click('.cm-content');
    await page.keyboard.down(MOD); await page.keyboard.press('Home'); await page.keyboard.up(MOD);
    await page.keyboard.type('MINE ');
    writeFileSync(docPath, disk() + '\nappended elsewhere\n');
    await page.waitForSelector('[data-testid=external]', { timeout: 8000 });
    await page.evaluate(() => [...document.querySelectorAll('[data-testid=external] button')].find(b => b.textContent === 'Keep mine').click());
    await page.keyboard.down(MOD); await page.keyboard.press('KeyS'); await page.keyboard.up(MOD);
    await page.waitForFunction(() => document.querySelector('[data-testid=edit-state]')?.textContent === 'Saved', { timeout: 8000 });
    check('keeping mine replaces the disk version on save', disk().startsWith('MINE ') && !disk().includes('appended elsewhere'));

    // Pasting an image saves it next to the document and inserts a link.
    await page.click('.cm-content');
    await page.evaluate(() => {
      const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([png], 'image.png', { type: 'image/png' }));
      document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await waitEditor('![](images/pasted-');
    const pasted = readdirSync(path.join(repo, 'images')).filter(f => f.startsWith('pasted-'));
    check('a pasted image is saved in the images folder and linked', pasted.length === 1 && pasted[0].endsWith('.png'), pasted.join());

    // Leaving with unsaved edits asks first.
    await page.keyboard.type('unsaved tail');
    acceptDialog = 'Discard';
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Done').click());
    await page.waitForFunction(() => !document.querySelector('.cm-content'), { timeout: 5000 });
    check('closing the editor with unsaved edits asks first, and discards them', !disk().includes('unsaved tail') && acceptDialog === null);
    const porcelain = execFileSync('git', ['-C', repo, 'status', '--porcelain']).toString().trim().split('\n').sort().join('|');
    check('the app wrote nothing in the repo beyond the save and the image', porcelain === '?? images/|M edit-me.md', porcelain);
    rmSync(path.join(repo, 'images'), { recursive: true, force: true });
    // Restore the file in place. `git checkout` removes it and writes it again, and a page still open on it can ask in between.
    writeFileSync(path.join(repo, 'edit-me.md'), execFileSync('git', ['-C', repo, 'show', 'HEAD:edit-me.md']));
  }

  // 8c. Search: Ctrl+K, type, pick a result with the keyboard.
  {
    await page.goto(`${origin}/view/sample-docs/README.md`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.doc-host');
    await page.keyboard.down(MOD); await page.keyboard.press('KeyK'); await page.keyboard.up(MOD);
    await page.waitForSelector('.search-panel input');
    check('Ctrl+K opens search with the box focused', await page.evaluate(() => document.activeElement === document.querySelector('.search-panel input')));
    await page.keyboard.type('failure');
    await page.waitForSelector('[data-testid=search-hit]', { timeout: 8000 });
    const hits = await page.$$eval('[data-testid=search-hit]', els => els.map(e => ({ title: e.querySelector('.hit-title').textContent, path: e.querySelector('.hit-path').textContent, marked: [...e.querySelectorAll('mark')].map(m => m.textContent.toLowerCase()), section: e.querySelector('.hit-section')?.textContent })));
    check('search finds the AsciiDoc document by its text', hits.some(h => h.path.includes('architecture.adoc')), JSON.stringify(hits));
    check('a result names its section', hits.some(h => /failure handling/i.test(h.section ?? '')), JSON.stringify(hits));
    check('matches are highlighted in the snippet', hits.some(h => h.marked.some(m => m.startsWith('failure'))), JSON.stringify(hits));
    await shot('09-search');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.pathname.endsWith('architecture.adoc'), { timeout: 8000 });
    check('Enter opens the chosen result and closes search', (await page.$('.search-panel')) === null);
    // The result named its section, so the document opens scrolled to that heading.
    await page.waitForFunction(() => location.hash.length > 1, { timeout: 8000 }).catch(() => {});
    // The diagram above this section draws after the jump and pushes it down; the page has to bring it back into view.
    await page.waitForFunction(() => document.querySelector('.doc-host')?.shadowRoot?.querySelector('pre.mermaid.rendered svg'), { timeout: 30000 }).catch(() => {});
    // The hash is set a moment before the page scrolls, so wait for the heading to come into view instead of sampling once.
    await page.waitForFunction(() => { const el = document.querySelector('.doc-host')?.shadowRoot?.getElementById(decodeURIComponent(location.hash.slice(1))); const t = el?.getBoundingClientRect().top; return t !== undefined && t >= 0 && t < 880; }, { timeout: 8000 }).catch(() => {});
    const landed = await page.evaluate(() => { const r = document.querySelector('.doc-host').shadowRoot; const el = r.getElementById(decodeURIComponent(location.hash.slice(1))); return { hash: location.hash, text: el?.textContent ?? null, top: el ? Math.round(el.getBoundingClientRect().top) : null }; });
    check('a search result opens at the section that holds the match', /failure handling/i.test(landed.text ?? '') && landed.top !== null && landed.top >= 0 && landed.top < 880, JSON.stringify(landed));    // in view; a short page cannot scroll it to the very top
    // Escape closes without navigating, and "/" opens it again when nothing is being typed into.
    await page.keyboard.press('Slash');
    await page.waitForSelector('.search-panel input');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.search-panel'));
    check('"/" opens search and Escape closes it', page.url().includes('architecture.adoc'));
    // A search string with markup is shown as text, never run.
    await page.keyboard.down(MOD); await page.keyboard.press('KeyK'); await page.keyboard.up(MOD);
    await page.waitForSelector('.search-panel input');
    await page.keyboard.type('<img src=x onerror=window.__pwned=9>');
    await new Promise(r => setTimeout(r, 600));
    check('search text is never run as markup', (await page.evaluate(() => window.__pwned)) === undefined && (await page.$('.search-panel img')) === null);
    await page.keyboard.press('Escape');
  }

  // 8d. AsciiDoc is coloured in the editor, and the images folder is a setting.
  {
    await page.goto(`${origin}/view/sample-docs/guide/architecture.adoc`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.doc-host');
    await page.evaluate(() => [...document.querySelectorAll('.topbar button')].find(x => x.textContent.trim() === 'Edit').click());
    await page.waitForSelector('.cm-content');
    const colours = await page.evaluate(() => {
      const plain = getComputedStyle(document.querySelector('.cm-content')).color;
      const lines = [...document.querySelectorAll('.cm-line')];
      const colourOf = re => { const l = lines.find(x => re.test(x.textContent)); const sp = l?.querySelector('span'); return sp ? getComputedStyle(sp).color : null; };
      return { plain, title: colourOf(/^= /), admonition: colourOf(/^(NOTE|TIP|WARNING|IMPORTANT|CAUTION):/), spans: document.querySelectorAll('.cm-line span').length };
    });
    check('AsciiDoc titles are coloured in the editor', colours.title && colours.title !== colours.plain, JSON.stringify(colours));
    await shot('10-adoc-editor');
    const field = await page.$('.images-field input');
    check('the editor shows the images folder setting, at its default', field && (await field.evaluate(e => e.value)) === 'images');
    await field.click(); await field.evaluate(e => e.select());
    await field.type('/assets/pics');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('[data-testid=edit-state]')?.textContent.includes('/assets/pics'), { timeout: 8000 });
    const cfg = readFileSync(path.join(cfgDir, 'config.yaml'), 'utf8');
    const dirtyNow = execFileSync('git', ['-C', repo, 'status', '--porcelain']).toString().trim();
    check('changing it is saved in the person\'s settings, not the repo', /imageFolder: \/assets\/pics/.test(cfg) && dirtyNow === '', JSON.stringify({ cfg, dirtyNow }));
    await page.click('.cm-content');
    await page.evaluate(() => {
      const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
      const dt = new DataTransfer(); dt.items.add(new File([png], 'image.png', { type: 'image/png' }));
      document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => [...document.querySelectorAll('.cm-line')].some(l => l.textContent.includes('image::../assets/pics/pasted-')), { timeout: 8000 });
    check('a pasted image goes in the chosen folder, linked relative to the document', readdirSync(path.join(repo, 'assets/pics')).some(f => f.startsWith('pasted-')));
    // Put things back: the setting, the pasted file and the unsaved edit.
    await field.click(); await field.evaluate(e => e.select()); await page.keyboard.press('Backspace'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.images-field input').value === 'images', { timeout: 8000 });
    acceptDialog = 'Discard';
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Done').click());
    await page.waitForFunction(() => !document.querySelector('.cm-content'), { timeout: 5000 });
    rmSync(path.join(repo, 'assets/pics'), { recursive: true, force: true });
    const leftover = execFileSync('git', ['-C', repo, 'status', '--porcelain']).toString().trim();
    check('the repo is left as it was', leftover === '', leftover);
  }

  // 8e. Create a document from the sidebar, rename it, and see the refusals.
  {
    const status = () => execFileSync('git', ['-C', repo, 'status', '--porcelain']).toString().trim();
    const typeInto = async text => { const i = await page.$('#path-prompt-input'); await i.evaluate(e => e.select()); await i.type(text); };
    await page.goto(`${origin}/view/sample-docs/README.md`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.doc-host');
    await page.click('button[aria-label="New document"]');
    await page.waitForSelector('#path-prompt-input');
    check('New document asks for a path, starting from this folder', (await page.$eval('#path-prompt-input', e => e.value)) === 'untitled.md');
    await typeInto('../escape.md'); await page.keyboard.press('Enter');
    await page.waitForSelector('.path-prompt .notice.error');
    check('a path that leaves the repo is refused in the prompt', /leave|repository/i.test(await page.$eval('.path-prompt .notice.error', e => e.textContent)) && status() === '');
    await typeInto('README.md'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /already exists/.test(document.querySelector('.path-prompt .notice.error')?.textContent ?? ''), { timeout: 5000 });
    check('an existing name is refused, and nothing is replaced', status() === '');
    await typeInto('guide/e2e-created.md'); await page.keyboard.press('Enter');
    await page.waitForSelector('.cm-content', { timeout: 8000 });
    check('a new document is created and opens in the editor', page.url().endsWith('/view/sample-docs/guide/e2e-created.md') && readFileSync(path.join(repo, 'guide/e2e-created.md'), 'utf8') === '# E2e created\n');
    check('it is listed in the sidebar and git sees one new file', (await page.$$eval('.tree .file', els => els.some(e => e.textContent.includes('e2e-created.md')))) && status() === '?? guide/e2e-created.md');
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Done').click());
    await page.waitForFunction(() => !document.querySelector('.cm-content'), { timeout: 5000 });

    await page.evaluate(() => [...document.querySelectorAll('.topbar button')].find(x => x.textContent.trim() === 'Rename').click());
    await page.waitForSelector('#path-prompt-input');
    check('Rename starts from the current path', (await page.$eval('#path-prompt-input', e => e.value)) === 'guide/e2e-created.md');
    await typeInto('guide/e2e-created.adoc'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /extension/.test(document.querySelector('.path-prompt .notice.error')?.textContent ?? ''), { timeout: 5000 });
    check('changing the extension is refused', true);
    await typeInto('moved/e2e-renamed.md'); await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid=rename-note]', { timeout: 8000 });
    const note = await page.$eval('[data-testid=rename-note]', e => e.textContent);
    check('a rename moves the file and says so', page.url().endsWith('/view/sample-docs/moved/e2e-renamed.md') && /^Renamed guide\/e2e-created\.md to moved\/e2e-renamed\.md\.$/.test(note), note);
    check('the old file is gone and the new one has the same text', !existsSync(path.join(repo, 'guide/e2e-created.md')) && readFileSync(path.join(repo, 'moved/e2e-renamed.md'), 'utf8') === '# E2e created\n');
    // Another document links to it: the rename asks, lists what would change, and rewrites only on a yes.
    writeFileSync(path.join(repo, 'e2e-linker.md'), '# Linker\n\nSee [it](moved/e2e-renamed.md#x).\n');
    await page.evaluate(() => [...document.querySelectorAll('.topbar button')].find(x => x.textContent.trim() === 'Rename').click());
    await page.waitForSelector('#path-prompt-input');
    await typeInto('moved/e2e-again.md'); await page.keyboard.press('Enter');
    await page.waitForSelector('[data-testid=review-items]', { timeout: 8000 });
    const listed = await page.$eval('[data-testid=review-items]', e => e.textContent);
    check('a rename that would break links lists them first, and changes nothing yet', /e2e-linker\.md: 1 link/.test(listed) && /moved\/e2e-renamed\.md#x → moved\/e2e-again\.md#x/.test(listed) && readFileSync(path.join(repo, 'e2e-linker.md'), 'utf8').includes('moved/e2e-renamed.md#x') && existsSync(path.join(repo, 'moved/e2e-renamed.md')), listed);
    await page.evaluate(() => [...document.querySelectorAll('.path-prompt button')].find(b => b.textContent === 'Rename and update links').click());
    await page.waitForFunction(() => /Updated links in 1 document/.test(document.querySelector('[data-testid=rename-note]')?.textContent ?? ''), { timeout: 8000 });
    check('on yes the file moves and the other document links to the new place', !existsSync(path.join(repo, 'moved/e2e-renamed.md')) && readFileSync(path.join(repo, 'e2e-linker.md'), 'utf8') === '# Linker\n\nSee [it](moved/e2e-again.md#x).\n');
    // Leave the page before its file is removed: a page still open on it would ask for it and get a 404.
    await page.goto(`${origin}/view/sample-docs/README.md`, { waitUntil: 'networkidle2' });
    rmSync(path.join(repo, 'e2e-linker.md'), { force: true });
    rmSync(path.join(repo, 'moved'), { recursive: true, force: true });
    check('the repo is left as it was', status() === '', status());
  }

  // Writing a timeline in the editor: colours, completion, a live check, and a template to insert.
  {
    const docPath = path.join(repo, 'roadmap-edit.md');
    writeFileSync(docPath, [
      '# Plan', '', '```timeline', 'title: Plan', 'rows:', '  - label: A', '    start: 2026-01', '    phases:', '      - { name: X, end: 2026-04 }',
      '    milestones:', '      - { name: M, date: 2026-02, symbol:  }', '```', '', 'After.', ''].join('\n'));
    git(repo, 'add', 'roadmap-edit.md'); git(repo, 'commit', '-q', '-m', 'add roadmap-edit');
    const view = fn => page.evaluate(`(() => { const c = document.querySelector('.cm-content'); const v = (c.cmTile ?? c.cmView)?.root?.view ?? c.cmView?.view; return (${fn})(v); })()`);
    const popup = () => page.$$eval('.cm-tooltip-autocomplete li', l => l.map(x => x.textContent));
    const popupHas = (word, ms = 6000) => page.waitForFunction(w => [...document.querySelectorAll('.cm-tooltip-autocomplete li')].some(l => l.textContent.includes(w)), { timeout: ms }, word);
    const cursorAt = needle => view(`v => { const t = v.state.doc.toString(); const at = t.indexOf(${JSON.stringify(needle)}) + ${JSON.stringify(needle)}.length; v.dispatch({ selection: { anchor: at } }); v.focus(); }`);

    await page.goto(`${origin}/view/sample-docs/roadmap-edit.md`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.doc-host');
    await page.evaluate(() => [...document.querySelectorAll('.topbar button')].find(x => x.textContent.trim() === 'Edit').click());
    await page.waitForSelector('.cm-content');

    const tone = await page.evaluate(() => {
      const lines = [...document.querySelectorAll('.cm-line')];
      const plain = getComputedStyle(document.querySelector('.cm-content')).color;
      const colourOf = (lineRe, tokenRe) => { const l = lines.find(x => lineRe.test(x.textContent)); const sp = [...(l?.querySelectorAll('span') ?? [])].find(x => tokenRe.test(x.textContent)); return sp ? getComputedStyle(sp).color : null; };
      return { plain, key: colourOf(/start: 2026-01/, /^start$/), date: colourOf(/start: 2026-01/, /2026-01/), symbolKey: colourOf(/symbol:/, /symbol/) };
    });
    check('the YAML of a timeline block is coloured in the editor', tone.key && tone.key !== tone.plain && tone.date && tone.date !== tone.plain && tone.date !== tone.key, JSON.stringify(tone));

    // Completion: typing after "symbol:" offers the symbols, and Enter takes one.
    await cursorAt('symbol: ');
    await page.keyboard.type('fl');
    await popupHas('flag');
    await shot('11a-completion');
    const symbols = await popup();
    check('typing a value offers what fits the key, narrowed as you type', symbols.some(x => x.includes('flag')) && !symbols.some(x => x.includes('diamond')), symbols.join());
    await new Promise(r => setTimeout(r, 250));      // CodeMirror ignores Enter for 75 ms after a popup opens, so fast typing is not accepted by accident
    await page.keyboard.press('Enter');
    { const after = await view('v => v.state.doc.toString()'); check('Enter takes the suggestion', after.includes('symbol: flag }'), JSON.stringify(after.split('\n').find(l => l.includes('symbol')))); }

    // Keys: a new line under the row offers the keys of a row, with a line of help.
    await cursorAt('    start: 2026-01');
    await page.keyboard.press('Enter');
    await page.keyboard.type('mil');
    await popupHas('milestones');
    check('a new line offers the keys of its kind, and not those of another', (await popup()).some(x => x.includes('milestones')) && !(await popup()).some(x => x.includes('duration')));
    await page.waitForFunction(() => document.querySelector('.cm-completionInfo')?.textContent.length > 10, { timeout: 4000 }).catch(() => {});
    check('each suggestion explains itself', await page.evaluate(() => (document.querySelector('.cm-completionInfo')?.textContent ?? '').length > 10));
    await page.keyboard.press('Escape');
    await page.keyboard.down(MOD); await page.keyboard.press('z'); await page.keyboard.up(MOD);   // undo the new line

    // The live check: a mistake is underlined where it is, with its explanation.
    await view(`v => { const t = v.state.doc.toString(); const at = t.indexOf('symbol: flag') + 8; v.dispatch({ changes: { from: at, to: at + 4, insert: 'heart' } }); }`);
    await page.waitForSelector('.cm-lintRange-error', { timeout: 8000 });
    const marked = await page.$eval('.cm-lintRange-error', e => e.textContent);
    check('a mistake is underlined at the word that is wrong', marked === 'heart', marked);
    await page.hover('.cm-lintRange-error');
    const tipSays = await page.waitForFunction(() => /must be one of: diamond/.test(document.querySelector('.cm-tooltip-lint')?.textContent ?? ''), { timeout: 6000 }).then(() => true, () => false);
    await shot('11b-lint');
    check('and says what is wrong', tipSays);
    await view(`v => { const t = v.state.doc.toString(); const at = t.indexOf('symbol: heart') + 8; v.dispatch({ changes: { from: at, to: at + 5, insert: 'flag' } }); }`);
    await page.waitForFunction(() => !document.querySelector('.cm-lintRange-error'), { timeout: 8000 });
    check('the underline goes when it is put right', true);

    // The template: a button inserts a block with its fields to fill in, Tab moves between them.
    await view(`v => { v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); }`);
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Timeline').click());
    const selected = () => view('v => v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)');
    await page.waitForFunction(() => (document.querySelector('.cm-content').cmTile.root.view.state.doc.toString().match(/```timeline/g) ?? []).length === 2, { timeout: 4000 });
    check('the Timeline button inserts a block with the first field selected', (await selected()) === 'Programme name', await selected());
    await page.keyboard.type('My plan');
    await page.keyboard.press('Tab');
    check('Tab moves to the next field', (await selected()) === 'Chip X', await selected());
    await page.waitForFunction(() => document.querySelector('.preview-pane .doc-host')?.shadowRoot?.querySelectorAll('svg.tl').length === 2, { timeout: 8000 });
    check('the inserted timeline is drawn in the preview, and is valid as it stands', await page.evaluate(() => {
      const r = document.querySelector('.preview-pane .doc-host').shadowRoot;
      return !r.querySelector('.diagram-error') && r.querySelectorAll('svg.tl').length === 2 && /My plan/.test(r.textContent);
    }));
    check('and nothing is underlined in it', !(await page.$('.cm-lintRange-error')));
    await shot('11-timeline-editor');

    // Timing diagrams get the same help: a button, colours for the waves, a live check.
    await view(`v => { v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); }`);
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Timing').click());
    await page.waitForFunction(() => (document.querySelector('.cm-content').cmTile.root.view.state.doc.toString().match(/```timing/g) ?? []).length === 1, { timeout: 4000 });
    check('the Timing button inserts a block with the first field selected', (await selected()) === 'APB write', await selected());
    await page.keyboard.type('Bus write');
    await page.waitForFunction(() => document.querySelector('.preview-pane .doc-host')?.shadowRoot?.querySelectorAll('svg.tm').length === 1, { timeout: 8000 });
    check('the inserted timing diagram is drawn in the preview, and is valid as it stands', await page.evaluate(() => {
      const r = document.querySelector('.preview-pane .doc-host').shadowRoot;
      return !r.querySelector('.timing-failed') && r.querySelectorAll('svg.tm').length === 1 && /Bus write/.test(r.textContent) && r.querySelectorAll('.tm-wave').length === 4;
    }));
    check('and nothing is underlined in it', !(await page.$('.cm-lintRange-error')));
    const waveTone = await page.evaluate(() => {
      const l = [...document.querySelectorAll('.cm-line')].find(x => /wave: "0 1 \. \. 0"/.test(x.textContent));
      const col = re => { const sp = [...(l?.querySelectorAll('span') ?? [])].find(x => re.test(x.textContent)); return sp ? getComputedStyle(sp).color : null; };
      return { plain: getComputedStyle(document.querySelector('.cm-content')).color, key: col(/^wave$/), level: col(/^[01]$/) };
    });
    check('the entries of a wave are coloured in the editor', waveTone.level && waveTone.key && waveTone.level !== waveTone.plain && waveTone.level !== waveTone.key, JSON.stringify(waveTone));
    await view(`v => { const t = v.state.doc.toString(); const at = t.indexOf('wave: "0 1') + 11; v.dispatch({ changes: { from: at, to: at + 1, insert: 'q' } }); }`);
    await page.waitForSelector('.cm-lintRange-error', { timeout: 8000 });
    { const hit = await page.$$eval('.cm-lintRange-error', es => es.map(e => e.textContent)); check('a mistake in a wave is underlined', hit.some(x => x.includes('q')), JSON.stringify(hit)); }
    await shot('11c-timing-editor');

    // Register diagrams get the same help.
    await view(`v => { v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus(); }`);
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Register').click());
    await page.waitForFunction(() => (document.querySelector('.cm-content').cmTile.root.view.state.doc.toString().match(/```register/g) ?? []).length === 1, { timeout: 4000 });
    check('the Register button inserts a block with the first field selected', (await selected()) === 'Control register', await selected());
    await page.keyboard.type('Status register');
    await page.waitForFunction(() => document.querySelector('.preview-pane .doc-host')?.shadowRoot?.querySelectorAll('svg.rg').length === 1, { timeout: 8000 });
    check('the inserted register diagram is drawn in the preview, and is valid as it stands', await page.evaluate(() => {
      const r = document.querySelector('.preview-pane .doc-host').shadowRoot;
      return !r.querySelector('.register-failed') && r.querySelectorAll('svg.rg').length === 1 && /Status register/.test(r.textContent) && r.querySelectorAll('.rg-box').length === 4;
    }));
    await shot('11d-register-editor');
    // The diagram the cursor is in is also drawn alone, in a popover that can be turned off.
    await page.waitForFunction(() => /Status register/.test(document.querySelector('[data-testid=diagram-popover] .doc-host')?.shadowRoot?.textContent ?? ''), { timeout: 8000 });
    check('the diagram under the cursor is drawn alone in a popover, as typed', await page.evaluate(() => {
      const r = document.querySelector('[data-testid=diagram-popover] .doc-host').shadowRoot;
      return r.querySelectorAll('svg.rg').length === 1 && !r.querySelector('.timeline-tools');
    }));
    await shot('11e-diagram-popover');
    await view(`v => { v.dispatch({ selection: { anchor: 0 } }); }`);
    await page.waitForFunction(() => !document.querySelector('[data-testid=diagram-popover]'), { timeout: 4000 });
    check('the popover goes when the cursor leaves the diagram', true);
    await view(`v => { v.dispatch({ selection: { anchor: v.state.doc.length - 12 } }); }`);
    await page.waitForSelector('[data-testid=diagram-popover]', { timeout: 4000 });
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Diagram preview').click());
    await page.waitForFunction(() => !document.querySelector('[data-testid=diagram-popover]'), { timeout: 4000 });
    check('the Diagram preview button turns the popover off', true);
    // Vim keys: off by default; when on, Esc leaves insert mode and h j k l, gg, dd, u and i work as in vim.
    const docText = () => page.evaluate(() => document.querySelector('.cm-content').cmTile.root.view.state.doc.toString());
    const firstLine = async () => (await docText()).split('\n')[0];
    const before = await firstLine();
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Vim keys').click());
    await page.click('.cm-content');
    await page.keyboard.press('Escape');
    await page.keyboard.type('gg'); await page.keyboard.type('dd');
    check('with vim keys, gg then dd deletes the first line', (await firstLine()) !== before && (await docText()).length > 0, await firstLine());
    await page.keyboard.type('u');
    check('and u undoes it', (await firstLine()) === before, await firstLine());
    await page.keyboard.type('Gi'); await page.keyboard.type('ZZ'); await page.keyboard.press('Escape');
    check('i enters insert mode, where typing inserts text, and Esc leaves it', (await docText()).includes('ZZ'));
    await page.keyboard.type('u');
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Vim keys').click());
    await page.click('.cm-content');
    await view(`v => { v.dispatch({ selection: { anchor: 0 } }); v.focus(); }`);
    await page.keyboard.type('gg');
    check('turned off, keys type text again', (await firstLine()).startsWith('gg'), await firstLine());
    await page.keyboard.down(MOD); await page.keyboard.press('z'); await page.keyboard.up(MOD);
    await page.evaluate(() => localStorage.removeItem('lore.vimKeys'));
    await view(`v => { v.dispatch({ selection: { anchor: v.state.doc.length - 12 } }); v.focus(); }`);
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Diagram preview').click());
    await page.waitForSelector('[data-testid=diagram-popover]', { timeout: 4000 });

    acceptDialog = 'Discard';
    await page.evaluate(() => [...document.querySelectorAll('.edit-bar button')].find(b => b.textContent === 'Done').click());
    await page.waitForFunction(() => !document.querySelector('.cm-content'), { timeout: 5000 });
    check('editing a timeline wrote nothing until saved', readFileSync(docPath, 'utf8').includes('symbol:  }') && !readFileSync(docPath, 'utf8').includes('My plan'));
  }

  // 8f. lore lsp: an editor's unsaved text in the follow page, updated as it changes, at the cursor, until the editor goes.
  {
    const lsp = spawn('node', [path.join(root, 'bin/lore.mjs'), 'lsp'], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, LORE_CONFIG_DIR: cfgDir, LORE_TEAM_FILE: teamFile } });
    servers.push(lsp);
    let buf = Buffer.alloc(0);
    const waiters = new Map();
    lsp.stdout.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) return;
        const len = Number(/Content-Length: (\d+)/i.exec(buf.subarray(0, end).toString())[1]);
        if (buf.length < end + 4 + len) return;
        const msg = JSON.parse(buf.subarray(end + 4, end + 4 + len).toString());
        buf = buf.subarray(end + 4 + len);
        waiters.get(msg.id)?.(msg);
      }
    });
    const send = msg => { const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', ...msg })); lsp.stdin.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body])); };
    let n = 0;
    const request = (method, params) => new Promise(resolve => { const id = ++n; waiters.set(id, resolve); send({ id, method, params }); });
    const notify = (method, params) => send({ method, params });
    const exited = new Promise(r => lsp.on('exit', r));

    const uri = new URL(`file://${path.join(repo, 'roadmap.md')}`).href;
    const filler = Array.from({ length: 80 }, (_, i) => `Paragraph ${i + 1} of filler text.`).join('\n\n');
    const roadmap = readFileSync(path.join(repo, 'roadmap.md'), 'utf8');
    await request('initialize', { processId: null, rootUri: null, capabilities: {} });
    notify('initialized', {});
    notify('textDocument/didOpen', { textDocument: { uri, languageId: 'markdown', version: 1, text: roadmap.replace('Schedule overview.', `UNSAVED-FIRST\n\n${filler}\n\nTHE-END`) } });
    const { result } = await request('workspace/executeCommand', { command: 'lore.openPreview', arguments: [uri] });
    await page.goto(result.url);
    check('the preview link from lore lsp opens the follow page', new URL(page.url()).pathname === '/follow', page.url());
    const docText = () => page.evaluate(() => document.querySelector('.doc-host')?.shadowRoot?.textContent ?? '');
    await page.waitForFunction(() => document.querySelector('.doc-host')?.shadowRoot?.textContent.includes('UNSAVED-FIRST'), { timeout: 10000 });
    check('it shows the editor\'s unsaved text', true);
    check('with diagrams drawn', await page.evaluate(() => !!document.querySelector('.doc-host').shadowRoot.querySelector('[data-timeline] svg, svg[data-timeline], [data-timeline]')));
    notify('textDocument/didChange', { textDocument: { uri, version: 2 }, contentChanges: [{ text: roadmap.replace('Schedule overview.', `UNSAVED-SECOND\n\n${filler}\n\nTHE-END`) }] });
    await page.waitForFunction(() => document.querySelector('.doc-host')?.shadowRoot?.textContent.includes('UNSAVED-SECOND'), { timeout: 10000 });
    check('and follows changes as they are typed', !(await docText()).includes('UNSAVED-FIRST'));
    const lines = roadmap.replace('Schedule overview.', `UNSAVED-SECOND\n\n${filler}\n\nTHE-END`).split('\n');
    notify('lore/cursor', { textDocument: { uri }, line: lines.indexOf('THE-END') });
    await page.waitForFunction(() => document.querySelector('.follow .scroll').scrollTop > 500, { timeout: 5000 }).catch(() => undefined);
    const at = await page.evaluate(() => {
      const pane = document.querySelector('.follow .scroll');
      const end = [...document.querySelector('.doc-host').shadowRoot.querySelectorAll('p')].find(p => p.textContent === 'THE-END');
      const r = end.getBoundingClientRect(), b = pane.getBoundingClientRect();
      return { scrolled: pane.scrollTop, visible: r.top >= b.top && r.bottom <= b.bottom };
    });
    check('and scrolls to the cursor line', at.scrolled > 500 && at.visible, JSON.stringify(at));
    await page.screenshot({ path: path.join(shots, 'follow.png') });
    check('nothing was written to the document', !readFileSync(path.join(repo, 'roadmap.md'), 'utf8').includes('UNSAVED'));
    await request('shutdown');
    notify('exit');
    check('lore lsp exits cleanly when the editor says so', (await exited) === 0);
    await page.waitForFunction(() => document.querySelector('[data-testid=follow-bar]')?.textContent.includes('Editor closed'), { timeout: 5000 }).catch(() => undefined);
    check('and the page says the editor has gone', await page.evaluate(() => document.querySelector('[data-testid=follow-bar]').textContent.includes('Editor closed')));
  }

  // 9. Nothing was blocked by the page's own security policy, and nothing logged errors.
  const csp = await page.evaluate(() => window.__csp);
  check('no CSP violations during the run', csp.length === 0, csp.join('; '));
  check('no console errors or failed requests', problems.length === 0, problems.join('\n   '));
} finally {
  await browser.close();
  for (const sv of servers) sv.kill();
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) failed. Screenshots: ${shots}` : `\nAll checks passed. Screenshots: ${shots}`);
process.exitCode = failures ? 1 : 0;
process.exit();
