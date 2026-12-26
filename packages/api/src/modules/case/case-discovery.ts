// 多源案例检索与初筛：支持主流建筑站点受控直连抓取、本机浏览器检索链接拼接、
// 自定义 URL 抓取，以及离线/反爬兜底的内置经典建筑原型库。
import {
  absoluteImageList,
  extractContent,
  extractTitle,
  heuristicClassify,
  hostOf,
  looksLikeIndexPage,
} from '@archai/core';
import { safeFetch } from '../../common/net-guard.js';

export type DiscoverySourceId =
  | 'archdaily-cn'
  | 'archdaily-en'
  | 'gooood'
  | 'dezeen'
  | 'architizer'
  | 'builtin'
  | 'custom';

export interface DiscoverySourceSpec {
  id: DiscoverySourceId;
  label: string;
  lang: 'zh' | 'en' | 'both';
  buildSearchUrl: (query: string) => string;
  buildBrowserUrl: (query: string) => string;
  articleUrlPattern: RegExp;
}

export interface CaseDiscoveryCandidate {
  id: string;
  title: string;
  url: string;
  source: string;
  sourceId: DiscoverySourceId;
  coverUrl: string;
  summary: string;
  categoryShape: string;
  categoryFunction: string;
  score: number;
  matchReason: string;
  tags: string[];
  architect?: string;
  location?: string;
  area?: string;
  year?: string;
  massingStrategy?: string;
  circulationStrategy?: string;
  facadeStrategy?: string;
  takeaways?: string;
  alreadyAdopted?: boolean;
}

export interface SourceCrawlStatus {
  sourceId: DiscoverySourceId;
  label: string;
  status: 'ok' | 'blocked' | 'empty' | 'error';
  count: number;
  browserUrl: string;
  message?: string;
}

export interface DiscoverCasesResult {
  candidates: CaseDiscoveryCandidate[];
  sourceStatuses: SourceCrawlStatus[];
  usedFallback: boolean;
}

function buildHttpsUrl(host: string, pathAndQuery: string): string {
  return `https://${host}${pathAndQuery}`;
}

const SOURCE_SPECS: Record<Exclude<DiscoverySourceId, 'builtin' | 'custom'>, DiscoverySourceSpec> = {
  'archdaily-cn': {
    id: 'archdaily-cn',
    label: 'ArchDaily 中文',
    lang: 'zh',
    buildSearchUrl: (q) => buildHttpsUrl('www.archdaily.cn', `/search/cn/projects?q=${encodeURIComponent(q)}`),
    buildBrowserUrl: (q) => buildHttpsUrl('www.archdaily.cn', `/search/cn/projects?q=${encodeURIComponent(q)}`),
    articleUrlPattern: /^https?:\/\/(?:www\.)?archdaily\.cn\/cn\/\d+\//i,
  },
  'archdaily-en': {
    id: 'archdaily-en',
    label: 'ArchDaily 国际',
    lang: 'en',
    buildSearchUrl: (q) => buildHttpsUrl('www.archdaily.com', `/search/projects?q=${encodeURIComponent(q)}`),
    buildBrowserUrl: (q) => buildHttpsUrl('www.archdaily.com', `/search/projects?q=${encodeURIComponent(q)}`),
    articleUrlPattern: /^https?:\/\/(?:www\.)?archdaily\.com\/\d+\//i,
  },
  gooood: {
    id: 'gooood',
    label: '谷德 gooood',
    lang: 'zh',
    buildSearchUrl: (q) => buildHttpsUrl('www.gooood.cn', `/?s=${encodeURIComponent(q)}`),
    buildBrowserUrl: (q) => buildHttpsUrl('www.gooood.cn', `/?s=${encodeURIComponent(q)}`),
    articleUrlPattern: /^https?:\/\/(?:www\.)?gooood\.cn\/[a-z0-9-]+\.htm/i,
  },
  dezeen: {
    id: 'dezeen',
    label: 'Dezeen',
    lang: 'en',
    buildSearchUrl: (q) => buildHttpsUrl('www.dezeen.com', `/?s=${encodeURIComponent(q)}`),
    buildBrowserUrl: (q) => buildHttpsUrl('www.dezeen.com', `/?s=${encodeURIComponent(q)}`),
    articleUrlPattern: /^https?:\/\/(?:www\.)?dezeen\.com\/\d{4}\/\d{2}\/\d{2}\//i,
  },
  architizer: {
    id: 'architizer',
    label: 'Architizer',
    lang: 'en',
    buildSearchUrl: (q) => buildHttpsUrl('architizer.com', `/projects/q/q:${encodeURIComponent(q)}/`),
    buildBrowserUrl: (q) => buildHttpsUrl('architizer.com', `/projects/q/q:${encodeURIComponent(q)}/`),
    articleUrlPattern: /^https?:\/\/(?:www\.)?architizer\.com\/projects\/[a-z0-9-]+\/?/i,
  },
};

