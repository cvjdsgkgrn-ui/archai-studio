// DXF R2000 导出：纯文本手写，零依赖。
//
// 只做一件事：把体块的每一层轮廓画成闭合的 3D 面（3DFACE），
// 单位毫米、Z 轴向上、原点在基地西南角 —— 和 OBJ 的约定一致，
// 所以导进 CAD 量出来的尺寸和 app 里显示的是同一套数。
import { footprintOf, floorsOf, type MassingBlock } from '../geometry/massing.js';

const HEAD = [
  '0', 'SECTION', '2', 'HEADER',
  '9', '$ACADVER', '1', 'AC1015',
  '9', '$INSUNITS', '70', '6', // 6 = 毫米
  '9', '$MEASUREMENT', '70', '1', // 公制
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'TABLES',
  '0', 'TABLE', '2', 'LAYER', '70', '3',
  // 体块：实体边（可见轮廓）
  '0', 'LAYER', '2', 'ARCHAI-MASS', '70', '0', '62', '7', '6', 'CONTINUOUS',
  // 楼板：每层顶面
  '0', 'LAYER', '2', 'ARCHAI-SLAB', '70', '0', '62', '8', '6', 'CONTINUOUS',
  // 基地红线
  '0', 'LAYER', '2', 'ARCHAI-SITE', '70', '0', '62', '1', '6', 'CONTINUOUS',
  '0', 'ENDTAB', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
].join('\n');

const TAIL = ['0', 'ENDSEC', '0', 'EOF', ''].join('\n');

// 米 -> 毫米，再定成两位小数。DXF 的坐标是实数值，不取整，
// 但毫米级的两位小数足够精确，也避免浮点尾巴污染文件。
const num = (v: number): string => (Math.round((Number(v) || 0) * 100000) / 100).toFixed(2);

type Pt = readonly [number, number, number];

/** 一个 3DFACE：四点按顺序给，第一个点在末尾重复一次表示三角形。 */
function face(points: readonly Pt[], layer: string): string {
  const [a, b, c, d] = points as [Pt, Pt, Pt, Pt];
  return [
    '0', '3DFACE', '8', layer,
    '10', num(a[0]), '20', num(a[1]), '30', num(a[2]),
    '11', num(b[0]), '21', num(b[1]), '31', num(b[2]),
    '12', num(c[0]), '22', num(c[1]), '32', num(c[2]),
    '13', num(d[0]), '23', num(d[1]), '33', num(d[2]),
  ].join('\n');
}

/** 一个长方体六面。x/y/z 是西南下角，w/d/h 是尺寸。 */
function box(x: number, y: number, z: number, w: number, d: number, h: number, layer: string): string {
  const X = x + w;
  const Y = y + d;
  const Z = z + h;
  const p: Pt[] = [
    [x, y, z], [X, y, z], [X, Y, z], [x, Y, z],
    [x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z],
  ];
  const faces: Pt[][] = [
    [p[0]!, p[3]!, p[2]!, p[1]!], // 底
    [p[4]!, p[5]!, p[6]!, p[7]!], // 顶
    [p[0]!, p[1]!, p[5]!, p[4]!], // 南
    [p[2]!, p[3]!, p[7]!, p[6]!], // 北
    [p[1]!, p[2]!, p[6]!, p[5]!], // 东
    [p[3]!, p[0]!, p[4]!, p[7]!], // 西
  ];
  return faces.map((f) => face(f, layer)).join('\n');
}

/** 只画顶面：楼板在 CAD 里按层看的时候，一层一个面最清楚。 */
function topFace(x: number, y: number, z: number, w: number, d: number, layer: string): string {
  const X = x + w;
  const Y = y + d;
  return face([[x, y, z], [X, y, z], [X, Y, z], [x, Y, z]], layer);
}

export interface DxfSite {
  w?: number;
  d?: number;
}

/** 把一个体块导成 DXF。 */
export function toDxf(
  massing: { blocks?: readonly MassingBlock[] } | null,
  site: DxfSite = {},
): string {
  const blocks = Array.isArray(massing?.blocks) ? massing.blocks : [];
  const out = [HEAD];

  // 基地红线：贴地一圈，方便在 CAD 里对齐
  const sw = Number(site.w) || 0;
  const sd = Number(site.d) || 0;
  if (sw > 0 && sd > 0) {
    out.push(topFace(0, 0, 0, sw, sd, 'ARCHAI-SITE'));
  }

  for (const block of blocks) {
    const floors = floorsOf(block);
    const baseElev = Number(block.baseElev) || 0;
    floors.forEach((floor) => {
      const fp = footprintOf(block, floor.index);
      const z = baseElev + floor.bottom;
      // 体块：这一层的完整六面
      out.push(box(fp.ox, fp.oy, z, fp.w, fp.d, floor.height, 'ARCHAI-MASS'));
      // 楼板：这一层顶面单独一个面，图层不同，可单独关掉
      out.push(topFace(fp.ox, fp.oy, baseElev + floor.top, fp.w, fp.d, 'ARCHAI-SLAB'));
    });
  }

  out.push(TAIL);
  return out.join('\n');
}

/** 给前端看的摘要：导出了多少面、覆盖多高。 */
export function dxfSummary(
  massing: { blocks?: readonly MassingBlock[] } | null,
  site: DxfSite = {},
): { blocks: number; faces: number; minZ: number; maxZ: number } {
  const blocks = Array.isArray(massing?.blocks) ? massing.blocks : [];
  let faces = 0;
  let maxZ = 0;
  let minZ = 0;
  for (const block of blocks) {
    const floors = floorsOf(block);
    const baseElev = Number(block.baseElev) || 0;
    floors.forEach((floor) => {
      faces += 7; // 六面 + 一个楼板顶面
      maxZ = Math.max(maxZ, baseElev + floor.top);
      minZ = Math.min(minZ, baseElev + floor.bottom);
    });
  }
  if (site.w && site.d) faces += 1;
  return { blocks: blocks.length, faces, minZ: Number(minZ.toFixed(2)), maxZ: Number(maxZ.toFixed(2)) };
}
