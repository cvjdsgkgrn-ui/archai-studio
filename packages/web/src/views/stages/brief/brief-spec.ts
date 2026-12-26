import type {
  SiteContextBuilding,
  SiteEnvironment,
  SiteFeature,
  SiteLocation,
} from '@archai/core';
import { formatCompassDirection } from '../site/site-analysis.js';

export type BriefFormatId =
  | 'culture'
  | 'exhibition'
  | 'community'
  | 'retail'
  | 'office'
  | 'hospitality'
  | 'renewal'
  | 'public';

export type BriefZoneKind = 'volume' | 'support' | 'plaza' | 'landscape' | 'circulation';

export type SiteAdaptationStrategy =
  | 'preserve_landmark'
  | 'adaptive_reuse'
  | 'facade_keep'
  | 'courtyard_anchor'
  | 'partial_demo';

export interface BriefRoomItem {
  id: string;
  name: string;
  format: BriefFormatId;
  kind: BriefZoneKind;
  count: number;
  unitArea: number;
  floors: number;
  note: string;
  linkedFeatureId?: string;
}

export interface BriefSiteAdaptation {
  featureId: string;
  featureLabel: string;
  featureKind: 'preserved' | 'renovatable';
  strategy: SiteAdaptationStrategy;
  targetFormat: BriefFormatId;
  note: string;
}

export interface BriefConstraints {
  targetGfa: number | null;
  maxFar: number | null;
  maxCoverage: number | null;
  maxHeight: number | null;
  basementFloors: number | null;
}

export type BriefChecklistStage = 'brief' | 'cases' | 'zoning' | 'massing' | 'deepen';

export type BriefChecklistCategory =
  | 'supplement'
  | 'innovation'
  | 'site'
  | 'warning'
  | 'custom';

export interface BriefChecklistItem {
  id: string;
  title: string;
  done: boolean;
  stage: BriefChecklistStage;
  category: BriefChecklistCategory;
  sourceKey?: string;
}

export interface BriefInnovationOption {
  id: string;
  label: string;
  desc: string;
  defaultStage: BriefChecklistStage;
}

export const BRIEF_CHECKLIST_STAGE_LABELS: Record<BriefChecklistStage, string> = {
  brief: '任务书确认',
  cases: '案例参考',
  zoning: '功能分区',
  massing: '体块造型',
  deepen: '立面/深化',
};

export const BRIEF_CHECKLIST_CATEGORY_LABELS: Record<BriefChecklistCategory, string> = {
  supplement: '待补充',
  innovation: '创新效果',
  site: '场地承接',
  warning: '指标预警',
  custom: '自定义',
};

export const BRIEF_INNOVATION_OPTIONS: readonly BriefInnovationOption[] = [
  {
    id: 'sky_walk',
    label: '空中连廊 / 立体漫游',
    desc: '二层以上连廊串联多栋或新旧体量，形成多维观景路径',
    defaultStage: 'massing',
  },
  {
    id: 'roof_garden',
    label: '屋顶花园 / 退台社交',
    desc: '利用层层退台或屋面营造可上人观景露台与室外活动区',
    defaultStage: 'massing',
  },
  {
    id: 'old_new_dialogue',
    label: '新旧并置 / 工业桁架露明',
    desc: '保留原有红砖、混凝土或钢桁架肌理，与轻盈新置体量形成对话',
    defaultStage: 'deepen',
  },
  {
    id: 'flexible_atrium',
    label: '弹性共享中庭 / 可开合界面',
    desc: '首层与中庭采用折叠门或可变隔断，兼顾平日开放与活动策展',
    defaultStage: 'zoning',
  },
  {
    id: 'daylight_courtyard',
    label: '采光天井 / 被动式穿堂风',
    desc: '结合场地主导风向与日照角度设置内院或高侧窗，改善微气候',
    defaultStage: 'zoning',
  },
  {
    id: 'sponge_plaza',
    label: '雨水花园 / 海绵下沉庭院',
    desc: '结合自然排水坡向打造生态滞水景观与微地形下沉广场',
    defaultStage: 'zoning',
  },
  {
    id: 'low_carbon_prefab',
    label: '在地材料 / 低碳装配式',
    desc: '优先采用再生砖、木构或光伏一体化屋面，兼顾工期与可持续性',
    defaultStage: 'deepen',
  },
  {
    id: 'night_plaza',
    label: '夜间泛光 / 24h 社区微广场',
    desc: '沿街界面预留外摆与夜间灯光层次，延长片区全天候活力',
    defaultStage: 'deepen',
  },
  {
    id: 'universal_access',
    label: '全龄无障碍 / 亲子宠物友好',
    desc: '平缓坡道、母婴室、慢行友好界面覆盖老人儿童与社区居民',
    defaultStage: 'zoning',
  },
  {
    id: 'modular_partitions',
    label: '模数化弹性隔断（平赛转换）',
    desc: '大跨柱网配合活动隔墙，随时在办公、市集、展演之间切换',
    defaultStage: 'massing',
  },
];

const INNOVATION_BY_ID: Record<string, BriefInnovationOption> = Object.fromEntries(
  BRIEF_INNOVATION_OPTIONS.map((o) => [o.id, o]),
);

export interface BriefSpec {
  intentSummary: string;
  formats: BriefFormatId[];
  rooms: BriefRoomItem[];
  siteAdaptations: BriefSiteAdaptation[];
  constraints: BriefConstraints;
  /** 细节描述（空间氛围、声学采光、材料构造、流线无障碍、造价分期等）。 */
  detailNotes: string;
  /** 需要进一步补充确认的事项列表。 */
  supplements: string[];
  /** 已选中的「自己想要的效果 / 创新可选项」ID。 */
  desiredEffects: string[];
  /** 用户自定义添加的创新想法/想要的效果。 */
  customInnovations: string[];
  /** 逐条可打钩的待办清单（贯穿后续阶段逐一落实）。 */
  checklist: BriefChecklistItem[];
}

