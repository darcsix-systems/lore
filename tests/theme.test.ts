import { describe, expect, it } from 'vitest';
import { loadDefaultTheme, validateTheme } from '../src/server/theme.ts';
import { parseArgs } from '../src/server/args.ts';

const theme = (tokens: Record<string, string>) => ({ id: 't', name: 'T', mode: 'dark' as const, tokens });

describe('theme', () => {
  it('the default theme is valid and dark', async () => {
    const t = await loadDefaultTheme();
    expect(t.id).toBe('modern-dark');
    expect(t.mode).toBe('dark');
    expect(t.tokens.bg).toBeTruthy();
  });
  it.each([
    ['css that ends the declaration', { bg: 'red; } body { display:none' }],
    ['a url()', { bg: 'url(https://evil.example/x)' }],
    ['an at-rule', { bg: '@import "x"' }],
    ['a comment', { bg: 'red /* x */' }],
    ['markup', { bg: '<style>' }],
    ['a bad token name', { 'Bad Name': 'red' }],
  ])('rejects %s', (_n, tokens) => { expect(() => validateTheme(theme(tokens))).toThrow(); });
  it('accepts normal values', () => {
    expect(() => validateTheme(theme({ bg: '#0e1116', font: "Inter, 'Segoe UI', sans-serif", size: '16px', soft: 'rgba(1, 2, 3, 0.4)' }))).not.toThrow();
  });
});

describe('arguments', () => {
  it('defaults to the current directory', () => { expect(parseArgs([]).dirs).toEqual([process.cwd()]); });
  it('collects directories and flags', () => {
    expect(parseArgs(['x', '--repo', 'y', '--repo', 'z', '--port', '8080', '--no-open'])).toEqual({ dirs: ['x', 'y', 'z'], port: 8080, open: false });
  });
  it('rejects bad input', () => {
    expect(() => parseArgs(['--port', 'abc'])).toThrow();
    expect(() => parseArgs(['--repo'])).toThrow();
    expect(() => parseArgs(['--bogus'])).toThrow();
  });
});
