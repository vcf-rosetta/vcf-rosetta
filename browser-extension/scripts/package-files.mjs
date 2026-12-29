// Allow only shipped assets. New local files, editor backups and test fixtures
// inside extension directories must never be picked up by a recursive zip.
export const languages = ['zh-CN', 'zh-TW', 'de', 'it', 'ko'];
export function packageFiles(offline) {
  return [
    'manifest.json', 'LICENSE', 'NOTICE', 'langs.json', 'trusted-keys.json',
    ...['en', 'zh_CN', 'zh_TW', 'de', 'it', 'ko'].map(name => '_locales/' + name + '/messages.json'),
    ...[16, 32, 48, 128].map(size => 'icons/icon' + size + '.png'),
    'icons/icon.svg', 'background/worker.js', 'content/lib.js', 'content/translator.js',
    'shared/dictionary.js', 'popup/popup.html', 'popup/popup.css', 'popup/popup.js',
    'popup/i18n.js', 'popup/updates.js', 'popup/donate-wechat.jpg',
    'options/options.html', 'options/options.js', 'options/options.css',
    'reports/report.html', 'reports/report.js', 'reports/report.css',
    'data/coverage.json', 'data/terminology.json', 'data/dictionary-history.json',
    ...(offline ? languages.map(lang => 'dict.' + lang + '.json') : []),
  ].sort();
}
