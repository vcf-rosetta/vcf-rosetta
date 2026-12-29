// UI subscribes to the persistent worker job; closing the popup does not cancel downloads.
(function () {
  'use strict';
  function mount(getUi) {
    document.getElementById('extensionVersion').textContent = 'v' + chrome.runtime.getManifest().version;
    const status = document.getElementById('updateStatus');
    const button = document.getElementById('updateDictionary');
    const say = (key) => {
      status.textContent = window.ROSETTA_I18N.t(getUi(), key);
    };
    let renderId = 0,
      lastJob,
      jobRevision = 0;
    const readJson = async (name) => (await fetch(chrome.runtime.getURL(name))).json();
    let catalogFiles;
    async function show(job) {
      lastJob = job;
      const current = ++renderId;
      button.disabled = job?.state === 'running';
      const el = document.getElementById('dictionaryNotes');
      if (!el) return;
      try {
        const { lang } = await chrome.storage.sync.get({ lang: 'en' });
        const key = 'dictInfo:' + lang;
        catalogFiles ||= Promise.all([readJson('langs.json'), readJson('data/dictionary-history.json')]);
        const [[catalog, history], saved] = await Promise.all([catalogFiles, chrome.storage.local.get(key)]);
        if (current !== renderId) return;
        const selected = job?.lang === lang;
        const version = saved[key]?.version || catalog.languages[lang]?.version;
        const release = history.releases.find((r) => r.version === version);
        const localize = (key) => window.ROSETTA_I18N.t(getUi(), key);
        const summary = release?.summary[getUi()] || release?.summary.en || localize('noHistory');
        const prefix = document.getElementById('dictInfo') ? '' : lang + ' v' + version + ' · ';
        el.textContent = version ? prefix + summary : '';
        const keys = {
          running: 'updateWorking',
          done: 'updateSaved',
          error: 'updateFailed',
          fallback: 'updateFallback',
        };
        status.textContent = '';
        if (job?.state === 'running' || (selected && keys[job.state])) {
          say(keys[job.state]);
          if (job.version) status.textContent += ' (' + job.lang + ' v' + job.version + ')';
        }
      } catch (_) {
        if (current === renderId) el.textContent = '';
        catalogFiles = null;
      }
    }
    chrome.runtime
      .sendMessage({ type: 'VC_UPDATE_STATUS' })
      .then((job) => {
        if (!jobRevision) show(job);
      })
      .catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.updateJob) {
        ++jobRevision;
        show(changes.updateJob.newValue);
      } else if (
        (area === 'sync' && (changes.lang || changes.uiLang)) ||
        (area === 'local' && Object.keys(changes).some((k) => k.startsWith('dictInfo:')))
      )
        show(lastJob);
    });
    button.addEventListener('click', async () => {
      const revision = ++jobRevision;
      ++renderId;
      button.disabled = true;
      say('updateWorking');
      try {
        const result = await chrome.runtime.sendMessage({ type: 'VC_UPDATE_DICT' });
        if (revision !== jobRevision) return;
        if (result.error) {
          button.disabled = false;
          say(result.error === 'language' ? 'updateChooseLanguage' : 'updateFailed');
        } else show(result);
      } catch (_) {
        if (revision === jobRevision) {
          button.disabled = false;
          say('updateFailed');
        }
      }
    });
    const program = document.getElementById('checkProgramUpdate');
    program.addEventListener('click', () => {
      ++renderId;
      program.disabled = true;
      say('updateWorking');
      chrome.runtime.requestUpdateCheck((result) => {
        program.disabled = false;
        if (chrome.runtime.lastError) {
          say('updateManual');
          return;
        }
        say(
          { update_available: 'updateAvailable', no_update: 'updateCurrent', throttled: 'updateThrottled' }[
            result
          ] || 'updateFailed',
        );
      });
    });
  }
  window.ROSETTA_UPDATES = { mount };
})();
