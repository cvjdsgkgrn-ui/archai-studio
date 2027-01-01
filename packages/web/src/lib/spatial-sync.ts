// 空间工作台双向联动总线（按项目隔离）：
// 供 LinkedPlanPip / LinkedElevationPip / MassingStage / FacadeElevationStudio / FloorPlanStudio
// 同步当前激活楼层、立面朝向、选中体块与实时剖切标高。
import { useEffect, useState } from 'react';

export type SpatialCardinalDir = 'south' | 'north' | 'east' | 'west';

export interface SpatialSyncState {
  activeFloor: number;
  elevationDir: SpatialCardinalDir;
  selectedBlockId: string | null;
  liveCutOffsetM: number | null;
}

const DEFAULT_STATE: SpatialSyncState = {
  activeFloor: 1,
  elevationDir: 'south',
  selectedBlockId: null,
  liveCutOffsetM: null,
};

type SyncListener = (state: SpatialSyncState) => void;

const stateByProject = new Map<number, SpatialSyncState>();
const listenersByProject = new Map<number, Set<SyncListener>>();

function normalizeFloor(raw: number | undefined, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(1, Math.round(raw));
}

function normalizeCutOffset(
  raw: number | null | undefined,
  fallback: number | null,
): number | null {
  if (raw === null) return null;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.round(Math.min(6.0, Math.max(0.3, raw)) * 100) / 100;
}

function normalizeDir(
  raw: SpatialCardinalDir | undefined,
  fallback: SpatialCardinalDir,
): SpatialCardinalDir {
  if (raw === 'south' || raw === 'north' || raw === 'east' || raw === 'west') return raw;
  return fallback;
}

export function getSpatialSync(projectId: number): SpatialSyncState {
  return stateByProject.get(projectId) ?? DEFAULT_STATE;
}

export function patchSpatialSync(projectId: number, patch: Partial<SpatialSyncState>): void {
  const prev = getSpatialSync(projectId);
  const next: SpatialSyncState = {
    activeFloor:
      patch.activeFloor !== undefined ? normalizeFloor(patch.activeFloor, prev.activeFloor) : prev.activeFloor,
    elevationDir:
      patch.elevationDir !== undefined
        ? normalizeDir(patch.elevationDir, prev.elevationDir)
        : prev.elevationDir,
    selectedBlockId:
      patch.selectedBlockId !== undefined ? patch.selectedBlockId : prev.selectedBlockId,
    liveCutOffsetM:
      patch.liveCutOffsetM !== undefined
        ? normalizeCutOffset(patch.liveCutOffsetM, prev.liveCutOffsetM)
        : prev.liveCutOffsetM,
  };

  if (
    next.activeFloor === prev.activeFloor &&
    next.elevationDir === prev.elevationDir &&
    next.selectedBlockId === prev.selectedBlockId &&
    next.liveCutOffsetM === prev.liveCutOffsetM
  ) {
    return;
  }

  stateByProject.set(projectId, next);
  const listeners = listenersByProject.get(projectId);
  if (listeners) {
    for (const fn of listeners) fn(next);
  }
}

export function subscribeSpatialSync(projectId: number, fn: SyncListener): () => void {
  let set = listenersByProject.get(projectId);
  if (!set) {
    set = new Set();
    listenersByProject.set(projectId, set);
  }
  set.add(fn);
  return () => {
    const cur = listenersByProject.get(projectId);
    if (!cur) return;
    cur.delete(fn);
    if (cur.size === 0) listenersByProject.delete(projectId);
  };
}

export function useSpatialSync(projectId: number): SpatialSyncState {
  const [state, setState] = useState<SpatialSyncState>(() => getSpatialSync(projectId));

  useEffect(() => {
    setState(getSpatialSync(projectId));
    return subscribeSpatialSync(projectId, setState);
  }, [projectId]);

  return state;
}

export function resetSpatialSync(projectId?: number): void {
  if (projectId === undefined) {
    stateByProject.clear();
    listenersByProject.clear();
    return;
  }
  stateByProject.delete(projectId);
  listenersByProject.delete(projectId);
}
