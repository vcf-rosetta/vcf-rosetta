# 隐私政策 / Privacy Policy — VCF 9 UI Translator

Last updated: 2026-12-25

Canonical URL: https://vcf-rosetta.github.io/vcf-rosetta/privacy.html

## 简体中文

- 本扩展在浏览器中读取并替换支持的 VMware / VCF 控制台显示文本，以提供界面翻译。不会修改服务器配置，也不会代用户执行管理操作。不会读取密码输入框的值。

- 翻译与文本匹配在本机完成。扩展不向项目作者或服务器上传页面内容、主机列表或采集结果，不包含分析或跟踪代码。

- 设置包括语言、启用状态、站点白名单和采集开关，保存在 chrome.storage.sync。若启用 Chrome 同步，这些设置可能经 Google 同步到同一账号的设备。词典、更新状态及采集结果保存在 chrome.storage.local，不参与该设置同步。

- 在线版按需向 jsDelivr CDN 及其镜像请求词典和签名目录。CDN 会收到通常的连接信息，如 IP 地址及所请求文件地址；请求不附带控制台内容、页面网址或 Cookie。外部链接仅在用户点击后打开，对应网站适用其自身政策。离线包正常翻译无需联网，主动点击更新会联网。

- 未翻译词条采集默认关闭。启用后会在本机保存未匹配文本、出现次数、组件类别、筛选标记、翻译语言及程序和词典版本，最多 5,000 条；超过 30 天的记录在下次访问采集功能时清理。不会保存页面标题或来源主机名。自动隐藏常见 IP、主机名、邮箱和标识符，过滤明显的凭据片段，但无法保证任意文本都不含敏感信息。历史采集记录在下次访问采集功能时清理元数据并做同样处理。

- 导出前提供本地 JSON 预览，由用户确认后下载。请在对外分享前检查并进一步脱敏；自行分享的文件会交给所选接收方。扩展没有上传采集文件的功能。

- 可随时关闭采集、清空所有页面累计的词条、移除站点。卸载扩展会移除本设备扩展存储；已下载的 JSON 文件、已分享的副本和其他设备上的设置需另行删除。浏览器可能保留同步设置，具体取决于 Chrome 的同步与删除机制。

- 扩展为识别控制台在 HTTPS 页面运行内容脚本。仅在识别为控制台或用户添加的站点启用翻译；识别可能有遗漏，用户可添加对应站点。默认使用英文，不执行翻译。

## English

- The extension reads and replaces displayed text in supported VMware / VCF consoles to translate their interfaces in your browser. It does not change server configuration or perform administration actions for you. It does not read password input values.

- Translation and text matching happen locally. The extension does not upload page content, host lists, or collected terms to the project authors or a server. It contains no analytics or tracking code.

- Settings such as languages, enabled state, site allowlist, and collection preference use chrome.storage.sync. With Chrome Sync enabled, Google may synchronize these settings to devices signed into the same account. Dictionaries, update status, and collected terms use chrome.storage.local and are not part of that settings synchronization.

- The online package requests dictionaries and signed catalogs from jsDelivr and its mirrors. The CDN receives normal connection information such as your IP address and the requested file URL. Requests omit console content, page URLs, and cookies. External links open only when clicked and are subject to those sites’ policies. Normal translation with the offline package makes no network requests; explicitly requesting an update uses the network.

- Untranslated-term collection is off by default. When enabled, unmatched text, occurrence counts, component categories, filtering flags, translation languages, and program/dictionary versions are stored locally, limited to 5,000 entries; records older than 30 days are removed when collection features next access them. Page titles and source hostnames are not stored. Common IP addresses, hostnames, email addresses, and identifiers are masked and obvious credential fragments are filtered. Arbitrary text may still contain sensitive information. Existing records are minimized and their old metadata removed when collection features next access them.

- Export shows a local JSON preview and downloads only after your confirmation. Review and further redact files before sharing. Files you choose to share go to your chosen recipient. The extension has no function to upload collected files.

- You can disable collection, clear terms accumulated across pages, and remove sites at any time. Uninstalling removes extension storage on this device. Downloaded JSON files, shared copies, and settings on other devices must be deleted separately. Chrome may retain synchronized settings according to its synchronization and deletion mechanisms.

- A content script runs on HTTPS pages to detect consoles. Translation activates only on recognized consoles or sites you add. Detection can miss a console; you can add its site. English is the default and performs no translation.

## Contact

https://github.com/vcf-rosetta/vcf-rosetta
