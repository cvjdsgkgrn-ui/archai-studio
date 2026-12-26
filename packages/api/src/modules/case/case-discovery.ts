// 多源案例检索与初筛：支持主流建筑站点 JSON API / HTML / RSS 混合受控抓取、
// 本机浏览器检索链接拼接、自定义 URL 抓取，以及离线/反爬兜底的内置经典建筑原型库。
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
  buildJsonApiUrl?: (query: string) => string;
  rssFeedUrl?: string;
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
    rssFeedUrl: buildHttpsUrl('www.archdaily.cn', '/cn/rss'),
    articleUrlPattern: /^https?:\/\/(?:www\.)?archdaily\.cn\/(?:cn|zh)\/\d+\//i,
  },
  'archdaily-en': {
    id: 'archdaily-en',
    label: 'ArchDaily 国际',
    lang: 'en',
    buildSearchUrl: (q) => buildHttpsUrl('www.archdaily.com', `/search/projects?q=${encodeURIComponent(q)}`),
    buildBrowserUrl: (q) => buildHttpsUrl('www.archdaily.com', `/search/projects?q=${encodeURIComponent(q)}`),
    buildJsonApiUrl: (q) =>
      buildHttpsUrl('www.archdaily.com', `/search/api/v1/us/projects?q=${encodeURIComponent(q)}`),
    rssFeedUrl: buildHttpsUrl('www.archdaily.com', '/rss'),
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
    rssFeedUrl: buildHttpsUrl('www.dezeen.com', '/architecture/feed/'),
    articleUrlPattern: /^https?:\/\/(?:www\.)?dezeen\.com\/\d{4}\/\d{2}\/\d{2}\//i,
  },
  architizer: {
    id: 'architizer',
    label: 'Architizer',
    lang: 'en',
    buildSearchUrl: (q) => buildHttpsUrl('architizer.com', `/projects/q/q:${encodeURIComponent(q)}/`),
    buildBrowserUrl: (q) => buildHttpsUrl('architizer.com', `/projects/q/q:${encodeURIComponent(q)}/`),
    rssFeedUrl: buildHttpsUrl('architizer.com', '/blog/feed/'),
    articleUrlPattern: /^https?:\/\/(?:www\.)?architizer\.com\/(?:projects|blog)\/[a-z0-9/-]+/i,
  },
};

