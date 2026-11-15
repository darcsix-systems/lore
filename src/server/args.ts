export const USAGE = `usage: lore [dir] [--repo <dir>]... [--port <n>] [--theme <id>] [--no-open]`;

export function parseArgs(argv: string[]) {
  let current: string | undefined;
  const session: string[] = [];
  let port = 0, open = true, theme: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--repo') { const v = argv[++i]; if (!v) throw new Error('--repo needs a directory'); session.push(v); }
    else if (a === '--port') { port = Number(argv[++i]); if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port needs a number from 0 to 65535'); }
    else if (a === '--theme') { theme = argv[++i]; if (!theme || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(theme)) throw new Error('--theme needs a theme id'); }
    else if (a === '--no-open') open = false;
    else if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
    else if (a.startsWith('-')) throw new Error(`unknown option ${a}`);
    else if (current !== undefined) throw new Error(`only one directory can be given; use --repo for more (${a})`);
    else current = a;
  }
  return { current, session, port, open, theme };
}
