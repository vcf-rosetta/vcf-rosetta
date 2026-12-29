# Release and dictionary signing

Program and dictionary versions are separate. The popup shows the program version
and the dictionary actually loaded by the active console. An offline package includes
all five dictionaries; normal offline translation does not contact a CDN.

## Catalog signing

The catalog is authenticated with standard ECDSA P-256 / SHA-256. The extension
contains only public JWKs in `browser-extension/trusted-keys.json`. The exact bytes
of `langs.json` are signed into `langs.signed.json` (base64 payload and IEEE P1363
signature). A mutable CDN URL is a discovery mechanism, not the trust anchor.

The maintenance machine's private key is stored outside this repository at
`~/.config/vcf-rosetta/catalog-signing-private.pem` with owner-only permissions.
Back it up securely. Never commit, upload, or put it into a browser package. Set
`ROSETTA_SIGNING_KEY` to use an alternate private-key path and
`ROSETTA_SIGNING_KEY_ID` for its matching public-key identifier.

```sh
node browser-extension/build-dict.mjs
node browser-extension/scripts/sign-catalog.mjs
node --test browser-extension/tests/*.test.mjs
node browser-extension/scripts/validate-dicts.mjs
node browser-extension/scripts/verify-release.mjs
node browser-extension/scripts/pack-store.mjs
node browser-extension/scripts/pack-store.mjs --offline --stable-name
```

The signing command fails if the key is missing. CI verifies existing signatures
with the public key and does not need the private key. Only the initial setup uses
`sign-catalog.mjs --init`; it refuses to overwrite existing trust material.

## Publishing order

1. Rebuild dictionaries from glossary sources. Changed dictionary bytes require a
   new per-language version in `langs.json`, matching the intended release tag.
2. Sign the updated catalog. Run checks and both browser/worker integration suites.
3. Commit all source, dictionaries, catalog, signature and public keys. Create and
   push the required immutable-by-policy release tags before announcing catalogs.
   Never move an existing published tag.
4. Build store and offline packages from that commit. Check ZIP integrity, compare
   packaged manifest/catalog/dictionaries with source, and record SHA-256 checksums.
5. Attach `vcf-rosetta-offline.zip` to the GitHub Release. Check that the stable
   `/releases/latest/download/vcf-rosetta-offline.zip` URL resolves to this release.
   Refresh CDN discovery for `langs.signed.json` only after dictionary tags exist.
6. Upload the store ZIP to Chrome Web Store. Store review status and public store
   version can lag GitHub; report them separately. Keep privacy declarations aligned
   with `browser-extension/store/PRIVACY.md` and `docs/privacy.html`.

The publishing helper refuses unsigned catalogs and missing dictionary tags. The
full release archive checker can be rerun after building:

```sh
node browser-extension/scripts/verify-release.mjs --archives
```

## Rotation and recovery

Add a new public key to `trusted-keys.json` and ship a program update before signing
catalogs with its key ID. Old installed programs cannot trust a newly introduced
key until upgraded. If a key is compromised, remove it in a program update and
replace it with a new key. Do not treat a moved Git tag as a recovery mechanism.
If the private key is lost, existing verified dictionaries keep working; generate
and ship a new public key through a program release to resume signed updates.

Background updates persist status independently of popup lifetime. An interrupted
worker job is reported as failed on reopening; retrying is safe. Failed downloads
never replace the last verified dictionary. Download deadlines cover headers and
body, with streaming size limits and cookie/referrer omission.

Implementation references: [Chrome worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle),
[Web Crypto verification](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/verify).
