import type { Context, Hono } from 'hono';
import { ID_RE } from '../shared/theme.ts';
import { ThemeError, type ThemeService } from './themes.ts';

const MAX_BODY = 100_000;

async function readJson(c: Context): Promise<unknown> {
  if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) throw new ThemeError('Send JSON');
  const text = await c.req.text();
  if (text.length > MAX_BODY) throw new ThemeError('That is too large');
  try { return JSON.parse(text); } catch { throw new ThemeError('That is not valid JSON'); }
}
const idParam = (c: Context) => {
  const id = c.req.param('id') ?? '';
  if (!ID_RE.test(id)) throw new ThemeError('Invalid theme id');
  return id;
};

/**
 * Theme settings are the only thing the app writes, and only into the person's own
 * config folder. Writes need the session cookie and a same-origin Origin header (checked earlier).
 */
export function mountThemeRoutes(app: Hono, themes: ThemeService) {
  app.get('/api/theme', async c => c.json(await themes.state()));
  app.get('/api/themes/:id', async c => c.json(await themes.get(idParam(c))));
  app.put('/api/theme/selection', async c => {
    const body = await readJson(c) as { id?: unknown };
    if (body.id !== null && (typeof body.id !== 'string' || !ID_RE.test(body.id))) throw new ThemeError('Invalid theme id');
    await themes.select(body.id as string | null);
    return c.json(await themes.state());
  });
  app.put('/api/themes/:id', async c => {
    const id = idParam(c);
    const body = await readJson(c) as { id?: unknown };
    if (body?.id !== id) throw new ThemeError('The id in the URL and the body must match');
    await themes.save(body);
    return c.json(await themes.state());
  });
  app.delete('/api/themes/:id', async c => { await themes.remove(idParam(c)); return c.json(await themes.state()); });
}
