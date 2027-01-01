// 第 7 阶段分组模型与分图层图纸导出引擎：
// - 分组 3D OBJ + 伴生 MTL 材质库（按 00_Slabs / 01_Walls / 02_Openings / 03_Columns / 04_Stairs 输出 g / o / usemtl，导入 Rhino/Blender/SketchUp 自动分层带材质）
// - 分图层 AutoCAD DXF（R12 / AC1009，内置 A-GRID / A-MASS / A-WALL-CUT / A-WALL-LOW / A-DOOR / A-WIND / A-COLS / A-STAIR / A-ANNO 标准图层，含真实门圆弧 ARC、L/T 异形柱与旋转角）
// - 2D 平面高清 PNG（白底 2400×1600 高清光栅化导出）
import type * as THREE from 'three';
import {
  OPENING_KIND_META,
  computeAxisDimensions,
  computeCutElevation,
  computePlanBounds,
  evaluateBeamVisible,
  evaluateOpeningCutStatus,
  evaluateRoomVisible,
  evaluateSlabVoidVisible,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
  getBlockFloorPolygonWorld,
  getSlabVoidCornersWorld,
  roomAreaSqm,
  splitWallByCutOpenings,
  wallLengthM,
  type FloorLevelInfo,
  type FloorPlanModel,
} from './floor-plan-model.js';
import type { Massing } from './types.js';

export const EXPORT_GROUP_SUMMARY = [
  '00_Slabs_楼板',
  '01_Walls_墙体（按承重/剪力/隔墙/幕墙/矮墙子分组）',
  '02_Openings_门窗（分 Doors_门 / Windows_窗）',
  '03_Columns_结构柱（按方/圆/L/T/斜柱/侧拉柱子分组）',
  '04_Stairs_楼梯间',
  '05_Beams_结构梁',
  '06_SlabVoids_挑空护栏',
] as const;

export const DXF_LAYER_SPECS = [
  { name: 'A-GRID', color: 1 }, // 红：轴网与轴号
  { name: 'A-MASS', color: 8 }, // 灰：体块轮廓
  { name: 'A-WALL-CUT', color: 7 }, // 白/黑：被剖切墙体
  { name: 'A-WALL-LOW', color: 9 }, // 浅灰：矮墙/未剖到投影
  { name: 'A-DOOR', color: 30 }, // 橙：门开启扇与圆弧
  { name: 'A-WIND', color: 4 }, // 青：窗三线与高窗
  { name: 'A-COLS', color: 5 }, // 蓝：结构柱与斜柱/侧拉柱
  { name: 'A-BEAM', color: 6 }, // 洋红：结构梁投影
  { name: 'A-VOID', color: 2 }, // 黄：楼板开洞/挑空
  { name: 'A-STAIR', color: 3 }, // 绿：楼梯间与踏步
  { name: 'A-DIMS', color: 2 }, // 黄：轴线尺寸链标注
  { name: 'A-ROOM', color: 7 }, // 白/黑：房间名称与面积标注
  { name: 'A-ANNO', color: 7 }, // 文字标注
] as const;

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadTextFile(content: string, filename: string, mime: string): void {
  triggerBlobDownload(new Blob([content], { type: mime }), filename);
}

/** 清理 OBJ 分组名与材质名，确保 Rhino / Blender / SketchUp / C4D 正确识别。 */
function sanitizeObjName(name: string): string {
  const clean = name.trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '_');
  return clean || 'Unnamed';
}

interface MaterialDef {
  name: string;
  r: number;
  g: number;
  b: number;
  opacity: number;
}

function extractMeshMaterial(mesh: THREE.Mesh, fallbackGroup: string): MaterialDef {
  const raw = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const std = raw as THREE.MeshStandardMaterial | undefined;
  const r = std?.color?.r ?? 0.65;
  const g = std?.color?.g ?? 0.68;
  const b = std?.color?.b ?? 0.72;
  const opacity = std?.transparent ? Math.max(0.15, Math.min(1, std.opacity ?? 0.5)) : 1;
  const name = `Mat_${sanitizeObjName(fallbackGroup)}`;
  return { name, r, g, b, opacity };
}

/**
 * 将带层级命名的 Three.js 场景树序列化为分组 OBJ + 伴生 MTL 材质库（零运行时 three 依赖）。
 * 每个叶子 Mesh 继承祖先 Group 路径作为 `g <LayerGroup>`，自身名称作为 `o <ObjectName>`，
 * 并通过 `usemtl` 绑定分层材质颜色与透明度。
 */
