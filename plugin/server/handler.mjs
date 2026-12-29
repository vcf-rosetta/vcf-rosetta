import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
export function createHandler(root, { origins = [], read = readFile } = {}) {
  const allowed = new Set(origins.map(origin => {
    const url = new URL(origin);
    if (url.protocol !== 'https:' || url.origin !== origin || url.hostname.includes('*')) throw new Error('--origin requires an exact HTTPS origin');
    return origin;
  }));
  const ancestors = ["frame-ancestors 'self'", ...allowed].join(' ');
  const routes = new Map([
    ['/plugin.zip', ['dist/plugin.zip', 'application/zip']],
    ['/plugin.json', ['manifest/plugin.json', 'application/json']],
    ['/', ['ui/index.html', 'text/html; charset=utf-8']],
    ['/index.html', ['ui/index.html', 'text/html; charset=utf-8']],
    ['/locale-probe.js', ['ui/locale-probe.js', 'application/javascript; charset=utf-8']],
  ]);
  return async (req, res) => {
    const headers = {
      'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer', 'content-security-policy': ancestors, vary: 'Origin',
    };
    const finish = (status, text, extra = {}) => { res.writeHead(status, { ...headers, ...extra }); res.end(req.method === 'HEAD' ? undefined : text); };
    try {
      let path;
      try { path = decodeURIComponent(new URL(req.url, 'https://localhost').pathname); }
      catch (_) { finish(400, '400 Bad Request'); return; }
      const origin = req.headers.origin;
      if (origin && !allowed.has(origin)) { finish(403, '403 Forbidden'); return; }
      if (origin) headers['access-control-allow-origin'] = origin;
      if (!['GET', 'HEAD'].includes(req.method)) { finish(405, '405 Method Not Allowed', { allow: 'GET, HEAD' }); return; }
      const route = routes.get(path);
      if (!route) { finish(404, '404 Not Found'); return; }
      const body = await read(join(root, route[0]));
      finish(200, body, { 'content-type': route[1], 'content-length': body.byteLength });
    } catch (_) {
      // Never expose certificate/file paths or leave a rejected request promise unhandled.
      if (!res.headersSent) finish(500, '500 Internal Server Error');
      else res.end();
    }
  };
}
