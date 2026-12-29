import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const json = name => JSON.parse(readFileSync(new URL('../data/' + name + '.json', import.meta.url)));
test('coverage requires explicit evidence and keeps untested combinations pending', () => {
  const rows = json('coverage').rows;
  assert.equal(new Set(rows.map(r => r.component + ':' + r.language)).size, 35);
  for (const row of rows) {
    assert.ok(['field-partial', 'pending'].includes(row.status));
    if (row.status === 'field-partial') {
      assert.equal(row.language, 'zh-CN'); assert.ok(['vcenter','hyperarmor'].includes(row.component));
      assert.equal(row.programUnderFieldTest, 'earlier releases');
    }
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
  for (const lang of UI_LANGS) for (const key of ['showOriginal','resumeTranslation','coverageNote','terminologyNote','dictionaryHistoryNote','feedbackDetails']) assert.equal(typeof STRINGS[lang][key], 'string');
  for (const release of json('dictionary-history').releases) for (const lang of UI_LANGS) assert.ok(release.summary[lang]);
});
