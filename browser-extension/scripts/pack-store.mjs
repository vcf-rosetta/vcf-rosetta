// 打包浏览器扩展为 zip。
//   node browser-extension/scripts/pack-store.mjs            # 轻量包(商店上架):词典按需从 CDN 下
//   node browser-extension/scripts/pack-store.mjs --offline  # 离线包:把词典内置进包,零联网可用
// 产物:dist/vcf-rosetta-<version>.zip 或 dist/vcf-rosetta-<version>-offline.zip
import { readFileSync, mkdirSync, rmSync, mkdtempSync, renameSync, realpathSync, lstatSync } from "node:fs";
import { packageFiles } from "./package-files.mjs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, "..");                       // browser-extension/
const manifest = JSON.parse(readFileSync(join(ext, "manifest.json"), "utf8"));
const ver = manifest.version;
const OFFLINE = process.argv.includes("--offline");
const stableName = process.argv.includes("--stable-name");

if (stableName && !OFFLINE) {
  throw new Error("--stable-name requires --offline");
}

const files = packageFiles(OFFLINE);
for (const name of files) {
  const file = join(ext, name);
  if (!lstatSync(file).isFile() || realpathSync(file) !== join(realpathSync(ext), name)) {
    throw new Error("Expected regular package file: " + name);
  }
}

const dist = join(ext, "dist");
mkdirSync(dist, { recursive: true });
const filename = stableName ? "vcf-rosetta-offline.zip" : `vcf-rosetta-${ver}${OFFLINE ? "-offline" : ""}.zip`;
const out = join(dist, filename);
// Preserve a prior good ZIP if a build fails halfway through.
const temp = mkdtempSync(join(dist, ".pack-"));
try {
  const archive = join(temp, filename);
  execFileSync("zip", ["-X", "-q", archive, ...files], { cwd: ext, stdio: "inherit" });
  execFileSync("unzip", ["-tq", archive]);
  renameSync(archive, out);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log(`\n打包完成:${out}`);
if (OFFLINE) console.log("离线安装：解压 ZIP，打开 chrome://extensions → 开发者模式 → 加载已解压的文件夹。");
else console.log("上传到 Chrome 开发者后台 → 上传新项目/新版本。清单见 store/SUBMIT-CHECKLIST.md");
