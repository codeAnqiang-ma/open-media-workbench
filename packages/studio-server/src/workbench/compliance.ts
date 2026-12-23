import type { ComplianceFinding } from "./types.js";

/** Case 27 Tier-1 hard extreme advertising claims (red). */
export const HARD_EXTREME_WORDS = [
  "全网第一",
  "全网最低",
  "全网最佳",
  "全网销量第一",
  "全网独家",
  "世界第一",
  "全国第一",
  "中国第一",
  "宇宙第一",
  "史上第一",
  "国家级",
  "最高级",
  "第一品牌",
  "顶级",
  "极品",
  "独一无二",
  "史无前例",
  "绝无仅有",
  "万能",
  "根治",
  "包治",
  "特效",
  "神效",
  "立竿见影",
  "永久有效",
  "绝对最好",
  "最好吃",
  "最好用",
  "绝对有效",
  "100%有效",
  "100%根治",
  "百分百有效",
  "百分百根治",
  "秒杀一切",
  "彻底根治",
  "彻底治愈",
  "零副作用",
  "无任何副作用",
] as const;

/** Case 27 Tier-1 external traffic diversion words (red). */
export const HARD_TRAFFIC_WORDS = [
  "加微信",
  "加微信号",
  "加v信",
  "加vx",
  "加wx",
  "加薇",
  "加威信",
  "加v领",
  "微信号",
  "vx号",
  "wx号",
  "扫码进群",
  "扫码加群",
  "扫码领",
  "扫码关注",
  "私信领",
  "私信获取",
  "私信发你",
  "私信我领",
  "评论区领",
  "评论区扣",
  "进粉丝群",
  "免费下载",
  "去官网下载",
  "官网下载",
  "点击主页",
  "看主页链接",
  "主页联系",
  "去淘宝",
  "去拼多多",
  "去闲鱼",
] as const;

/** Case 27 Tier-2 context-sensitive review words (yellow). */
export const SOFT_REVIEW_WORDS = [
  "最甜",
  "最好",
  "最快",
  "最强",
  "最省钱",
  "最划算",
  "最便宜",
  "绝对",
  "第一",
  "彻底",
  "100%",
  "推荐",
  "更推荐",
  "下载",
  "安装",
] as const;

/** Case 27 Tier-3 safe exemptions so tutorial/science prose isn't false-flagged. */
export const SAFE_EXEMPTIONS = [
  "第一步",
  "第1步",
  "第一次",
  "第1次",
  "第一遍",
  "第一帧",
  "第一版",
  "第一天",
  "第一段",
  "第一镜",
  "第一种",
  "第一时间",
  "第一眼",
  "第一视角",
  "第一人称",
  "第一排",
  "第一行",
  "第一条",
  "第一页",
  "最后",
  "最近",
  "最多",
  "最少",
  "最大",
  "最小",
  "最早",
  "最晚",
  "最终",
  "最初",
  "最先",
  "最开始",
  "最基本",
  "最常见",
  "最简单",
  "最好是",
  "最好别",
  "最好不要",
] as const;

const TRAFFIC_COMBO_PATTERNS: RegExp[] = [
  /(加|添|搜|找|联|私|扫).{0,4}(微信|v信|vx|wx|公众号|小程序|qq群|粉丝群|进群|加群)/i,
  /(私信|评论区|主页|置顶|简介).{0,6}(领|拿|发|获取|下载|食谱|教程|资料|福利|链接|安装包)/i,
  /(打开|去|前往|搜索).{0,5}(官网|淘宝|拼多多|闲鱼|小红书|某宝|网盘).{0,6}(下载|搜索|购买|领)?/i,
];

const URL_PATTERN = /https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+/gi;
const DOMAIN_PATTERN =
  /(?<![a-zA-Z0-9])(?:www\.)?[a-zA-Z0-9-]{2,}\.(?:com|cn|net|org|io|xyz|vip|cc|top|app|dev)(?:\/[^\s]*)?/gi;
const PHONE_PATTERN = /(?<!\d)1[3-9]\d{9}(?!\d)/g;

export const COMMON_TYPOS: Record<string, string> = {
  果糖份子: "果糖分子",
  份子: "分子（若非指“不法分子/积极分子”）",
  冷臧: "冷藏",
  回变型: "会变形",
  变型: "变形（若非指“变型设计”）",
  果堂: "果糖",
  登陆账号: "登录账号",
  登陆系统: "登录系统",
  帐号: "账号",
  以经: "已经",
  按装: "安装",
  视屏: "视频",
  既使: "即使",
  必须品: "必需品",
  在见: "再见",
  的到: "得到",
  地确: "的确",
  剪节: "剪接",
  汽口: "气口",
  炭水: "碳水",
  微兴: "微信",
  配制参数: "配置参数",
  配制文件: "配置文件",
  因该: "应该",
  在次: "再次",
  那莫: "那么",
  这莫: "这么",
  报歉: "抱歉",
  做位: "座位",
  震憾: "震撼",
  既录: "记录",
  莫版: "模板",
  原素: "元素",
  既能: "技能",
};

/** NFKC + lowercase + OCR dash normalization ("第—" -> "第一") + obfuscation separator removal. */
export function normalizeComplianceText(text: string): string {
  const s = (text || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/第[—–\-―─]+/g, "第一");
  return s.replace(/[\s·•・_\-*—–\u200b]+/g, "");
}

