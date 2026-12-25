import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../popup/updates.js', import.meta.url), 'utf8');
function setup(lang = 'zh-CN') {
  const elements = new Map();
  for (const id of ['extensionVersion', 'updateStatus', 'checkProgramUpdate', 'updateDictionary', 'importDictionary', 'dictionaryFile']) {
    elements.set(id, { textContent: '', files: [], handlers: {}, addEventListener(event, handler) { this.handlers[event] = handler; }, click() {} });
  }
  const saved = {};
  const context = vm.createContext({
    window: { ROSETTA_I18N: { t: (ui, key) => key } },
    document: { getElementById: id => elements.get(id), querySelectorAll: () => [] },
    chrome: {
      runtime: { getManifest: () => ({ version: '3.4.50' }), requestUpdateCheck: fn => fn('throttled') },
      storage: { sync: { get: async () => ({ lang }) }, local: { set: async record => Object.assign(saved, record) } },
    },
  });
  vm.runInContext(source, context);
  const api = context.window.ROSETTA_UPDATES;
  api.mount(() => 'en');
  return { api, elements, saved };
}

test('dictionary import validates flat text and preserves placeholder tokens', () => {
  const { api } = setup();
  assert.equal(api.validateDictionary({ 'Found {0}': '找到 {0}' })['Found {0}'], '找到 {0}');
  for (const invalid of [null, [], {}, { Hello: {} }, { Hello: '' }, { 'Found {0}': '找到' }]) {
    assert.throws(() => api.validateDictionary(invalid));
  }
  const dict = api.validateDictionary(JSON.parse('{"__proto__":"text"}'));
  assert.equal(Object.getPrototypeOf(dict), null);
  assert.equal(dict.__proto__, 'text');
});

test('store update throttling is reported and version comparisons are numeric', () => {
  const { api, elements } = setup();
  elements.get('checkProgramUpdate').handlers.click();
  assert.equal(elements.get('updateStatus').textContent, 'updateThrottled');
  assert.equal(api.compareVersions('3.4.100', '3.4.99'), 1);
  assert.equal(api.compareVersions('3.4.48', '3.4.49'), -1);
  assert.equal(api.compareVersions('3.4.49', '3.4.49'), 0);
});
