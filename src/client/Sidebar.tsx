import { useMemo } from 'react';
import type { TreeNode } from '../shared/api.ts';
import { treeFiles } from '../shared/tree.ts';
import { viewUrl } from './api.ts';
import { FileIcon, FolderIcon, PlusIcon, SearchIcon } from './icons.tsx';

interface Props {
  repo: string;
  tree: TreeNode[];
  current?: string;
  open: Set<string>;
  filter: string;
  onFilter: (v: string) => void;
  onToggle: (path: string) => void;
  onNavigate: (url: string) => void;
  onNew: () => void;
}

export function Sidebar({ repo, tree, current, open, filter, onFilter, onToggle, onNavigate, onNew }: Props) {
  const matches = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? treeFiles(tree).filter(f => f.path.toLowerCase().includes(q)) : null;
  }, [tree, filter]);

  const link = (n: TreeNode, label: string, depth: number) => {
    const url = viewUrl(repo, n.path);
    return (
      <a key={n.path} href={url} className={`node file${n.path === current ? ' current' : ''}`} style={{ paddingLeft: 10 + depth * 14 }}
         title={n.path} aria-current={n.path === current ? 'page' : undefined}
         onClick={e => { if (e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey) { e.preventDefault(); onNavigate(url); } }}>
        <FileIcon /><span className="label">{label}</span>
      </a>
    );
  };
  const render = (nodes: TreeNode[], depth: number): React.ReactNode =>
    nodes.map(n => n.type === 'dir' ? (
      <div key={n.path}>
        <button className="node dir" style={{ paddingLeft: 10 + depth * 14 }} aria-expanded={open.has(n.path)} onClick={() => onToggle(n.path)}>
          <FolderIcon open={open.has(n.path)} /><span className="label">{n.name}</span>
        </button>
        {open.has(n.path) && render(n.children ?? [], depth + 1)}
      </div>
    ) : link(n, n.name, depth));

  return (
    <>
      <div className="filter-row">
      <div className="filter">
        <SearchIcon />
        <input type="search" placeholder="Filter files" value={filter} onChange={e => onFilter(e.target.value)} aria-label="Filter files" />
      </div>
        <button className="icon new-doc" onClick={onNew} aria-label="New document" title="New document"><PlusIcon /></button>
      </div>
      <nav className="tree" aria-label="Documents">
        {matches
          ? (matches.length ? matches.map(f => link(f, f.path, 0)) : <p className="empty">No files match.</p>)
          : (tree.length ? render(tree, 0) : <p className="empty">No documents found in this repository.</p>)}
      </nav>
    </>
  );
}