interface BuiltinCaseSeed {
  id: string;
  title: string;
  source: string;
  summary: string;
  tags: string[];
  keywords: string[];
  categoryShape: string;
  categoryFunction: string;
  architect: string;
  location: string;
  area: string;
  year: string;
  massingStrategy: string;
  circulationStrategy: string;
  facadeStrategy: string;
  takeaways: string;
}

const BUILTIN_CASES: BuiltinCaseSeed[] = [
  {
    id: 'builtin-jingdezhen-kiln',
    title: '景德镇御窑博物馆（工业遗址与历史肌理更新）',
    source: '内置原型库 · 城市更新',
    summary:
      '以传统柴窑拱体为原型，通过多组双曲面红砖拱体半地下植入历史遗址肌理，保留原有窑址遗迹并串联展厅、书店与下沉庭院。',
    tags: ['城市更新', '工业遗址', '红砖拱体', '文化展厅', '保留物'],
    keywords: ['改造', '更新', '保留', '老厂房', '工业', '红砖', '展厅', '美术馆', '博物馆', '书店', '庭院', 'adaptive reuse', 'brick', 'museum', 'industrial'],
    categoryShape: '院落围合',
    categoryFunction: '中庭串联',
    architect: '朱锫建筑事务所',
    location: '江西景德镇',
    area: '10370㎡',
    year: '2020',
    massingStrategy: '化整为零的多拱体量贴合古窑肌理，局部下沉消解尺度压迫',
    circulationStrategy: '下沉庭院串联展厅、公共书店与遗址观察点，形成漫游回路',
    facadeStrategy: '回收老窑砖与新砖混砌，拱顶天窗引入柔和北向漫射光',
    takeaways: '适合带保留构筑物的更新基地：用低干预新体块包裹历史遗存，首层完全开放给市民',
  },
  {
    id: 'builtin-shanghai-tank',
    title: '上海油罐艺术中心（工业构筑物改造与滨水复合）',
    source: '内置原型库 · 工业改造',
    summary:
      '保留黄浦江畔五座退役航空储油罐，在地面层用覆土景观公园将独立罐体连通为连续公共空间，植入展厅、咖啡书店与演艺剧场。',
    tags: ['工业改造', '滨水更新', '覆土公园', '多业态复合'],
    keywords: ['厂房', '烟囱', '保留', '改造', '滨水', '公园', '展厅', '咖啡', '书店', '复合', '城市更新', 'industrial', 'waterfront', 'mixed-use', 'adaptive reuse'],
    categoryShape: '散点组团',
    categoryFunction: '自由漫游',
    architect: 'OPEN 建筑事务所',
    location: '上海徐汇滨江',
    area: '10845㎡',
    year: '2019',
    massingStrategy: '保留独立工业筒体，以覆土裙房和屋顶绿坡在底部统一串联',
    circulationStrategy: '地面公园漫游流线与地下连通展廊双层并置，动静分离',
    facadeStrategy: '保留原始钢板肌理，新开口采用极简玻璃幕墙形成新旧对话',
    takeaways: '工业遗存保留物可作为视觉焦点，新建辅助用房尽量低矮覆土以衬托主体',
  },
  {
    id: 'builtin-aranya-library',
    title: '阿那亚孤独图书馆与社区文化聚落',
    source: '内置原型库 · 文化阅读',
    summary:
      '面朝景观焦点的清水混凝土体块，通过阶梯式阅览大厅、冥想室与咖啡活动区组织光线与视线通廊，营造强仪式感的公共精神空间。',
    tags: ['书店咖啡', '文化社区', '视线通廊', '清水混凝土'],
    keywords: ['书店', '图书馆', '咖啡', '阅读', '社区', '景观', '视线', '焦点', '文化', 'library', 'bookstore', 'cafe', 'community', 'concrete'],
    categoryShape: '整体盒子',
    categoryFunction: '中庭串联',
    architect: '直向建筑 Vector Architects',
    location: '河北秦皇岛',
    area: '450㎡',
    year: '2015',
    massingStrategy: '克制的几何单一体块朝景观焦点阶梯退台打开',
    circulationStrategy: '入口压低收束后进入通高阶梯大厅，视线直指外部景观焦点',
    facadeStrategy: '木纹清水混凝土配合高侧窗与可开启长窗，控制眩光与海风通风',
    takeaways: '场地存在明确景观焦点时，可用“先抑后扬”的剖面阶梯把观景面留给最核心的公共空间',
  },
  {
    id: 'builtin-songyang-homestay',
    title: '松阳夯土精品民宿与乡村复合工坊',
    source: '内置原型库 · 民宿工坊',
    summary:
      '依地形错落布置民宿客房与公共茶室、手作工坊，保留老屋夯土墙并置入木结构轻盈屋顶与架空观景露台。',
    tags: ['精品民宿', '旧屋改造', '架空露台', '在地材料'],
    keywords: ['民宿', '客房', '酒店', '乡村', '度假', '茶室', '工坊', '露台', '保留', '木构', 'hotel', 'homestay', 'resort', 'timber', 'courtyard'],
    categoryShape: '院落围合',
    categoryFunction: '院落分组',
    architect: 'DnA 建筑事务所',
    location: '浙江松阳',
    area: '1650㎡',
    year: '2021',
    massingStrategy: '顺应坡地拆分小体量院落，公共工坊靠村口、客房退居静区',
    circulationStrategy: '半室外连廊与观景平台串联各组院落，公私分区清晰',
    facadeStrategy: '保留原夯土墙基，新增大出挑木构坡屋顶应对多雨气候',
    takeaways: '“公共体验 + 精品住宿”复合业态需严格把公共动线控制在首层/前院，保障客房私密性',
  },
  {
    id: 'builtin-tsutaya-mixed',
    title: '代官山 T-Site（书店 + 咖啡 + 文创商业街区）',
    source: '内置原型库 · 复合商业',
    summary:
      '三栋低密度体块由空中连廊与林荫步道串联，将独立书店、咖啡烘焙、文创零售与共享休息区融合为开放式街区公园。',
    tags: ['书店商业', '开放街区', '空中连廊', '多业态复合'],
    keywords: ['书店', '咖啡', '商业', '街区', '文创', '零售', '复合', '连廊', '退台', 'bookstore', 'retail', 'mixed-use', 'commercial', 'cafe'],
    categoryShape: '体块咬合',
    categoryFunction: '线性并联',
    architect: 'Klein Dytham architecture',
    location: '日本东京',
    area: '5500㎡',
    year: '2011',
    massingStrategy: '拆分为三座人性尺度盒子，以 2 层空中连廊缝合商业流线',
    circulationStrategy: '首层多入口渗透街道人流，内部“杂志大道”贯穿三栋建筑',
    facadeStrategy: '白色编织铝板肌理叠加通透落地窗，夜间呈现温暖灯笼效果',
    takeaways: '商业+文化复合项目忌做封闭大盒子，拆成多体块+慢行街巷能显著提升停留时长',
  },
  {
    id: 'builtin-shanghai-columbia',
    title: '上海上生·新所（历史园区更新与共享办公社区）',
    source: '内置原型库 · 园区办公',
    summary:
      '对既有老建筑与泳池俱乐部进行保护性修缮，拆除围墙打开城市广场，植入联合办公、书店剧场与餐饮市集。',
    tags: ['城市更新', '文创办公', '开放广场', '老建筑活化'],
    keywords: ['办公', '工作室', '文创', '园区', '更新', '广场', '改造', '市集', '餐饮', 'office', 'coworking', 'urban renewal', 'plaza'],
    categoryShape: '院落围合',
    categoryFunction: '自由漫游',
    architect: 'OMA / 多团队联合更新',
    location: '上海长宁',
    area: '48000㎡',
    year: '2018',
    massingStrategy: '保留历史建筑为核心锚点，新建办公体块退让广场并控制高度',
    circulationStrategy: '打通封闭园区形成 24 小时开放步行网，首层全商业、上层全办公',
    facadeStrategy: '历史立面修旧如旧，新建体量采用简洁网格幕墙与金属百叶',
    takeaways: '“上层办公 + 首层公共商业”的垂直复合模式，靠中心广场作为全天候活力引擎',
  },
  {
    id: 'builtin-ningbo-community',
    title: '宁波南部商务区邻里中心（垂直绿化与市民客厅）',
    source: '内置原型库 · 邻里中心',
    summary:
      '融合社区食堂、托育、健身、图书阅览与屋顶花园的复合社区中心，通过层层退台与架空灰空间应对夏热冬冷气候。',
    tags: ['社区中心', '层层退台', '架空灰空间', '低碳遮阳'],
    keywords: ['社区', '邻里', '食堂', '活动', '公共', '绿化', '退台', '灰空间', '低碳', '遮阳', 'community', 'civic', 'terrace', 'green'],
    categoryShape: '阶梯退台',
    categoryFunction: '中庭串联',
    architect: '同济建筑设计研究院',
    location: '浙江宁波',
    area: '6200㎡',
    year: '2022',
    massingStrategy: '南向层层退台形成公共屋顶花园，首层大面积架空遮荫避雨',
    circulationStrategy: '室外公共大台阶直接引流至二三层平台，不进室内也能漫步',
    facadeStrategy: '深挑檐 + 垂直绿化格栅降低西晒能耗，中庭可开启天窗拔风',
    takeaways: '高密度社区复合项目用“架空首层 + 公共室外大台阶”可大幅放大公共活动面积',
  },
  {
    id: 'builtin-nordic-timber-hub',
    title: '北欧木构低碳科创中心（模块化木框架与中庭采光）',
    source: '内置原型库 · 低碳科创',
    summary:
      '采用 CLT 胶合木模块化网格，构建灵活可变的研发工作室、共享中庭与屋顶光伏雨棚，兼顾快速建造与低碳示范。',
    tags: ['木结构', '低碳节能', '灵活办公', '中庭采光'],
    keywords: ['办公', '研发', '科创', '木构', '低碳', '光伏', '绿色', '中庭', '模块化', 'timber', 'sustainable', 'office', 'atrium', 'modular'],
    categoryShape: '体块咬合',
    categoryFunction: '中庭串联',
    architect: 'Henning Larsen',
    location: '丹麦哥本哈根',
    area: '8400㎡',
    year: '2023',
    massingStrategy: '标准 7.2m 木构柱网模块拼合，围绕中央采光中庭错动退台',
    circulationStrategy: '中庭大木梯兼作路演剧场，将上下层工作室自然织为一体',
    facadeStrategy: '碳化木百叶遮阳 + 屋顶光伏一体化设计，自然采光覆盖率超 85%',
    takeaways: '有低碳/创新诉求的办公与展教空间，可把“木构中庭大台阶”做成核心记忆点',
  },
];

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractOgImage(html: string, baseUrl: string): string {
  const patterns = [
    /<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:image["']/i,
    /<meta[^>]+name=["']twitter:image["'][^>]*content=["']([^"']+)["']/i,
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m?.[1]) {
      try {
        return new URL(m[1].trim(), baseUrl).href;
      } catch {
        /* 忽略非法 URL */
      }
    }
  }
  const imgs = absoluteImageList(html, baseUrl);
  return imgs[0]?.src ?? '';
}

function extractLinksFromSearchHtml(
  html: string,
  baseUrl: string,
  articlePattern: RegExp,
  limit = 6,
): { url: string; title: string; coverUrl: string; snippet: string }[] {
  const out: { url: string; title: string; coverUrl: string; snippet: string }[] = [];
  const seen = new Set<string>();
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) !== null && out.length < limit) {
    const rawHref = m[1]?.trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;
    let abs: string;
    try {
      abs = new URL(rawHref, baseUrl).href.split('#')[0]!;
    } catch {
      continue;
    }
    if (!articlePattern.test(abs) || seen.has(abs)) continue;
    const inner = m[2] ?? '';
    const title = stripTags(inner).slice(0, 140);
    if (title.length < 4) continue;
    const ctx = html.slice(Math.max(0, m.index - 450), Math.min(html.length, m.index + 650));
    const imgMatch = /<img[^>]+(?:data-src|src)=["']([^"']+)["']/i.exec(ctx);
    let coverUrl = '';
    if (imgMatch?.[1]) {
      try {
        coverUrl = new URL(imgMatch[1].trim(), baseUrl).href;
      } catch {
        coverUrl = '';
      }
    }
    seen.add(abs);
    out.push({ url: abs, title, coverUrl, snippet: '' });
  }
  return out;
}

