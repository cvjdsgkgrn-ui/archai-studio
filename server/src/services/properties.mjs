// 属性集：按 IFC 的 Property Set 习惯，给每个构件挂一组带单位的键值。
// 命名对齐 IfcPropertySet 的通用套路（Pset_*），但不实现 IFC 本体。
// 取舍见 docs/adr/0006-property-sets.md。
import { round } from '../util.mjs';
import { toComponent, COMPONENT_TYPES } from './components.mjs';

// IFC 里常用的属性集名。用「像」的名字而不是自创：下一环的工程师一眼能认。
export const PSET_NAMES = {
  common: 'Pset_Common',
  geometry: 'Pset_Geometry',
  fire: 'Pset_FireSafety',
  material: 'Pset_Material',
};

// 属性值统一成 { value, unit }，单位缺省为空串（无量纲）。
function prop(value, unit = '') {
  return { value, unit };
}

// 每个构件的属性集。缺失的字段**不编造**：不写「材质未知」，直接不放这个键。
export function psetsForComponent(component = {}, { levels = [], site = {} } = {}) {
  const type = COMPONENT_TYPES[component.type] ? component.type : 'mass';
  const typeParams = component.typeParams || {};
  const instance = component.instanceParams || {};
  const level = levels.find((item) => item.id === component.source?.levelId) || null;

  const common = {};
  common.Name = prop(component.name || '');
  common.Type = prop(component.typeLabel || type);
  common.IfcExportAs = prop(component.ifcLike || '');
  if (instance.floors !== undefined) common.Floors = prop(instance.floors, '层');
  if (component.source?.zoneId) common.SourceZone = prop(component.source.zoneId);

  const geometry = {};
  if (instance.w !== undefined) geometry.Width = prop(instance.w, 'm');
  if (instance.d !== undefined) geometry.Depth = prop(instance.d, 'm');
  if (instance.length !== undefined) geometry.Length = prop(instance.length, 'm');
  if (instance.height !== undefined) geometry.Height = prop(instance.height, 'm');
  if (instance.elevation !== undefined) geometry.BaseElevation = prop(instance.elevation, 'm');
  if (component.topElevation !== undefined) geometry.TopElevation = prop(component.topElevation, 'm');

  // 面积体积按「有就写、没有就空」处理，也是不编造。
  if (instance.w !== undefined && instance.d !== undefined) {
    geometry.FootprintArea = prop(round(instance.w * instance.d, 2), 'm²');
    if (instance.floors !== undefined) {
      geometry.GrossFloorArea = prop(round(instance.w * instance.d * instance.floors, 2), 'm²');
    }
  }

  const fire = {};
  if (typeParams.fireRating) fire.FireRating = prop(typeParams.fireRating);
  // 防火分区上限只在有面积时提示，且写明依据版本。
  if (geometry.GrossFloorArea && geometry.BaseElevation?.value < 0) {
    fire.Note = prop('地下/半地下部分需按 GB 55037-2022 第 4.3.16 条核对防火分区面积');
  }

  const material = {};
  if (typeParams.material) material.Name = prop(typeParams.material);
  if (typeParams.thickness !== undefined) material.Thickness = prop(typeParams.thickness, 'm');
  if (typeParams.sectionWidth !== undefined && typeParams.sectionDepth !== undefined) {
    material.Section = prop(`${typeParams.sectionWidth}×${typeParams.sectionDepth}`, 'm');
  }

  const psets = {};
  for (const [key, value] of Object.entries({ common, geometry, fire, material })) {
    if (Object.keys(value).length) psets[PSET_NAMES[key]] = value;
  }
  return { psets, level };
}

// 导出的 properties.json：结构固定、字段有序、不深嵌套。
export function buildProperties({ blocks = [], levels = [], site = {}, projectName = '' } = {}) {
  const components = blocks.map((block, index) => {
    const component = toComponent({ ...block, levelId: block.levelId }, index);
    return component;
  });
  return {
    schema: 'archai-properties/1',
    generatedBy: 'ArchAI Studio',
    project: projectName,
    // 单位约定写在最外层，读的人不用猜。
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

// 给前端与 rules 用的摘要：哪些属性集有内容、各覆盖多少个构件。
export function psetsSummary(properties) {
  const counts = {};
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
