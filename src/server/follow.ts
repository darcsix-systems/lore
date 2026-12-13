// What an editor connected through `lore lsp` has open, and which document the follow page should show. Held in memory only.
// See PLAN.md section 11.

import type { FollowState } from '../shared/api.ts';

export type EditableKind = 'markdown' | 'asciidoc';

export interface FollowDoc {
  uri: string;
  repo: string;
  /** Repo-relative path, with forward slashes. */
  path: string;
  kind: EditableKind;
  text: string;
  /** The cursor line, counted from 1. */
  line: number;
}


const countLines = (text: string) => { let n = 1; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) n++; return n; };

export class FollowHub {
  private docs = new Map<string, FollowDoc>();
  private focus: string | null = null;
  private rev = 0;
  private ended = false;
  private listeners = new Set<() => void>();

  open(doc: Omit<FollowDoc, 'line'>): void {
    this.docs.set(doc.uri, { ...doc, line: 1 });
    if (this.focus === null) this.show(doc.uri);
    else if (this.focus === doc.uri) this.bump();
  }

  change(uri: string, text: string): void {
    const doc = this.docs.get(uri);
    if (!doc) return;
    doc.text = text;
    if (this.focus === uri) this.bump(); else this.show(uri);
  }

  cursor(uri: string, line: number): void {
    const doc = this.docs.get(uri);
    if (!doc) return;
    doc.line = Math.max(1, Math.floor(line) || 1);
    if (this.focus === uri) this.notify(); else this.show(uri);
  }

  close(uri: string): void {
    if (!this.docs.delete(uri)) return;
    if (this.focus === uri) this.show(this.docs.keys().next().value ?? null);
  }

  /** Shows a document now, as when the person asks for a preview of it. */
  select(uri: string): boolean {
    if (!this.docs.has(uri)) return false;
    if (this.focus !== uri) this.show(uri);
    return true;
  }

  end(): void {
    this.ended = true;
    this.notify();
  }

  /** The document to show, with the revision its text belongs to. */
  current(): { doc: FollowDoc; rev: number } | null {
    const doc = this.focus === null ? undefined : this.docs.get(this.focus);
    return doc ? { doc, rev: this.rev } : null;
  }

  state(): FollowState {
    const c = this.current();
    return {
      doc: c && { repo: c.doc.repo, path: c.doc.path, kind: c.doc.kind, rev: c.rev, line: c.doc.line, lines: countLines(c.doc.text) },
      ended: this.ended,
    };
  }

  /** Calls `fn` after every change. Returns a function that stops it. */
  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  private show(uri: string | null): void {
    this.focus = uri;
    this.bump();
  }

  private bump(): void {
    this.rev++;
    this.notify();
  }

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }
}
