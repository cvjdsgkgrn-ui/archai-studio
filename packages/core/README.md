# @archai/core

纯算法层：数据契约、几何计算、指标估算、平面规划与导出格式。全部是纯函数与纯数据，不做 IO、不碰框架，算法可单测、可替换，Agent 只能调用不能改写。

硬约束（由 `eslint-plugin-boundaries` + `no-restricted-imports` 强制）：

- 本包不得 import 任何框架、HTTP、React、Node IO 模块。
- 唯一运行时依赖是 `zod`。
- 分层顺序自下而上：`schemas`（数据契约）→ 算法（geometry / metrics / plan / export）→ 上层消费。

公开入口只有 `src/index.ts`，`package.json` 只暴露 `.`，不支持深路径导入。

## 导出面

`src/index.ts` 共 49 条 `export * from`，合计 451 个导出符号（type / interface 与 const / function 混排，无默认导出）。

| 层 | 模块 | 导出符号数 |
| --- | --- | --- |
| 阶段与版本 | `./stages.js` | 5 |
| 阶段与版本 | `./version.js` | 2 |
| 几何 | `./geometry/slice.js` | 2 |
| 几何 | `./geometry/levels.js` | 11 |
| 几何 | `./geometry/levelstore.js` | 9 |
| 几何 | `./geometry/components.js` | 11 |
| 几何 | `./geometry/properties.js` | 7 |
| 几何 | `./geometry/tolerance.js` | 3 |
| 几何 | `./geometry/backcheck.js` | 4 |
| 几何 | `./geometry/massing.js` | 21 |
| 几何 | `./geometry/zoning.js` | 16 |
| 几何 | `./geometry/section.js` | 14 |
| 几何 | `./geometry/facade.js` | 11 |
| 指标 | `./metrics/services-ground.js` | 13 |
| 指标 | `./metrics/area-budget.js` | 11 |
| 指标 | `./metrics/hints.js` | 13 |
| 指标 | `./metrics/constraints.js` | 9 |
| 指标 | `./metrics/style.js` | 11 |
| 指标 | `./metrics/classifier.js` | 8 |
| 指标 | `./metrics/images.js` | 11 |
| 指标 | `./metrics/presets.js` | 4 |
| 指标 | `./metrics/crawler.js` | 9 |
| 平面 | `./plan/site.js` | 8 |
| 平面 | `./plan/program.js` | 10 |
| 平面 | `./plan/attach.js` | 7 |
| 平面 | `./plan/flowpath.js` | 3 |
| 平面 | `./plan/snap.js` | 5 |
| 平面 | `./plan/adjacency.js` | 10 |
| 平面 | `./plan/power.js` | 7 |
| 平面 | `./plan/skeleton.js` | 7 |
| 平面 | `./plan/blocks.js` | 6 |
| 平面 | `./plan/flows.js` | 10 |
| 平面 | `./plan/render.js` | 8 |
| 平面 | `./plan/concept.js` | 8 |
| 导出 | `./export/zip.js` | 2 |
| 导出 | `./export/format.js` | 3 |
| 导出 | `./export/dxf.js` | 3 |
| 导出 | `./export/ifc.js` | 2 |
| 契约 | `./schemas/enums.js` | 26 |
| 契约 | `./schemas/common.js` | 17 |
| 契约 | `./schemas/project.js` | 15 |
| 契约 | `./schemas/zoning.js` | 10 |
| 契约 | `./schemas/massing.js` | 15 |
| 契约 | `./schemas/case.js` | 20 |
| 契约 | `./schemas/style.js` | 6 |
| 契约 | `./schemas/records.js` | 14 |
| 契约 | `./schemas/agent.js` | 10 |
| 契约 | `./schemas/deepen.js` | 2 |
| Agent 工具闸门 | `./agent/tools.js` | 12 |

注意：以下源码模块不在 `src/index.ts` 的导出面里，只能作为内部实现使用，外部包不要依赖。

- `src/schemas/deepen-adapter.ts`、`src/schemas/deepen-roundtrip.ts`：深化指令的 Python 形状适配与往返序列化。
- `src/stage/status.ts`：阶段状态字面值（同样未导出，见下文 stage 清单）。
- `src/lora/*`（`caption-template.ts`、`dataset-audit.ts`、`inference-request.ts`）：LoRA 数据集与请求构造，未进入公开入口。

```ts
import { STAGES, stageByKey, planZones, buildObj } from '@archai/core';
```

## schemas 清单

`schemas` 是全部数据契约的唯一来源：zod Schema 常量、由 `z.infer` 推导的类型、以及少量纯校验/换算助手。

