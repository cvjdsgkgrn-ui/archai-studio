import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

type StageComponent = ComponentType<{ projectId: number }>;
type StageLoader = () => Promise<{ default: StageComponent }>;

const STAGE_LOADERS: Record<string, StageLoader> = {
  site: () => import('./SiteStage.js').then((m) => ({ default: m.SiteStage })),
  brief: () => import('./BriefStage.js').then((m) => ({ default: m.BriefStage })),
  cases: () => import('./CasesStage.js').then((m) => ({ default: m.CasesStage })),
  debate: () => import('./DebateStage.js').then((m) => ({ default: m.DebateStage })),
  zoning: () => import('./ZoningStage.js').then((m) => ({ default: m.ZoningStage })),
  massing: () => import('./MassingStage.js').then((m) => ({ default: m.MassingStage })),
  style: () => import('./StyleStage.js').then((m) => ({ default: m.StyleStage })),
  chain: () => import('./ChainStage.js').then((m) => ({ default: m.ChainStage })),
  assets: () => import('./AssetsStage.js').then((m) => ({ default: m.AssetsStage })),
  deepen: () => import('./DeepenStage.js').then((m) => ({ default: m.DeepenStage })),
};

export const STAGE_VIEWS: Record<string, LazyExoticComponent<StageComponent>> = Object.fromEntries(
  Object.entries(STAGE_LOADERS).map(([key, loader]) => [key, lazy(loader)]),
);

const preloaded = new Set<string>();

/** 悬停或聚焦阶段入口时预热对应分片，点击切换时避免加载闪烁。 */
export function preloadStage(stage: string): void {
  if (preloaded.has(stage)) return;
  const loader = STAGE_LOADERS[stage];
  if (!loader) return;
  preloaded.add(stage);
  void loader().catch(() => {
    // 预热失败时允许下次重试（例如短暂网络波动）
    preloaded.delete(stage);
  });
}