export function scanTextCompliance(
  rawText: string,
  opts?: {
    sourceType?: "srt" | "ocr" | "screen_recording" | "caption";
    customTerms?: Array<{ wrong: string; right: string; note?: string }>;
    lineIndex?: number;
    timecode?: string;
  },
): { findings: ComplianceFinding[]; exemptedHits: string[] } {
  const findings: ComplianceFinding[] = [];
  if (!rawText || !rawText.trim()) return { findings, exemptedHits: [] };

  const sourceType = opts?.sourceType ?? "srt";
  const normNfkc = rawText.normalize("NFKC");
  const compact = normalizeComplianceText(rawText);
  const attach = (f: ComplianceFinding): ComplianceFinding => ({
    ...f,
    lineIndex: opts?.lineIndex,
    timecode: opts?.timecode,
  });

  // 1. URL / Domain / Phone
  const urls = normNfkc.match(URL_PATTERN) ?? [];
  for (const u of urls) {
    findings.push(
      attach({
        level: "red",
        category: "露出网址",
        matched: u,
        rule: "URL_PATTERN",
        suggestion: "平台可能当成站外引流，建议删掉或遮住",
      }),
    );
  }
  if (urls.length === 0) {
    const domains = normNfkc.match(DOMAIN_PATTERN) ?? [];
    for (const d of domains) {
      findings.push(
        attach({
          level: sourceType === "screen_recording" ? "yellow" : "red",
          category: "露出网址",
          matched: d,
          rule: "DOMAIN_PATTERN",
          suggestion: "演示官方页面时可以保留，其他情况建议遮住",
        }),
      );
    }
  }
  const phones = normNfkc.match(PHONE_PATTERN) ?? [];
  for (const p of phones) {
    findings.push(
      attach({
        level: "red",
        category: "露出手机号",
        matched: `${p.slice(0, 3)}****${p.slice(-4)}`,
        rule: "PHONE_PATTERN",
        suggestion: "遮住或删掉完整的手机号",
      }),
    );
  }

  // 2. Tier-1 extreme words
  const matchedHard = new Set<string>();
  for (const w of HARD_EXTREME_WORDS) {
    if (compact.includes(normalizeComplianceText(w))) {
      matchedHard.add(w);
      findings.push(
        attach({
          level: "red",
          category: "违禁词",
          matched: w,
          rule: "HARD_EXTREME_WORDS",
          suggestion: "广告法不允许这样说，换成具体的数据或删掉",
        }),
      );
    }
  }

  // 3. Tier-1 traffic words & combo patterns
  const matchedTraffic = new Set<string>();
  for (const w of HARD_TRAFFIC_WORDS) {
    if (compact.includes(normalizeComplianceText(w))) {
      matchedTraffic.add(w);
      findings.push(
        attach({
          level: "red",
          category: "引流词",
          matched: w,
          rule: "HARD_TRAFFIC_WORDS",
          suggestion: "平台可能限流或下架，建议删掉",
        }),
      );
    }
  }
  for (const re of TRAFFIC_COMBO_PATTERNS) {
    const m = re.exec(compact);
    if (m) {
      const tok = m[0];
      const alreadyCovered = Array.from(matchedTraffic).some((hw) => {
        const n = normalizeComplianceText(hw);
        return tok.includes(n) || n.includes(tok);
      });
      if (!alreadyCovered) {
        findings.push(
          attach({
            level: "red",
            category: "引流词",
            matched: tok,
            rule: "TRAFFIC_COMBO_PATTERNS",
            suggestion: "像是在引导观众离开平台，建议换个说法",
          }),
        );
      }
    }
  }

  // 4. Tier-2 context-sensitive words (after stripping exemptions and already-matched hard hits)
  let cleanedForSoft = compact;
  for (const ex of SAFE_EXEMPTIONS) {
    cleanedForSoft = cleanedForSoft.replaceAll(normalizeComplianceText(ex), " ");
  }
  for (const hw of [...matchedHard, ...matchedTraffic]) {
    cleanedForSoft = cleanedForSoft.replaceAll(normalizeComplianceText(hw), " ");
  }
  const exemptedHits = SAFE_EXEMPTIONS.filter(
    (ex) =>
      compact.includes(normalizeComplianceText(ex)) && (ex.includes("第一") || ex.includes("最")),
  );

  for (const sw of SOFT_REVIEW_WORDS) {
    if (cleanedForSoft.includes(normalizeComplianceText(sw))) {
      findings.push(
        attach({
          level: "yellow",
          category: "敏感词",
          matched: sw,
          rule: "SOFT_REVIEW_WORDS",
          suggestion: "说明事实时可以保留，用来推广时建议换个说法",
        }),
      );
    }
  }

  // 5. Common Chinese typos + user custom dictionary
  const mergedTypos: Record<string, string> = { ...COMMON_TYPOS };
  for (const entry of opts?.customTerms ?? []) {
    if (entry.wrong && entry.right && entry.wrong !== entry.right) {
      mergedTypos[entry.wrong] = entry.note ? `${entry.right}（${entry.note}）` : entry.right;
    }
  }

  const seenTypos: string[] = [];
  for (const [wrong, right] of Object.entries(mergedTypos)) {
    if (normNfkc.includes(wrong)) {
      if (seenTypos.some((prev) => prev !== wrong && prev.includes(wrong))) continue;
      seenTypos.push(wrong);
      findings.push(
        attach({
          level: "yellow",
          category: "错别字",
          matched: wrong,
          rule: "COMMON_TYPOS",
          suggestion: `可能应该写成“${right}”`,
        }),
      );
    }
  }

  return { findings, exemptedHits };
}
