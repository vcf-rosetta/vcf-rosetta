// Shared update controls for the popup and options page.
(function () {
  'use strict';
  const CDN_HOSTS = ['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'gcore.jsdelivr.net'];
  const ROOT = '/gh/vcf-rosetta/vcf-rosetta@';
  const LANGUAGES = ['zh-CN', 'zh-TW', 'de', 'it', 'ko'];
  const MAX_BYTES = 20 * 1024 * 1024;

  function validateDictionary(value) {
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('dictionary');
    const entries = Object.entries(value);
    if (!entries.length || entries.length > 150000) throw new Error('dictionary');
    const result = Object.create(null);
    const placeholders = /\{\d+\}|%\d*\$?[sd@]/g;
    for (const [key, text] of entries) {
      if (!key.trim() || typeof text !== 'string' || !text.trim()) throw new Error('dictionary');
      if ((key.match(placeholders) || []).sort().join() !== (text.match(placeholders) || []).sort().join()) throw new Error('dictionary');
      result[key] = text;
    }
    return result;
  }

  function compareVersions(a, b) {
    const left = a.split('.').map(Number);
    const right = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
    }
    return 0;
  }

  async function fetchBytes(host, ref, name) {
    const response = await fetch('https://' + host + ROOT + ref + '/' + name, {
      cache: 'no-store', signal: AbortSignal.timeout(20000), credentials: 'omit',
    });
    if (!response.ok || Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('download');
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) throw new Error('download');
    return bytes;
  }

  async function downloadDictionary(lang) {
    const bundled = await (await fetch(chrome.runtime.getURL('langs.json'))).json();
    let meta = bundled.languages[lang];
    for (const host of CDN_HOSTS) {
      try {
        const bytes = await fetchBytes(host, 'main', 'browser-extension/langs.json');
        const candidate = JSON.parse(new TextDecoder().decode(bytes)).languages[lang];
        if (/^\d+\.\d+\.\d+$/.test(candidate.version) && /^[a-f0-9]{64}$/.test(candidate.sha256) &&
            compareVersions(candidate.version, meta.version) > 0) meta = candidate;
      } catch (error) { /* Try the next mirror and retain the packaged catalog. */ }
    }
    for (const host of CDN_HOSTS) {
      try {
        const bytes = await fetchBytes(host, 'v' + meta.version, 'browser-extension/dict.' + lang + '.json');
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        if (hash !== meta.sha256) throw new Error('hash');
        return { version: meta.version, data: validateDictionary(JSON.parse(new TextDecoder().decode(bytes))) };
      } catch (error) { /* Preserve the installed dictionary until a complete download succeeds. */ }
    }
    throw new Error('download');
  }

  function mount(getUi) {
    const version = chrome.runtime.getManifest().version;
    document.getElementById('extensionVersion').textContent = 'v' + version;
    const status = document.getElementById('updateStatus');
    const say = key => { status.textContent = window.ROSETTA_I18N.t(getUi(), key); };
    const buttons = Array.from(document.querySelectorAll('[data-update-action]'));
    async function language() {
      const cfg = await chrome.storage.sync.get({ lang: 'en' });
      if (!LANGUAGES.includes(cfg.lang)) throw new Error('language');
      return cfg.lang;
    }
    async function save(lang, record) {
      await chrome.storage.local.set({ ['dictOverride:' + lang]: { ...record, extensionVersion: version } });
      say('updateSaved');
    }
    async function busy(task) {
      buttons.forEach(button => { button.disabled = true; });
      say('updateWorking');
      try { await task(); }
      catch (error) { say(error.message === 'language' ? 'updateChooseLanguage' : 'updateFailed'); }
      finally { buttons.forEach(button => { button.disabled = false; }); }
    }
    const checkProgram = document.getElementById('checkProgramUpdate');
    checkProgram.addEventListener('click', () => {
      checkProgram.disabled = true;
      say('updateWorking');
      chrome.runtime.requestUpdateCheck((result) => {
        checkProgram.disabled = false;
        if (chrome.runtime.lastError) { say('updateManual'); return; }
        const keys = { update_available: 'updateAvailable', no_update: 'updateCurrent', throttled: 'updateThrottled' };
        say(keys[result] || 'updateFailed');
      });
    });
    document.getElementById('updateDictionary').addEventListener('click', () => busy(async () => {
      const lang = await language();
      await save(lang, await downloadDictionary(lang));
    }));
    const file = document.getElementById('dictionaryFile');
    document.getElementById('importDictionary').addEventListener('click', () => file.click());
    file.addEventListener('change', () => busy(async () => {
      try {
        const lang = await language();
        const selected = file.files[0];
        if (!selected) return;
        if (selected.name !== 'dict.' + lang + '.json' || selected.size > MAX_BYTES) throw new Error('dictionary');
        const data = validateDictionary(JSON.parse(await selected.text()));
        await save(lang, { version: 'local', data });
      } finally { file.value = ''; }
    }));
  }
  window.ROSETTA_UPDATES = { mount, validateDictionary, compareVersions };
})();