export function serializeGroupedObjWithMtl(
  root: THREE.Object3D,
  mtlFilename = 'model.mtl',
): { obj: string; mtl: string } {
  root.updateMatrixWorld(true);
  const lines: string[] = [
    '# ArchAI Studio — Grouped Architectural 3D Model (Meters, Y-Up)',
    '# Groups: 00_Slabs / 01_Walls / 02_Openings / 03_Columns / 04_Stairs',
    `mtllib ${mtlFilename}`,
  ];

  const materials = new Map<string, MaterialDef>();
  let vertexOffset = 1;

  const walk = (node: THREE.Object3D, groupPath: string[]) => {
    const nextPath =
      node !== root && node.name ? [...groupPath, sanitizeObjName(node.name)] : groupPath;

    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry) {
      const geo = mesh.geometry as THREE.BufferGeometry;
      const pos = geo.getAttribute('position');
      if (pos && pos.count >= 3) {
        const layerGroup =
          nextPath.length > 1 ? nextPath.slice(0, -1).join('__') : nextPath[0] || 'Default';
        const objName = sanitizeObjName(node.name || `Mesh_${vertexOffset}`);
        const matDef = extractMeshMaterial(mesh, layerGroup);
        if (!materials.has(matDef.name)) materials.set(matDef.name, matDef);

        lines.push(`g ${layerGroup}`);
        lines.push(`o ${objName}`);
        lines.push(`usemtl ${matDef.name}`);

        const e = node.matrixWorld.elements;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          const z = pos.getZ(i);
          const wx = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
          const wy = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
          const wz = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
          lines.push(`v ${wx.toFixed(4)} ${wy.toFixed(4)} ${wz.toFixed(4)}`);
        }

        const index = geo.getIndex();
        if (index) {
          for (let i = 0; i < index.count; i += 3) {
            const a = index.getX(i) + vertexOffset;
            const b = index.getX(i + 1) + vertexOffset;
            const c = index.getX(i + 2) + vertexOffset;
            lines.push(`f ${a} ${b} ${c}`);
          }
        } else {
          for (let i = 0; i < pos.count; i += 3) {
            const a = i + vertexOffset;
            const b = i + 1 + vertexOffset;
            const c = i + 2 + vertexOffset;
            lines.push(`f ${a} ${b} ${c}`);
          }
        }
        vertexOffset += pos.count;
      }
    }

    for (const child of node.children) {
      walk(child, nextPath);
    }
  };

  walk(root, []);

  const mtlLines: string[] = [
    '# ArchAI Studio — Architectural Layer Materials',
  ];
  for (const m of materials.values()) {
    mtlLines.push(
      `newmtl ${m.name}`,
      `Ka ${(m.r * 0.2).toFixed(4)} ${(m.g * 0.2).toFixed(4)} ${(m.b * 0.2).toFixed(4)}`,
      `Kd ${m.r.toFixed(4)} ${m.g.toFixed(4)} ${m.b.toFixed(4)}`,
      'Ks 0.0800 0.0800 0.0800',
      `d ${m.opacity.toFixed(3)}`,
      'illum 2',
      '',
    );
  }

  return {
    obj: `${lines.join('\n')}\n`,
    mtl: `${mtlLines.join('\n')}\n`,
  };
}

/** 仅返回分组 OBJ 文本（兼容纯 OBJ 序列化调用）。 */
export function serializeGroupedObj(root: THREE.Object3D): string {
  return serializeGroupedObjWithMtl(root).obj;
}

// ── 分图层 AutoCAD DXF（R12 / AC1009）生成器 ──
// CAD 坐标系 Y 轴朝北（向上），与 SVG Y 朝下相反，导出时自动做 Y 翻转 (-y) 保持南北方向一致。
function dxfLine(layer: string, x1: number, y1: number, x2: number, y2: number): string {
  return [
    '0', 'LINE',
    '8', layer,
    '10', x1.toFixed(4),
    '20', (-y1).toFixed(4),
    '30', '0.0',
    '11', x2.toFixed(4),
    '21', (-y2).toFixed(4),
    '31', '0.0',
  ].join('\n');
}

function dxfCircle(layer: string, cx: number, cy: number, r: number): string {
  return [
    '0', 'CIRCLE',
    '8', layer,
    '10', cx.toFixed(4),
    '20', (-cy).toFixed(4),
    '30', '0.0',
    '40', Math.max(0.05, r).toFixed(4),
  ].join('\n');
}

/** AutoCAD R12 标准逆时针圆弧 ARC（startDeg/endDeg 为 CAD 坐标系下角度 0~360°）。 */
function dxfArc(
  layer: string,
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  const norm = (deg: number) => ((deg % 360) + 360) % 360;
  return [
    '0', 'ARC',
    '8', layer,
    '10', cx.toFixed(4),
    '20', (-cy).toFixed(4),
    '30', '0.0',
    '40', Math.max(0.05, r).toFixed(4),
    '50', norm(startDeg).toFixed(2),
    '51', norm(endDeg).toFixed(2),
  ].join('\n');
}

