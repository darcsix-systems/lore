// JSON-RPC 2.0 as the Language Server Protocol frames it: a `Content-Length` header (in bytes), a blank line, then the JSON body.
// Small enough to own; see PLAN.md section 11.

export type Id = number | string;
export interface ResponseError { code: number; message: string; data?: unknown }
export interface Message {
  jsonrpc: '2.0';
  id?: Id | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: ResponseError;
}

/** Error codes from the JSON-RPC and LSP specifications. */
export const Codes = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  ServerNotInitialized: -32002,
} as const;

/** Larger than any document lore will render (`MAX_DOC_BYTES`) with room for JSON escaping. */
export const MAX_MESSAGE_BYTES = 64 * 1024 * 1024;
const MAX_HEADER_BYTES = 8 * 1024;
const SEPARATOR = Buffer.from('\r\n\r\n');

/** The framing is broken: the stream cannot be read any further. */
export class FrameError extends Error {}

/** Thrown for a body that is not a JSON-RPC message; the reader carries on with the next one. */
export class BodyError extends Error {}

/**
 * Splits a byte stream into messages. Give it chunks as they arrive; each complete message goes to `onMessage`.
 * A malformed body is reported to `onBodyError` and skipped. A malformed header throws `FrameError`, because the reader
 * cannot know where the next message starts.
 */
export class FrameReader {
  private buf: Buffer = Buffer.alloc(0);
  private readonly onMessage: (m: Message) => void;
  private readonly onBodyError: (e: BodyError) => void;

  constructor(onMessage: (m: Message) => void, onBodyError: (e: BodyError) => void) {
    this.onMessage = onMessage;
    this.onBodyError = onBodyError;
  }

  push(chunk: Buffer): void {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const end = this.buf.indexOf(SEPARATOR);
      if (end < 0) {
        if (this.buf.length > MAX_HEADER_BYTES) throw new FrameError('Message header is too long');
        return;
      }
      const length = contentLength(this.buf.subarray(0, end).toString('ascii'));
      const start = end + SEPARATOR.length;
      if (this.buf.length < start + length) return;
      const body = this.buf.subarray(start, start + length);
      this.buf = this.buf.subarray(start + length);
      let message: Message;
      try { message = parseBody(body); } catch (e) { this.onBodyError(e as BodyError); continue; }
      this.onMessage(message);
    }
  }
}

function contentLength(header: string): number {
  let length: number | undefined;
  for (const line of header.split('\r\n')) {
    const i = line.indexOf(':');
    if (i <= 0) throw new FrameError(`Malformed header line: ${JSON.stringify(line.slice(0, 80))}`);
    const name = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    if (name === 'content-length') {
      if (!/^\d{1,10}$/.test(value)) throw new FrameError('Content-Length is not a number');
      length = Number(value);
    }
    // Content-Type is allowed and ignored: the body is always UTF-8 JSON.
  }
  if (length === undefined) throw new FrameError('Message has no Content-Length');
  if (length > MAX_MESSAGE_BYTES) throw new FrameError(`Message of ${length} bytes is larger than ${MAX_MESSAGE_BYTES}`);
  return length;
}

function parseBody(body: Buffer): Message {
  let value: unknown;
  try { value = JSON.parse(body.toString('utf8')); } catch { throw new BodyError('Message body is not JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BodyError('Message is not a JSON object');
  const m = value as Record<string, unknown>;
  if (m.jsonrpc !== '2.0') throw new BodyError('Message is not JSON-RPC 2.0');
  if (m.method !== undefined && typeof m.method !== 'string') throw new BodyError('Message method is not a string');
  if (m.id !== undefined && m.id !== null && typeof m.id !== 'number' && typeof m.id !== 'string') throw new BodyError('Message id is not a number or string');
  return m as unknown as Message;
}

/** One framed message, ready to write. */
export function encode(message: Message): Buffer {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii'), body]);
}
