// Real Chromium, a fresh isolated profile and synthetic HTTPS consoles. No vCenter access.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ext = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const programVersion = JSON.parse(await readFile(resolve(ext, 'manifest.json'), 'utf8')).version;
const profile = await mkdtemp(resolve(tmpdir(), 'vcf-rosetta-test-'));
const context = await chromium.launchPersistentContext(profile, { channel: 'chromium', executablePath: process.env.ROSETTA_TEST_CHROME || undefined, headless: true, args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext] });
const errors = [], network = [];
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; console.log('PASS ' + label); };
let finishRemote;
await context.route('https://**/*', async route => {
  const url = route.request().url();
  if (url.includes('jsdelivr.net')) {
    network.push(url);
    await new Promise(resolve => { finishRemote = resolve; });
    if (url.endsWith('langs.signed.json')) await route.fulfill({ contentType: 'application/json', body: await readFile(resolve(ext, 'langs.signed.json'), 'utf8') });
    else await route.fulfill({ contentType: 'application/json', body: await readFile(resolve(ext, 'dict.zh-CN.json'), 'utf8') });
    return;
  }
  const frame = new URL(url).pathname === '/frame';
  const news = new URL(url).hostname === 'news.fixture.invalid';
  await route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${news ? 'News about vCenter' : frame ? '' : 'HyperArmor'}</title>
    <div id="root"><span id="action">Block</span><span id="allow">Allow</span><span id="data">Datastore</span>
    <input id="query" placeholder="Block" value="customer supplied text"><div id="edit" contenteditable="true">Block</div>
    <span id="missing">Investigate host esxi01.customer.invalid license 0090740208</span><div id="shadow"></div></div>
    ${frame || news ? '' : '<iframe src="/frame"></iframe>'}
    <script>document.querySelector('#shadow').attachShadow({mode:'open'}).innerHTML='<span id="shadowAction">Block</span>';</script>` });
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const base = 'chrome-extension://' + new URL(worker.url()).hostname;
  await worker.evaluate(async () => { await chrome.storage.sync.clear(); await chrome.storage.local.clear(); await chrome.storage.sync.set({ enabled: true, lang: 'zh-CN', collect: true, uiLang: 'zh-CN', hosts: [] }); });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(String(e)));
  await page.goto('https://vc.fixture.invalid/ui');
  await page.waitForFunction(() => document.querySelector('#action').textContent === '阻止');
  check(await page.locator('#query').getAttribute('placeholder') === '阻止', 'contextual security attributes');
  check(await page.locator('#query').inputValue() === 'customer supplied text', 'input values preserved');
  check(await page.locator('#edit').textContent() === 'Block', 'editable text preserved');
  await page.waitForFunction(() => document.querySelector('#shadow').shadowRoot.querySelector('span').textContent === '阻止');
  check(true, 'open shadow DOM translated');
  const frame = page.frameLocator('iframe');
  await frame.locator('#action').waitFor();
  await page.waitForFunction(() => document.querySelector('iframe').contentDocument.querySelector('#action').textContent === '阻止');
  check(true, 'iframe translated by its own content script');
  await page.evaluate(() => { document.querySelector('#action').firstChild.nodeValue = 'Allow'; });
  await page.waitForFunction(() => document.querySelector('#action').textContent === '允许');
  check(true, 'recycled SPA node retranslates');
  await page.evaluate(() => { const root = document.createElement('div'); root.id = 'bulk'; root.innerHTML = '<span>Block</span>'.repeat(6000); document.querySelector('#root').append(root); });
  await page.waitForFunction(() => [...document.querySelectorAll('#bulk span')].every(n => n.textContent === '阻止'));
  check(true, '6000-node table drains bounded translation queue');
  check(network.length === 0, 'offline bundle performs no CDN requests');
  const news = await context.newPage(); await news.goto('https://news.fixture.invalid/ui');
  await news.waitForTimeout(300);
  check(await news.locator('#action').textContent() === 'Block', 'news page mentioning vCenter does not activate');
  await news.close();
  await page.locator('#query').fill('unfinished form');
  let navigations = 0; page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
  const original = async on => worker.evaluate(async on => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await chrome.tabs.sendMessage(tab.id, { type: 'VC_ORIGINAL_MODE', on });
  }, on);
  await original(true);
  await page.waitForFunction(() => document.querySelector('#action').textContent === 'Allow');
  check(await page.locator('#query').inputValue() === 'unfinished form', 'original view preserves unfinished form');
  check(await page.locator('#query').getAttribute('placeholder') === 'Block', 'original attributes restored');
  await page.waitForFunction(() => document.querySelector('#shadow').shadowRoot.querySelector('span').textContent === 'Block');
  await page.waitForFunction(() => document.querySelector('iframe').contentDocument.querySelector('#action').textContent === 'Block');
  check(true, 'original mode restores Shadow DOM and iframe text');
  await page.evaluate(() => { document.querySelector('#action').firstChild.nodeValue = 'Block'; });
  await original(false);
  await page.waitForFunction(() => document.querySelector('#action').textContent === '阻止');
  check(true, 'resume respects application changes made while paused');
  for (const [lang, expected] of Object.entries({ 'zh-TW': '封鎖', de: 'Blockieren', it: 'Blocca', ko: '차단' })) {
    await worker.evaluate(async lang => { await chrome.storage.sync.set({ lang }); }, lang);
    await page.waitForFunction(expected => document.querySelector('#action').textContent === expected, expected);
    check(true, lang + ' contextual translation');
  }
  await worker.evaluate(async () => { await chrome.storage.sync.set({ lang: 'en' }); });
  await page.waitForFunction(() => document.querySelector('#action').textContent === 'Block');
  check(true, 'English selection restores original without reload');
  check(navigations === 0, 'language switches do not navigate or reload');
  check(await page.locator('#query').inputValue() === 'unfinished form', 'language switches preserve input values');
  await worker.evaluate(async () => { await chrome.storage.sync.set({ lang: 'zh-CN' }); });
  await page.waitForFunction(() => document.querySelector('#action').textContent === '阻止');
  const reports = await context.newPage(); reports.on('pageerror', e => errors.push(String(e)));
  await reports.goto(base + '/reports/report.html');
  await reports.waitForFunction(() => document.querySelectorAll('#coverage tr').length === 35);
  check(true, 'coverage matrix includes every component/language combination');
  await reports.selectOption('#uilang', 'en');
  check((await reports.locator('#coverage').textContent()).includes('Pending validation'), 'unverified coverage is explicitly marked');
  await reports.locator('#lookup button').click();
  await reports.waitForFunction(() => document.querySelector('#lookupResult').textContent.includes('HyperArmor'));
  check((await reports.locator('#lookupResult').textContent()).includes('阻止'), 'terminology lookup distinguishes context override');
  check((await reports.locator('#lookupResult').textContent()).includes('Pending validation'), 'terminology is not falsely certified as human reviewed');
  await reports.close();
  const popup = await context.newPage(); popup.on('pageerror', e => errors.push(String(e)));
  await popup.goto(base + '/popup/popup.html');
  await popup.waitForFunction(() => document.querySelector('#lang').options.length === 6);
  for (const lang of ['en', 'zh-CN', 'zh-TW', 'de', 'it', 'ko']) {
    await popup.selectOption('#uilang', lang);
    check((await popup.locator('#updateDictionary').textContent()).length > 3, lang + ' popup localized');
  }
  await popup.selectOption('#uilang', 'zh-CN');
  await popup.click('#dump');
  await popup.waitForFunction(() => document.querySelector('#exportDialog').open);
  const preview = await popup.locator('#exportPreview').inputValue();
  check(!preview.includes('esxi01.customer.invalid') && !preview.includes('0090740208'), 'export preview minimizes identifiers');
  check(JSON.parse(preview).total > 0, 'collection reaches persistent worker');
  check(JSON.parse(preview).entries.some(e => e.contexts?.some(c => c.language && c.programVersion === programVersion && c.dictionaryVersion)), 'feedback carries language and program/dictionary versions');
  await popup.click('#cancelExport');
  await popup.click('#clear');
  check(Object.keys(await worker.evaluate(async () => (await chrome.storage.local.get('missingTerms')).missingTerms)).length === 0, 'clear works through background');
  // Stub only worker CDN requests with delayed local responses, never the real network.
  await worker.evaluate(() => {
    const originalFetch = fetch; let delayed = false;
    globalThis.fetch = async (url, options) => {
      if (!String(url).includes('jsdelivr.net')) return originalFetch(url, options);
      if (!delayed) { delayed = true; await new Promise(resolve => { globalThis.releaseTestDownload = resolve; }); }
      return originalFetch(chrome.runtime.getURL(String(url).endsWith('langs.signed.json') ? 'langs.signed.json' : 'dict.zh-CN.json'));
    };
  });
  // Start from the extension page, close it while the worker downloads, reopen to observe completion.
  await popup.click('#updateDictionary');
  await popup.waitForFunction(() => document.querySelector('#updateDictionary').disabled);
  await popup.close();
  await worker.evaluate(() => globalThis.releaseTestDownload());
  const reopened = await context.newPage(); await reopened.goto(base + '/popup/popup.html');
  await reopened.waitForFunction(() => document.querySelector('#updateStatus').textContent.includes('3.4.48'));
  check(!(await reopened.locator('#updateDictionary').isDisabled()), 'background update completed after popup closed');
  check((await reopened.locator('#extensionVersion').textContent()).includes(programVersion), 'reopened popup has current program version');
  check(errors.length === 0, 'no page script errors: ' + errors.join('; '));
  console.log('Browser integration checks passed: ' + checks);
} finally {
  if (finishRemote) finishRemote();
  await context.close(); await rm(profile, { recursive: true, force: true });
}
