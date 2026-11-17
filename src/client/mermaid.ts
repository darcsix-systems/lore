import { token } from './theme.ts';
import { TIMELINE_PALETTE } from '../shared/timelineCss.ts';

// Slices and bars take their colours from the palette timelines use, in an order that keeps neighbours apart.
// (Left alone, Mermaid derives them from the surface colour, which is nearly black in a dark theme.)
const CATEGORICAL = [0, 1, 3, 5, 4, 6, 7, 2].map(i => TIMELINE_PALETTE[i]![0]);


let counter = 0;

/** Draws the Mermaid blocks in a document. Mermaid runs in strict mode, which sanitises its output. */
export async function drawDiagrams(root: ShadowRoot, stillCurrent: () => boolean, redraw = false) {
  const blocks = [...root.querySelectorAll<HTMLElement>('pre.mermaid')];
  if (blocks.length === 0) return;
  const { default: mermaid } = await import('mermaid');
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: token('font-body'),
    themeVariables: {
      darkMode: document.documentElement.dataset.mode !== 'light',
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
      // Pie charts: coloured slices, text that can be read against the page, and the page colour between slices.
      ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`pie${i + 1}`, CATEGORICAL[i % CATEGORICAL.length]])),
      pieTitleTextColor: token('text'),
      pieLegendTextColor: token('text'),
      pieSectionTextColor: '#ffffff',
      pieStrokeColor: token('bg'),
      pieOuterStrokeColor: token('border'),
      pieOpacity: '1',
      // Charts with axes.
      xyChart: {
        backgroundColor: 'transparent', titleColor: token('text'),
        xAxisLabelColor: token('text'), xAxisTitleColor: token('text'), xAxisTickColor: token('text-muted'), xAxisLineColor: token('text-muted'),
        yAxisLabelColor: token('text'), yAxisTitleColor: token('text'), yAxisTickColor: token('text-muted'), yAxisLineColor: token('text-muted'),
        plotColorPalette: CATEGORICAL.join(','),
      },
      // Packet diagrams: boxes in the surface colour, with the bit numbers and labels in the text colour.
      packet: {
        blockFillColor: token('surface-2'), blockStrokeColor: token('accent'), labelColor: token('text'),
        startByteColor: token('text-muted'), endByteColor: token('text-muted'), titleColor: token('text'),
      },
    },
  });
  for (const block of blocks) {
    // Keep the source so the diagram can be drawn again when the theme changes.
    const code = block.dataset.source ?? block.textContent ?? '';
    block.dataset.source = code;
    if (redraw) { block.classList.remove('rendered', 'failed'); block.textContent = code; }
    if (block.previousElementSibling?.classList.contains('diagram-error')) block.previousElementSibling.remove();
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
