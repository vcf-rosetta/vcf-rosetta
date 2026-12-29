import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { webcrypto } from 'node:crypto';
const require = createRequire(import.meta.url), lib = require('../content/lib.js');
const source = readFileSync(new URL('../background/worker.js', import.meta.url), 'utf8');
function setup() {
  const stored = {}; let listener, updateCalls = 0, resolveUpdate;
  const context = vm.createContext({ importScripts() {}, __vcLib: lib, crypto: webcrypto, TextEncoder, Date, setInterval, clearInterval,
    ROSETTA_DICTIONARY: { LANGUAGES: ['zh-CN'], hash: async () => 'hash', load: async () => { updateCalls++; return new Promise(resolve => { resolveUpdate = resolve; }); } },
    chrome: { runtime: { getManifest: () => ({ version: '3.4.53' }), getURL: p => 'chrome-extension://test/' + p, onMessage: { addListener(fn) { listener = fn; } } }, storage: {
      sync: { get: async () => ({ collect: true, lang: 'zh-CN' }) },
      local: { get: async keys => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(k => [k, structuredClone(stored[k])])), set: async value => { await Promise.resolve(); Object.assign(stored, structuredClone(value)); } },
    } },
  });
  vm.runInContext(source, context);
  const page = { url: 'chrome-extension://test/popup/popup.html' }, tab = { tab: { id: 1 }, url: 'https://vc.example.com/ui' };
  const send = (msg, sender = tab) => new Promise(resolve => listener(msg, sender, resolve));
  return { stored, send, page, get updateCalls() { return updateCalls; }, finishUpdate: () => resolveUpdate({ version: '3.4.52' }) };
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
  assert.ok(payload.entries[0].contexts.every(c => c.programVersion === '3.4.53'));
  assert.ok(!JSON.stringify(payload).includes('private.example.com'));
});
