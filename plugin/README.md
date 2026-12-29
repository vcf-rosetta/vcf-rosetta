# plugin — VCF Rosetta 中文运维助手(vSphere Client 远程插件)

> ⏸️ **状态:暂缓的 POC,默认不部署。** 界面汉化已由 [`../browser-extension/`](../browser-extension/) 完整覆盖;
> 本插件唯一的增量价值在"中文运维**语义层**"(告警解释等),目前还薄(`semantics/` 仅 ~18 条种子),
> 且部署成本高(服务器跑服务 + 证书 + 注册 vCenter)。**当前出货只需扩展**;等语义层做厚再考虑启用。
> 下面的部署文档**仅作 POC 留档**。
>
> 注意:`i18n/`(术语词库)**不随本插件暂缓** —— 它是扩展的活跃词库源,见 [`i18n/README.md`](i18n/README.md)。

部署进 VCF 9.0 / 9.1 的 **remote plug-in**,在 vCenter 里提供原生中文的运维视图。
做的是浏览器翻译做不到的事(解释/语义),而非翻译宿主界面(沙箱限制,翻译交给 `../browser-extension/`)。

## 插件 4 个页面

| 页面 | 内容 | 数据 |
|------|------|------|
| 资产总览 | 集群/主机/虚拟机/数据存储 计数 | 实时(vCenter REST,best-effort) |
| 最近任务 | 任务名/状态中文化 | 实时(best-effort) |
| 告警解释 | 告警 → 中文症状/原因/建议 | 内置库(离线) |
| 术语查询 | 英↔中检索(取自 `i18n/`,zh-CN 现 49,950 条) | 内置词表(离线) |

## 目录

```
plugin/
├── manifest/plugin.json     # 远程插件清单(9.0/9.1,zh-CN i18n)
├── ui/                      # 前端:index.html + app.js + app.css + vc-api.js
├── server/serve.mjs         # HTTPS 服务(托管 plugin.zip)
│   └── install-service.sh   # 装成 systemd 服务(开机自启)
├── i18n/                    # 术语词表(glossary.zh-CN.json 等)
├── semantics/               # 告警解释库
├── scripts/                 # build-zip / gen-cert / get-thumbprint / register-api
├── serve.sh                 # 一键前台启动
└── r1.env(本地,不入库)     # 配置:PLUGIN_HOST / VC_HOST / VC_USER / PORT
```

---

## 部署:三步

### 1) 一次性准备
```bash
cd plugin
cp r1.env.example r1.env          # 填 PLUGIN_HOST / VC_HOST / VC_USER(PORT 默认 8443)
python3 -m venv .venv && source .venv/bin/activate && pip install "pyvmomi>=8.0"   # 仅注册需要
```

### 2) 启动插件服务(二选一)

**A. 持久(推荐,开机自启 + 崩溃自拉 + 一键重启):**
```bash
bash server/install-service.sh
# 之后:sudo systemctl restart vcf-rosetta-plugin
#       sudo systemctl status  vcf-rosetta-plugin
#       journalctl -u vcf-rosetta-plugin -f
```

**B. 临时(前台,关终端即停):**
```bash
bash serve.sh
```
两种都会自动:缺证书就生成、缺 `plugin.zip` 就构建。

### 3) 注册到 vCenter(一次,改版本后重做)
```bash
source .venv/bin/activate
export VC_HOST=vc.example.com VC_USER=administrator@vsphere.local
export PLUGIN_HOST=$(hostname -f) PORT=8443
export PLUGIN_URL=https://$PLUGIN_HOST:$PORT/plugin.zip
export THUMBPRINT=$(bash scripts/get-thumbprint.sh localhost $PORT)
python scripts/register-api.py register
```
然后在 vCenter 触发部署:
```bash
ssh root@<vCenter> 'rm -rf /etc/vmware/vsphere-ui/vc-packages/vsphere-client-serenity/com.vcfrosetta.r1probe-* && service-control --restart vsphere-ui'
```
重登 vSphere Client → vCenter 根对象 → 监控 → 「中文运维助手」。

---

## 改了内容怎么更新

```bash
git pull
bash scripts/build-zip.sh                          # 重建 plugin.zip
sudo systemctl restart vcf-rosetta-plugin           # 重启服务用新包(systemd 方式)
# 版本变更时:bump register-api 版本 -> unregister -> register -> 清 vCenter 缓存 + 重启 vsphere-ui
```

## 重启 / 重启机器后

- 服务:`sudo systemctl restart vcf-rosetta-plugin`
- **机器重启后**:systemd 已设开机自启,**无需手动操作**,服务自动恢复。
- 验证:`curl -kI --noproxy '*' https://localhost:8443/plugin.zip` 应返回 200。

## 排错

| 现象 | 处理 |
|------|------|
| 插件不显示 | 看 `journalctl -u vcf-rosetta-plugin`;确认 vCenter 能连 `PLUGIN_HOST:8443` |
| thumbprint 不匹配 | 证书变了 → 用新 thumbprint 重新 register |
| 部署 INCOMPATIBLE | 看 vsphere-ui 日志 `grep -i vcfrosetta …`(manifest 问题) |

详细排障见 [../docs/QUICKSTART-R1.md](../docs/QUICKSTART-R1.md)。

### R1 test-server access controls

The Node R1 server binds to `127.0.0.1` by default. For a vCenter on another
machine, explicitly select the listening interface and the exact vCenter HTTPS
origin (comma-separated origins are supported):

```sh
node plugin/server/serve.mjs --cert ./certs/server.crt --key ./certs/server.key --host 192.0.2.10 --port 8443 --origin https://vcenter.example.com
```

The server accepts GET and HEAD requests. By default, only pages on the same
origin can embed the UI. Each exact HTTPS origin supplied with `--origin`
can also embed it and make cross-origin requests. Wildcards are rejected.
Malformed URLs return 400, and internal errors do not disclose filesystem paths.
The R1 server remains a test component and is not part of the browser extension.
