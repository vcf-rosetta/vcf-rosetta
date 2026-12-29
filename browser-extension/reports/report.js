'use strict';
const I = window.ROSETTA_I18N;
let ui = 'en', data;
const t = key => I.t(ui, key);
const COMPONENTS = { vcenter: 'vCenter', hyperarmor: 'HyperArmor', 'aria-ops': 'VCF Operations', nsx: 'NSX', 'aria-automation': 'Automation', sddc: 'SDDC Manager', log: 'Operations for Logs', all: '—' };
const json = async name => (await fetch(chrome.runtime.getURL('data/' + name + '.json'))).json();
function row(target, values) {
  const tr = document.createElement('tr');
  for (const value of values) { const td = document.createElement('td'); td.textContent = value; tr.append(td); }
  document.getElementById(target).append(tr);
}
function render() {
  document.documentElement.lang = ui;
  document.getElementById('uilang').value = ui;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  for (const id of ['coverage','terms','history']) document.getElementById(id).replaceChildren();
  for (const r of data.coverage.rows) row('coverage', [COMPONENTS[r.component], r.consoleVersion, r.language, t(r.status)]);
  for (const r of data.terminology.terms) row('terms', [r.term, COMPONENTS[r.component], t(r.source), r.languages.join(' · '), t(r.review)]);
  for (const r of data.history.releases) {
    const p = document.createElement('p'); p.textContent = 'v' + r.version + ' — ' + (r.summary[ui] || r.summary.en); document.getElementById('history').append(p);
  }
}
document.getElementById('uilang').addEventListener('change', async event => { ui = I.resolve(event.target.value); await chrome.storage.sync.set({ uiLang: ui }); render(); });
document.getElementById('lookup').addEventListener('submit', async event => {
  event.preventDefault(); const output = document.getElementById('lookupResult');
  const term = document.getElementById('term').value.trim(), lang = document.getElementById('termLanguage').value;
  output.textContent = '…';
  try {
    const d = await ROSETTA_DICTIONARY.load(lang);
    const context = __vcLib.contextualTerm(term, lang, 'hyperarmor');
    const base = d.data[term];
    output.textContent = [term + ' → ' + (base || '—'), ...(context ? ['HyperArmor → ' + context] : []), t('sourceLabel') + ': ' + t(context ? 'context-override' : 'mixed-dictionary'), t('reviewLabel') + ': ' + t(data.terminology.terms.some(r => r.term.toLowerCase() === term.toLowerCase()) ? 'pending' : 'unknown'), lang + ' v' + d.version].join('\n');
  } catch (_) { output.textContent = t('dictFailed'); }
});
(async () => {
  try {
    const [coverage, terminology, history, cfg] = await Promise.all([json('coverage'), json('terminology'), json('dictionary-history'), chrome.storage.sync.get({ uiLang: '', lang: 'en' })]);
    data = { coverage, terminology, history }; ui = cfg.uiLang ? I.resolve(cfg.uiLang) : I.detect();
    if (cfg.lang !== 'en') document.getElementById('termLanguage').value = cfg.lang;
    render();
  } catch (_) { document.getElementById('error').textContent = I.t(ui, 'updateFailed'); }
})();