export interface BriefFormatMeta {
  id: BriefFormatId;
  label: string;
  short: string;
  color: string;
  keywords: readonly string[];
}

export const BRIEF_FORMATS: readonly BriefFormatMeta[] = [
  {
    id: 'culture',
    label: '文化演艺',
    short: '演艺',
    color: '#2563eb',
    keywords: ['剧场', '剧院', '演出', '舞台', '排练', '黑匣子', '音乐厅', '文化中心'],
  },
  {
    id: 'exhibition',
    label: '展示艺术',
    short: '展示',
    color: '#7c3aed',
    keywords: ['美术馆', '博物馆', '展厅', '展览', '画廊', '陈列', '艺术中心'],
  },
  {
    id: 'community',
    label: '社区教育',
    short: '社区',
    color: '#0d9488',
    keywords: ['图书馆', '阅览', '书房', '社区', '教室', '培训', '亲子', '报告厅', '自习'],
  },
  {
    id: 'retail',
    label: '商业餐饮',
    short: '商业',
    color: '#d97706',
    keywords: ['商业', '商铺', '零售', '市集', '书店', '咖啡', '餐饮', '餐厅', '茶室', '轻食'],
  },
  {
    id: 'office',
    label: '文创办公',
    short: '办公',
    color: '#4f46e5',
    keywords: ['办公', '工作室', '研发', '创客', '众创', '会议室', '共享办公', '文创'],
  },
  {
    id: 'hospitality',
    label: '酒店民宿',
    short: '住宿',
    color: '#db2777',
    keywords: ['酒店', '民宿', '客房', '套房', '住宿', '度假', '公寓'],
  },
  {
    id: 'renewal',
    label: '城市更新',
    short: '更新',
    color: '#b45309',
    keywords: ['城市更新', '旧改', '改造', '老厂房', '工业遗产', '历史街区', '微更新', '活化', '保留'],
  },
  {
    id: 'public',
    label: '公共配套',
    short: '公共',
    color: '#64748b',
    keywords: ['门厅', '广场', '绿地', '庭院', '停车', '后勤', '设备', '中庭', '通道'],
  },
];

export const FORMAT_BY_ID: Record<BriefFormatId, BriefFormatMeta> = Object.fromEntries(
  BRIEF_FORMATS.map((f) => [f.id, f]),
) as Record<BriefFormatId, BriefFormatMeta>;

export const SITE_ADAPTATION_LABELS: Record<SiteAdaptationStrategy, string> = {
  preserve_landmark: '原貌保护 · 视觉地标',
  adaptive_reuse: '保留壳体 · 内部植入新业态',
  facade_keep: '保留界面 · 局部加建/置换',
  courtyard_anchor: '围合庭院 · 公共活力核心',
  partial_demo: '局部拆除 · 疏通流线与视线',
};

export const ZONE_KIND_LABELS: Record<BriefZoneKind, string> = {
  volume: '主体建筑',
  support: '辅助配套',
  plaza: '广场集散',
  landscape: '绿地庭院',
  circulation: '交通后勤',
};

export interface BriefTemplate {
  id: string;
  name: string;
  format: BriefFormatId;
  tag: string;
  summary: string;
  constraints?: Partial<BriefConstraints>;
  rooms: Omit<BriefRoomItem, 'id'>[];
}

