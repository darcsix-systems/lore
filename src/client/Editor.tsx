import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting, indentOnInput } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { asciidoc } from './asciidoc.ts';
import { tags as t } from '@lezer/highlight';

export interface EditorHandle {
  text(): string;
  /** Replaces everything, keeping the scroll position. Does not count as an edit by the person. */
  replace(text: string): void;
  insert(text: string): void;
  view(): EditorView;
}

interface Props {
  ref?: Ref<EditorHandle>;
  initial: string;
  kind: 'markdown' | 'asciidoc';
  onChange: (text: string) => void;
  onSave: () => void;
  /** Called for each image pasted or dropped; returns the text to insert, or null to ignore. */
  onImage: (file: File) => Promise<string | null>;
  onScroll: () => void;
}

// Colours come from the same theme variables as the rest of the app, so the editor follows the chosen theme.
const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--t-bg)', color: 'var(--t-text)', fontSize: '14px' },
  '.cm-scroller': { fontFamily: 'var(--t-font-mono)', lineHeight: '1.6', overflow: 'auto' },
  '.cm-content': { caretColor: 'var(--t-accent)', padding: '12px 0 96px' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--t-accent)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-gutters': { backgroundColor: 'var(--t-bg)', color: 'var(--t-text-muted)', border: 'none', opacity: 0.7 },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--t-surface-2) 55%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--t-text)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--t-selection)' },
  '.cm-line': { padding: '0 14px 0 6px' },
});

const highlight = HighlightStyle.define([
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6], color: 'var(--t-heading)', fontWeight: '600' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: [t.link, t.url], color: 'var(--t-link)' },
  { tag: [t.monospace], color: 'var(--t-info)' },
  { tag: [t.quote], color: 'var(--t-text-muted)', fontStyle: 'italic' },
  { tag: [t.processingInstruction, t.contentSeparator, t.meta], color: 'var(--t-text-muted)' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: t.comment, color: 'var(--t-text-muted)', fontStyle: 'italic' },
  { tag: t.keyword, color: 'var(--t-warning)', fontWeight: '600' },
  { tag: t.list, color: 'var(--t-accent)' },
  { tag: t.meta, color: 'var(--t-text-muted)' },
  { tag: t.variableName, color: 'var(--t-info)' },
]);

const imageFiles = (data: DataTransfer | null) =>
  [...(data?.files ?? [])].filter(f => f.type.startsWith('image/'));

export function Editor({ ref, initial, kind, onChange, onSave, onImage, onScroll }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // The callbacks change on every render; the editor reads the latest through this.
  const latest = useRef({ onChange, onSave, onImage, onScroll });
  latest.current = { onChange, onSave, onImage, onScroll };
  const silent = useRef(false);

  useEffect(() => {
    const insertImages = (files: File[], v: EditorView) => {
      for (const file of files) {
        void latest.current.onImage(file).then(text => {
          if (text) v.dispatch(v.state.replaceSelection(text), { scrollIntoView: true });
        });
      }
    };
    const extensions: Extension[] = [
      lineNumbers(), history(), drawSelection(), highlightActiveLine(), indentOnInput(),
      EditorView.lineWrapping, theme, syntaxHighlighting(highlight),
      keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { latest.current.onSave(); return true; } }, indentWithTab, ...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of(u => { if (u.docChanged && !silent.current) latest.current.onChange(u.state.doc.toString()); }),
      EditorView.domEventHandlers({
        paste(e, v) { const files = imageFiles(e.clipboardData); if (!files.length) return false; e.preventDefault(); insertImages(files, v); return true; },
        drop(e, v) { const files = imageFiles(e.dataTransfer); if (!files.length) return false; e.preventDefault(); insertImages(files, v); return true; },
      }),
      EditorView.contentAttributes.of({ 'aria-label': 'Document source', spellcheck: 'true' }),
    ];
    extensions.push(kind === 'markdown' ? markdown() : asciidoc);
    const v = new EditorView({ parent: host.current!, state: EditorState.create({ doc: initial, extensions }) });
    view.current = v;
    const scrolled = () => latest.current.onScroll();
    v.scrollDOM.addEventListener('scroll', scrolled, { passive: true });
    return () => { v.scrollDOM.removeEventListener('scroll', scrolled); v.destroy(); view.current = null; };
    // The editor is created once per document; `initial` is only its starting text.
  }, [kind]);

  useImperativeHandle(ref, () => ({
    text: () => view.current!.state.doc.toString(),
    replace(text) {
      const v = view.current!;
      silent.current = true;
      try { v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text }, selection: { anchor: Math.min(v.state.selection.main.anchor, text.length) } }); }
      finally { silent.current = false; }
    },
    insert(text) { const v = view.current!; v.dispatch(v.state.replaceSelection(text), { scrollIntoView: true }); },
    view: () => view.current!,
  }), []);

  return <div className="editor" ref={host} />;
}