function dxfPolygon(layer: string, pts: [number, number][]): string[] {
  const out: string[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    out.push(dxfLine(layer, a[0], a[1], b[0], b[1]));
  }
  return out;
}

function dxfRect(layer: string, x: number, y: number, w: number, d: number): string[] {
  return dxfPolygon(layer, [
    [x, y],
    [x + w, y],
    [x + w, y + d],
    [x, y + d],
  ]);
}

function dxfText(layer: string, x: number, y: number, height: number, text: string): string {
  return [
    '0', 'TEXT',
    '8', layer,
    '10', x.toFixed(4),
    '20', (-y).toFixed(4),
    '30', '0.0',
    '40', height.toFixed(3),
    '1', text,
  ].join('\n');
}

function rot2D(cx: number, cy: number, lx: number, ly: number, rotDeg: number): [number, number] {
  if (!rotDeg) return [cx + lx, cy + ly];
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cx + lx * cos - ly * sin, cy + lx * sin + ly * cos];
}

/** 计算从中心指向目标点在 CAD 坐标系（Y 翻转后）下的角度（度） */
function cadAngleDeg(cx: number, cy: number, px: number, py: number): number {
  return (Math.atan2(-(py - cy), px - cx) * 180) / Math.PI;
}

/** 在 CAD 中绘制 90° 门开启圆弧（自动保证走 90° 劣弧而非 270° 优弧） */
function dxfQuarterDoorArc(
  layer: string,
  hingeX: number,
  hingeY: number,
  tipX: number,
  tipY: number,
  closedX: number,
  closedY: number,
  r: number,
): string {
  const a1 = ((cadAngleDeg(hingeX, hingeY, tipX, tipY) % 360) + 360) % 360;
  const a2 = ((cadAngleDeg(hingeX, hingeY, closedX, closedY) % 360) + 360) % 360;
  const ccwDiff = ((a2 - a1) + 360) % 360;
  if (ccwDiff <= 180) return dxfArc(layer, hingeX, hingeY, r, a1, a2);
  return dxfArc(layer, hingeX, hingeY, r, a2, a1);
}

