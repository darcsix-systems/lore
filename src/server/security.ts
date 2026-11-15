import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';

export const COOKIE = 'lore_session';

export const newSecret = () => randomBytes(32).toString('base64url');

/** Constant-time comparison that doesn't leak the length of the secret. */
export function sameSecret(given: string | undefined | null, expected: string): boolean {
  if (!given) return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

export function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return undefined;
}

export interface Guard { allowedHosts: () => string[] }

/** The app's own pages. Inline script is not allowed, so injected markup can't run code. */
export const APP_CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "font-src 'self' data:", "connect-src 'self'",
  "frame-src 'self'", "worker-src 'self' blob:", "object-src 'none'",
  "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
].join('; ');

/** Standalone HTML documents and raw files. No scripts, no remote loads, own origin only. */
export const RAW_CSP = [
  "default-src 'none'", "img-src 'self' data:", "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:", "sandbox", "frame-ancestors 'self'",
].join('; ');

/** Blocks DNS rebinding (Host) and cross-site requests that change anything (Origin). */
export const hostAndOrigin = (guard: Guard): MiddlewareHandler => async (c, next) => {
  const host = c.req.header('host') ?? '';
  const hosts = guard.allowedHosts();
  if (!hosts.includes(host.toLowerCase())) return c.text('Forbidden: unexpected Host header', 403);
  const method = c.req.method;
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = c.req.header('origin');
    if (!origin || !hosts.some(h => origin.toLowerCase() === `http://${h}`)) return c.text('Forbidden: cross-origin request', 403);
  }
  await next();
};

export const securityHeaders: MiddlewareHandler = async (c, next) => {
  await next();
  const h = c.res.headers;
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  if (!h.has('Content-Security-Policy')) h.set('Content-Security-Policy', APP_CSP);
  if (!h.has('X-Frame-Options')) h.set('X-Frame-Options', 'DENY');
};

export const noStore = (c: Context) => c.header('Cache-Control', 'no-store');
