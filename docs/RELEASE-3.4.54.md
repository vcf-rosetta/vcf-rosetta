# VCF Rosetta 3.4.54

This maintenance build updates the extension. All five dictionaries remain
at 3.4.48. The release keeps the existing Chrome permissions and removes the
need to expose dictionaries, the catalog and verification keys to websites.

## Console translation

- Changes to the site list and translation language apply without reloading
  the console. Late downloads cannot replace a more recent language choice.
- Dynamic edits inside editable areas, code blocks and elements marked
  `translate="no"` are skipped. Option text is preserved when the browser
  uses it as the submitted form value.
- HyperArmor action labels retain their context with a trailing colon or
  ellipsis. Detection recognizes VCF Automation with supporting UI markers.

## Dictionary updates and feedback

- The service worker verifies dictionaries and shares concurrent downloads
  across tabs and frames. When a signed release appears before its files reach
  the mirrors, a first installation can fetch the version pinned by the extension.
- The update panel distinguishes an unavailable update from a successful save.
  Opening the language menu no longer loads all dictionary bodies.
- Feedback retains unresolved language contexts. Before export or opt-out,
  the worker requests pending batches from their individual documents.
  The masking rules cover more identifiers and credential formats. Review
  the JSON preview before sharing any file.

## Community testing map

The popup groups translation, feedback and updates in three tabs. The community
map shows field evidence for each component, console version and target language.
Earlier reports cover selected Simplified Chinese workflows in vCenter and
HyperArmor. Reports without a target language still help improve the dictionaries.

Select a cell to prepare a GitHub issue with the component, console version and
target language. Check the exported JSON locally before attaching it to a public
issue. The extension never uploads files. Maintainers distinguish reviewed feedback
from partial field tests and ship changes to the map with the extension.

## Verification

The browser tests load both packaged extensions in isolated Chromium profiles.
They use synthetic console pages and simulated CDN responses. Earlier field
reports for VCF 9.1.2 do not constitute a new field test of this build.

After installing the test dependencies and Chromium, run from the repository root.

```sh
node --test browser-extension/tests/*.test.mjs
node browser-extension/scripts/validate-dicts.mjs
node browser-extension/scripts/pack-store.mjs
node browser-extension/scripts/pack-store.mjs --offline
node browser-extension/scripts/pack-store.mjs --offline --stable-name
node browser-extension/scripts/verify-release.mjs --archives
node browser-extension/tests/browser.mjs --archive
node browser-extension/tests/browser-store.mjs
```
