// Popup: 读取/保存配置(启用开关 + 主机白名单 + 语言),并通知当前标签页应用。
// UI language and translation language are independent.
const hostsEl = document.getElementById('hosts');
const statusEl = document.getElementById('status');
const collectEl = document.getElementById('collect');
const langEl = document.getElementById('lang');
const { t, resolve } = window.ROSETTA_I18N;
const uiLangEl = document.getElementById('uilang');

// 界面语言是独立设置,与「翻译语言包」解耦:用右上角选择器切换(en / zh-CN / zh-TW / de / it / ko)。
// 首次打开默认跟随浏览器语言,无匹配则英文。
let ui = 'en';

// 把 [data-i18n] 元素按当前界面语言渲染,并同步选择器与原文选项
function applyUi() {
  document.documentElement.lang = ui;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(ui, el.getAttribute('data-i18n'));
  });
  // 捐赠通道按界面语言切换:简体中文用微信赞赏码(PayPal 大陆不可用),其它语言用 PayPal
  const isCN = ui === 'zh-CN';
  const paypalEl = document.getElementById('donatePaypal');
  const wechatEl = document.getElementById('donateWechat');
  if (paypalEl) paypalEl.hidden = isCN;
  if (wechatEl) wechatEl.hidden = !isCN;
  if (uiLangEl) {
    uiLangEl.value = ui;
    uiLangEl.title = t(ui, 'uiTip');
  }
  const orig = langEl.querySelector('option[value="en"]');
  if (orig) orig.textContent = t(ui, 'langOriginal'); // 「英文原文」选项随界面语言刷新
  refreshOffHint();
  showDict(lastDictInfo); // 语言切换时用最近一次信息重渲(来源词本地化)
}

// 当前页词典信息(语言·版本·条数·来源),供测试机确认「在用哪版词典」
let lastDictInfo = null;
function srcLabel(from) {
  return from === 'bundled'
    ? t(ui, 'srcBundled')
    : from === 'cache'
      ? t(ui, 'srcCache')
      : from === 'cdn'
        ? t(ui, 'srcCdn')
        : '—';
}
const OFFLINE_PACK_URL =
  'https://github.com/vcf-rosetta/vcf-rosetta/releases/latest/download/vcf-rosetta-offline.zip';
function showDict(info) {
  lastDictInfo = info;
  drawState(info);
  const original = document.getElementById('originalMode');
  if (original) {
    original.disabled = !info?.count || info.lang !== langEl.value || langEl.value === 'en';
    original.querySelector('span').textContent = t(
      ui,
      info?.originalMode ? 'resumeTranslation' : 'showOriginal',
    );
  }
  const el = document.getElementById('dictInfo');
  if (!el) return;
  // 词典彻底取不到(所有 CDN 不可达且无缓存):明确告知 + 给出离线包出路,不再静默显示"—"
  if (langEl.value === 'en') {
    el.textContent = t(ui, 'dictOff');
    return;
  }
  if (info?.loading) {
    el.textContent = t(ui, 'dictLoading');
    return;
  }
  if (info?.failed && !info.count) {
    el.textContent = '';
    el.append(document.createTextNode(t(ui, 'dictFailed') + ' '));
    const a = document.createElement('a');
    a.href = OFFLINE_PACK_URL;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = t(ui, 'dictFailedLink');
    el.append(a);
    return;
  }
  if (!info || info.lang !== langEl.value || !info.count) {
    el.textContent = t(ui, 'dictNotConsole');
    return;
  }
  el.textContent = info.lang + '  v' + info.version;
  const line = document.createElement('span');
  line.className = 'entryCount';
  line.textContent = info.count.toLocaleString(ui) + ' ' + t(ui, 'dictTerms') + ' · ' + srcLabel(info.from);
  el.append(line);
}
// Only the top frame owns popup state. Ignore late replies to an older selection.
let queryId = 0,
  pollTimer;
async function queryDict() {
  const id = ++queryId;
  clearTimeout(pollTimer);
  const selected = langEl.value;
  try {
    const tab = await activeTab();
    if (tab?.id == null) throw new Error('tab');
    const started = Date.now();
    async function poll() {
      if (id !== queryId || selected !== langEl.value) return;
      const info = await chrome.tabs
        .sendMessage(tab.id, { type: 'VC_DICT_INFO' }, { frameId: 0 })
        .catch(() => null);
      if (id !== queryId || selected !== langEl.value) return;
      if (info && (info.loading || info.selected !== selected) && Date.now() - started < 95000) {
        showDict({ loading: true });
        pollTimer = setTimeout(poll, 350);
      } else showDict(info);
    }
    await poll();
  } catch (_) {
    if (id === queryId) showDict(null);
  }
}