function tokenizeQuery(keywordsZh: string[], keywordsEn: string[], stylePrompt: string): string[] {
  const raw = [...keywordsZh, ...keywordsEn, stylePrompt]
    .join(' ')
    .toLowerCase()
    .split(/[\s,，、；;+/|]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  return Array.from(new Set(raw));
}

function scoreCandidateText(
  haystack: string,
  tokens: string[],
): { score: number; matched: string[] } {
  const lower = haystack.toLowerCase();
  const matched: string[] = [];
  for (const tok of tokens) {
    if (lower.includes(tok)) matched.push(tok);
  }
  if (tokens.length === 0) return { score: 72, matched: [] };
  const ratio = matched.length / Math.min(tokens.length, 6);
  const score = Math.min(98, Math.round(54 + ratio * 44));
  return { score, matched: matched.slice(0, 4) };
}

function normalizeUrlKey(url: string): string {
  return url.trim().toLowerCase().replace(/\/+$/, '');
}

export interface DiscoverCasesInput {
  keywordsZh: string[];
  keywordsEn: string[];
  stylePrompt?: string;
  sources: DiscoverySourceId[];
  customUrls?: string[];
  existingUrls?: string[];
  existingTitles?: string[];
  timeoutMs: number;
  maxBytes: number;
}

/**
 * 执行多源案例检索与 AI/规则初筛：
 * - 返回临时候选池（不直接写库），附带各源状态与浏览器直达检索链接；
 * - 站点被反爬拦截或离线时自动平滑补足内置经典建筑原型库。
 */
export async function discoverCases(input: DiscoverCasesInput): Promise<DiscoverCasesResult> {
  const queryZh = input.keywordsZh.filter(Boolean).slice(0, 4).join(' ').trim() || '建筑 城市更新 复合空间';
  const queryEn = input.keywordsEn.filter(Boolean).slice(0, 4).join(' ').trim() || 'architecture adaptive reuse mixed use';
  const tokens = tokenizeQuery(input.keywordsZh, input.keywordsEn, input.stylePrompt ?? '');

  const existingUrlSet = new Set((input.existingUrls ?? []).map(normalizeUrlKey).filter(Boolean));
  const existingTitleSet = new Set(
    (input.existingTitles ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
  );

  const selectedSources: DiscoverySourceId[] =
    input.sources.length > 0 ? input.sources : ['archdaily-cn', 'gooood', 'builtin'];

  const candidates: CaseDiscoveryCandidate[] = [];
  const sourceStatuses: SourceCrawlStatus[] = [];
  const seenUrls = new Set<string>();

  const pushCandidate = (c: CaseDiscoveryCandidate) => {
    const key = normalizeUrlKey(c.url) || c.id;
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    candidates.push({
      ...c,
      alreadyAdopted:
        (Boolean(c.url) && existingUrlSet.has(normalizeUrlKey(c.url))) ||
        existingTitleSet.has(c.title.trim().toLowerCase()),
    });
  };

  // 1. 外部预设站点并发受控抓取（超时短、不拖慢整体体验）
  const remoteSources = selectedSources.filter(
    (id): id is Exclude<DiscoverySourceId, 'builtin' | 'custom'> => id in SOURCE_SPECS,
  );
  const perSourceTimeout = Math.min(input.timeoutMs, 8_000);

  await Promise.all(
    remoteSources.map(async (sourceId) => {
      const spec = SOURCE_SPECS[sourceId];
      const q = spec.lang === 'en' ? queryEn : queryZh;
      const searchUrl = spec.buildSearchUrl(q);
      const browserUrl = spec.buildBrowserUrl(q);
      try {
        const res = await safeFetch(searchUrl, {
          timeoutMs: perSourceTimeout,
          maxBytes: Math.min(input.maxBytes, 1_500_000),
          accept: 'text/html,application/xhtml+xml',
        });
        if (!res.ok) {
          sourceStatuses.push({
            sourceId,
            label: spec.label,
            status: res.status === 403 || res.status === 429 || res.status === 503 ? 'blocked' : 'error',
            count: 0,
            browserUrl,
            message:
              res.status === 403 || res.status === 429 || res.status === 503
                ? `站点触发反爬拦截（HTTP ${res.status}），可点右侧链接用浏览器打开后复制案例 URL`
                : `抓取返回 HTTP ${res.status}`,
          });
          return;
        }
        const links = extractLinksFromSearchHtml(res.text, res.url, spec.articleUrlPattern, 5);
        if (links.length === 0) {
          sourceStatuses.push({
            sourceId,
            label: spec.label,
            status: 'empty',
            count: 0,
            browserUrl,
            message: '搜索页为前端动态渲染或无匹配项，建议点浏览器链接查看并粘贴单篇网址',
          });
          return;
        }
        for (let i = 0; i < links.length; i += 1) {
          const item = links[i]!;
          const classified = heuristicClassify(item.snippet, item.title);
          const { score, matched } = scoreCandidateText(`${item.title} ${item.snippet}`, tokens);
          pushCandidate({
            id: `${sourceId}-${i}-${Date.now()}`,
            title: item.title,
            url: item.url,
            source: spec.label,
            sourceId,
            coverUrl: item.coverUrl,
            summary: item.snippet || `来自 ${spec.label} 的检索结果，采纳入库时可进一步抓取完整正文与配图。`,
            categoryShape: classified.shape || '待定',
            categoryFunction: classified.function || '待定',
            score,
            matchReason:
              matched.length > 0
                ? `命中关键词「${matched.join(' / ')}」`
                : `按「${q}」在 ${spec.label} 检出`,
            tags: matched,
          });
        }
        sourceStatuses.push({
          sourceId,
          label: spec.label,
          status: 'ok',
          count: links.length,
          browserUrl,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '网络请求失败';
        sourceStatuses.push({
          sourceId,
          label: spec.label,
          status: 'error',
          count: 0,
          browserUrl,
          message: `${msg}（可点浏览器链接直达）`,
        });
      }
    }),
  );

  // 2. 用户自定义站点 / 单篇文章 URL 列表
  const customUrls = (input.customUrls ?? []).map((u) => u.trim()).filter(Boolean).slice(0, 5);
  if (customUrls.length > 0) {
    let okCount = 0;
    const errors: string[] = [];
    await Promise.all(
      customUrls.map(async (rawUrl, idx) => {
        try {
          const res = await safeFetch(rawUrl, {
            timeoutMs: perSourceTimeout,
            maxBytes: Math.min(input.maxBytes, 2_000_000),
            accept: 'text/html,application/xhtml+xml',
          });
          if (!res.ok) {
            errors.push(`${hostOf(rawUrl) || rawUrl} HTTP ${res.status}`);
            return;
          }
          const html = res.text;
          const title = extractTitle(html) || rawUrl;
          const content = extractContent(html);
          const coverUrl = extractOgImage(html, res.url);
          if (looksLikeIndexPage({ html, content, title })) {
            const links = extractLinksFromSearchHtml(html, res.url, /^https?:\/\/.+/i, 4);
            for (let j = 0; j < links.length; j += 1) {
              const lk = links[j]!;
              const cls = heuristicClassify(lk.snippet, lk.title);
              const { score, matched } = scoreCandidateText(lk.title, tokens);
              pushCandidate({
                id: `custom-${idx}-${j}-${Date.now()}`,
                title: lk.title,
                url: lk.url,
                source: hostOf(lk.url) || '自定义站点',
                sourceId: 'custom',
                coverUrl: lk.coverUrl || coverUrl,
                summary: '从自定义页面提取的候选文章链接。',
                categoryShape: cls.shape || '待定',
                categoryFunction: cls.function || '待定',
                score,
                matchReason:
                  matched.length > 0 ? `命中关键词「${matched.join(' / ')}」` : '自定义站点提取',
                tags: matched,
              });
              okCount += 1;
            }
            return;
          }
          const cls = heuristicClassify(content, title);
          const { score, matched } = scoreCandidateText(`${title} ${content.slice(0, 800)}`, tokens);
          pushCandidate({
            id: `custom-${idx}-${Date.now()}`,
            title: title.slice(0, 200),
            url: res.url,
            source: hostOf(res.url) || '自定义网址',
            sourceId: 'custom',
            coverUrl,
            summary: content.slice(0, 260) || title,
            categoryShape: cls.shape || '待定',
            categoryFunction: cls.function || '待定',
            score: Math.max(score, 78),
            matchReason:
              matched.length > 0
                ? `用户指定网址，命中「${matched.join(' / ')}」`
                : '用户指定网址直抓提取主图与正文',
            tags: matched,
          });
          okCount += 1;
        } catch (err) {
          errors.push(err instanceof Error ? err.message : rawUrl);
        }
      }),
    );
    sourceStatuses.push({
      sourceId: 'custom',
      label: '自定义网址',
      status: okCount > 0 ? 'ok' : 'error',
      count: okCount,
      browserUrl: customUrls[0] ?? '',
      message: errors.length > 0 ? errors.slice(0, 2).join('；') : undefined,
    });
  }

  // 3. 内置经典建筑原型库（勾选了 builtin 或外部直连全部被拦/无结果时自动补足）
  const wantBuiltin = selectedSources.includes('builtin') || candidates.length === 0;
  const usedFallback = !selectedSources.includes('builtin') && candidates.length === 0;
  if (wantBuiltin) {
    const scoredBuiltin = BUILTIN_CASES.map((seed) => {
      const hay = `${seed.title} ${seed.summary} ${seed.tags.join(' ')} ${seed.keywords.join(' ')} ${seed.takeaways}`;
      const { score, matched } = scoreCandidateText(hay, tokens);
      return { seed, score, matched };
    })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    for (const { seed, score, matched } of scoredBuiltin) {
      pushCandidate({
        id: seed.id,
        title: seed.title,
        url: '',
        source: seed.source,
        sourceId: 'builtin',
        coverUrl: '',
        summary: seed.summary,
        categoryShape: seed.categoryShape,
        categoryFunction: seed.categoryFunction,
        score,
        matchReason:
          matched.length > 0
            ? `命中「${matched.join(' / ')}」· ${seed.takeaways}`
            : seed.takeaways,
        tags: seed.tags,
        architect: seed.architect,
        location: seed.location,
        area: seed.area,
        year: seed.year,
        massingStrategy: seed.massingStrategy,
        circulationStrategy: seed.circulationStrategy,
        facadeStrategy: seed.facadeStrategy,
        takeaways: seed.takeaways,
      });
    }
    sourceStatuses.push({
      sourceId: 'builtin',
      label: '内置建筑原型库（离线可用）',
      status: 'ok',
      count: scoredBuiltin.length,
      browserUrl: '',
      message: usedFallback
        ? '外部站点当前受限或无静态结果，已自动启用内置建筑原型库保底'
        : '按当前场地与任务书关键词完成匹配排序',
    });
  }

  candidates.sort((a, b) => b.score - a.score);

  return { candidates, sourceStatuses, usedFallback };
}
