// Read-only local/CI gate. Uses public keys; no signing key required.
import { languages, packageFiles } from './package-files.mjs';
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
check(langs.length === languages.length && languages.every(l => langs.includes(l)), 'Unexpected language set');
const git = args => execFileSync('git', args, { cwd: ext, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 20 * 1024 * 1024 });
const tags = new Set(git(['tag', '-l', 'v*']).toString().split('\n'));
const committed = JSON.parse(git(['show', 'HEAD:browser-extension/langs.json']));

for (const lang of langs) {
  const m = catalog.languages[lang];
  check(createHash('sha256').update(read('dict.' + lang + '.json')).digest('hex') === m.sha256, 'Dictionary hash mismatch: ' + lang);
  check(/^\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(m.version), 'Invalid version: ' + lang);
  const old = committed.languages[lang];
  check(!old || old.sha256 === m.sha256 || old.version !== m.version, 'Changed dictionary requires a new version: ' + lang);
  // HEAD and the checkout are the same in CI. The CDN serves bytes from the tag.
  const tag = 'v' + m.version;
  if (tags.has(tag)) {
    const tagged = git(['show', tag + ':browser-extension/dict.' + lang + '.json']);
    check(createHash('sha256').update(tagged).digest('hex') === m.sha256, 'Dictionary differs from published ' + tag + ': ' + lang);
  }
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
    const expected = packageFiles(file.endsWith('-offline.zip'));
    check(JSON.stringify(names.sort()) === JSON.stringify(expected), 'Missing, unexpected or duplicate package file in ' + file);
    for (const entry of expected) {
      const bytes = execFileSync('unzip', ['-p', resolve(ext, file), entry], { maxBuffer: 20 * 1024 * 1024 });
      check(bytes.equals(read(entry)), 'Archive/source mismatch: ' + entry);
    }
    console.log('Verified ' + file);
  }
}
console.log('Catalog signature, dictionary versions, hashes and release links verified.');
