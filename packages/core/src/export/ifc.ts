// IFC4 STEP 导出：手写文本，零依赖，子集足够建模软件接手。
//
// 四条硬约束（每条都真实踩过）：
//   1. IfcSite 写 14 个属性（自身 9 + 继承 5），少一个解析器静默丢掉后面所有实例。
//   2. IfcSlab / IfcBuildingElementProxy 都写 9 个属性。少写 ObjectType 会让
//      Representation 落到错误位置 —— 文件能读，几何却是空的。
//   3. 构件必须挂 IFCBUILDINGSTOREY，标高靠 IfcLocalPlacement 链，不靠 Storey.Elevation。
//   4. GlobalId 必须是 22 位 base64，且不能是「逐位取低 6 位」那种土办法生成的
//      —— 那样高位恒为 0，字符串开头大量重复，ifcopenshell 直接报 Syntax error。
//      另外非 ASCII 的 \X2\ 转义必须整体在单引号之内。
//
// 单位写米（.METRE.），和 OBJ 同口径。
import { footprintOf, floorsOf, type MassingBlock } from '../geometry/massing.js';
import { ensureCcw } from '../geometry/polygon-prism.js';

const SCHEMA = 'IFC4';
const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';

/**
 * 确定性 GUID：同样 seed 永远得到同样结果，重导幂等。
 * 128 位哈希 -> 逐 6 位取 base64，凑满 22 字符。
 */
function guid(seed: string): string {
  const s = String(seed);
  const words = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (let w = 0; w < 4; w += 1) {
    let h = words[w]! >>> 0;
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    words[w] = h >>> 0;
  }
  let out = '';
  let bits = 0;
  let acc = 0;
  for (let w = 0; w < 4; w += 1) {
    for (let byte = 3; byte >= 0; byte -= 1) {
      acc = ((acc << 8) | ((words[w]! >>> (byte * 8)) & 0xff)) >>> 0;
      bits += 8;
      while (bits >= 6) {
        bits -= 6;
        out += B64.charAt((acc >>> bits) & 63);
      }
    }
  }
  if (bits > 0) out += B64.charAt((acc << (6 - bits)) & 63);
  return out.slice(0, 22).padEnd(22, '0');
}

/**
 * STEP 字符串字面量：返回**带外层单引号**的完整值。
 * 非 ASCII 走 \X2\ <UTF-16BE> \X0\，这段必须整体在引号内，否则解析器报 Syntax error。
 */
function str(text: unknown): string {
  const raw = String(text === undefined || text === null ? '' : text);
  let out = '';
  let open = false;
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 128) {
      if (open) {
        out += '\\X0\\';
        open = false;
      }
      out += ch === "'" ? "''" : ch;
    } else {
      if (!open) {
        out += '\\X2\\';
        open = true;
      }
      if (code > 0xffff) {
        const c = code - 0x10000;
        out += (0xd800 + (c >> 10)).toString(16).toUpperCase().padStart(4, '0');
        out += (0xdc00 + (c & 0x3ff)).toString(16).toUpperCase().padStart(4, '0');
      } else {
        out += code.toString(16).toUpperCase().padStart(4, '0');
      }
    }
  }
  if (open) out += '\\X0\\';
  return "'" + out + "'";
}

const f = (v: number): string => Number(v || 0).toFixed(4);

function levelName(mm: number): string {
  const e = Number(mm) || 0;
  if (e === 0) return '±0.000';
  return (e > 0 ? '+' : '-') + (Math.abs(e) / 1000).toFixed(3);
}

