// UI subscribes to the persistent worker job; closing the popup does not cancel downloads.
(function () {
  'use strict';
  function mount(getUi) {
    document.getElementById('extensionVersion').textContent = 'v' + chrome.runtime.getManifest().version;
    const status = document.getElementById('updateStatus');
    const button = document.getElementById('updateDictionary');
    const say = key => { status.textContent = window.ROSETTA_I18N.t(getUi(), key); };
    async function notes(job) {
      const el = document.getElementById('dictionaryNotes'); if (!el) return;
      try {
        const cfg = await chrome.storage.sync.get({ lang: 'en' });
        const catalog = await (await fetch(chrome.runtime.getURL('langs.json'))).json();
        const history = await (await fetch(chrome.runtime.getURL('data/dictionary-history.json'))).json();
        const saved = (await chrome.storage.local.get('dict:' + cfg.lang))['dict:' + cfg.lang];
        const version = job?.lang === cfg.lang && job.version ? job.version : saved?.version || catalog.languages[cfg.lang]?.version;
        const release = history.releases.find(r => r.version === version);
        el.textContent = version ? cfg.lang + ' v' + version + ' — ' + (release ? (release.summary[getUi()] || release.summary.en) : window.ROSETTA_I18N.t(getUi(), 'noHistory')) : '';
        if (job?.state === 'done') el.textContent += ' ' + window.ROSETTA_I18N.t(getUi(), 'refreshNeeded');
      } catch (_) { el.textContent = ''; }
    }
    notes();
    function show(job) {
      notes(job);
      if (!job || job.state === 'idle') return;
      button.disabled = job.state === 'running';
      const keys = { running: 'updateWorking', done: 'updateSaved', error: 'updateFailed', fallback: 'updateFallback' };
      say(keys[job.state] || 'updateFailed');
      if (job.version) status.textContent += ' (' + job.lang + ' v' + job.version + ')';
    }
    chrome.runtime.sendMessage({ type: 'VC_UPDATE_STATUS' }).then(show).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.updateJob) show(changes.updateJob.newValue); if (area === 'sync' && (changes.lang || changes.uiLang)) notes(); });
    button.addEventListener('click', async () => {
      button.disabled = true; say('updateWorking');
      try {
        const result = await chrome.runtime.sendMessage({ type: 'VC_UPDATE_DICT' });
        if (result.error) { button.disabled = false; say(result.error === 'language' ? 'updateChooseLanguage' : 'updateFailed'); }
        else show(result);
      } catch (_) { button.disabled = false; say('updateFailed'); }
    });
    const program = document.getElementById('checkProgramUpdate');
    program.addEventListener('click', () => {
      program.disabled = true; say('updateWorking');
      chrome.runtime.requestUpdateCheck(result => {
        program.disabled = false;
        if (chrome.runtime.lastError) { say('updateManual'); return; }
        say(({ update_available: 'updateAvailable', no_update: 'updateCurrent', throttled: 'updateThrottled' })[result] || 'updateFailed');
      });
    });
  }
  window.ROSETTA_UPDATES = { mount };
})();
