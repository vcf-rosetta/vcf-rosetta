# VCF 9 UI Translator

Real-time UI translation for the **VMware vCenter Server / VCF 9.x** web console — entirely in your browser, no server changes.

> 实时把 **VMware vCenter / VCF 9.x** 控制台界面翻译成你的语言,纯浏览器本地运行,不改动服务器。

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)

---

## What it does · 功能

- **Translates the console as you browse** — client-side DOM text replacement, in real time.
- **5 languages:** 简体中文 · 繁體中文 · Deutsch · Italiano · 한국어. The popup interface itself is localized into 6 languages and follows your browser language by default.
- **Only on vCenter/VCF pages** — the content script first checks for vCenter console markers; on other pages it checks limited detection markers without loading a dictionary or translating. You can add an exact hostname when detection misses a console.
- **Dictionaries** are built from VMware's official localization packs plus curated terminology (53k+ terms) and fetched on demand from this public repo via CDN, then cached locally.

> 浏览即翻译;支持 5 种翻译语言、6 种界面语言;仅在识别为 vCenter/VCF 的页面生效,其他网站不加载、不处理;词典基于官方语言包 + 人工校订(4.8 万+ 词条),按需经 CDN 下载并本地缓存。

## Install · 安装

- **Chrome Web Store:** **[VCF 9 UI Translator](https://chromewebstore.google.com/detail/vcf-9-ui-translator/fcpofclniofejlnhfckblonhecghkbmp)** — or search "VCF 9 UI Translator" in the store.
- **Manual / offline (dictionaries bundled, works air-gapped):** download the latest offline pack → [vcf-rosetta-offline.zip](https://github.com/vcf-rosetta/vcf-rosetta/releases/latest/download/vcf-rosetta-offline.zip) → unzip → `chrome://extensions` → enable Developer mode → "Load unpacked". Suitable for air-gapped / customer sites.

## Privacy · 隐私

Page text is processed locally and is not uploaded by the extension. Preferences may sync through Chrome Sync. Optional untranslated-term collection is stored locally, with best-effort redaction and an export preview. Review exported files before sharing. See [PRIVACY.md](./PRIVACY.md).

> 页面文本在本机处理，扩展不上传页面内容。设置可能通过 Chrome 同步；可选采集仅保存在本机，自动脱敏后仍需在分享前检查。

## Contributing · 贡献

Enable **Collect untranslated terms** in the popup, browse the affected pages, then export a local JSON file. Review the file and share only the relevant UI strings after removing sensitive details.

> 在弹窗开启**「收集未翻译词条」**，浏览相关页面后导出本地 JSON。分享前请检查文件、去掉敏感信息，只提交相关界面词条。

- Issues / new-language requests: <https://github.com/vcf-rosetta/vcf-rosetta/issues>

## This repository · 关于本仓库

This is the **public source repo**: extension source, the terminology/build pipeline, and the built dictionaries (`browser-extension/dict.<lang>.json`) plus the language catalog (`langs.json`) that the extension downloads at runtime via jsDelivr:

```
https://cdn.jsdelivr.net/gh/vcf-rosetta/vcf-rosetta@main/browser-extension/dict.zh-CN.json
```

The store extension package stays lightweight and pulls dictionaries on demand.

## License & disclaimer · 许可与声明

Apache-2.0. A community localization tool — **not affiliated with Broadcom / VMware**, and it does not distribute any VMware software. "VMware", "vCenter", "vSphere" and "VCF" are trademarks of their respective owners.

> Apache-2.0 许可。社区本地化工具,**与 Broadcom / VMware 无隶属关系**,不分发任何 VMware 软件;相关商标归各自所有者。

## Contact · 联系

- Tony Yuan · mycloud2015@126.com
- Jingsong Yang · yjs@tanzu.eu.org
- Wei Zhou · zhouwei008@gmail.com
