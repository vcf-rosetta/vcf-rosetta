# VCF Rosetta 3.4.52

This revision addresses the Chrome Web Store Yellow Argon metadata rejection.
The six localized manifest descriptions now state the translation purpose as a
single sentence instead of enumerating product/component names. Store summaries
and full descriptions have also been rewritten to describe actual workflows in
context, with localized copies in `browser-extension/store/LOCALIZED-LISTINGS.md`.

There are no translation-engine or dictionary changes relative to local 3.4.51.
The maintenance fixes from that build are included. The program version is bumped
to permit a fresh package upload; the dictionaries retain version 3.4.48.

Resubmission steps:

1. Upload `dist/3.4.52/chrome-web-store/vcf-rosetta-3.4.52.zip` to the existing item.
   Its manifest supplies the corrected short descriptions in all six languages.
2. Replace each existing language's full store description using the matching
   section in `browser-extension/store/LOCALIZED-LISTINGS.md`. Uploading a package
   does not replace manually maintained full descriptions.
3. Save and inspect all localized listing previews, then resubmit for review.
   Approval remains at the store's discretion. This local task does not submit or
   publish the extension, and does not initiate an appeal.

Policy reference:
https://developer.chrome.com/docs/webstore/program-policies/listing-requirements

The cited policy identifies lists of sites/brands/keywords without substantial
added value as an example of keyword spam. Compatibility details are retained in
ordinary explanatory paragraphs rather than a component list in the summary.