| 模块 | Schema 常量 | 推导类型 | 辅助导出 |
| --- | --- | --- | --- |
| `src/schemas/enums.ts` | `ZONE_KIND_KEYS`, `ZONE_KINDS`, `CHAIN_KIND_KEYS`, `CHAIN_KINDS`, `ASSET_KIND_KEYS`, `ASSET_KINDS`, `STYLE_DIM_KEYS`, `STYLE_DIMS`, `DEBATE_DIMENSION_KEYS`, `DEBATE_DIMENSIONS`, `SHAPE_DIM_KEYS`, `SHAPE_DIMS`, `FUNCTION_DIM_KEYS`, `FUNCTION_DIMS`, `IMAGE_GROUP_KEYS`, `IMAGE_GROUPS`, `COMPONENT_KIND_KEYS`, `EVIDENCE_TIERS` | `ZoneKindKey`, `ChainKindKey`, `AssetKindKey`, `StyleDimKey`, `DebateDimensionKey`, `ImageGroupKey`, `ComponentTypeKey`, `EvidenceTier` | — |
| `src/schemas/common.ts` | `IdSchema`, `PctSchema`, `MetersSchema`, `AreaSchema`, `IsoTimeSchema`, `ShortNameSchema`, `LongTextSchema`, `JsonObjectSchema`, `RectSchema`, `SiteRectSchema`, `PointSchema` | `Rect` | `parseJsonColumn`, `clamp`, `round`, `cnNumber`, `truncate` |
| `src/schemas/project.ts` | `SiteDataSchema`, `CreateProjectSchema`, `UpdateProjectSchema`, `ProjectSchema`, `ProjectCountsSchema`, `StageDoneSchema`, `ProjectOverviewSchema` | `SiteData`, `CreateProjectInput`, `UpdateProjectInput`, `Project`, `ProjectCounts`, `StageDone`, `ProjectOverview` | `computeStageDone` |
| `src/schemas/zoning.ts` | `ZoneSchema`, `ZoningSchema`, `CreateZoningSchema`, `UpdateZoningSchema` | `Zone`, `Zoning`, `CreateZoningInput`, `UpdateZoningInput` | `isBuildableZone`, `zoneArea` |
| `src/schemas/massing.ts` | `InsetSchema`, `BlockSchema`, `LevelSchema`, `MassingSummarySchema`, `MassingSchema`, `CreateMassingSchema`, `UpdateMassingSchema`, `ComponentTypeSchema` | `Inset`, `Block`, `Level`, `MassingSummary`, `Massing`, `CreateMassingInput`, `UpdateMassingInput` | — |
| `src/schemas/case.ts` | `CaseSchema`, `CreateCaseSchema`, `UpdateCaseSchema`, `ClassificationSchema`, `CaseImageSchema`, `UpdateImageSchema`, `DebateRoundSchema`, `DebateSchema`, `CreateDebateSchema` | `Case`, `CreateCaseInput`, `UpdateCaseInput`, `Classification`, `CaseImage`, `UpdateImageInput`, `DebateRound`, `Debate`, `CreateDebateInput` | `SHAPE_KEYS`, `FUNCTION_KEYS` |
| `src/schemas/style.ts` | `StyleEvidenceSchema`, `StyleDimSchema`, `StyleSchema` | `StyleEvidence`, `StyleDim`, `Style` | — |
| `src/schemas/records.ts` | `ChainEntrySchema`, `AppendEntrySchema`, `AssetSchema`, `CreateAssetSchema`, `MemoSchema`, `CreateMemoSchema`, `AttachmentSchema` | `ChainEntry`, `AppendEntryInput`, `Asset`, `CreateAssetInput`, `Memo`, `CreateMemoInput`, `Attachment` | — |
| `src/schemas/agent.ts` | `ToolSpecSchema`, `AgentStepSchema`, `AgentRunSchema`, `AgentResultSchema`, `CAPABILITY_TIERS` | `ToolSpec`, `AgentStep`, `AgentRunInput`, `AgentResult`, `CapabilityTier` | — |
| `src/schemas/deepen.ts` | `DeepenInstructionSchema` | `DeepenInstruction` | — |

上表仅覆盖公开入口中的 10 个 schema 模块，共 135 个导出。另有 2 个深化相关内部模块（`deepen-adapter.ts`、`deepen-roundtrip.ts`，各 1 个导出）不对外。

## geometry 清单

`geometry` 负责从分区到体块、楼层、构件、剖面与立面的纯几何推导，以及 OBJ / SVG / DXF / IFC 前的几何数据准备。

