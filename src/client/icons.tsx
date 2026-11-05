const p = { width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
export const BranchIcon = () => <svg {...p}><circle cx="4" cy="3.5" r="1.6" /><circle cx="4" cy="12.5" r="1.6" /><circle cx="12" cy="5.5" r="1.6" /><path d="M4 5.1v5.8M12 7.1c0 2.4-3 2.2-7 4" /></svg>;
export const TagIcon = () => <svg {...p}><path d="M2 8.4V2.8h5.6L14 9.2 9.2 14 2 8.4z" /><circle cx="5.2" cy="5.6" r="0.9" /></svg>;
export const RefreshIcon = () => <svg {...p}><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" /></svg>;
export const FolderIcon = ({ open }: { open: boolean }) => <svg {...p}>{open ? <path d="M1.8 12.5V4h4l1.3 1.6h6.6v1.4M1.8 12.5l1.8-5h11.2l-1.8 5H1.8z" /> : <path d="M1.8 12.5V3.6h4l1.3 1.6h6.6v7.3H1.8z" />}</svg>;
export const FileIcon = () => <svg {...p}><path d="M3.8 1.8h5.4l3 3v9.4H3.8V1.8zM9.2 1.8v3h3" /></svg>;
export const MenuIcon = () => <svg {...p}><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>;
export const SearchIcon = () => <svg {...p}><circle cx="7" cy="7" r="4.2" /><path d="M10.2 10.2L14 14" /></svg>;
export const PaletteIcon = () => <svg {...p}><path d="M8 1.8a6.2 6.2 0 1 0 0 12.4c1 0 1.4-.7 1.1-1.5-.3-.9.2-1.7 1.2-1.7h1.2a2.5 2.5 0 0 0 2.5-2.5C14 5 11.4 1.8 8 1.8z" /><circle cx="5" cy="7.4" r=".8" /><circle cx="8" cy="5" r=".8" /><circle cx="11" cy="7" r=".8" /></svg>;