// 翻译语言为 en(原文/不翻译)时,给出醒目提示,消除「记住了站点却没翻译」的困惑
function refreshOffHint() {
  const el = document.getElementById('offHint');
  if (!el) return;
  el.hidden = langEl.value !== 'en';
}

// 右上角界面语言选择器:切换 en / zh-CN / zh-TW / de / it / ko,独立持久化(uiLang),不动翻译语言包
uiLangEl.addEventListener('change', async () => {
  ui = resolve(uiLangEl.value);
  await chrome.storage.sync.set({ uiLang: ui });
  statusEl.textContent = '';
  applyUi();
});

// 检测某语言词库是否扩展内置(离线包):本地资源 fetch 命中即“现成可用”,无需联网下载。
// 只读响应头、不消费 body(本地资源,几乎零开销)。
async function isBundled(code) {
  try {
    const r = await fetch(chrome.runtime.getURL('dict.' + code + '.json'));
    if (r.body && r.body.cancel)
      try {
        r.body.cancel();
      } catch (e) {
        /* ignore */
      }
    return r.ok;
  } catch (e) {
    return false;
  }
}

// 从 langs.json 填充语言下拉:首项为「英文原文(不翻译)」。已具备(内置/已缓存)的语言直接列出;
// 仅“联网包里尚未下载”的语言才标 ⬇。离线部署因词库已内置,全部干净无下载标记,界面更简洁。
async function populateLanguages(selected) {
  let langs = {};
  try {
    const j = await (await fetch(chrome.runtime.getURL('langs.json'))).json();
    if (j && j.languages) langs = j.languages;
  } catch (e) {
    /* 用兜底 */
  }
  const codes = Object.keys(langs);
  // Do not load five dictionary bodies and the feedback database to draw a menu.
  const available = await Promise.all(
    codes.map(
      async (code) =>
        (await isBundled(code)) || (await chrome.storage.local.getBytesInUse('dict:' + code)) > 0,
    ),
  );
  langEl.innerHTML = '';

  const orig = document.createElement('option');
  orig.value = 'en';
  orig.textContent = t(ui, 'langOriginal');
  langEl.appendChild(orig);

  codes.forEach((code, i) => {
    const meta = langs[code];
    const have = available[i];
    const opt = document.createElement('option');
    opt.value = code;
    opt.textContent = `${meta.name}${meta.english ? ' (' + meta.english + ')' : ''}${have ? '' : ' ⬇'}`;
    langEl.appendChild(opt);
  });
  langEl.value = selected || 'en';
}

chrome.storage.sync.get({ enabled: true, hosts: [], collect: false, lang: 'en', uiLang: '' }, async (cfg) => {
  // 已保存则用保存值(归一化),否则首次跟随浏览器语言
  ui = cfg.uiLang ? resolve(cfg.uiLang) : window.ROSETTA_I18N.detect();
  hostsEl.value = (cfg.hosts || []).join('\n');
  collectEl.checked = !!cfg.collect;
  await populateLanguages(cfg.lang || 'en');
  applyUi();
  queryDict(); // 拉取当前页正在用的词典信息
});

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function currentHostname() {
  const tab = await activeTab();
  try {
    const url = new URL(tab.url);
    if (url.protocol !== 'https:' || url.hostname === 'chromewebstore.google.com') return '';
    return globalThis.__vcLib.normalizeHost(url.hostname);
  } catch (_) {
    return '';
  }
}

// ➕ 添加当前站点并启用:把当前页 IP/域名加入强制启用列表(不可变:新数组)
document.getElementById('addCurrent').addEventListener('click', async () => {
  const host = await currentHostname();
  if (!host) {
    statusEl.textContent = t(ui, 'notTranslatable');
    return;
  }
  const list = parseHosts();
  if (!list) return;
  if (list.includes(host)) {
    statusEl.textContent = t(ui, 'already', host);
    return;
  }
  await saveHosts([...list, host]);
});

// ➖ 移除当前站点:从强制启用列表删除当前页地址(不可变:filter 出新数组)
document.getElementById('removeCurrent').addEventListener('click', async () => {
  const host = await currentHostname();
  if (!host) {
    statusEl.textContent = t(ui, 'cantIdentify');
    return;
  }
  const list = parseHosts();
  if (!list) return;
  if (!list.includes(host)) {
    statusEl.textContent = t(ui, 'notInList', host);
    return;
  }
  await saveHosts(list.filter((h) => h !== host));
});

