// DXF R2000 导出：2D 平面图。
//
// **分工**（2026-12-02 定，见 docs/research/2026-11-17-export-formats.md）：
//   DXF  → 平面图。每个构件一个闭合 LWPOLYLINE，z 恒 0，按「类型-楼层」分图层。
//   IFC  → 三维体量（ExtrudedAreaSolid），能被 BIM 当实体读。
//   .3dm → 三维 Brep。
//
// 为什么不用 3DFACE 在 DXF 里表达体块：DXF 里唯一的真实体是 3DSOLID，而它带 ACIS
// 私有数据（SAT/SAB），零依赖写不出来。3DFACE 画出来的只是「一堆面片」，
// 在 CAD 里不能布尔、不能算体积，等于用一个看起来像三维的东西替代了三维。
// 与其在两个格式里都做半套，不如让每个格式只做它擅长的事。
//
// 一条硬要求：LWPOLYLINE 必须带 100 AcDbEntity 与 100 AcDbPolyline 两个子类标记。
// 少写任一个，AutoCAD 能容忍，ezdxf 直接报 missing 'AcDbPolyline' subclass。
import { footprintOf, floorsOf, type MassingBlock } from '../geometry/massing.js';
import type { XY } from '../site/geometry.js';

/**
 * 图层命名：A-MASS-<楼层> / A-SLAB-<楼层> / A-SITE。
 *
 * 按楼层分层是必须的：四个楼板的矩形在 z=0 是重叠的，不分层平面图没法看。
 * 前缀 A- 是建筑图层惯例（A = Architecture），方便在 CAD 里按前缀批量筛选。
 */
const LAYER_MASS = 'A-MASS';
const LAYER_SLAB = 'A-SLAB';
const LAYER_SITE = 'A-SITE';

// 米 -> 毫米。DXF 的 $INSUNITS=6 表示毫米，所以坐标要按毫米写。
const MM = 1000;
const num = (v: number): string => (Math.round((Number(v) || 0) * MM * 10000) / 10000).toFixed(4);

const pair = (code: string | number, value: string | number): string => `${code}\n${value}`;

function header(layers: readonly string[]): string {
  // LAYER 表的 70 组是「本表有多少条记录」，必须与实际条数一致，
  // 否则 AutoCAD 会认为表被截断而忽略后续图层。
  const parts = [
    pair(0, 'SECTION'), pair(2, 'HEADER'),
    pair(9, '$ACADVER'), pair(1, 'AC1015'),
    pair(9, '$INSUNITS'), pair(70, 6), // 6 = 毫米
    pair(9, '$MEASUREMENT'), pair(70, 1), // 公制
    pair(0, 'ENDSEC'),
    pair(0, 'SECTION'), pair(2, 'TABLES'),
    // R2000 的 TABLE 头必须有 handle(5) 与 owner(330)。
    // 缺了 AutoCAD 能容忍（它会自己补），但 ezdxf 会记一条 audit fix ——
    // 那就是「文件不干净」的证据，严格的解析器可能直接拒。
    pair(0, 'TABLE'), pair(2, 'LAYER'), pair(5, '2'), pair(330, '0'), pair(100, 'AcDbSymbolTable'),
    pair(70, layers.length),
  ];
  // 每条 LAYER 记录都需要自己的 handle(5)、owner(330) 与子类标记 100 AcDbSymbolTableRecord + 100 AcDbLayerTableRecord。
  // handle 从 0x10 起顺排，避开表头用的 0x2。
  const record = (name: string, color: number, handle: number): string =>
    [
      pair(0, 'LAYER'),
      pair(5, handle.toString(16).toUpperCase()),
      pair(330, '2'),
      pair(100, 'AcDbSymbolTableRecord'),
      pair(100, 'AcDbLayerTableRecord'),
      pair(2, name),
      pair(70, 0),
      pair(62, color),
      pair(6, 'CONTINUOUS'),
    ].join('\n');

  // 0 层是 DXF 的保留层，不能省
  parts.push(record('0', 7, 0x10));
  let handle = 0x11;
  for (const name of layers) {
    // 颜色按类型给：体块灰、楼板蓝、基地红。颜色只是给人看的，语义在图层名里。
    const color = name.startsWith(LAYER_SLAB) ? 30 : name.startsWith(LAYER_SITE) ? 1 : 150;
    parts.push(record(name, color, handle));
    handle += 1;
  }
  parts.push(pair(0, 'ENDTAB'), pair(0, 'ENDSEC'), pair(0, 'SECTION'), pair(2, 'ENTITIES'));
  return parts.join('\n');
}

