// 2D / 3D 图层显隐类型与标签单一真源（避免 FloorPlanRightDock 静态引入 Three.js）

export interface Layers2DVisibility {
  grid: boolean;
  massing: boolean;
  axes: boolean;
  dims: boolean;
  rooms: boolean;
  beams: boolean;
  slabVoids: boolean;
  annotations: boolean;
}

export const LAYERS_2D_LABELS: [keyof Layers2DVisibility, string][] = [
  ['grid', '网格'],
  ['massing', '体块'],
  ['axes', '轴网'],
  ['dims', '尺寸'],
  ['rooms', '房间'],
  ['beams', '梁'],
  ['slabVoids', '挑空'],
  ['annotations', '标注'],
];

export interface Layer3DVisibility {
  slabs: boolean;
  roof: boolean;
  walls: boolean;
  openings: boolean;
  columns: boolean;
  stairs: boolean;
  beams: boolean;
  axes: boolean;
}

export const LAYER_3D_LABELS: [keyof Layer3DVisibility, string][] = [
  ['slabs', '楼板'],
  ['roof', '屋顶'],
  ['walls', '墙'],
  ['openings', '门窗'],
  ['columns', '柱'],
  ['beams', '梁'],
  ['stairs', '梯'],
  ['axes', '轴网'],
];
