import { describe, expect, it } from 'vitest';
import { newContext, renderDocument } from '../src/server/render/index.ts';

describe('scroll-sync markers on code blocks', () => {
  it('survive highlighting and Mermaid marking', async () => {
    const ctx = newContext('r', '/nonexistent', 'a.md');
    ctx.sourceLines = true;
    const { html } = await renderDocument('markdown', '# T\n\n```js\nconst a = 1;\n```\n\n```mermaid\ngraph TD; A-->B;\n```\n', ctx);
    expect(html).toMatch(/<pre class="shiki"[^>]*data-source-line="\d+"/);
    expect(html).toMatch(/<pre class="mermaid"[^>]*data-source-line="\d+"/);
  });
});
