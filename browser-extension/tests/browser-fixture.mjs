import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const sourceFile = name => readFile(resolve(source, name), 'utf8');
export const programVersion = JSON.parse(await sourceFile('manifest.json')).version;
export const dictionary = JSON.parse(await sourceFile('langs.json')).languages['zh-CN'];

export async function launchExtension(chromium, kind) {
  const temp = await mkdtemp(resolve(tmpdir(), 'vcf-rosetta-test-'));
  let context;
  async function close() {
    try { await context?.close(); }
    finally { await rm(temp, { recursive: true, force: true }); }
  }
  try {
    let ext = source;
    if (kind !== 'source') {
      const suffix = kind === 'offline' ? '-offline.zip' : '.zip';
      const zip = resolve(source, 'dist/vcf-rosetta-' + programVersion + suffix);
      ext = resolve(temp, 'extension');
      execFileSync('unzip', ['-q', zip, '-d', ext]);
    }
    context = await chromium.launchPersistentContext(resolve(temp, 'profile'), {
      channel: 'chromium', executablePath: process.env.ROSETTA_TEST_CHROME || undefined, headless: true,
      args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
    });
    if (process.env.ROSETTA_TEST_TIMEOUT_MS) context.setDefaultTimeout(Number(process.env.ROSETTA_TEST_TIMEOUT_MS));
    return { context, close };
  } catch (error) {
    await close();
    throw error;
  }
}
