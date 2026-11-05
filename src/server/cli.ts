import { spawn } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { USAGE, parseArgs } from './args.ts';
import { createApp } from './app.ts';
import { openRepos } from './repos.ts';
import { createThemeService } from './themeSetup.ts';

function openBrowser(url: string) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : ['xdg-open', [url]];
  const child = spawn(cmd!, args as string[], { stdio: 'ignore', detached: true });
  child.on('error', () => console.log('Could not open a browser. Open the link above yourself.'));
  child.unref();
}

export async function main(argv: string[]) {
  const { dirs, port, open, theme } = parseArgs(argv);
  const repos = await openRepos(dirs);
  let listening = port;
  const { app, token } = createApp({
    repos, themes: await createThemeService({ session: theme }), clientDir: new URL('../client/', import.meta.url), port: () => listening,
  });
  // Hono's lightweight global Response breaks libraries that use the real one (Shiki's WASM loader).
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port, overrideGlobalObjects: false }, info => {
    listening = (info as AddressInfo).port;
    const url = `http://127.0.0.1:${listening}/?t=${token}`;
    for (const r of repos) console.log(`${r.id}: ${r.root}${r.isGit ? '' : '  (not a git repository)'}`);
    console.log(`\nDocs are available at:\n  ${url}\n\nThis link works once, for the first browser that opens it. Press Ctrl+C to stop.`);
    if (open) openBrowser(url);
  });
  const stop = () => { server.close(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

main(process.argv.slice(2)).catch(e => { console.error(`error: ${e.message}\n${USAGE}`); process.exit(1); });
