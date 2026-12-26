// 第 7 阶段分组模型与分图层图纸导出引擎：
// - 分组 3D OBJ（按 00_Slabs / 01_Walls / 02_Openings / 03_Columns / 04_Stairs 输出 g / o 分组，导入 Rhino/Blender/SketchUp 自动分层）
// - 分图层 AutoCAD DXF（R12 / AC1009，内置 A-GRID / A-MASS / A-WALL-CUT / A-WALL-LOW / A-DOOR / A-WIND / A-COLS / A-STAIR / A-ANNO 标准图层）
// - 2D 平面高清 PNG（白底 2× 高清光栅化导出）
import type * as THREE from 'three';
import {
  OPENING_KIND_META,
  computeCutElevation,
  computePlanBounds,
  evaluateOpeningCutStatus,
  evaluateStairFloorMode,
  evaluateWallCutStatus,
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
] as const;

export const DXF_LAYER_SPECS = [
  { name: 'A-GRID', color: 1 }, // 红：轴网与轴号
  { name: 'A-MASS', color: 8 }, // 灰：体块轮廓
  { name: 'A-WALL-CUT', color: 7 }, // 白/黑：被剖切墙体
  { name: 'A-WALL-LOW', color: 9 }, // 浅灰：矮墙/未剖到投影
  { name: 'A-DOOR', color: 30 }, // 橙：门开启扇与弧线
  { name: 'A-WIND', color: 4 }, // 青：窗三线与高窗
  { name: 'A-COLS', color: 5 }, // 蓝：结构柱与斜柱/侧拉柱
  { name: 'A-STAIR', color: 3 }, // 绿：楼梯间与踏步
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

/** 清理 OBJ 分组名，确保 Rhino / Blender / SketchUp / C4D 正确识别分组。 */
function sanitizeObjName(name: string): string {
  const clean = name.trim().replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '_');
  return clean || 'Unnamed';
}

/**
 * 将带层级命名的 Three.js 场景树序列化为分组 OBJ 文本。
 * 每个叶子 Mesh 会继承祖先 Group 路径作为 `g <LayerGroup>`，自身名称作为 `o <ObjectName>`。
 */
