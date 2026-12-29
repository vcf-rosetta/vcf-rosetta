# Security Policy

`vcf-rosetta` ships a browser extension whose content script runs inside VMware
vCenter / VCF administration consoles, and a plug-in server that registers with
vCenter. We take reports affecting that surface seriously.

## Supported versions

Only the latest published extension version receives security fixes. Check the
current version in [`browser-extension/manifest.json`](browser-extension/manifest.json).

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

- Preferred: GitHub **private vulnerability reporting** — the *Report a vulnerability*
  button under this repository's **Security** tab.
- Alternatively, email **mycloud2015@126.com** (subject prefixed `SECURITY:`).

Please include: affected component (extension / plug-in server / dictionary
pipeline), version, a description, and reproduction steps or a proof of concept.

We aim to acknowledge within **5 business days** and to agree on a disclosure
timeline once the issue is confirmed. Please allow us a reasonable window to ship
a fix before any public disclosure.

## Scope notes

- **Dictionaries** use a single loader for automatic loading and manual updates.
  The packaged `langs.json` is the baseline trust anchor. New catalogs are accepted
  only after Web Crypto ECDSA P-256 / SHA-256 signature verification against the
  packaged `trusted-keys.json`. Every dictionary is checked against its authenticated
  SHA-256 before parsing and caching. Git tags provide version addressing, not an
  independent authenticity guarantee. Unsigned catalogs and unverified overrides
  are rejected. A failed update retains an authenticated local copy when available.
- **Catalog signing** uses Node's standard crypto implementation. Private keys stay
  outside the repository and extension packages. See
  [`docs/RELEASING.md`](docs/RELEASING.md) for signing, backup and rotation.
- **Collection** is opt-in, centrally merged by the extension worker, bounded to
  5,000 terms with 30-day retention, and minimized before storage/export. Redaction
  is best-effort; users must review exports before sharing.
- **The plug-in server** (`plugin/`) is a self-hosted, operator-run component. By
  default the vCenter registration path verifies TLS; report any path that weakens
  this without an explicit opt-in.
- This is an independent, community project **not affiliated with or endorsed by
  Broadcom / VMware**.
