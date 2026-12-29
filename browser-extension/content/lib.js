// 纯函数库:词典清洗 / 归一化 / 采集过滤 / 受控模式替换(PHRASES)。
// 无 DOM、无 chrome.* 依赖 —— 同一份代码供两处使用:
//   ① 内容脚本(manifest 中先于 translator.js 注入,挂到 globalThis.__vcLib);
//   ② Node 单测(tests/,经 module.exports 直接 require)。
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.__vcLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 载入前校验:词典必须是 {英文串: 译文串} 的扁平映射,丢弃一切非字符串值(_note 等元数据、
  // 结构异常的远程内容),并落到无原型对象上 —— 页面上出现 "constructor"/"toString" 这类文本时
  // 不会命中 Object.prototype 的继承属性而被换成函数源码。
  function sanitizeDict(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
    const out = Object.create(null);
    let n = 0;
    for (const k in j) {
      if (Object.hasOwn(j, k) && typeof j[k] === 'string') { out[k] = j[k]; n++; }
    }
    return n > 0 ? out : null;
  }

  function normalizeHost(value) {
    if (typeof value !== 'string' || !value.trim() || /[\s\\*]/.test(value.trim())) return '';
    try {
      const url = new URL(value.includes('://') ? value.trim() : 'https://' + value.trim());
      if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return '';
      return url.hostname.toLowerCase().replace(/\.$/, '');
    } catch (_) { return ''; }
  }
  function hostMatches(host, entries) {
    const normalized = normalizeHost(host);
    return !!normalized && Array.isArray(entries) && entries.some(entry => normalizeHost(entry) === normalized);
  }
  function isConsole(doc, loc) {
    if (doc.querySelector('vsphere-client')) return true;
    const title = (doc.title || '').trim();
    const product = /^(?:(?:VMware|Broadcom)\s+)?(?:vSphere(?:\s+Client)?|vCenter(?:\s+Server)?|SDDC Manager|(?:VMware )?Cloud Foundation(?: Operations| Automation)?|(?:Aria|VCF|vRealize) Operations(?: for (?:Logs|Networks))?|Log Insight|vRealize Log Insight|(?:Aria|VCF|vRealize) Automation|NSX(?:-T)?(?: Manager)?|Hyper\s*Armor(?: Management Console)?)(?:\s*[-|–:].*)?$/i;
    return product.test(title) && (/^\/(?:ui|login|nsx|operations)(?:\/|$)/.test(loc.pathname) ||
      !!doc.querySelector('clr-header, .clr-app-container, clr-main-container, #root, #app, app-root'));
  }
  // Apply security terminology only inside HyperArmor; storage Block keeps its meaning.
  const SECURITY_TERMS = {
    Block: { 'zh-CN': '阻止', 'zh-TW': '封鎖', de: 'Blockieren', it: 'Blocca', ko: '차단' },
    Allow: { 'zh-CN': '允许', 'zh-TW': '允許', de: 'Zulassen', it: 'Consenti', ko: '허용' },
    Audit: { 'zh-CN': '审计', 'zh-TW': '稽核', de: 'Überprüfen', it: 'Controlla', ko: '감사' },
    Enforce: { 'zh-CN': '强制执行', 'zh-TW': '強制執行', de: 'Erzwingen', it: 'Applica', ko: '적용' },
    Monitor: { 'zh-CN': '监控', 'zh-TW': '監控', de: 'Überwachen', it: 'Monitora', ko: '모니터링' },
  };
  const securityIndex = new Map(Object.entries(SECURITY_TERMS).map(([k, v]) => [k.toLowerCase(), v]));
  function contextualTerm(text, lang, tool) {
    if (tool !== 'hyperarmor') return undefined;
    const term = securityIndex.get(text.replace(TAIL_RE, '').toLowerCase());
    if (!term || !Object.hasOwn(term, lang)) return undefined;
    return term[lang] + (text.match(TAIL_RE)?.[0] || '');
  }
  // Best-effort minimization, not a guarantee that arbitrary page text has no sensitive data.
  function redactTerm(text) {
    if (typeof text !== 'string' || text.length > 4096) return '';
    if (/\b(?:password|(?:client[-_ ]?)?secret|(?:(?:access|refresh|id)[-_ ]?)?token|api[-_ ]?key|authorization|cookie)["']?\s*[:=]\s*\S+|\bbearer\s+\S+|-----BEGIN [\w ]*PRIVATE KEY-----/i.test(text)) return '';
    return text
      .replace(/\bhttps?:\/\/[^\s<>"']+/gi, '<url>')
      .replace(/\b[\w.-]+\\[\w.@-]+\b/g, '<account>')
      .replace(/\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/gi, '<email>')
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
      .replace(/(?<![\w:])[0-9a-f]{2}(?::[0-9a-f]{2}){5}(?![\w:])/gi, '<mac>')
      .replace(/(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?:%[\w.-]+)?(?![\w:])/gi,
        token => token.includes('::') || token.split(':').length === 8 ? '<ip>' : token)
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '<ip>')
      .replace(/\b(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]{1,}\b/gi, '<host>')
      .replace(/\b\d{8,}\b/g, '<id>');
  }

  // ── 归一化二级索引 ─────────────────────────────────────────
  // 词典键与页面文本常只差大小写 / 尾部 ":"、"…"、"..."(不同版本控制台的措辞漂移,
  // 如 9.0.x 与 9.1 同一标签一个带冒号一个不带)。精确匹配 miss 后按归一化形式再查一次,
  // 命中后把页面端的尾部标点原样带回译文。
  const TAIL_RE = /\s*(?:\.{3}|…|:|：)$/;
  function normTerm(s) {
    return s.toLowerCase().replace(TAIL_RE, '').replace(/[\s ]+/g, ' ').trim();
  }
  function buildAux(d) {
    const aux = Object.create(null);
    for (const k in d) {
      const n = normTerm(k);
      if (!n) continue;
      // 同归一形冲突时取更短的键(裸形优先于带冒号/省略号的变体)
      if (aux[n] === undefined || k.length < aux[n].length) aux[n] = k;
    }
    return aux;
  }

  // 异常标记:帮助维护者快速判断该条该怎么处理
  function classifyFlags(s) {
    const f = [];
    if (/\d/.test(s)) f.push('含数字·疑动态');       // 可能该进 PHRASES 模式而非词典
    if (s.length > 60) f.push('长句');
    if (/^[a-z]/.test(s)) f.push('疑片段');           // 小写开头,可能是被拆开的句子片段
    if (/^[A-Z0-9 ()/_-]+$/.test(s) && s.length <= 28) f.push('全大写');
    if (/[{}]|\$\{|%[sd@]|\bundefined\b|\[object/.test(s)) f.push('疑占位/异常');
    if (/[A-Za-z][\w.]*(\.[A-Za-z][\w]*){2,}/.test(s)) f.push('疑标识符');  // 点分 key
    return f;
  }
  // 动态数据:随时间/实例变化,混进词库只会污染对齐,采集阶段就剔除。
  // (日期 05/03/2026 / 时钟 11:42:09 PM / MAC 00:50:56:.. / 纯数值±单位 "0 MB"、"0 free")
  const DYNAMIC_RE = [
    /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/,                                                            // 日期
    /\b\d{1,2}:\d{2}(:\d{2})?\b/,                                                               // 时钟(也覆盖 MAC 冒号段)
    /\b([0-9a-f]{2}:){2,}[0-9a-f]{2}\b/i,                                                       // MAC 地址
    /^[\s\d.,:%()|/_-]*\d[\s\d.,:%()|/_-]*(MB|GB|KB|TB|PB|MHz|GHz|kHz|Hz|ms|bps|free|used)?\s*$/i, // 纯数值±单位
  ];
  // 机器标识/代码/无障碍文本:不是给人读的 UI 串,采集阶段直接剔除(高精度,实测零误杀)。
  // 命中的典型噪声:API 路径、URN、点分标识符、主机名、snake/驼峰类名、快捷键、图表无障碍、动态数值。
  const NOISE_RE = [
    /^[a-z][\w.]*(\/[\w.{}-]+)+$/i,                  // 斜杠路径(REST API):token/token,无空格
    /^urn:|:\/\//,                                   // urn:... 或含 ://(URL)
    /^[a-z][\w-]*(\.[a-z][\w-]*){2,}$/i,             // 点分标识符 com.vmware.cns(无空格)
    /^[\w-]+(\.[\w-]+)+(:\d+)?$/,                    // 主机名/FQDN(可带 :端口),无空格
    /^[a-z0-9]+(_[a-z0-9]+)+$/i,                     // snake_case 单 token
    /^[A-Za-z][a-z0-9]+([A-Z][a-z0-9]+){2,}$/,       // 驼峰类名 CisTaskProgress(≥3 段,无空格)
    /\b(ctrl|alt|shift|cmd)\b\s*\+/i,               // 键盘快捷键
    /\b(pie|bar|line|donut)?\s*chart\b.*\b(slices?|data series|axis|graphic)\b/i, // 图表无障碍
    /\baxis displaying\b|\bdata series\b|created with (highcharts|highstock|sketch)/i,   // 图表/画板无障碍
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-/i,         // GUID(任意位置)
    /^(undefined|null|NaN)$/,                        // 页面渲染缺陷字面量(vc 9.0.2 实测单条上千次)
    /^mmMwWLliI0O&1$/,                               // 字体度量探针串(浏览器/框架注入)
    /^(?=.*:.*:)[0-9a-fA-F:.]+(\/\d+)?$/,            // IPv6 地址(≥2 个冒号)± 前缀长度
    /^([0-9A-Fa-f]{2}\s+)+[0-9A-Fa-f]{2}$/,          // 证书指纹十六进制块(空白/换行分隔)
    /^[A-Za-z][\w.]*\\[\w.@-]+$/,                    // 域\主体 VSPHERE.LOCAL\Administrator
    /^[\w.-]+@[\w.-]+$/,                             // UPN/邮箱型主体 Administrator@VSPHERE.LOCAL
    /\b\d[\d.,]*\s*(KBps|Bps|Mbps|Bytes?|vCPUs?|CPU\(s\)|MHz|GHz)/i, // 动态:速率/字节/vCPU
    /^\d[\d.,]*\s*(GB|MB|KB|TB|PB|B)\b/i,            // 数字开头的容量行 "12 GB, 0 GB..."
    /^[\w-]+\.\.\.$/,                                // 单 token 省略截断 "lic..."(无空格)
    /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}$/,  // 月 日 "Jun 20"
    // 实例/对象名:≥2 分隔符且含数字,无空格(如 knight-md-cl01)。
    // 段用 [a-z0-9](不含 _/-),分隔符用 [-_] —— 二者字符集不相交,匹配是确定性的,
    // 不会像旧写法 [\w]*([-_][\w]+){2,} 那样因 [\w] 覆盖 _ 与分隔符重叠而灾难性回溯(ReDoS)。
    /^(?=.*\d)[a-z0-9]+(?:[-_][a-z0-9]+){2,}$/i,
  ];
  // 判断一段文本是否"值得翻译的英文"(过滤数字/GUID/纯符号/已含中文/动态值/机器标识)
  function looksTranslatable(s) {
    // 不设长度上限:H5 客户端的段落级长描述(vSAN/创建虚拟机/升级说明)动辄 200–400 字甚至更长,
    // 旧的 120 上限会把它们整段丢弃 -> 这类长描述「永远采集不到、永远翻不了」。动态/噪声仍由下方正则拦。
    if (s.length < 2) return false;
    // 防御性长度门(ReDoS 纵深):下方 NOISE_RE/DYNAMIC_RE 均是「无空格的短标识符」形态
    // (REST 路径 / 主机名 / 实例名),段落级长描述必带空格、绝不会命中它们。对「超长且无空格」
    // 的串直接判为机器标识,既避免把异常长 token 喂进正则,又不误伤真正的长描述(有空格,照常放行)。
    if (s.length > 200 && !/\s/.test(s)) return false;
    if (/[一-鿿]/.test(s)) return false;          // 已含中文
    if (!/[A-Za-z]/.test(s)) return false;                // 无字母
    if (/^[0-9.\-:/\s%]+$/.test(s)) return false;         // 纯数字/时间/百分比
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)) return false; // GUID
    if ((s.match(/[A-Za-z]/g) || []).length < 2) return false;
    if (DYNAMIC_RE.some(re => re.test(s))) return false;  // 日期/时间/MAC/数值-单位:动态值,跳过
    if (NOISE_RE.some(re => re.test(s))) return false;    // 机器标识/代码/无障碍:非 UI 文本,跳过
    return true;
  }

  // ── 受控模式替换 ──────────────────────────────────────────
  // 用于"数字动态、后缀固定"的场景(如 "267.45 GHz free")。仅匹配高度具体的
  // 安全模式,避免误翻别处的同名词。精确匹配未命中时才尝试。
  // 译文按 locale 分表:{ 'zh-CN','zh-TW','de','it','ko' }。某语言缺该条目 -> 退英文原串
  // (返回 s),绝不把一种语言的译文漏到另一种页面。zh-TW 由 zh-CN 经 OpenCC s2twp 转换并
  // 人工修正(量词「台」不转臺、Datastore=資料存放區、Instance=執行個體、Task=工作);de/it 取
  // glossary 权威词;ko 仅填语序安全项(量词 개/대),长尾整句缺译则退英文。
  const PHRASES = [
    // HyperArmor 清单、警示和注册状态。仅替换固定文案，保留实时数值。
    [/^(\d[\d,]*)[–-](\d[\d,]*) of (\d[\d,]*)$/, { 'zh-CN': '第 $1–$2 项，共 $3 项', 'zh-TW': '第 $1–$2 項，共 $3 項', de: '$1–$2 von $3', it: '$1–$2 di $3', ko: '$3개 중 $1~$2개' }],
    [/^(\d[\d,]*) groups?$/i, { 'zh-CN': '$1 个组', 'zh-TW': '$1 個群組', de: 'Gruppen: $1', it: 'Gruppi: $1', ko: '그룹 $1개' }],
    [/^(\d[\d,]*) rules?$/i, { 'zh-CN': '$1 条规则', 'zh-TW': '$1 條規則', de: 'Regeln: $1', it: 'Regole: $1', ko: '규칙 $1개' }],
    [/^(\d[\d,]*) polic(?:y|ies)$/i, { 'zh-CN': '$1 项策略', 'zh-TW': '$1 項原則', de: 'Richtlinien: $1', it: 'Criteri: $1', ko: '정책 $1개' }],
    [/^Groups \((\d[\d,]*)\)$/i, { 'zh-CN': '组 ($1)', 'zh-TW': '群組 ($1)', de: 'Gruppen ($1)', it: 'Gruppi ($1)', ko: '그룹 ($1)' }],
    [/^Rules \((\d[\d,]*)\)$/i, { 'zh-CN': '规则 ($1)', 'zh-TW': '規則 ($1)', de: 'Regeln ($1)', it: 'Regole ($1)', ko: '규칙 ($1)' }],
    [/^(\d[\d,]*) hypervisors? offline$/i, { 'zh-CN': '$1 个虚拟机监控程序离线', 'zh-TW': '$1 個 Hypervisor 離線', de: '$1 Hypervisor offline', it: '$1 hypervisor offline', ko: '오프라인 하이퍼바이저 $1개' }],
    [/^(\d[\d,]*) alerts? · Last (\d+) hours?$/i, { 'zh-CN': '$1 条警示 · 最近 $2 小时', 'zh-TW': '$1 則警示 · 最近 $2 小時', de: '$1 Warnmeldungen · Letzte $2 Std.', it: '$1 avvisi · Ultime $2 ore', ko: '경고 $1개 · 최근 $2시간' }],
    [/^(\d[\d,]*)[–-](\d[\d,]*) of (\d[\d,]*) alerts? · Last (\d+) hours?$/i, { 'zh-CN': '第 $1–$2 条，共 $3 条警示 · 最近 $4 小时', 'zh-TW': '第 $1–$2 則，共 $3 則警示 · 最近 $4 小時', de: '$1–$2 von $3 Warnmeldungen · Letzte $4 Std.', it: '$1–$2 di $3 avvisi · Ultime $4 ore', ko: '경고 $3개 중 $1~$2개 · 최근 $4시간' }],
    [/^(\d[\d,]*) of (\d[\d,]*) hosts?$/i, { 'zh-CN': '共 $2 台主机中的 $1 台', 'zh-TW': '共 $2 台主機中的 $1 台', de: '$1 von $2 Hosts', it: '$1 di $2 host', ko: '호스트 $2대 중 $1대' }],
    [/^Alert #(\d+)$/, { 'zh-CN': '警示 #$1', 'zh-TW': '警示 #$1', de: 'Warnmeldung #$1', it: 'Avviso #$1', ko: '경고 #$1' }],
    [/^Revision (\d+)$/, { 'zh-CN': '修订版 $1', 'zh-TW': '修訂版 $1', de: 'Revision $1', it: 'Revisione $1', ko: '리비전 $1' }],
    [/^Published in revision (\d+)\. Confirm hosts applied it\.$/, { 'zh-CN': '已在修订版 $1 中发布。请确认主机已应用。', 'zh-TW': '已在修訂版 $1 中發佈。請確認主機已套用。', de: 'In Revision $1 veröffentlicht. Prüfen Sie, ob die Hosts sie angewendet haben.', it: 'Pubblicato nella revisione $1. Verifica che gli host l’abbiano applicata.', ko: '리비전 $1에서 게시되었습니다. 호스트에 적용되었는지 확인하세요.' }],
    [/^Protection Rule action = Block on ([-.\w:]+)$/, { 'zh-CN': '$1 上的保护规则操作 = 阻止', 'zh-TW': '$1 上的保護規則動作 = 封鎖', de: 'Aktion der Schutzregel auf $1 = Blockieren', it: 'Azione della regola di protezione su $1 = Blocca', ko: '$1의 보호 규칙 작업 = 차단' }],
    [/^Authenticator setup completed for '([-.$\w@]+)'\. The change is saved in the Console only\.$/, { 'zh-CN': '已为“$1”完成身份验证器设置。变更仅保存到控制台。', 'zh-TW': '已為「$1」完成驗證器設定。變更僅儲存至主控台。', de: 'Der Authentifikator für „$1“ wurde eingerichtet. Die Änderung wurde nur in der Konsole gespeichert.', it: 'Configurazione dell’autenticatore completata per «$1». La modifica è salvata solo nella console.', ko: '‘$1’의 인증 앱 설정이 완료되었습니다. 변경 사항은 콘솔에만 저장되었습니다.' }],
    [/^Hypervisor user '([-.$\w@]+)' added\. The change is saved in the Console only\.$/, { 'zh-CN': '已添加虚拟机监控程序用户“$1”。变更仅保存到控制台。', 'zh-TW': '已新增 Hypervisor 使用者「$1」。變更僅儲存至主控台。', de: 'Hypervisor-Benutzer „$1“ hinzugefügt. Die Änderung wurde nur in der Konsole gespeichert.', it: 'Utente hypervisor «$1» aggiunto. La modifica è salvata solo nella console.', ko: '하이퍼바이저 사용자 ‘$1’이 추가되었습니다. 변경 사항은 콘솔에만 저장되었습니다.' }],
    [/^Hypervisor user '([-.$\w@]+)' deleted\.$/, { 'zh-CN': '已删除虚拟机监控程序用户“$1”。', 'zh-TW': '已刪除 Hypervisor 使用者「$1」。', de: 'Hypervisor-Benutzer „$1“ gelöscht.', it: 'Utente hypervisor «$1» eliminato.', ko: '하이퍼바이저 사용자 ‘$1’이 삭제되었습니다.' }],
    [/^SSH MFA: login not completed, password accepted but no TOTP code was entered \(source IP ([\da-f:.]+)\)$/i, { 'zh-CN': 'SSH MFA：登录未完成。密码已通过验证，但未输入 TOTP 验证码（源 IP：$1）。', 'zh-TW': 'SSH MFA：登入未完成。密碼已通過驗證，但未輸入 TOTP 驗證碼（來源 IP：$1）。', de: 'SSH-MFA: Anmeldung nicht abgeschlossen. Das Kennwort wurde akzeptiert, aber es wurde kein TOTP-Code eingegeben (Quell-IP: $1).', it: 'MFA SSH: accesso non completato. La password è stata accettata, ma non è stato inserito alcun codice TOTP (IP di origine: $1).', ko: 'SSH MFA: 로그인이 완료되지 않았습니다. 암호는 승인되었으나 TOTP 코드가 입력되지 않았습니다(원본 IP: $1).' }],
    [/^(\d[\d,]*) in Enforce$/, { 'zh-CN': '$1 个处于强制执行模式', 'zh-TW': '$1 個處於強制執行模式', de: '$1 im Durchsetzungsmodus', it: '$1 in modalità di applicazione', ko: '적용 모드 $1개' }],
    [/^(\d[\d,]*) in Monitor$/, { 'zh-CN': '$1 个处于监控模式', 'zh-TW': '$1 個處於監控模式', de: '$1 im Überwachungsmodus', it: '$1 in modalità di monitoraggio', ko: '모니터링 모드 $1개' }],
    [/^(\d[\d,]*) online · (\d[\d,]*) offline$/i, { 'zh-CN': '$1 个在线 · $2 个离线', 'zh-TW': '$1 個上線 · $2 個離線', de: '$1 online · $2 offline', it: '$1 online · $2 offline', ko: '온라인 $1개 · 오프라인 $2개' }],
    [/^(\d[\d,]*) enrolled · (\d[\d,]*) in progress$/i, { 'zh-CN': '$1 个已注册 · $2 个正在注册', 'zh-TW': '$1 個已註冊 · $2 個註冊中', de: '$1 registriert · $2 in Bearbeitung', it: '$1 registrati · $2 in corso', ko: '등록 완료 $1개 · 진행 중 $2개' }],
    [/^(\d[\d,]*) installed · (\d[\d,]*) not verified$/i, { 'zh-CN': '$1 个已安装 · $2 个未验证', 'zh-TW': '$1 個已安裝 · $2 個未驗證', de: '$1 installiert · $2 nicht verifiziert', it: '$1 installati · $2 non verificati', ko: '설치됨 $1개 · 확인되지 않음 $2개' }],
    [/^(\d[\d,]*) min ago$/i, { 'zh-CN': '$1 分钟前', 'zh-TW': '$1 分鐘前', de: 'vor $1 Min.', it: '$1 min fa', ko: '$1분 전' }],
    [/^Your license for ESX will expire in (\d+) days?\.$/i, { 'zh-CN': '您的 ESX 许可证将在 $1 天后到期。', 'zh-TW': '您的 ESX 授權將於 $1 天後到期。', de: 'Ihre ESX-Lizenz läuft in $1 Tagen ab.', it: 'La licenza per ESX scade tra $1 giorni.', ko: 'ESX 라이선스가 $1일 후 만료됩니다.' }],
    [/^License (\d+) expires in (\d+) days?$/i, { 'zh-CN': '许可证 $1 将在 $2 天后到期', 'zh-TW': '授權 $1 將於 $2 天後到期', de: 'Lizenz $1 läuft in $2 Tagen ab', it: 'La licenza $1 scade tra $2 giorni', ko: '라이선스 $1이(가) $2일 후 만료됩니다' }],
    [/^(\d[\d,]*) consuming · (\d[\d,]*) reclaimed$/i, { 'zh-CN': '$1 个占用中 · $2 个已回收', 'zh-TW': '$1 個使用中 · $2 個已回收', de: '$1 in Verwendung · $2 zurückgewonnen', it: '$1 in uso · $2 recuperati', ko: '사용 중 $1개 · 회수됨 $2개' }],
    [/^(\d+) × (\d+) cores → (\d+)-core minimum$/, { 'zh-CN': '$1 × $2 个核心 → 至少计入 $3 个核心', 'zh-TW': '$1 × $2 個核心 → 至少計入 $3 個核心', de: '$1 × $2 Kerne → mindestens $3 Kerne', it: '$1 × $2 core → minimo $3 core', ko: '$1 × $2개 코어 → 최소 $3개 코어' }],
    [/^Release cores after (\d+) days?$/i, { 'zh-CN': '$1 天后释放核心', 'zh-TW': '$1 天後釋出核心', de: 'Kerne nach $1 Tagen freigeben', it: 'Rilascia i core dopo $1 giorni', ko: '$1일 후 코어 해제' }],
    [/^Hard disk (\d+) \(of (\d+)\)$/i, { 'zh-CN': '硬盘 $1（共 $2 个）', 'zh-TW': '硬碟 $1（共 $2 個）', de: 'Festplatte $1 (von $2)', it: 'Disco rigido $1 (di $2)', ko: '하드 디스크 $1(총 $2개)' }],
    [/^([\d.,]+\s*[A-Za-z%/]+)\s+free$/i, { 'zh-CN': '$1 空闲', 'zh-TW': '$1 可用', de: '$1 frei', it: '$1 liberi', ko: '$1 사용 가능' }],
    [/^([\d.,]+\s*[A-Za-z%/]+)\s+used$/i, { 'zh-CN': '$1 已用', 'zh-TW': '$1 已使用', de: '$1 belegt', it: '$1 utilizzati', ko: '$1 사용됨' }],
    [/^([\d.,]+\s*[A-Za-z%/]+)\s+capacity$/i, { 'zh-CN': '$1 容量', 'zh-TW': '$1 容量', de: '$1 Kapazität', it: '$1 capacità', ko: '$1 용량' }],
    [/^([\d.,]+\s*[A-Za-z%/]+)\s+available$/i, { 'zh-CN': '$1 可用', 'zh-TW': '$1 可用', de: '$1 verfügbar', it: '$1 disponibili', ko: '$1 사용 가능' }],
    [/^([\d.,]+\s*[A-Za-z%/]+)\s+allocated$/i, { 'zh-CN': '$1 已分配', 'zh-TW': '$1 已分配', de: '$1 zugewiesen', it: '$1 allocati', ko: '$1 할당됨' }],
    [/^([\d.,]+\s*[A-Za-z%/]+)\s+total$/i, { 'zh-CN': '$1 总计', 'zh-TW': '$1 總計', de: '$1 gesamt', it: '$1 totali', ko: '$1 합계' }],
    [/^(.+?)\s+used\s*\|\s*(.+?)\s+total$/i, { 'zh-CN': '$1 已用 | $2 总计', 'zh-TW': '$1 已使用 | $2 總計', de: '$1 belegt | $2 gesamt', it: '$1 utilizzati | $2 totali', ko: '$1 사용됨 | $2 합계' }],
    [/^(\d+)\s*-\s*(\d+)\s+of\s+(\d+)\s+items?$/i, { 'zh-CN': '第 $1 - $2 项,共 $3 项', 'zh-TW': '第 $1 - $2 項,共 $3 項', de: '$1–$2 von $3 Elementen', it: '$1-$2 di $3 elementi', ko: '$3개 중 $1-$2개 항목' }],
    [/^(\d+)\s+of\s+(\d+)\s+items?$/i, { 'zh-CN': '共 $2 项中的 $1 项', 'zh-TW': '共 $2 項中的 $1 項', de: '$1 von $2 Elementen', it: '$1 di $2 elementi', ko: '$2개 중 $1개 항목' }],
    [/^(\d+)\s+items?$/i, { 'zh-CN': '$1 项', 'zh-TW': '$1 項', de: '$1 Elemente', it: '$1 elementi', ko: '$1개 항목' }],
    [/^(\d+)\s*-\s*(\d+)\s+of\s+(\d+)\s+users?$/i, { 'zh-CN': '第 $1 - $2 个,共 $3 个用户', 'zh-TW': '第 $1 - $2 個,共 $3 個使用者', de: '$1–$2 von $3 Benutzern', it: '$1-$2 di $3 utenti', ko: '$3명 중 $1-$2명 사용자' }],
    [/^(\d+)\s+of\s+(\d+)\s+users?$/i, { 'zh-CN': '共 $2 个用户中的 $1 个', 'zh-TW': '共 $2 個使用者中的 $1 個', de: '$1 von $2 Benutzern', it: '$1 di $2 utenti', ko: '$2명 중 $1명 사용자' }],
    [/^(\d+)\s+Datastore\(s\)$/i, { 'zh-CN': '$1 个数据存储', 'zh-TW': '$1 個資料存放區', de: '$1 Datenspeicher', it: '$1 datastore', ko: '$1개 데이터스토어' }],
    [/^(\d+)\s+Network\(s\)$/i, { 'zh-CN': '$1 个网络', 'zh-TW': '$1 個網路', de: '$1 Netzwerke', it: '$1 reti', ko: '$1개 네트워크' }],
    [/^(\d+)\s+tasks?$/i, { 'zh-CN': '$1 个任务', 'zh-TW': '$1 個工作', de: '$1 Aufgaben', it: '$1 attività', ko: '$1개 작업' }],
    [/^(\d+)\s+CPU\(s\)\s+x\s+(.+)$/i, { 'zh-CN': '$1 个 CPU x $2', 'zh-TW': '$1 個 CPU x $2', de: '$1 CPUs x $2', it: '$1 CPU x $2', ko: 'CPU $1개 x $2' }],
    [/^The license expires in\s+(\d+)\s+days?\.$/i, { 'zh-CN': '许可证将在 $1 天后过期。', 'zh-TW': '授權將在 $1 天後到期。', de: 'Die Lizenz läuft in $1 Tagen ab.', it: 'La licenza scade tra $1 giorni.', ko: '라이센스가 $1일 후에 만료됩니다.' }],
    [/^(.+?)\s+task running on target\s+(.+?)\s+finished with status SUCCESS$/i,
      { 'zh-CN': '在目标 $2 上运行的“$1”任务已完成,状态为 SUCCESS', 'zh-TW': '在目標 $2 上執行的「$1」工作已完成,狀態為 SUCCESS', de: 'Aufgabe „$1“ auf Ziel $2 mit Status SUCCESS abgeschlossen', it: 'Attività "$1" sulla destinazione $2 completata con stato SUCCESS' }],
    [/^Total capacity (.+?)\. Usage breakdown: Used capacity (.+?) \(([\d.]+%)\), Free (.+?) \(([\d.]+%)\)$/i,
      { 'zh-CN': '总容量 $1。用量明细: 已用容量 $2 ($3)，可用 $4 ($5)', 'zh-TW': '總容量 $1。使用明細: 已使用容量 $2 ($3)，可用 $4 ($5)', de: 'Gesamtkapazität $1. Nutzung: belegt $2 ($3), frei $4 ($5)', it: 'Capacità totale $1. Utilizzo: usato $2 ($3), libero $4 ($5)' }],
    [/^Total capacity (.+?)\. Usage breakdown: Free (.+?) \((100%)\)$/i,
      { 'zh-CN': '总容量 $1。用量明细: 可用 $2 ($3)', 'zh-TW': '總容量 $1。使用明細: 可用 $2 ($3)', de: 'Gesamtkapazität $1. Nutzung: frei $2 ($3)', it: 'Capacità totale $1. Utilizzo: libero $2 ($3)' }],
    [/^Active sessions:\s*(\d+)$/i, { 'zh-CN': '活动会话: $1', 'zh-TW': '使用中工作階段: $1', de: 'Aktive Sitzungen: $1', it: 'Sessioni attive: $1', ko: '활성 세션: $1' }],
    [/^Idle sessions:\s*(\d+)$/i, { 'zh-CN': '空闲会话: $1', 'zh-TW': '閒置工作階段: $1', de: 'Inaktive Sitzungen: $1', it: 'Sessioni inattive: $1', ko: '유휴 세션: $1' }],
    [/^Standalone Hosts \((\d+)\)$/i, { 'zh-CN': '独立主机 ($1)', 'zh-TW': '獨立主機 ($1)', de: 'Eigenständige Hosts ($1)', it: 'Host autonomi ($1)', ko: '독립 실행형 호스트 ($1)' }],
    [/^Idle for (\d+) day\(s\) (\d+) hour\(s\) (\d+) minute\(s\)$/i, { 'zh-CN': '已空闲 $1 天 $2 小时 $3 分钟', 'zh-TW': '已閒置 $1 天 $2 小時 $3 分鐘', de: '$1 Tage $2 Stunden $3 Minuten inaktiv', it: 'Inattivo da $1 giorni $2 ore $3 minuti', ko: '$1일 $2시간 $3분 동안 유휴' }],
    [/^Idle for (\d+) hour\(s\) (\d+) minute\(s\)$/i, { 'zh-CN': '已空闲 $1 小时 $2 分钟', 'zh-TW': '已閒置 $1 小時 $2 分鐘', de: '$1 Stunden $2 Minuten inaktiv', it: 'Inattivo da $1 ore $2 minuti', ko: '$1시간 $2분 동안 유휴' }],
    [/^Idle for (\d+) minute\(s\)$/i, { 'zh-CN': '已空闲 $1 分钟', 'zh-TW': '已閒置 $1 分鐘', de: '$1 Minuten inaktiv', it: 'Inattivo da $1 minuti', ko: '$1분 동안 유휴' }],
    [/^(\d+)\s+events?$/i, { 'zh-CN': '$1 个事件', 'zh-TW': '$1 個事件', de: '$1 Ereignisse', it: '$1 eventi', ko: '$1개 이벤트' }],
    [/^(\d+)\s+[Hh]osts?$/i, { 'zh-CN': '$1 台主机', 'zh-TW': '$1 台主機', de: '$1 Hosts', it: '$1 host', ko: '호스트 $1대' }],
    [/^(\d+)\s+VMs?$/i, { 'zh-CN': '$1 个虚拟机', 'zh-TW': '$1 個虛擬機器', de: '$1 VMs', it: '$1 VM', ko: 'VM $1개' }],
    [/^(\d+)\s+Instances?$/i, { 'zh-CN': '$1 个实例', 'zh-TW': '$1 個執行個體', de: '$1 Instanzen', it: '$1 istanze', ko: '$1개 인스턴스' }],
    [/^(\d+)\s+Clusters?$/i, { 'zh-CN': '$1 个集群', 'zh-TW': '$1 個叢集', de: '$1 Cluster', it: '$1 cluster', ko: '$1개 클러스터' }],
    [/^All (\d+) disks on version ([\d.]+)\. Some services may not provide the complete feature set\.$/i,
      { 'zh-CN': '所有 $1 个磁盘均为 $2 版本。某些服务可能无法提供完整的功能集。', 'zh-TW': '所有 $1 個磁碟均為 $2 版本。某些服務可能無法提供完整的功能集。', de: 'Alle $1 Datenträger auf Version $2. Einige Dienste bieten möglicherweise nicht den vollständigen Funktionsumfang.', it: 'Tutti i $1 dischi sulla versione $2. Alcuni servizi potrebbero non fornire il set completo di funzionalità.' }],
    [/^Ready to upgrade - pre-check completed successfully on (.+)\.$/i,
      { 'zh-CN': '准备升级 - 预检查已于 $1 成功完成。', 'zh-TW': '準備升級 - 預先檢查已於 $1 成功完成。', de: 'Bereit zum Upgrade – Vorprüfung auf $1 erfolgreich abgeschlossen.', it: "Pronto per l'aggiornamento - controllo preliminare completato su $1." }],
    [/^Last updated at\b/i, { 'zh-CN': '最后更新于', 'zh-TW': '最後更新於', de: 'Zuletzt aktualisiert um', it: 'Ultimo aggiornamento alle', ko: '마지막 업데이트:' }],
    [/^Updated\b/i, { 'zh-CN': '已更新', 'zh-TW': '已更新', de: 'Aktualisiert', it: 'Aggiornato', ko: '업데이트됨' }],
    [/^(\d+)\s+days?$/i, { 'zh-CN': '$1 天', 'zh-TW': '$1 天', de: '$1 Tage', it: '$1 giorni', ko: '$1일' }],
    [/^(\d+)\s+hours?$/i, { 'zh-CN': '$1 小时', 'zh-TW': '$1 小時', de: '$1 Stunden', it: '$1 ore', ko: '$1시간' }],
    [/^(\d+)\s+minutes?$/i, { 'zh-CN': '$1 分钟', 'zh-TW': '$1 分鐘', de: '$1 Minuten', it: '$1 minuti', ko: '$1분' }],
    [/^(\d+)\s+seconds?$/i, { 'zh-CN': '$1 秒', 'zh-TW': '$1 秒', de: '$1 Sekunden', it: '$1 secondi', ko: '$1초' }],
    [/^(\d+)\s+days?\s+ago$/i, { 'zh-CN': '$1 天前', 'zh-TW': '$1 天前', de: 'vor $1 Tagen', it: '$1 giorni fa', ko: '$1일 전' }],
    [/^(\d+)\s+hours?\s+ago$/i, { 'zh-CN': '$1 小时前', 'zh-TW': '$1 小時前', de: 'vor $1 Stunden', it: '$1 ore fa', ko: '$1시간 전' }],
    [/^(\d+)\s+minutes?\s+ago$/i, { 'zh-CN': '$1 分钟前', 'zh-TW': '$1 分鐘前', de: 'vor $1 Minuten', it: '$1 minuti fa', ko: '$1분 전' }],
    [/^a few seconds ago$/i, { 'zh-CN': '几秒前', 'zh-TW': '幾秒前', de: 'vor wenigen Sekunden', it: 'pochi secondi fa', ko: '몇 초 전' }],
    // VM 摘要页常见动态串(数字/版本/状态混排,精确查典命不中)
    [/^Last updated:/i, { 'zh-CN': '上次更新:', 'zh-TW': '上次更新:', de: 'Zuletzt aktualisiert:', it: 'Ultimo aggiornamento:', ko: '마지막 업데이트:' }],
    [/^(\d+)\s+CPU\(s\),\s*(.+?)\s+used$/i, { 'zh-CN': '$1 个 CPU,$2 已使用', 'zh-TW': '$1 個 CPU,$2 已使用', de: '$1 CPUs, $2 belegt', it: '$1 CPU, $2 utilizzati', ko: 'CPU $1개, $2 사용됨' }],
    [/^(.+?),\s*(.+?)\s+memory active$/i, { 'zh-CN': '$1,$2 活动内存', 'zh-TW': '$1，$2 作用中記憶體', de: '$1, $2 aktiver Speicher', it: '$1, $2 memoria attiva' }],
    [/^Not running, version:(\S+)\s*\(Guest Managed\)$/i, { 'zh-CN': '未运行,版本:$1 (客户机托管)', 'zh-TW': '不在執行中,版本:$1 (受管理的客體)', de: 'Wird nicht ausgeführt, Version:$1 (gastverwaltet)', it: 'Non in esecuzione, versione:$1 (gestito dal guest)' }],
    [/^Running, version:(\S+)\s*\(Guest Managed\)$/i, { 'zh-CN': '运行中,版本:$1 (客户机托管)', 'zh-TW': '執行中,版本:$1 (受管理的客體)', de: 'Wird ausgeführt, Version:$1 (gastverwaltet)', it: 'In esecuzione, versione:$1 (gestito dal guest)' }],
    [/^\(disconnected\)$/i, { 'zh-CN': '(已断开连接)', 'zh-TW': '(已中斷連線)', de: '(getrennt)', it: '(disconnesso)', ko: '(연결 끊김)' }],
    [/^\(connected\)$/i, { 'zh-CN': '(已连接)', 'zh-TW': '(已連線)', de: '(verbunden)', it: '(connesso)', ko: '(연결됨)' }],
    [/^used$/i, { 'zh-CN': '已使用', 'zh-TW': '已使用', de: 'belegt', it: 'utilizzati', ko: '사용됨' }],
    [/^active$/i, { 'zh-CN': '活动', 'zh-TW': '作用中', de: 'aktiv', it: 'attivo', ko: '활성' }],
    // ── vc 9.0.2 现场采集回流(2026-07):任务通知 / 代理 / 会话 / 主机状态等动态串 ──
    [/^(.+?)\s+task running on target\s+(.+?)\s+finished with status ERROR$/i,
      { 'zh-CN': '在目标 $2 上运行的“$1”任务已完成,状态为 ERROR', 'zh-TW': '在目標 $2 上執行的「$1」工作已完成,狀態為 ERROR', de: 'Aufgabe „$1“ auf Ziel $2 mit Status ERROR abgeschlossen', it: 'Attività "$1" sulla destinazione $2 completata con stato ERROR' }],
    [/^Processing data from vCenter agent on (.+)$/i,
      { 'zh-CN': '正在处理来自 $1 上 vCenter 代理的数据', 'zh-TW': '正在處理來自 $1 上 vCenter 代理程式的資料', de: 'Daten vom vCenter-Agent auf $1 werden verarbeitet', it: "Elaborazione dei dati dall'agente vCenter su $1", ko: '$1의 vCenter 에이전트 데이터 처리 중' }],
    [/^Retrieving data from vCenter agent on (.+)$/i,
      { 'zh-CN': '正在从 $1 上的 vCenter 代理检索数据', 'zh-TW': '正在從 $1 上的 vCenter 代理程式擷取資料', de: 'Daten vom vCenter-Agent auf $1 werden abgerufen', it: "Recupero dei dati dall'agente vCenter su $1", ko: '$1의 vCenter 에이전트에서 데이터 검색 중' }],
    [/^Your session is about to expire after (\d+) seconds?\.$/i,
      { 'zh-CN': '您的会话将在 $1 秒后过期。', 'zh-TW': '您的工作階段將在 $1 秒後到期。', de: 'Ihre Sitzung läuft in $1 Sekunden ab.', it: 'La sessione scadrà tra $1 secondi.', ko: '세션이 $1초 후에 만료됩니다.' }],
    [/^Waiting for operations to finish: (.+)$/i,
      { 'zh-CN': '正在等待操作完成: $1', 'zh-TW': '正在等待作業完成: $1', de: 'Warten auf Abschluss der Vorgänge: $1', it: 'In attesa del completamento delle operazioni: $1', ko: '작업 완료 대기 중: $1' }],
    [/^Actions - (.+)$/,
      { 'zh-CN': '操作 - $1', 'zh-TW': '動作 - $1', de: 'Aktionen – $1', it: 'Azioni - $1', ko: '작업 - $1' }],
    [/^New hosts \((\d+)\)$/i,
      { 'zh-CN': '新主机 ($1)', 'zh-TW': '新主機 ($1)', de: 'Neue Hosts ($1)', it: 'Nuovi host ($1)', ko: '새 호스트($1)' }],
    [/^Host (\d+)$/,
      { 'zh-CN': '主机 $1', 'zh-TW': '主機 $1', ko: '호스트 $1' }],
    [/^(.+?) \(Maintenance Mode\)$/,
      { 'zh-CN': '$1 (维护模式)', 'zh-TW': '$1 (維護模式)', de: '$1 (Wartungsmodus)', it: '$1 (modalità di manutenzione)', ko: '$1(유지 보수 모드)' }],
    [/^(.+?) \(Not responding\)$/,
      { 'zh-CN': '$1 (无响应)', 'zh-TW': '$1 (沒有回應)', de: '$1 (reagiert nicht)', it: '$1 (non risponde)', ko: '$1(응답 없음)' }],
    [/^(.+?) \(Disconnected\)$/,
      { 'zh-CN': '$1 (已断开连接)', 'zh-TW': '$1 (已中斷連線)', de: '$1 (getrennt)', it: '$1 (disconnesso)', ko: '$1(연결 끊김)' }],
    [/^(.+?) \(static\)$/,
      { 'zh-CN': '$1 (静态)', 'zh-TW': '$1 (靜態)', de: '$1 (statisch)', it: '$1 (statico)', ko: '$1(정적)' }],
    [/^Standard Switch: (.+)$/i,
      { 'zh-CN': '标准交换机: $1', 'zh-TW': '標準交換器: $1', de: 'Standard-Switch: $1', it: 'Switch standard: $1', ko: '표준 스위치: $1' }],
    [/^Distributed Switch: (.+)$/i,
      { 'zh-CN': '分布式交换机: $1', 'zh-TW': '分散式交換器: $1', ko: 'Distributed Switch: $1' }],
    [/^VMkernel network adapter: (.+)$/i,
      { 'zh-CN': 'VMkernel 网络适配器: $1', 'zh-TW': 'VMkernel 網路介面卡: $1', de: 'VMkernel-Netzwerkadapter: $1', it: 'Scheda di rete VMkernel: $1', ko: 'VMkernel 네트워크 어댑터: $1' }],
    [/^View all issues \((\d+)\)$/i,
      { 'zh-CN': '查看所有问题 ($1)', 'zh-TW': '檢視所有問題 ($1)', de: 'Alle Probleme anzeigen ($1)', it: 'Visualizza tutti i problemi ($1)', ko: '모든 문제 보기($1)' }],
    [/^uplink(\d+) \((\d+) NIC Adapters?\)$/i,
      { 'zh-CN': 'uplink$1 ($2 个 NIC 适配器)', 'zh-TW': 'uplink$1 ($2 個 NIC 介面卡)', de: 'uplink$1 ($2 NIC-Adapter)', it: 'uplink$1 ($2 schede NIC)', ko: 'uplink$1(NIC 어댑터 $2개)' }],
    [/^Cannot synchronize host (.+?)\.$/i,
      { 'zh-CN': '无法同步主机 $1。', 'zh-TW': '無法同步主機 $1。', de: 'Host $1 kann nicht synchronisiert werden.', it: "Impossibile sincronizzare l'host $1.", ko: '호스트 $1을(를) 동기화할 수 없습니다.' }],
    [/^Imported from (.+)$/i,
      { 'zh-CN': '已从 $1 导入', 'zh-TW': '已從 $1 匯入', de: 'Importiert von $1', it: 'Importato da $1', ko: '$1에서 가져옴' }],
    [/^You selected to shut down host (.+)$/i,
      { 'zh-CN': '您已选择关闭主机 $1', 'zh-TW': '您已選擇關閉主機 $1', de: 'Sie haben das Herunterfahren von Host $1 ausgewählt', it: "Hai scelto di arrestare l'host $1" }],
    [/^Certificate viewer: (.+)$/i,
      { 'zh-CN': '证书查看器: $1', 'zh-TW': '憑證檢視器: $1', de: 'Zertifikatanzeige: $1', it: 'Visualizzatore certificati: $1', ko: '인증서 뷰어: $1' }],
    [/^Total Consumed Count\s+(\d+)$/i,
      { 'zh-CN': '总占用数  $1', 'zh-TW': '總占用數  $1' }],
    [/^(\d+) additional components$/i,
      { 'zh-CN': '$1 个其他组件', 'zh-TW': '$1 個其他元件', de: '$1 zusätzliche Komponenten', it: '$1 componenti aggiuntivi', ko: '추가 구성 요소 $1개' }],
    [/^(\d+) new hosts? will be connected to vCenter Server and moved to the cluster:$/i,
      { 'zh-CN': '$1 台新主机将连接到 vCenter Server 并移入该集群:', 'zh-TW': '$1 台新主機將連線到 vCenter Server 並移入該叢集:' }],
    [/^There are (\d+) hosts that are managed by vCenter Server that are not part of a cluster\. Selected hosts are placed in maintenance mode before joining the cluster\.$/i,
      { 'zh-CN': '有 $1 台由 vCenter Server 管理的主机不属于任何集群。所选主机在加入集群前会先进入维护模式。', 'zh-TW': '有 $1 台由 vCenter Server 管理的主機不屬於任何叢集。所選主機在加入叢集前會先進入維護模式。' }],
    [/^The certificates on (\d+) hosts could not be verified\. The hosts and their certificates are listed below\. To continue connecting, manually verify these certificates by expanding the details of each host and accept them\.$/i,
      { 'zh-CN': '无法验证 $1 台主机上的证书。下面列出了这些主机及其证书。要继续连接,请展开每台主机的详细信息,手动验证并接受这些证书。', 'zh-TW': '無法驗證 $1 台主機上的憑證。下面列出了這些主機及其憑證。若要繼續連線,請展開每台主機的詳細資訊,手動驗證並接受這些憑證。' }],
    [/^This vCenter Server is managed by SDDC Manager \((.+?)\)\.\s*Making modifications directly in vCenter Server may break SDDC Manager workflows\.\s*Please consult the product documentation before making changes through the vSphere Client\.$/i,
      { 'zh-CN': '此 vCenter Server 由 SDDC Manager ($1) 管理。直接在 vCenter Server 中进行修改可能会破坏 SDDC Manager 工作流。通过 vSphere Client 进行更改前,请先查阅产品文档。', 'zh-TW': '此 vCenter Server 由 SDDC Manager ($1) 管理。直接在 vCenter Server 中進行修改可能會破壞 SDDC Manager 工作流程。透過 vSphere Client 進行變更前,請先查閱產品文件。' }],
    [/^DNS Name\s*\((\d+)\)$/i,
      { 'zh-CN': 'DNS 名称 ($1)', 'zh-TW': 'DNS 名稱 ($1)', de: 'DNS-Name ($1)', it: 'Nome DNS ($1)', ko: 'DNS 이름($1)' }],
    [/^IP Addresses\s*\((\d+)\)$/i,
      { 'zh-CN': 'IP 地址 ($1)', 'zh-TW': 'IP 位址 ($1)', de: 'IP-Adressen ($1)', it: 'Indirizzi IP ($1)', ko: 'IP 주소($1)' }],
    // VCF Operations 列表、容量和清单计数，保留实时数字。
    [/^([\d.,]+) Cores?$/i, {"zh-CN": "$1 个核心", "zh-TW": "$1 個核心", "de": "$1 Kerne", "it": "$1 core", "ko": "코어 $1개"}],
    [/^of ([\d,]+)$/i, {"zh-CN": "共 $1 项", "zh-TW": "共 $1 項", "de": "von $1", "it": "di $1", "ko": "총 $1개"}],
    [/^([\d,]+) of ([\d,]+)$/i, {"zh-CN": "共 $2 项中的 $1 项", "zh-TW": "共 $2 項中的 $1 項", "de": "$1 von $2", "it": "$1 di $2", "ko": "$2개 중 $1개"}],
    [/^Range: ([\d,]+) - ([\d,]+)$/i, {"zh-CN": "范围：$1–$2", "zh-TW": "範圍：$1–$2", "de": "Bereich: $1–$2", "it": "Intervallo: $1–$2", "ko": "범위: $1~$2"}],
    [/^([\d,]+) Selected$/i, {"zh-CN": "已选择 $1 项", "zh-TW": "已選取 $1 項", "de": "$1 ausgewählt", "it": "$1 selezionati", "ko": "$1개 선택됨"}],
    [/^([\d,]+) Running of ([\d,]+)$/i, {"zh-CN": "共 $2 个，$1 个运行中", "zh-TW": "共 $2 個，$1 個執行中", "de": "$1 von $2 in Betrieb", "it": "$1 di $2 in esecuzione", "ko": "$2개 중 $1개 실행 중"}],
    [/^([\d.,]+)% availability$/i, {"zh-CN": "可用性 $1%", "zh-TW": "可用性 $1%", "de": "Verfügbarkeit: $1%", "it": "Disponibilità: $1%", "ko": "가용성 $1%"}],
    [/^([\d,]+) - ([\d,]+) of ([\d.,]+[KM]?) items?$/i, {"zh-CN": "第 $1–$2 项，共 $3 项", "zh-TW": "第 $1–$2 項，共 $3 項", "de": "$1–$2 von $3 Elementen", "it": "$1–$2 di $3 elementi", "ko": "$3개 중 $1~$2개 항목"}],
    [/^Last ([\d,]+) hours?$/i, {"zh-CN": "最近 $1 小时", "zh-TW": "最近 $1 小時", "de": "Letzte $1 Stunden", "it": "Ultime $1 ore", "ko": "최근 $1시간"}],
    [/^Showing data for the last ([\d,]+) hours?$/i, {"zh-CN": "显示最近 $1 小时的数据", "zh-TW": "顯示最近 $1 小時的資料", "de": "Daten der letzten $1 Stunden", "it": "Dati delle ultime $1 ore", "ko": "최근 $1시간 데이터 표시"}],
    [/^([\d,]+) Deactivated for Auto-renewal$/i, {"zh-CN": "$1 个已停用自动续订", "zh-TW": "$1 個已停用自動續訂", "de": "Automatische Verlängerung für $1 deaktiviert", "it": "Rinnovo automatico disattivato per $1", "ko": "$1개 자동 갱신 비활성화됨"}],
    [/^([\d,]+) Active$/i, {"zh-CN": "$1 个处于活动状态", "zh-TW": "$1 個作用中", "de": "$1 aktiv", "it": "$1 attivi", "ko": "$1개 활성"}],
    [/^([\d,]+)Physical Data Centers$/i, {"zh-CN": "$1 个物理数据中心", "zh-TW": "$1 個實體資料中心", "de": "$1 physische Rechenzentren", "it": "$1 data center fisici", "ko": "물리적 데이터 센터 $1개"}],
    [/^([\d,]+) node cluster recommended$/i, {"zh-CN": "建议使用 $1 节点集群", "zh-TW": "建議使用 $1 節點叢集", "de": "Cluster mit $1 Knoten empfohlen", "it": "Consigliato un cluster con $1 nodi", "ko": "$1노드 클러스터 권장"}],
    [/^Identifier ([\d,]+)$/i, {"zh-CN": "标识符 $1", "zh-TW": "識別碼 $1", "de": "Bezeichner $1", "it": "Identificatore $1", "ko": "식별자 $1"}],
    [/^Query ([\d,]+):$/i, {"zh-CN": "查询 $1：", "zh-TW": "查詢 $1：", "de": "Abfrage $1:", "it": "Query $1:", "ko": "쿼리 $1:"}],
    [/^Low \(([\d.]+)%\)$/i, {"zh-CN": "低 ($1%)", "zh-TW": "低 ($1%)", "de": "Niedrig ($1%)", "it": "Basso ($1%)", "ko": "낮음($1%)"}],
    [/^Medium \(([\d.]+)%\)$/i, {"zh-CN": "中 ($1%)", "zh-TW": "中 ($1%)", "de": "Mittel ($1%)", "it": "Medio ($1%)", "ko": "보통($1%)"}],
    [/^Data truncated\. Shown last ([\d,]+) of ([\d,]+)\.$/i, {"zh-CN": "数据已截断。显示最近 $1 条，共 $2 条。", "zh-TW": "資料已截斷。顯示最近 $1 筆，共 $2 筆。", "de": "Daten gekürzt. Die letzten $1 von $2 werden angezeigt.", "it": "Dati troncati. Visualizzati gli ultimi $1 di $2.", "ko": "데이터가 잘렸습니다. 총 $2개 중 최근 $1개를 표시합니다."}],
    [/^Limit ([\d,]+), Provisioned ([\d,]+), Limit Used ([\d.]+)%$/i, {"zh-CN": "上限 $1，已置备 $2，已用配额 $3%", "zh-TW": "上限 $1，已佈建 $2，已用配額 $3%", "de": "Limit $1, bereitgestellt $2, Limit zu $3% genutzt", "it": "Limite $1, provisioning eseguito $2, limite utilizzato $3%", "ko": "한도 $1, 프로비저닝됨 $2, 한도 사용률 $3%"}],
    [/^Maximum characters should be ([\d,]+)\.$/i, {"zh-CN": "最多可输入 $1 个字符。", "zh-TW": "最多可輸入 $1 個字元。", "de": "Maximal $1 Zeichen.", "it": "Massimo $1 caratteri.", "ko": "최대 $1자까지 입력할 수 있습니다."}],
    [/^Scatter chart with ([\d,]+) points?\.$/i, {"zh-CN": "包含 $1 个点的散点图。", "zh-TW": "包含 $1 個點的散佈圖。", "de": "Streudiagramm mit $1 Punkten.", "it": "Grafico a dispersione con $1 punti.", "ko": "점 $1개가 있는 산점도입니다."}],
    [/^Bar chart with ([\d,]+) bars?\.$/i, {"zh-CN": "包含 $1 个条形的条形图。", "zh-TW": "包含 $1 個橫條的橫條圖。", "de": "Balkendiagramm mit $1 Balken.", "it": "Grafico a barre con $1 barre.", "ko": "막대 $1개가 있는 막대 차트입니다."}],
    [/^Pie chart with ([\d,]+) pies?\.$/i, {"zh-CN": "包含 $1 个饼图的图表。", "zh-TW": "包含 $1 個圓形圖的圖表。", "de": "Diagramm mit $1 Kreisdiagrammen.", "it": "Grafico con $1 diagrammi a torta.", "ko": "원형 차트 $1개가 있는 차트입니다."}],
    [/^([\d,]+) accounts?$/i, {"zh-CN": "$1 个账号", "zh-TW": "$1 個帳號", "de": "$1 Konten", "it": "$1 account", "ko": "계정 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) accounts?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个账号", "zh-TW": "第 $1–$2 項，共 $3 個帳號", "de": "$1–$2 von $3 Konten", "it": "$1–$2 di $3 account", "ko": "계정 $3개 중 $1~$2개"}],
    [/^([\d,]+) objects?$/i, {"zh-CN": "$1 个对象", "zh-TW": "$1 個物件", "de": "$1 Objekte", "it": "$1 oggetti", "ko": "개체 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) objects?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个对象", "zh-TW": "第 $1–$2 項，共 $3 個物件", "de": "$1–$2 von $3 Objekte", "it": "$1–$2 di $3 oggetti", "ko": "개체 $3개 중 $1~$2개"}],
    [/^([\d,]+) traces?$/i, {"zh-CN": "$1 条跟踪记录", "zh-TW": "$1 筆追蹤記錄", "de": "$1 Traces", "it": "$1 tracce", "ko": "추적 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) traces?$/i, {"zh-CN": "第 $1–$2 项，共 $3 条跟踪记录", "zh-TW": "第 $1–$2 項，共 $3 筆追蹤記錄", "de": "$1–$2 von $3 Traces", "it": "$1–$2 di $3 tracce", "ko": "추적 $3개 중 $1~$2개"}],
    [/^([\d,]+) boards?$/i, {"zh-CN": "$1 个看板", "zh-TW": "$1 個看板", "de": "$1 Boards", "it": "$1 bacheche", "ko": "보드 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) boards?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个看板", "zh-TW": "第 $1–$2 項，共 $3 個看板", "de": "$1–$2 von $3 Boards", "it": "$1–$2 di $3 bacheche", "ko": "보드 $3개 중 $1~$2개"}],
    [/^([\d,]+) clusters?$/i, {"zh-CN": "$1 个集群", "zh-TW": "$1 個叢集", "de": "$1 Cluster", "it": "$1 cluster", "ko": "클러스터 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) clusters?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个集群", "zh-TW": "第 $1–$2 項，共 $3 個叢集", "de": "$1–$2 von $3 Cluster", "it": "$1–$2 di $3 cluster", "ko": "클러스터 $3개 중 $1~$2개"}],
    [/^([\d,]+) Records?$/i, {"zh-CN": "$1 条记录", "zh-TW": "$1 筆記錄", "de": "$1 Datensätze", "it": "$1 record", "ko": "레코드 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) Records?$/i, {"zh-CN": "第 $1–$2 项，共 $3 条记录", "zh-TW": "第 $1–$2 項，共 $3 筆記錄", "de": "$1–$2 von $3 Datensätze", "it": "$1–$2 di $3 record", "ko": "레코드 $3개 중 $1~$2개"}],
    [/^([\d,]+) Benchmarks?$/i, {"zh-CN": "$1 项基准", "zh-TW": "$1 項基準", "de": "$1 Benchmarks", "it": "$1 benchmark", "ko": "벤치마크 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) Benchmarks?$/i, {"zh-CN": "第 $1–$2 项，共 $3 项基准", "zh-TW": "第 $1–$2 項，共 $3 項基準", "de": "$1–$2 von $3 Benchmarks", "it": "$1–$2 di $3 benchmark", "ko": "벤치마크 $3개 중 $1~$2개"}],
    [/^([\d,]+) datastores?$/i, {"zh-CN": "$1 个数据存储", "zh-TW": "$1 個資料存放區", "de": "$1 Datenspeicher", "it": "$1 datastore", "ko": "데이터스토어 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) datastores?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个数据存储", "zh-TW": "第 $1–$2 項，共 $3 個資料存放區", "de": "$1–$2 von $3 Datenspeicher", "it": "$1–$2 di $3 datastore", "ko": "데이터스토어 $3개 중 $1~$2개"}],
    [/^([\d,]+) providers?$/i, {"zh-CN": "$1 个提供程序", "zh-TW": "$1 個提供者", "de": "$1 Anbieter", "it": "$1 provider", "ko": "제공자 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) providers?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个提供程序", "zh-TW": "第 $1–$2 項，共 $3 個提供者", "de": "$1–$2 von $3 Anbieter", "it": "$1–$2 di $3 provider", "ko": "제공자 $3개 중 $1~$2개"}],
    [/^([\d,]+) agents?$/i, {"zh-CN": "$1 个代理", "zh-TW": "$1 個代理程式", "de": "$1 Agenten", "it": "$1 agenti", "ko": "에이전트 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) agents?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个代理", "zh-TW": "第 $1–$2 項，共 $3 個代理程式", "de": "$1–$2 von $3 Agenten", "it": "$1–$2 di $3 agenti", "ko": "에이전트 $3개 중 $1~$2개"}],
    [/^([\d,]+) models?$/i, {"zh-CN": "$1 个模型", "zh-TW": "$1 個模型", "de": "$1 Modelle", "it": "$1 modelli", "ko": "모델 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) models?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个模型", "zh-TW": "第 $1–$2 項，共 $3 個模型", "de": "$1–$2 von $3 Modelle", "it": "$1–$2 di $3 modelli", "ko": "모델 $3개 중 $1~$2개"}],
    [/^([\d,]+) Container Clusters?$/i, {"zh-CN": "$1 个容器集群", "zh-TW": "$1 個容器叢集", "de": "$1 Container-Cluster", "it": "$1 cluster di container", "ko": "컨테이너 클러스터 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) Container Clusters?$/i, {"zh-CN": "第 $1–$2 项，共 $3 个容器集群", "zh-TW": "第 $1–$2 項，共 $3 個容器叢集", "de": "$1–$2 von $3 Container-Cluster", "it": "$1–$2 di $3 cluster di container", "ko": "컨테이너 클러스터 $3개 중 $1~$2개"}],
    [/^([\d,]+) Tasks?$/i, {"zh-CN": "$1 项任务", "zh-TW": "$1 項工作", "de": "$1 Aufgaben", "it": "$1 attività", "ko": "작업 $1개"}],
    [/^([\d,]+) - ([\d,]+) of ([\d,]+) Tasks?$/i, {"zh-CN": "第 $1–$2 项，共 $3 项任务", "zh-TW": "第 $1–$2 項，共 $3 項工作", "de": "$1–$2 von $3 Aufgaben", "it": "$1–$2 di $3 attività", "ko": "작업 $3개 중 $1~$2개"}],
    [/^([\d,]+) VCF Operations Cloud Proxy$/i, {"zh-CN": "$1 VCF Operations 云代理", "zh-TW": "$1 VCF Operations 雲端 Proxy", "de": "$1 VCF Operations Cloud-Proxys", "it": "$1 proxy cloud VCF Operations", "ko": "$1 VCF Operations 클라우드 프록시"}],
    [/^([\d,]+) VCF Operations for networks$/i, {"zh-CN": "$1 VCF Operations for networks", "zh-TW": "$1 VCF Operations for networks", "de": "$1 VCF Operations for networks", "it": "$1 VCF Operations for networks", "ko": "$1 VCF Operations for networks"}],
    [/^([\d,]+) VCF services runtime$/i, {"zh-CN": "$1 VCF 服务运行时", "zh-TW": "$1 VCF 服務執行階段", "de": "$1 VCF-Dienstlaufzeiten", "it": "$1 runtime dei servizi VCF", "ko": "$1 VCF 서비스 런타임"}],
    [/^([\d,]+) Identity broker$/i, {"zh-CN": "$1 身份代理", "zh-TW": "$1 身分代理程式", "de": "$1 Identitätsbroker", "it": "$1 broker di identità", "ko": "$1 ID 브로커"}],
    [/^([\d,]+) License Server$/i, {"zh-CN": "$1 许可证服务器", "zh-TW": "$1 授權伺服器", "de": "$1 Lizenzserver", "it": "$1 server licenze", "ko": "$1 라이선스 서버"}],
    [/^([\d,]+) Log management$/i, {"zh-CN": "$1 日志管理", "zh-TW": "$1 記錄管理", "de": "$1 Protokollverwaltung", "it": "$1 gestione dei log", "ko": "$1 로그 관리"}],
    [/^([\d,]+) VCF Operations$/i, {"zh-CN": "$1 VCF Operations", "zh-TW": "$1 VCF Operations", "de": "$1 VCF Operations", "it": "$1 VCF Operations", "ko": "$1 VCF Operations"}],
    [/^([\d,]+) VCF Automation$/i, {"zh-CN": "$1 VCF Automation", "zh-TW": "$1 VCF Automation", "de": "$1 VCF Automation", "it": "$1 VCF Automation", "ko": "$1 VCF Automation"}],
    [/^ESX hosts:\s*Limit ([\d,]+), Provisioned ([\d,]+), Limit Used ([\d.]+)%$/i, {"zh-CN": "ESX 主机：上限 $1，已置备 $2，已用配额 $3%", "zh-TW": "ESX 主機：上限 $1，已佈建 $2，已用配額 $3%", "de": "ESX-Hosts: Limit $1, bereitgestellt $2, Limit zu $3% genutzt", "it": "host ESX: limite $1, provisioning eseguito $2, limite utilizzato $3%", "ko": "ESX 호스트: 한도 $1, 프로비저닝됨 $2, 한도 사용률 $3%"}],
    [/^NSX Manager instances:\s*Limit ([\d,]+), Provisioned ([\d,]+), Limit Used ([\d.]+)%$/i, {"zh-CN": "NSX Manager 实例：上限 $1，已置备 $2，已用配额 $3%", "zh-TW": "NSX Manager 執行個體：上限 $1，已佈建 $2，已用配額 $3%", "de": "NSX Manager-Instanzen: Limit $1, bereitgestellt $2, Limit zu $3% genutzt", "it": "istanze NSX Manager: limite $1, provisioning eseguito $2, limite utilizzato $3%", "ko": "NSX Manager 인스턴스: 한도 $1, 프로비저닝됨 $2, 한도 사용률 $3%"}],
    [/^vCenter instances:\s*Limit ([\d,]+), Provisioned ([\d,]+), Limit Used ([\d.]+)%$/i, {"zh-CN": "vCenter 实例：上限 $1，已置备 $2，已用配额 $3%", "zh-TW": "vCenter 執行個體：上限 $1，已佈建 $2，已用配額 $3%", "de": "vCenter-Instanzen: Limit $1, bereitgestellt $2, Limit zu $3% genutzt", "it": "istanze vCenter: limite $1, provisioning eseguito $2, limite utilizzato $3%", "ko": "vCenter 인스턴스: 한도 $1, 프로비저닝됨 $2, 한도 사용률 $3%"}],
    [/^Workload domains:\s*Limit ([\d,]+), Provisioned ([\d,]+), Limit Used ([\d.]+)%$/i, {"zh-CN": "工作负载域：上限 $1，已置备 $2，已用配额 $3%", "zh-TW": "工作負載網域：上限 $1，已佈建 $2，已用配額 $3%", "de": "Arbeitslastdomänen: Limit $1, bereitgestellt $2, Limit zu $3% genutzt", "it": "domini dei carichi di lavoro: limite $1, provisioning eseguito $2, limite utilizzato $3%", "ko": "워크로드 도메인: 한도 $1, 프로비저닝됨 $2, 한도 사용률 $3%"}],
    [/^Energy Efficient Infrastructure \(([\d.]+)%\)$/i, {"zh-CN": "节能基础架构 ($1%)", "zh-TW": "節能基礎架構 ($1%)", "de": "Energieeffiziente Infrastruktur ($1%)", "it": "Infrastruttura ad alta efficienza energetica ($1%)", "ko": "에너지 효율적인 인프라 ($1%)"}],
    [/^Hardware Efficiency \(([\d.]+)%\)$/i, {"zh-CN": "硬件效率 ($1%)", "zh-TW": "硬體效率 ($1%)", "de": "Hardwareeffizienz ($1%)", "it": "Efficienza hardware ($1%)", "ko": "하드웨어 효율성 ($1%)"}],
    [/^Lean Operation \(([\d.]+)%\)$/i, {"zh-CN": "精益运维 ($1%)", "zh-TW": "精實運維 ($1%)", "de": "Schlanker Betrieb ($1%)", "it": "Operazioni efficienti ($1%)", "ko": "효율적인 운영 ($1%)"}],
    [/^Optimized Demand \(([\d.]+)%\)$/i, {"zh-CN": "优化后的需求 ($1%)", "zh-TW": "最佳化後的需求 ($1%)", "de": "Optimierter Bedarf ($1%)", "it": "Domanda ottimizzata ($1%)", "ko": "최적화된 수요 ($1%)"}],
    [/^Power Source \(([\d.]+)%\)$/i, {"zh-CN": "电力来源 ($1%)", "zh-TW": "電力來源 ($1%)", "de": "Stromquelle ($1%)", "it": "Fonte di alimentazione ($1%)", "ko": "전력 공급원 ($1%)"}],
    [/^Resource Utilization \(([\d.]+)%\)$/i, {"zh-CN": "资源利用率 ($1%)", "zh-TW": "資源使用率 ($1%)", "de": "Ressourcennutzung ($1%)", "it": "Utilizzo delle risorse ($1%)", "ko": "리소스 활용률 ($1%)"}],
    [/^Virtualization \(([\d.]+)%\)$/i, {"zh-CN": "虚拟化 ($1%)", "zh-TW": "虛擬化 ($1%)", "de": "Virtualisierung ($1%)", "it": "Virtualizzazione ($1%)", "ko": "가상화 ($1%)"}],
    [/^Workload Efficiency \(([\d.]+)%\)$/i, {"zh-CN": "工作负载效率 ($1%)", "zh-TW": "工作負載效率 ($1%)", "de": "Arbeitslasteffizienz ($1%)", "it": "Efficienza dei carichi di lavoro ($1%)", "ko": "워크로드 효율성 ($1%)"}],
  ];

  // ── 受控模式替换 ────────────────────────────────────────
  // 预筛自动划分(取代旧的手工前缀登记表):模式源码要求数字(含 \d 转义或字面数字,
  // 如 "(100%)")的,只对含数字的串尝试;其余模式对任何串都尝试。
  // 历史教训:手工登记表漏登了 "task running on target ... SUCCESS" 这类无数字模式,
  // 预筛把它们拦死,整类漏翻、单条现场采集量 1600+。自动划分让"漏登记"这类 bug 不可能发生。
  function phraseRequiresDigit(re) {
    const src = re.source;
    return src.indexOf('\\d') !== -1 || /[0-9]/.test(src.replace(/\\d/g, ''));
  }
  const PHRASES_NO_DIGIT = PHRASES.filter(p => !phraseRequiresDigit(p[0]));

  // 精确查典未命中时才调用。译文按 lang 取;缺该语言条目则退英文(返回原串),
  // 永不跨语言污染(历史 bug:写死简体的 PHRASES 漏进德文页)。
  function applyPhrases(s, lang) {
    if (!lang || lang === 'en') return s;
    const pool = /\d/.test(s) ? PHRASES : PHRASES_NO_DIGIT;
    for (let i = 0; i < pool.length; i++) {
      if (pool[i][0].test(s)) {
        const rep = pool[i][1][lang];
        return rep === undefined ? s : s.replace(pool[i][0], rep);
      }
    }
    return s;
  }

  return {
    normalizeHost, hostMatches, isConsole, contextualTerm, redactTerm,
    TAIL_RE: TAIL_RE,
    normTerm: normTerm,
    sanitizeDict: sanitizeDict,
    buildAux: buildAux,
    classifyFlags: classifyFlags,
    looksTranslatable: looksTranslatable,
    PHRASES: PHRASES,
    phraseRequiresDigit: phraseRequiresDigit,
    applyPhrases: applyPhrases,
  };
});
