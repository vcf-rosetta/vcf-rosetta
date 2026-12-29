// The worker owns all dictionary downloads and verification.
(function (root) {
  'use strict';
  const LANGUAGES = ['zh-CN', 'zh-TW', 'de', 'it', 'ko'];
  const HOSTS = ['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net'];
  const MAX_BYTES = 20 * 1024 * 1024;
  const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;
  function compareVersions(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || !VERSION.test(a) || !VERSION.test(b)) throw new Error('version');
    const aa = a.split('.').map(Number), bb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) if (aa[i] !== bb[i]) return aa[i] > bb[i] ? 1 : -1;
    return 0;
  }
  function validateDictionary(value) {
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('dictionary');
    const entries = Object.entries(value), result = Object.create(null);
    if (!entries.length || entries.length > 150000) throw new Error('dictionary');
    const tokens = /\{\d+\}|%\d*\$?[sd@]/g;
    for (const [key, text] of entries) {
      if (!key.trim() || typeof text !== 'string' || !text.trim() || key.length > 32768 || text.length > 32768) throw new Error('dictionary');
      if ((key.match(tokens) || []).sort().join() !== (text.match(tokens) || []).sort().join()) throw new Error('dictionary');
      result[key] = text;
    }
    return result;
  }
  async function hash(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
  }
  // Deadline remains active while streaming the entire body, including a stalled tail.
  async function fetchBytes(url, { maxBytes = MAX_BYTES, timeoutMs = 12000 } = {}) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
    let reader;
    try {
      const response = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: ctl.signal });
      if (!response.ok || Number(response.headers.get('content-length')) > maxBytes) throw new Error('download');
      reader = response.body.getReader();
      const chunks = []; let length = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maxBytes) throw new Error('size');
        chunks.push(value);
      }
      const result = new Uint8Array(length); let offset = 0;
      for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
      return result;
    } finally {
      ctl.abort();
      if (reader) await reader.cancel().catch(() => {});
      clearTimeout(timer);
    }
  }
  const decode = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const from64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  async function localJson(file) { return JSON.parse(decode(await fetchBytes(chrome.runtime.getURL(file)))); }
  function validateCatalog(value) {
    if (!value || !value.languages) throw new Error('catalog');
    for (const lang of LANGUAGES) {
      const m = value.languages[lang];
      if (typeof m?.version !== 'string' || !VERSION.test(m.version) || typeof m.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(m.sha256)) throw new Error('catalog');
    }
    return value;
  }
  async function verifyCatalog(envelope, keys) {
    if (!envelope || typeof envelope.payload !== 'string' || envelope.payload.length > 128000 || typeof envelope.signature !== 'string') throw new Error('signature');
    if (!Object.hasOwn(keys, envelope.keyId)) throw new Error('signature');
    const key = await crypto.subtle.importKey('jwk', keys[envelope.keyId], { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const bytes = from64(envelope.payload);
    if (!await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, from64(envelope.signature), bytes)) throw new Error('signature');
    return validateCatalog(JSON.parse(decode(bytes)));
  }
  async function load(lang, { force = false, localOnly = false } = {}) {
    if (!LANGUAGES.includes(lang)) throw new Error('language');
    const catalogKey = 'verifiedCatalog:' + lang;
    const [bundled, keys, stored] = await Promise.all([localJson('langs.json'), localJson('trusted-keys.json'), chrome.storage.local.get(['dict:' + lang, catalogKey])]);
    validateCatalog(bundled);
    const baseline = bundled.languages[lang];
    let meta = baseline, proof = null;
    const choices = [];
    async function consider(envelope) {
      const catalog = await verifyCatalog(envelope, keys);
      if (compareVersions(catalog.languages[lang].version, meta.version) > 0) { meta = catalog.languages[lang]; proof = envelope; }
    }
    if (stored[catalogKey]) try { await consider(stored[catalogKey]); } catch (_) { /* Ignore unverified metadata. */ }
    async function checked(raw, version, sha256, catalog, from) {
      let trusted = bundled.languages[lang];
      if (version !== trusted.version && catalog) trusted = (await verifyCatalog(catalog, keys)).languages[lang];
      if (version !== trusted.version || sha256 !== trusted.sha256 || await hash(new TextEncoder().encode(raw)) !== trusted.sha256) throw new Error('hash');
      return { data: validateDictionary(JSON.parse(raw)), version, sha256, from, raw, catalog };
    }
    const saved = stored['dict:' + lang];
    if (saved?.catalog) try { await consider(saved.catalog); } catch (_) {}
    if (saved) try {
      const raw = saved.raw || JSON.stringify(saved.data);
      choices.push(await checked(raw, saved.version, saved.sha256 || bundled.languages[lang].sha256, saved.catalog, 'cache'));
    } catch (_) { /* Old overrides/corrupt caches never bypass verification. */ }
    let hasBundle = false;
    try {
      const bytes = await fetchBytes(chrome.runtime.getURL('dict.' + lang + '.json'));
      const m = bundled.languages[lang];
      choices.push(await checked(decode(bytes), m.version, m.sha256, null, 'bundled'));
      hasBundle = true;
    } catch (_) { /* Store package intentionally omits dictionaries. */ }
    choices.sort((a, b) => compareVersions(b.version, a.version));
    // Offline installs stay entirely offline unless the user explicitly requests an update.
    if ((hasBundle && !force) || localOnly) {
      if (choices[0]) return choices[0];
      throw new Error('download');
    }
    let catalogCurrent = false;
    for (const host of HOSTS) {
      try {
        const envelope = JSON.parse(decode(await fetchBytes('https://' + host + '/gh/vcf-rosetta/vcf-rosetta@main/browser-extension/langs.signed.json', { maxBytes: 128000, timeoutMs: 4000 })));
        const candidate = (await verifyCatalog(envelope, keys)).languages[lang];
        const delta = compareVersions(candidate.version, meta.version);
        if (delta < 0 || (delta === 0 && candidate.sha256 !== meta.sha256)) continue;
        if (delta > 0) { meta = candidate; proof = envelope; }
        catalogCurrent = true;
        break;
      } catch (_) { /* Try another mirror; retain the bundled trust baseline. */ }
    }
    if (choices[0] && !catalogCurrent) return { ...choices[0], stale: true };
    if (choices[0] && !force && choices[0].version === meta.version) return choices[0];
    // A signed catalog can reach a mirror before its tagged dictionary. A first
    // install can still use the version pinned by the extension in that case.
    const targets = [{ ...meta, proof }];
    if (!choices.length && meta !== baseline) targets.push({ ...baseline, proof: null });
    for (const target of targets) {
      for (const host of HOSTS) {
        let record;
        try {
          const bytes = await fetchBytes('https://' + host + '/gh/vcf-rosetta/vcf-rosetta@v' + target.version + '/browser-extension/dict.' + lang + '.json');
          record = await checked(decode(bytes), target.version, target.sha256, target.proof, 'cdn');
        } catch (_) { continue; }
        // Commit the proof together with the verified bytes, never in advance.
        const { raw, version, sha256, catalog } = record;
        try {
          await chrome.storage.local.set({
            ['dict:' + lang]: { raw, version, sha256, catalog },
            ['dictInfo:' + lang]: { version, sha256 },
            [catalogKey]: catalog,
          });
        } catch (_) {
          // The valid download can still serve this page. Retrying other CDNs
          // would not fix a local storage failure.
          return { ...record, uncached: true };
        }
        await chrome.storage.local.remove('dictOverride:' + lang).catch(() => {});
        return { ...record, stale: !catalogCurrent || target.version !== meta.version };
      }
    }
    if (choices[0]) return { ...choices[0], stale: true };
    throw new Error('download');
  }
  root.ROSETTA_DICTIONARY = { load, validateDictionary, compareVersions, fetchBytes, hash, verifyCatalog, LANGUAGES };
})(globalThis);
