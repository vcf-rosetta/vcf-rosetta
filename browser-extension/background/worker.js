/* Single writer for collection and background dictionary downloads. No telemetry. */
importScripts('../content/lib.js', '../shared/dictionary.js');
const { redactTerm, looksTranslatable, classifyFlags } = globalThis.__vcLib;
const TOOLS = new Set(['hyperarmor', 'log', 'aria-ops', 'aria-automation', 'nsx', 'sddc', 'vcenter', 'other']);
const MAX = 5000, RETENTION = 30 * 86400000;
let queue = Promise.resolve(), activeUpdate = null;
function serial(task) { const next = queue.then(task); queue = next.catch(() => {}); return next; }

// A tab-wide message returns the first frame's response. Track only frames
// with an outstanding batch so an early reply cannot hide another frame's data.
const pendingFeedback = new Map();
const frameKey = sender => sender.documentId || (sender.tab?.id + ':' + sender.frameId);
async function flushFeedback() {
  const results = await Promise.all([...pendingFeedback].map(async ([key, target]) => {
    let timer;
    try {
      const reply = await Promise.race([
        chrome.tabs.sendMessage(target.tabId, { type: 'VC_FLUSH_MISSING' }, target.options),
        new Promise(resolve => { timer = setTimeout(() => resolve({ ok: false }), 3000); }),
      ]);
      return reply?.ok === true;
    } catch (_) {
      // A document may already have sent its last batch on pagehide.
      return true;
    } finally {
      clearTimeout(timer);
      if (pendingFeedback.get(key) === target) pendingFeedback.delete(key);
    }
  }));
  // Also drain batches submitted by a timer just before the flush request.
  return serial(() => ({ ok: results.every(Boolean) }));
}

// Coalesce overlapping requests from tabs and frames. Manual refresh may
// follow a local-only hit, so serialize it after an ordinary load.
const downloads = new Map();
function dictionary(lang, force = false) {
  if (!ROSETTA_DICTIONARY.LANGUAGES.includes(lang)) throw new Error('language');
  const pending = downloads.get(lang);
  if (pending && (!force || pending.force)) return pending.promise;
  const start = () => ROSETTA_DICTIONARY.load(lang, { force });
  const request = pending ? pending.promise.then(start, start) : start();
  const promise = request.finally(() => {
    if (downloads.get(lang)?.promise === promise) downloads.delete(lang);
  });
  downloads.set(lang, { force, promise });
  return promise;
}

