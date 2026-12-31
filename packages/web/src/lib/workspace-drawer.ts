/**
 * Fused Master 工作台空间/非空间阶段划分与左上「方案资料抽屉」轻量事件通道。
 *
 * 与 memo-drawer.ts 同构，供顶栏胶囊、方案资料抽屉和 ProjectView 解耦联动。
 */

const SPATIAL_STAGE_KEYS = ['site', 'zoning', 'massing', 'style', 'deepen'] as const;
export const NON_SPATIAL_STAGE_KEYS = ['brief', 'cases', 'debate', 'chain', 'assets'] as const;

const SPATIAL_SET = new Set<string>(SPATIAL_STAGE_KEYS);
const NON_SPATIAL_SET = new Set<string>(NON_SPATIAL_STAGE_KEYS);
const SPATIAL_STAGE_PREFIX = 'archai:spatial-stage:';

export function isSpatialStage(stage: string): boolean {
  return SPATIAL_SET.has(stage);
}

export function isNonSpatialStage(stage: string): boolean {
  return NON_SPATIAL_SET.has(stage);
}

export function rememberSpatialStage(projectId: number, stage: string): void {
  if (!isSpatialStage(stage)) return;
  try {
    localStorage.setItem(SPATIAL_STAGE_PREFIX + String(projectId), stage);
  } catch {
    /* 隐私模式或存储受限时忽略，不影响当前导航 */
  }
}

export function lastSpatialStage(projectId: number): string {
  try {
    const saved = localStorage.getItem(SPATIAL_STAGE_PREFIX + String(projectId));
    if (saved && isSpatialStage(saved)) return saved;
  } catch {
    /* 读取失败时回落默认空间阶段 */
  }
  return 'site';
}

type BoolListener = (open: boolean) => void;

const drawerListeners = new Set<BoolListener>();
let materialDrawerOpen = typeof window === 'undefined' ? true : window.innerWidth >= 1024;

export function isMaterialDrawerOpen(): boolean {
  return materialDrawerOpen;
}

export function setMaterialDrawerOpen(open: boolean): void {
  if (materialDrawerOpen === open) return;
  materialDrawerOpen = open;
  for (const fn of drawerListeners) fn(open);
}

export function toggleMaterialDrawer(): void {
  setMaterialDrawerOpen(!materialDrawerOpen);
}

export function subscribeMaterialDrawer(fn: BoolListener): () => void {
  drawerListeners.add(fn);
  return () => {
    drawerListeners.delete(fn);
  };
}