/** 为内置原型库生成建筑制图风格 SVG 示意图封面，避免卡片顶部留白。 */
function buildPrototypeCoverSvg(label: string, accent: string, diagram: string): string {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220">`,
    `<rect width="400" height="220" fill="#1E222A"/>`,
    `<g stroke="#343B48" stroke-width="0.6" opacity="0.55">`,
    `<path d="M0 55H400M0 110H400M0 165H400M80 0V220M160 0V220M240 0V220M320 0V220"/>`,
    `</g>`,
    `<line x1="28" y1="176" x2="372" y2="176" stroke="#6B7280" stroke-width="1.2"/>`,
    diagram,
    `<rect x="24" y="20" width="98" height="22" rx="4" fill="${accent}" fill-opacity="0.18" stroke="${accent}" stroke-width="0.9"/>`,
    `<text x="73" y="34" fill="#F3EFE8" font-family="sans-serif" font-size="10.5" font-weight="600" text-anchor="middle">${label}</text>`,
    `</svg>`,
  ].join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface BuiltinCaseSeed {
  id: string;
  title: string;
  source: string;
  coverUrl: string;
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
    coverUrl: buildPrototypeCoverSvg(
      '拱体遗址更新',
      '#C86D4A',
      `<path d="M65 176V118a42 42 0 0 1 84 0v58M158 176V104a48 48 0 0 1 96 0v72M262 176V124a36 36 0 0 1 72 0v52" fill="#C86D4A" fill-opacity="0.16" stroke="#EAE4DA" stroke-width="2"/>`,
    ),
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
    coverUrl: buildPrototypeCoverSvg(
      '工业筒体复合',
      '#5B8BA0',
      `<path d="M40 176 92 148h216l52 28Z" fill="#5B8BA0" fill-opacity="0.18" stroke="#9CC4D6" stroke-width="1.6"/><rect x="92" y="96" width="54" height="52" rx="4" fill="#EAE4DA" fill-opacity="0.14" stroke="#EAE4DA" stroke-width="2"/><rect x="173" y="84" width="54" height="64" rx="4" fill="#EAE4DA" fill-opacity="0.14" stroke="#EAE4DA" stroke-width="2"/><rect x="254" y="102" width="54" height="46" rx="4" fill="#EAE4DA" fill-opacity="0.14" stroke="#EAE4DA" stroke-width="2"/>`,
    ),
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
    coverUrl: buildPrototypeCoverSvg(
      '阶梯观景阅读',
      '#7C9885',
      `<polygon points="78,176 78,86 322,68 322,176" fill="#EAE4DA" fill-opacity="0.14" stroke="#EAE4DA" stroke-width="2"/><path d="M110 176v-20h42v-20h42v-20h42v-18h54v78" fill="none" stroke="#7C9885" stroke-width="1.8"/>`,
    ),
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
    coverUrl: buildPrototypeCoverSvg(
      '坡地院落木构',
      '#C49A6C',
      `<path d="M58 176v-46l56-28 56 28v46M168 176v-60l68-32 68 32v60M286 176v-38l38-18 38 18v38" fill="#C49A6C" fill-opacity="0.15" stroke="#EAE4DA" stroke-width="1.9"/>`,
    ),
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
    coverUrl: buildPrototypeCoverSvg(
      '连廊复合街区',
      '#D4845E',
      `<rect x="54" y="96" width="80" height="80" fill="#EAE4DA" fill-opacity="0.14" stroke="#EAE4DA" stroke-width="2"/><rect x="160" y="88" width="80" height="88" fill="#EAE4DA" fill-opacity="0.14" stroke="#EAE4DA" stroke-width="2"/><rect x="266" y="96" width="80" height="80" fill="#EAE4DA" fill-opacity="0.14" stroke="#EAE4DA" stroke-width="2"/><rect x="134" y="114" width="26" height="22" fill="#D4845E" fill-opacity="0.4" stroke="#D4845E" stroke-width="1.5"/><rect x="240" y="114" width="26" height="22" fill="#D4845E" fill-opacity="0.4" stroke="#D4845E" stroke-width="1.5"/>`,
    ),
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
    coverUrl: buildPrototypeCoverSvg(
      '历史园区更新',
      '#8E9AAF',
      `<rect x="64" y="110" width="84" height="66" fill="#C86D4A" fill-opacity="0.18" stroke="#EAE4DA" stroke-width="1.9"/><rect x="174" y="154" width="66" height="22" fill="#5B8BA0" fill-opacity="0.3" stroke="#9CC4D6" stroke-width="1.5"/><rect x="256" y="72" width="82" height="104" fill="#EAE4DA" fill-opacity="0.12" stroke="#EAE4DA" stroke-width="1.9"/><path d="M272 94h50M272 116h50M272 138h50" stroke="#8E9AAF" stroke-width="1.2"/>`,
    ),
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
    coverUrl: buildPrototypeCoverSvg(
      '层层退台客厅',
      '#6BA368',
      `<path d="M62 176v-36h276v36M94 140v-32h212v32M134 108v-30h132v30" fill="#6BA368" fill-opacity="0.15" stroke="#EAE4DA" stroke-width="1.9"/><path d="M88 176v-20M148 176v-20M252 176v-20M312 176v-20" stroke="#6BA368" stroke-width="2"/>`,
    ),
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
    coverUrl: buildPrototypeCoverSvg(
      '木构中庭采光',
      '#D19C5C',
      `<rect x="74" y="80" width="252" height="96" fill="#D19C5C" fill-opacity="0.13" stroke="#EAE4DA" stroke-width="2"/><path d="M137 80v96M200 80v96M263 80v96M74 128h252" stroke="#D19C5C" stroke-width="1.3" opacity="0.85"/><polygon points="150,80 200,56 250,80" fill="#D19C5C" fill-opacity="0.28" stroke="#EAE4DA" stroke-width="1.6"/>`,
    ),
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
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanTrackingParams(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of ['ad_source', 'ad_medium', 'utm_source', 'utm_medium', 'utm_campaign']) {
      parsed.searchParams.delete(key);
    }
    return parsed.href;
  } catch {
    return rawUrl;
  }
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

interface ExtractedLinkItem {
  url: string;
  title: string;
  coverUrl: string;
  snippet: string;
  architect?: string;
  location?: string;
  tags?: string[];
}

