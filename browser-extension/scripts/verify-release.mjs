// Read-only local/CI gate. Uses public keys; no signing key required.
import { readFileSync, existsSync } from 'node:fs';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ext = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = file => readFileSync(resolve(ext, file));
const json = file => JSON.parse(read(file));
const manifest = json('manifest.json'), catalog = json('langs.json'), envelope = json('langs.signed.json'), keys = json('trusted-keys.json');
function check(ok, message) { if (!ok) throw new Error(message); }
check(Object.hasOwn(keys, envelope.keyId), 'Unknown catalog key');
check(Object.values(keys).every(key => !key.d && key.kty === 'EC' && key.crv === 'P-256'), 'Only public P-256 keys may be shipped');
const payload = Buffer.from(envelope.payload, 'base64');
check(payload.equals(read('langs.json')), 'Signed catalog differs from langs.json; sign the rebuilt catalog');
check(verify('sha256', payload, { key: createPublicKey({ key: keys[envelope.keyId], format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(envelope.signature, 'base64')), 'Invalid catalog signature');
const langs = Object.keys(catalog.languages);
check(langs.length === 5, 'Expected five languages');
for (const lang of langs) {
  const m = catalog.languages[lang];
  check(createHash('sha256').update(read('dict.' + lang + '.json')).digest('hex') === m.sha256, 'Dictionary hash mismatch: ' + lang);
  // Existing dictionary versions cannot silently change their bytes.
  let oldCatalog;
  try { oldCatalog = JSON.parse(execFileSync('git', ['show', 'HEAD:browser-extension/langs.json'], { cwd: ext, stdio: ['ignore', 'pipe', 'ignore'] })); } catch (_) {}
  const old = oldCatalog?.languages?.[lang];
  check(!old || old.sha256 === m.sha256 || old.version !== m.version, 'Changed dictionary requires a new version: ' + lang);
}
for (const page of ['popup/popup.html', 'options/options.html']) {
  const html = read(page).toString();
  check(html.includes('/releases/latest/download/vcf-rosetta-offline.zip'), 'Stale offline URL: ' + page);
}
if (process.argv.includes('--archives')) {
  for (const file of [`dist/vcf-rosetta-${manifest.version}.zip`, `dist/vcf-rosetta-${manifest.version}-offline.zip`, 'dist/vcf-rosetta-offline.zip']) {
    check(existsSync(resolve(ext, file)), 'Missing archive: ' + file);
    execFileSync('unzip', ['-tq', resolve(ext, file)]);
    const names = execFileSync('unzip', ['-Z1', resolve(ext, file)], { encoding: 'utf8' }).trim().split('\n');
    check(names.every(name => !/(?:^|\/)(?:tests|scripts|node_modules|\.git)(?:\/|$)|\.pem$|^plugin\//.test(name)), 'Unexpected private/development files in ' + file);
    const required = ['manifest.json', 'langs.json', 'trusted-keys.json', 'shared/dictionary.js', 'background/worker.js', 'content/lib.js', 'content/translator.js', 'popup/popup.html', 'popup/popup.js', 'popup/i18n.js', 'popup/updates.js', 'options/options.html', 'reports/report.html', 'reports/report.js', 'data/coverage.json', 'data/terminology.json', 'data/dictionary-history.json'];
    if (file.includes('offline')) required.push(...langs.map(lang => 'dict.' + lang + '.json'));
    else check(!names.some(name => /^dict\./.test(name)), 'Store ZIP unexpectedly contains dictionaries');
    for (const entry of required) check(names.includes(entry), 'Missing packaged file: ' + entry);
    for (const entry of names.filter(name => !name.endsWith('/'))) check(execFileSync('unzip', ['-p', resolve(ext, file), entry], { maxBuffer: 20 * 1024 * 1024 }).equals(read(entry)), 'Archive/source mismatch: ' + entry);
    console.log('Verified ' + file);
  }
}
console.log('Catalog signature, dictionary versions, hashes and release links verified.');
