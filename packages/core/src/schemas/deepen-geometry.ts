// 带几何的 archai-deepen/1 投影与读回契约（纯函数，无 IO）。
//
// 口径与 bridge/archai_bridge/deepen.py 逐字段对齐：
//   - 内部几何真源永远是 @archai/core（米制、Y-up）；本文件只在投影层做一次
//     「米 → 整数毫米」「Y-up → Z-up」「稳定 id」换算，不重算尺寸、不造 wall/column。
//   - 楼板按 floorsOf() + footprintOf() 逐层展开（含退台与地下负标高）。
//   - 标高先经 resolveBlockLevels() 解析 Level 实体，再按构件实际标高展开独立 levels[]。
import { z } from 'zod';
import { floorsOf, footprintOf, type MassingBlock, type SiteInfo } from '../geometry/massing.js';
import { resolveBlockLevels, type StoredLevel } from '../geometry/levelstore.js';

const SCHEMA_VERSION = 'archai-deepen/1' as const;
const MM = 1000;

function toMm(metres: number | undefined | null): number {
  const n = Number(metres ?? 0);
  return Number.isFinite(n) ? Math.round(n * MM) : 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function formatLevelNameMm(elevationMm: number): string {
  if (elevationMm === 0) return '±0.000';
  const sign = elevationMm > 0 ? '+' : '-';
  const abs = Math.abs(elevationMm);
  return `${sign}${Math.floor(abs / 1000)}.${String(abs % 1000).padStart(3, '0')}`;
}

const DeepenGeometryLevelSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(40),
  elevation: z.number().int(),
  kind: z.enum(['above', 'ground', 'below']),
  archaiLevelId: z.string(),
});

const DeepenGeometryComponentSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.enum(['mass', 'slab']),
  name: z.string().min(1).max(120),
  levelId: z.string().min(1).max(40),
  archaiLevelId: z.string(),
  elevation: z.number().int(),
  width: z.number().int().nonnegative(),
  depth: z.number().int().nonnegative(),
  heightZ: z.number().int().nonnegative().optional(),
  thickness: z.number().int().nonnegative().optional(),
  origin: z.tuple([z.number().int(), z.number().int(), z.number().int()]),
  source: z.object({
    blockId: z.string().min(1).max(40),
    zoneId: z.string(),
    floor: z.number().int().nonnegative(),
  }),
  polygon: z.array(z.tuple([z.number().int(), z.number().int()])).optional(),
  isPolygon: z.boolean().optional(),
  area: z.number().nonnegative().optional(),
  rotDeg: z.number().optional(),
  roof: z
    .object({
      type: z.enum(['shed', 'gable', 'hip']),
      height: z.number().int().positive(),
    })
    .optional(),
});

export const DeepenGeometrySchema = z.object({
  schema: z.literal(SCHEMA_VERSION),
  units: z.object({
    length: z.literal('mm'),
    area: z.literal('m2'),
    angle: z.literal('deg'),
    upAxis: z.literal('Z'),
  }),
  provenance: z.enum(['unverified', 'ai-reviewed', 'from-massing']),
  project: z.object({
    id: z.union([z.number(), z.string()]),
    name: z.string(),
  }),
  source: z.object({
    zoningId: z.union([z.number(), z.string(), z.null()]),
    massingId: z.union([z.number(), z.string(), z.null()]),
    geometry: z.string(),
  }),
  site: z.object({
    width: z.number().int().nonnegative(),
    depth: z.number().int().nonnegative(),
    area: z.number().nonnegative(),
  }),
  levels: z.array(DeepenGeometryLevelSchema),
  components: z.array(DeepenGeometryComponentSchema),
  summary: z.object({
    componentCount: z.number().int().nonnegative(),
    massCount: z.number().int().nonnegative(),
    slabCount: z.number().int().nonnegative(),
    grossFloorArea: z.number().nonnegative(),
  }),
  steps: z.array(
    z.object({
      type: z.enum(['mass', 'slab']),
      actions: z.array(z.string()),
    }),
  ),
});

/** 外部建模软件读回的单件构件（与 components[] 同形，附可选元属性供告警级检查）。 */
export const ReadbackComponentSchema = z.object({
  id: z.string().min(1).max(120),
  type: z.string().min(1).max(40).default('mass'),
  name: z.string().optional(),
  levelId: z.string().optional(),
  elevation: z.number().finite(),
  width: z.number().finite().nonnegative(),
  depth: z.number().finite().nonnegative(),
  heightZ: z.number().finite().nonnegative().optional(),
  thickness: z.number().finite().nonnegative().optional(),
  origin: z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]).optional(),
  source: z
    .object({
      blockId: z.string().optional(),
      zoneId: z.string().optional(),
      floor: z.number().int().nonnegative().optional(),
    })
    .optional(),
  area: z.number().finite().nonnegative().optional(),
  layer: z.string().optional(),
  groupName: z.string().optional(),
  material: z.string().optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  elapsedMs: z.number().finite().nonnegative().optional(),
});