export const BRIEF_TEMPLATES: readonly BriefTemplate[] = [
  {
    id: 'theater',
    name: '街角小剧场 / 文化中心',
    format: 'culture',
    tag: '文化演艺',
    summary: '面向社区与城市的复合演艺文化空间，兼顾日常公共开放与专业观演。',
    constraints: { maxFar: 1.5, maxCoverage: 45, maxHeight: 18 },
    rooms: [
      { name: '主观众厅', format: 'culture', kind: 'volume', count: 1, unitArea: 520, floors: 2, note: '约 300 座，声学独立' },
      { name: '主舞台与侧台', format: 'culture', kind: 'volume', count: 1, unitArea: 320, floors: 2, note: '净高 ≥ 9m，衔接后台' },
      { name: '排练厅', format: 'culture', kind: 'volume', count: 2, unitArea: 120, floors: 1, note: '可兼作黑匣子小演出' },
      { name: '公共门厅', format: 'public', kind: 'support', count: 1, unitArea: 240, floors: 1, note: '临街主入口，兼具展览售票' },
      { name: '演员后台与化妆', format: 'culture', kind: 'support', count: 1, unitArea: 160, floors: 1, note: '独立后勤出入口' },
      { name: '入口前场广场', format: 'public', kind: 'plaza', count: 1, unitArea: 260, floors: 0, note: '人流集散与室外活动' },
    ],
  },
  {
    id: 'renewal',
    name: '城市更新 / 老厂房活化',
    format: 'renewal',
    tag: '城市更新',
    summary: '保留既有工业/历史风貌骨架，通过植入文化展示、创客工坊与轻商业实现片区微更新。',
    constraints: { maxFar: 1.4, maxCoverage: 50, maxHeight: 20 },
    rooms: [
      { name: '旧建活化主展厅', format: 'renewal', kind: 'volume', count: 1, unitArea: 480, floors: 1, note: '保留既有桁架/砖墙，大空间展示与活动' },
      { name: '文创工坊 / 工作室', format: 'office', kind: 'volume', count: 4, unitArea: 95, floors: 2, note: '面向在地设计师与手作团队' },
      { name: '主题咖啡与书店', format: 'retail', kind: 'support', count: 1, unitArea: 220, floors: 1, note: '首层沿街打开，激活全天候人气' },
      { name: '社区记忆客厅', format: 'community', kind: 'support', count: 1, unitArea: 180, floors: 1, note: '承接场地历史档案与居民议事' },
      { name: '记忆庭院 / 市集广场', format: 'renewal', kind: 'plaza', count: 1, unitArea: 320, floors: 0, note: '围绕保留物组织室外市集与休憩' },
    ],
  },
  {
    id: 'museum',
    name: '美术馆 / 艺术展厅',
    format: 'exhibition',
    tag: '展示艺术',
    summary: '以自然采光与清晰观展流线为核心的当代艺术展示建筑。',
    constraints: { maxFar: 1.2, maxCoverage: 40, maxHeight: 16 },
    rooms: [
      { name: '常设主展厅', format: 'exhibition', kind: 'volume', count: 2, unitArea: 320, floors: 1, note: '净高 5.5m，无柱大跨度' },
      { name: '临展厅', format: 'exhibition', kind: 'volume', count: 1, unitArea: 260, floors: 1, note: '灵活隔断，适配多媒体展陈' },
      { name: '艺术商店与衍生品', format: 'retail', kind: 'support', count: 1, unitArea: 140, floors: 1, note: '结合出口流线布置' },
      { name: '藏品库与装卸后勤', format: 'public', kind: 'circulation', count: 1, unitArea: 180, floors: 1, note: '恒温恒湿，独立货运坡道' },
    ],
  },
  {
    id: 'library',
    name: '社区图书馆 / 学习中心',
    format: 'community',
    tag: '社区教育',
    summary: '全龄友好的社区阅读与终身学习客厅，强调动静分区与自然采光。',
    constraints: { maxFar: 1.3, maxCoverage: 42, maxHeight: 15 },
    rooms: [
      { name: '开放阅览大厅', format: 'community', kind: 'volume', count: 1, unitArea: 420, floors: 2, note: '南北通透，良好自然采光' },
      { name: '亲子绘本与少儿区', format: 'community', kind: 'volume', count: 1, unitArea: 180, floors: 1, note: '靠近首层庭院，动静隔离' },
      { name: '研讨与自习室', format: 'community', kind: 'volume', count: 4, unitArea: 45, floors: 2, note: '可预约小组讨论与静读' },
      { name: '多功能报告厅', format: 'culture', kind: 'volume', count: 1, unitArea: 220, floors: 1, note: '讲座、沙龙与社区放映' },
    ],
  },
  {
    id: 'retail',
    name: '复合商业 / 书店咖啡街区',
    format: 'retail',
    tag: '商业餐饮',
    summary: '低密街区式消费体验，强调节奏感外摆界面与高频日常停留。',
    constraints: { maxFar: 1.6, maxCoverage: 50, maxHeight: 18 },
    rooms: [
      { name: '主力店（书店 / 买手）', format: 'retail', kind: 'volume', count: 1, unitArea: 360, floors: 2, note: '跨层中庭形成视觉锚点' },
      { name: '精品咖啡与烘焙', format: 'retail', kind: 'support', count: 1, unitArea: 150, floors: 1, note: '临广场外摆界面' },
      { name: '特色餐饮 / 轻食铺', format: 'retail', kind: 'support', count: 3, unitArea: 90, floors: 1, note: '预留排油烟与隔油井' },
      { name: '街区外摆中庭', format: 'public', kind: 'plaza', count: 1, unitArea: 240, floors: 0, note: '可办快闪与周末市集' },
    ],
  },
  {
    id: 'office',
    name: '文创办公 / 共享工作室',
    format: 'office',
    tag: '文创办公',
    summary: '适配设计、研发与初创团队的弹性办公空间，兼顾共享交流与独立专注。',
    constraints: { maxFar: 2.0, maxCoverage: 45, maxHeight: 24 },
    rooms: [
      { name: '共享开放办公区', format: 'office', kind: 'volume', count: 1, unitArea: 400, floors: 2, note: '模数化柱网，便于灵活工位' },
      { name: '独立工作室', format: 'office', kind: 'volume', count: 6, unitArea: 65, floors: 3, note: '10-15 人独立团队单元' },
      { name: '会议室', format: 'office', kind: 'support', count: 3, unitArea: 40, floors: 2, note: '大小搭配，隔音处理' },
      { name: '茶水社交与路演区', format: 'public', kind: 'support', count: 1, unitArea: 120, floors: 1, note: '促进跨团队交流' },
    ],
  },
  {
    id: 'hotel',
    name: '精品酒店 / 度假民宿',
    format: 'hospitality',
    tag: '酒店民宿',
    summary: '注重景观朝向、私密庭院与在地体验的精品住宿产品。',
    constraints: { maxFar: 1.2, maxCoverage: 38, maxHeight: 16 },
    rooms: [
      { name: '标准景观客房', format: 'hospitality', kind: 'volume', count: 12, unitArea: 38, floors: 3, note: '优先朝向观景点/南向' },
      { name: '庭院套房', format: 'hospitality', kind: 'volume', count: 4, unitArea: 68, floors: 2, note: '独立露台或私密小院' },
      { name: '大堂与接待酒廊', format: 'hospitality', kind: 'support', count: 1, unitArea: 180, floors: 1, note: '兼具咖啡吧与礼宾功能' },
      { name: '全日制餐厅', format: 'retail', kind: 'support', count: 1, unitArea: 200, floors: 1, note: '可对外营业增加坪效' },
      { name: '中心景观庭院', format: 'public', kind: 'landscape', count: 1, unitArea: 260, floors: 0, note: '串联客房与公区视线' },
    ],
  },
];

