// Minimal HTTPS static server for the R1 verification plug-in.
// Serves plugin.json (manifest) + the ui/ assets over TLS, which is the
// hard requirement for vSphere Client remote plug-in registration.
//
// Usage:
//   1. Generate a self-signed cert (see scripts/gen-cert.sh) with the SAN set
//      to this host's FQDN — vCenter rejects certs whose subjectAltName does
//      not contain the plug-in server hostname (RFC 2818).
//   2. node plugin/server/serve.mjs --cert ./certs/server.crt --key ./certs/server.key --port 8443
//
// This is for R1 testing only. Production serving belongs to the Java 17
// plug-in server (see HLD §4).

import https from "node:https";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHandler } from "./handler.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = join(__dirname, "..");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const port = Number(arg("port", "8443"));
const certPath = arg("cert");
const keyPath = arg("key");

if (!certPath || !keyPath) {
  console.error("ERROR: --cert and --key are required. See scripts/gen-cert.sh.");
  process.exit(1);
}

const host = arg("host", "127.0.0.1");
const origins = arg("origin", "").split(",").filter(Boolean);
const handler = createHandler(PLUGIN_ROOT, { origins });
const [cert, key] = await Promise.all([readFile(certPath), readFile(keyPath)]);
const server = https.createServer({ cert, key }, handler);
server.requestTimeout = 15000;
server.headersTimeout = 10000;
server.listen(port, host, () => {
  console.log(`R1 testing server on https://${host}:${port}`);
  console.log("Remote access requires --host <interface>; cross-origin access requires --origin https://<vcenter-host>.");
});
