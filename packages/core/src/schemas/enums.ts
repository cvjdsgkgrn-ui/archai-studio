// 各域枚举：全应用唯一来源。
// 前端下拉、后端校验、Agent 工具参数、OpenAPI 组件都从这里取，不许在别处再抄一份。
// 约定：每个枚举都是「key 稳定、label 可改」——key 进库，label 只给人看。

export const ZONE_KIND_KEYS = ['volume', 'support', 'plaza', 'landscape', 'circulation'] as const;
export type ZoneKindKey = (typeof ZONE_KIND_KEYS)[number];
export const ZONE_KINDS: readonly { key: ZoneKindKey; label: string; fill: string; hatch: string }[] = [
  { key: 'volume', label: '建筑体量', fill: '#c3ccd4', hatch: 'diag' },
  { key: 'support', label: '辅助空间', fill: '#d8cbb6', hatch: 'diag2' },
  { key: 'plaza', label: '入口广场', fill: '#e6d9b4', hatch: 'dots' },
  { key: 'landscape', label: '景观绿地', fill: '#bfcdb6', hatch: 'cross' },
  { key: 'circulation', label: '交通组织', fill: '#d6d2c8', hatch: 'none' },
];

export const CHAIN_KIND_KEYS = [
  'brief', 'case', 'debate', 'zoning', 'model', 'style', 'asset', 'note',
] as const;
export type ChainKindKey = (typeof CHAIN_KIND_KEYS)[number];
export const CHAIN_KINDS: readonly { key: ChainKindKey; label: string }[] = [
  { key: 'brief', label: '任务书' },
  { key: 'case', label: '案例' },
  { key: 'debate', label: '辩论' },
  { key: 'zoning', label: '分区' },
  { key: 'model', label: '体块' },
  { key: 'style', label: '风格' },
  { key: 'asset', label: '素材' },
  { key: 'note', label: '笔记' },
];

export const ASSET_KIND_KEYS = ['image', 'model', 'drawing', 'reference', 'link'] as const;
export type AssetKindKey = (typeof ASSET_KIND_KEYS)[number];
export const ASSET_KINDS: readonly { key: AssetKindKey; label: string }[] = [
  { key: 'image', label: '图片' },
  { key: 'model', label: '模型' },
  { key: 'drawing', label: '图纸' },
  { key: 'reference', label: '参考资料' },
  { key: 'link', label: '链接' },
];

export const STYLE_DIM_KEYS = ['modern', 'local', 'tech', 'space', 'warm', 'green'] as const;
export type StyleDimKey = (typeof STYLE_DIM_KEYS)[number];
export const STYLE_DIMS: readonly { key: StyleDimKey; label: string; kw: readonly string[] }[] = [
  { key: 'modern', label: '现代简约', kw: ['现代', '简约', '极简', '干净', '几何', '纯净', 'minimal'] },
  { key: 'local', label: '乡土在地', kw: ['乡土', '在地', '地域', '传统', '砖', '木构', '夯土', '青瓦', '文脉'] },
  { key: 'tech', label: '参数化表达', kw: ['参数化', '曲面', '异形', '网格', '幕墙', '表皮', '流体', 'parametric'] },
  { key: 'space', label: '空间营造', kw: ['空间', '中庭', '庭院', '街巷', '轴线', '院落', '公共空间'] },
  { key: 'warm', label: '温暖人文', kw: ['温暖', '人文', '人本', '社区', '邻里', '亲和', '尺度'] },
  { key: 'green', label: '绿色低碳', kw: ['绿', '低碳', '可持续', '生态', '节能', '被动', '遮阳', '雨水'] },
];

export const DEBATE_DIMENSION_KEYS = ['open', 'feasible', 'public', 'context'] as const;
export type DebateDimensionKey = (typeof DEBATE_DIMENSION_KEYS)[number];
export const DEBATE_DIMENSIONS: readonly { key: DebateDimensionKey; label: string; hint: string }[] = [
  { key: 'open', label: '方案开放性', hint: '是否给后续深化留出余地' },
  { key: 'feasible', label: '可行性与造价', hint: '结构、工期、造价是否可控' },
  { key: 'public', label: '公共性与体验', hint: '使用者是否真正受益' },
  { key: 'context', label: '场地与文脉', hint: '与基地条件、周边肌理的关系' },
];

export const SHAPE_DIM_KEYS = ['mass', 'cluster', 'frame', 'curve'] as const;
export const SHAPE_DIMS: readonly { key: (typeof SHAPE_DIM_KEYS)[number]; label: string; kw: readonly string[] }[] = [
  { key: 'mass', label: '大体块', kw: ['大体量', '单一体块', '整体', '盒子', '封闭', 'monolithic', 'single volume'] },
  { key: 'cluster', label: '小体块组合', kw: ['体块组合', '分散', '聚落', '群体', '小屋', 'pavilion', 'cluster'] },
  { key: 'frame', label: '线条/框架', kw: ['框架', '格栅', '线条', '桁架', '柱廊', '幕墙', 'frame', 'lattice'] },
  { key: 'curve', label: '曲面/异形', kw: ['曲面', '曲线', '异形', '扭转', '流动', 'shell', 'curved'] },
];

export const FUNCTION_DIM_KEYS = ['single', 'linear', 'repeat', 'shared'] as const;
export const FUNCTION_DIMS: readonly { key: (typeof FUNCTION_DIM_KEYS)[number]; label: string; kw: readonly string[] }[] = [
  { key: 'single', label: '单一功能', kw: ['单一功能', '专用', '独立', 'single program'] },
  { key: 'linear', label: '线性组织', kw: ['线性', '走廊', '串联', '带状', '长条', 'linear'] },
  { key: 'repeat', label: '单元重复', kw: ['单元', '重复', '模块', '标准间', '客房', '教室', 'module', 'repeat'] },
  { key: 'shared', label: '公共空间串联', kw: ['中庭', '大厅', '庭院', '公共空间', '共享', 'atrium', 'shared'] },
];

export const IMAGE_GROUP_KEYS = ['site', 'massing', 'plan', 'space', 'detail', 'ungrouped'] as const;
export type ImageGroupKey = (typeof IMAGE_GROUP_KEYS)[number];
export const IMAGE_GROUPS: readonly { key: ImageGroupKey; label: string }[] = [
  { key: 'site', label: '场地图' },
  { key: 'massing', label: '体块图' },
  { key: 'plan', label: '平面图' },
  { key: 'space', label: '空间图' },
  { key: 'detail', label: '细部图' },
  { key: 'ungrouped', label: '未归类' },
];

export const COMPONENT_KIND_KEYS = ['mass', 'slab', 'wall', 'column'] as const;
export type ComponentTypeKey = (typeof COMPONENT_KIND_KEYS)[number];

// 证据档位（来自 architectural-concept-design 方法包）。
// 只有前两档能当事实说；后三档必须带上档位，不许升格成「已验证」。
export const EVIDENCE_TIERS = ['PROVIDED', 'VERIFIED', 'INFERRED', 'ASSUMED', 'PROPOSED'] as const;
export type EvidenceTier = (typeof EVIDENCE_TIERS)[number];