/**
 * 优先解析 `<article>` 卡片（如谷德 Nuxt SSR 搜索页，天然跳过顶部广告位并准确提取封面图），
 * 若无 `<article>` 匹配再退回通用 `<a>` 链接提取。
 */
function extractLinksFromSearchHtml(
  html: string,
  baseUrl: string,
  articlePattern: RegExp,
  limit = 6,
): ExtractedLinkItem[] {
  const out: ExtractedLinkItem[] = [];
  const seen = new Set<string>();

  const articleRe = /<article\b[^>]*>([\s\S]*?)<\/article>/gi;
  let art: RegExpExecArray | null;
  while ((art = articleRe.exec(html)) !== null && out.length < limit) {
    const block = art[1] ?? '';
    const hrefRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
    let abs = '';
    let ariaTitle = '';
    let hm: RegExpExecArray | null;
    while ((hm = hrefRe.exec(block)) !== null) {
      const rawHref = hm[1]?.trim();
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;
      let candidateUrl: string;
      try {
        candidateUrl = new URL(rawHref, baseUrl).href.split('#')[0]!;
      } catch {
        continue;
      }
      if (!articlePattern.test(candidateUrl)) continue;
      abs = candidateUrl;
      const ariaM = /(?:aria-label|title)=["']([^"']+)["']/i.exec(hm[0]);
      if (ariaM?.[1]) ariaTitle = stripTags(ariaM[1]);
      break;
    }
    if (!abs || seen.has(abs)) continue;

    // 提取标题：优先 aria-label，再查 h2/h3 或带 title 类名的节点
    let title = ariaTitle;
    if (title.length < 4) {
      const headingM = /<(?:h2|h3|div)[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/(?:h2|h3|div)>/i.exec(block);
      if (headingM?.[1]) title = stripTags(headingM[1]);
    }
    if (title.length < 4) {
      const anyAnchorM = /<a\b[^>]*href=["'][^"']+["'][^>]*>([\s\S]*?)<\/a>/i.exec(block);
      if (anyAnchorM?.[1]) title = stripTags(anyAnchorM[1]);
    }
    title = title.slice(0, 140);
    if (title.length < 4) continue;

    // 提取封面图（优先 data-src / src）
    let coverUrl = '';
    const imgM = /<img\b[^>]+(?:data-src|src)=["']([^"']+)["']/i.exec(block);
    if (imgM?.[1]) {
      try {
        coverUrl = new URL(imgM[1].trim(), baseUrl).href;
      } catch {
        coverUrl = '';
      }
    }
    seen.add(abs);
    out.push({ url: abs, title, coverUrl, snippet: '' });
  }

  if (out.length > 0) return out;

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
    const ctx = html.slice(Math.max(0, m.index - 650), Math.min(html.length, m.index + 650));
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

/** 解析 ArchDaily 官方公开搜索 JSON API 结果。 */
interface ArchDailyApiRecord {
  title?: string;
  url?: string;
  meta_description?: string;
  featured_images?: {
    url_medium?: string;
    url_large?: string;
    url_small?: string;
    url_thumb?: string;
  };
  offices?: { name?: string }[];
  location?: { city?: string; country?: string } | string;
  categories?: { name?: string }[];
}

function parseArchDailyJsonApi(rawJson: string, limit = 6): ExtractedLinkItem[] {
  let parsed: { results?: ArchDailyApiRecord[] };
  try {
    parsed = JSON.parse(rawJson) as { results?: ArchDailyApiRecord[] };
  } catch {
    return [];
  }
  const results = Array.isArray(parsed.results) ? parsed.results : [];
  const out: ExtractedLinkItem[] = [];
  for (const r of results) {
    if (out.length >= limit) break;
    const title = (r.title ?? '').trim();
    const url = r.url ? cleanTrackingParams(r.url.trim()) : '';
    if (!title || !url) continue;
    const coverUrl =
      r.featured_images?.url_medium ||
      r.featured_images?.url_large ||
      r.featured_images?.url_small ||
      r.featured_images?.url_thumb ||
      '';
    const architect = Array.isArray(r.offices)
      ? r.offices
          .map((o) => o?.name?.trim())
          .filter(Boolean)
          .slice(0, 2)
          .join(' / ')
      : undefined;
    const location =
      typeof r.location === 'string'
        ? r.location.trim()
        : [r.location?.city, r.location?.country].filter(Boolean).join(', ') || undefined;
    const tags = Array.isArray(r.categories)
      ? r.categories
          .map((c) => c?.name?.trim())
          .filter((v): v is string => Boolean(v))
          .slice(0, 4)
      : [];
    out.push({
      url,
      title: title.slice(0, 140),
      coverUrl,
      snippet: (r.meta_description ?? '').trim().slice(0, 220),
      architect: architect || undefined,
      location,
      tags,
    });
  }
  return out;
}

/** 解析标准 RSS 2.0 XML，提取标题、链接、主图与摘要，再按关键词相关性排序。 */
function parseRssItems(xml: string, baseUrl: string, maxParse = 25): ExtractedLinkItem[] {
  const out: ExtractedLinkItem[] = [];
  const seen = new Set<string>();
  const itemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null && out.length < maxParse) {
    const block = m[1] ?? '';
    const titleM = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(block);
    const linkM = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(block);
    const descM = /<description\b[^>]*>([\s\S]*?)<\/description>/i.exec(block);
    const contentM = /<content:encoded\b[^>]*>([\s\S]*?)<\/content:encoded>/i.exec(block);

    const title = stripTags(titleM?.[1] ?? '').slice(0, 140);
    const rawLink = stripTags(linkM?.[1] ?? '');
    if (!title || !rawLink) continue;
    let url: string;
    try {
      url = cleanTrackingParams(new URL(rawLink, baseUrl).href);
    } catch {
      continue;
    }
    if (seen.has(url)) continue;

    // 依次从 media:content / enclosure / description / content:encoded 提取封面图
    let coverUrl = '';
    const mediaM =
      /<(?:media:content|media:thumbnail|enclosure)\b[^>]+url=["']([^"']+\.(?:jpg|jpeg|png|webp|avif)[^"']*)["']/i.exec(
        block,
      );
    if (mediaM?.[1]) {
      coverUrl = mediaM[1].trim();
    } else {
      const richHtml = `${descM?.[1] ?? ''} ${contentM?.[1] ?? ''}`
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"');
      const imgM = /<img\b[^>]+src=["']([^"']+)["']/i.exec(richHtml);
      if (imgM?.[1]) {
        try {
          coverUrl = new URL(imgM[1].trim(), baseUrl).href;
        } catch {
          coverUrl = '';
        }
      }
    }

    const tags: string[] = [];
    const catRe = /<category\b[^>]*>([\s\S]*?)<\/category>/gi;
    let cm: RegExpExecArray | null;
    while ((cm = catRe.exec(block)) !== null && tags.length < 4) {
      const cat = stripTags(cm[1] ?? '');
      if (cat) tags.push(cat);
    }

    const snippet = stripTags(descM?.[1] ?? contentM?.[1] ?? '').slice(0, 220);
    seen.add(url);
    out.push({ url, title, coverUrl, snippet, tags });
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
 * - 优先使用各站点最稳定的公开接口（JSON 搜索 API -> 静态 HTML -> 公开 RSS 订阅源）；
 * - 站点受限或离线时自动平滑补足内置经典建筑原型库。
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

  // 1. 外部预设站点并发受控抓取（JSON API -> HTML -> RSS 降级通道）
  const remoteSources = selectedSources.filter(
    (id): id is Exclude<DiscoverySourceId, 'builtin' | 'custom'> => id in SOURCE_SPECS,
  );
  const perSourceTimeout = Math.min(input.timeoutMs, 8_000);
  const perSourceMaxBytes = Math.min(Math.max(input.maxBytes, 2_000_000), 2_500_000);

  await Promise.all(
    remoteSources.map(async (sourceId) => {
      const spec = SOURCE_SPECS[sourceId];
      const q = spec.lang === 'en' ? queryEn : queryZh;
      const searchUrl = spec.buildSearchUrl(q);
      const browserUrl = spec.buildBrowserUrl(q);

      const commitItems = (items: ExtractedLinkItem[], viaLabel: string) => {
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i]!;
          const classified = heuristicClassify(item.snippet, item.title);
          const { score, matched } = scoreCandidateText(
            `${item.title} ${item.snippet} ${(item.tags ?? []).join(' ')}`,
            tokens,
          );
          pushCandidate({
            id: `${sourceId}-${i}-${Date.now()}`,
            title: item.title,
            url: item.url,
            source: spec.label,
            sourceId,
            coverUrl: item.coverUrl,
            summary:
              item.snippet ||
              `来自 ${spec.label}（${viaLabel}）的候选案例，采纳入库时可进一步抓取完整正文与配图。`,
            categoryShape: classified.shape || '待定',
            categoryFunction: classified.function || '待定',
            score,
            matchReason:
              matched.length > 0
                ? `命中关键词「${matched.join(' / ')}」`
                : `通过 ${spec.label}（${viaLabel}）检出`,
            tags: Array.from(new Set([...(item.tags ?? []), ...matched])).slice(0, 5),
            architect: item.architect,
            location: item.location,
          });
        }
        sourceStatuses.push({
          sourceId,
          label: spec.label,
          status: 'ok',
          count: items.length,
          browserUrl,
          message: viaLabel !== '搜索直连' ? `已通过${viaLabel}获取最新案例并按关键词排序` : undefined,
        });
      };

      try {
        // 通道 A：站点公开 JSON 搜索接口（如 ArchDaily 国际版）
        if (spec.buildJsonApiUrl) {
          try {
            const apiRes = await safeFetch(spec.buildJsonApiUrl(q), {
              timeoutMs: perSourceTimeout,
              maxBytes: perSourceMaxBytes,
              accept: 'application/json',
            });
            if (apiRes.ok) {
              const apiItems = parseArchDailyJsonApi(apiRes.text, 5);
              if (apiItems.length > 0) {
                commitItems(apiItems, '搜索接口');
                return;
              }
            }
          } catch {
            /* 失败时自动回退到 HTML / RSS 通道 */
          }
        }

        // 通道 B：搜索页 HTML 静态直连（如谷德 Nuxt SSR）
        let htmlBlockedStatus = 0;
        try {
          const res = await safeFetch(searchUrl, {
            timeoutMs: perSourceTimeout,
            maxBytes: perSourceMaxBytes,
            accept: 'text/html,application/xhtml+xml',
          });
          if (res.ok) {
            const links = extractLinksFromSearchHtml(res.text, res.url, spec.articleUrlPattern, 5);
            if (links.length > 0) {
              commitItems(links, '搜索直连');
              return;
            }
          } else if (res.status === 403 || res.status === 429 || res.status === 503) {
            htmlBlockedStatus = res.status;
          }
        } catch {
          /* 若存在 RSS 订阅源则继续尝试 RSS 通道 */
        }

        // 通道 C：公开 RSS 订阅源兜底（绕过前端 SPA 渲染与搜索页反爬）
        if (spec.rssFeedUrl) {
          try {
            const rssRes = await safeFetch(spec.rssFeedUrl, {
              timeoutMs: perSourceTimeout,
              maxBytes: perSourceMaxBytes,
              accept: 'application/rss+xml,application/xml,text/xml',
            });
            if (rssRes.ok) {
              const rssItems = parseRssItems(rssRes.text, rssRes.url, 25);
              if (rssItems.length > 0) {
                const ranked = rssItems
                  .map((item) => ({
                    item,
                    s: scoreCandidateText(
                      `${item.title} ${item.snippet} ${(item.tags ?? []).join(' ')}`,
                      tokens,
                    ).score,
                  }))
                  .sort((a, b) => b.s - a.s)
                  .slice(0, 5)
                  .map((r) => r.item);
                commitItems(ranked, '公开 RSS 源');
                return;
              }
            }
          } catch {
            /* RSS 通道也失败，汇报原始受限原因 */
          }
        }

        if (htmlBlockedStatus > 0) {
          sourceStatuses.push({
            sourceId,
            label: spec.label,
            status: 'blocked',
            count: 0,
            browserUrl,
            message: `站点触发反爬拦截（HTTP ${htmlBlockedStatus}），可点右侧链接用浏览器打开后复制案例 URL`,
          });
        } else {
          sourceStatuses.push({
            sourceId,
            label: spec.label,
            status: 'empty',
            count: 0,
            browserUrl,
            message: '搜索页为前端动态渲染或无匹配项，建议点浏览器链接查看并粘贴单篇网址',
          });
        }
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
            maxBytes: perSourceMaxBytes,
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
        coverUrl: seed.coverUrl,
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
