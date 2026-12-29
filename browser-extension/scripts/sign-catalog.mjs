// Node's established ECDSA implementation signs the exact catalog bytes. Never commit the key.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { generateKeyPairSync, createPrivateKey, sign } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ext = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keyPath = process.env.ROSETTA_SIGNING_KEY || resolve(homedir(), '.config/vcf-rosetta/catalog-signing-private.pem');
if (process.argv.includes('--init')) {
  if (existsSync(keyPath) || existsSync(resolve(ext, 'trusted-keys.json'))) throw new Error('Key already initialized; rotation requires an explicit release of the new public key.');
  mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' });
  writeFileSync(resolve(ext, 'trusted-keys.json'), JSON.stringify({ 'catalog-2026-01': publicKey.export({ format: 'jwk' }) }, null, 2) + '\n');
  console.log('Catalog key initialized outside the repository. Back up the private key securely.');
}
const key = createPrivateKey(readFileSync(keyPath));
const payload = readFileSync(resolve(ext, 'langs.json'));
const keyId = process.env.ROSETTA_SIGNING_KEY_ID || 'catalog-2026-01';
const signature = sign('sha256', payload, { key, dsaEncoding: 'ieee-p1363' });
writeFileSync(resolve(ext, 'langs.signed.json'), JSON.stringify({ keyId, payload: payload.toString('base64'), signature: signature.toString('base64') }, null, 2) + '\n');
console.log('Signed language catalog.');