const TAIL = ['0', 'ENDSEC', '0', 'EOF', ''].join('\n');

/** 一个闭合矩形多边形。z 恒 0 —— 这是 2D，高度不在这里表达。 */
function poly(x0: number, y0: number, x1: number, y1: number, layer: string): string {
  return [
    pair(0, 'LWPOLYLINE'),
    pair(100, 'AcDbEntity'),
    pair(8, layer),
    pair(100, 'AcDbPolyline'),
    pair(90, 4), // 顶点数
    pair(70, 1), // 1 = 闭合
    pair(38, 0), // elevation
    pair(39, 0), // thickness：写 0，不做视觉挤出
    pair(10, num(x0)), pair(20, num(y0)),
    pair(10, num(x1)), pair(20, num(y0)),
    pair(10, num(x1)), pair(20, num(y1)),
    pair(10, num(x0)), pair(20, num(y1)),
  ].join('\n');
}

/** 任意顶点数的闭合多边形（用于 L 形/不规则分区推导的体块）。z 恒 0。 */
function polyPoints(pts: readonly XY[], layer: string): string {
  const lines = [
    pair(0, 'LWPOLYLINE'),
    pair(100, 'AcDbEntity'),
    pair(8, layer),
    pair(100, 'AcDbPolyline'),
    pair(90, pts.length),
    pair(70, 1),
    pair(38, 0),
    pair(39, 0),
  ];
  for (const p of pts) {
    lines.push(pair(10, num(p.x)), pair(20, num(p.y)));
  }
  return lines.join('\n');
}

export interface DxfSite {
  w?: number;
  d?: number;
}

/**
 * 楼层标识：按标高排序后的序号，F1 / F2 / F3…
 *
 * 为什么不用 block.levelId：它是**块级**的单值，表示这块从哪一层起，
 * 不是逐层的标识。一块两层楼的块只有一个 levelId，用它给两层命名会把
 * 上下两层画进同一个图层；而同一栋楼里有的块带 levelId、有的不带，
 * 就会出现 A-MASS-L1 与 A-MASS-F1 并存 —— 同一层被拆成两个图层，
 * 用户在 CAD 里关掉一个还剩一半。
 *
 * 也不能简单用「块内的第几层」：两块楼一个从 0 起、一个从 12 起，
 * 各自的第 0 层是真实的不同楼层。所以先收集所有块的全部楼层标高，
 * 排序去重后得到全局楼层表，再用标高查序号。
 *
 * 这套规则与 bridge（archai_bridge/export.py 的 plan_layer）一致：
 * 两个入口导出同一个项目时，图层名必须对得上。
 */
function levelIndex(elevationsMm: readonly number[], elevationMm: number): number {
  const idx = elevationsMm.indexOf(elevationMm);
  return idx >= 0 ? idx : 0;
}

/** 收集全局楼层表：所有块所有层的底标高，毫米、排序、去重。 */
function collectFloorElevations(blocks: readonly MassingBlock[]): number[] {
  const set = new Set<number>();
  for (const block of blocks) {
    const base = Math.round((Number(block.baseElev) || 0) * 1000);
    for (const floor of floorsOf(block)) {
      set.add(base + Math.round(floor.bottom * 1000));
    }
  }
  return [...set].sort((a, b) => a - b);
}

/**
 * 把一个体块导成 DXF 平面图。
 *
 * 每个块每层一个矩形：体块轮廓进 A-MASS-<层>，楼板范围进 A-SLAB-<层>。
 * 楼板在平面图里通常比体块大一圈（有挑檐），但这里两者用同一轮廓 ——
 * 真实楼板尺寸由 slabThickness / insets 决定，当前数据模型里还没有独立楼板轮廓，
 * 所以不假装有。等有了再分开画，现在分开图层已经足够让用户单独关掉。
 */
