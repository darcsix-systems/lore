import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ThemeState } from '../shared/api.ts';
import { GROUPS, ID_RE, TOKENS, contrastReport, validateCustomCss, validateThemeDef, validateTokenValue, type ResolvedTheme, type ThemeDef, type TokenSpec } from '../shared/theme.ts';
import { api } from './api.ts';

export interface Preview { tokens: Record<string, string>; customCss: string }

interface Props {
  state: ThemeState;
  onState: (s: ThemeState) => void;
  onPreview: (p: Preview | null) => void;
  onClose: () => void;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'theme';
const hex6 = (v: string) => (/^#[0-9a-fA-F]{6}$/.test(v) ? v : null);
const TEAM = '__team__';

function TokenField({ spec, value, base, onChange }: { spec: TokenSpec; value: string; base: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const error = validateTokenValue(spec, text);
  const isColor = spec.type === 'color' || spec.type === 'alpha-color';
  const commit = (v: string) => { setText(v); if (!validateTokenValue(spec, v)) onChange(v.trim()); };
  return (
    <div className={`field${value !== base ? ' changed' : ''}`}>
      <label htmlFor={`tok-${spec.key}`} title={spec.hint}>{spec.label}</label>
      {isColor && (
        <span className="swatch" style={{ background: value }}>
          {spec.type === 'color' && hex6(value) && <input type="color" aria-label={`${spec.label} colour picker`} value={hex6(value)!} onChange={e => commit(e.target.value)} />}
        </span>
      )}
      <input id={`tok-${spec.key}`} type="text" spellCheck={false} value={text} aria-invalid={!!error} onChange={e => commit(e.target.value)} />
      {value !== base && <button className="reset" title="Back to the saved value" onClick={() => commit(base)}>↺</button>}
      {error && <small className="error">{error}</small>}
    </div>
  );
}

export function ThemePanel({ state, onState, onPreview, onClose }: Props) {
  const current = state.current;
  const summary = state.themes.find(t => t.id === current.id);
  const editable = summary?.source === 'user';
  const [detail, setDetail] = useState<{ def: ThemeDef; resolved: ResolvedTheme } | null>(null);
  const [tokens, setTokens] = useState<Record<string, string>>({});     // full values being edited
  const [name, setName] = useState('');
  const [css, setCss] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [newName, setNewName] = useState('');
  const file = useRef<HTMLInputElement>(null);

  // Load the chosen theme into the editor.
  useEffect(() => {
    let stale = false;
    api.themeDetail(current.id).then(d => {
      if (stale) return;
      setDetail(d); setTokens(d.resolved.tokens); setName(d.def.name); setCss(d.def.customCss ?? ''); onPreview(null);
    }).catch(e => !stale && setMessage({ kind: 'error', text: (e as Error).message }));
    return () => { stale = true; };
    // Runs when the chosen theme or its resolved tokens change. `onPreview` is only called here, so it is not a trigger.
  }, [current.id, state.current.tokens]);

  const saved = detail?.resolved.tokens ?? {};
  const cssError = validateCustomCss(css);
  const dirty = !!detail && editable && (name !== detail.def.name || css !== (detail.def.customCss ?? '') || TOKENS.some(t => tokens[t.key] !== saved[t.key]));

  const preview = useCallback((next: Record<string, string>, nextCss: string) => onPreview({ tokens: next, customCss: validateCustomCss(nextCss) ? (detail?.def.customCss ?? '') : nextCss }), [onPreview, detail]);
  const edit = (key: string, value: string) => { const next = { ...tokens, [key]: value }; setTokens(next); preview(next, css); };
  const editCss = (value: string) => { setCss(value); preview(tokens, value); };

  const report = useMemo(() => contrastReport(tokens), [tokens]);
  const weak = report.filter(r => r.ratio < 4.5);

  const run = async (fn: () => Promise<ThemeState | void>, ok?: string) => {
    setBusy(true); setMessage(null);
    try { const s = await fn(); if (s) onState(s); if (ok) setMessage({ kind: 'ok', text: ok }); }
    catch (e) { setMessage({ kind: 'error', text: (e as Error).message }); }
    finally { setBusy(false); }
  };

  const choose = (value: string) => run(() => api.selectTheme(value === TEAM ? null : value));

  const uniqueId = (base: string) => {
    let id = ID_RE.test(base) ? base : slug(base), n = 2;
    const taken = (x: string) => state.themes.some(t => t.id === x);
    const root = id;
    while (taken(id)) id = `${root.slice(0, 36)}-${n++}`;
    return id;
  };

  const customise = () => run(async () => {
    const title = newName.trim() || `My ${current.name}`;
    const def: ThemeDef = { id: uniqueId(slug(title)), name: title, mode: current.mode, extends: current.id, tokens: {} };
    await api.saveTheme(def);
    setNewName('');
    return api.selectTheme(def.id);
  }, 'Created. Your changes are saved to your own settings, not to the docs repository.');

  const save = () => run(async () => {
    if (!detail) return;
    const changed: Record<string, string> = { ...detail.def.tokens };
    for (const t of TOKENS) if (tokens[t.key] !== saved[t.key]) changed[t.key] = tokens[t.key]!;
    const def: ThemeDef = { ...detail.def, name: name.trim() || detail.def.name, tokens: changed };
    if (css.trim()) def.customCss = css; else delete def.customCss;
    return api.saveTheme(def);
  }, 'Saved.');

  const duplicate = () => run(async () => {
    const def: ThemeDef = { id: uniqueId(slug(`${current.name} copy`)), name: `${current.name} copy`, mode: current.mode, tokens: { ...tokens }, ...(css.trim() ? { customCss: css } : {}) };
    await api.saveTheme(def);
    return api.selectTheme(def.id);
  }, 'Duplicated.');

  const remove = () => {
    if (!window.confirm(`Delete "${current.name}"? This removes it from your settings.`)) return;
    void run(() => api.deleteTheme(current.id));
  };

  const exportTheme = () => {
    const flat: ThemeDef = { id: current.id, name: current.name, mode: current.mode, tokens: tokens, ...(css.trim() ? { customCss: css } : {}) };
    const a = document.createElement('a');
    a.href = `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(flat, null, 2) + '\n')}`;
    a.download = `${current.id}.json`;
    a.click();
  };

  const importFile = async (f: File) => {
    await run(async () => {
      if (f.size > 100_000) throw new Error('That file is too large to be a theme.');
      let raw: unknown;
      try { raw = JSON.parse(await f.text()); } catch { throw new Error('That file is not valid JSON.'); }
      const parsed = validateThemeDef(raw);
      if (!parsed.ok) throw new Error(`Not a valid theme: ${parsed.errors.slice(0, 3).join('; ')}`);
      const theme = parsed.theme;
      const existing = state.themes.find(t => t.id === theme.id);
      if (existing?.source === 'user' && !window.confirm(`You already have a theme called "${existing.name}". Replace it?`)) return;
      if (existing?.source === 'built-in') theme.id = uniqueId(`${theme.id}-imported`);
      if (theme.extends && !state.themes.some(t => t.id === theme.extends)) throw new Error(`This theme builds on "${theme.extends}", which you don't have.`);
      await api.saveTheme(theme);
      return api.selectTheme(theme.id);
    }, 'Imported.');
  };

  const close = () => { if (dirty && !window.confirm('Discard your unsaved theme changes?')) return; onPreview(null); onClose(); };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  });

  const mine = state.themes.filter(t => t.source === 'user');
  const builtin = state.themes.filter(t => t.source === 'built-in');
  const selectValue = state.source === 'team' || state.source === 'built-in' ? TEAM : current.id;
  const teamName = state.themes.find(t => t.id === state.teamDefault)?.name;

  return (
    <aside className="theme-panel" role="dialog" aria-label="Theme settings">
      <header>
        <h2>Theme</h2>
        <button className="icon" onClick={close} aria-label="Close theme settings">✕</button>
      </header>
      <div className="panel-body">
        <p className="hint">Themes change how Markdown and AsciiDoc look on screen. PDF exports always use the official style.</p>

        <label className="stack">Theme
          <select value={selectValue} onChange={e => void choose(e.target.value)} disabled={busy}>
            {teamName && <option value={TEAM}>Team default ({teamName})</option>}
            <optgroup label="Built in">{builtin.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>
            {mine.length > 0 && <optgroup label="Mine">{mine.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</optgroup>}
          </select>
        </label>
        {state.source === 'session' && <p className="note">This run uses <code>--theme {state.session}</code> until you choose a theme here.</p>}
        {state.problems.map((p, i) => <p key={i} className="note warn">{p}</p>)}
        {message && <p className={`note ${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</p>}

        {!editable && (
          <div className="box">
            <p>{current.name} is built in, so it can't be edited. Make your own copy to change colours and fonts.</p>
            <div className="row">
              <input type="text" placeholder={`My ${current.name}`} value={newName} maxLength={60} aria-label="Name for your theme" onChange={e => setNewName(e.target.value)} />
              <button className="primary" onClick={() => void customise()} disabled={busy}>Customise</button>
            </div>
          </div>
        )}

        <div className="row actions">
          <button onClick={duplicate} disabled={busy}>Duplicate</button>
          <button onClick={exportTheme}>Export</button>
          <button onClick={() => file.current?.click()} disabled={busy}>Import…</button>
          {editable && <button className="danger" onClick={remove} disabled={busy}>Delete</button>}
          <input ref={file} type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f); }} />
        </div>

        <details className="contrast" open={weak.length > 0}>
          <summary>
            Contrast {weak.length === 0 ? <span className="pass">all {report.length} pairs readable</span> : <span className="fail">{weak.length} of {report.length} below 4.5:1</span>}
          </summary>
          <ul>
            {(weak.length ? weak : report).map(r => (
              <li key={r.label}>
                <span className="sample" style={{ color: tokens[r.fg], background: tokens[r.bg], outline: `1px solid ${tokens.border}` }}>Aa</span>
                <span className="what">{r.label}</span>
                <span className={`ratio ${r.level}`}>{r.ratio.toFixed(1)}:1</span>
              </li>))}
          </ul>
        </details>

        {editable && detail && (
          <div className="editor">
            <label className="stack">Name
              <input type="text" value={name} maxLength={60} onChange={e => setName(e.target.value)} />
            </label>
            {GROUPS.map(group => (
              <details key={group} open={group === 'Surfaces'}>
                <summary>{group}</summary>
                {TOKENS.filter(t => t.group === group).map(spec => (
                  <TokenField key={spec.key} spec={spec} value={tokens[spec.key] ?? ''} base={saved[spec.key] ?? ''} onChange={v => edit(spec.key, v)} />
                ))}
              </details>
            ))}
            <details>
              <summary>Custom CSS</summary>
              <p className="hint">Extra CSS for document content only. Remote resources are blocked.</p>
              <textarea value={css} spellCheck={false} rows={7} aria-invalid={!!cssError} onChange={e => editCss(e.target.value)} placeholder={'h1 { letter-spacing: 0.01em; }'} />
              {cssError && <small className="error">{cssError}</small>}
            </details>
          </div>
        )}
      </div>
      {editable && (
        <footer>
          <span className="status">{dirty ? 'Unsaved changes' : 'Saved'}</span>
          <button onClick={() => { if (detail) { setTokens(detail.resolved.tokens); setName(detail.def.name); setCss(detail.def.customCss ?? ''); onPreview(null); } }} disabled={!dirty || busy}>Revert</button>
          <button className="primary" onClick={() => void save()} disabled={!dirty || busy || !!cssError || TOKENS.some(t => validateTokenValue(t, tokens[t.key]))}>Save</button>
        </footer>
      )}
    </aside>
  );
}
