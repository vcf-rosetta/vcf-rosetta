// Popup: 读取/保存配置(启用开关 + 主机白名单 + 语言),并通知当前标签页应用。
// 界面文案默认英文,仅当所选语言为中文(zh-CN / zh-TW)时切换为中文(见 i18n.js)。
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
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(ui, el.getAttribute('data-i18n'));
  });
  // 捐赠通道按界面语言切换:简体中文用微信赞赏码(PayPal 大陆不可用),其它语言用 PayPal
  const isCN = ui === 'zh-CN';
  const paypalEl = document.getElementById('donatePaypal');
  const wechatEl = document.getElementById('donateWechat');
  if (paypalEl) paypalEl.hidden = isCN;
  if (wechatEl) wechatEl.hidden = !isCN;
  if (uiLangEl) { uiLangEl.value = ui; uiLangEl.title = t(ui, 'uiTip'); }
  const orig = langEl.querySelector('option[value="en"]');
  if (orig) orig.textContent = t(ui, 'langOriginal');   // 「英文原文」选项随界面语言刷新
  refreshOffHint();
  showDict(lastDictInfo);   // 语言切换时用最近一次信息重渲(来源词本地化)
}

// 当前页词典信息(语言·版本·条数·来源),供测试机确认「在用哪版词典」
let lastDictInfo = null;
function srcLabel(from) {
  return from === 'bundled' ? t(ui, 'srcBundled') : from === 'cache' ? t(ui, 'srcCache') : from === 'cdn' ? t(ui, 'srcCdn') : '—';
}
const OFFLINE_PACK_URL = 'https://github.com/vcf-rosetta/vcf-rosetta/releases/latest/download/vcf-rosetta-offline.zip';
function showDict(info) {
  lastDictInfo = info;
  const original = document.getElementById('originalMode');
  if (original) { original.disabled = !info?.count || langEl.value === 'en'; original.textContent = t(ui, info?.originalMode ? 'resumeTranslation' : 'showOriginal'); }
  const el = document.getElementById('dictInfo');
  if (!el) return;
  // 词典彻底取不到(所有 CDN 不可达且无缓存):明确告知 + 给出离线包出路,不再静默显示"—"
  if (info && info.failed && !info.count) {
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
  if (langEl.value === 'en') { el.textContent = t(ui, 'dictOff'); return; }
  if (!info || !info.lang || info.lang === 'en' || !info.count) { el.textContent = t(ui, 'dictNotConsole'); return; }
  el.textContent = `${info.lang} v${info.version || '?'} · ${info.count} ${t(ui, 'dictTerms')} · ${srcLabel(info.from)}`;
}
function queryDict() {
  activeTab().then(tab => {
    if (!tab || tab.id == null) { showDict(null); return; }
    chrome.tabs.sendMessage(tab.id, { type: 'VC_DICT_INFO' }, info => {
      if (chrome.runtime.lastError) { showDict(null); return; }   // 非 VCF 页 / 内容脚本未注入
      showDict(info);
    });
  });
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
  applyUi();
});

// 检测某语言词库是否扩展内置(离线包):本地资源 fetch 命中即“现成可用”,无需联网下载。
// 只读响应头、不消费 body(本地资源,几乎零开销)。
async function isBundled(code) {
  try {
    const r = await fetch(chrome.runtime.getURL('dict.' + code + '.json'));
    if (r.body && r.body.cancel) try { r.body.cancel(); } catch (e) { /* ignore */ }
    return r.ok;
  } catch (e) { return false; }
}

