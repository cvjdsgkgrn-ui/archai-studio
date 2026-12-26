// 案例阶段纯逻辑：承接阶段 1（场地）与阶段 2（任务书）提取双语检索关键词、
// 规范化案例结构化档案（external_meta）、解析封面图，以及将对比策略转译回下游待办表。
import { fileUrl } from '../../../lib/api.js';
import type { Case, Project } from '../../../lib/types.js';
import {
  FORMAT_BY_ID,
  normalizeBriefSpec,
  type BriefChecklistItem,
  type BriefSpec,
} from '../brief/brief-spec.js';

export interface BilingualKeyword {
  id: string;
  zh: string;
  en: string;
  source: 'site' | 'brief' | 'innovation' | 'custom';
  selected: boolean;
}

export interface CaseStructuredMeta {
  coverUrl: string;
  architect: string;
  location: string;
  area: string;
  year: string;
  massingStrategy: string;
  circulationStrategy: string;
  facadeStrategy: string;
  takeaways: string;
  matchReason: string;
}

export interface CaseStrategyRecord {
  id: string;
  caseId: number;
  caseTitle: string;
  strategy: string;
  dimension: 'massing' | 'circulation' | 'facade' | 'takeaway';
}

const FORMAT_EN_MAP: Record<string, string> = {
  culture: 'cultural architecture library theater',
  exhibition: 'exhibition art museum gallery',
  community: 'community civic center',
  retail: 'mixed-use retail bookstore cafe',
  office: 'creative coworking office studio',
  hospitality: 'boutique hotel homestay',
  renewal: 'urban renewal adaptive reuse',
  public: 'public plaza landscape pavilion',
};

const ZH_TO_EN_HINTS: readonly [RegExp, string][] = [
  [/老厂房|工业|烟囱|遗址/, 'industrial adaptive reuse'],
  [/保留|保护|修缮|历史/, 'heritage preservation renovation'],
  [/改造|更新|活化/, 'adaptive reuse renovation'],
  [/书店|阅读|图书馆/, 'bookstore library'],
  [/咖啡|茶室|餐饮/, 'cafe hospitality'],
  [/展厅|美术馆|博物馆|艺术/, 'exhibition art museum'],
  [/办公|工作室|文创|科创/, 'creative office studio'],
  [/民宿|酒店|客房|度假/, 'boutique hotel homestay'],
  [/社区|邻里|市民/, 'community center'],
  [/滨水|河岸|湖畔|江边/, 'waterfront architecture'],
  [/庭院|院落|中庭/, 'courtyard atrium'],
  [/退台|露台|屋顶花园/, 'terraced roof garden'],
  [/木构|木结构|低碳|绿色|光伏/, 'mass timber sustainable'],
  [/商业|街区|市集/, 'mixed-use commercial'],
];

