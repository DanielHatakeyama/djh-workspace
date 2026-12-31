import { currentUser } from './auth.js';

const MAX = 1_500_000, PREVIEW = 600; // bytes in one clip; letters of it sent with the list
const MAX_IMAGE = 25_000_000, IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif']; // no SVG: it can hold scripts
const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (error, status) => json({ error }, status);

export default {
  async fetch(req, env) {
    if (!await currentUser(req, env)) return fail('Log in first', 401);
    const url = new URL(req.url), [, api, kind, id] = url.pathname.split('/');
    if (api !== 'api') {
      const page = await env.ASSETS.fetch(req), res = new Response(page.body, page);
      res.headers.set('Cache-Control', 'private, no-cache');
      res.headers.set('Content-Security-Policy', "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'");
      return res;
    }
    // Only this page may change things.
    if (req.method !== 'GET' && req.headers.get('Origin') !== url.origin) return fail('Not allowed', 403);

    if (kind === 'images') return image(req, env, url, id);

    const db = env.DB, route = `${req.method} ${kind}${id ? '/id' : ''}`, d = ['PUT', 'PATCH'].includes(req.method) ? await req.json().catch(() => null) ?? {} : {};
    const text = typeof d.body === 'string' ? d.body : null, name = typeof d.name === 'string' ? d.name.trim().slice(0, 100) : null, pinned = d.pinned == null ? null : +!!d.pinned, now = Date.now();
    if (text !== null && new TextEncoder().encode(text).length > MAX) return fail('Too big: the limit is 1.5 MB', 413);
    switch (route) {
      case 'GET clips': return json((await db.prepare('SELECT id, name, type, pinned, substr(body, 1, ?) AS preview, length(body) AS size, updated_at FROM clips ORDER BY pinned DESC, updated_at DESC LIMIT 500').bind(PREVIEW).all()).results);
      case 'GET clips/id': { const c = await db.prepare('SELECT body, updated_at FROM clips WHERE id = ?').bind(id).first(); return c ? json(c) : fail('This clip was deleted', 404); }
      case 'PUT clips/id':
        if (!text) return fail('Nothing to save', 400);
        await db.prepare('INSERT OR IGNORE INTO clips (id, name, body, pinned, updated_at) VALUES (?, ?, ?, ?, ?)').bind(id, name ?? '', text, pinned ?? 0, now).run(); return json({});
      case 'PATCH clips/id': {
        // New text must say which version it started from, so two devices cannot silently overwrite each other.
        const base = Number(d.base) || 0;
        const { meta } = text === null
          ? await db.prepare('UPDATE clips SET name = coalesce(?, name), pinned = coalesce(?, pinned) WHERE id = ?').bind(name, pinned, id).run()
          : await db.prepare('UPDATE clips SET name = coalesce(?, name), body = ?, updated_at = ? WHERE id = ? AND updated_at = ? AND type = \'\'').bind(name, text, Math.max(now, base + 1), id, base).run();
        return meta.changes ? json({}) : fail('This clip was changed or deleted somewhere else', 409);
      }
      case 'DELETE clips/id': await env.IMAGES.delete(id); await db.prepare('DELETE FROM clips WHERE id = ?').bind(id).run(); return json({});
    }
    return fail('Not found', 404);
  },
};

async function image(req, env, url, id) {
  if (!/^[0-9a-f-]{36}$/.test(id ?? '')) return fail('Not found', 404);
  if (req.method === 'GET') {
    // An image never changes under its id, so a browser that has it only asks whether it may still show it.
    const headers = { 'Cache-Control': 'private, no-cache', ETag: `"${id}"`, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };
    if (req.headers.get('If-None-Match')?.includes(id)) return new Response(null, { status: 304, headers });
    const { value, metadata } = await env.IMAGES.getWithMetadata(id, 'stream');
    return value ? new Response(value, { headers: { ...headers, 'Content-Type': metadata.type } }) : fail('This image was deleted', 404);
  }
  if (req.method !== 'PUT') return fail('Not found', 404);
  const type = req.headers.get('Content-Type'), size = Number(req.headers.get('Content-Length')), name = (url.searchParams.get('name') ?? '').trim().slice(0, 100);
  if (!IMAGES.includes(type)) return fail('That kind of image is not supported', 415);
  if (!size) return fail('Nothing to save', 400);
  if (size > MAX_IMAGE) return fail('Too big: the limit is 25 MB', 413);
  if (await env.DB.prepare('SELECT 1 FROM clips WHERE id = ?').bind(id).first()) return fail('Already saved', 409);
  await env.IMAGES.put(id, req.body, { metadata: { type } });
  await env.DB.prepare("INSERT INTO clips (id, name, body, type, pinned, updated_at) VALUES (?, ?, '', ?, ?, ?)").bind(id, name, type, +(url.searchParams.get('pinned') === 'true'), Date.now()).run();
  return json({});
}
