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
test('embedding is same-origin by default and limited to explicit HTTPS origins', async () => {
  const read = async () => Buffer.from('ok');
  const local = createHandler('/unused', { read });
  const response = await request(local, '/', { method: 'HEAD' });
  assert.equal(response.headers['content-security-policy'], "frame-ancestors 'self'");
  assert.equal(response.headers.vary, 'Origin');
  assert.equal(response.body, undefined);
  const configured = createHandler('/unused', { read, origins: ['https://vc.example.com:8443'] });
  assert.equal((await request(configured, '/')).headers['content-security-policy'], "frame-ancestors 'self' https://vc.example.com:8443");
  for (const origin of ['https://*.example.com', 'http://example.com', 'https://vc.example.com/path']) {
    assert.throws(() => createHandler('/unused', { origins: [origin] }));
  }
});
test('R1 method, origin and error handling preserve availability without path disclosure', async () => {
  const handler = createHandler('/secret/absolute/path', { origins: ['https://vc.example.com'], read: async () => { throw new Error('secret filesystem path'); } });
  assert.equal((await request(handler, '/', { headers: { origin: 'https://other.invalid' } })).status, 403);
  assert.equal((await request(handler, '/', { method: 'POST' })).status, 405);
  const result = await request(handler, '/', { headers: { origin: 'https://vc.example.com' } });
  assert.equal(result.status, 500); assert.equal(result.headers['access-control-allow-origin'], 'https://vc.example.com');
  assert.ok(!result.body.includes('secret'));
});