function buildSingleFloorPlanDxfEntities(
  massing: Massing | null,
  model: FloorPlanModel,
  levels: FloorLevelInfo[],
  currentFloor: number,
  bounds: ReturnType<typeof computePlanBounds>,
  margin: number,
  ox = 0,
  oy = 0,
): string[] {
  const currentLevel = levels.find((l) => l.floor === currentFloor) ?? levels[0]!;
  const cutZ = computeCutElevation(currentLevel, model.cutOffsetM);
  const entities: string[] = [];
  const tx = (x: number) => x + ox;
  const ty = (y: number) => y + oy;

  // 1) A-MASS：体块外轮廓（按当前层真实多边形与旋转角输出）
  for (const b of massing?.blocks ?? []) {
    const poly = getBlockFloorPolygonWorld(b, Math.max(0, currentFloor - 1));
    if (poly.length >= 3) {
      entities.push(...dxfPolygon('A-MASS', poly.map((p) => [tx(p.x), ty(p.y)] as [number, number])));
    } else {
      entities.push(...dxfRect('A-MASS', tx(b.ox), ty(b.oy), b.mW, b.mD));
    }
  }

  // 2) A-GRID：轴网线与轴号圆圈
  for (const axis of model.axes) {
    if (axis.orientation === 'vertical') {
      const yTop = bounds.minY - margin * 0.55;
      const yBot = bounds.maxY + margin * 0.55;
      entities.push(dxfLine('A-GRID', tx(axis.coord), ty(yTop + 0.9), tx(axis.coord), ty(yBot - 0.9)));
      entities.push(dxfCircle('A-GRID', tx(axis.coord), ty(yTop), 0.9));
      entities.push(dxfText('A-GRID', tx(axis.coord - 0.35), ty(yTop + 0.3), 0.6, axis.label));
    } else {
      const xLeft = bounds.minX - margin * 0.55;
      const xRight = bounds.maxX + margin * 0.55;
      entities.push(dxfLine('A-GRID', tx(xLeft + 0.9), ty(axis.coord), tx(xRight - 0.9), ty(axis.coord)));
      entities.push(dxfCircle('A-GRID', tx(xLeft), ty(axis.coord), 0.9));
      entities.push(dxfText('A-GRID', tx(xLeft - 0.35), ty(axis.coord + 0.3), 0.6, axis.label));
    }
  }

  // 2.5) A-DIMS：GB/T 50104 轴线尺寸标注链（分跨 mm + 总长 mm）
  const axisDims = computeAxisDimensions(model.axes);
  if (axisDims.vertical.spans.length > 0) {
    const dimY1 = bounds.minY - margin * 0.55 - 2.1;
    const dimY2 = bounds.minY - margin * 0.55 - 3.6;
    for (const seg of axisDims.vertical.spans) {
      entities.push(dxfLine('A-DIMS', tx(seg.start), ty(dimY1), tx(seg.end), ty(dimY1)));
      entities.push(dxfLine('A-DIMS', tx(seg.start), ty(dimY1 - 0.3), tx(seg.start), ty(dimY1 + 0.3)));
      entities.push(dxfLine('A-DIMS', tx(seg.end), ty(dimY1 - 0.3), tx(seg.end), ty(dimY1 + 0.3)));
      entities.push(dxfText('A-DIMS', tx(seg.mid - 0.6), ty(dimY1 - 0.25), 0.45, String(seg.lengthMm)));
    }
    if (axisDims.vertical.total && axisDims.vertical.spans.length >= 2) {
      const tot = axisDims.vertical.total;
      entities.push(dxfLine('A-DIMS', tx(tot.start), ty(dimY2), tx(tot.end), ty(dimY2)));
      entities.push(dxfLine('A-DIMS', tx(tot.start), ty(dimY2 - 0.3), tx(tot.start), ty(dimY2 + 0.3)));
      entities.push(dxfLine('A-DIMS', tx(tot.end), ty(dimY2 - 0.3), tx(tot.end), ty(dimY2 + 0.3)));
      entities.push(dxfText('A-DIMS', tx(tot.mid - 0.8), ty(dimY2 - 0.25), 0.5, String(tot.lengthMm)));
    }
  }
  if (axisDims.horizontal.spans.length > 0) {
    const dimX1 = bounds.minX - margin * 0.55 - 2.1;
    const dimX2 = bounds.minX - margin * 0.55 - 3.8;
    for (const seg of axisDims.horizontal.spans) {
      entities.push(dxfLine('A-DIMS', tx(dimX1), ty(seg.start), tx(dimX1), ty(seg.end)));
      entities.push(dxfLine('A-DIMS', tx(dimX1 - 0.3), ty(seg.start), tx(dimX1 + 0.3), ty(seg.start)));
      entities.push(dxfLine('A-DIMS', tx(dimX1 - 0.3), ty(seg.end), tx(dimX1 + 0.3), ty(seg.end)));
      entities.push(dxfText('A-DIMS', tx(dimX1 - 1.4), ty(seg.mid + 0.15), 0.45, String(seg.lengthMm)));
    }
    if (axisDims.horizontal.total && axisDims.horizontal.spans.length >= 2) {
      const tot = axisDims.horizontal.total;
      entities.push(dxfLine('A-DIMS', tx(dimX2), ty(tot.start), tx(dimX2), ty(tot.end)));
      entities.push(dxfLine('A-DIMS', tx(dimX2 - 0.3), ty(tot.start), tx(dimX2 + 0.3), ty(tot.start)));
      entities.push(dxfLine('A-DIMS', tx(dimX2 - 0.3), ty(tot.end), tx(dimX2 + 0.3), ty(tot.end)));
      entities.push(dxfText('A-DIMS', tx(dimX2 - 1.6), ty(tot.mid + 0.15), 0.5, String(tot.lengthMm)));
    }
  }

  // 3) A-WALL-CUT & A-WALL-LOW：双线墙体（按门窗自动打断）
  const openings = model.openings ?? [];
  const wallById = new Map(model.walls.map((w) => [w.id, w]));
  for (const wall of model.walls) {
    const status = evaluateWallCutStatus(wall, currentFloor, model.cutOffsetM, levels);
    if (status === 'hidden') continue;
    const layer = status === 'cut' ? 'A-WALL-CUT' : 'A-WALL-LOW';
    const halfT = Math.max(0.06, wall.thicknessMm / 2000);
    const len = wallLengthM(wall);
    if (len < 0.05) continue;
    const nx = -(wall.y2 - wall.y1) / len;
    const ny = (wall.x2 - wall.x1) / len;

    const segs =
      status === 'cut'
        ? splitWallByCutOpenings(wall, openings, currentFloor, model.cutOffsetM, levels)
        : [{ x1: wall.x1, y1: wall.y1, x2: wall.x2, y2: wall.y2 }];

    for (const seg of segs) {
      entities.push(
        dxfLine(
          layer,
          tx(seg.x1 + nx * halfT),
          ty(seg.y1 + ny * halfT),
          tx(seg.x2 + nx * halfT),
          ty(seg.y2 + ny * halfT),
        ),
      );
      entities.push(
        dxfLine(
          layer,
          tx(seg.x1 - nx * halfT),
          ty(seg.y1 - ny * halfT),
          tx(seg.x2 - nx * halfT),
          ty(seg.y2 - ny * halfT),
        ),
      );
      entities.push(
        dxfLine(
          layer,
          tx(seg.x1 + nx * halfT),
          ty(seg.y1 + ny * halfT),
          tx(seg.x1 - nx * halfT),
          ty(seg.y1 - ny * halfT),
        ),
      );
      entities.push(
        dxfLine(
          layer,
          tx(seg.x2 + nx * halfT),
          ty(seg.y2 + ny * halfT),
          tx(seg.x2 - nx * halfT),
          ty(seg.y2 - ny * halfT),
        ),
      );
    }

    entities.push(
      dxfText('A-ANNO', tx((wall.x1 + wall.x2) / 2), ty((wall.y1 + wall.y2) / 2 - 0.3), 0.45, `H=${wall.height}m`),
    );
  }

  // 4) A-DOOR & A-WIND：门窗规范图例（标准 90° ARC 圆弧门 / 双开门 / 推拉门 / 三线窗 / 高窗）
  for (const op of openings) {
    const wall = wallById.get(op.wallId);
    if (!wall) continue;
    const status = evaluateOpeningCutStatus(op, wall, currentFloor, model.cutOffsetM, levels);
    if (status === 'hidden') continue;
    const len = wallLengthM(wall);
    if (len < 0.05) continue;
    const ux = (wall.x2 - wall.x1) / len;
    const uy = (wall.y2 - wall.y1) / len;
    const nx = -uy;
    const ny = ux;
    const half = op.widthM / 2;
    const sx = wall.x1 + ux * (op.offsetM - half);
    const sy = wall.y1 + uy * (op.offsetM - half);
    const ex = wall.x1 + ux * (op.offsetM + half);
    const ey = wall.y1 + uy * (op.offsetM + half);
    const mx = (sx + ex) / 2;
    const my = (sy + ey) / 2;
    const meta = OPENING_KIND_META[op.kind];

    if (status === 'above-cut') {
      const halfT = Math.max(0.06, wall.thicknessMm / 2000);
      entities.push(
        ...dxfPolygon('A-WIND', [
          [tx(sx + nx * halfT), ty(sy + ny * halfT)],
          [tx(ex + nx * halfT), ty(ey + ny * halfT)],
          [tx(ex - nx * halfT), ty(ey - ny * halfT)],
          [tx(sx - nx * halfT), ty(sy - ny * halfT)],
        ]),
      );
      entities.push(dxfText('A-ANNO', tx(mx), ty(my - 0.25), 0.38, 'HIGH-W'));
    } else if (meta.category === 'window') {
      entities.push(dxfLine('A-WIND', tx(sx), ty(sy), tx(ex), ty(ey)));
      entities.push(dxfLine('A-WIND', tx(sx + nx * 0.06), ty(sy + ny * 0.06), tx(ex + nx * 0.06), ty(ey + ny * 0.06)));
      entities.push(dxfLine('A-WIND', tx(sx - nx * 0.06), ty(sy - ny * 0.06), tx(ex - nx * 0.06), ty(ey - ny * 0.06)));
    } else if (op.kind === 'sliding-door') {
      entities.push(
        dxfLine(
          'A-DOOR',
          tx(sx + nx * 0.04),
          ty(sy + ny * 0.04),
          tx(mx + ux * 0.08 + nx * 0.04),
          ty(my + uy * 0.08 + ny * 0.04),
        ),
      );
      entities.push(
        dxfLine(
          'A-DOOR',
          tx(mx - ux * 0.08 - nx * 0.04),
          ty(my - uy * 0.08 - ny * 0.04),
          tx(ex - nx * 0.04),
          ty(ey - ny * 0.04),
        ),
      );
    } else if (op.kind === 'double-door') {
      const dir = op.swingDir;
      const tipLX = sx + nx * dir * half;
      const tipLY = sy + ny * dir * half;
      const tipRX = ex + nx * dir * half;
      const tipRY = ey + ny * dir * half;
      entities.push(dxfLine('A-DOOR', tx(sx), ty(sy), tx(tipLX), ty(tipLY)));
      entities.push(dxfQuarterDoorArc('A-DOOR', tx(sx), ty(sy), tx(tipLX), ty(tipLY), tx(mx), ty(my), half));
      entities.push(dxfLine('A-DOOR', tx(ex), ty(ey), tx(tipRX), ty(tipRY)));
      entities.push(dxfQuarterDoorArc('A-DOOR', tx(ex), ty(ey), tx(tipRX), ty(tipRY), tx(mx), ty(my), half));
    } else {
      const dir = op.swingDir;
      const tipX = sx + nx * dir * op.widthM;
      const tipY = sy + ny * dir * op.widthM;
      entities.push(dxfLine('A-DOOR', tx(sx), ty(sy), tx(tipX), ty(tipY)));
      entities.push(dxfQuarterDoorArc('A-DOOR', tx(sx), ty(sy), tx(tipX), ty(tipY), tx(ex), ty(ey), op.widthM));
    }
  }

  // 5) A-COLS：结构柱（完整支持圆柱、L形/T形异形柱、斜柱、侧拉柱与旋转角）
  for (const col of model.columns) {
    if (currentFloor < col.startFloor || currentFloor > col.endFloor) continue;
    const w = Math.max(0.3, col.widthMm / 1000);
    const d = Math.max(0.3, col.depthMm / 1000);
    if (col.shape === 'round') {
      entities.push(dxfCircle('A-COLS', tx(col.x), ty(col.y), Math.max(w, d) / 2));
    } else if (col.shape === 'l-shape') {
      const arm = Math.max(0.18, w * 0.42);
      const localPts: [number, number][] = [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, -d / 2 + arm],
        [-w / 2 + arm, -d / 2 + arm],
        [-w / 2 + arm, d / 2],
        [-w / 2, d / 2],
      ];
      entities.push(
        ...dxfPolygon('A-COLS', localPts.map(([lx, ly]) => rot2D(tx(col.x), ty(col.y), lx, ly, col.rotDeg))),
      );
    } else if (col.shape === 't-shape') {
      const arm = Math.max(0.18, w * 0.36);
      const localPts: [number, number][] = [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, -d / 2 + arm],
        [arm / 2, -d / 2 + arm],
        [arm / 2, d / 2],
        [-arm / 2, d / 2],
        [-arm / 2, -d / 2 + arm],
        [-w / 2, -d / 2 + arm],
      ];
      entities.push(
        ...dxfPolygon('A-COLS', localPts.map(([lx, ly]) => rot2D(tx(col.x), ty(col.y), lx, ly, col.rotDeg))),
      );
    } else {
      const localPts: [number, number][] = [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, d / 2],
        [-w / 2, d / 2],
      ];
      entities.push(
        ...dxfPolygon('A-COLS', localPts.map(([lx, ly]) => rot2D(tx(col.x), ty(col.y), lx, ly, col.rotDeg))),
      );
      if (col.shape === 'slanted' || col.shape === 'tie') {
        const dx = Number(col.slantDx ?? 0.9);
        const dy = Number(col.slantDy ?? 0.4);
        entities.push(dxfLine('A-COLS', tx(col.x), ty(col.y), tx(col.x + dx), ty(col.y + dy)));
      }
    }
  }

  // 6) A-STAIR：楼梯间（完整支持双跑 / 剪刀梯 / 旋转楼梯与旋转角）
  for (const stair of model.stairs) {
    const mode = evaluateStairFloorMode(stair, currentFloor);
    if (mode === 'hidden') continue;
    const hw = stair.width / 2;
    const hd = stair.depth / 2;
    if (stair.kind === 'spiral' || stair.kind === 'curved') {
      const isCurved = stair.kind === 'curved';
      const r = Math.max(0.5, Math.min(hw, hd));
      const rIn = isCurved ? Math.max(0.35, r * 0.44) : 0.18;
      const steps = isCurved ? 12 : 16;
      const sweep = isCurved ? Math.PI : Math.PI * 2;
      entities.push(dxfCircle('A-STAIR', tx(stair.x), ty(stair.y), r));
      entities.push(dxfCircle('A-STAIR', tx(stair.x), ty(stair.y), rIn));
      for (let i = 0; i < steps; i += 1) {
        const ang = (i / steps) * sweep;
        entities.push(
          dxfLine(
            'A-STAIR',
            tx(stair.x + Math.cos(ang) * rIn),
            ty(stair.y + Math.sin(ang) * rIn),
            tx(stair.x + Math.cos(ang) * r),
            ty(stair.y + Math.sin(ang) * r),
          ),
        );
      }
      entities.push(dxfText('A-ANNO', tx(stair.x - 0.7), ty(stair.y + r + 0.65), 0.42, isCurved ? 'CURVED' : 'SPIRAL'));
      continue;
    }
    const box: [number, number][] = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ];
    entities.push(
      ...dxfPolygon('A-STAIR', box.map(([lx, ly]) => rot2D(tx(stair.x), ty(stair.y), lx, ly, stair.rotDeg))),
    );
    const dividerStart = stair.kind === 'scissor' ? -hd : -hd + 1.1;
    const dividerEnd = stair.kind === 'scissor' ? hd : hd - 1.1;
    const [m1x, m1y] = rot2D(tx(stair.x), ty(stair.y), 0, dividerStart, stair.rotDeg);
    const [m2x, m2y] = rot2D(tx(stair.x), ty(stair.y), 0, dividerEnd, stair.rotDeg);
    entities.push(dxfLine('A-STAIR', m1x, m1y, m2x, m2y));
    const stepCount = stair.kind === 'scissor' ? 10 : 8;
    const treadStart = stair.kind === 'scissor' ? -hd + 0.4 : -hd + 1.2;
    const treadSpan = stair.kind === 'scissor' ? stair.depth - 0.8 : stair.depth - 2.4;
    for (let i = 0; i < stepCount; i++) {
      const ly = treadStart + (treadSpan / stepCount) * i;
      const [p1x, p1y] = rot2D(tx(stair.x), ty(stair.y), -hw, ly, stair.rotDeg);
      const [p2x, p2y] = rot2D(tx(stair.x), ty(stair.y), hw, ly, stair.rotDeg);
      entities.push(dxfLine('A-STAIR', p1x, p1y, p2x, p2y));
    }
  }

  // 6.5) A-BEAM：结构梁双线投影
  for (const bm of model.beams ?? []) {
    if (!evaluateBeamVisible(bm, currentFloor)) continue;
    const len = wallLengthM(bm);
    if (len < 0.05) continue;
    const halfW = Math.max(0.08, bm.widthMm / 2000);
    const nx = -(bm.y2 - bm.y1) / len;
    const ny = (bm.x2 - bm.x1) / len;
    entities.push(
      dxfLine('A-BEAM', tx(bm.x1 + nx * halfW), ty(bm.y1 + ny * halfW), tx(bm.x2 + nx * halfW), ty(bm.y2 + ny * halfW)),
      dxfLine('A-BEAM', tx(bm.x1 - nx * halfW), ty(bm.y1 - ny * halfW), tx(bm.x2 - nx * halfW), ty(bm.y2 - ny * halfW)),
    );
  }

  // 6.6) A-VOID：楼板洞口 / 挑空（GB/T 50104 矩形 + 对角交叉线）
  for (const sv of model.slabVoids ?? []) {
    if (!evaluateSlabVoidVisible(sv, currentFloor)) continue;
    const corners = getSlabVoidCornersWorld(sv);
    if (corners.length === 4) {
      entities.push(...dxfPolygon('A-VOID', corners.map((p) => [tx(p.x), ty(p.y)] as [number, number])));
      entities.push(dxfLine('A-VOID', tx(corners[0]!.x), ty(corners[0]!.y), tx(corners[2]!.x), ty(corners[2]!.y)));
      entities.push(dxfLine('A-VOID', tx(corners[1]!.x), ty(corners[1]!.y), tx(corners[3]!.x), ty(corners[3]!.y)));
    }
  }

  // 6.7) A-ROOM：房间功能区与面积标注
  for (const rm of model.rooms ?? []) {
    if (!evaluateRoomVisible(rm, currentFloor)) continue;
    const hw = Math.max(0.5, rm.width) / 2;
    const hd = Math.max(0.5, rm.depth) / 2;
    entities.push(...dxfRect('A-ROOM', tx(rm.x - hw), ty(rm.y - hd), hw * 2, hd * 2));
    entities.push(dxfText('A-ROOM', tx(rm.x - 1.2), ty(rm.y - 0.2), 0.55, rm.name || '房间'));
    entities.push(dxfText('A-ROOM', tx(rm.x - 1.2), ty(rm.y + 0.65), 0.42, `${roomAreaSqm(rm)}m2`));
  }

  // 7) A-ANNO：图签标注
  entities.push(
    dxfText(
      'A-ANNO',
      tx(bounds.minX),
      ty(bounds.maxY + margin * 0.85),
      0.75,
      `${currentLevel.label} FLOOR PLAN · GB/T 50104 CUT +${cutZ.toFixed(2)}m`,
    ),
  );

  return entities;
}