// 从 langs.json 填充语言下拉:首项为「英文原文(不翻译)」。已具备(内置/已缓存)的语言直接列出;
// 仅“联网包里尚未下载”的语言才标 ⬇。离线部署因词库已内置,全部干净无下载标记,界面更简洁。
async function populateLanguages(selected) {
  let langs = {};
  try {
    const j = await (await fetch(chrome.runtime.getURL('langs.json'))).json();
    if (j && j.languages) langs = j.languages;
  } catch (e) { /* 用兜底 */ }
  const cached = await chrome.storage.local.get(null);
  const codes = Object.keys(langs);
  const bundled = await Promise.all(codes.map(isBundled));   // 离线包:全部命中
  langEl.innerHTML = '';

  const orig = document.createElement('option');
  orig.value = 'en';
  orig.textContent = t(ui, 'langOriginal');
  langEl.appendChild(orig);

  codes.forEach((code, i) => {
    const meta = langs[code];
    const have = bundled[i] || !!cached['dict:' + code];     // 内置 或 已缓存 = 现成可用
    const opt = document.createElement('option');
    opt.value = code;
    opt.textContent = `${meta.name}${meta.english ? '(' + meta.english + ')' : ''}${have ? '' : ' ⬇'}`;
    langEl.appendChild(opt);
  });
  langEl.value = selected || 'en';
}

chrome.storage.sync.get({ enabled: true, hosts: [], collect: false, lang: 'en', uiLang: '' }, async cfg => {
  // 已保存则用保存值(归一化),否则首次跟随浏览器语言
  ui = cfg.uiLang ? resolve(cfg.uiLang) : window.ROSETTA_I18N.detect();
  hostsEl.value = (cfg.hosts || []).join('\n');
  collectEl.checked = !!cfg.collect;
  await populateLanguages(cfg.lang || 'en');
  applyUi();
  queryDict();   // 拉取当前页正在用的词典信息
});

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function currentHostname() {
  const tab = await activeTab();
  try { return tab && tab.url && new URL(tab.url).protocol === 'https:' ? new URL(tab.url).hostname : ''; } catch (e) { return ''; }
}

// ➕ 添加当前站点并启用:把当前页 IP/域名加入强制启用列表(不可变:新数组)
document.getElementById('addCurrent').addEventListener('click', async () => {
  const host = await currentHostname();
  if (!host || /^(chrome|edge|about)/.test(host)) { statusEl.textContent = t(ui, 'notTranslatable'); return; }
  const list = parseHosts();
  if (!list) return;
  if (list.includes(host)) { statusEl.textContent = t(ui, 'already', host); return; }
  const next = [...list, host];
  hostsEl.value = next.join('\n');
  await chrome.storage.sync.set({ enabled: true, hosts: next });
  const tab = await activeTab();
  if (tab && tab.id != null) chrome.tabs.reload(tab.id);   // 重载让内容脚本在此站点激活
  // 若翻译语言仍为「英文原文/不翻译」,加站点也不会翻 —— 明确引导用户先选语言
  statusEl.textContent = t(ui, 'siteSaved');
});

// ➖ 移除当前站点:从强制启用列表删除当前页地址(不可变:filter 出新数组)
document.getElementById('removeCurrent').addEventListener('click', async () => {
  const host = await currentHostname();
  if (!host) { statusEl.textContent = t(ui, 'cantIdentify'); return; }
  const list = parseHosts();
  if (!list) return;
  if (!list.includes(host)) { statusEl.textContent = t(ui, 'notInList', host); return; }
  const next = list.filter(h => h !== host);
  hostsEl.value = next.join('\n');
  await chrome.storage.sync.set({ hosts: next });
  const tab = await activeTab();
  if (tab && tab.id != null) chrome.tabs.reload(tab.id);   // 重载让此站点停止翻译
  statusEl.textContent = t(ui, 'removed', host);
});

// ℹ️ 关于:就地展开/收起内联小窗口(开发者联系方式 + 许可证),不另开页面,更轻量友好
document.getElementById('about').addEventListener('click', () => {
  const panel = document.getElementById('aboutPanel');
  if (panel) panel.hidden = !panel.hidden;
});

