// Real Chromium, a fresh isolated profile and synthetic HTTPS consoles. No vCenter access.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { launchExtension, programVersion, dictionary, sourceFile } from './browser-fixture.mjs';
const { context, close } = await launchExtension(chromium, process.argv.includes('--archive') ? 'offline' : 'source');
const errors = [], network = [];
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; console.log('PASS ' + label); };
await context.route('https://**/*', async route => {
  const url = route.request().url();
  if (url.includes('jsdelivr.net')) {
    network.push(url);
    return route.abort();
  }
  const frame = new URL(url).pathname === '/frame';
  const news = new URL(url).hostname === 'news.fixture.invalid';
  await route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>${news ? 'News about vCenter' : frame ? '' : 'HyperArmor'}</title>
    <div id="root"><span id="action">Block</span><span id="allow">Allow</span><span id="data">Datastore</span>
    <input id="query" placeholder="Block" value="customer supplied text"><div id="edit" contenteditable="true">Block</div>
    <span id="missing">Investigate host esxi01.customer.invalid license 0012345678</span><div id="shadow"></div></div>
    ${frame || news ? '' : '<iframe src="/frame"></iframe>'}
    <script>document.querySelector('#shadow').attachShadow({mode:'open'}).innerHTML='<span id="shadowAction">Block</span>';</script>` });
});
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const base = 'chrome-extension://' + new URL(worker.url()).hostname;
  const activeId = () => worker.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id);
  const info = id => worker.evaluate(id => chrome.tabs.sendMessage(id, { type: 'VC_DICT_INFO' }, { frameId: 0 }), id);
  await worker.evaluate(async () => { await chrome.storage.sync.clear(); await chrome.storage.local.clear(); await chrome.storage.sync.set({ enabled: true, lang: 'zh-CN', collect: true, uiLang: 'zh-CN', hosts: [] }); });
  const page = await context.newPage(); page.on('pageerror', e => errors.push(String(e)));
  await page.goto('https://vc.fixture.invalid/ui');
  const consoleId = await activeId();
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
  await page.evaluate(() => {
    const edit = document.querySelector('#edit');
    edit.firstChild.nodeValue = 'Allow';
    edit.insertAdjacentHTML('beforeend', '<span title="Block">Block</span><b>Private draft sentinel</b>');
    edit.firstElementChild.title = 'Allow';
    document.querySelector('#root').insertAdjacentHTML('beforeend',
      '<pre id="log">Boot</pre><select id="form"><option>Block</option><option value="allow">Allow</option></select>' +
      '<section translate="no"><span id="protected">Block</span></section>');
    document.querySelector('#log').firstChild.nodeValue = 'Allow';
    document.querySelector('#action').firstChild.nodeValue = 'Block:';
  });
  await page.waitForFunction(() => document.querySelector('#form').lastElementChild.textContent === '允许');
  check(await page.locator('#edit').textContent() === 'AllowBlockPrivate draft sentinel' &&
        await page.locator('#edit span').getAttribute('title') === 'Allow', 'live edits and nested attributes stay untouched');
  check(await page.locator('#form').inputValue() === 'Block', 'implicit option values stay unchanged');
  check(await page.locator('#log').textContent() === 'Allow' && await page.locator('#protected').textContent() === 'Block', 'dynamic protected subtrees stay untouched');
  check(await page.locator('#action').textContent() === '阻止:', 'security terminology survives punctuation');
  await page.evaluate(() => { document.querySelector('#action').firstChild.nodeValue = 'Allow'; });
  await page.waitForFunction(() => document.querySelector('#action').textContent === '允许');
  await page.evaluate(() => { const root = document.createElement('div'); root.id = 'bulk'; root.innerHTML = '<span>Block</span>'.repeat(6000); document.querySelector('#root').append(root); });
  await page.waitForFunction(() => [...document.querySelectorAll('#bulk span')].every(n => n.textContent === '阻止'));
  check(true, '6000-node table drains bounded translation queue');
  await page.locator('#bulk').evaluate(el => el.remove());
  check(network.length === 0, 'offline bundle performs no CDN requests');
  const news = await context.newPage(); await news.goto('https://news.fixture.invalid/ui');
  const newsId = await activeId();
  await worker.evaluate(async id => {
    // document_idle can occur after the navigation's load event.
    for (let attempt = 0; attempt < 100; attempt++) {
      const info = await chrome.tabs.sendMessage(id, { type: 'VC_DICT_INFO' }, { frameId: 0 }).catch(() => null);
      if (info?.selected === 'zh-CN' && !info.loading) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('News tab did not finish initial activation check');
  }, newsId);
  await news.evaluate(() => { document.querySelector('#missing').textContent = 'Unrelated news sentinel'; });
  await worker.evaluate(async id => {
    await chrome.tabs.sendMessage(id, { type: 'VC_ORIGINAL_MODE', on: false }).catch(() => {});
    await chrome.tabs.sendMessage(id, { type: 'VC_FLUSH_MISSING' });
  }, newsId);
  check((await info(newsId)).count === 0, 'original mode cannot activate an unrelated site');
  check(await news.locator('#action').textContent() === 'Block', 'news page mentioning vCenter does not activate');
  check(await worker.evaluate(async () => !JSON.stringify((await chrome.storage.local.get('missingTerms')).missingTerms).includes('Unrelated news sentinel')),
        'unrelated pages do not submit feedback');
  await news.fill('#query', 'unsaved form');
  await worker.evaluate(() => chrome.storage.sync.set({ hosts: ['news.fixture.invalid'] }));
  await news.waitForFunction(() => document.querySelector('#data').textContent !== 'Datastore');
  await news.evaluate(() => {
    document.title = 'VMware HyperArmor';
    document.querySelector('#action').firstChild.nodeValue = 'Allow';
  });
  await news.waitForFunction(() => document.querySelector('#action').textContent === '允许');
  await news.evaluate(() => { document.querySelector('#action').firstChild.nodeValue = 'Block'; });
  await news.waitForFunction(() => document.querySelector('#action').textContent === '阻止');
  check(true, 'late product titles update security terminology on an allowlisted SPA');
  await news.evaluate(() => { document.title = 'News about vCenter'; });
  await worker.evaluate(() => chrome.storage.sync.set({ hosts: [] }));
  await news.waitForFunction(() => document.querySelector('#data').textContent === 'Datastore');
  check((await info(newsId)).count === 0 && await news.inputValue('#query') === 'unsaved form', 'allowlist changes apply and restore a page without reloading');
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
  await page.evaluate(() => {
    const f = document.createElement('iframe');
    f.id = 'late';
    f.src = '/frame';
    document.body.append(f);
  });
  await page.frameLocator('#late').locator('#action').waitFor();
  await page.evaluate(() => { document.querySelector('#action').firstChild.nodeValue = 'Block'; });
  await original(false);
  await page.waitForFunction(() => document.querySelector('#action').textContent === '阻止');
  await page.waitForFunction(() => document.querySelector('#late').contentDocument.querySelector('#action')?.textContent === '阻止');
  await page.locator('#late').evaluate(el => el.remove());
  check(true, 'an iframe opened while paused can resume translation');
  check(true, 'resume respects application changes made while paused');
  for (const [lang, expected] of Object.entries({ 'zh-TW': '封鎖', de: 'Blockieren', it: 'Blocca', ko: '차단' })) {
    await worker.evaluate(async lang => { await chrome.storage.sync.set({ lang }); }, lang);
    await page.waitForFunction(expected => document.querySelector('#action').textContent === expected, expected);
    check(true, lang + ' contextual translation');
  }
  await worker.evaluate(async () => { await chrome.storage.sync.set({ lang: 'en' }); });
  await page.waitForFunction(() => document.querySelector('#action').textContent === 'Block');
  check(true, 'English selection restores original without reload');
  check((await info(consoleId)).count === 0, 'English clears active dictionary state');
  await worker.evaluate(async () => {
    const load = ROSETTA_DICTIONARY.load;
    let started;
    globalThis.slowLoad = new Promise(resolve => { started = resolve; });
    const gate = new Promise(resolve => { globalThis.resumeSlowLoad = resolve; });
    ROSETTA_DICTIONARY.load = async (...args) => {
      ROSETTA_DICTIONARY.load = load;
      started();
      await gate;
      return load(...args);
    };
    await chrome.storage.sync.set({ lang: 'de' });
  });
  await worker.evaluate(async () => {
    let timer;
    try {
      await Promise.race([globalThis.slowLoad, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Slow dictionary never requested')), 10000);
      })]);
      await chrome.storage.sync.set({ lang: 'it' });
    } finally { clearTimeout(timer); }
  });
  await page.waitForFunction(() => document.querySelector('#action').textContent === 'Blocca');
  await worker.evaluate(async () => {
    const pending = downloads.get('de').promise;
    globalThis.resumeSlowLoad();
    await pending;
  });
  await page.evaluate(() => { document.querySelector('#action').firstChild.nodeValue = 'Allow'; });
  await page.waitForFunction(() => document.querySelector('#action').textContent === 'Consenti');
  check((await info(consoleId)).lang === 'it', 'late download cannot override the most recent language');
  await page.evaluate(() => { document.querySelector('#action').firstChild.nodeValue = 'Block'; });
  check(navigations === 0, 'language switches do not navigate or reload');
  check(await page.locator('#query').inputValue() === 'unfinished form', 'language switches preserve input values');
  await worker.evaluate(async () => { await chrome.storage.sync.set({ lang: 'zh-CN' }); });
  await page.waitForFunction(() => document.querySelector('#action').textContent === '阻止');
  const reports = await context.newPage(); reports.on('pageerror', e => errors.push(String(e)));
  await reports.goto(base + '/reports/report.html');
  const cells = JSON.parse(await sourceFile('data/coverage.json')).rows;
  await reports.waitForFunction(n => document.querySelectorAll('#coverage button').length === n, cells.length);
  check(await reports.locator('#coverage tr').count() * 5 === cells.length,
    'coverage groups all five languages by component and console version');
  for (const status of ['field-partial', 'feedback', 'pending']) {
    const expected = cells.filter(cell => cell.status === status).length;
    check(await reports.locator('#coverage button[data-status="' + status + '"]').count() === expected,
      'community map preserves ' + status + ' evidence');
  }
  const cell = reports.locator('button[data-key="nsx|9.1.2|de"]');
  const contribute = reports.locator('#contribute');
  const blank = await contribute.getAttribute('href');
  const beforeSelection = await cell.getAttribute('data-status');
  await cell.press('Space');
  const link = new URL(await contribute.getAttribute('href'));
  assert.equal(link.origin + link.pathname, 'https://github.com/vcf-rosetta/vcf-rosetta/issues/new');
  assert.deepEqual([...link.searchParams], [
    ['template', 'i18n-contribution.yml'], ['title', '[i18n] NSX 9.1.2 · de'], ['lang', 'de'], ['context', 'NSX 9.1.2'],
  ]);
  check((await cell.getAttribute('aria-pressed')) === 'true' && await cell.getAttribute('data-status') === beforeSelection,
    'selection creates a metadata-only feedback URL and never changes field evidence');
  await reports.click('#showRules');
  check(await reports.locator('#rules').isVisible(), 'map explains review rules');
  for (const lang of ['zh-TW', 'de', 'it', 'ko', 'zh-CN', 'en']) {
    await reports.selectOption('#uilang', lang);
    await reports.waitForFunction(lang => document.documentElement.lang === lang, lang);
    check((await contribute.getAttribute('href')) === link.href &&
      (await reports.locator('#legend span').count()) === 3 &&
      (await reports.locator('#target').textContent()).includes('NSX 9.1.2'), lang + ' map keeps the selected feedback target');
  }
  check((await reports.locator('#coverage button[data-status="pending"]').first().getAttribute('aria-label')).includes('Awaiting reports'),
    'unconfirmed coverage has an accessible label');
  await reports.click('#unselect');
  check((await contribute.getAttribute('href')) === blank && !(await reports.locator('#coverage [aria-pressed="true"]').count()),
    'clearing the selection restores the generic form');
  await reports.click('#tab-termsPage');
  await reports.locator('#lookup button').click();
  await reports.waitForFunction(() => document.querySelector('#lookupResult').textContent.includes('HyperArmor'));
  check((await reports.locator('#lookupResult').textContent()).includes('阻止'), 'terminology lookup distinguishes context override');
  check((await reports.locator('#lookupResult').textContent()).includes('Pending validation'), 'terminology is not falsely certified as human reviewed');
  await reports.close();
  const popup = await context.newPage(); popup.on('pageerror', e => errors.push(String(e)));
  // A test tab has no popup owner. Point active-tab queries at the actual console.
  await popup.addInitScript(id => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = opts => opts.active ? Promise.resolve([{ id, url: 'https://vc.fixture.invalid/ui' }]) : query(opts);
  }, consoleId);
  await popup.goto(base + '/popup/popup.html');
  await popup.waitForFunction(() => document.querySelector('#lang').options.length === 6);
  for (const lang of ['en', 'zh-CN', 'zh-TW', 'de', 'it', 'ko']) {
    await popup.selectOption('#uilang', lang);
    check((await popup.locator('#updateDictionary').textContent()).length > 3, lang + ' popup localized');
  }
  await popup.selectOption('#uilang', 'zh-CN');
  await popup.waitForFunction(() => !document.querySelector('#originalMode').disabled);
  await popup.click('#originalMode');
  await page.waitForFunction(() => document.querySelector('#action').textContent === 'Block');
  await popup.waitForFunction(() => document.querySelector('#originalMode span').textContent === ROSETTA_I18N.t('zh-CN', 'resumeTranslation'));
  await popup.click('#originalMode');
  await page.waitForFunction(() => document.querySelector('#action').textContent === '阻止');
  check(true, 'popup controls the top console and resumes without reloading');
  await popup.click('#tab-feedback');
  await page.evaluate(() => {
    document.querySelector('#missing').textContent = 'Last minute feedback sentinel';
    const child = document.querySelector('iframe').contentDocument;
    child.querySelector('#missing').textContent = 'Nested feedback sentinel';
    child.querySelector('#action').firstChild.nodeValue = 'Allow';
    document.querySelector('#action').firstChild.nodeValue = 'Allow';
  });
  await page.waitForFunction(() => document.querySelector('#action').textContent === '允许');
  await page.waitForFunction(() => document.querySelector('iframe').contentDocument.querySelector('#action').textContent === '允许');
  await popup.uncheck('#collect');
  await popup.waitForFunction(async () => !(await chrome.storage.sync.get('collect')).collect);
  await popup.click('#dump');
  await popup.waitForFunction(() => document.querySelector('#exportDialog').open);
  const preview = await popup.locator('#exportPreview').inputValue();
  check(!preview.includes('Private draft sentinel'), 'unfinished edits never enter the export');
  check(preview.includes('Nested feedback sentinel'), 'opt-out waits for pending feedback from nested frames');
  check(preview.includes('Last minute feedback sentinel'), 'opt-out flushes pending feedback before stopping collection');
  check(!preview.includes('esxi01.customer.invalid') && !preview.includes('0012345678'), 'export preview minimizes identifiers');
  check(JSON.parse(preview).total > 0, 'collection reaches persistent worker');
  check(JSON.parse(preview).entries.some(e => e.contexts?.some(c => c.language && c.programVersion === programVersion && c.dictionaryVersion)), 'feedback carries language and program/dictionary versions');
  await popup.click('#cancelExport');
  await popup.click('#clear');
  check(await popup.locator('#confirmClear').isVisible(), 'clear requires confirmation');
  await popup.click('#doClear');
  await popup.waitForFunction(async () => Object.keys((await chrome.storage.local.get('missingTerms')).missingTerms).length === 0);
  check(Object.keys(await worker.evaluate(async () => (await chrome.storage.local.get('missingTerms')).missingTerms)).length === 0, 'clear works through background');
  // Stub only worker CDN requests with delayed local responses, never the real network.
  await worker.evaluate(signed => {
    const originalFetch = fetch;
    let started;
    globalThis.downloadStarted = new Promise(resolve => { started = resolve; });
    const hold = new Promise(resolve => { globalThis.releaseTestDownload = resolve; });
    globalThis.fetch = async (url, options) => {
      if (!String(url).includes('jsdelivr.net')) return originalFetch(url, options);
      started();
      await hold;
      if (String(url).endsWith('langs.signed.json')) return new Response(signed);
      return originalFetch(chrome.runtime.getURL('dict.zh-CN.json'));
    };
  }, await sourceFile('langs.signed.json'));
  // Start from the extension page, close it while the worker downloads, reopen to observe completion.
  await popup.click('#tab-updates');
  await popup.click('#updateDictionary');
  await worker.evaluate(async () => {
    let timer;
    try {
      await Promise.race([globalThis.downloadStarted, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Worker never started the CDN request')), 10000);
      })]);
    } finally { clearTimeout(timer); }
  });
  check(await worker.evaluate(async () => (await chrome.storage.local.get('updateJob')).updateJob.state === 'running'),
        'worker started the download before closing the popup');
  await popup.close();
  await worker.evaluate(() => globalThis.releaseTestDownload());
  const reopened = await context.newPage(); await reopened.goto(base + '/popup/popup.html');
  await reopened.click('#tab-updates');
  await reopened.waitForFunction(version => document.querySelector('#updateStatus').textContent.includes(version) &&
    !document.querySelector('#updateDictionary').disabled, dictionary.version);
  check(await worker.evaluate(async expected => {
    const stored = await chrome.storage.local.get(['updateJob', 'dict:zh-CN']);
    return stored.updateJob.state === 'done' && stored['dict:zh-CN']?.sha256 === expected.sha256;
  }, dictionary), 'manual update stores the verified dictionary rather than falling back');
  check(!(await reopened.locator('#updateDictionary').isDisabled()), 'background update completed after popup closed');
  check((await reopened.locator('#extensionVersion').textContent()).includes(programVersion), 'reopened popup has current program version');
  check(errors.length === 0, 'no page script errors: ' + errors.join('; '));
  console.log('Browser integration checks passed: ' + checks);
} finally {
  await close();
}
