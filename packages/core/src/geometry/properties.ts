// 属性集：按 IFC 的 Property Set 习惯，给每个构件挂一组带单位的键值。
// 命名对齐 IfcPropertySet 的通用套路（Pset_*），但不实现 IFC 本体。
// 取舍见 docs/adr/0006-property-sets.md。
//
// 一条铁律：缺失的字段**不编造**——不写「材质未知」，直接不放这个键。
import { round } from '../schemas/common.js';
import { toComponent, COMPONENT_TYPES, type Component, type ComponentTypeName, type BlockForComponent } from './components.js';
import type { StoredLevel } from './levelstore.js';

/** IFC 里常用的属性集名。用「像」的名字而不是自创：下一环的工程师一眼能认。 */
export const PSET_NAMES = {
  common: 'Pset_Common',
  geometry: 'Pset_Geometry',
  fire: 'Pset_FireSafety',
  material: 'Pset_Material',
} as const;

export interface PropValue {
  value: string | number;
  unit: string;
}

/** 属性值统一成 { value, unit }，单位缺省为空串（无量纲）。 */
function prop(value: string | number, unit = ''): PropValue {
  return { value, unit };
}

export interface ComponentPsets {
  psets: Record<string, Record<string, PropValue>>;
  level: StoredLevel | null;
}

/** 每个构件的属性集。 */
export function psetsForComponent(
  component: Partial<Component> & { topElevation?: number } = {},
  { levels = [] }: { levels?: readonly StoredLevel[]; site?: Record<string, unknown> } = {},
): ComponentPsets {
  const type: ComponentTypeName =
    component.type && component.type in COMPONENT_TYPES ? component.type : 'mass';
  const typeParams = (component.typeParams ?? {}) as Record<string, string | number>;
  const instance = (component.instanceParams ?? {}) as Record<string, number | null | undefined>;
  const level = levels.find((item) => item.id === component.source?.levelId) ?? null;

  const common: Record<string, PropValue> = {};
  common.Name = prop(component.name || '');
  common.Type = prop(component.typeLabel || type);
  common.IfcExportAs = prop(component.ifcLike || '');
  if (instance.floors !== undefined) common.Floors = prop(instance.floors ?? 0, '层');
  if (component.source?.zoneId) common.SourceZone = prop(component.source.zoneId);

  const geometry: Record<string, PropValue> = {};
  if (instance.w !== undefined) geometry.Width = prop(instance.w ?? 0, 'm');
  if (instance.d !== undefined) geometry.Depth = prop(instance.d ?? 0, 'm');
  if (instance.length !== undefined) geometry.Length = prop(instance.length ?? 0, 'm');
  if (instance.height !== undefined) geometry.Height = prop(instance.height ?? 0, 'm');
  if (instance.elevation !== undefined) geometry.BaseElevation = prop(instance.elevation ?? 0, 'm');
  if (component.topElevation !== undefined) geometry.TopElevation = prop(component.topElevation, 'm');

  if (instance.w !== undefined && instance.d !== undefined) {
    geometry.FootprintArea = prop(round((instance.w ?? 0) * (instance.d ?? 0), 2), 'm²');
    if (instance.floors !== undefined) {
      geometry.GrossFloorArea = prop(
        round((instance.w ?? 0) * (instance.d ?? 0) * (instance.floors ?? 0), 2),
        'm²',
      );
    }
  }

  const fire: Record<string, PropValue> = {};
  if (typeParams.fireRating) fire.FireRating = prop(typeParams.fireRating);
  if (geometry.GrossFloorArea && Number(geometry.BaseElevation?.value ?? 0) < 0) {
    fire.Note = prop('地下/半地下部分需按 GB 55037-2022 第 4.3.16 条核对防火分区面积');
  }

  const material: Record<string, PropValue> = {};
  if (typeParams.material) material.Name = prop(typeParams.material);
  if (typeParams.thickness !== undefined) material.Thickness = prop(typeParams.thickness, 'm');
  if (typeParams.sectionWidth !== undefined && typeParams.sectionDepth !== undefined) {
    material.Section = prop(`${typeParams.sectionWidth}×${typeParams.sectionDepth}`, 'm');
  }

  const psets: Record<string, Record<string, PropValue>> = {};
  for (const [key, value] of Object.entries({ common, geometry, fire, material })) {
    if (Object.keys(value).length) psets[PSET_NAMES[key as keyof typeof PSET_NAMES]] = value;
  }
  return { psets, level };
}

export interface PropertiesDoc {
  schema: string;
  generatedBy: string;
  project: string;
  units: Record<string, string>;
  levels: { id: string; name: string; elevation: number; unit: string; kind: string }[];
  components: {
    componentId: string;
    name: string;
    type: string;
    typeLabel: string;
    ifcExportAs: string;
    levelId: string;
    levelName: string;
    typeParams: Record<string, string | number>;
    instanceParams: Record<string, number | null>;
    psets: Record<string, Record<string, PropValue>>;
  }[];
}

/** 导出的 properties.json：结构固定、字段有序、不深嵌套。 */
export function buildProperties({
  blocks = [],
  levels = [],
  site = {},
  projectName = '',
}: {
  blocks?: readonly BlockForComponent[];
  levels?: readonly StoredLevel[];
  site?: Record<string, unknown>;
  projectName?: string;
} = {}): PropertiesDoc {
  const components = blocks.map((block, index) =>
    toComponent({ ...block, levelId: block.levelId }, index),
  );
  return {
    schema: 'archai-properties/1',
    generatedBy: 'ArchAI Studio',
    project: projectName,
    units: { length: 'm', area: 'm²', floors: '层' },
    levels: levels.map((level) => ({
      id: level.id,
      name: level.name,
      elevation: level.elevation,
      unit: 'm',
      kind: level.kind,
    })),
    components: components.map((component) => {
      const { psets, level } = psetsForComponent(component, { levels, site });
      return {
        componentId: component.id,
        name: component.name,
        type: component.type,
        typeLabel: component.typeLabel,
        ifcExportAs: component.ifcLike,
        levelId: level?.id || '',
        levelName: level?.name || '',
        typeParams: component.typeParams,
        instanceParams: component.instanceParams,
        psets,
      };
    }),
  };
}

/** 给前端与 rules 用的摘要：哪些属性集有内容、各覆盖多少个构件。 */
export function psetsSummary(properties: PropertiesDoc): {
  components: number;
  psets: { name: string; components: number }[];
} {
  const counts: Record<string, number> = {};
  for (const component of properties.components || []) {
    for (const name of Object.keys(component.psets || {})) {
      counts[name] = (counts[name] || 0) + 1;
    }
  }
  return {
    components: (properties.components || []).length,
    psets: Object.entries(counts).map(([name, count]) => ({ name, components: count })),
  };
}