export function translateZhKeywordToEn(zh: string): string {
  const clean = zh.trim();
  if (!clean) return '';
  if (/^[A-Za-z0-9\s-]+$/.test(clean)) return clean;
  for (const [re, en] of ZH_TO_EN_HINTS) {
    if (re.test(clean)) return en;
  }
  return 'contemporary architecture';
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function normalizeCaseMeta(raw: unknown): CaseStructuredMeta {
  const obj =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return {
    coverUrl: asString(obj.coverUrl),
    architect: asString(obj.architect),
    location: asString(obj.location),
    area: asString(obj.area),
    year: asString(obj.year),
    massingStrategy: asString(obj.massingStrategy),
    circulationStrategy: asString(obj.circulationStrategy),
    facadeStrategy: asString(obj.facadeStrategy),
    takeaways: asString(obj.takeaways),
    matchReason: asString(obj.matchReason),
  };
}

/** 解析案例卡片封面图地址：优先本地落盘缓存图，其次本地附件，其次受控远程代理。 */
export function resolveCaseCoverSrc(c: Case): string {
  if (c.cover_image_id) return fileUrl.image(c.cover_image_id);
  const meta = normalizeCaseMeta(c.external_meta);
  if (!meta.coverUrl) return '';
  if (meta.coverUrl.startsWith('/api/')) return meta.coverUrl;
  if (/^https?:\/\//i.test(meta.coverUrl)) return fileUrl.caseImageProxy(meta.coverUrl);
  return '';
}

/**
 * 承接阶段 1（场地保留物/改造物/环境）与阶段 2（任务书多业态/创新意向/定位），
 * 自动提取可编辑、可勾选的中英双语建筑专业检索关键词。
 */
export function extractCaseKeywords(project: Project | null | undefined): BilingualKeyword[] {
  const out: BilingualKeyword[] = [];
  const seen = new Set<string>();
  const push = (zh: string, en: string, source: BilingualKeyword['source']) => {
    const cleanZh = zh.trim();
    if (!cleanZh || seen.has(cleanZh)) return;
    seen.add(cleanZh);
    out.push({
      id: `${source}-${out.length + 1}`,
      zh: cleanZh,
      en: en.trim() || translateZhKeywordToEn(cleanZh),
      source,
      selected: out.length < 6,
    });
  };

  const siteData =
    project?.site_data && typeof project.site_data === 'object' ? project.site_data : {};

  // 1. 阶段 2：任务书多业态与创新意向
  if (siteData.briefSpec) {
    const spec = normalizeBriefSpec(siteData.briefSpec);
    for (const fmtId of spec.formats) {
      const def = FORMAT_BY_ID[fmtId];
      if (def) {
        push(def.label, FORMAT_EN_MAP[fmtId] ?? translateZhKeywordToEn(def.label), 'brief');
      }
    }
    if (spec.siteAdaptations.length > 0) {
      push('保留物改造更新', 'adaptive reuse heritage', 'site');
    }
    for (const custom of spec.customInnovations.slice(0, 2)) {
      push(custom, translateZhKeywordToEn(custom), 'innovation');
    }
  }

  // 2. 阶段 1：场地特征（保留物 / 可改造物 / 景观焦点）
  const features = Array.isArray(siteData.siteFeatures) ? siteData.siteFeatures : [];
  for (const raw of features) {
    if (!raw || typeof raw !== 'object') continue;
    const f = raw as Record<string, unknown>;
    const kind = asString(f.kind);
    const name = asString(f.name);
    if (kind === 'preserved') {
      push(name ? `保留${name}` : '历史构筑物保留', 'heritage preservation adaptive reuse', 'site');
    } else if (kind === 'renovatable') {
      push(name ? `${name}改造` : '旧建筑微更新', 'renovation adaptive reuse', 'site');
    } else if (kind === 'focal' || kind === 'viewpoint') {
      push('景观视线通廊', 'scenic view corridor', 'site');
    }
  }

  // 3. 退化从项目纯文本 brief 中抽核心词
  const briefText = `${project?.name ?? ''} ${project?.brief ?? ''}`;
  for (const [re, en] of ZH_TO_EN_HINTS) {
    const match = re.exec(briefText);
    if (match?.[0] && out.length < 8) {
      push(match[0], en, 'brief');
    }
  }

  if (out.length === 0) {
    push('城市更新', 'urban renewal adaptive reuse', 'brief');
    push('多业态复合空间', 'mixed-use cultural architecture', 'brief');
    push('中庭与退台', 'atrium terraced massing', 'innovation');
  }

  return out.slice(0, 10);
}

/**
 * 将对比选定的案例策略整理为：
 * 1) `caseStrategies`（供下游阶段 4–6 风格/分区/体块读取）；
 * 2) 去重追加到阶段 2 `briefSpec.checklist` 的待办项。
 */
export function buildCaseStrategySync(
  selectedCases: Case[],
  existingSiteData: Record<string, unknown>,
): {
  strategies: CaseStrategyRecord[];
  nextBriefSpec: BriefSpec;
  addedChecklistCount: number;
} {
  const strategies: CaseStrategyRecord[] = [];
  for (const c of selectedCases) {
    const meta = normalizeCaseMeta(c.external_meta);
    if (meta.takeaways) {
      strategies.push({
        id: `case-${c.id}-takeaway`,
        caseId: c.id,
        caseTitle: c.title,
        strategy: meta.takeaways,
        dimension: 'takeaway',
      });
    }
    if (meta.massingStrategy) {
      strategies.push({
        id: `case-${c.id}-massing`,
        caseId: c.id,
        caseTitle: c.title,
        strategy: meta.massingStrategy,
        dimension: 'massing',
      });
    }
    if (meta.circulationStrategy) {
      strategies.push({
        id: `case-${c.id}-circulation`,
        caseId: c.id,
        caseTitle: c.title,
        strategy: meta.circulationStrategy,
        dimension: 'circulation',
      });
    }
    if (meta.facadeStrategy) {
      strategies.push({
        id: `case-${c.id}-facade`,
        caseId: c.id,
        caseTitle: c.title,
        strategy: meta.facadeStrategy,
        dimension: 'facade',
      });
    }
    if (!meta.takeaways && !meta.massingStrategy && (c.category_shape || c.category_function)) {
      strategies.push({
        id: `case-${c.id}-proto`,
        caseId: c.id,
        caseTitle: c.title,
        strategy: `参考「${c.title}」的外形（${c.category_shape || '待定'}）与功能组织（${c.category_function || '待定'}）`,
        dimension: 'takeaway',
      });
    }
  }

  const currentSpec = normalizeBriefSpec(existingSiteData.briefSpec);
  const existingTitles = new Set(currentSpec.checklist.map((i) => i.title.trim()));
  const appended: BriefChecklistItem[] = [];
  for (const s of strategies) {
    const title = `【案例借鉴 · ${s.caseTitle}】${s.strategy}`.slice(0, 120);
    if (existingTitles.has(title)) continue;
    existingTitles.add(title);
    appended.push({
      id: `chk-${s.id}`,
      title,
      stage: s.dimension === 'massing' ? 'massing' : s.dimension === 'circulation' ? 'zoning' : 'cases',
      category: 'innovation',
      done: false,
    });
  }

  return {
    strategies,
    nextBriefSpec: {
      ...currentSpec,
      checklist: [...currentSpec.checklist, ...appended],
    },
    addedChecklistCount: appended.length,
  };
}