function wrapFloorPlanDxf(entities: string[]): string {
  const layerTableEntries = DXF_LAYER_SPECS.map((spec) =>
    [
      '0', 'LAYER',
      '2', spec.name,
      '70', '0',
      '62', String(spec.color),
      '6', 'CONTINUOUS',
    ].join('\n'),
  ).join('\n');

  return [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER',
    '1', 'AC1009',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE',
    '2', 'LAYER',
    '70', String(DXF_LAYER_SPECS.length),
    layerTableEntries,
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    ...entities,
    '0', 'ENDSEC',
    '0', 'EOF',
    '',
  ].join('\n');
}

/** 生成分图层可直接在 AutoCAD / 天正 / Rhino 中编辑的建筑平面图 DXF（单位：米）。 */
export function buildGroupedFloorPlanDxf(
  massing: Massing | null,
  model: FloorPlanModel,
  levels: FloorLevelInfo[],
  currentFloor: number,
): string {
  const bounds = computePlanBounds(massing, model);
  const margin = Math.max(4, Math.min(8, Math.max(bounds.width, bounds.height) * 0.14));
  return wrapFloorPlanDxf(
    buildSingleFloorPlanDxfEntities(massing, model, levels, currentFloor, bounds, margin, 0, 0),
  );
}

/** 将整栋所有楼层按横向图框排布导出为单份合图 AutoCAD .DXF（GB/T 50104 图框 + 指北针 + 图签）。 */
export function buildMultiFloorSheetDxf(
  massing: Massing | null,
  model: FloorPlanModel,
  levels: FloorLevelInfo[],
  projectName?: string,
): string {
  const bounds = computePlanBounds(massing, model);
  const margin = Math.max(4, Math.min(8, Math.max(bounds.width, bounds.height) * 0.14));
  const frameLeft = bounds.minX - margin - 4;
  const frameBottom = bounds.minY - margin - 5;
  const sheetW = bounds.width + margin * 2 + 8;
  const sheetH = bounds.height + margin * 2 + 8;
  const pitchX = sheetW + 8;
  const labelPrefix = projectName?.trim() ? `${projectName.trim()} · ` : '';
  const allEntities: string[] = [];

  for (let i = 0; i < levels.length; i += 1) {
    const lv = levels[i]!;
    const ox = i * pitchX;
    const cutZ = computeCutElevation(lv, model.cutOffsetM);
    const fx = frameLeft + ox;
    const fy = frameBottom;

    // 外图框 + 底部标题栏
    allEntities.push(...dxfRect('A-ANNO', fx, fy, sheetW, sheetH));
    allEntities.push(dxfLine('A-ANNO', fx, fy + 2.6, fx + sheetW, fy + 2.6));
    allEntities.push(
      dxfText(
        'A-ANNO',
        fx + 1.2,
        fy + 0.9,
        0.7,
        `${labelPrefix}${lv.label} FLOOR PLAN · ELEV ${lv.elev === 0 ? '±0.000' : `+${lv.elev.toFixed(3)}`} · CUT +${cutZ.toFixed(2)}m · SCALE 1:100`,
      ),
    );

    // 右上角指北针
    const nx = fx + sheetW - 2.6;
    const ny = fy + sheetH - 2.8;
    allEntities.push(dxfCircle('A-ANNO', nx, ny, 0.95));
    allEntities.push(dxfLine('A-ANNO', nx, ny - 0.85, nx, ny + 0.95));
    allEntities.push(dxfLine('A-ANNO', nx, ny + 0.95, nx - 0.35, ny + 0.3));
    allEntities.push(dxfLine('A-ANNO', nx, ny + 0.95, nx + 0.35, ny + 0.3));
    allEntities.push(dxfText('A-ANNO', nx - 0.25, ny + 1.25, 0.55, 'N'));

    allEntities.push(
      ...buildSingleFloorPlanDxfEntities(massing, model, levels, lv.floor, bounds, margin, ox, 0),
    );
  }

  return wrapFloorPlanDxf(allEntities);
}