export type DeepenGeometry = z.infer<typeof DeepenGeometrySchema>;
export type DeepenGeometryComponent = z.infer<typeof DeepenGeometryComponentSchema>;
type DeepenGeometryLevel = z.infer<typeof DeepenGeometryLevelSchema>;
export type ReadbackComponent = z.infer<typeof ReadbackComponentSchema>;

/** 把 @archai/core 的体块与标高实体投影成带几何的 archai-deepen/1 文档。 */
export function buildDeepenGeometry(input: {
  projectId: number | string;
  projectName?: string;
  zoningId?: number | string | null;
  massingId?: number | string | null;
  site: Pick<SiteInfo, 'width' | 'depth' | 'area'>;
  blocks: readonly MassingBlock[];
  levels?: readonly StoredLevel[];
  provenance?: 'unverified' | 'ai-reviewed';
}): DeepenGeometry {
  const inputLevels = input.levels ?? [];
  const resolvedBlocks = resolveBlockLevels(input.blocks, inputLevels);
  const rawComponents: Array<Omit<DeepenGeometryComponent, 'levelId'>> = [];

  for (const block of resolvedBlocks) {
    const blockId = String(block.id || '');
    const label = String(block.label || blockId);
    const floors = floorsOf(block);
    const baseElev = Number(block.baseElev) || 0;
    const slabThickness = Number(block.slabThickness) || 0.2;

    for (const floor of floors) {
      const fp = footprintOf(block, floor.index);
      const polyMm =
        Array.isArray(fp.polygon) && fp.polygon.length >= 3
          ? fp.polygon.map((p): [number, number] => [toMm(p.x), toMm(p.y)])
          : undefined;
      rawComponents.push({
        id: `${blockId}.slab.${floor.index}`,
        type: 'slab',
        name: `${label} 楼板 ${floor.index}`,
        archaiLevelId: block.levelId || '',
        elevation: toMm(baseElev + floor.bottom),
        width: toMm(fp.w),
        depth: toMm(fp.d),
        thickness: toMm(slabThickness),
        origin: [toMm(fp.ox), toMm(fp.oy), toMm(baseElev + floor.bottom)],
        source: {
          blockId,
          zoneId: String(block.zone_id || ''),
          floor: floor.index,
        },
        ...(polyMm ? { polygon: polyMm } : {}),
        area: round2(fp.area),
      });
    }

    const firstFp = footprintOf(block, 0);
    const firstPolyMm =
      Array.isArray(firstFp.polygon) && firstFp.polygon.length >= 3
        ? firstFp.polygon.map((p): [number, number] => [toMm(p.x), toMm(p.y)])
        : undefined;
    const rotDeg = Number(block.rotDeg);
    const roofObj = block.roof as { type?: string; height?: number } | undefined;
    const roofHeightMm = roofObj ? toMm(roofObj.height) : 0;
    const validRoof: { type: 'shed' | 'gable' | 'hip'; height: number } | undefined =
      roofObj &&
      (roofObj.type === 'shed' || roofObj.type === 'gable' || roofObj.type === 'hip') &&
      roofHeightMm > 50
        ? { type: roofObj.type, height: roofHeightMm }
        : undefined;

    rawComponents.push({
      id: `${blockId}.mass`,
      type: 'mass',
      name: label,
      archaiLevelId: block.levelId || '',
      elevation: toMm(baseElev),
      width: toMm(firstFp.w),
      depth: toMm(firstFp.d),
      heightZ: toMm(block.mH),
      origin: [toMm(firstFp.ox), toMm(firstFp.oy), toMm(baseElev)],
      source: {
        blockId,
        zoneId: String(block.zone_id || ''),
        floor: 0,
      },
      ...(firstPolyMm ? { polygon: firstPolyMm, isPolygon: true } : {}),
      area: round2(firstFp.area),
      ...(Number.isFinite(rotDeg) && Math.abs(rotDeg) >= 0.01 ? { rotDeg: round2(rotDeg) } : {}),
      ...(validRoof ? { roof: validRoof } : {}),
    });
  }

  const archaiLevelByMm = new Map<number, StoredLevel>();
  for (const lv of inputLevels) {
    archaiLevelByMm.set(toMm(lv.elevation), lv);
  }

  const elevations = [...new Set(rawComponents.map((c) => c.elevation))].sort((a, b) => a - b);
  const usedIds = new Set<string>();
  const levelIdByElev = new Map<number, string>();
  const levels: DeepenGeometryLevel[] = elevations.map((elevMm, idx) => {
    const matched = archaiLevelByMm.get(elevMm);
    let lid = matched?.id || `F${idx + 1}`;
    if (usedIds.has(lid)) lid = `F${idx + 1}`;
    usedIds.add(lid);
    levelIdByElev.set(elevMm, lid);
    const kind: DeepenGeometryLevel['kind'] =
      matched?.kind ?? (elevMm === 0 ? 'ground' : elevMm > 0 ? 'above' : 'below');
    return {
      id: lid,
      name: matched?.name || formatLevelNameMm(elevMm),
      elevation: elevMm,
      kind,
      archaiLevelId: matched?.id || '',
    };
  });

  const components: DeepenGeometryComponent[] = rawComponents.map((c) => ({
    ...c,
    levelId: levelIdByElev.get(c.elevation) ?? 'F1',
  }));

  const slabArea = components
    .filter((c) => c.type === 'slab')
    .reduce((sum, c) => sum + (c.area ?? (c.width * c.depth) / (MM * MM)), 0);

  return {
    schema: SCHEMA_VERSION,
    units: { length: 'mm', area: 'm2', angle: 'deg', upAxis: 'Z' },
    provenance: input.provenance ?? 'unverified',
    project: {
      id: input.projectId,
      name: input.projectName || `项目 ${input.projectId}`,
    },
    source: {
      zoningId: input.zoningId ?? null,
      massingId: input.massingId ?? null,
      geometry: input.massingId !== null && input.massingId !== undefined ? 'massing.blocks' : 'derived-from-zoning',
    },
    site: {
      width: toMm(input.site.width),
      depth: toMm(input.site.depth),
      area: round2(Number(input.site.area) || 0),
    },
    levels,
    components,
    summary: {
      componentCount: components.length,
      massCount: components.filter((c) => c.type === 'mass').length,
      slabCount: components.filter((c) => c.type === 'slab').length,
      grossFloorArea: round2(slabArea),
    },
    steps: [
      {
        type: 'mass',
        actions: ['建底面（width × depth 或 polygon）', '沿 Z 拉伸 heightZ', '打组并命名 id', '写属性集 archai'],
      },
      {
        type: 'slab',
        actions: ['建底面（width × depth 或 polygon）', '沿 Z 拉伸 thickness', '挂在 levelId 上', '写属性集 archai'],
      },
    ],
  };
}

