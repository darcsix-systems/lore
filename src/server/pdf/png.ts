import { launchEngine, oneAtATime } from './engine.ts';

export const MAX_SCALE = 4;

/**
 * Draws a standalone diagram page (our own HTML, with no script and nothing to fetch) as a PNG with a transparent background,
 * through the same pinned engine that prints PDFs. `selector` is the diagram's outer element, so the image is exactly the
 * drawing. `scale` is how many pixels to a CSS pixel: 2 is sharp on a high-density screen.
 */
export function renderPng(html: string, selector: string, scale = 2): Promise<Buffer> {
  const factor = Number.isFinite(scale) ? Math.min(MAX_SCALE, Math.max(1, Math.round(scale))) : 2;
  return oneAtATime(async () => {
    const browser = await launchEngine();
    try {
      const page = await browser.newPage();
      // The page is ours and needs nothing from outside; make sure it can neither run script nor reach the network.
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on('request', req => { if (req.url().startsWith('data:') || req.url() === 'about:blank') void req.continue(); else void req.abort(); });
      await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: factor });
      await page.setContent(html, { waitUntil: 'load' });
      const target = await page.$(selector);
      if (!target) throw new Error('the diagram was not found on its page');
      return Buffer.from(await target.screenshot({ type: 'png', omitBackground: true }));
    } finally {
      await browser.close();
    }
  });
}