export function toIfc(
  massing: { blocks?: readonly MassingBlock[] } | null,
  project?: { name?: string },
): string {
  const proj = project || {};
  const blocks = Array.isArray(massing?.blocks) ? massing.blocks : [];
  const lines = [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');",
    "FILE_NAME('archai.ifc','',(''),(''),'archai-studio','archai-studio','');",
    "FILE_SCHEMA(('" + SCHEMA + "'));",
    'ENDSEC;',
    'DATA;',
  ];
  let n = 0;
  function add(entity: string): number {
    n += 1;
    lines.push('#' + n + '=' + entity + ';');
    return n;
  }

  const lengthUnit = add('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)');
  const areaUnit = add('IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)');
  const volumeUnit = add('IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)');
  const units = add('IFCUNITASSIGNMENT((#' + lengthUnit + ',#' + areaUnit + ',#' + volumeUnit + '))');
  const origin = add('IFCCARTESIANPOINT((0.,0.,0.))');
  const axis = add('IFCAXIS2PLACEMENT3D(#' + origin + ',$,$)');
  const ctx = add("IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#" + axis + ',$)');
  const projName = str(proj.name || 'ArchAI');
  const projectId = add(
    "IFCPROJECT('" + guid('project') + "', $," + projName + ',$,$,$,$,(#' + ctx + '),#' + units + ')',
  );

  const sitePlace = add('IFCLOCALPLACEMENT($,#' + axis + ')');
  const siteId = add(
    "IFCSITE('" + guid('site') + "',$," + str('场地') + ',$,$,#' + sitePlace + ',$,$,.ELEMENT.,$,$,0.,$,$)',
  );
  const bldPlace = add('IFCLOCALPLACEMENT(#' + sitePlace + ',#' + axis + ')');
  const buildingId = add(
    "IFCBUILDING('" + guid('building') + "', $," + projName + ',$,$,#' + bldPlace + ',$,$,.ELEMENT.,$,$,$)',
  );
  add("IFCRELAGGREGATES('" + guid('agg-proj-site') + "',$,$,$,#" + projectId + ',(#' + siteId + '))');
  add("IFCRELAGGREGATES('" + guid('agg-site-bld') + "',$,$,$,#" + siteId + ',(#' + buildingId + '))');

  const elevations = new Set<number>();
  blocks.forEach((block) => {
    const base = Number(block.baseElev) || 0;
    elevations.add(Math.round(base * 1000));
    floorsOf(block).forEach((floor) => elevations.add(Math.round((base + floor.bottom) * 1000)));
  });
  const sortedElev = Array.from(elevations).sort((a, b) => a - b);
  if (!sortedElev.length) sortedElev.push(0);

  const storeyOf = new Map<number, number>();
  const storeyIds: number[] = [];
  sortedElev.forEach((mmElev, i) => {
    const z = mmElev / 1000;
    const pt = add('IFCCARTESIANPOINT((0.,0.,' + f(z) + '))');
    const ax = add('IFCAXIS2PLACEMENT3D(#' + pt + ',$,$)');
    const place = add('IFCLOCALPLACEMENT(#' + bldPlace + ',#' + ax + ')');
    const name = levelName(mmElev) || 'F' + (i + 1);
    const id = add(
      "IFCBUILDINGSTOREY('" + guid('storey-' + mmElev) + "', $," + str(name) + ',$,$,#' + place + ',$,$,.ELEMENT.,' + f(z) + ')',
    );
    storeyOf.set(mmElev, id);
    storeyIds.push(id);
  });
  add(
    "IFCRELAGGREGATES('" + guid('agg-bld-storey') + "',$,$,$,#" + buildingId + ',(' +
      storeyIds.map((s) => '#' + s).join(',') + '))',
  );

  const byStorey = new Map<number, number[]>();
  blocks.forEach((block) => {
    const floors = floorsOf(block);
    const base = Number(block.baseElev) || 0;
    const label = block.label || block.id || '体块';

    floors.forEach((floor) => {
      const fp = footprintOf(block, floor.index);
      const z = base + floor.bottom;
      const mmElev = Math.round(z * 1000);

      const hasPoly = Boolean(fp.polygon && fp.polygon.length >= 3);
      const corners: [number, number][] = hasPoly
        ? (() => {
            const ccw = ensureCcw(fp.polygon!);
            const rel: [number, number][] = ccw.map((c) => [c.x - fp.ox, c.y - fp.oy]);
            rel.push(rel[0]!);
            return rel;
          })()
        : [[0, 0], [fp.w, 0], [fp.w, fp.d], [0, fp.d], [0, 0]];
      const pts = corners.map((c) => add('IFCCARTESIANPOINT((' + f(c[0]) + ',' + f(c[1]) + '))'));
      const poly = add('IFCPOLYLINE((' + pts.map((p) => '#' + p).join(',') + '))');
      const profile = add('IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#' + poly + ')');
      const pt = add('IFCCARTESIANPOINT((' + f(fp.ox) + ',' + f(fp.oy) + ',' + f(z) + '))');
      const pos = add('IFCAXIS2PLACEMENT3D(#' + pt + ',$,$)');
      const dir = add('IFCDIRECTION((0.,0.,1.))');
      const solid = add(
        'IFCEXTRUDEDAREASOLID(#' + profile + ',#' + pos + ',#' + dir + ',' + f(floor.height) + ')',
      );
      const shape = add("IFCSHAPEREPRESENTATION(#" + ctx + ",'Body','SweptSolid',(#" + solid + '))');
      const prodShape = add('IFCPRODUCTDEFINITIONSHAPE($,$,(#' + shape + '))');

      const storeyId = storeyOf.get(mmElev) ?? storeyIds[0]!;
      const compPlace = add('IFCLOCALPLACEMENT(#' + storeyId + ',#' + axis + ')');
      const elementId = add(
        "IFCSLAB('" + guid(block.id + '-slab-' + floor.index) + "', $," +
          str(label + ' 楼板 ' + (floor.index + 1)) + ',$,$,#' + compPlace + ',#' + prodShape + ',$,.FLOOR.)',
      );

      if (!byStorey.has(mmElev)) byStorey.set(mmElev, []);
      byStorey.get(mmElev)!.push(elementId);

      const p1 = add(
        "IFCPROPERTYSINGLEVALUE('componentId',$,IFCLABEL(" + str(block.id + '.slab.' + floor.index) + '),$)',
      );
      const p2 = add("IFCPROPERTYSINGLEVALUE('width',$,IFCLENGTHMEASURE(" + f(fp.w) + '),$)');
      const p3 = add("IFCPROPERTYSINGLEVALUE('depth',$,IFCLENGTHMEASURE(" + f(fp.d) + '),$)');
      const p4 = add("IFCPROPERTYSINGLEVALUE('floors',$,IFCINTEGER(" + floors.length + '),$)');
      const psetProps = ['#' + p1, '#' + p2, '#' + p3, '#' + p4];
      if (hasPoly) {
        const p5 = add("IFCPROPERTYSINGLEVALUE('area',$,IFCAREAMEASURE(" + f(fp.area) + '),$)');
        psetProps.push('#' + p5);
      }
      const pset = add(
        "IFCPROPERTYSET('" + guid('pset-' + block.id + '-' + floor.index) + "', $," + str('Pset_Archai') +
          ',$,(' + psetProps.join(',') + '))',
      );
      add(
        "IFCRELDEFINESBYPROPERTIES('" + guid('rel-pset-' + block.id + '-' + floor.index) +
          "',$,$,$,(#" + elementId + '),#' + pset + ')',
      );
    });
  });

  byStorey.forEach((elements, mmElev) => {
    add(
      "IFCRELCONTAINEDINSPATIALSTRUCTURE('" + guid('contain-' + mmElev) + "',$,$,$,(" +
        elements.map((e) => '#' + e).join(',') + '),#' + storeyOf.get(mmElev) + ')',
    );
  });

  lines.push('ENDSEC;', 'END-ISO-10303-21;', '');
  return lines.join('\n');
}

export function ifcSummary(
  massing: { blocks?: readonly MassingBlock[] } | null,
): { blocks: number; slabs: number; storeys: number } {
  const blocks = Array.isArray(massing?.blocks) ? massing.blocks : [];
  let slabs = 0;
  const elevs = new Set<number>();
  blocks.forEach((block) => {
    const floors = floorsOf(block);
    const base = Number(block.baseElev) || 0;
    slabs += floors.length;
    elevs.add(Math.round(base * 1000));
    floors.forEach((floor) => elevs.add(Math.round((base + floor.bottom) * 1000)));
  });
  return { blocks: blocks.length, slabs, storeys: elevs.size || 1 };
}
