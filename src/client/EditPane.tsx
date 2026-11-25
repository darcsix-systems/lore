import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { markdownTarget } from '../shared/imageFolder.ts';
import type { DocResponse, RenderedDoc } from '../shared/api.ts';
import { ConflictError, api, saveSource, uploadImage } from './api.ts';
import { DiagramPopover, type DiagramText } from './DiagramPopover.tsx';
import { DocView } from './DocView.tsx';
import { Editor, type EditorHandle } from './Editor.tsx';
import { lineForPreviewTop, previewTopForLine, scrollRatio } from './scrollSync.ts';

export interface EditPaneHandle {
  /** Saves if there is anything unsaved. Resolves true when nothing unsaved remains. */
  save(): Promise<boolean>;
  isDirty(): boolean;
}

interface Props {
  ref?: Ref<EditPaneHandle>;
  repo: string;
  path: string;
  kind: 'markdown' | 'asciidoc';
  /** Version of the file on disk as last reported by the change stream. */
  diskHash: string | null | undefined;
  customCss: string;
  themeKey: string;
  onDirty: (dirty: boolean) => void;
  onSaved: () => void;
  onClose: () => void;
  onNavigate: (url: string) => void;
  onError: (e: unknown) => void;
}

interface Conflict { source: string; hash: string }

