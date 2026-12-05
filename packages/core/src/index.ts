// @archai/core —— 纯算法层。
// 硬约束（由 eslint-plugin-boundaries + no-restricted-imports 强制）：
//   本包不得 import 任何框架、HTTP、React、Node IO 模块。
//   只允许纯函数与纯数据，这样算法可单测、可替换，且 Agent 只能调用不能改写。
//
// 分层顺序（自下而上，下层不知道上层）：
//   schemas（数据契约）→ 算法（几何/分区/导出）→ 上层消费

export * from './stages.js';
export * from './version.js';
export * from './geometry/slice.js';
export * from './metrics/services-ground.js';
export * from './metrics/area-budget.js';
export * from './metrics/hints.js';
export * from './geometry/levels.js';
export * from './geometry/levelstore.js';
export * from './geometry/components.js';
export * from './geometry/properties.js';
export * from './geometry/tolerance.js';
export * from './geometry/backcheck.js';
export * from './geometry/massing.js';
export * from './metrics/constraints.js';
export * from './metrics/style.js';
export * from './metrics/classifier.js';
export * from './metrics/images.js';
export * from './metrics/presets.js';
export * from './metrics/crawler.js';
export * from './plan/site.js';
export * from './plan/program.js';
export * from './plan/attach.js';
export * from './plan/flowpath.js';
export * from './plan/snap.js';
export * from './plan/adjacency.js';
export * from './plan/power.js';
export * from './plan/skeleton.js';
export * from './plan/blocks.js';
export * from './plan/flows.js';
export * from './plan/render.js';
export * from './plan/concept.js';
export * from './geometry/zoning.js';
export * from './geometry/section.js';
export * from './geometry/facade.js';
export * from './export/zip.js';
export * from './export/format.js';
export * from './export/dxf.js';
export * from './export/ifc.js';
export * from './schemas/enums.js';
export * from './schemas/common.js';
export * from './schemas/project.js';
export * from './schemas/zoning.js';
export * from './schemas/massing.js';
export * from './schemas/case.js';
export * from './schemas/style.js';
export * from './schemas/records.js';
export * from './schemas/agent.js';
export * from './schemas/deepen.js';
export * from './agent/tools.js';