/** 将 2D 分层 SVG 规范化序列化（自动剥离编辑辅助叠加层，并可选复位满幅 viewBox）。 */
export function serializeLayeredSvg(
  svgEl: SVGSVGElement,
  dims?: { width: number; height: number },
  fullViewBox?: string,
): string {
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll('[data-editor-overlay="true"]').forEach((node) => node.remove());
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  if (fullViewBox) clone.setAttribute('viewBox', fullViewBox);
  if (dims) {
    clone.setAttribute('width', String(dims.width));
    clone.setAttribute('height', String(dims.height));
  }
  return new XMLSerializer().serializeToString(clone);
}

function loadImageWithTimeout(src: string, timeoutMs: number): Promise<HTMLImageElement> {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('SVG 图像解码超时'));
    }, timeoutMs);
    image.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error('SVG 光栅化失败'));
    };
    image.src = src;
  });
}

async function loadSvgImage(serialized: string, timeoutMs = 8000): Promise<HTMLImageElement> {
  const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(svgBlob);
  try {
    return await loadImageWithTimeout(blobUrl, timeoutMs);
  } catch {
    // 部分受限 WebView/CSP 禁止 Image 加载 blob: URL，自动降级为 UTF-8 Data URL
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;
    return await loadImageWithTimeout(dataUrl, timeoutMs);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/** 将 2D 分层 SVG 光栅化为 2400×1600 高清白底 PNG（带图签，自动剔除编辑手柄并复位满幅视野）。 */
export async function exportSvgElementToPng(
  svgEl: SVGSVGElement,
  filename: string,
  titleText: string,
  fullViewBox?: string,
): Promise<void> {
  const width = 2400;
  const height = 1600;
  const serialized = serializeLayeredSvg(svgEl, { width, height: height - 96 }, fullViewBox);
  const img = await loadSvgImage(serialized, 8000);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D 画布上下文');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height - 96);

  // 底部建筑规范图签栏
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, height - 96, width, 96);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, height - 96);
  ctx.lineTo(width, height - 96);
  ctx.stroke();

  ctx.fillStyle = '#0f172a';
  ctx.font = '600 30px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
  ctx.fillText(titleText, 48, height - 38);

  const pngBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG 编码失败'));
    }, 'image/png');
  });
  triggerBlobDownload(pngBlob, filename);
}