// 「全部 VMware skill 与安装」:打开扩展的详细配置页(options),展示 skill 家族与安装命令。
const openSkillsEl = document.getElementById('openSkills');
if (openSkillsEl) {
  openSkillsEl.addEventListener('click', (e) => {
    e.preventDefault();
    if (chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
    else chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html') });
  });
}

langEl.addEventListener('change', async () => {
  const lang = langEl.value;
  refreshOffHint();
  showDict({ loading: true });
  try {
    await chrome.storage.sync.set({ lang });
    if (langEl.value !== lang) return;
    statusEl.textContent = t(ui, 'siteSaved');
  } catch (_) {
    if (langEl.value !== lang) return;
    langEl.value = (await chrome.storage.sync.get({ lang: 'en' })).lang;
    refreshOffHint();
    statusEl.textContent = t(ui, 'saveFailed');
  }
  queryDict();
});

async function flushFeedback() {
  const result = await chrome.runtime.sendMessage({ type: 'VC_MISSING_FLUSH' });
  if (!result?.ok) throw new Error('feedback');
}
collectEl.addEventListener('change', async () => {
  const collect = collectEl.checked;
  collectEl.disabled = true;
  try {
    // A storage error must never prevent the user from stopping collection.
    let flushFailed = false;
    if (!collect)
      await flushFeedback().catch(() => {
        flushFailed = true;
      });
    await chrome.storage.sync.set({ collect });
    statusEl.textContent = '';
    if (flushFailed) statusEl.textContent = t(ui, 'feedbackFailed');
  } catch (_) {
    collectEl.checked = !collect;
    statusEl.textContent = t(ui, 'saveFailed');
  } finally {
    collectEl.disabled = false;
  }
});

// Export only to a local file, with a review step and no host/title metadata.
let exportPayload = null;
const exportDialog = document.getElementById('exportDialog');
document.getElementById('dump').addEventListener('click', async () => {
  try {
    await flushFeedback();
    exportPayload = await chrome.runtime.sendMessage({ type: 'VC_MISSING_EXPORT' });
    exportPayload.report = {
      environmentVersion: document.getElementById('feedbackEnvironment').value,
      reproduction: globalThis.__vcLib.redactTerm(document.getElementById('feedbackSteps').value),
    };
    if (!Array.isArray(exportPayload.entries)) throw new Error('export');
    document.getElementById('exportPreview').value = JSON.stringify(exportPayload, null, 2);
    exportDialog.showModal();
    const preview = document.getElementById('exportPreview');
    preview.setSelectionRange(0, 0);
    preview.scrollTop = 0;
  } catch (_) {
    statusEl.textContent = t(ui, 'feedbackFailed');
  }
});
document.getElementById('cancelExport').addEventListener('click', () => exportDialog.close());
document.getElementById('downloadJson').addEventListener('click', () => {
  if (!exportPayload) return;
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'vc-missing-' + exportPayload.total + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  exportDialog.close();
  statusEl.textContent = t(ui, 'exported', exportPayload.total);
});
document.getElementById('doClear').addEventListener('click', async () => {
  try {
    const result = await chrome.runtime.sendMessage({ type: 'VC_MISSING_CLEAR' });
    if (!result?.ok) throw new Error('clear');
    statusEl.textContent = t(ui, 'cleared');
  } catch (_) {
    statusEl.textContent = t(ui, 'feedbackFailed');
  }
});
function parseHosts() {
  const lines = hostsEl.value
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  const hosts = lines.map(globalThis.__vcLib.normalizeHost);
  if (hosts.some((host) => !host)) {
    statusEl.textContent = t(ui, 'hostInvalid');
    return null;
  }
  return [...new Set(hosts)];
}
let hostTimer;
async function saveHosts(hosts = parseHosts()) {
  clearTimeout(hostTimer);
  if (!hosts) return;
  const editing = hostsEl.value;
  try {
    await chrome.storage.sync.set({ enabled: true, hosts });
    if (editing === hostsEl.value && document.activeElement !== hostsEl) hostsEl.value = hosts.join('\n');
    drawSite();
    statusEl.textContent = t(ui, 'siteSaved');
    queryDict();
  } catch (_) {
    statusEl.textContent = t(ui, 'saveFailed');
  }
}
hostsEl.addEventListener('input', () => {
  clearTimeout(hostTimer);
  hostTimer = setTimeout(() => saveHosts(), 600);
});
hostsEl.addEventListener('change', () => saveHosts());

window.ROSETTA_UPDATES.mount(() => ui);

document.getElementById('originalMode').addEventListener('click', async () => {
  const tab = await activeTab();
  if (tab?.id == null) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'VC_ORIGINAL_MODE', on: !lastDictInfo?.originalMode });
    queryDict();
  } catch (_) {
    statusEl.textContent = t(ui, 'dictNotConsole');
  }
});
document
  .getElementById('reports')
  .addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('reports/report.html') }));

