#!/usr/bin/env bash
# Run only after committing a rebuilt/signed catalog and preparing its release tags.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
node browser-extension/scripts/validate-dicts.mjs
node browser-extension/scripts/verify-release.mjs
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const catalog = JSON.parse(readFileSync('browser-extension/langs.json'));
for (const version of new Set(Object.values(catalog.languages).map(m => m.version))) {
  const tag = 'v' + version;
  const atTag = JSON.parse(execFileSync('git', ['show', tag + ':browser-extension/langs.json'], { encoding: 'utf8' }));
  for (const [lang, m] of Object.entries(catalog.languages)) if (m.version === version && atTag.languages[lang]?.sha256 !== m.sha256) throw new Error('Tag/catalog mismatch: ' + tag + ' ' + lang);
}
const dirty = execFileSync('git', ['status', '--porcelain', '--', 'browser-extension', 'plugin/i18n'], { encoding: 'utf8' }).trim();
if (dirty) throw new Error('Commit reviewed dictionary/catalog changes before publishing.');
JS
# Push tags before discovery is refreshed. Never force-update an existing tag.
for tag in $(node --input-type=module -e 'import{readFileSync}from"node:fs";console.log([...new Set(Object.values(JSON.parse(readFileSync("browser-extension/langs.json")).languages).map(m=>"v"+m.version))].join(" "))'); do
  git push origin "$tag"
done
git push origin HEAD
curl --fail --silent --show-error --max-time 20 'https://purge.jsdelivr.net/gh/vcf-rosetta/vcf-rosetta@main/browser-extension/langs.signed.json' >/dev/null
printf 'Published verified catalog; check dictionary availability through each release tag.\n'
