import { STAGES, type StageDef } from '@archai/core';

type StageLayerKind = 'spine' | 'support' | 'pulse';

interface StageLayerGroup {
  kind: StageLayerKind;
  title: string;
  subtitle: string;
  keys: readonly string[];
}

/**
 * 三层心智分组（唯一前端分组来源）：
 * - spine（设计主干 5 步）：场地 → 任务书 → 分区 → 体块 → 深化，具备强上下游因果与过期联动；
 * - support（方案辅助 4 项）：案例、辩论、风格、素材，可随时并行查阅与调用，不强制线性排队；
 * - pulse（全局脉络 1 项）：思维链，自动记录全项目决策轨迹与变更审计。
 */
const STAGE_LAYERS: readonly StageLayerGroup[] = [
  {
    kind: 'spine',
    title: '设计主干',
    subtitle: '因果推演',
    keys: ['site', 'brief', 'zoning', 'massing', 'deepen'],
  },
  {
    kind: 'support',
    title: '方案辅助',
    subtitle: '随时调用',
    keys: ['cases', 'debate', 'style', 'assets'],
  },
  {
    kind: 'pulse',
    title: '全局脉络',
    subtitle: '自动记录',
    keys: ['chain'],
  },
];

export const SPINE_STAGE_KEYS: readonly string[] = STAGE_LAYERS[0]!.keys;

/** 各阶段在 overview.counts 里对应的条目计数字段，用于在导航中展示轻量数量徽标。 */
export const STAGE_COUNT_KEY: Record<string, string> = {
  cases: 'cases',
  debate: 'debates',
  zoning: 'zonings',
  massing: 'massings',
  style: 'styles',
  chain: 'chain',
  assets: 'assets',
};

/** 将 STAGES 映射为三层结构；若未来 core 新增未归类阶段，自动兜底到末尾，绝不静默丢项。 */
export function resolveStageLayers(): {
  kind: StageLayerKind;
  title: string;
  subtitle: string;
  items: StageDef[];
}[] {
  const byKey = new Map(STAGES.map((s) => [s.key, s]));
  const assigned = new Set(STAGE_LAYERS.flatMap((g) => g.keys));
  const extra = STAGES.filter((s) => !assigned.has(s.key));

  const groups = STAGE_LAYERS.map((g) => ({
    kind: g.kind,
    title: g.title,
    subtitle: g.subtitle,
    items: g.keys.map((k) => byKey.get(k)).filter((s): s is StageDef => Boolean(s)),
  }));

  if (extra.length) {
    groups.push({ kind: 'support', title: '其他阶段', subtitle: '', items: extra });
  }
  return groups;
}
