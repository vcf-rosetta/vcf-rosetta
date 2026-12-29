'use strict';
const I = window.ROSETTA_I18N;
let ui = 'en',
  data;
const t = (key) => I.t(ui, key);
const COMPONENTS = {
  vcenter: 'vCenter',
  hyperarmor: 'HyperArmor',
  'aria-ops': 'VCF Operations',
  nsx: 'NSX',
  'aria-automation': 'VCF Automation',
  sddc: 'SDDC Manager',
  log: 'VCF Operations for Logs',
  all: '—',
};
const json = async (name) => (await fetch(chrome.runtime.getURL('data/' + name + '.json'))).json();
function row(target, values) {
  const tr = document.createElement('tr');
  for (const value of values) {
    const td = document.createElement('td');
    td.textContent = value;
    tr.append(td);
  }
  document.getElementById(target).append(tr);
}
function render() {
  document.documentElement.lang = ui;
  document.getElementById('uilang').value = ui;
  document.getElementById('uilang').setAttribute('aria-label', t('uiTip'));
  document.getElementById('termLanguage').setAttribute('aria-label', t('language'));
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.dataset.i18n);
  });
  for (const id of ['coverage', 'terms', 'history']) document.getElementById(id).replaceChildren();
  drawCoverage();
  for (const r of data.terminology.terms)
    row('terms', [r.term, COMPONENTS[r.component], t(r.source), r.languages.join(' · '), t(r.review)]);
  for (const r of data.history.releases) {
    const h = document.createElement('h3');
    h.textContent = 'v' + r.version;
    const p = document.createElement('p');
    p.textContent = r.summary[ui] || r.summary.en;
    document.getElementById('history').append(h, p);
  }
}
const languages = ['zh-CN', 'zh-TW', 'de', 'it', 'ko'];
const statusLabels = new Map([
  ['field-partial', 'partialShort'],
  ['feedback', 'feedbackState'],
  ['pending', 'waiting'],
]);
const issue = document.getElementById('contribute');
const feedbackTemplate = issue.href;
const coverage = document.getElementById('coverage');
const resetSelection = document.getElementById('unselect');
const ruleToggle = document.getElementById('showRules');
let selection = null;

function light(status) {
  const icon = document.getElementById('bulb').content.firstElementChild.cloneNode(true);
  icon.classList.add(status);
  return icon;
}
const languageNames = new Map();

function chooseCell(button) {
  selection = button ? button.dataset.key : null;
  for (const cell of coverage.querySelectorAll('button')) {
    cell.setAttribute('aria-pressed', String(cell === button));
  }
  resetSelection.hidden = !button;
  const target = document.getElementById('target');
  if (!button) {
    issue.href = feedbackTemplate;
    target.textContent = t('pickReport');
    return;
  }

  // Only bundled identifiers are allowed in this URL. No page text, active
  // hostname, user settings, collected terms, or file paths leave the browser.
  const { component, version, lang } = button.dataset;
  const name = COMPONENTS[component];
  const url = new URL(feedbackTemplate);
  url.searchParams.set('title', '[i18n] ' + name + ' ' + version + ' · ' + lang);
  url.searchParams.set('lang', lang);
  url.searchParams.set('context', name + ' ' + version);
  issue.href = url.href;
  target.textContent = [name + ' ' + version, languageNames.get(lang), t(button.dataset.label)].join(' · ');
}
coverage.addEventListener('click', (e) => {
  const cell = e.target.closest('button[data-key]');
  if (cell) chooseCell(cell.dataset.key === selection ? null : cell);
});
resetSelection.addEventListener('click', () => {
  const old = coverage.querySelector('[aria-pressed="true"]');
  chooseCell(null);
  old?.focus();
});
ruleToggle.addEventListener('click', () => {
  const rules = document.getElementById('rules');
  rules.hidden = !rules.hidden;
  ruleToggle.setAttribute('aria-expanded', String(!rules.hidden));
});

