# contrib — 社区词条贡献

## 贡献词条

1. 在扩展弹窗的 **反馈** 页开启 **收集未翻译词条**，浏览出现漏译的页面，完成后可关闭收集。
2. 点 **预览并导出 JSON**。在本机检查文件，只保留相关词条，清除主机名、IP、账号、许可证、凭据和业务数据。GitHub 的公开附件在添加时就会上传。
3. 打开 **社区实测与术语**，选择对应的格子，再点 **去 GitHub 反馈**。也可以直接打开[反馈表单](https://github.com/vcf-rosetta/vcf-rosetta/issues/new?template=i18n-contribution.yml)。核对组件、控制台版本和目标语言，手动附上脱敏文件或粘贴相关词条。

## 如何点亮社区实测地图

- **待点亮** 表示该组件、控制台版本和目标语言还缺少可核实的记录。旧文件缺少目标语言时仍可用于补词。
- **已收反馈** 表示维护者核对了这三个信息和漏译反馈。收到 JSON 只能说明用户遇到过漏译。
- **部分实测** 需要能核实的页面、操作步骤和翻译结果。请尽量附上扩展和词典版本。即使没有漏译，也欢迎直接描述测试过程。实测记录只涵盖当时测试的流程。

维护者在 `browser-extension/data/coverage.json` 按组件、控制台版本和语言维护记录。反馈使用 `feedback`，实测使用 `field-partial`。两者都应填写可核对的公开来源 `evidenceRef`，实测还要标明 `programUnderFieldTest`。新记录随扩展发布。点击格子、提交文件、合并词条和运行模拟测试都不会自动点亮。

## 维护者处理词条
1. 收到带 `translation-contribution` 标签的 Issue 后，检查脱敏情况和语言，将相关词条数组或导出文件保存到本地，例如 `/tmp/terms.json`。
2. 去重整理成待译骨架:
   ```bash
   node contrib/merge-incoming.mjs /tmp/terms.json zh-CN
   # → contrib/incoming/zh-CN/candidates-<n>.json   (已剔除“已翻译”和“运行时数据”)
   ```
3. 补全译文(把空字符串填上),然后并入领域词典并重建:
   ```bash
   # 移到 plugin/i18n/domains/ 下(命名如 contrib-zh-CN-2026-06.json),并入 glossary 后:
   node browser-extension/build-dict.mjs
   ```
4. 发布:`bash browser-extension/scripts/publish-langpacks.sh`(推词典到 CDN,联网包用户自动更新);
   或重打离线包 `node browser-extension/scripts/pack-store.mjs --offline`;商店则上传新版本。

## 目录
| 路径 | 用途 |
|------|------|
| `contrib/incoming/<lang>/` | 去重后的待译候选(骨架,值为空) |
| `plugin/i18n/domains/` | 已译领域词典(构建词库的源) |
| `.github/ISSUE_TEMPLATE/i18n-contribution.yml` | 贡献 Issue 模板 |

> 语言范围:本项目只做 VCF 9 **已放弃**的 5 种(zh-CN/zh-TW/de/it/ko);VCF 9 原生支持的 en/ja/es/fr 不做。
> 官方语言包覆盖经典 vCenter UI,**回流主要补**官方包没有的新界面(H5 对话框、Aria Ops 仪表板)的缺词。

## 审定红线(翻译/审校必须遵守)

机器翻译会不自觉地往"官方 vCenter 用语"靠,但本项目审定特意做了取舍。批量翻译/审校时强制:
- **账户**(Account),不是"帐户"
- **来宾**(Guest),如"来宾操作系统",不是"客户机操作系统"
- **主管**(Supervisor),统一中译,不保留英文 Supervisor
- **映像**=Image(VM/ISO/模板);**镜像**=Mirroring(数据/磁盘镜像)——勿混
- 标签型 `xxx:` 用半角冒号,与全表一致(不要改全角 `：`)
完整原则见 `plugin/i18n/README.md` 的「审定原则」。

## 以中文为参考补齐小语种(zh-CN 最全)

zh-CN 词库目前最全(策展 UI 词条约 1.5 万),de/it/ko/zh-TW 各缺约 1.3 万条,
且其中约 1.3 万条**都有 zh-CN 译文可直接对照**。两条工具路径:

1. **现场采集回流**(`merge-incoming.mjs`):非 zh-CN 语言会自动多写一个
   `candidates-<n>.ref.json`(英文→中文参考),翻译时与骨架 `candidates-<n>.json` 对照填译。
2. **直接用中文反推worklist**(`gap-from-zh.mjs`,无需等采集):
   ```bash
   node contrib/gap-from-zh.mjs de        # 默认:策展 UI 领域词缺口(排除 zh 专属官方TM)
   node contrib/gap-from-zh.mjs ko --all  # 整个 zh-CN(含官方TM)缺口
   # → contrib/incoming/<lang>/from-zh-<n>.json      骨架(值留空,补译后并入 domains/)
   # → contrib/incoming/<lang>/from-zh-<n>.ref.json  zh-CN 参考(对照翻译)
   ```
   > zh-TW 多数可由 zh-CN 繁简+台湾用词转换得到,`.ref.json` 基本即答案。
   > 产品名/功能名按策略保持英文(见 `plugin/i18n/domains/` 既有 overlay)。

## 批量机翻流水线(de/it/ko,2026-09)

上面的 `gap-from-zh.mjs` 以 zh-CN 为基准。**基准应改用并集** —— zh-CN 不是超集:
de 有 390 条、it 207、ko 138 是 zh-CN 没有的真串,按 zh-CN 裁齐会砍掉已翻好的内容。
对 zh-TW 差别最大(zh-CN 基准说缺 482,并集基准说缺 945)。**只增不删。**

```bash
node contrib/gap-batches.mjs de --size 150      # 并集算缺口 → 按串长风险切定长批次
node contrib/check-batch.mjs <batch> de         # 单批次审核,必须 0 error
node contrib/check-consistency.mjs de           # 跨批次术语漂移(check-batch 的盲区)
node contrib/merge-batches.mjs de --class long  # DRY-RUN;加 --write 才落盘
node browser-extension/build-dict.mjs           # 合入后重建;再 bump langs.json 的 version
```

### 风险分级(实测,不是估计)

32 条盲测(取德语已有官方译文的串,只看英文盲翻后比对):字面一致 38%,按严重度拆开
—— 排版差异 25%、语义等价 16%、**真错 19%**。错误高度集中在短串:

| 串长 | 占 de 缺口 | 实测错误率 | 性质 |
|---|---|---|---|
| `>20` 字符 | 37% | **8%** | 错误消息/描述,用户最需要且无法自行看懂 → 优先做 |
| `<=20` 字符 | 63% | **25%** | 按钮/菜单/列名,动名歧义高发 → 留后做,须人工复核 |

### 三条被实测否掉的思路,别再重试

1. **拿 zh-CN 给短标签消歧** —— 无效。6/6 翻错的条目,中文犯同样的错或有同样歧义
   (中文词条本身同一流程产出,错误相关而非独立)。上一节说「有中文可对照」只对**语义**成立,
   **不能**用来判断英文是动词还是名词。
2. **逐条查 it/ko 官方译文** —— 无效,只覆盖德语缺口的 2.6%(三语共缺 13,369,重叠 97.4%)。
3. **Google 免费翻译端点** —— 返回 bot 检测拦截页,不可用。要测需 Cloud Translation API key。

**有效的**是把跨语言用在筛查而非生成:de/it 短标签词性一致率 83%(跟随意语 82.9% vs
基线先验 75.0%),分歧集约 17% → 人工复核量从 8,516 降到约 1,460,6 倍。
前提:三语必须**独立**翻译,互相转译会重蹈 zh-CN 的相关性覆辙。

### 查库必须看频次,不能只看单条

库里有离群值,实测踩过三次:`Image -> Abbild`(实际 484:2 用 Image)、
`Datastore Cluster -> Datastore-Cluster`(实际 64/66 用 Datenspeicher)、
`Datastore -> Datenspeicher`(993:73)。单条 `glossary.de["X"]` 会给出错误答案。

### 并行 agent 可行,但主会话必须收跨批次漂移

给足术语规则 + 要求自跑 `check-batch` 到 0 error,agent 产出质量与人工相当。
但 `check-batch` 按单批次跟 glossary 比,看不见**批次之间**的漂移 —— glossary 无先例的术语,
A 批译 X、B 批译 Y,两边各自都过 W3。实测漏过 `Heartbeat Datastore` / `Passphrase` /
`Workload Domain` 三处,必须由主会话跑 `check-consistency.mjs` 收口。
