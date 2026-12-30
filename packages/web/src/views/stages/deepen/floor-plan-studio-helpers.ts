// FloorPlanStudio 共享类型与纯坐标辅助函数
import type {
  AxisLine,
  FloorPlanModel,
  PlanBeam,
  PlanColumn,
  PlanOpening,
  PlanRoom,
  PlanSlabVoid,
  PlanSnapKind,
  PlanStair,
  PlanWall,
  StairResizeHandle,
} from '../../../lib/floor-plan-model.js';

export type ToolMode =
  | 'select'
  | 'wall'
  | 'opening'
  | 'column'
  | 'beam'
  | 'slab-void'
  | 'stair'
  | 'room'
  | 'measure';

export type ViewMode = '2d' | 'split' | '3d';
export type SnapStepOption = 0 | 0.1 | 0.25 | 0.5;
export type OpenMenu = 'none' | 'quick-build' | 'export' | 'layers-2d' | 'snap';

export interface PlanDragState {
  type:
    | 'wall'
    | 'wall-p1'
    | 'wall-p2'
    | 'beam'
    | 'beam-p1'
    | 'beam-p2'
    | 'opening'
    | 'column'
    | 'stair'
    | 'stair-resize'
    | 'slab-void'
    | 'room'
    | 'axis';
  id: string;
  startX: number;
  startY: number;
  orig: PlanWall | PlanOpening | PlanColumn | PlanStair | PlanBeam | PlanSlabVoid | PlanRoom | AxisLine;
  origModel?: FloorPlanModel;
  resizeHandle?: StairResizeHandle;
  snapshotPushed: boolean;
}

export const SNAP_META: Record<PlanSnapKind, { label: string; color: string }> = {
  endpoint: { label: '端点', color: '#2563eb' },
  column: { label: '柱心', color: '#7c3aed' },
  axis: { label: '轴交', color: '#06b6d4' },
  midpoint: { label: '中点', color: '#10b981' },
  'wall-line': { label: '墙线', color: '#d97706' },
};

export function snapCoord(val: number, step: number): number {
  if (step <= 0) return Math.round(val * 100) / 100;
  return Math.round(val / step) * step;
}

/** 按 Shift 时将目标点约束到相对起点的 0° / 45° / 90° 方向 */
export function constrainAngle45(x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.05) return { x: x2, y: y2 };
  const angle = Math.atan2(dy, dx);
  const snappedAngle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: Math.round((x1 + Math.cos(snappedAngle) * dist) * 100) / 100,
    y: Math.round((y1 + Math.sin(snappedAngle) * dist) * 100) / 100,
  };
}