function drawCoverage() {
  const legend = document.getElementById('legend');
  legend.replaceChildren();
  for (const [status, label] of statusLabels) {
    const entry = document.createElement('span');
    entry.append(light(status), t(label));
    legend.append(entry);
  }
  const names = new Intl.DisplayNames([ui], { type: 'language' });
  for (const code of languages) {
    const tag = code === 'zh-CN' ? 'zh-Hans' : code === 'zh-TW' ? 'zh-Hant' : code;
    languageNames.set(code, names.of(tag));
  }
  for (const opt of document.getElementById('termLanguage').options) {
    opt.textContent = languageNames.get(opt.value);
  }
  // Group by version as well as component. A workflow tested on one console
  // release cannot attest to its translation on another.
  const rows = new Map();
  for (const r of data.coverage.rows) {
    const key = r.component + '|' + r.consoleVersion;
    if (!rows.has(key))
      rows.set(key, { component: r.component, version: r.consoleVersion, states: new Map() });
    rows.get(key).states.set(r.language, r.status);
  }
  const header = document.createElement('tr');
  for (const text of [t('componentLabel'), t('environmentVersion'), ...languageNames.values()]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = text;
    header.append(th);
  }
  document.getElementById('languages').replaceChildren(header);
  let selected;
  for (const item of rows.values()) {
    const tr = document.createElement('tr');
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = COMPONENTS[item.component];
    const version = document.createElement('td');
    version.textContent = item.version;
    tr.append(label, version);
    for (const lang of languages) {
      const status = item.states.get(lang) || 'pending';
      const key = [item.component, item.version, lang].join('|');
      const labelKey = statusLabels.get(status) || 'unknown';
      const cell = document.createElement('td');
      const button = document.createElement('button');
      button.type = 'button';
      Object.assign(button.dataset, {
        key,
        component: item.component,
        version: item.version,
        lang,
        status,
        label: labelKey,
      });
      const title = [label.textContent, item.version, languageNames.get(lang), t(labelKey)].join(' · ');
      button.title = title;
      button.setAttribute('aria-label', title);
      button.append(light(status));
      if (status !== 'pending') button.append(t(labelKey));
      cell.append(button);
      tr.append(cell);
      if (key === selection) selected = button;
    }
    coverage.append(tr);
  }
  chooseCell(selected || null);
}

const tabs = [...document.querySelectorAll('[role=tab]')];
function activate(chosen) {
  tabs.forEach((tab) => {
    const active = tab === chosen;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  });
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => activate(tab));
  tab.addEventListener('keydown', (e) => {
    const idx = {
      ArrowLeft: (i + tabs.length - 1) % tabs.length,
      ArrowRight: (i + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (idx === undefined) return;
    e.preventDefault();
    activate(tabs[idx]);
    tabs[idx].focus();
  });
});

let lookupId = 0;
function clearLookup() {
  lookupId++;
  document.getElementById('lookupResult').textContent = '';
}
document.getElementById('uilang').addEventListener('change', async (event) => {
  clearLookup();
  ui = I.resolve(event.target.value);
  await chrome.storage.sync.set({ uiLang: ui });
  render();
});
document.getElementById('lookup').addEventListener('input', clearLookup);
document.getElementById('lookup').addEventListener('submit', async (event) => {
  event.preventDefault();
  const output = document.getElementById('lookupResult');
  const term = document.getElementById('term').value.trim(),
    lang = document.getElementById('termLanguage').value;
  const request = ++lookupId;
  output.textContent = '…';
  try {
    const d = await chrome.runtime.sendMessage({ type: 'VC_DICTIONARY', lang });
    if (request !== lookupId) return;
    const dict = __vcLib.sanitizeDict(JSON.parse(d.raw));
    const context = __vcLib.contextualTerm(term, lang, 'hyperarmor');
    const key = __vcLib.normTerm(term);
    const match = data.terminology.terms.find(
      (r) =>
        __vcLib.normTerm(r.term) === key &&
        r.languages.includes(lang) &&
        (!context || r.component === 'hyperarmor'),
    );
    const matchKey = Object.hasOwn(dict, term) ? term : __vcLib.buildAux(dict)[key];
    const base = matchKey === undefined ? undefined : dict[matchKey];
    output.replaceChildren();
    const pairs = [
      [t('commonTerm'), base || '—'],
      ...(context ? [['HyperArmor', context]] : []),
      [t('sourceLabel'), t(match?.source || (context ? 'context-override' : 'mixed-dictionary'))],
      [t('reviewLabel'), t(match?.review || data.terminology.defaultReview)],
      [t('dictionaryName'), lang + '  v' + d.version],
    ];
    for (const [key, value] of pairs) {
      const pair = document.createElement('div');
      const label = document.createElement('span');
      const result = document.createElement('b');
      label.textContent = key;
      result.textContent = value;
      pair.append(label, result);
      output.append(pair);
    }
  } catch (_) {
    if (request === lookupId) output.textContent = t('dictFailed');
  }
});
(async () => {
  try {
    const [coverage, terminology, history, cfg] = await Promise.all([
      json('coverage'),
      json('terminology'),
      json('dictionary-history'),
      chrome.storage.sync.get({ uiLang: '', lang: 'en' }),
    ]);
    data = { coverage, terminology, history };
    ui = cfg.uiLang ? I.resolve(cfg.uiLang) : I.detect();
    if (cfg.lang !== 'en') document.getElementById('termLanguage').value = cfg.lang;
    render();
  } catch (_) {
    document.getElementById('error').textContent = I.t(ui, 'updateFailed');
  }
})();
