import { token } from './theme.ts';

let counter = 0;

/** Draws the Mermaid blocks in a document. Mermaid runs in strict mode, which sanitises its output. */
export async function drawDiagrams(root: ShadowRoot, stillCurrent: () => boolean) {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre.mermaid')];
  if (blocks.length === 0) return;
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: token('font-body'),
    themeVariables: {
      darkMode: true,
      background: token('surface'),
      primaryColor: token('surface-2'),
      primaryTextColor: token('text'),
      primaryBorderColor: token('accent'),
      secondaryColor: token('surface'),
      tertiaryColor: token('bg'),
      lineColor: token('text-muted'),
      textColor: token('text'),
      noteBkgColor: token('surface-2'),
      noteTextColor: token('text'),
      edgeLabelBackground: token('surface'),
    },
  });
  for (const block of blocks) {
    const code = block.textContent ?? '';
    try {
      const { svg } = await mermaid.render(`diagram-${counter++}`, code);
      if (!stillCurrent()) return;
      block.innerHTML = svg;
      block.classList.add('rendered');
    } catch (e) {
      if (!stillCurrent()) return;
      block.classList.add('failed');
      const note = document.createElement('div');
      note.className = 'diagram-error';
      note.textContent = `Diagram error: ${(e as Error).message.split('\n')[0]}`;
      block.before(note);
    }
  }
}
