// 翻译引擎:MutationObserver + TreeWalker,将 vCenter UI 英文文本实时替换为中文。
// 词典由 dict.js 注入到 window.__vcDict(英文 UI 串 -> 简体中文)。
(function () {
  'use strict';

  const { TAIL_RE, normTerm, buildAux, classifyFlags, looksTranslatable, applyPhrases,
    hostMatches, isConsole, contextualTerm, redactTerm } = globalThis.__vcLib;
  const HYPERARMOR_TITLE = /\bHyper\s*Armor\b/i;
  let dict = Object.create(null), dictAux = Object.create(null);
  let loadedLang = null, loadedFrom = null, loadedVer = null, loadFailed = false;
  let loadEpoch = 0, originalMode = false;
  // WeakMaps retain only originals actually replaced by us; detached nodes can be collected.
  const originals = new WeakMap(), originalAttrs = new WeakMap();
  function writeText(node, raw, translated) {
    originals.set(node, raw); node.nodeValue = node.__vcOut = translated;
  }
  function restoreText(node) {
    if (originals.has(node) && node.nodeValue === node.__vcOut) node.nodeValue = originals.get(node);
    delete node.__vcOut; originals.delete(node);
  }
  function restoreAttrs(el) {
    const saved = originalAttrs.get(el);
    if (saved) for (const [attr, raw] of Object.entries(saved)) {
      if (el.getAttribute(attr) === el.__vcAttrOut?.[attr]) el.setAttribute(attr, raw);
    }
    delete el.__vcAttrOut; originalAttrs.delete(el);
  }
  function writeAttr(el, attr, value, translated, out) {
    let saved = originalAttrs.get(el);
    if (!saved) { saved = Object.create(null); originalAttrs.set(el, saved); }
    saved[attr] = value; out[attr] = translated; el.setAttribute(attr, translated);
  }
  async function loadDict(lang = 'en', opts = {}) {
    const epoch = ++loadEpoch;
    if (lang === 'en') { dict = Object.create(null); dictAux = Object.create(null); loadedLang = 'en'; loadedVer = null; loadedFrom = null; return false; }
    try {
      const result = await globalThis.ROSETTA_DICTIONARY.load(lang, opts);
      if (epoch !== loadEpoch) return false;
      dict = result.data; dictAux = buildAux(dict);
      loadedLang = lang; loadedFrom = result.from; loadedVer = result.version; loadFailed = false;
      return true;
    } catch (_) { if (epoch === loadEpoch) loadFailed = true; return false; }
  }

  // The extension worker is the only writer. Frames submit deltas with a clear generation.
  let collect = false, generation = null, saveTimer = null;
  let missing = new Map();
  const MISSING_MAX = 5000;
  async function ensureMissingLoaded() {
    const info = await chrome.runtime.sendMessage({ type: 'VC_MISSING_STATE' });
    if (generation !== info.generation) missing.clear();
    generation = info.generation;
  }
  function writeMissingNow() {
    if (generation === null || !missing.size) return;
    const entries = Array.from(missing, ([text, meta]) => ({ text, ...meta, context: { language: loadedLang, dictionaryVersion: loadedVer, component: meta.tool } }));
    missing.clear();
    return chrome.runtime.sendMessage({ type: 'VC_MISSING_ADD', generation, entries }).catch(() => {});
  }
  function persistMissing() {
    if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; writeMissingNow(); }, 1500);
  }
  window.addEventListener('pagehide', writeMissingNow);
  function pruneMissing() {
    const translated = Array.from(missing.keys()).filter(key => dict[key] !== undefined);
    translated.forEach(key => missing.delete(key));
    // The worker uses the same verified dictionary when pruning persistent entries.
    chrome.runtime.sendMessage({ type: 'VC_MISSING_PRUNE', lang: loadedLang }).catch(() => {});
  }
  // 来源套件识别(给采集词条标来源,便于按套件补词)。
  // 关键:VCF 套件多为 SPA,document.title 常为空或加载晚 —— 只认 title 会全部退到
  // 裸 hostname(如 fleet-ops.knight.com),套件分不开。故合并 title + hostname + path 一起判。
  function detectTool() {
    if (inheritedTool) return inheritedTool;
    if (HYPERARMOR_TITLE.test(document.title.trim())) return 'hyperarmor';
    const hay = ((document.title || '') + ' ' + (location.hostname || '') + ' ' + (location.pathname || '')).toLowerCase();
    if (/log\s*insight|operations for logs|vrealize log|loginsight/.test(hay)) return 'log';
    if (/aria.?operations|vcf.?operations|vrops|vrealize.?operations|fleet.?ops|\bops\b/.test(hay)) return 'aria-ops';
    if (/aria.?automation|vrealize.?automation|\bvra\b/.test(hay)) return 'aria-automation';
    if (/\bnsx\b/.test(hay)) return 'nsx';
    if (/sddc.?manager|\bsddc\b/.test(hay)) return 'sddc';
    if (/vsphere|vcenter|\bvcsa\b/.test(hay)) return 'vcenter';
    return 'other';
  }
  // 异常标记 classifyFlags / 动态·噪声过滤 looksTranslatable 在 lib.js
  function recordMissing(s) {
    if (!collect || generation === null || !looksTranslatable(s)) return;
    const text = redactTerm(s);
    if (!text || !looksTranslatable(text)) return;
    const old = missing.get(text);
    if (old) old.n++;
    else if (missing.size < MISSING_MAX) missing.set(text, { n: 1, tool: detectTool(), flags: classifyFlags(text) });
    persistMissing();
  }

  // 翻译 VCF 控制台页面。两条激活路径(加法,不互斥):
  //   ① 用户用「添加当前站点」显式强制启用的主机 —— 任何 VCF 工具页都能这样一键加白名单;
  //   ② 自动检测 Clarity / VCF 工具特征(vCenter / SDDC Manager / Aria Operations / Aria Operations
  //      for Logs(Log Insight)/ NSX / HyperArmor 等)。
  function shouldActivate(cfg) {
    return !!cfg.enabled && (hostMatches(location.hostname, cfg.hosts) || isConsole(document, location) || inheritedConsole);
  }

  // 受控模式替换 applyPhrases(s, lang) 在 lib.js:预筛按「模式是否要求数字」自动划分,
  // 不再手工维护前缀登记表(历史上漏登记导致整类无数字模式被预筛拦死、漏翻 1600+ 条)。

  // ── 文本节点翻译 ──────────────────────────────────────────
  const CJK = /[一-鿿]/;
  function translateText(node) {
    if (originalMode) { restoreText(node); return; }
    const raw = node.nodeValue;
    if (!raw || !raw.trim()) return;
    // 关键:不要用"翻过就永久跳过"的布尔标志 —— Clarity 的 clr-datagrid 等虚拟列表会
    // 回收复用同一批文本节点、只改写其文本(characterData)。我们改记录"上次写入的结果":
    // 只要节点当前文本不等于我们上次的输出,就重新处理(覆盖新告警/新行/滚动复用)。
    if (node.__vcOut !== undefined && raw === node.__vcOut) return; // 正是我们的输出 -> 跳过,防回环
    const trimmed = raw.trim();
    if (CJK.test(trimmed)) return;            // 已是中文(原生或我们的输出),不动
    const zh = contextualTerm(trimmed, loadedLang, detectTool()) || dict[trimmed];
    // 替换值一律用函数形式:译文若含 "$&"、"$`" 等 String.replace 特殊模式,
    // 字符串形式会把原文/前文拼进结果(5 万条社区词条迟早踩中),函数返回值则按字面使用。
    if (zh && zh !== trimmed) {
      writeText(node, raw, raw.replace(trimmed, () => zh)); // 保留首尾空白
      return;
    }
    if (zh) return; // 命中但译文==原文(专有名词),不动
    // 分级描述:形如 "(3) 描述文本" 的串(DRS 迁移阈值 / DPM 电源管理滑块,每档一段),
    // 剥离前导 "(N) " 再查词典命中后回填 —— 档位数字不影响匹配,且对所有分级描述通用。
    const nm = trimmed.match(/^(\(\d+\)\s*)([\s\S]+)$/);
    if (nm) {
      const body = dict[nm[2]];
      if (body && body !== nm[2]) { writeText(node, raw, raw.replace(trimmed, () => nm[1] + body)); return; }
    }
    // 归一化二级查找:同一标签在不同版本控制台常只差大小写或尾部 ":"/"…"
    // (如 9.0.x 带冒号、9.1 不带)。命中后把页面端的尾部标点原样带回。
    const nk = dictAux[normTerm(trimmed)];
    if (nk !== undefined) {
      const base = dict[nk];
      if (base && base !== nk) {
        const tail = (trimmed.match(TAIL_RE) || [''])[0];
        const out = base.replace(TAIL_RE, '') + tail;
        writeText(node, raw, raw.replace(trimmed, () => out));
        return;
      }
    }
    // 精确未命中:试受控模式替换
    const ph = applyPhrases(trimmed, loadedLang);
    if (ph !== trimmed) {
      writeText(node, raw, raw.replace(trimmed, () => ph));
    } else {
      recordMissing(trimmed);
    }
  }

  // ── 元素属性翻译 ──────────────────────────────────────────
  const TRANSLATE_ATTRS = ['placeholder', 'title', 'aria-label', 'aria-placeholder'];

  function translateAttrs(el) {
    if (originalMode) { restoreAttrs(el); return; }
    // 与文本节点的 __vcOut 同款防回环:我们的 setAttribute 本身会再触发一次 attributes
    // mutation → 本函数被再次调用。记录「上次写入的译文」,值未被页面改动就直接跳过,
    // 免得在指标频繁刷新的页面上对同一批属性反复空查词典。
    const out = el.__vcAttrOut || (el.__vcAttrOut = Object.create(null));
    TRANSLATE_ATTRS.forEach(attr => {
      const val = el.getAttribute(attr);
      if (!val || val === out[attr]) return;
      const trimmed = val.trim();
      const zh = contextualTerm(trimmed, loadedLang, detectTool()) || dict[trimmed];
      if (zh && zh !== trimmed) { writeAttr(el, attr, val, zh, out); return; }
      if (zh) return;
      // 与文本节点同款的归一化二级查找(tooltip/placeholder 同样存在版本间标点漂移)
      const nk = dictAux[normTerm(trimmed)];
      if (nk !== undefined) {
        const base = dict[nk];
        if (base && base !== nk) {
          const tail = (trimmed.match(TAIL_RE) || [''])[0];
          const v = base.replace(TAIL_RE, '') + tail;
          writeAttr(el, attr, val, v, out);
        }
      }
    });
  }

  // ── 遍历节点树 ────────────────────────────────────────────
  // VCF Operations / Aria 等控制台大量用 Web Component(Clarity / 自研),正文(数据网格列头、
  // 仪表板小组件)渲染在 open shadow DOM 里;部分内嵌同源 iframe。普通 TreeWalker 不跨 shadow/
  // iframe 边界 —— 这正是「词库里有 Health/Memory 等词、界面却仍是英文」的根因。故改为递归下降,
  // 主动穿透 open shadow root 与同源 iframe(闭合 shadow / 跨源 iframe 无法访问,自动跳过)。
  const SKIP_TAGS = ['script', 'style', 'noscript', 'code', 'pre', 'textarea'];
  const observedRoots = new WeakSet();   // 已挂监听的 shadow root / iframe 文档,避免重复 observe
  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);
    try {
      observer.observe(root, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: TRANSLATE_ATTRS,
      });
    } catch (e) { /* 个别 root 不可监听,忽略 */ }
  }
  let work = [], workScheduled = false;
  function walkAndTranslate(root) {
    if (!root) return;
    work.push(root);
    if (!workScheduled) { workScheduled = true; raf(drainWork); }
  }
  let drainWaiters = [];
  function drainWork() {
    workScheduled = false;
    const deadline = performance.now() + 8;
    let visited = 0;
    while (work.length && visited++ < 1000 && performance.now() < deadline) {
      const root = work.pop();
      if (!root || root.isConnected === false) continue;
      try {
        if (root.nodeType === Node.TEXT_NODE) { translateText(root); continue; }
        if (root.nodeType === Node.ELEMENT_NODE) {
          const tag = root.tagName.toLowerCase();
          if (SKIP_TAGS.includes(tag) || root.isContentEditable) continue;
          translateAttrs(root);
          if (tag === 'iframe' || tag === 'frame') continue;
          if (root.shadowRoot) { observeRoot(root.shadowRoot); work.push(root.shadowRoot); }
        } else if (root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) continue;
        for (let i = root.childNodes.length - 1; i >= 0; i--) work.push(root.childNodes[i]);
      } catch (_) { /* A detached or inaccessible node must not stop the queue. */ }
    }
    if (work.length) { workScheduled = true; raf(drainWork); }
    else { const waiters = drainWaiters; drainWaiters = []; waiters.forEach(resolve => resolve()); }
  }

  // ── MutationObserver(Angular SPA 路由切换 / 数据加载) ──────
  // 用 rAF 批处理:把待处理节点入队、合并到一帧统一翻译。绝不丢 mutation
  // (旧版 busy 标志会丢弃繁忙期的变更 -> 漏翻)。
  let pending = new Set();
  let scheduled = false;
  // 关键:原生 requestAnimationFrame 必须以 window 为 this 调用。strict 模式下
  // `(window.requestAnimationFrame || window.setTimeout)(flush,0)` 会以 this=undefined
  // 调用 -> 抛 "Illegal invocation";而此前 scheduled 已置 true -> 之后永不再调度 ->
  // 首屏之后的动态内容(SPA 路由切换 / 懒加载组件)全部漏翻。故先 bind。
  const raf = window.requestAnimationFrame
    ? window.requestAnimationFrame.bind(window)
    : (cb) => window.setTimeout(cb, 0);
  function flush() {
    scheduled = false;
    const roots = pending; pending = new Set();
    const list = [];
    roots.forEach(n => { if (n && n.isConnected !== false) list.push(n); }); // 跳过已移除节点(Clarity 行回收)
    // 同批去重:若某节点的祖先也在本批,祖先遍历已覆盖它,跳过以免重复下降大子树。
    // 批量很大时(罕见)跳过 O(n²) 去重,直接全走,避免预筛本身成为瓶颈。
    const dedup = list.length <= 200;
    for (const n of list) {
      if (dedup && list.some(o => o !== n && o.contains && o.contains(n))) continue;
      try { walkAndTranslate(n); } catch (e) { /* 单节点失败不拖垮整批 */ }
    }
  }
  function schedule(node) {
    pending.add(node);
    if (!scheduled) {
      scheduled = true;
      raf(flush);
    }
  }
  const observer = new MutationObserver(mutations => {
    for (const m of mutations) {
      try {
        if (m.type === 'childList') m.addedNodes.forEach(schedule);
        // 跳过我们自己写回的文本节点(避免在指标实时刷新的页面上空转处理一遍又早退)
        else if (m.type === 'characterData') { if (m.target.__vcOut !== m.target.nodeValue) schedule(m.target); }
        else if (m.type === 'attributes' && m.target.nodeType === Node.ELEMENT_NODE) translateAttrs(m.target);
      } catch (e) { /* 单条 mutation 失败不影响同批其余 */ }
    }
  });

  let started = false, inheritedConsole = false, inheritedTool = null;
  let currentConfig = null, detectionTimer = null;
  function init() {
    walkAndTranslate(document.body);
    const titleEl = document.querySelector('title');
    if (titleEl) walkAndTranslate(titleEl);
    if (started) return;                  // 已在监听 -> 仅重扫,避免重复 observer
    started = true;
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: TRANSLATE_ATTRS,
    });
  }

  async function activateIfNeeded(cfg) {
    currentConfig = cfg;
    if (!shouldActivate(cfg)) {
      if (window !== window.top && cfg.enabled && cfg.lang !== 'en') {
        try {
          const parent = await chrome.runtime.sendMessage({ type: 'VC_FRAME_STATUS' });
          inheritedConsole = !!parent?.active; inheritedTool = parent?.tool || null;
        } catch (_) { /* An unavailable parent grants no activation. */ }
      }
      if (!shouldActivate(currentConfig)) return;
    }
    if (!(await loadDict(cfg.lang))) return;   // 仅 vCenter 页面才加载选定语言字典
    if (collect) { await ensureMissingLoaded(); pruneMissing(); }  // 剔除现已翻译的旧采集条目(采集开启时才载表)
    detectionObserver.disconnect();
    if (document.body) init();
    else document.addEventListener('DOMContentLoaded', init, { once: true });
  }

  // SPA titles and same-origin frame parents may become ready after document_idle.
  const detectionObserver = new MutationObserver(() => {
    if (started || detectionTimer || !currentConfig?.enabled || currentConfig.lang === 'en') return;
    detectionTimer = setTimeout(() => { detectionTimer = null; activateIfNeeded(currentConfig); }, 500);
  });
  detectionObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  if (window !== window.top) {
    let retries = 0;
    const retry = setInterval(() => {
      if (started || retries++ >= 10) { clearInterval(retry); return; }
      if (currentConfig) activateIfNeeded(currentConfig);
    }, 1000);
  }

  let switching = Promise.resolve();
  function switchLanguage(cfg) {
    switching = switching.then(async () => {
      await writeMissingNow();
      if (!started) { await activateIfNeeded(cfg); return; }
      originalMode = true;
      walkAndTranslate(document.body);
      const title = document.querySelector('title'); if (title) walkAndTranslate(title);
      await new Promise(resolve => drainWaiters.push(resolve));
      const translate = cfg.lang !== 'en' && shouldActivate(cfg);
      currentConfig = cfg;
      if (translate && await loadDict(cfg.lang)) { originalMode = false; init(); }
    }).catch(() => { loadFailed = true; });
    return switching;
  }

  chrome.storage.sync.get({ hosts: [], enabled: true, collect: false, lang: 'en' }, cfg => {
    collect = !!cfg.collect;
    activateIfNeeded(cfg);
  });

  // 设置变化时即时生效:对「尚未翻译、但现在应当翻译」的页面(如刚记住的站点、刚选好语言)
  // 立刻激活,无需手动点击或刷新。只做加法激活,不主动 reload —— 语言切换/停用的清屏由弹窗刷新负责,
  // 且非 vCenter 页面会被 shouldActivate 挡掉,这里对它们是无操作。
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.missingGeneration) { missing.clear(); generation = changes.missingGeneration.newValue; return; }
    if (area !== 'sync') return;
    if (changes.collect) { collect = !!changes.collect.newValue; if (collect && started) ensureMissingLoaded(); }
    if (changes.enabled || changes.hosts || changes.lang) {
      chrome.storage.sync.get({ hosts: [], enabled: true, collect: false, lang: 'en' }, switchLanguage);
    }
  });

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'VC_ORIGINAL_MODE') {
      originalMode = !!msg.on; walkAndTranslate(document.body);
      const title = document.querySelector('title'); if (title) walkAndTranslate(title);
      sendResponse({ originalMode });
    } else if (msg.type === 'VC_PARENT_ACTIVE') {
      sendResponse({ active: started, origin: location.origin, tool: detectTool() });
    } else if (msg.type === 'VC_COLLECT') {
      collect = !!msg.on;
      // 开启采集时先把存量表合并进内存(表是惰性载入的),再整页重扫
      if (collect) ensureMissingLoaded().then(() => { if (Object.keys(dict).length) walkAndTranslate(document.body); });
    }
    else if (msg.type === 'VC_FLUSH_MISSING') {
      Promise.resolve(writeMissingNow()).then(() => sendResponse({ ok: true })); return true;
    }
    // 当前页加载的词典信息(语言/版本/条数/来源)—— 供弹窗显示「我在用哪版」
    else if (msg.type === 'VC_DICT_INFO') {
      sendResponse({ lang: loadedLang || 'en', version: loadedVer, count: Object.keys(dict).length, from: loadedFrom, failed: loadFailed, originalMode, component: detectTool() });
    }

  });
})();
