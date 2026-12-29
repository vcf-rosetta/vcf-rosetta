import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const json = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
test('coverage requires explicit evidence and keeps untested combinations pending', () => {
  const rows = json('coverage').rows;
  const indexed = new Map(rows.map(r => [[r.component, r.consoleVersion, r.language].join('|'), r]));
  assert.equal(indexed.size, rows.length);
  for (const component of ['vcenter', 'hyperarmor', 'aria-ops', 'nsx', 'aria-automation', 'sddc', 'log']) {
    for (const language of ['zh-CN', 'zh-TW', 'de', 'it', 'ko']) {
      assert.ok(indexed.has([component, '9.1.2', language].join('|')));
    }
  }
  for (const component of ['vcenter', 'hyperarmor']) {
    assert.equal(indexed.get(component + '|9.1.2|zh-CN').status, 'field-partial');
  }
  for (const row of rows) {
    assert.ok(row.component && row.language && row.consoleVersion);
    assert.ok(['field-partial', 'feedback', 'pending'].includes(row.status));
    if (row.status === 'pending') {
      assert.equal(row.evidenceRef, undefined);
    } else {
      assert.match(row.evidenceRef, /^(docs\/[\w.-]+\.md|https:\/\/github\.com\/vcf-rosetta\/vcf-rosetta\/issues\/\d+)$/);
      if (row.evidenceRef.startsWith('docs/')) {
        assert.ok(readFileSync(new URL('../../' + row.evidenceRef, import.meta.url), 'utf8').trim());
      }
    }
    if (row.status === 'field-partial') assert.ok(row.programUnderFieldTest?.trim());
    else assert.equal(row.programUnderFieldTest, undefined);
  }
});
test('critical terms cannot be certified without review evidence and per-language attribution', () => {
  const data = json('terminology');
  assert.equal(data.defaultReview, 'unknown');
  assert.ok(data.terms.some(r => r.term === 'Delete'));
  for (const row of data.terms) {
    if (row.review === 'reviewed') assert.ok(row.reviewer && row.evidence && row.reviewDate);
    assert.ok(row.languages.length > 0);
    assert.ok(['context-override', 'mixed-dictionary'].includes(row.source));
  }
});
test('new report controls have translations in all six interfaces', () => {
  const context = vm.createContext({ window: {} });
  vm.runInContext(readFileSync(new URL('../popup/i18n.js', import.meta.url), 'utf8'), context);
  const { STRINGS, UI_LANGS } = context.window.ROSETTA_I18N;
  const keys = ['showOriginal', 'resumeTranslation', 'coverageHelp', 'terminologyNote', 'dictionaryHistoryNote',
    'feedbackDetails', 'partialShort', 'feedbackState', 'waiting', 'inviteTitle', 'howToExport', 'publicReminder',
    'githubFeedback', 'pickReport', 'clearSelection', 'rulesTitle', 'reviewRules', 'legacyFeedback', 'matrixHelp'];
  for (const lang of UI_LANGS) {
    for (const key of keys) assert.ok(STRINGS[lang][key]?.trim(), lang + ' ' + key);
    assert.match(STRINGS[lang].howToExport, /JSON/);
    assert.match(STRINGS[lang].publicReminder, /GitHub/);
  }
  for (const release of json('dictionary-history').releases) for (const lang of UI_LANGS) assert.ok(release.summary[lang]);
});
