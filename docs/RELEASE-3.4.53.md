# VCF Rosetta 3.4.53

This release implements the five agreed product improvements on top of the local
3.4.52 maintenance build. Short store descriptions retain the approved correction
style, without component keyword lists. Full dictionary bytes and versions remain
3.4.48; program version is 3.4.53.

1. **Original English without reloading.** The popup can temporarily restore text
   and translated attributes, then resume translation. Language changes also apply
   in place. Originals live in WeakMaps, are not exported or stored on disk, and
   application changes made while paused are preserved. Each injected frame handles
   its own nodes. Form values and editable content remain untouched.
2. **Coverage report.** Open “Coverage, terminology and dictionary history” in the
   popup or options page. The matrix lists seven components and five languages.
   Earlier user-reported Simplified Chinese vCenter/HyperArmor validation is marked
   partial. Other combinations remain pending. No new field-validation claim is
   made for 3.4.53. Synthetic browser tests are separate from field coverage.
3. **Feedback template.** JSON schema v2 includes program, language, dictionary and
   component context. Identical terms from different languages retain up to ten
   normalized contexts. Legacy records can have no known context. The popup accepts
   an optional console-version selection and reproduction steps, minimizes free text,
   and shows the full preview before local download. No hostname, URL or page-title
   fields are added. Users must review remaining sensitive information.
4. **Terminology review.** A bundled critical-term queue covers actions, permissions
   and certificates. Lookup shows the generic dictionary value separately from a
   HyperArmor override. Mixed-source entries are not labelled officially sourced or
   human-reviewed without provenance. Critical entries are pending human review;
   unknown unlisted terms remain unknown. The review schema supports recording
   reviewer, date and evidence before a term is marked reviewed.
5. **Dictionary changes.** The update panel shows localized notes for the selected
   dictionary, language/version and refresh guidance after saving. The report page
   exposes the bundled dictionary history. Unknown newer dictionary versions show
   that release notes are unavailable rather than inferred changes. Program and
   dictionary versions are explicitly distinguished.

## Maintaining reports

- `browser-extension/data/coverage.json`: add component/version/language evidence
  after actual testing. Do not promote a synthetic DOM test to field validation.
- `browser-extension/data/terminology.json`: maintain the review queue and provenance.
  Reviewed entries require reviewer, review date and evidence; restrict their language
  scope to the language actually reviewed.
- `browser-extension/data/dictionary-history.json`: supply notes in all six interface
  languages for each dictionary version. This file is bundled with the program;
  remote catalogs cannot change these explanatory notes.

Local validation includes original-text recovery, attribute recovery, recycled SPA
nodes, live language switching, unfinished forms, same-origin frames, Shadow DOM,
large tables, coverage labels, term lookup, export contexts and background updates.
A real VCF 9.1.2 / HyperArmor regression pass is still required before field claims
are updated. GitHub publication and Chrome Store submission are separate steps.

Validation result: 41 automated tests and 37 Chromium integration checks passed.
Both ZIP variants passed source-byte, catalog-signature and dictionary-hash checks.
