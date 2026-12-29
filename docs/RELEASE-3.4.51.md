# VCF Rosetta 3.4.51

This maintenance release updates the extension program, shared download engine,
collection pipeline, six localized interfaces, R1 test server and release tooling.
The five full dictionaries retain version 3.4.48 because their bytes are unchanged.
HyperArmor security-action overrides are shipped with the program in all five
translation languages, preserving the existing storage meaning of “Block”.

- One dictionary loader verifies signed catalogs with a packaged public key and
  checks every downloaded dictionary against an authenticated SHA-256. Old local
  overrides cannot bypass checks. Download limits cover the entire streamed body.
- Successful updates survive program upgrades and continue discovering newer signed
  catalogs. Failed updates preserve a verified copy. Downloads run in the extension
  worker and remain independent of the popup lifetime, with persistent status.
- Allowlisted hostnames/IPs match exactly after normalization. A generic `/ui` path
  or framework alone no longer identifies a console. Explicit site addition remains
  available for consoles that detection misses.
- One background writer merges collection deltas across tabs and frames. Generation
  markers prevent old pages from restoring cleared results. Common identifiers are
  masked, page-title/hostname metadata is omitted, and exports have a local preview.
  Collection remains off by default, capped at 5,000 terms; expired records are
  removed on next access after 30 days. Redaction is best-effort.
- DOM traversal uses iterative work queues bounded per frame, handles open Shadow
  DOM and recycled nodes, and leaves iframe traversal to each frame's own script.
- Site editing saves automatically with feedback. Update and dictionary-state
  messages are localized. The offline link uses the stable latest-release asset.
- The R1 testing server handles malformed URLs without uncaught rejection, limits
  methods, uses explicit origin controls and loopback binding by default, and omits
  internal paths from errors. Remote deployments need the documented host/origin flags.
- Privacy policy, store listing and submission guidance reflect local page-text
  handling, optional collection, Chrome settings sync and CDN requests.
- CI checks catalog signatures, dictionary provenance/version consistency, package
  contents, five-language behavior and browser integration. Action refs are pinned.

Local validation uses synthetic consoles and isolated browser profiles. It does not
replace field testing of this release on VMware Cloud Foundation 9.1.2 / HyperArmor.
The earlier VCF 9.1.2 field validation remains the basis for compatibility wording.

Signing-key operations and release order are documented in [RELEASING.md](RELEASING.md).
