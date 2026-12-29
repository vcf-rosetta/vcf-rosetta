import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';
const require = createRequire(import.meta.url), lib = require('../content/lib.js');
const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)));
const source = readFileSync(new URL('../background/worker.js', import.meta.url), 'utf8');
function setup(options = {}, sendMessage) {
  const stored = {}; let listener, updateCalls = 0, resolveUpdate;
  const context = vm.createContext({ importScripts() {}, __vcLib: lib, crypto: webcrypto, TextEncoder, Date, setInterval, clearInterval, setTimeout, clearTimeout, URL,
    ROSETTA_DICTIONARY: { LANGUAGES: ['zh-CN','zh-TW','de','it','ko'], load: async () => { updateCalls++; return new Promise(resolve => { resolveUpdate = resolve; }); } },
    chrome: { tabs: { sendMessage }, runtime: { getManifest: () => manifest, getURL: p => 'chrome-extension://test/' + p, onMessage: { addListener(fn) { listener = fn; } } }, storage: {
      sync: { get: async () => ({ enabled: true, collect: true, lang: 'zh-CN', ...options }) },
      local: { get: async keys => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(k => [k, structuredClone(stored[k])])), set: async value => { await Promise.resolve(); Object.assign(stored, structuredClone(value)); } },
    } },
  });
  vm.runInContext(source, context);
  const page = { url: 'chrome-extension://test/popup/popup.html' }, tab = { tab: { id: 1 }, url: 'https://vc.example.com/ui' };
  const send = (msg, sender = tab) => new Promise(resolve => listener(msg, sender, resolve));
  return { stored, send, page, get updateCalls() { return updateCalls; }, finishUpdate: data => resolveUpdate({ version: '3.4.52', data, raw: JSON.stringify(data) }) };
}
test('multiple frames merge deltas without overwriting, redact metadata, and clear rejects stale writers', async () => {
  const env = setup();
  env.stored.missingTerms = { 'Legacy term': { n: 1, title: 'private host', tool: 'private.example.com' } };
  const { generation } = await env.send({ type: 'VC_MISSING_STATE' });
  assert.equal(env.stored.missingTerms['Legacy term'].title, undefined);
  assert.equal(env.stored.missingTerms['Legacy term'].tool, 'other');
  await Promise.all(Array.from({ length: 20 }, (_, i) => env.send({ type: 'VC_MISSING_ADD', generation, entries: [{ text: 'New security action', n: 1, tool: 'hyperarmor' }, { text: 'Host esxi01.example.com', n: 1, title: 'secret' }] }, { tab: { id: i }, url: 'https://vc.example.com/ui' })));
  const payload = await env.send({ type: 'VC_MISSING_EXPORT' }, env.page);
  assert.equal(payload.entries.find(e => e.text === 'New security action').count, 20);
  assert.equal(payload.entries.find(e => e.text === 'Host <host>').count, 20);
  assert.ok(!JSON.stringify(payload).includes('esxi01.example.com'));
  assert.ok(!JSON.stringify(payload).includes('private host'));
  await env.send({ type: 'VC_MISSING_CLEAR' }, env.page);
  await env.send({ type: 'VC_MISSING_ADD', generation, entries: [{ text: 'Stale security action', n: 1 }] });
  assert.equal((await env.send({ type: 'VC_MISSING_EXPORT' }, env.page)).total, 0);
});
test('collection retention removes expired data and privileged export rejects content scripts', async () => {
  const env = setup();
  env.stored.missingTerms = { 'Old security action': { updatedAt: Date.now() - 31 * 86400000 }, 'New security action': { updatedAt: Date.now() } };
  assert.equal((await env.send({ type: 'VC_MISSING_EXPORT' })).ok, false);
  const result = await env.send({ type: 'VC_MISSING_EXPORT' }, env.page);
  assert.equal(result.total, 1); assert.equal(result.entries[0].text, 'New security action');
});
test('background update keeps status after caller closes and uses a single download', async () => {
  const env = setup();
  const results = await Promise.all([env.send({ type: 'VC_UPDATE_DICT' }, env.page), env.send({ type: 'VC_UPDATE_DICT' }, env.page)]);
  assert.equal(results[0].state, 'running');
  assert.equal(env.updateCalls, 1);
  env.finishUpdate();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await env.send({ type: 'VC_UPDATE_STATUS' }, env.page)).state, 'done');
});

