// npm run dev [-- <lore args>]
// Rebuilds and restarts the server when src/server changes, and serves the client from Vite with hot reload.
//   server   http://127.0.0.1:3000   (LORE_DEV_PORT)   the real server, from dist/server
//   client   http://127.0.0.1:5173   (LORE_DEV_VITE_PORT)   Vite, proxying /api and /raw to the server
// Anything after `--` goes to `lore`, e.g. `npm run dev -- ~/work/platform-docs --repo ../other`.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as esbuild from 'esbuild';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverPort = Number(process.env.LORE_DEV_PORT ?? 3000);
const vitePort = Number(process.env.LORE_DEV_VITE_PORT ?? 5173);
process.env.LORE_DEV_VITE_PORT = String(vitePort);     // vite.config.ts reads it
const userArgs = process.argv.slice(2);

// The login link and session are fixed for this run, so restarting the server doesn't sign the browser out.
const env = { ...process.env, LORE_DEV_TOKEN: randomBytes(32).toString('base64url'), LORE_DEV_SESSION: randomBytes(32).toString('base64url'), LORE_DEV_PORT: String(serverPort) };

let child = null, stopping = false, restarting = Promise.resolve(), announced = false;

const stopChild = () => new Promise(resolve => {
  if (!child) return resolve();
  const c = child; child = null;
  c.once('exit', () => resolve());
  c.kill('SIGTERM');
  setTimeout(() => c.kill('SIGKILL'), 3000).unref();
});

function startChild() {
  const c = spawn(process.execPath, [path.join(root, 'dist/server/cli.mjs'), ...userArgs, '--no-open', '--port', String(serverPort)], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  child = c;
  let buf = '';
  c.stdout.on('data', d => {
    buf += d;
    const lines = buf.split('\n'); buf = lines.pop();
    for (const line of lines) {
      // The server prints its own login link; the one to use in dev goes through Vite.
      if (line.includes('/?t=') || line.includes('This link works once') || line.trim() === 'Lore is available at:') continue;
      console.log(line);
    }
  });
  c.on('exit', code => {
    if (child === c) { child = null; if (!stopping) console.log(`\n[dev] server exited (${code}). Fix the error and save a file to restart it.`); }
  });
}

const restart = () => (restarting = restarting.then(async () => {
  await stopChild();
  if (stopping) return;
  startChild();
  if (!announced) {
    announced = true;
    console.log(`\n[dev] open  http://127.0.0.1:${vitePort}/?t=${env.LORE_DEV_TOKEN}\n[dev] server http://127.0.0.1:${serverPort} restarts on changes to src/server; the client reloads in place. Ctrl+C to stop.\n`);
  }
}));

const ctx = await esbuild.context({
  entryPoints: [path.join(root, 'src/server/cli.ts'), path.join(root, 'src/server/exportCli.ts'), path.join(root, 'src/server/checkCli.ts'), path.join(root, 'src/server/doctorCli.ts'), path.join(root, 'src/server/importCli.ts')],
  bundle: true, platform: 'node', format: 'esm', packages: 'external', target: 'node22',
  outdir: path.join(root, 'dist/server'), outExtension: { '.js': '.mjs' }, logLevel: 'warning',
  plugins: [{ name: 'restart', setup(b) {
    b.onEnd(r => {
      if (r.errors.length) { console.log('[dev] server build failed; keeping the last good one running'); return; }
      console.log('[dev] server built');
      void restart();
    });
  } }],
});
await ctx.watch();

const vite = await createServer({ configFile: path.join(root, 'vite.config.ts'), server: { host: '127.0.0.1', port: vitePort, strictPort: true } });
await vite.listen();

const shutdown = async () => {
  if (stopping) return; stopping = true;
  await Promise.allSettled([stopChild(), ctx.dispose(), vite.close()]);
  process.exit(0);
};
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