export function toDxf(
  massing: { blocks?: readonly MassingBlock[] } | null,
  site: DxfSite = {},
): string {
  const blocks = Array.isArray(massing?.blocks) ? massing.blocks : [];

  // 先建立全局楼层表（所有块的标高排序去重），再按它分图层。
  const floorElevations = collectFloorElevations(blocks);
  const layers = new Set<string>();
  if (Number(site.w) > 0 && Number(site.d) > 0) layers.add(LAYER_SITE);
  for (const block of blocks) {
    const base = Math.round((Number(block.baseElev) || 0) * 1000);
    for (const floor of floorsOf(block)) {
      const key = `F${levelIndex(floorElevations, base + Math.round(floor.bottom * 1000)) + 1}`;
      layers.add(`${LAYER_MASS}-${key}`);
      layers.add(`${LAYER_SLAB}-${key}`);
    }
  }

  const out = [header([...layers].sort())];

  // 基地红线：贴地一圈，方便在 CAD 里对齐
  const sw = Number(site.w) || 0;
  const sd = Number(site.d) || 0;
  if (sw > 0 && sd > 0) out.push(poly(0, 0, sw, sd, LAYER_SITE));

  for (const block of blocks) {
    const base = Math.round((Number(block.baseElev) || 0) * 1000);
    for (const floor of floorsOf(block)) {
      const fp = footprintOf(block, floor.index);
      const key = `F${levelIndex(floorElevations, base + Math.round(floor.bottom * 1000)) + 1}`;
      if (fp.polygon && fp.polygon.length >= 3) {
        out.push(polyPoints(fp.polygon, `${LAYER_MASS}-${key}`));
        out.push(polyPoints(fp.polygon, `${LAYER_SLAB}-${key}`));
      } else {
        const x1 = fp.ox + fp.w;
        const y1 = fp.oy + fp.d;
        out.push(poly(fp.ox, fp.oy, x1, y1, `${LAYER_MASS}-${key}`));
        out.push(poly(fp.ox, fp.oy, x1, y1, `${LAYER_SLAB}-${key}`));
      }
    }
  }

  out.push(TAIL);
  return out.join('\n');
}

/**
 * 给前端看的摘要。
 *
 * 字段名沿用旧版（faces / minZ / maxZ），因为 package.service 与 Agent 工具都读了它们。
 * 但语义变了：faces 现在是「多边形数」，minZ/maxZ 是数据里的标高范围 ——
 * DXF 文件本身是 2D，没有 z 可量。这个差别必须靠注释和界面文案说清，
 * 不能让用户以为「DXF 里有高度」。
 */
export function dxfSummary(
  massing: { blocks?: readonly MassingBlock[] } | null,
  site: DxfSite = {},
): { blocks: number; faces: number; minZ: number; maxZ: number; layers: number } {
  const blocks = Array.isArray(massing?.blocks) ? massing.blocks : [];
  let polys = 0;
  let maxZ = 0;
  let minZ = 0;
  const floorElevations = collectFloorElevations(blocks);
  const layers = new Set<string>();
  if (Number(site.w) > 0 && Number(site.d) > 0) {
    polys += 1;
    layers.add(LAYER_SITE);
  }
  for (const block of blocks) {
    const baseElev = Number(block.baseElev) || 0;
    const base = Math.round(baseElev * 1000);
    for (const floor of floorsOf(block)) {
      polys += 2; // 体块轮廓 + 楼板轮廓
      const key = `F${levelIndex(floorElevations, base + Math.round(floor.bottom * 1000)) + 1}`;
      layers.add(`${LAYER_MASS}-${key}`);
      layers.add(`${LAYER_SLAB}-${key}`);
      maxZ = Math.max(maxZ, baseElev + floor.top);
      minZ = Math.min(minZ, baseElev + floor.bottom);
    }
  }
  return {
    blocks: blocks.length,
    faces: polys,
    minZ: Number(minZ.toFixed(2)),
    maxZ: Number(maxZ.toFixed(2)),
    layers: layers.size,
  };
}