test('feedback contexts preserve languages and versions while excluding supplied host metadata', async () => {
  const env = setup(), { generation } = await env.send({ type: 'VC_MISSING_STATE' });
  for (const language of ['zh-CN','de']) await env.send({ type: 'VC_MISSING_ADD', generation, entries: [{ text: 'New security action', n: 1, tool: 'hyperarmor', context: { language, dictionaryVersion: '3.4.48', component: 'hyperarmor', hostname: 'private.example.com' } }] });
  const payload = await env.send({ type: 'VC_MISSING_EXPORT' }, env.page);
  assert.equal(payload.schemaVersion, 2);
  assert.equal(payload.entries[0].contexts.length, 2);
  assert.ok(payload.entries[0].contexts.every(c => c.programVersion === manifest.version));
  assert.ok(!JSON.stringify(payload).includes('private.example.com'));
});

test('pruning a verified language leaves other languages, counts and unknown legacy terms intact', async () => {
  const env = setup();
  env.stored.missingTerms = { 'Legacy action': { n: 4 } };
  const { generation } = await env.send({ type: 'VC_MISSING_STATE' });
  for (const [language, n] of [['zh-CN', 2], ['de', 5], ['de', 3]]) {
    const context = { language, dictionaryVersion: '3.4.48', component: 'hyperarmor' };
    await env.send({ type: 'VC_MISSING_ADD', generation, entries: [{ text: 'Security action', n, context },
      ...(language === 'zh-CN' ? [{ text: 'Resolved label', n, context }] : [])] });
  }
  const load = env.send({ type: 'VC_DICTIONARY', lang: 'zh-CN' });
  await new Promise(resolve => setImmediate(resolve));
  env.finishUpdate({ 'Legacy action': '旧操作', 'Security action': '安全操作', 'Resolved label': '已解决' });
  await load;
  const payload = await env.send({ type: 'VC_MISSING_EXPORT' }, env.page);
  assert.equal(payload.total, 2);
  const kept = payload.entries.find(e => e.text === 'Security action');
  assert.equal(kept.count, 8);
  assert.equal(kept.contexts.length, 1);
  assert.equal(kept.contexts[0].language, 'de');
  assert.ok(payload.entries.some(e => e.text === 'Legacy action'));
});

test('legacy terms that mask to one key merge instead of overwriting counts', async () => {
  const env = setup();
  env.stored.missingTerms = { 'Host vc1.example.com': { n: 5 }, 'Host vc2.example.com': { n: 4 } };
  const result = await env.send({ type: 'VC_MISSING_EXPORT' }, env.page);
  assert.equal(result.total, 1);
  assert.equal(result.entries[0].text, 'Host <host>');
  assert.equal(result.entries[0].count, 9);
});

test('concurrent frames share one verified download, disabled and other languages cannot start it', async () => {
  const env = setup();
  const msg = { type: 'VC_DICTIONARY', lang: 'zh-CN' };
  assert.equal((await setup({ enabled: false }).send(msg)).error, 'inactive');
  assert.equal((await env.send({ ...msg, lang: 'de' })).error, 'inactive');
  assert.equal((await env.send({ ...msg, lang: '../bad' }, env.page)).error, 'language');
  const calls = Array.from({ length: 5 }, () => env.send(msg));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(env.updateCalls, 1);
  env.finishUpdate({ Hello: '你好' });
  const results = await Promise.all(calls);
  assert.ok(results.every(r => JSON.parse(r.raw).Hello === '你好' && r.generation === results[0].generation));
});

test('only same-origin frames inherit activation, including an inherited about:blank origin', async () => {
  const env = setup({}, async () => ({ active: true, origin: 'https://vc.example.com' }));
  const query = origin => env.send({ type: 'VC_FRAME_STATUS' }, { tab: { id: 1 }, frameId: 3, url: 'about:blank', origin });
  assert.equal((await query('https://vc.example.com')).active, true);
  assert.equal((await query('https://other.example.com')).active, false);
  assert.equal((await query('null')).active, false);
});

test('feedback flush waits for each pending document, including two in the same tab', async () => {
  const sent = [];
  const env = setup({}, async (id, msg, opts) => {
    assert.equal(msg.type, 'VC_FLUSH_MISSING');
    sent.push([id, opts.documentId]);
    if (opts.documentId === 'top') await new Promise(resolve => setImmediate(resolve));
    return { ok: opts.documentId !== 'child' };
  });
  for (const documentId of ['top', 'child', 'top']) {
    await env.send({ type: 'VC_MISSING_PENDING' }, { tab: { id: 7 }, documentId });
  }
  assert.equal((await env.send({ type: 'VC_MISSING_FLUSH' })).ok, false);
  assert.equal(sent.length, 0);
  assert.equal((await env.send({ type: 'VC_MISSING_FLUSH' }, env.page)).ok, false);
  assert.deepEqual(sent, [[7, 'top'], [7, 'child']]);
});
