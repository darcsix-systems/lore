import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { Vim, vim } from '@replit/codemirror-vim';
import { EditorView, keymap, lineNumbers, highlightActiveLine, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting, indentOnInput } from '@codemirror/language';
import { markdown } from '@codemirror/lang-markdown';
import { autocompletion } from '@codemirror/autocomplete';
import { asciidoc } from './asciidoc.ts';
import { diagramAt, diagramLinter } from './diagramEditor.ts';

const DIAGRAM_LANGS = ['timeline', 'timing', 'register', 'regmap', 'memory', 'block', 'state', 'logic'] as const;
import { TIMELINE_SPEC, insertTimeline, isTimelineInfo, timelineCompletion, timelineLanguage, timelineSnippetCompletion } from './timelineEditor.ts';
import { TIMING_SPEC, insertTiming, isTimingInfo, timingCompletion, timingLanguage, timingSnippetCompletion } from './timingEditor.ts';
import { LOGIC_SPEC, insertLogic, isLogicInfo, logicCompletion, logicLanguage, logicSnippetCompletion } from './logicEditor.ts';
import { BLOCK_SPEC, STATE_SPEC, blockCompletion, blockSnippetCompletion, graphLanguage, insertBlock, insertState, isBlockInfo, isStateInfo, stateCompletion, stateSnippetCompletion } from './graphEditor.ts';
import { MEMORY_SPEC, insertMemory, isMemoryInfo, memoryCompletion, memoryLanguage, memorySnippetCompletion } from './memoryEditor.ts';
import { REGMAP_SPEC, insertRegmap, isRegmapInfo, regmapCompletion, regmapLanguage, regmapSnippetCompletion } from './regmapEditor.ts';
import { REGISTER_SPEC, insertRegister, isRegisterInfo, registerCompletion, registerLanguage, registerSnippetCompletion } from './registerEditor.ts';
import { tags as t } from '@lezer/highlight';

export interface EditorHandle {
  text(): string;
  /** Replaces everything, keeping the scroll position. Does not count as an edit by the person. */
  replace(text: string): void;
  insert(text: string): void;
  /** Puts a timeline template below the cursor, with its fields ready to fill in. */
  insertTimeline(): void;
  /** The same for a timing diagram. */
  insertTiming(): void;
  /** The same for a register diagram. */
  insertRegister(): void;
  /** The same for a register map: a table of registers, each with its fields. */
  insertRegmap(): void;
  /** The same for a memory map: the regions of an address space. */
  insertMemory(): void;
  /** The same for a block diagram, and for a state machine: boxes joined by arrows. */
  insertBlock(): void;
  insertState(): void;
  /** The same for a logic diagram: gates, registers and wires. */
  insertLogic(): void;
  view(): EditorView;
}

interface Props {
  ref?: Ref<EditorHandle>;
  initial: string;
  kind: 'markdown' | 'asciidoc';
  onChange: (text: string) => void;
  /** The diagram block the cursor is in, with its text, or null. Called when the cursor moves or the text changes. */
  onCursorBlock?: (block: { lang: string; source: string } | null) => void;
  onSave: () => void;
  /** Vim keys: movement, search, replace, undo and delete as in vim. `:w` saves and `:q` closes the editor. */
  vim?: boolean;
  onClose?: () => void;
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
  // Completion and error popups, in the same colours as the rest of the app.
  '.cm-tooltip': { backgroundColor: 'var(--t-surface-2)', color: 'var(--t-text)', border: '1px solid var(--t-border)', borderRadius: '8px', overflow: 'hidden', boxShadow: '0 6px 24px rgba(0,0,0,.28)' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--t-font-mono)', fontSize: '13px', maxHeight: '16em' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '3px 10px', lineHeight: '1.5' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--t-accent)', color: 'var(--t-bg)' },
  '.cm-completionDetail': { marginLeft: '1em', fontStyle: 'normal', opacity: 0.7, fontFamily: 'var(--t-font-body)', fontSize: '12px' },
  '.cm-completionMatchedText': { textDecoration: 'none', fontWeight: '700' },
  '.cm-completionIcon': { display: 'none' },
  '.cm-tooltip.cm-completionInfo': { fontFamily: 'var(--t-font-body)', fontSize: '12.5px', lineHeight: '1.45', padding: '6px 10px', maxWidth: '24em', whiteSpace: 'normal' },
  '.cm-diagnostic': { padding: '4px 10px', fontFamily: 'var(--t-font-body)', fontSize: '12.5px', borderLeft: '3px solid var(--t-danger)' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--t-danger)' },
  // A wavy underline from CSS, not the default picture, so the page needs no image source for it.
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--t-danger)', textUnderlineOffset: '3px' },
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
  // Timeline, timing and register blocks: keys, dates and lengths, symbols and units, wave entries, text, brackets.
  { tag: t.propertyName, color: 'var(--t-info)' },
  { tag: t.number, color: 'var(--t-warning)' },
  { tag: t.atom, color: 'var(--t-success)' },
  { tag: t.string, color: 'var(--t-text)' },
  { tag: [t.bracket, t.punctuation, t.operator], color: 'var(--t-text-muted)' },
]);