const version = value => typeof value === 'string' && /^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(value) ? value : 'unknown';
const count = (value, max = 1000000) => Math.max(1, Math.min(Math.floor(Number(value)) || 1, max));
function contexts(values) {
  const result = new Map();
  for (const c of (Array.isArray(values) ? values : []).slice(-20)) {
    if (!c || !ROSETTA_DICTIONARY.LANGUAGES.includes(c.language)) continue;
    const safe = { language: c.language, dictionaryVersion: version(c.dictionaryVersion), programVersion: version(c.programVersion), component: TOOLS.has(c.component) ? c.component : 'other' };
    const key = JSON.stringify(safe);
    const existing = result.get(key);
    if (c.n || existing?.n) safe.n = count((existing?.n || 0) + (c.n ? count(c.n) : 0));
    result.delete(key);
    result.set(key, safe);
  }
  return [...result.values()].slice(-10);
}
async function state() {
  const stored = await chrome.storage.local.get(['missingTerms', 'missingGeneration']);
  const generation = stored.missingGeneration || crypto.randomUUID();
  const entries = Object.create(null), now = Date.now();
  const raw = Array.isArray(stored.missingTerms) ? Object.fromEntries(stored.missingTerms.map(t => [t, {}])) : stored.missingTerms || {};
  for (const [text, value] of Object.entries(raw).slice(0, MAX)) {
    const clean = redactTerm(text), meta = value && typeof value === 'object' ? value : {};
    if (!clean || !looksTranslatable(clean) || (meta.updatedAt && now - meta.updatedAt > RETENTION)) continue;
    // Several old keys may become identical after masking identifiers.
    const old = entries[clean];
    entries[clean] = {
      n: count((old?.n || 0) + count(meta.n)),
      tool: TOOLS.has(meta.tool) ? meta.tool : old?.tool || 'other',
      flags: classifyFlags(clean),
      contexts: contexts([...(old?.contexts || []), ...(Array.isArray(meta.contexts) ? meta.contexts : [])]),
      updatedAt: Math.max(old?.updatedAt || 0, Number.isFinite(meta.updatedAt) ? Math.min(meta.updatedAt, now) : now),
    };
  }
  return { generation, entries };
}
let currentGeneration;
async function save(s) {
  await chrome.storage.local.set({ missingGeneration: s.generation, missingTerms: s.entries });
  currentGeneration = s.generation;
}
async function collectionState(lang, dict) {
  if (currentGeneration && !dict) return { generation: currentGeneration };
  const s = await state();
  let changed = !currentGeneration;
  if (dict) for (const [text, meta] of Object.entries(s.entries)) {
    if (!Object.hasOwn(dict, text)) continue;
    // A match in one language says nothing about another language or legacy
    // feedback without a language. Keep the remaining contexts and counts.
    const removed = meta.contexts.filter(c => c.language === lang);
    if (!removed.length) continue;
    changed = true;
    meta.contexts = meta.contexts.filter(c => c.language !== lang);
    if (!meta.contexts.length) delete s.entries[text];
    else {
      meta.n = count(meta.n - removed.reduce((n, c) => n + (c.n || 0), 0));
      meta.tool = meta.contexts.at(-1).component;
    }
  }
  if (changed) await save(s);
  return { generation: s.generation };
}
function extensionPage(sender) { return !!sender.url && sender.url.startsWith(chrome.runtime.getURL('')); }
async function handle(msg, sender) {
  if (msg.type === 'VC_FRAME_STATUS') {
    if (!sender.tab || !sender.frameId) return { active: false };
    try {
      const top = await chrome.tabs.sendMessage(sender.tab.id, { type: 'VC_PARENT_ACTIVE' }, { frameId: 0 });
      const origin = sender.origin || new URL(sender.url).origin;
      return top?.active && origin !== 'null' && origin === top.origin ? top : { active: false };
    } catch (_) { return { active: false }; }
  }
  if (msg.type === 'VC_DICTIONARY') {
    const internal = extensionPage(sender);
    const cfg = await chrome.storage.sync.get({ lang: 'en', enabled: true, collect: false });
    if (!internal && (!sender.tab || !cfg.enabled || msg.lang !== cfg.lang)) return { error: 'inactive' };
    const { raw, data, version, from } = await dictionary(msg.lang);
    // Reuse the verified object. Feedback storage problems must never block translation.
    let generation;
    if (!internal && cfg.collect) {
      const info = await serial(() => collectionState(msg.lang, sender.frameId ? null : data)).catch(() => null);
      generation = info?.generation;
    }
    return { raw, version, from, generation };
  }
  if (msg.type === 'VC_MISSING_STATE') return serial(() => collectionState());
  if (msg.type === 'VC_MISSING_PENDING' && sender.tab) {
    if (pendingFeedback.size >= 512) pendingFeedback.delete(pendingFeedback.keys().next().value);
    pendingFeedback.set(frameKey(sender), {
      tabId: sender.tab.id,
      options: sender.documentId ? { documentId: sender.documentId } : { frameId: sender.frameId },
    });
    return { ok: true };
  }
  if (msg.type === 'VC_MISSING_ADD') pendingFeedback.delete(frameKey(sender));
  if (msg.type === 'VC_MISSING_ADD') return serial(async () => {
    const cfg = await chrome.storage.sync.get({ collect: false });
    if (!cfg.collect || !sender.tab || !Array.isArray(msg.entries)) return { ok: false };
    const s = await state();
    if (msg.generation !== s.generation) return { ok: false, generation: s.generation };
    const now = Date.now(); let size = Object.keys(s.entries).length;
    for (const entry of msg.entries.slice(0, MAX)) {
      const text = redactTerm(entry?.text);
      if (!text || !looksTranslatable(text)) continue;
      const old = s.entries[text];
      if (!old && size >= MAX) continue;
      if (!old) size++;
      const n = count(entry.n, 10000);
      s.entries[text] = {
        n: count((old?.n || 0) + n),
        tool: TOOLS.has(entry.tool) ? entry.tool : 'other',
        flags: classifyFlags(text),
        contexts: contexts([...(old?.contexts || []), { ...entry.context, n, programVersion: chrome.runtime.getManifest().version }]),
        updatedAt: now,
      };
    }
    await save(s); return { ok: true };
  });
  if (!extensionPage(sender)) return { ok: false };
  if (msg.type === 'VC_MISSING_FLUSH') return flushFeedback();
  if (msg.type === 'VC_MISSING_CLEAR') return serial(async () => {
    const s = { generation: crypto.randomUUID(), entries: {} };
    await save(s);
    pendingFeedback.clear();
    return { ok: true };
  });
  if (msg.type === 'VC_MISSING_EXPORT') return serial(async () => {
    const s = await state(); await save(s);
    const entries = Object.entries(s.entries).map(([text, meta]) => ({
      text, count: meta.n, tool: meta.tool, flags: meta.flags,
      contexts: meta.contexts.map(({ n, ...context }) => context),
    })).sort((a, b) => a.tool.localeCompare(b.tool) || b.count - a.count || a.text.localeCompare(b.text));
    return { schemaVersion: 2, programVersion: chrome.runtime.getManifest().version, total: entries.length, generatedAt: new Date().toISOString(), redacted: true, entries };
  });
  if (msg.type === 'VC_UPDATE_STATUS') {
    const job = (await chrome.storage.local.get('updateJob')).updateJob;
    if (job?.state === 'running' && !activeUpdate) return { ...job, state: 'error' };
    return job || { state: 'idle' };
  }
  if (msg.type === 'VC_UPDATE_DICT') {
    if (activeUpdate) return { state: 'running', lang: activeUpdate };
    activeUpdate = 'pending';
    let lang;
    try { lang = (await chrome.storage.sync.get({ lang: 'en' })).lang; }
    catch (error) { activeUpdate = null; throw error; }
    if (!ROSETTA_DICTIONARY.LANGUAGES.includes(lang)) { activeUpdate = null; throw new Error('language'); }
    activeUpdate = lang;
    try { await chrome.storage.local.set({ updateJob: { state: 'running', lang, startedAt: Date.now() } }); }
    catch (error) { activeUpdate = null; throw error; }
    // Reset the idle timer only while this bounded job runs (Chrome worker lifecycle).
    const keepAlive = setInterval(() => chrome.storage.local.get('updateJob').catch(() => {}), 15000);
    // Work lives in the service worker, independent of popup lifetime.
    dictionary(lang, true).then(async result => {
      if (result.uncached) throw new Error('cache');
      await chrome.storage.local.set({ updateJob: { state: result.stale ? 'fallback' : 'done', lang, version: result.version, finishedAt: Date.now() } });
    }).catch(async () => {
      await chrome.storage.local.set({ updateJob: { state: 'error', lang, finishedAt: Date.now() } });
    }).finally(() => { clearInterval(keepAlive); activeUpdate = null; });
    return { state: 'running', lang };
  }
  return { ok: false };
}
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg || !/^VC_(?:MISSING_|UPDATE_|FRAME_STATUS|DICTIONARY)/.test(msg.type)) return;
  handle(msg, sender).then(respond, error => respond({ error: error.message }));
  return true;
});