/** 同一份带几何 deepen 数据的 Markdown 作业单投影（不另算一遍）。 */
export function renderDeepenGeometryMarkdown(doc: DeepenGeometry): string {
  const lines = [
    `# 深化作业单 · ${doc.project.name}`,
    '',
    `- schema：\`${doc.schema}\`（长度 ${doc.units.length}，Z 轴向上）`,
    `- 构件：${doc.summary.componentCount} 个（体量 ${doc.summary.massCount} / 楼板 ${doc.summary.slabCount}）`,
    `- 楼板面积合计：${doc.summary.grossFloorArea} m²`,
    `- 来源：${doc.source.geometry} · 状态：${doc.provenance}`,
    '',
    '## 标高',
    '',
    '| id | 名称 | 标高 (mm) |',
    '| --- | --- | --- |',
  ];
  for (const level of doc.levels) {
    lines.push(`| ${level.id} | ${level.name} | ${level.elevation} |`);
  }
  lines.push(
    '',
    '## 构件（按建模顺序）',
    '',
    '| id | 类型 | 宽 (mm) | 深 (mm) | 高/厚 (mm) | 底标高 (mm) | 原点 (x, y, z) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const c of doc.components) {
    const h = c.type === 'mass' ? (c.heightZ ?? 0) : (c.thickness ?? 0);
    lines.push(
      `| ${c.id} | ${c.type} | ${c.width} | ${c.depth} | ${h} | ${c.elevation} | ${c.origin[0]}, ${c.origin[1]}, ${c.origin[2]} |`,
    );
  }
  lines.push('', '## 动作模板', '');
  for (const step of doc.steps) {
    lines.push(`- **${step.type}**：${step.actions.join('；')}`);
  }
  lines.push('', '> 长度单位毫米，面积平方米。逐层楼板已按退台轮廓给出，不要再用首层轮廓复制。', '');
  return lines.join('\n');
}