/** What `:w` and `:q` call: the editor that is open now. Ex commands are defined once, for all editors. */
const vimHandlers: { save: () => void; close: () => void } = { save: () => undefined, close: () => undefined };
Vim.defineEx('write', 'w', () => vimHandlers.save());
Vim.defineEx('quit', 'q', () => vimHandlers.close());
Vim.defineEx('wquit', 'wq', () => { vimHandlers.save(); vimHandlers.close(); });

const imageFiles = (data: DataTransfer | null) =>
  [...(data?.files ?? [])].filter(f => f.type.startsWith('image/'));

export function Editor({ ref, initial, kind, onChange, onCursorBlock, onSave, onImage, onScroll, vim: vimOn = false, onClose }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // The callbacks change on every render; the editor reads the latest through this.
  const latest = useRef({ onChange, onCursorBlock, onSave, onImage, onScroll, onClose });
  latest.current = { onChange, onCursorBlock, onSave, onImage, onScroll, onClose };
  vimHandlers.save = () => latest.current.onSave();
  vimHandlers.close = () => latest.current.onClose?.();
  const vimSlot = useRef(new Compartment());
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
      vimSlot.current.of(vimOn ? vim() : []),            // first, so its keys win over the rest
      lineNumbers(), history(), drawSelection(), highlightActiveLine(), indentOnInput(),
      EditorView.lineWrapping, theme, syntaxHighlighting(highlight),
      keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { latest.current.onSave(); return true; } }, indentWithTab, ...defaultKeymap, ...historyKeymap]),
      EditorView.updateListener.of(u => {
        if (u.docChanged && !silent.current) latest.current.onChange(u.state.doc.toString());
        if ((u.docChanged || u.selectionSet) && latest.current.onCursorBlock) latest.current.onCursorBlock(diagramAt(u.state.doc, u.state.selection.main.head, kind, DIAGRAM_LANGS));
      }),
      EditorView.domEventHandlers({
        paste(e, v) { const files = imageFiles(e.clipboardData); if (!files.length) return false; e.preventDefault(); insertImages(files, v); return true; },
        drop(e, v) { const files = imageFiles(e.dataTransfer); if (!files.length) return false; e.preventDefault(); insertImages(files, v); return true; },
      }),
      EditorView.contentAttributes.of({ 'aria-label': 'Document source', spellcheck: 'true' }),
    ];
    // Typing in a timeline, timing or register block gets completion and a live check; "timeline", "timing" or "regis" at the start of a line offers a whole block.
    extensions.push(
      autocompletion({ override: [timelineCompletion(kind), timingCompletion(kind), registerCompletion(kind), regmapCompletion(kind), memoryCompletion(kind), blockCompletion(kind), stateCompletion(kind), logicCompletion(kind), timelineSnippetCompletion(kind), timingSnippetCompletion(kind), registerSnippetCompletion(kind), regmapSnippetCompletion(kind), memorySnippetCompletion(kind), blockSnippetCompletion(kind), stateSnippetCompletion(kind), logicSnippetCompletion(kind)], icons: false }),
      diagramLinter(kind, [TIMELINE_SPEC, TIMING_SPEC, REGISTER_SPEC, REGMAP_SPEC, MEMORY_SPEC, BLOCK_SPEC, STATE_SPEC, LOGIC_SPEC]),
    );
    extensions.push(kind === 'markdown'
      ? markdown({ codeLanguages: info => (isTimelineInfo(info) ? timelineLanguage : isTimingInfo(info) ? timingLanguage : isRegisterInfo(info) ? registerLanguage : isRegmapInfo(info) ? regmapLanguage : isMemoryInfo(info) ? memoryLanguage : isBlockInfo(info) || isStateInfo(info) ? graphLanguage : isLogicInfo(info) ? logicLanguage : null) })
      : asciidoc);
    const v = new EditorView({ parent: host.current!, state: EditorState.create({ doc: initial, extensions }) });
    view.current = v;
    const scrolled = () => latest.current.onScroll();
    v.scrollDOM.addEventListener('scroll', scrolled, { passive: true });
    return () => { v.scrollDOM.removeEventListener('scroll', scrolled); v.destroy(); view.current = null; };
    // The editor is created once per document; `initial` is only its starting text.
  }, [kind]);

  // Turning vim keys on or off changes the open editor, not the document.
  useEffect(() => { view.current?.dispatch({ effects: vimSlot.current.reconfigure(vimOn ? vim() : []) }); }, [vimOn]);

  useImperativeHandle(ref, () => ({
    text: () => view.current!.state.doc.toString(),
    replace(text) {
      const v = view.current!;
      silent.current = true;
      try { v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text }, selection: { anchor: Math.min(v.state.selection.main.anchor, text.length) } }); }
      finally { silent.current = false; }
    },
    insert(text) { const v = view.current!; v.dispatch(v.state.replaceSelection(text), { scrollIntoView: true }); },
    insertTimeline() { insertTimeline(view.current!, kind); },
    insertTiming() { insertTiming(view.current!, kind); },
    insertRegister() { insertRegister(view.current!, kind); },
    insertRegmap() { insertRegmap(view.current!, kind); },
    insertMemory() { insertMemory(view.current!, kind); },
    insertBlock() { insertBlock(view.current!, kind); },
    insertState() { insertState(view.current!, kind); },
    insertLogic() { insertLogic(view.current!, kind); },
    view: () => view.current!,
  }), [kind]);

  return <div className="editor" ref={host} />;
}
