/* Single writer for collection and background dictionary downloads. No telemetry. */
importScripts('../content/lib.js', '../shared/dictionary.js');
const { redactTerm, looksTranslatable, classifyFlags } = globalThis.__vcLib;
const TOOLS = new Set(['hyperarmor', 'log', 'aria-ops', 'aria-automation', 'nsx', 'sddc', 'vcenter', 'other']);
const MAX = 5000, RETENTION = 30 * 86400000;
let queue = Promise.resolve(), activeUpdate = null;
function serial(task) { const next = queue.then(task); queue = next.catch(() => {}); return next; }
function contexts(values) {
  const result = new Map();
  for (const c of (Array.isArray(values) ? values : []).slice(-20)) {
    if (!c || !['zh-CN','zh-TW','de','it','ko'].includes(c.language)) continue;
    const version = value => /^\d+\.\d+\.\d+$/.test(value || '') ? value : 'unknown';
    const safe = { language: c.language, dictionaryVersion: version(c.dictionaryVersion), programVersion: version(c.programVersion), component: TOOLS.has(c.component) ? c.component : 'other' };
    result.set(JSON.stringify(safe), safe);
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
    entries[clean] = { n: Math.max(1, Math.min(Number(meta.n) || 1, 1000000)), tool: TOOLS.has(meta.tool) ? meta.tool : 'other', flags: classifyFlags(clean), contexts: contexts(meta.contexts), updatedAt: meta.updatedAt || now };
  }
  return { generation, entries };
}
async function save(s) { await chrome.storage.local.set({ missingGeneration: s.generation, missingTerms: s.entries }); }
function extensionPage(sender) { return !!sender.url && sender.url.startsWith(chrome.runtime.getURL('')); }
async function handle(msg, sender) {
  if (msg.type === 'VC_FRAME_STATUS') {
    if (!sender.tab || !sender.frameId) return { active: false };
    try {
      const top = await chrome.tabs.sendMessage(sender.tab.id, { type: 'VC_PARENT_ACTIVE' }, { frameId: 0 });
      return top?.active && new URL(sender.url).origin === top.origin ? top : { active: false };
    } catch (_) { return { active: false }; }
  }
  if (msg.type === 'VC_MISSING_STATE') return serial(async () => { const s = await state(); await save(s); return { generation: s.generation }; });
  if (msg.type === 'VC_MISSING_ADD') return serial(async () => {
    const cfg = await chrome.storage.sync.get({ collect: false });
    if (!cfg.collect || !sender.tab || !Array.isArray(msg.entries)) return { ok: false };
    const s = await state();
    if (msg.generation !== s.generation) return { ok: false, generation: s.generation };
    const now = Date.now(); let size = Object.keys(s.entries).length;
    for (const entry of msg.entries.slice(0, MAX)) {
      const text = redactTerm(entry.text);
      if (!text || !looksTranslatable(text)) continue;
      const old = s.entries[text];
      if (!old && size >= MAX) continue;
      if (!old) size++;
      s.entries[text] = { n: Math.min((old?.n || 0) + Math.max(1, Math.min(Number(entry.n) || 1, 10000)), 1000000), tool: TOOLS.has(entry.tool) ? entry.tool : 'other', flags: classifyFlags(text), contexts: contexts([...(old?.contexts || []), { ...entry.context, programVersion: chrome.runtime.getManifest().version }]), updatedAt: now };
    }
    await save(s); return { ok: true };
  });
  if (msg.type === 'VC_MISSING_PRUNE') return serial(async () => {
    if (!globalThis.ROSETTA_DICTIONARY.LANGUAGES.includes(msg.lang)) return { ok: false };
    let dict;
    try { dict = (await ROSETTA_DICTIONARY.load(msg.lang, { localOnly: true })).data; }
    catch (_) { return { ok: false }; }
    const s = await state();
    for (const text of Object.keys(s.entries)) if (Object.hasOwn(dict, text)) delete s.entries[text];
    await save(s); return { ok: true };
  });
  if (!extensionPage(sender)) return { ok: false };
  if (msg.type === 'VC_MISSING_CLEAR') return serial(async () => {
    const s = { generation: crypto.randomUUID(), entries: {} }; await save(s); return { ok: true };
  });
  if (msg.type === 'VC_MISSING_EXPORT') return serial(async () => {
    const s = await state(); await save(s);
    const entries = Object.entries(s.entries).map(([text, meta]) => ({ text, count: meta.n, tool: meta.tool, flags: meta.flags, contexts: meta.contexts })).sort((a, b) => a.tool.localeCompare(b.tool) || b.count - a.count || a.text.localeCompare(b.text));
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
    ROSETTA_DICTIONARY.load(lang, { force: true }).then(async result => {
      await chrome.storage.local.set({ updateJob: { state: result.stale ? 'fallback' : 'done', lang, version: result.version, finishedAt: Date.now() } });
    }).catch(async () => {
      await chrome.storage.local.set({ updateJob: { state: 'error', lang, finishedAt: Date.now() } });
    }).finally(() => { clearInterval(keepAlive); activeUpdate = null; });
    return { state: 'running', lang };
  }
  return { ok: false };
}
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg || !/^VC_(?:MISSING_|UPDATE_|FRAME_STATUS)/.test(msg.type)) return;
  handle(msg, sender).then(respond, error => respond({ error: error.message }));
  return true;
});