export function serializeGroupedObj(root: THREE.Object3D): string {
  root.updateMatrixWorld(true);
  const lines: string[] = [
    '# ArchAI Studio — Grouped Architectural 3D Model (Meters, Y-Up)',
    '# Groups: 00_Slabs / 01_Walls / 02_Openings / 03_Columns / 04_Stairs',
  ];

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
        lines.push(`g ${layerGroup}`);
        lines.push(`o ${objName}`);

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
  return `${lines.join('\n')}\n`;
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

function dxfRect(layer: string, x: number, y: number, w: number, d: number): string[] {
  return [
    dxfLine(layer, x, y, x + w, y),
    dxfLine(layer, x + w, y, x + w, y + d),
    dxfLine(layer, x + w, y + d, x, y + d),
    dxfLine(layer, x, y + d, x, y),
  ];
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

/** 生成分图层可直接在 AutoCAD / 天正 / Rhino 中编辑的建筑平面图 DXF（单位：米）。 */
export function buildGroupedFloorPlanDxf(
  massing: Massing | null,
  model: FloorPlanModel,
  levels: FloorLevelInfo[],
  currentFloor: number,
): string {
  const currentLevel = levels.find((l) => l.floor === currentFloor) ?? levels[0]!;
  const cutZ = computeCutElevation(currentLevel, model.cutOffsetM);
  const bounds = computePlanBounds(massing, model);
  const margin = Math.max(4, Math.min(8, Math.max(bounds.width, bounds.height) * 0.14));

  const layerTableEntries = DXF_LAYER_SPECS.map((spec) =>
    [
      '0', 'LAYER',
      '2', spec.name,
      '70', '0',
      '62', String(spec.color),
      '6', 'CONTINUOUS',
    ].join('\n'),
  ).join('\n');

  const entities: string[] = [];

  // 1) A-MASS：体块外轮廓
  for (const b of massing?.blocks ?? []) {
    entities.push(...dxfRect('A-MASS', b.ox, b.oy, b.mW, b.mD));
  }

  // 2) A-GRID：轴网线与轴号圆圈
  for (const axis of model.axes) {
    if (axis.orientation === 'vertical') {
      const yTop = bounds.minY - margin * 0.55;
      const yBot = bounds.maxY + margin * 0.55;
      entities.push(dxfLine('A-GRID', axis.coord, yTop + 0.9, axis.coord, yBot - 0.9));
      entities.push(dxfCircle('A-GRID', axis.coord, yTop, 0.9));
      entities.push(dxfText('A-GRID', axis.coord - 0.35, yTop + 0.3, 0.6, axis.label));
    } else {
      const xLeft = bounds.minX - margin * 0.55;
      const xRight = bounds.maxX + margin * 0.55;
      entities.push(dxfLine('A-GRID', xLeft + 0.9, axis.coord, xRight - 0.9, axis.coord));
      entities.push(dxfCircle('A-GRID', xLeft, axis.coord, 0.9));
      entities.push(dxfText('A-GRID', xLeft - 0.35, axis.coord + 0.3, 0.6, axis.label));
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
        dxfLine(layer, seg.x1 + nx * halfT, seg.y1 + ny * halfT, seg.x2 + nx * halfT, seg.y2 + ny * halfT),
      );
      entities.push(
        dxfLine(layer, seg.x1 - nx * halfT, seg.y1 - ny * halfT, seg.x2 - nx * halfT, seg.y2 - ny * halfT),
      );
      entities.push(
        dxfLine(layer, seg.x1 + nx * halfT, seg.y1 + ny * halfT, seg.x1 - nx * halfT, seg.y1 - ny * halfT),
      );
      entities.push(
        dxfLine(layer, seg.x2 + nx * halfT, seg.y2 + ny * halfT, seg.x2 - nx * halfT, seg.y2 - ny * halfT),
      );
    }

    entities.push(
      dxfText('A-ANNO', (wall.x1 + wall.x2) / 2, (wall.y1 + wall.y2) / 2 - 0.3, 0.45, `H=${wall.height}m`),
    );
  }

  // 4) A-DOOR & A-WIND：门窗图例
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
    const meta = OPENING_KIND_META[op.kind];

    if (meta.category === 'window') {
      entities.push(dxfLine('A-WIND', sx, sy, ex, ey));
      entities.push(dxfLine('A-WIND', sx + nx * 0.06, sy + ny * 0.06, ex + nx * 0.06, ey + ny * 0.06));
      entities.push(dxfLine('A-WIND', sx - nx * 0.06, sy - ny * 0.06, ex - nx * 0.06, ey - ny * 0.06));
    } else {
      // 门扇线段
      const dir = op.swingDir;
      entities.push(dxfLine('A-DOOR', sx, sy, sx + nx * dir * op.widthM, sy + ny * dir * op.widthM));
      // 门洞弦线（示意开启范围）
      entities.push(dxfLine('A-DOOR', sx + nx * dir * op.widthM, sy + ny * dir * op.widthM, ex, ey));
    }
  }

  // 5) A-COLS：结构柱
  for (const col of model.columns) {
    if (currentFloor < col.startFloor || currentFloor > col.endFloor) continue;
    const w = Math.max(0.3, col.widthMm / 1000);
    const d = Math.max(0.3, col.depthMm / 1000);
    if (col.shape === 'round') {
      entities.push(dxfCircle('A-COLS', col.x, col.y, Math.max(w, d) / 2));
    } else {
      entities.push(...dxfRect('A-COLS', col.x - w / 2, col.y - d / 2, w, d));
      if (col.shape === 'slanted' || col.shape === 'tie') {
        const dx = Number(col.slantDx ?? 0.9);
        const dy = Number(col.slantDy ?? 0.4);
        entities.push(dxfLine('A-COLS', col.x, col.y, col.x + dx, col.y + dy));
      }
    }
  }

  // 6) A-STAIR：楼梯间
  for (const stair of model.stairs) {
    const mode = evaluateStairFloorMode(stair, currentFloor);
    if (mode === 'hidden') continue;
    const x0 = stair.x - stair.width / 2;
    const y0 = stair.y - stair.depth / 2;
    entities.push(...dxfRect('A-STAIR', x0, y0, stair.width, stair.depth));
    entities.push(dxfLine('A-STAIR', stair.x, y0 + 1.1, stair.x, y0 + stair.depth - 1.1));
    for (let i = 0; i < 8; i++) {
      const ty = y0 + 1.2 + ((stair.depth - 2.4) / 8) * i;
      entities.push(dxfLine('A-STAIR', x0, ty, x0 + stair.width, ty));
    }
  }

  // 7) A-ANNO：图签标注
  entities.push(
    dxfText(
      'A-ANNO',
      bounds.minX,
      bounds.maxY + margin * 0.85,
      0.75,
      `${currentLevel.label} FLOOR PLAN · GB/T 50104 CUT +${cutZ.toFixed(2)}m`,
    ),
  );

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

/** 将 2D 分层 SVG 光栅化为 2400×1600 高清白底 PNG（带图签）并下载。 */
export async function exportSvgElementToPng(
  svgEl: SVGSVGElement,
  filename: string,
  titleText: string,
): Promise<void> {
  const width = 2400;
  const height = 1600;
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height - 96));

  const serialized = new XMLSerializer().serializeToString(clone);
  const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('SVG 光栅化失败'));
      image.src = url;
    });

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
  } finally {
    URL.revokeObjectURL(url);
  }
}
