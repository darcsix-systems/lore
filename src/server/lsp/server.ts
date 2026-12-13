// `lore lsp`: a language server on stdio. Version 1 of lore's part of the protocol: full-text sync, `lore.openPreview` and
// `lore/cursor`. See PLAN.md section 11.
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Readable, Writable } from 'node:stream';
import { findGitRoot } from '../git.ts';
import { docKind } from '../kinds.ts';
import { scopeMatcher, type Repo, type RepoRegistry } from '../repos.ts';
import type { FollowHub } from '../follow.ts';
import { BodyError, Codes, FrameError, FrameReader, encode, type Message, type ResponseError } from './jsonrpc.ts';

/** Goes up when a lore-specific command or notification changes in a way an older client would misread. */
export const PROTOCOL_VERSION = 1;

export const COMMANDS = ['lore.openPreview'] as const;

export interface LspHost {
  registry: RepoRegistry;
  hub: FollowHub;
  /** Starts the preview server if needed and returns a fresh one-time link to the follow page. */
  openPreview: () => Promise<string>;
  /** lore's own version, for `serverInfo`. */
  version: string;
  log: (message: string) => void;
}

class RpcError extends Error {
  code: number;
  constructor(code: number, message: string) { super(message); this.code = code; }
}

interface TextDocumentItem { uri: string; languageId?: string; version?: number; text: string }

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, what: string): string => { if (typeof v !== 'string') throw new RpcError(Codes.InvalidParams, `${what} must be a string`); return v; };
const docUri = (params: unknown): string => {
  if (!isObject(params) || !isObject(params.textDocument)) throw new RpcError(Codes.InvalidParams, 'textDocument is missing');
  return str(params.textDocument.uri, 'textDocument.uri');
};

/** The handling of messages, without the stream. One message at a time, in order: see `serve`. */
export class LanguageServer {
  private readonly host: LspHost;
  private initialized = false;
  private shutdownRequested = false;
  /** Documents of other kinds, or outside any folder lore can open, are remembered so their changes are ignored quietly. */
  private ignored = new Set<string>();
  /** Set when the client sends `exit`: the exit code. */
  exitCode: number | null = null;

  constructor(host: LspHost) { this.host = host; }

  /** Handles one message. Returns the response for a request, or null for a notification. */
  async handle(msg: Message): Promise<Message | null> {
    const isRequest = msg.id !== undefined && msg.id !== null && msg.method !== undefined;
    if (msg.method === undefined) return null;          // a response to something we never send
    try {
      const result = await this.dispatch(msg.method, msg.params, isRequest);
      return isRequest ? { jsonrpc: '2.0', id: msg.id, result: result ?? null } : null;
    } catch (e) {
      const error: ResponseError = e instanceof RpcError ? { code: e.code, message: e.message } : { code: Codes.InternalError, message: (e as Error).message };
      if (isRequest) return { jsonrpc: '2.0', id: msg.id, error };
      this.host.log(`${msg.method}: ${error.message}`);
      return null;
    }
  }

  private async dispatch(method: string, params: unknown, isRequest: boolean): Promise<unknown> {
    if (method === 'initialize') return this.initialize();
    if (method === 'exit') { this.exitCode = this.shutdownRequested ? 0 : 1; return null; }
    if (!this.initialized) {
      if (isRequest) throw new RpcError(Codes.ServerNotInitialized, 'The server has not been initialized');
      return null;                                       // notifications before initialize are dropped, as the protocol says
    }
    switch (method) {
      case 'initialized': return null;
      case 'shutdown': this.shutdownRequested = true; this.host.hub.end(); return null;
      case 'textDocument/didOpen': return this.didOpen(params);
      case 'textDocument/didChange': return this.didChange(params);
      case 'textDocument/didClose': { const uri = docUri(params); this.ignored.delete(uri); this.host.hub.close(uri); return null; }
      case 'lore/cursor': return this.cursor(params);
      case 'workspace/executeCommand': return this.executeCommand(params);
    }
    if (isRequest) throw new RpcError(Codes.MethodNotFound, `Unknown method: ${method}`);
    return null;                                         // other notifications ($/cancelRequest, didSave, ...) need nothing
  }

  private initialize() {
    if (this.initialized) throw new RpcError(Codes.InvalidRequest, 'initialize was already sent');
    this.initialized = true;
    return {
      capabilities: {
        textDocumentSync: { openClose: true, change: 1 },  // 1: the whole text on every change
        executeCommandProvider: { commands: [...COMMANDS] },
        experimental: { lore: { protocolVersion: PROTOCOL_VERSION } },
      },
      serverInfo: { name: 'lore', version: this.host.version },
    };
  }

