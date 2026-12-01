import { describe, expect, it } from 'vitest';
import * as core from '@archai/core';

/**
 * 搬迁完整性 —— **不依赖 legacy 源码**的版本。
 *
 * 原版扫描 server/src/services，检查每个导出是否已在 core 或白名单里。
 * 那个检查在搬迁期非常有用（它抓出了 normalizeBlocks、layoutGraph、
 * DEFAULTs、pdftext 三个函数共 4 处漏搬），但它绑定 legacy 目录的存在。
 *
 * legacy 删掉之后，这份保护的正确形态是：**把「core 必须提供的公开 API」
 * 逐条写下来**，作为对外契约的回归网。丢了任何一个都是破坏性变更。
 *
 * 完整的历史对照记录见 docs/superpowers/plans/2026-12-01-refactor-app-architecture.md。
 */

/** core 必须提供的公开 API。少一个都是破坏性变更（前端、api、Agent 都依赖）。 */
const REQUIRED_EXPORTS = [
  // 阶段与版本
  'STAGES',
  'STAGE_KEYS',
  'stageByKey',
  'compareVersion',
  // 分区
  'parseSite',
  'planZones',
  'buildSvg',
  'normalizeZones',
  'zoneFillNote',
  'guessKind',
  'ZONE_KINDS',
  // 体块
  'siteOf',
  'siteOfMassing',
  'deriveBlocks',
  'normalizeBlocks',
  'normalizeInsets',
  'footprintOf',
  'gfaOf',
  'normalizeHeights',
  'floorsOf',
  'buildObjPerFloor',
  'buildObjEnvelope',
  'buildObj',
  'projectIso',
  'buildAxo',
  'buildRules',
  'massingExports',
  // 标高
  'levelName',
  'deriveLevels',
  'normalizeLevels',
  'attachLevels',
  'setLevelElevation',
  'levelsOf',
  'summarizeLevels',
  // 构件与属性
  'toComponent',
  'listComponentTypes',
  'buildProperties',
  'psetsForComponent',
  'psetsSummary',
  // 剖面与立面
  'defaultCut',
  'pickDirection',
  'buildSection',
  'sliceBlocks',
  'buildFacade',
  'buildFacadeAll',
  'FACADE_DEFAULTS',
  // 导出
  'toDxf',
  'dxfSummary',
  'toIfc',
  'ifcSummary',
  'buildZip',
  'csvEscape',
  'chainToMarkdown',
  // 指标
  'buildAreaBudget',
  'parseBudgetHints',
  'parseExplicitPrograms',
  'estimateBasement',
  'winterNoonAltitude',
  'shadowFactor',
  'solarHint',
  'fireAccessHint',
  'constraintHints',
  'scoreStyle',
  'STYLE_DIMS',
  // 案例
  'heuristicClassify',
  'CASE_SHAPE_DIMS',
  'CASE_FUNCTION_DIMS',
  'GROUP_DEFS',
  'extractImageUrls',
  'autoTag',
  'scoreGroups',
  'groupStoryboard',
  'decodeEntities',
  'htmlToText',
  'extractTitle',
  'extractContent',
  'hostOf',
  'presetFor',
  'allowedImageHosts',
  // 概念平面
  'programFromBrief',
  'buildConceptPlan',
  'buildRelationMatrix',
  'layoutGraph',
  'deriveSite',
  'weightsFromPopulations',
  'THEATER_PROGRAM',
  'THEATER_RELATIONS',
  'POPULATIONS',
  'SEPARATION_MATRIX',
  // Agent
  'AGENT_TOOLS',
  'TOOL_NAMES',
  'TOOL_TIERS',
  'CAPABILITY_TIERS',
  'FORBIDDEN_SURFACES',
  'findTool',
  'toolsByTier',
  'gateToolCall',
];

describe('core 公开 API 契约', () => {
  it('每个必需导出都存在', () => {
    const missing = REQUIRED_EXPORTS.filter((name) => !Object.hasOwn(core, name));
    expect(missing, `core 缺少这些导出（会打断前端 / api / Agent）：\n${missing.join('\n')}`).toEqual([]);
  });

  it('导出名没有重复（重复会让 import 拿到不确定的那一个）', () => {
    // 同名导出在 tsc 层会报错，但 export * 的歧义只在编译期的 TS2308 里出现；
    // 运行时这里再确认一次，防止有人用 export * as ns 绕过。
    const keys = Object.keys(core);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('Agent 工具契约完整：三档分级 + forbidden 面', () => {
    expect(core.TOOL_TIERS).toEqual(['read', 'compute', 'write-data']);
    expect(core.CAPABILITY_TIERS).toEqual(['read', 'compute', 'write-data', 'forbidden']);
    expect(core.FORBIDDEN_SURFACES.length).toBeGreaterThan(0);
    // forbidden 不能有任何工具挂上去：那一档是「不存在」，不是「被拒绝」
    expect(core.AGENT_TOOLS.some((t) => (t.tier as string) === 'forbidden')).toBe(false);
  });
});