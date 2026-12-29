// Exercise the lightweight Store ZIP with only the remote responses simulated.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { launchExtension, dictionary, sourceFile } from './browser-fixture.mjs';

const { context, close } = await launchExtension(chromium, 'store');
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const target = 'https://vc.fixture.invalid/ui';
  const unexpected = [];
  await context.route('https://**/*', route => {
    if (route.request().url() !== target) {
      unexpected.push(route.request().url());
      return route.abort();
    }
    return route.fulfill({ contentType: 'text/html', body: '<title>HyperArmor</title><div id="root">Datastore</div>' });
  });
  const raw = await sourceFile('dict.zh-CN.json');
  const expected = JSON.parse(raw).Datastore;
  assert.ok(expected && expected !== 'Datastore');
  await worker.evaluate(async ({ raw, envelope, version }) => {
    const originalFetch = fetch;
    globalThis.testRequests = [];
    globalThis.networkOffline = false;
    globalThis.fetch = async (url, options) => {
      if (url.startsWith('chrome-extension:')) return originalFetch(url, options);
      const { hostname, pathname } = new URL(url);
      testRequests.push({ hostname, pathname, credentials: options.credentials, referrer: options.referrerPolicy });
      if (networkOffline) throw new Error('simulated outage');
      const prefix = '/gh/vcf-rosetta/vcf-rosetta@';
      if (pathname === prefix + 'main/browser-extension/langs.signed.json') return new Response(envelope);
      if (pathname === prefix + 'v' + version + '/browser-extension/dict.zh-CN.json') return new Response(raw);
      throw new Error('Unexpected dictionary request');
    };
    await chrome.storage.sync.set({ enabled: true, lang: 'zh-CN' });
  }, { raw, version: dictionary.version, envelope: await sourceFile('langs.signed.json') });
  const page = await context.newPage();
  const translated = () => page.waitForFunction(text => document.querySelector('#root').textContent === text, expected);
  await page.goto(target);
  await translated();
  const requests = await worker.evaluate(() => testRequests);
  assert.equal(requests.length, 2);
  assert.ok(requests.every(r => r.hostname === 'cdn.jsdelivr.net' && r.credentials === 'omit' && r.referrer === 'no-referrer'));
  const metadata = await worker.evaluate(async () => (await chrome.storage.local.get('dictInfo:zh-CN'))['dictInfo:zh-CN']);
  assert.equal(metadata.sha256, dictionary.sha256);
  assert.equal(metadata.version, dictionary.version);
  console.log('PASS Store ZIP downloads the signed catalog and verified dictionary on first use');
  await worker.evaluate(() => { globalThis.networkOffline = true; });
  await page.reload();
  await translated();
  assert.equal(await worker.evaluate(() => testRequests.length), 5);
  assert.deepEqual(unexpected, []);
  console.log('PASS Store ZIP reuses the verified cache when all three mirrors are unavailable');
} finally {
  await close();
}