  private async didOpen(params: unknown) {
    if (!isObject(params) || !isObject(params.textDocument)) throw new RpcError(Codes.InvalidParams, 'textDocument is missing');
    const item = params.textDocument as unknown as TextDocumentItem;
    const uri = str(item.uri, 'textDocument.uri');
    const text = str(item.text, 'textDocument.text');
    const place = await this.locate(uri);
    if (!place) { this.ignored.add(uri); return null; }
    this.ignored.delete(uri);
    this.host.hub.open({ uri, repo: place.repo.id, path: place.rel, kind: place.kind, text });
    return null;
  }

  private didChange(params: unknown) {
    const uri = docUri(params);
    if (this.ignored.has(uri)) return null;
    const changes = isObject(params) ? params.contentChanges : undefined;
    if (!Array.isArray(changes) || changes.length === 0) throw new RpcError(Codes.InvalidParams, 'contentChanges is missing');
    const last = changes.at(-1) as unknown;
    if (!isObject(last) || last.range !== undefined) throw new RpcError(Codes.InvalidParams, 'Only whole-text changes are supported');
    this.host.hub.change(uri, str(last.text, 'contentChanges.text'));
    return null;
  }

  private cursor(params: unknown) {
    const uri = docUri(params);
    const line = isObject(params) ? params.line : undefined;
    if (typeof line !== 'number' || !Number.isFinite(line) || line < 0) throw new RpcError(Codes.InvalidParams, 'line must be a number from 0');
    this.host.hub.cursor(uri, line + 1);
    return null;
  }

  private async executeCommand(params: unknown) {
    if (!isObject(params)) throw new RpcError(Codes.InvalidParams, 'command is missing');
    const command = str(params.command, 'command');
    if (command !== 'lore.openPreview') throw new RpcError(Codes.InvalidParams, `Unknown command: ${command}`);
    const args = Array.isArray(params.arguments) ? params.arguments : [];
    if (typeof args[0] === 'string') this.host.hub.select(args[0]);
    return { url: await this.host.openPreview() };
  }

  /**
   * Which repo a document belongs to: the enclosing git repo, else its own folder. The folder is opened as a session repo,
   * as `--repo` would. Returns null for anything lore would not show: other schemes, other file types, files outside a
   * repo's `.lore.yaml` paths.
   */
  private async locate(uri: string): Promise<{ repo: Repo; rel: string; kind: 'markdown' | 'asciidoc' } | null> {
    if (!uri.startsWith('file:')) return null;
    let abs: string;
    try { abs = fileURLToPath(uri); } catch { return null; }
    const kind = docKind(abs);
    if (kind !== 'markdown' && kind !== 'asciidoc') return null;
    const dir = path.dirname(abs);
    let real: string;
    try { real = await realpath(dir); if (!(await stat(real)).isDirectory()) return null; } catch { return null; }
    const root = (await findGitRoot(real)) ?? real;
    const rootReal = await realpath(root);
    let repo = this.host.registry.repos.find(r => r.root === rootReal);
    if (!repo) {
      try { repo = await this.host.registry.addSession(rootReal); } catch (e) { this.host.log(`could not open ${rootReal}: ${(e as Error).message}`); return null; }
    }
    const rel = path.relative(repo.root, path.join(real, path.basename(abs))).split(path.sep).join('/');
    if (rel.startsWith('../') || path.isAbsolute(rel)) return null;
    if (!scopeMatcher(repo.scope)(rel)) return null;
    return { repo, rel, kind };
  }
}

/**
 * Runs a server over two streams until the client sends `exit` or closes its end. Resolves with the exit code.
 * Messages are handled one at a time, in the order they came, so a change never overtakes the open it belongs to.
 */
export function serve(input: Readable, output: Writable, server: LanguageServer, log: (message: string) => void): Promise<number> {
  return new Promise(resolve => {
    let queue = Promise.resolve();
    let done = false;
    const finish = (code: number) => { if (!done) { done = true; input.off('data', onData); resolve(code); } };
    const write = (m: Message) => { if (!done) output.write(encode(m)); };
    const reader = new FrameReader(
      m => {
        queue = queue.then(async () => {
          if (done) return;
          const reply = await server.handle(m);
          if (reply) write(reply);
          if (server.exitCode !== null) finish(server.exitCode);
        });
      },
      (e: BodyError) => { log(e.message); write({ jsonrpc: '2.0', id: null, error: { code: Codes.ParseError, message: e.message } }); },
    );
    const onData = (chunk: Buffer) => {
      try { reader.push(chunk); } catch (e) {
        if (!(e instanceof FrameError)) throw e;
        log(`cannot read from the editor: ${e.message}`);
        void queue.then(() => finish(1));
      }
    };
    input.on('data', onData);
    input.on('end', () => { void queue.then(() => finish(server.exitCode ?? 1)); });
    input.on('error', e => { log(`input: ${e.message}`); void queue.then(() => finish(1)); });
  });
}
