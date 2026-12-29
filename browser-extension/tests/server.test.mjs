import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../../plugin/server/handler.mjs';
function request(handler, url, options = {}) {
  return new Promise(resolve => {
    const result = { headersSent: false, writeHead(status, headers) { this.status = status; this.headers = headers; this.headersSent = true; }, end(body) { resolve({ status: this.status, headers: this.headers, body: body?.toString() }); } };
    handler({ url, method: options.method || 'GET', headers: options.headers || {} }, result);
  });
}
test('malformed URLs return 400 and a following valid request still works', async () => {
  const handler = createHandler('/unused', { read: async () => Buffer.from('ok') });
  assert.equal((await request(handler, '/%E0%A4%A')).status, 400);
  assert.equal((await request(handler, '/plugin.json')).status, 200);
  assert.equal((await request(handler, '/toString')).status, 404);
});
test('R1 method, origin and error handling preserve availability without path disclosure', async () => {
  const handler = createHandler('/secret/absolute/path', { origins: ['https://vc.example.com'], read: async () => { throw new Error('secret filesystem path'); } });
  assert.equal((await request(handler, '/', { headers: { origin: 'https://other.invalid' } })).status, 403);
  assert.equal((await request(handler, '/', { method: 'POST' })).status, 405);
  const result = await request(handler, '/', { headers: { origin: 'https://vc.example.com' } });
  assert.equal(result.status, 500); assert.equal(result.headers['access-control-allow-origin'], 'https://vc.example.com');
  assert.ok(!result.body.includes('secret'));
});