| 模块 | 数量 | 导出符号 |
| --- | --- | --- |
| `src/geometry/slice.ts` | 2 | `Weighted`, `sliceRect` |
| `src/geometry/levels.ts` | 11 | `DEFAULT_SLAB`, `LevelKind`, `SiteVertical`, `SiteLike`, `outdoorGround`, `classifyLevel`, `FloorLevel`, `BlockLike`, `levelsOf`, `LevelSummary`, `summarizeLevels` |
| `src/geometry/levelstore.ts` | 9 | `ElevationKind`, `StoredLevel`, `levelName`, `deriveLevels`, `normalizeLevels`, `BlockWithLevel`, `resolveBlockLevels`, `attachLevels`, `setLevelElevation` |
| `src/geometry/components.ts` | 11 | `ParamSpec`, `ComponentTypeDef`, `COMPONENT_TYPES`, `COMPONENT_TYPE_KEYS`, `ComponentTypeName`, `typeForBlock`, `BlockForComponent`, `Component`, `toComponent`, `listComponentTypes`, `componentSummary` |
| `src/geometry/properties.ts` | 7 | `PSET_NAMES`, `PropValue`, `ComponentPsets`, `psetsForComponent`, `PropertiesDoc`, `buildProperties`, `psetsSummary` |
| `src/geometry/tolerance.ts` | 3 | `withinPct`, `withinAbs`, `formatDelta` |
| `src/geometry/backcheck.ts` | 4 | `BackcheckCriterion`, `BackcheckRow`, `BackcheckInput`, `backcheckRows` |
| `src/geometry/massing.ts` | 21 | `SiteInfo`, `ZoningLike`, `siteOf`, `siteOfMassing`, `DerivedBlock`, `deriveBlocks`, `normalizeInsets`, `footprintOf`, `gfaOf`, `normalizeHeights`, `floorsOf`, `normalizeBlocks`, `MassingBlock`, `buildObjPerFloor`, `buildObjEnvelope`, `buildObj`, `projectIso`, `buildAxo`, `MassingRules`, `buildRules`, `massingExports` |
| `src/geometry/zoning.ts` | 16 | `ZONE_STYLES`, `ZONE_PALETTE`, `Vertical`, `normalizeVertical`, `parseVertical`, `verticalSentence`, `ZoningSiteInfo`, `parseSite`, `PlannedZone`, `PlanResult`, `planZones`, `buildAnalysis`, `buildSvg`, `guessKind`, `normalizeZones`, `zoneFillNote` |
| `src/geometry/section.ts` | 14 | `SECTION_DIRECTIONS`, `SectionDirection`, `SectionSite`, `SectionCut`, `defaultCut`, `SectionSlice`, `SectionBlockSlices`, `sliceBlocks`, `GroundSegment`, `GroundProfile`, `groundProfile`, `pickDirection`, `SectionResult`, `buildSection` |
| `src/geometry/facade.ts` | 11 | `FACADE_DEFAULTS`, `FacadeStyle`, `FacadeParams`, `normalizeParams`, `Pt3`, `FacadeResult`, `buildFacade`, `FacadeAllResult`, `buildFacadeAll`, `facadeToObj`, `facadeSummary` |

合计 11 个模块、109 个导出。

## stage 清单

十阶段定义在 `src/stages.ts`，是全应用唯一来源：前端导航、后端 `/meta`、进度判定都从这里读，不允许在别处再写一份序号。

| 序号 | key | 名称 | 完成判据 | 操作名 |
| --- | --- | --- | --- | --- |
| 1 | `site` | 场地 | 场地边界存在 | 编辑场地 |
| 2 | `brief` | 任务书 | 任务书正文非空 | 保存任务书 |
| 3 | `cases` | 案例 | 至少 1 个案例 | 添加案例 |
| 4 | `debate` | 辩论 | 至少 1 轮辩论，且有收敛结论 | 发起辩论 |
| 5 | `zoning` | 分区 | 至少 1 个分区，且分区块非空 | 生成分区 |
| 6 | `massing` | 体块 | 至少 1 个体块，且体块数据非空 | 生成体块 |
| 7 | `style` | 风格 | 至少 1 次评估，且有维度分数 | 评估风格 |
| 8 | `chain` | 思维链 | 至少 1 条思维链记录 | 查看记录 |
| 9 | `assets` | 素材 | 至少 1 个素材 | 登记素材 |
| 10 | `deepen` | 深化 | 已生成 deepen.json 与 deepen.md | 生成深化指令 |

`stages.ts` 导出：`StageDef`、`STAGES`、`StageKey`、`STAGE_KEYS`、`stageByKey`（5 个）。

`src/stage/status.ts` 是阶段状态字面值的唯一来源，但**未进入 `src/index.ts`**：导出 `STAGE_STATUSES`、`StageStatus`、`isComplete`、`countCompleted`（4 个）。按当前源码，`done` 才算完成，其余 `pending` / `needs-human` 不计入完成数。