export function EditPane({ ref, repo, path, kind, diskHash, customCss, themeKey, onDirty, onSaved, onClose, onNavigate, onError }: Props) {
  const editor = useRef<EditorHandle>(null);
  const pane = useRef<HTMLDivElement>(null);
  const [initial, setInitial] = useState<string | null>(null);
  const [text, setText] = useState('');
  const saved = useRef('');                       // the text as last loaded or saved
  const base = useRef('');                        // hash of the version my edits started from
  const known = useRef(new Set<string>());        // disk versions I loaded, saved or chose to override
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [external, setExternal] = useState<string | null>(null);     // a disk version that appeared while I had edits
  const [note, setNote] = useState<string | null>(null);
  const [preview, setPreview] = useState<RenderedDoc | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [images, setImages] = useState<{ folder: string; default: string } | null>(null);     // where pasted images go
  const [imagesDraft, setImagesDraft] = useState('');
  const [show, setShow] = useState<'edit' | 'preview'>('edit');       // which half shows on a narrow screen
  const driver = useRef<'editor' | 'preview'>('editor');
  // The diagram the cursor is in, drawn alone as it is typed. Can be turned off; the choice is kept in this browser.
  const [cursorBlock, setCursorBlock] = useState<DiagramText | null>(null);
  // Vim keys are a personal choice, kept in this browser like the popover's.
  const [vimOn, setVimOn] = useState(() => { try { return localStorage.getItem('lore.vimKeys') === 'on'; } catch { return false; } });
  const chooseVim = (on: boolean) => { setVimOn(on); try { localStorage.setItem('lore.vimKeys', on ? 'on' : 'off'); } catch { /* not saved */ } };
  const [popoverOn, setPopoverOn] = useState(() => { try { return localStorage.getItem('lore.diagramPopover') !== 'off'; } catch { return true; } });
  const choosePopover = (on: boolean) => { setPopoverOn(on); try { localStorage.setItem('lore.diagramPopover', on ? 'on' : 'off'); } catch { /* not saved */ } };
  const sameBlock = useCallback((b: DiagramText | null) => setCursorBlock(prev => (prev === b || (prev && b && prev.lang === b.lang && prev.source === b.source) ? prev : b)), []);

  const adopt = useCallback((source: string, hash: string) => {
    saved.current = source; base.current = hash; known.current.add(hash);
    setText(source); setDirty(false); onDirty(false);
    editor.current?.replace(source);
  }, [onDirty]);

  // Load the file when the pane opens or the document changes.
  useEffect(() => {
    let stale = false;
    setInitial(null); setConflict(null); setExternal(null); setNote(null); setPreview(null);
    known.current = new Set();
    api.source(repo, path).then(s => {
      if (stale) return;
      saved.current = s.source; base.current = s.hash; known.current.add(s.hash);
      setText(s.source); setInitial(s.source); setDirty(false); onDirty(false);
    }).catch(e => { if (!stale) onError(e); });
    return () => { stale = true; };
    // Runs when the document changes. The callbacks are only called here, so they are not triggers.
  }, [repo, path]);

  useEffect(() => { api.imageFolder().then(s => { setImages(s); setImagesDraft(s.folder); }).catch(() => undefined); }, []);
  const saveImages = async () => {
    if (!images || imagesDraft.trim() === images.folder) return;
    try { const s = await api.setImageFolder(imagesDraft.trim() || null); setImages(s); setImagesDraft(s.folder); setNote(`Pasted images will go in ${s.folder}`); }
    catch (e) { onError(e); setImagesDraft(images.folder); }
  };

  const change = useCallback((value: string) => {
    setText(value);
    const d = value !== saved.current;
    setDirty(d); onDirty(d);
  }, [onDirty]);

  // Live preview: the same pipeline as viewing, about 150 ms after typing stops.
  useEffect(() => {
    if (initial === null) return;
    let stale = false;
    const timer = setTimeout(() => {
      api.preview(repo, path, text).then((d: DocResponse) => {
        if (stale || d.kind === 'html') return;
        setPreview(d); setPreviewError(null);
      }).catch(e => { if (!stale) setPreviewError((e as Error).message); });
    }, preview ? 150 : 0);
    return () => { stale = true; clearTimeout(timer); };
    // Runs when the text or document changes. `preview` is read only to skip the delay for the first render.
  }, [text, initial, repo, path]);

  const doSave = useCallback(async (overwrite = false): Promise<boolean> => {
    if (!overwrite && text === saved.current) return true;
    setSaving(true); setNote(null);
    try {
      const value = editor.current?.text() ?? text;
      const r = await saveSource(repo, path, value, base.current, overwrite);
      saved.current = value; base.current = r.hash; known.current.add(r.hash);
      setConflict(null); setExternal(null);
      const d = (editor.current?.text() ?? value) !== value;      // typed while the save was in flight
      setDirty(d); onDirty(d);
      setNote('Saved'); onSaved();
      return !d;
    } catch (e) {
      if (e instanceof ConflictError) setConflict(e.current);
      else onError(e);
      return false;
    } finally { setSaving(false); }
  }, [text, repo, path, onDirty, onSaved, onError]);

  useImperativeHandle(ref, () => ({ save: () => doSave(), isDirty: () => (editor.current?.text() ?? text) !== saved.current }), [doSave, text]);

  // A different version appeared on disk (another editor, a branch switch).
  useEffect(() => {
    if (initial === null || !diskHash || known.current.has(diskHash)) return;
    if (!dirty) {
      void api.source(repo, path).then(s => { adopt(s.source, s.hash); setNote('Reloaded: the file changed on disk'); }).catch(onError);
    } else setExternal(diskHash);
    // Runs only when the disk version changes. `dirty` and the rest are read at that moment, not triggers.
  }, [diskHash]);

  const takeTheirs = async () => {
    try { const s = conflict ?? await api.source(repo, path); adopt(s.source, s.hash); setConflict(null); setExternal(null); setNote('Loaded the version from disk'); }
    catch (e) { onError(e); }
  };
  const keepMine = () => {
    // Acknowledge the disk version, so the next save replaces it deliberately.
    if (conflict) { base.current = conflict.hash; known.current.add(conflict.hash); setConflict(null); void doSave(true); }
    else if (external) { base.current = external; known.current.add(external); setExternal(null); setNote('Your version will replace the file when you save'); }
  };

  const image = useCallback(async (file: File): Promise<string | null> => {
    try {
      const name = file.name && file.name !== 'image.png' ? file.name : `pasted-${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
      const r = await uploadImage(repo, path, file, name);
      setNote(`Saved image ${r.path}`);
      onSaved();
      return kind === 'markdown' ? `![](${markdownTarget(r.relative)})` : `image::${r.relative}[]`;
    } catch (e) { onError(e); return null; }
  }, [repo, path, kind, onSaved, onError]);

  // ---- Scroll sync ----
  const lines = () => Math.max(1, editor.current?.view().state.doc.lines ?? 1);
  const previewRoot = () => pane.current?.querySelector<HTMLElement>('.preview-pane .doc-host')?.shadowRoot ?? null;
  const previewEl = () => pane.current?.querySelector<HTMLElement>('.preview-pane') ?? null;
  const syncing = useRef(0);
  const guard = (fn: () => void) => { syncing.current = performance.now(); fn(); };
  const fromEditor = () => {
    if (driver.current !== 'editor' || performance.now() - syncing.current < 60) return;
    const v = editor.current?.view(), p = previewEl();
    if (!v || !p) return;
    const block = v.lineBlockAtHeight(v.scrollDOM.scrollTop + 1);
    const line = v.state.doc.lineAt(block.from).number + (v.scrollDOM.scrollTop - block.top) / Math.max(1, block.height);
    guard(() => { p.scrollTop = previewTopForLine(previewRoot(), p, line, lines(), scrollRatio(v.scrollDOM)); });
  };
  const fromPreview = () => {
    if (driver.current !== 'preview' || performance.now() - syncing.current < 60) return;
    const v = editor.current?.view(), p = previewEl();
    if (!v || !p) return;
    const line = lineForPreviewTop(previewRoot(), p, lines(), scrollRatio(p));
    const whole = Math.min(v.state.doc.lines, Math.max(1, Math.floor(line)));
    const block = v.lineBlockAt(v.state.doc.line(whole).from);
    guard(() => { v.scrollDOM.scrollTop = block.top + (line - whole) * block.height; });
  };

  if (initial === null) return <div className="edit-pane"><p className="empty pad">Loading the source…</p></div>;
  const kindLabel = kind === 'markdown' ? 'Markdown' : 'AsciiDoc';
  return (
    <div className={`edit-pane show-${show}`} ref={pane} data-testid="edit-pane">
      <div className="edit-bar">
        <div className="seg" role="group" aria-label="Which half to show">
          <button className={show === 'edit' ? 'on' : ''} onClick={() => setShow('edit')}>Edit</button>
          <button className={show === 'preview' ? 'on' : ''} onClick={() => setShow('preview')}>Preview</button>
        </div>
        <span className="edit-kind">{kindLabel}</span>
        <span className={`chip ${dirty ? 'dirty' : 'clean'}`} data-testid="edit-state">{saving ? 'Saving…' : dirty ? 'Unsaved changes' : note ?? 'No changes'}</span>
        <span className="grow" />
        <button className="chip button" onClick={() => editor.current?.insertTimeline()} title="Insert a timeline diagram: bars with stages, milestones and margins of error. Tab moves between the fields.">Timeline</button>
        <button className="chip button" onClick={() => editor.current?.insertTiming()} title="Insert a timing diagram: clocks, signals and buses over time, with arrows between them. Tab moves between the fields.">Timing</button>
        <button className="chip button" onClick={() => editor.current?.insertRegister()} title="Insert a register diagram: the fields of a register with bit numbers and notes. Tab moves between the fields.">Register</button>
        <button className="chip button" onClick={() => editor.current?.insertRegmap()} title="Insert a register map: a table of registers with an address, reset value and fields, and a diagram of each register that has fields.">Reg map</button>
        <button className="chip button" onClick={() => editor.current?.insertMemory()} title="Insert a memory map: the regions of an address space, with their addresses and sizes.">Memory</button>
        <button className="chip button" onClick={() => editor.current?.insertBlock()} title="Insert a block diagram: boxes joined by arrows, laid out for you. Tab moves between the fields.">Block</button>
        <button className="chip button" onClick={() => editor.current?.insertState()} title="Insert a state machine: states and the transitions between them, laid out for you. Tab moves between the fields.">State</button>
        <button className="chip button" onClick={() => editor.current?.insertLogic()} title="Insert a logic diagram: gates, multiplexers, registers, memories and wires between them, laid out for you. Tab moves between the fields.">Logic</button>
        {images && (
          <label className="images-field" title="Where pasted images are saved. A plain name is relative to this document's folder; start with / to count from the repo root, as in /assets/images. Leave empty for the default.">
            Images
            <input value={imagesDraft} placeholder={images.default} spellCheck={false} aria-label="Folder for pasted images"
              onChange={e => setImagesDraft(e.target.value)} onBlur={() => void saveImages()} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void saveImages(); } }} />
          </label>
        )}
        <button className={`chip button${vimOn ? ' on' : ''}`} aria-pressed={vimOn} onClick={() => chooseVim(!vimOn)} title="Vim keys in the editor: h j k l and w b to move, / to search, u to undo, dd to delete a line, :s to replace, :w to save, :q to close. Esc leaves insert mode.">Vim keys</button>
        <button className={`chip button${popoverOn ? ' on' : ''}`} aria-pressed={popoverOn} onClick={() => choosePopover(!popoverOn)} title="Show the diagram the cursor is in, drawn alone as you type">Diagram preview</button>
        <button className="chip button" onClick={() => void doSave()} disabled={saving || !dirty} title="Save (Ctrl+S)">Save</button>
        <button className="chip button" onClick={onClose} title="Close the editor">Done</button>
      </div>
      {conflict && (
        <div className="notice error" role="alert" data-testid="conflict">
          <strong>This file changed on disk since you opened it.</strong> Saving now would replace those changes.
          <div className="actions">
            <button className="chip button" onClick={keepMine}>Keep mine and save</button>
            <button className="chip button" onClick={() => void takeTheirs()}>Use the disk version (discard my edits)</button>
            <button className="chip button" onClick={() => setConflict(null)}>Keep editing</button>
          </div>
        </div>
      )}
      {external && !conflict && (
        <div className="notice warn" role="alert" data-testid="external">
          <strong>The file changed on disk</strong> while you have unsaved edits.
          <div className="actions">
            <button className="chip button" onClick={keepMine}>Keep mine</button>
            <button className="chip button" onClick={() => void takeTheirs()}>Use the disk version (discard my edits)</button>
          </div>
        </div>
      )}
      {diskHash === null && <div className="notice warn" role="alert">The file is no longer on disk. Saving will not recreate it.</div>}
      <div className="edit-split">
        <div className="edit-left" onWheel={() => { driver.current = 'editor'; }} onPointerDown={() => { driver.current = 'editor'; }} onKeyDown={() => { driver.current = 'editor'; }}>
          <Editor ref={editor} initial={initial} kind={kind} onChange={change} onCursorBlock={sameBlock} vim={vimOn} onClose={onClose} onSave={() => void doSave()} onImage={image} onScroll={fromEditor} />
        </div>
        {popoverOn && cursorBlock && <DiagramPopover block={cursorBlock} customCss={customCss} themeKey={themeKey} onClose={() => choosePopover(false)} />}
        <div className="preview-pane" onWheel={() => { driver.current = 'preview'; }} onPointerDown={() => { driver.current = 'preview'; }} onTouchStart={() => { driver.current = 'preview'; }} onScroll={fromPreview}>
          {previewError && <div className="notice error" role="alert">{previewError}</div>}
          {preview && (
            <div className="page live">
              <DocView doc={preview} hash="" live onNavigate={onNavigate} onAnchor={() => undefined} onActiveHeading={() => undefined} customCss={customCss} themeKey={themeKey} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