let roomSeq = 1;
export function nextRoomId(prefix = 'room'): string {
  roomSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${roomSeq}`;
}

export function createEmptyBriefSpec(): BriefSpec {
  return {
    intentSummary: '',
    formats: [],
    rooms: [],
    siteAdaptations: [],
    constraints: {
      targetGfa: null,
      maxFar: null,
      maxCoverage: null,
      maxHeight: null,
      basementFloors: null,
    },
    detailNotes: '',
    supplements: [],
    desiredEffects: [],
    customInnovations: [],
    checklist: [],
  };
}

function asNumberOrNull(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

function asFormatId(v: unknown): BriefFormatId {
  return typeof v === 'string' && v in FORMAT_BY_ID ? (v as BriefFormatId) : 'public';
}

function asZoneKind(v: unknown): BriefZoneKind {
  return typeof v === 'string' && v in ZONE_KIND_LABELS ? (v as BriefZoneKind) : 'volume';
}

function asStrategy(v: unknown): SiteAdaptationStrategy {
  return typeof v === 'string' && v in SITE_ADAPTATION_LABELS
    ? (v as SiteAdaptationStrategy)
    : 'adaptive_reuse';
}

function asChecklistStage(v: unknown): BriefChecklistStage {
  return typeof v === 'string' && v in BRIEF_CHECKLIST_STAGE_LABELS
    ? (v as BriefChecklistStage)
    : 'brief';
}

function asChecklistCategory(v: unknown): BriefChecklistCategory {
  return typeof v === 'string' && v in BRIEF_CHECKLIST_CATEGORY_LABELS
    ? (v as BriefChecklistCategory)
    : 'custom';
}

export function normalizeBriefSpec(raw: unknown): BriefSpec {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyBriefSpec();
  }
  const obj = raw as Record<string, unknown>;
  const formatsRaw = Array.isArray(obj.formats) ? obj.formats : [];
  const formats = Array.from(
    new Set(formatsRaw.filter((f): f is BriefFormatId => typeof f === 'string' && f in FORMAT_BY_ID)),
  );
  const roomsRaw = Array.isArray(obj.rooms) ? obj.rooms : [];
  const rooms: BriefRoomItem[] = roomsRaw
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === 'object')
    .map((r, idx) => ({
      id: typeof r.id === 'string' && r.id.trim() ? r.id.trim() : `room-init-${idx + 1}`,
      name: String(r.name ?? '').trim().slice(0, 32) || `功能空间 ${idx + 1}`,
      format: asFormatId(r.format),
      kind: asZoneKind(r.kind),
      count: Math.max(1, Math.min(200, Math.round(Number(r.count) || 1))),
      unitArea: Math.max(1, Math.min(50000, Math.round((Number(r.unitArea) || 100) * 10) / 10)),
      floors: Math.max(
        0,
        Math.min(40, Number.isFinite(Number(r.floors)) ? Math.round(Number(r.floors)) : 1),
      ),
      note: String(r.note ?? '').trim().slice(0, 140),
      ...(typeof r.linkedFeatureId === 'string' && r.linkedFeatureId
        ? { linkedFeatureId: r.linkedFeatureId }
        : {}),
    }));

  const adaptRaw = Array.isArray(obj.siteAdaptations) ? obj.siteAdaptations : [];
  const siteAdaptations: BriefSiteAdaptation[] = adaptRaw
    .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object')
    .map((a): BriefSiteAdaptation => ({
      featureId: String(a.featureId ?? ''),
      featureLabel: String(a.featureLabel ?? '').slice(0, 40),
      featureKind: a.featureKind === 'preserved' ? 'preserved' : 'renovatable',
      strategy: asStrategy(a.strategy),
      targetFormat: asFormatId(a.targetFormat),
      note: String(a.note ?? '').trim().slice(0, 140),
    }))
    .filter((a) => Boolean(a.featureId));

  const c = (obj.constraints && typeof obj.constraints === 'object'
    ? (obj.constraints as Record<string, unknown>)
    : {}) as Record<string, unknown>;

  const supplementsRaw = Array.isArray(obj.supplements) ? obj.supplements : [];
  const supplements = Array.from(
    new Set(
      supplementsRaw
        .map((s) => String(s ?? '').trim().slice(0, 120))
        .filter(Boolean),
    ),
  );

  const desiredRaw = Array.isArray(obj.desiredEffects) ? obj.desiredEffects : [];
  const desiredEffects = Array.from(
    new Set(desiredRaw.filter((id): id is string => typeof id === 'string' && id in INNOVATION_BY_ID)),
  );

  const customRaw = Array.isArray(obj.customInnovations) ? obj.customInnovations : [];
  const customInnovations = Array.from(
    new Set(
      customRaw
        .map((s) => String(s ?? '').trim().slice(0, 120))
        .filter(Boolean),
    ),
  );

  const checklistRaw = Array.isArray(obj.checklist) ? obj.checklist : [];
  const checklist: BriefChecklistItem[] = checklistRaw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx): BriefChecklistItem => ({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `todo-init-${idx + 1}`,
      title: String(item.title ?? '').trim().slice(0, 140),
      done: Boolean(item.done),
      stage: asChecklistStage(item.stage),
      category: asChecklistCategory(item.category),
      ...(typeof item.sourceKey === 'string' && item.sourceKey
        ? { sourceKey: item.sourceKey }
        : {}),
    }))
    .filter((item) => Boolean(item.title));

  return {
    intentSummary: typeof obj.intentSummary === 'string' ? obj.intentSummary.slice(0, 600) : '',
    formats,
    rooms,
    siteAdaptations,
    constraints: {
      targetGfa: asNumberOrNull(c.targetGfa),
      maxFar: asNumberOrNull(c.maxFar),
      maxCoverage: asNumberOrNull(c.maxCoverage),
      maxHeight: asNumberOrNull(c.maxHeight),
      basementFloors: asNumberOrNull(c.basementFloors),
    },
    detailNotes: typeof obj.detailNotes === 'string' ? obj.detailNotes.slice(0, 2000) : '',
    supplements,
    desiredEffects,
    customInnovations,
    checklist,
  };
}

function inferFormatFromText(text: string): BriefFormatId {
  for (const fmt of BRIEF_FORMATS) {
    if (fmt.keywords.some((kw) => text.includes(kw))) {
      return fmt.id;
    }
  }
  return 'public';
}

function inferFormatsFromText(text: string): BriefFormatId[] {
  const hits: BriefFormatId[] = [];
  for (const fmt of BRIEF_FORMATS) {
    if (fmt.id === 'public') continue;
    if (fmt.keywords.some((kw) => text.includes(kw))) {
      hits.push(fmt.id);
    }
  }
  return hits;
}

function inferKindFromText(text: string): BriefZoneKind {
  if (/广场|集散|前场|外摆/.test(text)) return 'plaza';
  if (/绿地|庭院|公园|景观|花园/.test(text)) return 'landscape';
  if (/后勤|设备|车库|装卸|交通|通道/.test(text)) return 'circulation';
  if (/门厅|接待|咖啡|餐厅|餐饮|商店|书店|会议|茶水|后台|服务|配套/.test(text)) return 'support';
  return 'volume';
}

/** 套用或叠加模板（mode === 'merge' 用于多业态结合，保留现有清单并去重合并公共空间）。 */
export function applyTemplateToSpec(
  current: BriefSpec,
  template: BriefTemplate,
  mode: 'replace' | 'merge',
): BriefSpec {
  const newRooms: BriefRoomItem[] = template.rooms.map((r) => ({
    ...r,
    id: nextRoomId(template.id),
  }));

  if (mode === 'replace') {
    const formats = Array.from(new Set<BriefFormatId>([template.format, ...newRooms.map((r) => r.format).filter((f) => f !== 'public')]));
    return {
      ...current,
      intentSummary: current.intentSummary.trim() || template.summary,
      formats,
      rooms: newRooms,
      constraints: {
        ...current.constraints,
        ...(template.constraints?.maxFar !== undefined ? { maxFar: template.constraints.maxFar ?? null } : {}),
        ...(template.constraints?.maxCoverage !== undefined ? { maxCoverage: template.constraints.maxCoverage ?? null } : {}),
        ...(template.constraints?.maxHeight !== undefined ? { maxHeight: template.constraints.maxHeight ?? null } : {}),
      },
    };
  }

  // 多业态叠加：已存在同名房间（如公共门厅/前场广场）不重复堆砌，保留原有并补充新业态房间
  const existingNames = new Set(current.rooms.map((r) => r.name.trim()));
  const appended = newRooms.filter((r) => !existingNames.has(r.name.trim()));
  const mergedRooms = [...current.rooms, ...appended];
  const mergedFormats = Array.from(
    new Set<BriefFormatId>([
      ...current.formats,
      template.format,
      ...appended.map((r) => r.format).filter((f) => f !== 'public'),
    ]),
  );

  return {
    ...current,
    intentSummary: current.intentSummary.trim()
      ? current.intentSummary
      : `${template.name}多业态复合项目：${template.summary}`,
    formats: mergedFormats,
    rooms: mergedRooms,
  };
}

/** 从一段粗略要求或导入的甲方文本中解析出业态、房间清单、约束和摘要。 */
export interface ParsedRequirementsResult {
  intentSummary: string;
  formats: BriefFormatId[];
  rooms: BriefRoomItem[];
  constraints: Partial<BriefConstraints>;
  usedTemplateFallback: boolean;
}

export function parseRequirementsText(rawText: string): ParsedRequirementsResult {
  const text = rawText.trim();
  const formats = inferFormatsFromText(text);
  const rooms: BriefRoomItem[] = [];
  const seen = new Set<string>();

  // 1) 先匹配带数量+单间面积的写法，例如「客房 12间 每间38㎡」「会议室 3间 40㎡」「工作室×4 80㎡」
  const countedRe =
    /([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9/·-]{0,14})\s*[（(]?\s*(?:[×xX*]\s*)?(\d{1,3})\s*(?:间|个|套|座|处)\s*[，,、/：:\s]*(?:每间|单间|各|约)?\s*(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/gi;
  for (const m of text.matchAll(countedRe)) {
    const rawName = (m[1] ?? '').split(/[、，,；;。和与及含\n]/).pop()?.trim() ?? '';
    const count = Number(m[2]);
    const unitArea = Number(m[3]);
    if (!rawName || !(count > 0) || !(unitArea > 0)) continue;
    if (/基地|用地|总建|容积|密度|限高/.test(rawName)) continue;
    const key = rawName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = inferKindFromText(rawName);
    rooms.push({
      id: nextRoomId('imp'),
      name: rawName.slice(0, 24),
      format: inferFormatFromText(rawName),
      kind,
      count: Math.min(200, Math.round(count)),
      unitArea: Math.round(unitArea * 10) / 10,
      floors: kind === 'plaza' || kind === 'landscape' ? 0 : 1,
      note: '由设计要求文本解析',
    });
  }

  // 2) 再匹配「名称 + 总面积」写法，例如「观众厅 620㎡」「咖啡厅：150平方米」
  const simpleRe =
    /([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9/·-]{0,14})\s*[（(]?\s*[:：=]?\s*(?:约)?\s*(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/gi;
  for (const m of text.matchAll(simpleRe)) {
    const rawName = (m[1] ?? '').split(/[、，,；;。和与及含\n]/).pop()?.trim() ?? '';
    const area = Number(m[2]);
    if (!rawName || !(area > 0)) continue;
    if (/基地|用地|占地|红线|总建|建筑|面积|层$|每间|单间/.test(rawName)) continue;
    if (/^(约|共|计|合|总)/.test(rawName)) continue;
    const key = rawName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = inferKindFromText(rawName);
    rooms.push({
      id: nextRoomId('imp'),
      name: rawName.slice(0, 24),
      format: inferFormatFromText(rawName),
      kind,
      count: 1,
      unitArea: Math.round(area * 10) / 10,
      floors: kind === 'plaza' || kind === 'landscape' ? 0 : 1,
      note: '由设计要求文本解析',
    });
  }

  // 3) 匹配只写了房间数量未写面积的粗略需求，例如「3间教室」「10间民宿客房」「2个展厅」
  const roughCountRe =
    /(\d{1,3})\s*(?:间|个|套)\s*([\u4e00-\u9fa5A-Za-z]{2,10})/g;
  for (const m of text.matchAll(roughCountRe)) {
    const count = Number(m[1]);
    const rawName = (m[2] ?? '').trim();
    if (!rawName || !(count > 0)) continue;
    if (/左右|以上|以下|面积|平米|小时|方案/.test(rawName)) continue;
    const key = rawName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const kind = inferKindFromText(rawName);
    const defaultUnit = /客房|套房|民宿/.test(rawName)
      ? 42
      : /会议|自习|教室|工作室/.test(rawName)
        ? 55
        : /展厅|剧场|排练/.test(rawName)
          ? 240
          : 120;
    rooms.push({
      id: nextRoomId('rough'),
      name: rawName.slice(0, 20),
      format: inferFormatFromText(rawName),
      kind,
      count: Math.min(200, Math.round(count)),
      unitArea: defaultUnit,
      floors: kind === 'plaza' || kind === 'landscape' ? 0 : 1,
      note: '按粗略要求预估单间面积，可后续细化',
    });
  }

  // 4) 若用户只提了一句大概要求（没写具体房间与面积），按识别出的多业态自动组装初始草案
  let usedTemplateFallback = false;
  if (rooms.length === 0 && formats.length > 0) {
    usedTemplateFallback = true;
    let draft = createEmptyBriefSpec();
    for (const fmt of formats) {
      const tpl = BRIEF_TEMPLATES.find((t) => t.format === fmt);
      if (tpl) {
        draft = applyTemplateToSpec(draft, tpl, draft.rooms.length === 0 ? 'replace' : 'merge');
      }
    }
    rooms.push(...draft.rooms);
  }

  // 5) 提取规划控制约束
  const constraints: Partial<BriefConstraints> = {};
  const gfaMatch = /(?:总建筑面积|总建面|总面积)[^0-9]{0,8}(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/i.exec(text);
  if (gfaMatch?.[1]) constraints.targetGfa = Number(gfaMatch[1]);
  const farMatch = /容积率[^0-9]{0,6}(\d+(?:\.\d+)?)/.exec(text);
  if (farMatch?.[1]) constraints.maxFar = Number(farMatch[1]);
  const covMatch = /(?:建筑密度|覆盖率)[^0-9]{0,6}(\d+(?:\.\d+)?)\s*%?/.exec(text);
  if (covMatch?.[1]) constraints.maxCoverage = Number(covMatch[1]);
  const heightMatch = /(?:限高|建筑高度不超过|控高)[^0-9]{0,6}(\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(text);
  if (heightMatch?.[1]) constraints.maxHeight = Number(heightMatch[1]);
  const baseMatch = /地下\s*(\d+)\s*层/.exec(text);
  if (baseMatch?.[1]) constraints.basementFloors = Number(baseMatch[1]);

  const firstSentence = text.split(/[。\n]/)[0]?.trim() ?? text;
  const intentSummary = firstSentence.slice(0, 180);

  return {
    intentSummary,
    formats: Array.from(new Set<BriefFormatId>([...formats, ...rooms.map((r) => r.format).filter((f) => f !== 'public')])),
    rooms,
    constraints,
    usedTemplateFallback,
  };
}

/** 将结构化任务书同步合成为下游 Zoning/Massing 100% 可解析的任务书正文。 */
export function synthesizeBriefText(spec: BriefSpec, projectName = ''): string {
  const lines: string[] = [];
  const formatNames = spec.formats.map((id) => FORMAT_BY_ID[id]?.label ?? id);

  if (spec.intentSummary.trim()) {
    lines.push(spec.intentSummary.trim());
  } else if (projectName.trim()) {
    lines.push(`${projectName.trim()}设计任务要求。`);
  }

  if (formatNames.length > 0) {
    lines.push(
      formatNames.length > 1
        ? `多业态组合：${formatNames.join(' + ')}（强调跨业态复合联动与动静分区）。`
        : `主导业态：${formatNames[0]}。`,
    );
  }

  const constraintParts: string[] = [];
  if (spec.constraints.targetGfa) constraintParts.push(`总建筑面积约 ${spec.constraints.targetGfa}㎡`);
  if (spec.constraints.maxFar) constraintParts.push(`容积率 ≤ ${spec.constraints.maxFar}`);
  if (spec.constraints.maxCoverage) constraintParts.push(`建筑密度 ≤ ${spec.constraints.maxCoverage}%`);
  if (spec.constraints.maxHeight) constraintParts.push(`建筑限高 ${spec.constraints.maxHeight}m`);
  if (spec.constraints.basementFloors) constraintParts.push(`地下 ${spec.constraints.basementFloors} 层`);
  if (constraintParts.length > 0) {
    lines.push(`规划控制指标：${constraintParts.join('，')}。`);
  }

  if (spec.rooms.length > 0) {
    const roomFragments = spec.rooms.map((r) => {
      const total = Math.round(r.count * r.unitArea * 10) / 10;
      const countPart = r.count > 1 ? `（${r.count}间×${r.unitArea}㎡）` : '';
      return `${r.name} ${total}㎡${countPart}`;
    });
    lines.push(`功能房间清单：${roomFragments.join('、')}。`);
  }

  if (spec.siteAdaptations.length > 0) {
    const adaptLines = spec.siteAdaptations.map((a) => {
      const kindText = a.featureKind === 'preserved' ? '保留物' : '可改造物';
      const strategyText = SITE_ADAPTATION_LABELS[a.strategy];
      const fmtText = FORMAT_BY_ID[a.targetFormat]?.label ?? '';
      return `${kindText}「${a.featureLabel}」：${strategyText}${fmtText ? `（拟结合${fmtText}）` : ''}${a.note ? `，${a.note}` : ''}`;
    });
    lines.push(`场地存量承接：${adaptLines.join('；')}。`);
  }

  const effectLabels = [
    ...spec.desiredEffects.map((id) => INNOVATION_BY_ID[id]?.label ?? id),
    ...spec.customInnovations,
  ].filter(Boolean);
  if (effectLabels.length > 0) {
    lines.push(`期望效果与创新点：${effectLabels.join('、')}。`);
  }

  if (spec.detailNotes.trim()) {
    lines.push(`细节描述：${spec.detailNotes.trim()}`);
  }

  if (spec.supplements.length > 0) {
    lines.push(`待补充确认：${spec.supplements.join('；')}。`);
  }

  return lines.join('\n');
}

/** 自动检测当前任务书尚待补充的常见缺口，提示用户补齐或一键转待办。 */
export function detectBriefGaps(
  spec: BriefSpec,
  options: { hasSiteBoundary?: boolean; hasStreet?: boolean } = {},
): string[] {
  const gaps: string[] = [];
  if (spec.rooms.length === 0) {
    gaps.push('尚未拆解具体功能房间清单（可先套用模板或粘贴要求生成）');
  }
  if (!spec.constraints.targetGfa && !spec.constraints.maxFar) {
    gaps.push('未填目标总建面或容积率上限，难以校核规模是否合理');
  }
  if (!spec.constraints.maxHeight) {
    gaps.push('未明确建筑限高，后续体块阶段将按常规层高估算');
  }
  if (options.hasStreet === false) {
    gaps.push('未在基地描述中说明临街方向与主入口朝向');
  }
  if (
    spec.siteAdaptations.length > 0 &&
    spec.siteAdaptations.some(
      (a) => !spec.rooms.some((r) => r.linkedFeatureId === a.featureId),
    )
  ) {
    gaps.push('场地中有保留物/可改造物尚未转入功能房间清单');
  }
  if (!spec.detailNotes.trim()) {
    gaps.push('尚未补充空间氛围、声学采光、材料构造或流线无障碍等细节描述');
  }
  return gaps;
}

/**
 * 将当前任务书中的创新想法、待补充事项、场地存量承接与指标预警沉淀为可打钩待办表。
 * 以 sourceKey 去重：已存在的待办保留其勾选状态与人工修改，只追加尚未入表的新项。
 */
export function syncChecklistFromSpec(
  spec: BriefSpec,
  warnings: readonly string[] = [],
): BriefChecklistItem[] {
  const existingKeys = new Set(
    spec.checklist.map((item) => item.sourceKey).filter((k): k is string => Boolean(k)),
  );
  const existingTitles = new Set(spec.checklist.map((item) => item.title.trim()));
  const additions: BriefChecklistItem[] = [];

  const pushIfNew = (
    sourceKey: string,
    title: string,
    stage: BriefChecklistStage,
    category: BriefChecklistCategory,
  ) => {
    const clean = title.trim().slice(0, 140);
    if (!clean || existingKeys.has(sourceKey) || existingTitles.has(clean)) return;
    existingKeys.add(sourceKey);
    existingTitles.add(clean);
    additions.push({
      id: nextRoomId('todo'),
      title: clean,
      done: false,
      stage,
      category,
      sourceKey,
    });
  };

  for (const sup of spec.supplements) {
    pushIfNew(`sup:${sup}`, `补充确认：${sup}`, 'brief', 'supplement');
  }

  for (const id of spec.desiredEffects) {
    const opt = INNOVATION_BY_ID[id];
    if (opt) {
      pushIfNew(`eff:${id}`, `落位创新效果：${opt.label}`, opt.defaultStage, 'innovation');
    }
  }

  for (const custom of spec.customInnovations) {
    pushIfNew(`cin:${custom}`, `实现自定义创新：${custom}`, 'massing', 'innovation');
  }

  for (const adapt of spec.siteAdaptations) {
    const kind = adapt.featureKind === 'preserved' ? '保留物' : '可改造物';
    const strat = SITE_ADAPTATION_LABELS[adapt.strategy];
    pushIfNew(
      `site:${adapt.featureId}`,
      `落实场地${kind}「${adapt.featureLabel}」（${strat}）`,
      'zoning',
      'site',
    );
  }

  for (const warn of warnings) {
    pushIfNew(`warn:${warn}`, `复核指标预警：${warn}`, 'brief', 'warning');
  }

  return [...spec.checklist, ...additions];
}

export interface SiteContinuityInput {
  area?: number;
  location?: SiteLocation | null;
  features?: readonly SiteFeature[];
  contextBuildings?: readonly SiteContextBuilding[];
  environment?: SiteEnvironment | null;
}

/** 从第 1 阶段场地数据同步保留物/可改造物列表，保留用户已编辑的策略。 */
export function mergeSiteFeaturesToAdaptations(
  existing: readonly BriefSiteAdaptation[],
  features: readonly SiteFeature[] | undefined,
): BriefSiteAdaptation[] {
  const list = (features ?? []).filter(
    (f) => f.kind === 'preserved' || f.kind === 'renovatable',
  );
  const byId = new Map(existing.map((a) => [a.featureId, a]));
  return list.map((f) => {
    const featureKind: 'preserved' | 'renovatable' =
      f.kind === 'preserved' ? 'preserved' : 'renovatable';
    const prev = byId.get(f.id);
    if (prev) {
      return {
        ...prev,
        featureLabel: f.name,
        featureKind,
      };
    }
    return {
      featureId: f.id,
      featureLabel: f.name,
      featureKind,
      strategy: featureKind === 'preserved' ? 'preserve_landmark' : 'adaptive_reuse',
      targetFormat: featureKind === 'preserved' ? 'public' : 'renewal',
      note: f.note ?? '',
    };
  });
}

/** 将第 1 阶段场地成果（保留/改造、观景点、周边建筑、自然环境）汇总为一段基地条件描述。 */
export function summarizeSiteContinuity(input: SiteContinuityInput | undefined): string {
  if (!input) return '';
  const parts: string[] = [];
  if (input.location?.address) {
    parts.push(`选址：${input.location.address}`);
  }
  if (input.area && input.area > 0) {
    parts.push(`净用地约 ${Math.round(input.area)}㎡`);
  }
  const features = input.features ?? [];
  const preserved = features.filter((f) => f.kind === 'preserved').map((f) => f.name);
  const renovatable = features.filter((f) => f.kind === 'renovatable').map((f) => f.name);
  const viewpoints = features
    .filter((f) => f.kind === 'viewpoint' || f.kind === 'focal')
    .map((f) => f.name);
  if (preserved.length) parts.push(`场地保留物：${preserved.join('、')}`);
  if (renovatable.length) parts.push(`可改造既有物：${renovatable.join('、')}`);
  if (viewpoints.length) parts.push(`景观视线/焦点：${viewpoints.join('、')}`);

  const ctx = input.contextBuildings ?? [];
  if (ctx.length > 0) {
    const avgH = Math.round(ctx.reduce((s, b) => s + (b.height || 12), 0) / ctx.length);
    parts.push(`周边已描绘 ${ctx.length} 栋建筑（均高约 ${avgH}m）`);
  }
  if (input.environment) {
    const env = input.environment;
    const summer = formatCompassDirection(env.summerWindDeg ?? 135);
    const winter = formatCompassDirection(env.winterWindDeg ?? 315);
    parts.push(`主导风向：夏${summer}风 / 冬${winter}风`);
  }
  return parts.length ? `${parts.join('；')}。` : '';
}

export interface BriefMetrics {
  totalRoomsCount: number;
  totalGfa: number;
  buildingGfa: number;
  openSpaceArea: number;
  estimatedFootprint: number;
  estimatedFar: number | null;
  estimatedCoveragePct: number | null;
  formatShares: Array<{ format: BriefFormatId; label: string; color: string; area: number; pct: number }>;
  warnings: string[];
}

export function computeBriefMetrics(
  spec: BriefSpec,
  siteNetArea: number,
  buildableArea?: number | null,
): BriefMetrics {
  let totalRoomsCount = 0;
  let buildingGfa = 0;
  let openSpaceArea = 0;
  let estimatedFootprint = 0;
  const byFormat = new Map<BriefFormatId, number>();

  for (const r of spec.rooms) {
    const area = r.count * r.unitArea;
    totalRoomsCount += r.count;
    byFormat.set(r.format, (byFormat.get(r.format) ?? 0) + area);
    if (r.kind === 'plaza' || r.kind === 'landscape' || r.floors === 0) {
      openSpaceArea += area;
    } else {
      buildingGfa += area;
      estimatedFootprint += area / Math.max(1, r.floors);
    }
  }

  const totalGfa = Math.round((buildingGfa + openSpaceArea) * 10) / 10;
  buildingGfa = Math.round(buildingGfa * 10) / 10;
  openSpaceArea = Math.round(openSpaceArea * 10) / 10;
  estimatedFootprint = Math.round(estimatedFootprint * 10) / 10;

  const estimatedFar = siteNetArea > 0 ? Math.round((buildingGfa / siteNetArea) * 100) / 100 : null;
  const estimatedCoveragePct =
    siteNetArea > 0 ? Math.round((estimatedFootprint / siteNetArea) * 1000) / 10 : null;

  const formatShares = Array.from(byFormat.entries())
    .map(([format, area]) => ({
      format,
      label: FORMAT_BY_ID[format]?.label ?? format,
      color: FORMAT_BY_ID[format]?.color ?? '#64748b',
      area: Math.round(area * 10) / 10,
      pct: totalGfa > 0 ? Math.round((area / totalGfa) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.area - a.area);

  const warnings: string[] = [];
  if (spec.constraints.maxFar && estimatedFar !== null && estimatedFar > spec.constraints.maxFar) {
    warnings.push(`预估容积率 ${estimatedFar} 超出设定上限 ${spec.constraints.maxFar}`);
  }
  if (
    spec.constraints.maxCoverage &&
    estimatedCoveragePct !== null &&
    estimatedCoveragePct > spec.constraints.maxCoverage
  ) {
    warnings.push(`预估建筑密度 ${estimatedCoveragePct}% 超出设定上限 ${spec.constraints.maxCoverage}%`);
  }
  if (buildableArea && buildableArea > 0 && estimatedFootprint > buildableArea) {
    warnings.push(
      `预估建筑基底 ${Math.round(estimatedFootprint)}㎡ 超出退线可建范围 ${Math.round(buildableArea)}㎡，建议提高部分功能层数或压缩占地`,
    );
  }
  if (spec.constraints.targetGfa && buildingGfa > 0) {
    const diff = Math.round(buildingGfa - spec.constraints.targetGfa);
    if (Math.abs(diff) > spec.constraints.targetGfa * 0.15) {
      warnings.push(
        diff > 0
          ? `功能清单建面超出目标总建面约 ${diff}㎡`
          : `功能清单建面距离目标总建面尚有 ${Math.abs(diff)}㎡ 余量可继续细化`,
      );
    }
  }

  return {
    totalRoomsCount,
    totalGfa,
    buildingGfa,
    openSpaceArea,
    estimatedFootprint,
    estimatedFar,
    estimatedCoveragePct,
    formatShares,
    warnings,
  };
}
