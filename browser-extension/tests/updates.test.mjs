import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto, generateKeyPairSync, sign } from 'node:crypto';
import vm from 'node:vm';
const source = readFileSync(new URL('../shared/dictionary.js', import.meta.url), 'utf8');
const langs = ['zh-CN', 'zh-TW', 'de', 'it', 'ko'];
function setup(fetcher, { failSave = false } = {}) {
  const stored = {}, requests = [];
  const ctx = vm.createContext({ crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array, atob, AbortController, setTimeout, clearTimeout,
    fetch: async (...args) => { requests.push(args[0]); return fetcher(...args); },
    chrome: { runtime: { getURL: p => 'chrome-extension://test/' + p }, storage: { local: {
      get: async keys => Object.fromEntries(keys.map(k => [k, stored[k]])),
      set: async data => { if (failSave) throw new Error('disk full'); Object.assign(stored, data); },
      remove: async key => { delete stored[key]; },
    } } },
  });
  vm.runInContext(source, ctx);
  return { api: ctx.ROSETTA_DICTIONARY, stored, requests };
}
const hash = async raw => Buffer.from(await webcrypto.subtle.digest('SHA-256', Buffer.from(raw))).toString('hex');
async function fixture() {
  const raw = JSON.stringify({ Block: '块', 'Found {0}': '找到 {0}' });
  const newer = JSON.stringify({ Block: '块', 'Found {0}': '找到 {0}', Hello: '你好' });
  const meta = async (version, data) => ({ version, sha256: await hash(data) });
  const catalog = m => ({ languages: Object.fromEntries(langs.map(l => [l, m])) });
  const baseline = catalog(await meta('3.4.48', raw));
  const next = catalog(await meta('3.4.52', newer));
  const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const signed = value => { const bytes = Buffer.from(JSON.stringify(value)); return { keyId: 'test', payload: bytes.toString('base64'), signature: sign('sha256', bytes, { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64') }; };
  return { raw, newer, baseline, next, envelope: signed(next), signed, publicKeys: { test: keys.publicKey.export({ format: 'jwk' }) } };
}
function router(f, { offline = false, remote = f.envelope, failDict = false } = {}) {
  return async url => {
    if (url.endsWith('/langs.json')) return new Response(JSON.stringify(f.baseline));
    if (url.endsWith('/trusted-keys.json')) return new Response(JSON.stringify(f.publicKeys));
    if (url.startsWith('chrome-extension:')) return new Response(offline ? f.raw : '', { status: offline ? 200 : 404 });
    if (url.endsWith('langs.signed.json')) return new Response(JSON.stringify(remote));
    if (failDict) return new Response('', { status: 503 });
    return new Response(url.includes('@v3.4.52/') ? f.newer : f.raw);
  };
}
test('flat dictionaries preserve placeholders and have no prototype', () => {
  const { api } = setup();
  assert.equal(api.validateDictionary({ 'Found {0}': '找到 {0}' })['Found {0}'], '找到 {0}');
  for (const invalid of [null, [], {}, { Hello: {} }, { Hello: '' }, { 'Found {0}': '找到' }]) assert.throws(() => api.validateDictionary(invalid));
  const d = api.validateDictionary(JSON.parse('{"__proto__":"text"}'));
  assert.equal(Object.getPrototypeOf(d), null);
  assert.equal(d.__proto__, 'text');
  assert.equal(api.compareVersions('3.4.100', '3.4.99'), 1);
  assert.throws(() => api.compareVersions('bad', '3.4.99'));
});
test('signed newer catalog is verified, downloaded and retained across program updates', async () => {
  const f = await fixture(), env = setup(router(f));
  const first = await env.api.load('zh-CN');
  assert.equal(first.version, '3.4.52');
  assert.equal(first.data.Hello, '你好');
  env.stored['dictOverride:zh-CN'] = { extensionVersion: 'old', version: '999.0.0', data: { Hello: 'wrong' } };
  assert.equal((await env.api.load('zh-CN')).version, '3.4.52');
  assert.ok(env.stored['dict:zh-CN'].catalog);
});
test('unsigned or modified metadata cannot select arbitrary dictionaries', async () => {
  const f = await fixture();
  const tampered = { ...f.envelope, payload: Buffer.from(JSON.stringify({ ...f.next, injected: true })).toString('base64') };
  const env = setup(router(f, { remote: tampered }));
  assert.equal((await env.api.load('zh-CN')).version, '3.4.48');
  assert.ok(env.requests.every(url => !url.includes('@v3.4.52/')));
  await assert.rejects(env.api.verifyCatalog({ ...f.envelope, keyId: 'unknown' }, f.publicKeys));
});
test('offline bundles use catalog dictionary version and make no external requests', async () => {
  const f = await fixture(), env = setup(router(f, { offline: true }));
  assert.equal((await env.api.load('zh-CN')).version, '3.4.48');
  assert.ok(env.requests.every(url => url.startsWith('chrome-extension:')));
});
test('corrupt downloaded bytes do not replace the last verified copy', async () => {
  const f = await fixture(), env = setup(async (url, opts) => {
    if (url.includes('@v3.4.52/')) return new Response('{"Block":"delete"}');
    return router(f, { offline: true })(url, opts);
  });
  const result = await env.api.load('zh-CN', { force: true });
  assert.equal(result.version, '3.4.48'); assert.equal(result.stale, true);
  assert.equal(env.stored['dict:zh-CN'], undefined);
  assert.equal(env.stored['verifiedCatalog:zh-CN'], undefined);
});
test('a delayed release tag does not break a first install and recovers on the next check', async () => {
  const f = await fixture(), routes = router(f);
  let published = false;
  const env = setup(async url => !published && url.includes('@v3.4.52/') ? new Response('', { status: 404 }) : routes(url));
  const first = await env.api.load('de');
  assert.equal(first.version, '3.4.48');
  assert.equal(first.stale, true);
  assert.equal(env.stored['dict:de'].catalog, null);
  published = true;
  assert.equal((await env.api.load('de')).version, '3.4.52');
  assert.equal(env.stored['dictInfo:de'].version, '3.4.52');
});
test('manual updates report unavailable or older catalogs and preserve a newer verified copy', async () => {
  const f = await fixture();
  let remote = f.envelope;
  const env = setup(async url => router(f, { remote })(url));
  await env.api.load('it');
  const cached = env.stored['dict:it'];
  for (remote of [{}, f.signed(f.baseline)]) {
    const result = await env.api.load('it', { force: true });
    assert.equal(result.stale, true);
    assert.equal(result.version, '3.4.52');
    assert.equal(env.stored['dict:it'], cached);
  }
  assert.equal(env.requests.filter(url => url.includes('@v')).length, 1);
});
test('a failed cache write still serves the verified dictionary without repeated downloads', async () => {
  const f = await fixture(), env = setup(router(f), { failSave: true });
  const result = await env.api.load('ko');
  assert.equal(result.uncached, true);
  assert.equal(result.data.Hello, '你好');
  assert.equal(env.requests.filter(url => url.includes('@v')).length, 1);
});
test('manual update does not hide the next signed dictionary release', async () => {
  const f = await fixture(); let current = f.envelope;
  const env = setup(async (url, opts) => router(f, { remote: current })(url, opts));
  await env.api.load('zh-CN', { force: true });
  const newerCatalog = structuredClone(f.next);
  for (const l of langs) newerCatalog.languages[l].version = '3.4.53';
  current = f.signed(newerCatalog);
  // Use a distinct release with the same valid content bytes.
  const priorFetch = router(f, { remote: current });
  const second = setup(async url => url.includes('@v3.4.53/') ? new Response(f.newer) : priorFetch(url));
  Object.assign(second.stored, env.stored);
  assert.equal((await second.api.load('zh-CN')).version, '3.4.53');
});
test('streamed oversized bodies are cancelled without trusting Content-Length', async () => {
  let cancelled = false;
  const env = setup(async () => new Response(new ReadableStream({ pull(c) { c.enqueue(new Uint8Array(20)); }, cancel() { cancelled = true; } })));
  await assert.rejects(env.api.fetchBytes('https://example.invalid', { maxBytes: 10 }));
  assert.equal(cancelled, true);
});
test('the timeout covers a body stalled after response headers', async () => {
  const env = setup(async (_, opts) => new Response(new ReadableStream({ start(controller) {
    opts.signal.addEventListener('abort', () => controller.error(new Error('aborted')), { once: true });
  } })));
  const start = Date.now();
  await assert.rejects(env.api.fetchBytes('https://example.invalid', { timeoutMs: 30 }));
  assert.ok(Date.now() - start < 1000);
});
test('packaged signed catalog matches the exact source bytes', async () => {
  const { api } = setup();
  const read = name => JSON.parse(readFileSync(new URL('../' + name, import.meta.url)));
  const envelope = read('langs.signed.json');
  const verified = await api.verifyCatalog(envelope, read('trusted-keys.json'));
  assert.equal(Buffer.from(envelope.payload, 'base64').toString(), readFileSync(new URL('../langs.json', import.meta.url), 'utf8'));
  assert.equal(verified.languages.de.version, read('langs.json').languages.de.version);
});

test('all six interfaces expose current controls without removed import instructions', () => {
  const context = vm.createContext({ window: {} });
  vm.runInContext(readFileSync(new URL('../popup/i18n.js', import.meta.url), 'utf8'), context);
  const { STRINGS, UI_LANGS } = context.window.ROSETTA_I18N;
  for (const lang of UI_LANGS) {
    for (const key of ['dictLoading', 'saveFailed', 'feedbackFailed', 'updateFailed', 'updateFallback', 'siteSaved', 'hostInvalid', 'dictOff', 'dictNotConsole', 'exportPreview', 'exportReview', 'downloadJson', 'cancelExport', 'settingsTitle']) {
      assert.equal(typeof STRINGS[lang][key], 'string', lang + ':' + key);
    }
    assert.ok(!STRINGS[lang].updateFailed.includes('dict.<'));
  }
});
test('program update throttling is reported without enabling arbitrary package installation', () => {
  const elements = new Map(['extensionVersion', 'updateStatus', 'updateDictionary', 'checkProgramUpdate'].map(id => [id, { textContent: '', listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } }]));
  const context = vm.createContext({ window: { ROSETTA_I18N: { t: (_, key) => key } }, document: { getElementById: id => elements.get(id) }, chrome: {
    runtime: { getManifest: () => ({ version: '3.4.51' }), sendMessage: async () => ({ state: 'idle' }), requestUpdateCheck: fn => fn('throttled') }, storage: { onChanged: { addListener() {} } },
  } });
  vm.runInContext(readFileSync(new URL('../popup/updates.js', import.meta.url), 'utf8'), context);
  context.window.ROSETTA_UPDATES.mount(() => 'en');
  elements.get('checkProgramUpdate').listeners.click();
  assert.equal(elements.get('updateStatus').textContent, 'updateThrottled');
  assert.equal(elements.get('checkProgramUpdate').disabled, false);
});