// Navigation, current site and status.
const byId = (id) => document.getElementById(id);
const panels = [...document.querySelectorAll('[role="tabpanel"]')];
const tabs = [...document.querySelectorAll('[role="tab"]')];
const manage = byId('manage');
let site = '';
function drawSite() {
  const added = hostsEl.value.split('\n').some((h) => h && __vcLib.normalizeHost(h) === site);
  byId('hostName').textContent = site || t(ui, 'cantIdentify');
  byId('hostName').title = site;
  byId('removeCurrent').hidden = !added || !site;
  byId('addCurrent').hidden = added || !site;
  manage.querySelector('span').textContent = t(
    ui,
    manage.getAttribute('aria-expanded') === 'true' ? 'backHome' : 'siteList',
  );
}
manage.addEventListener('click', () => {
  const open = manage.getAttribute('aria-expanded') !== 'true';
  if (!open && !parseHosts()) {
    hostsEl.focus();
    return;
  }
  manage.setAttribute('aria-expanded', String(open));
  byId('singleSite').hidden = open;
  byId('editSites').hidden = !open;
  if (open) hostsEl.focus();
  drawSite();
});
currentHostname().then((value) => {
  site = value;
  drawSite();
});
function selectView(name, focus = false) {
  const about = name === 'aboutPanel';
  byId('aboutPanel').hidden = !about;
  document.querySelector('footer').hidden = about;
  document.querySelector('nav').hidden = about;
  statusEl.textContent = '';
  panels.forEach((p) => {
    p.hidden = p.id !== name;
  });
  tabs.forEach((tab) => {
    const active = tab.getAttribute('aria-controls') === name;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    if (active && focus) tab.focus();
  });
  if (about) byId('aboutClose').focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => selectView(tab.getAttribute('aria-controls')));
  tab.addEventListener('keydown', (event) => {
    const index = {
      ArrowRight: (i + 1) % tabs.length,
      ArrowLeft: (i + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (index === undefined) return;
    event.preventDefault();
    selectView(tabs[index].getAttribute('aria-controls'), true);
  });
});
byId('about').addEventListener('click', () => selectView('aboutPanel'));
byId('aboutClose').addEventListener('click', () => selectView('home', true));
const confirmClear = byId('confirmClear');
byId('clear').addEventListener('click', () => confirmClear.showModal());
byId('cancelClear').addEventListener('click', () => confirmClear.close());
byId('doClear').addEventListener('click', () => confirmClear.close());
const products = {
  hyperarmor: 'HyperArmor',
  vcenter: 'vCenter',
  nsx: 'NSX',
  'aria-ops': 'VCF Operations',
  'aria-automation': 'Automation',
  sddc: 'SDDC Manager',
  log: 'Operations for Logs',
};
function drawState(info) {
  const live = !!info?.count && info.lang === langEl.value && langEl.value !== 'en';
  const state = byId('state');
  state.dataset.status = live ? (info.originalMode ? 'paused' : 'active') : 'standby';
  state.textContent = live
    ? [products[info.component], t(ui, info.originalMode ? 'original' : 'active')].filter(Boolean).join(' · ')
    : info?.loading
      ? t(ui, 'dictLoading')
      : t(ui, 'standby');
  const unavailable = byId('unavailable');
  unavailable.hidden = langEl.value === 'en' || live || !!info?.loading;
  unavailable.textContent = info?.failed ? t(ui, 'dictFailed') : t(ui, 'dictNotConsole');
  if (info?.failed) {
    const link = document.createElement('a');
    link.href = OFFLINE_PACK_URL;
    link.textContent = t(ui, 'dictFailedLink');
    link.target = '_blank';
    link.rel = 'noopener';
    unavailable.append(' ', link);
  }
  byId('originalMode').hidden = !live && !info?.loading;
  byId('feedbackSteps').placeholder = t(ui, 'stepsHint');
  uiLangEl.setAttribute('aria-label', t(ui, 'uiTip'));
  drawSite();
}