// 「全部 VMware skill 与安装」:打开扩展的详细配置页(options),展示 skill 家族与安装命令。
const openSkillsEl = document.getElementById('openSkills');
if (openSkillsEl) {
  openSkillsEl.addEventListener('click', e => {
    e.preventDefault();
    if (chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
    else chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html') });
  });
}

// 切换「翻译语言包」:保存并刷新当前页生效。界面语言不受影响(由顶部开关单独控制)。
langEl.addEventListener('change', async () => {
  await chrome.storage.sync.set({ lang: langEl.value });
  refreshOffHint();
  queryDict();
  statusEl.textContent = t(ui, 'languageApplied');
});

// 采集开关:即时生效
collectEl.addEventListener('change', async () => {
  await chrome.storage.sync.set({ collect: collectEl.checked });
  const tab = await activeTab();
  if (tab && tab.id != null) {
    chrome.tabs.sendMessage(tab.id, { type: 'VC_COLLECT', on: collectEl.checked }, () => void chrome.runtime.lastError);
  }
  statusEl.textContent = collectEl.checked ? t(ui, 'collectOn') : t(ui, 'collectOff');
});

// Export only to a local file, with a review step and no host/title metadata.
let exportPayload = null;
const exportDialog = document.getElementById('exportDialog');
document.getElementById('dump').addEventListener('click', async () => {
  try {
    const tab = await activeTab();
    if (tab?.id != null) await chrome.tabs.sendMessage(tab.id, { type: 'VC_FLUSH_MISSING' }).catch(() => {});
    exportPayload = await chrome.runtime.sendMessage({ type: 'VC_MISSING_EXPORT' });
    exportPayload.report = { environmentVersion: document.getElementById('feedbackEnvironment').value, reproduction: globalThis.__vcLib.redactTerm(document.getElementById('feedbackSteps').value) };
    if (exportPayload.error) throw new Error(exportPayload.error);
    document.getElementById('exportPreview').value = JSON.stringify(exportPayload, null, 2);
    exportDialog.showModal();
  } catch (_) { statusEl.textContent = t(ui, 'updateFailed'); }
});
document.getElementById('cancelExport').addEventListener('click', () => exportDialog.close());
document.getElementById('downloadJson').addEventListener('click', () => {
  if (!exportPayload) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'vc-missing-' + exportPayload.total + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  exportDialog.close(); statusEl.textContent = t(ui, 'exported', exportPayload.total);
});
document.getElementById('clear').addEventListener('click', async () => {
  try { await chrome.runtime.sendMessage({ type: 'VC_MISSING_CLEAR' }); statusEl.textContent = t(ui, 'cleared'); }
  catch (_) { statusEl.textContent = t(ui, 'updateFailed'); }
});
function parseHosts() {
  const lines = hostsEl.value.split('\n').map(s => s.trim()).filter(Boolean);
  const hosts = lines.map(globalThis.__vcLib.normalizeHost);
  if (hosts.some(host => !host)) { statusEl.textContent = t(ui, 'hostInvalid'); return null; }
  return [...new Set(hosts)];
}
let hostTimer = null;
async function saveHosts(reload = false) {
  clearTimeout(hostTimer);
  const hosts = parseHosts(); if (!hosts) return;
  try {
    await chrome.storage.sync.set({ enabled: true, hosts });
    statusEl.textContent = t(ui, 'siteSaved');
    if (reload) { const tab = await activeTab(); if (tab?.id != null) chrome.tabs.reload(tab.id); }
  } catch (_) { statusEl.textContent = t(ui, 'updateFailed'); }
}
hostsEl.addEventListener('input', () => { clearTimeout(hostTimer); hostTimer = setTimeout(() => saveHosts(), 600); });
hostsEl.addEventListener('change', () => saveHosts(true));

window.ROSETTA_UPDATES.mount(() => ui);

document.getElementById('originalMode').addEventListener('click', async () => {
  const tab = await activeTab(); if (tab?.id == null) return;
  try { await chrome.tabs.sendMessage(tab.id, { type: 'VC_ORIGINAL_MODE', on: !lastDictInfo?.originalMode }); queryDict(); }
  catch (_) { statusEl.textContent = t(ui, 'dictNotConsole'); }
});
document.getElementById('reports').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('reports/report.html') }));
