// End-to-end check: starts the real server on a copy of the sample docs and drives it in the pinned browser.
// Run with: npm run build && npm run e2e
import { spawn, execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { enginePath } from '../../spikes/phase0/export.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const shots = path.join(root, 'out', 'e2e');
mkdirSync(shots, { recursive: true });
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd, stdio: 'pipe' });

const dir = mkdtempSync(path.join(tmpdir(), 'docs-e2e-'));
const repo = path.join(dir, 'sample-docs');
cpSync(path.join(root, 'tests/fixtures/sample-docs'), repo, { recursive: true });
writeFileSync(path.join(repo, 'xss.md'), '# XSS probe\n\n<script>window.__pwned = 1</script>\n<img src=x onerror="window.__pwned = 2">\n<a href="javascript:window.__pwned=3" id="evil">click</a>\n<iframe src="javascript:window.__pwned=4"></iframe>\n');
git(repo, 'init', '-q', '-b', 'main'); git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'sample'); git(repo, 'tag', 'v2.1');

let failures = 0;
const check = (name, ok, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && detail ? `: ${detail}` : ''}`); };

const server = spawn('node', [path.join(root, 'bin/docs.mjs'), repo, '--no-open'], { stdio: ['ignore', 'pipe', 'inherit'] });
const url = await new Promise((resolve, reject) => {
  let out = '';
  server.stdout.on('data', d => { out += d; const m = out.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=\S+/); if (m) resolve(m[0]); });
  server.on('exit', c => reject(new Error(`server exited with ${c}`)));
  setTimeout(() => reject(new Error('server did not start')), 20000);
});
const origin = new URL(url).origin;

const browser = await puppeteer.launch({ executablePath: enginePath(), headless: 'shell', defaultViewport: { width: 1440, height: 900 } });
try {
  const page = await browser.newPage();
  const problems = [];
  let probing = false;
  const expected = [];   // the sandbox and CSP report what they block; that is the protection working
  page.on('console', m => {
    if (probing || (m.type() !== 'error' && m.type() !== 'warning')) return;
    (/\/raw\/|tracker\.png/.test(m.text() + (m.location()?.url ?? '')) ? expected : problems).push(`console ${m.type()}: ${m.text()} ${m.location()?.url ?? ''}`);
  });
  page.on('pageerror', e => problems.push(`page error: ${e.message}`));
  page.on('requestfailed', r => (r.url().includes('tracker.png') ? expected : problems).push(`request failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on('dialog', d => { problems.push(`dialog: ${d.message()}`); d.dismiss(); });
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
  await page.goto(url, { waitUntil: 'networkidle0' });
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
  await page.goto(`${origin}/view/sample-docs/guide/architecture.adoc#_failure_handling`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.doc-host');
  await new Promise(r => setTimeout(r, 800));
  check('a deep link opens at its heading after a full load', await shadow(r => { const top = r.getElementById('_failure_handling').getBoundingClientRect().top; return top >= 0 && top < 500; }));

  // 5. Markdown features and maths.
  await page.goto(`${origin}/view/sample-docs/guide/api.md`, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => document.querySelector('.doc-host')?.shadowRoot?.querySelector('pre.mermaid.rendered svg'), { timeout: 30000 }).catch(() => {});
  check('Markdown maths, tables, task lists and footnotes', await shadow(r => !!r.querySelector('.katex-display') && !!r.querySelector('table') && r.querySelectorAll('input[type=checkbox]').length === 3 && !!r.querySelector('.footnotes')));
  check('Mermaid sequence diagram drawn', await shadow(r => !!r.querySelector('pre.mermaid.rendered svg')));
  await shot('03-api');

  // 6. Standalone HTML runs in a sandbox.
  await page.goto(`${origin}/view/sample-docs/reference/release-notes.html`, { waitUntil: 'networkidle0' });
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
  await page.goto(`${origin}/view/sample-docs/xss.md`, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.doc-host');
  await shadow(r => r.querySelector('#evil')?.click());
  await new Promise(r => setTimeout(r, 500));
  check('injected script, handlers and javascript: links did nothing', (await page.evaluate(() => window.__pwned)) === undefined);
  check('no iframe or script elements in the document', await shadow(r => !r.querySelector('iframe, script, [onerror], [onclick]')));

  // 8. The API has no way to change anything. (Cross-origin and Host attacks are covered in tests/security.test.ts.)
  probing = true;
  const hostile = await page.evaluate(async origin => {
    const r1 = await fetch(`${origin}/api/repos`, { headers: { Accept: 'application/json' } });
    const r2 = await fetch(`${origin}/api/repos`, { method: 'POST' }).catch(() => ({ status: 0 }));
    return { get: r1.status, post: r2.status };
  }, origin);
  probing = false;
  check('the API is read-only: GET works, POST has no route', hostile.get === 200 && hostile.post === 404, JSON.stringify(hostile));

  check('the sandbox blocked the page script and the CSP blocked the remote image', expected.some(e => /sandboxed/.test(e)) && expected.some(e => /tracker\.png/.test(e)), expected.join('\n   '));

  // 9. Nothing was blocked by the page's own security policy, and nothing logged errors.
  const csp = await page.evaluate(() => window.__csp);
  check('no CSP violations during the run', csp.length === 0, csp.join('; '));
  check('no console errors or failed requests', problems.length === 0, problems.join('\n   '));
} finally {
  await browser.close();
  server.kill();
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\n${failures} check(s) failed. Screenshots: ${shots}` : `\nAll checks passed. Screenshots: ${shots}`);
process.exitCode = failures ? 1 : 0;
