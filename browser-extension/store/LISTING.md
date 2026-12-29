# Chrome Web Store listing — 3.4.53

## Name
VCF 9 UI Translator

## Summary (≤132 characters)
Translate VMware Cloud Foundation console text into your preferred language, locally in your browser.

## Description
VCF 9 UI Translator translates the displayed text of VMware Cloud Foundation administration consoles into your preferred language. Translation happens locally in your browser and does not change server configuration or perform administration actions. You can temporarily view the original English text and switch translation languages without reloading the page or clearing form inputs.

Choose Simplified Chinese, Traditional Chinese, German, Italian, or Korean. English remains the default until you select a translation language. The extension controls are available in six languages.

Translation coverage has been field-tested on VCF 9.1.2, including Simplified Chinese coverage of HyperArmor security workflows. Coverage and terminology continue to improve through user feedback; some text may remain untranslated.

The extension detects supported consoles. If detection misses your console, add its hostname from the popup. Dictionaries are downloaded on demand, verified, and cached locally. Updates run in the background and retain an available verified copy if a download fails. A separate offline package includes all dictionaries.

Optional untranslated-term collection is off by default. Collected terms remain local, with automatic masking of common identifiers and a JSON preview before export. Exports include translation language, component, and program and dictionary versions to help reproduce issues. Console version and reproduction steps are optional. Review exported files for remaining sensitive information before sharing. The extension has no upload function. Preferences may sync through Chrome Sync when enabled.

VCF 9 UI Translator is an independent community project, unaffiliated with Broadcom or VMware. It does not distribute VMware software.

## Single purpose
Translate displayed VMware / VCF console interface text locally into the user's chosen language.

## Permission justifications
- **storage** stores preferences in Chrome sync storage, and verified dictionary caches, update status and optional collected terms locally. Chrome may sync preferences through the user's Google account.
- **unlimitedStorage** accommodates five cached dictionaries and bounded optional feedback without evicting a verified fallback dictionary.
- **activeTab** reads the active tab URL for explicit site controls and reloads the console after a language or site setting change. It does not record a browsing history log.
- **Content-script matches (`https://*/*`)** support consoles on arbitrary customer-owned internal hostnames. The script checks page title and UI markers before loading a dictionary or translating. A generic `/ui` path or Clarity framework alone does not activate it. Users can explicitly add consoles that detection misses. Detection itself reads limited page markers.
- **CDN host permissions** allow only the three configured jsDelivr endpoints for signed catalog and dictionary JSON downloads. No remote executable code is downloaded.

## Privacy declarations
Do not declare that the extension never accesses user data. It handles displayed website text and active-site addresses for its stated purpose, with optional local collection. Keep the current Website content / Web history declarations aligned with actual functionality, Chrome's definitions and the published policy. Local processing is still data handling under the policy.

Privacy policy: https://vcf-rosetta.github.io/vcf-rosetta/privacy.html

Official references: https://developer.chrome.com/docs/webstore/program-policies/user-data-faq and https://developer.chrome.com/docs/webstore/cws-dashboard-privacy
