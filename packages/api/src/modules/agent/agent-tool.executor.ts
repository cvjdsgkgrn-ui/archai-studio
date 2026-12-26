// Agent 工具执行器：把 core 的契约接到真实服务上。
//
// 三条硬约束：
//   1. **闸门是唯一入口**：任何工具都要先过 gateToolCall，没有旁路
//   2. **compute 档绝不写库**：算完就返回，落库是 save_* / append_* 的事
//   3. **数字只来自工具**：每个返回值都是确定性算法的输出，不夹带模型生成的数
import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  boundsOfPoints,
  gateToolCall,
  offlineSuggestion,
  parseSite,
  scoreStyle,
  STAGES,
  type StyleCase,
  type ToolDefinition,
} from '@archai/core';
import type * as schema from '../../db/schema.js';
import { ProjectRepository } from '../project/project.repository.js';
import { ZoningService } from '../zoning/zoning.service.js';
import { MassingService } from '../massing/massing.service.js';
import { ChainService } from '../project/chain.service.js';
import type { SiteService } from '../site/site.service.js';
import type { CaseService } from '../case/case.service.js';
import type { DebateService } from '../debate/debate.service.js';
import type { MemoService } from '../memo/memo.service.js';
import type { StyleService } from '../style/style.service.js';
import type { AssetService } from '../asset/asset.service.js';
import { PROJECT_REPO } from '../project/project.tokens.js';
import { ZONING_SVC } from '../zoning/zoning.tokens.js';
import { MASSING_SVC } from '../massing/massing.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';

export interface ToolRunResult {
  ok: boolean;
  tool: string;
  result: unknown;
}

export interface AgentToolExtras {
  sites?: SiteService;
  cases?: CaseService;
  debates?: DebateService;
  memos?: MemoService;
  styles?: StyleService;
  assets?: AssetService;
  db?: BetterSQLite3Database<typeof schema>;
}

function parseColumnGridArg(raw: unknown): { x: number; y: number } | undefined {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return undefined;
  const parts = text.split(',');
  if (parts.length > 2) return undefined;
  const gx = Number(parts[0]?.trim() ?? '');
  const gy = parts.length === 2 ? Number(parts[1]?.trim() ?? '') : gx;
  if (!Number.isFinite(gx) || !Number.isFinite(gy) || gx <= 0 || gy <= 0) return undefined;
  return { x: gx, y: gy };
}

@Injectable()
export class AgentToolExecutor {
  constructor(
    @Inject(PROJECT_REPO) private readonly projects: ProjectRepository,
    @Inject(ZONING_SVC) private readonly zoning: ZoningService,
    @Inject(MASSING_SVC) private readonly massing: MassingService,
    @Inject(CHAIN_SVC) private readonly chain: ChainService,
    private readonly extras: AgentToolExtras = {},
  ) {}

  /** 执行一次工具调用。闸门拒绝也走同一条返回路径，前端只需处理 ok!==true。 */
  async run(name: string, args: Record<string, unknown>, options: { allowWrite?: boolean } = {}): Promise<ToolRunResult> {
    const gate = gateToolCall(name, options);
    if (!gate.allowed) {
      return { ok: false, tool: name, result: { error: gate.reason } };
    }
    try {
      const result = await this.dispatch(gate.tool, args);
      return { ok: true, tool: name, result };
    } catch (err) {
      // 错误原文返回，不改写：模型要拿它如实告诉用户，前端也要能显示原因
      return { ok: false, tool: name, result: { error: (err as Error).message || String(err) } };
    }
  }

  private async dispatch(tool: ToolDefinition, args: Record<string, unknown>): Promise<unknown> {
    const num = (value: unknown): number => Number(value);
    switch (tool.name) {
      case 'list_projects': {
        return this.projects.list().map((p) => ({
          id: p.id,
          name: p.name,
          hasBrief: Boolean(String(p.brief ?? '').trim()),
          updatedAt: p.updated_at,
        }));
      }
      case 'get_project': {
        const project = this.projects.get(num(args.projectId));
        const counts = this.projects.counts(num(args.projectId));
        return {
          id: project.id,
          name: project.name,
          brief: project.brief,
          site: project.site,
          counts,
        };
      }
      case 'get_site': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.sites) return { error: '当前实例未挂载场地服务' };
        const s = this.extras.sites.get(pid);
        const bounds = boundsOfPoints(s.boundary ?? []);
        return {
          name: s.name,
          revision: s.revision,
          vertices: s.boundary.length,
          holes: s.holes.length,
          layers: s.layers.length,
          northAngle: s.north_angle,
          area: s.area,
          perimeter: s.perimeter,
          bounds: bounds
            ? {
                width: Math.round(bounds.width * 10) / 10,
                depth: Math.round(bounds.height * 10) / 10,
              }
            : null,
        };
      }
      case 'save_brief': {
        const pid = num(args.projectId);
        const cur = this.projects.get(pid);
        const nextBrief = typeof args.brief === 'string' ? args.brief : String(cur.brief ?? '');
        const nextSite = typeof args.site === 'string' ? args.site : String(cur.site ?? '');
        const text = `${nextSite}\n${nextBrief}`;
        const hasDims =
          /(\d+(?:\.\d+)?)\s*(?:m|米)?\s*[×xX*]\s*(\d+(?:\.\d+)?)/.test(text) ||
          /(\d+(?:\.\d+)?)\s*(?:㎡|m²|m2|平方米|平米)/i.test(text);
        const hasStreet = /临街|主干道|街道|街角|路口/.test(text);
        const parsed = parseSite({ site: nextSite, brief: nextBrief });
        const nextSiteData =
          hasDims || hasStreet
            ? {
                ...cur.site_data,
                ...(hasDims ? { width: parsed.width, depth: parsed.depth, area: parsed.area } : {}),
                ...(hasStreet ? { street: parsed.street } : {}),
              }
            : undefined;
        const updated = this.projects.update(pid, {
          brief: nextBrief,
          site: nextSite,
          ...(nextSiteData ? { site_data: nextSiteData } : {}),
        });
        return {
          id: updated.id,
          name: updated.name,
          briefLength: String(updated.brief ?? '').length,
          siteData: updated.site_data,
        };
      }
      case 'list_cases': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.cases) return { error: '当前实例未挂载案例服务' };
        return this.extras.cases.list(pid).map((c) => ({
          id: c.id,
          title: c.title,
          shape: c.category_shape || '未分类',
          function: c.category_function || '未分类',
          imageCount: c.image_count ?? 0,
        }));
      }
      case 'save_case': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.cases) return { error: '当前实例未挂载案例服务' };
        const created = await this.extras.cases.create(pid, {
          title: args.title,
          url: args.url,
          content: args.content,
          note: args.note,
          classify: true,
        });
        return {
          caseId: created.id,
          title: created.title,
          shape: created.category_shape,
          function: created.category_function,
        };
      }
      case 'get_debate': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.debates) return { error: '当前实例未挂载辩论服务' };
        const list = this.extras.debates.list(pid);
        const latest = list[0];
        if (!latest) return { count: 0, note: '还没有人机辩论记录' };
        return {
          debateId: latest.id,
          direction: latest.direction,
          resolution: latest.resolution,
          confidence: latest.confidence,
          rounds: latest.rounds.length,
          model: latest.model,
        };
      }
      case 'save_debate': {
        const pid = num(args.projectId);
        const project = this.projects.get(pid);
        if (!this.extras.debates) return { error: '当前实例未挂载辩论服务' };
        const rawDir = typeof args.direction === 'string' ? args.direction.trim() : '';
        const fallbackDir = String(project.brief ?? '').trim().slice(0, 80) || project.name;
        const created = await this.extras.debates.create(pid, {
          direction: rawDir || fallbackDir,
        });
        return {
          saved: true,
          debateId: created.id,
          direction: created.direction,
          resolution: created.resolution,
          confidence: created.confidence,
          rounds: created.rounds.length,
          model: created.model,
        };
      }
      case 'compute_zoning': {
        // compute 档：不落库，与 save_zoning 共用同一套第 1 阶段场地尺寸与任务书解析。
        const base = this.zoning.preview(num(args.projectId), {
          brief: typeof args.brief === 'string' ? args.brief : undefined,
          site: typeof args.site === 'string' ? args.site : undefined,
        });
        return {
          // 明确标注：这是算出来的，没有 id —— 保存后才有
          saved: false,
          site: { w: base.info.width, d: base.info.depth, area: base.info.area },
          zones: base.zones.map((z) => ({
            label: z.label,
            kind: z.kind,
            floors: z.floors,
            area: z.area,
          })),
          totalVolumeArea: base.zones
            .filter((z) => z.kind === 'volume')
            .reduce((sum, z) => sum + (z.area ?? 0), 0),
          analysis: base.analysis,
        };
      }
      case 'save_zoning': {
        const zoning = this.zoning.create(num(args.projectId), {
          name: typeof args.name === 'string' ? args.name : '',
        });
        return {
          zoningId: zoning.id,
          site: { w: zoning.site_w, d: zoning.site_d, area: zoning.site_area },
          zones: zoning.zones.map((z) => ({ id: z.id, label: z.label, kind: z.kind, floors: z.floors, area: z.area })),
        };
      }
      case 'compute_massing': {
        // 先确认项目存在：不存在就抛 404，而不是安静地返回空体块。
        this.projects.get(num(args.projectId));
        const zoningId = args.zoningId === undefined ? null : num(args.zoningId);
        const zoning = zoningId ? this.zoning.get(zoningId) : this.zoning.list(num(args.projectId))[0];
        if (!zoning) return { saved: false, blocks: [], note: '还没有分区，先算或保存一版分区' };
        const { deriveBlocks, normalizeBlocks, siteOf } = await import('@archai/core');
        const site = siteOf({
          site_w: zoning.site_w ?? 0,
          site_d: zoning.site_d ?? 0,
          site_area: zoning.site_area ?? 0,
          site_data: zoning.site_data as never,
          zones: zoning.zones,
        });
        const derived = deriveBlocks({
          site_w: zoning.site_w ?? 0,
          site_d: zoning.site_d ?? 0,
          site_area: zoning.site_area ?? 0,
          site_data: zoning.site_data as never,
          zones: zoning.zones,
        });
        const blocks = normalizeBlocks(derived.blocks, site);
        return {
          saved: false,
          site: { w: site.width, d: site.depth, area: site.area },
          blocks: blocks.map((b) => ({
            label: b.label,
            mW: b.mW,
            mD: b.mD,
            layers: b.layers,
            heights: b.heights,
            mH: b.mH,
            baseElev: b.baseElev,
          })),
        };
      }
      case 'save_massing': {
        const massing = this.massing.create(num(args.projectId), {
          zoningId: args.zoningId === undefined ? null : num(args.zoningId),
        });
        return {
          massingId: massing.id,
          blocks: massing.blocks.map((b) => ({
            id: b.id,
            label: b.label,
            mW: b.mW,
            mD: b.mD,
            layers: b.layers,
            mH: b.mH,
            ...(b.rotDeg !== undefined ? { rotDeg: b.rotDeg } : {}),
            ...(b.roof ? { roof: b.roof } : {}),
          })),
          totalFloorArea: massing.total_floor_area,
        };
      }
      case 'save_massing_form': {
        const pid = num(args.projectId);
        const project = this.projects.get(pid);
        const targetId = args.massingId === undefined ? null : num(args.massingId);
        const current = targetId ? this.massing.get(targetId) : this.massing.list(pid)[0];
        if (!current) {
          return { saved: false, error: '当前项目还没有体块方案，请先执行 save_massing 生成体块' };
        }
        if (Number(current.project_id) !== pid) {
          return { saved: false, error: '指定的体块方案不属于当前项目' };
        }

        const blockId = typeof args.blockId === 'string' ? args.blockId.trim() : '';
        const blockLabel = typeof args.blockLabel === 'string' ? args.blockLabel.trim() : '';
        const hasRot = args.rotDeg !== undefined && Number.isFinite(Number(args.rotDeg));
        const rawRoofType = typeof args.roofType === 'string' ? args.roofType.trim() : '';
        const validRoofType =
          rawRoofType === 'flat' || rawRoofType === 'shed' || rawRoofType === 'gable' || rawRoofType === 'hip'
            ? rawRoofType
            : null;
        const hasRoofHeight = args.roofHeight !== undefined && Number.isFinite(Number(args.roofHeight));
        const hasLayers = args.layers !== undefined && Number.isFinite(Number(args.layers));
        const hasFloorH = args.floorH !== undefined && Number.isFinite(Number(args.floorH));
        const hasBaseElev = args.baseElev !== undefined && Number.isFinite(Number(args.baseElev));
        const hasOx = args.ox !== undefined && Number.isFinite(Number(args.ox));
        const hasOy = args.oy !== undefined && Number.isFinite(Number(args.oy));
        const hasMW = args.mW !== undefined && Number.isFinite(Number(args.mW));
        const hasMD = args.mD !== undefined && Number.isFinite(Number(args.mD));
        const fitInside = args.fitInside === true || args.fitInside === 'true';
        const hasSetback = args.setback !== undefined && Number.isFinite(Number(args.setback));
        const hasSetbackN = args.setbackN !== undefined && Number.isFinite(Number(args.setbackN));
        const hasSetbackS = args.setbackS !== undefined && Number.isFinite(Number(args.setbackS));
        const hasSetbackE = args.setbackE !== undefined && Number.isFinite(Number(args.setbackE));
        const hasSetbackW = args.setbackW !== undefined && Number.isFinite(Number(args.setbackW));
        const hasAnySetback = hasSetback || hasSetbackN || hasSetbackS || hasSetbackE || hasSetbackW;
        const clampSetback = (v: unknown) => Math.max(0, Math.min(15, Math.round(Number(v) * 100) / 100));
        const round2 = (v: number) => Math.round(v * 100) / 100;

        let fitRect: { x: number; y: number; w: number; d: number } | null = null;
        if (fitInside) {
          const { buildableRect, normalizeSetbacks, parseSetbacksFromText, siteOfMassing } =
            await import('@archai/core');
          const site = siteOfMassing({ rules: current.rules as { site?: Record<string, unknown> } }, null);
          const siteData = (project.site_data ?? {}) as Record<string, unknown>;
          const rawSetbacks = siteData.setbacks ?? siteData.setback;
          const fromData = normalizeSetbacks(rawSetbacks, { width: site.width, depth: site.depth });
          const fromText = parseSetbacksFromText(`${String(project.site ?? '')}\n${String(project.brief ?? '')}`);
          const setbacks =
            fromData && !fromData.invalid
              ? fromData
              : fromText
                ? normalizeSetbacks(fromText, { width: site.width, depth: site.depth })
                : null;
          fitRect = buildableRect({ width: site.width, depth: site.depth }, setbacks);
        }

        let matchedCount = 0;
        const nextBlocks = current.blocks.map((b) => {
          const hit = blockId
            ? b.id === blockId
            : blockLabel
              ? b.label.includes(blockLabel)
              : true;
          if (!hit) return b;
          matchedCount += 1;

          const nextLayers = hasLayers
            ? Math.max(1, Math.min(40, Math.round(Number(args.layers))))
            : b.layers;
          const nextFloorH = hasFloorH
            ? Math.max(2.2, Math.min(8, Number(args.floorH)))
            : b.floorH;
          const nextHeights =
            hasLayers || hasFloorH
              ? Array.from({ length: nextLayers }, () => nextFloorH)
              : b.heights;
          const nextRoof =
            validRoofType !== null || hasRoofHeight
              ? {
                  type: validRoofType ?? b.roof?.type ?? 'flat',
                  height: Math.max(
                    0.5,
                    Math.min(15, hasRoofHeight ? Number(args.roofHeight) : b.roof?.height ?? 2.4),
                  ),
                }
              : b.roof;
          const nextBaseElev = hasBaseElev
            ? Math.max(-60, Math.min(60, round2(Number(args.baseElev))))
            : b.baseElev;
          let nextW = hasMW ? Math.max(2, Math.min(200, round2(Number(args.mW)))) : b.mW;
          let nextD = hasMD ? Math.max(2, Math.min(200, round2(Number(args.mD)))) : b.mD;
          let nextOx = hasOx ? round2(Number(args.ox)) : b.ox;
          let nextOy = hasOy ? round2(Number(args.oy)) : b.oy;

          if (fitRect && fitRect.w > 0 && fitRect.d > 0) {
            if (nextW > fitRect.w) nextW = Math.max(2, round2(fitRect.w));
            if (nextD > fitRect.d) nextD = Math.max(2, round2(fitRect.d));
            const maxOx = fitRect.x + Math.max(0, fitRect.w - nextW);
            const maxOy = fitRect.y + Math.max(0, fitRect.d - nextD);
            nextOx = round2(Math.min(Math.max(nextOx, fitRect.x), maxOx));
            nextOy = round2(Math.min(Math.max(nextOy, fitRect.y), maxOy));
          }

          const dx = nextOx - b.ox;
          const dy = nextOy - b.oy;
          const nextPolygon =
            Array.isArray(b.polygon) && b.polygon.length >= 3 && (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4)
              ? b.polygon.map((p) => ({ x: round2(p.x + dx), y: round2(p.y + dy) }))
              : b.polygon;

          const nextInsets = hasAnySetback
            ? (() => {
                const uniform = hasSetback ? clampSetback(args.setback) : null;
                const existingUpper = b.insets?.[nextLayers > 1 ? 1 : 0] ?? { n: 0, s: 0, e: 0, w: 0 };
                const n = hasSetbackN ? clampSetback(args.setbackN) : (uniform ?? existingUpper.n ?? 0);
                const s = hasSetbackS ? clampSetback(args.setbackS) : (uniform ?? existingUpper.s ?? 0);
                const e = hasSetbackE ? clampSetback(args.setbackE) : (uniform ?? existingUpper.e ?? 0);
                const w = hasSetbackW ? clampSetback(args.setbackW) : (uniform ?? existingUpper.w ?? 0);
                if (n === 0 && s === 0 && e === 0 && w === 0) return [];
                return Array.from({ length: nextLayers }, (_, idx) =>
                  nextLayers > 1 && idx === 0 ? { n: 0, s: 0, e: 0, w: 0 } : { n, s, e, w },
                );
              })()
            : b.insets;

          return {
            ...b,
            ox: nextOx,
            oy: nextOy,
            mW: nextW,
            mD: nextD,
            ...(nextPolygon ? { polygon: nextPolygon } : {}),
            layers: nextLayers,
            floorH: nextFloorH,
            heights: nextHeights,
            baseElev: nextBaseElev,
            ...(hasBaseElev ? { levelId: '' } : {}),
            insets: nextInsets,
            ...(hasRot ? { rotDeg: Number(args.rotDeg) } : {}),
            ...(nextRoof ? { roof: nextRoof } : {}),
          };
        });

        if (matchedCount === 0) {
          return {
            saved: false,
            error: `未找到匹配的体块（blockId=${blockId || '无'}，blockLabel=${blockLabel || '无'}）`,
          };
        }

        const updated = this.massing.update(current.id, { blocks: nextBlocks });
        return {
          saved: true,
          massingId: updated.id,
          updatedBlocks: matchedCount,
          totalFloorArea: updated.total_floor_area,
          ...(fitRect ? { fittedToBuildable: fitRect } : {}),
          blocks: updated.blocks.map((b) => ({
            id: b.id,
            label: b.label,
            ox: b.ox,
            oy: b.oy,
            mW: b.mW,
            mD: b.mD,
            layers: b.layers,
            mH: b.mH,
            baseElev: b.baseElev,
            rotDeg: b.rotDeg ?? 0,
            roof: b.roof ?? { type: 'flat', height: 0 },
            insets: b.insets,
            hasSetback: Array.isArray(b.insets) && b.insets.some((i) => i.n > 0 || i.s > 0 || i.e > 0 || i.w > 0),
          })),
        };
      }
      case 'compute_style': {
        const pid = num(args.projectId);
        const p = this.projects.get(pid);
        const corpus: StyleCase[] = (this.extras.cases?.list(pid) ?? []).map((c) => ({
          title: String(c.title ?? ''),
          content: String(c.content ?? ''),
        }));
        const res = scoreStyle({ brief: String(p.brief ?? ''), site: String(p.site ?? ''), cases: corpus });
        return {
          saved: false,
          leading: res.leading,
          dims: res.dims.map((d) => ({ key: d.key, label: d.label, score: d.score })),
          suggestion: res.suggestion || offlineSuggestion(res.leading),
        };
      }
      case 'save_style': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.styles) return { error: '当前实例未挂载风格服务' };
        const created = this.extras.styles.create(pid);
        return {
          saved: true,
          styleId: created.id,
          leading: created.leading,
          dims: created.dims,
          suggestion: created.suggestion ?? '',
        };
      }
      case 'list_assets': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.assets) return { error: '当前实例未挂载素材服务' };
        return this.extras.assets.list(pid).map((a) => ({
          id: a.id,
          name: a.name,
          kind: a.kind,
          path: a.path,
          url: a.url,
          tags: a.tags,
        }));
      }
      case 'save_asset': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.assets) return { error: '当前实例未挂载素材服务' };
        const created = this.extras.assets.create(pid, {
          name: args.name,
          kind: typeof args.kind === 'string' && args.kind.trim() ? args.kind.trim() : 'reference',
          path: typeof args.path === 'string' ? args.path : '',
          url: typeof args.url === 'string' ? args.url : '',
          note: typeof args.note === 'string' ? args.note : '',
        });
        return {
          saved: true,
          assetId: created.id,
          name: created.name,
          kind: created.kind,
        };
      }
      case 'get_deepen': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        const [latest] = this.massing.list(pid);
        if (!latest || latest.blocks.length === 0) {
          return { ok: false, note: '项目还没有体块，先做体块阶段' };
        }
        const columnGrid = parseColumnGridArg(args.columnGrid);
        const { buildDeepenInstruction, planBackcheck } = await import('@archai/core');
        const instruction = buildDeepenInstruction({
          projectId: pid,
          blocks: latest.blocks,
          levels: latest.levels,
          columnGrid,
        });
        const planned = planBackcheck(instruction);
        let totalFloors = 0;
        let totalComponents = 0;
        for (const blk of instruction.blocks) {
          totalFloors += blk.floors.length;
          for (const fl of blk.floors) {
            for (const comp of fl.components) {
              totalComponents += comp.qty;
            }
          }
        }
        return {
          ok: true,
          version: instruction.version,
          datum: instruction.datum,
          tolerance: instruction.tolerance,
          blocks: instruction.blocks.length,
          floors: totalFloors,
          totalComponents,
          checklistCount: planned.length,
          criteriaSample: planned.slice(0, 8).map((c) => ({
            ...(c.code ? { code: c.code } : {}),
            label: c.label,
            expected: c.expected,
            unit: c.unit,
          })),
        };
      }
      case 'save_deepen_check': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        const [latest] = this.massing.list(pid);
        if (!latest || latest.blocks.length === 0) {
          return { ok: false, note: '项目还没有体块，先做体块阶段' };
        }
        let rawMeasured: unknown = args.measured;
        if (typeof rawMeasured === 'string') {
          try {
            rawMeasured = JSON.parse(rawMeasured) as unknown;
          } catch {
            return { ok: false, error: 'measured 必须是 JSON 对象，键为回校项 code 或 label、值为数字' };
          }
        }
        if (!rawMeasured || typeof rawMeasured !== 'object' || Array.isArray(rawMeasured)) {
          return { ok: false, error: 'measured 必须是 JSON 对象，键为回校项 code 或 label、值为数字' };
        }
        const measured: Record<string, number> = {};
        for (const [k, v] of Object.entries(rawMeasured as Record<string, unknown>)) {
          const n = typeof v === 'number' ? v : Number(v);
          if (Number.isFinite(n)) measured[k] = n;
        }
        const columnGrid = parseColumnGridArg(args.columnGrid);
        const { backcheckRows, buildDeepenInstruction, fillActuals, planBackcheck } = await import('@archai/core');
        const instruction = buildDeepenInstruction({
          projectId: pid,
          blocks: latest.blocks,
          levels: latest.levels,
          columnGrid,
        });
        const planned = planBackcheck(instruction);
        const { filled, unanswered } = fillActuals(planned, measured);
        const rows = backcheckRows({ criteria: filled });
        const total = rows.length;
        const pass = rows.filter((row) => row.verdict === 'ok').length;
        const summary = { total, pass, fail: total - pass, unanswered: unanswered.length };
        const payload = { ok: true, projectId: pid, rows, summary, unanswered };
        let archived = false;
        if (this.extras.db) {
          try {
            this.extras.db.run(
              sql`INSERT INTO backcheck_runs (project_id, payload) VALUES (${pid}, ${JSON.stringify(payload)})`,
            );
            this.extras.db.run(
              sql`DELETE FROM backcheck_runs
                  WHERE project_id = ${pid}
                    AND id NOT IN (
                      SELECT id FROM backcheck_runs WHERE project_id = ${pid} ORDER BY id DESC LIMIT 20
                    )`,
            );
            archived = true;
          } catch {
            archived = false;
          }
        }
        return { ...payload, saved: archived, archived };
      }
      case 'list_chain': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        const limit = Math.min(Math.max(Number(args.limit) || 12, 1), 30);
        const entries = this.chain.list(pid).slice(-limit);
        return entries.map((e) => ({
          seq: e.seq,
          kind: e.kind,
          title: e.title,
          body: String(e.body ?? '').slice(0, 120),
        }));
      }
      case 'get_overview': {
        const pid = num(args.projectId);
        const project = this.projects.get(pid);
        const counts = this.projects.counts(pid);
        const stale = this.projects.staleStages(pid, counts);
        const stageMap = this.projects.stageDone(project, counts, stale);
        const stages = STAGES.map((s) => ({
          index: s.index,
          key: s.key,
          label: s.label,
          status: stageMap[s.key] ?? 'pending',
          ...(stale[s.key] ? { staleReasons: stale[s.key]!.reasons } : {}),
        }));
        const staleStages = stages
          .filter((s) => Boolean(stale[s.key]))
          .map((s) => `${s.index}.${s.label}（${stale[s.key]!.reasons.join('、')}）`);
        return {
          projectId: project.id,
          name: project.name,
          doneCount: stages.filter((s) => s.status === 'done').length,
          totalStages: stages.length,
          missing: stages.filter((s) => s.status === 'pending').map((s) => `${s.index}.${s.label}`),
          staleStages,
          stale,
          stages,
          counts,
        };
      }
      case 'list_memos': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.memos) return { error: '当前实例未挂载备忘录服务' };
        return this.extras.memos.list(pid).slice(-20).map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          pinned: Boolean(m.pinned),
          createdAt: m.created_at,
        }));
      }
      case 'append_memo': {
        const pid = num(args.projectId);
        this.projects.get(pid);
        if (!this.extras.memos) return { error: '当前实例未挂载备忘录服务' };
        const row = this.extras.memos.add(pid, { content: String(args.content ?? ''), role: 'user' });
        return { memoId: row.id, content: row.content };
      }
      case 'inspect_exports': {
        const massing = this.massing.get(num(args.massingId));
        if (Number(massing.project_id) !== num(args.projectId)) {
          return { error: '这个体块属于别的项目' };
        }
        const out = this.massing.exports(Number(args.massingId));
        const savedSite = (massing.rules.site ?? {}) as { width?: number; depth?: number };
        const dxf = (await import('@archai/core')).dxfSummary({ blocks: massing.blocks }, {
          w: Number(savedSite.width ?? 0) || 0,
          d: Number(savedSite.depth ?? 0) || 0,
        } as never);
        const ifc = (await import('@archai/core')).ifcSummary({ blocks: massing.blocks });
        const roofBlocks = massing.blocks.filter((b) => b.roof && b.roof.type !== 'flat');
        const rotatedBlocks = massing.blocks.filter((b) => Math.abs(Number(b.rotDeg) || 0) >= 0.01);
        const maxRidgeHeight = Math.round(
          Math.max(
            0,
            ...massing.blocks.map(
              (b) =>
                (Number(b.baseElev) || 0) +
                (Number(b.mH) || 0) +
                (b.roof && b.roof.type !== 'flat' ? Number(b.roof.height) || 0 : 0),
            ),
          ) * 100,
        ) / 100;
        return {
          // 每个格式带一句「给谁用」，模型才不会把 DXF 说成给 Revit 的
          formats: [
            { format: 'OBJ', unit: '米', use: 'SketchUp / Rhino / Blender', blocks: massing.blocks.length },
            { format: 'DXF', unit: '毫米', use: 'AutoCAD / 中望 / 浩辰', faces: dxf.faces },
            { format: 'IFC4', unit: '米', use: 'Revit / ArchiCAD / BricsCAD', slabs: ifc.slabs, storeys: ifc.storeys },
            { format: '3DM', unit: '米', use: 'Rhino（闭合实体 Brep，含旋转与坡屋顶）', blocks: massing.blocks.length, roofs: roofBlocks.length },
            { format: 'GLB/GLTF', unit: '米', use: '浏览器实时三维导出（含表皮与坡屋顶）', blocks: massing.blocks.length },
            { format: 'SVG', unit: '米', use: '浏览器 / 矢量编辑', axo: out.axo.length > 0, section: out.section.length > 0 },
          ],
          formSummary: {
            blocks: massing.blocks.length,
            roofBlocks: roofBlocks.length,
            rotatedBlocks: rotatedBlocks.length,
            maxRidgeHeight,
          },
          totalFloorArea: massing.total_floor_area,
        };
      }
      case 'check_constraints': {
        const massing = this.massing.get(num(args.massingId));
        const { parseSetbacksFromText, checkConstraints, siteOfMassing } = await import('@archai/core');
        const site = siteOfMassing({ rules: massing.rules as { site?: Record<string, unknown> } }, null);
        const setbacks = parseSetbacksFromText(String(args.setbacks ?? ''));
        const report = checkConstraints({
          site: { width: site.width, depth: site.depth },
          setbacks,
        });
        const outside = massing.blocks.filter(
          (b) =>
            (b.ox ?? 0) < report.rect.x - 0.01 ||
            (b.oy ?? 0) < report.rect.y - 0.01 ||
            (b.ox ?? 0) + (b.mW ?? 0) > report.rect.x + report.rect.w + 0.01 ||
            (b.oy ?? 0) + (b.mD ?? 0) > report.rect.y + report.rect.d + 0.01,
        );
        return {
          disclaimer: '几何估算，不构成规范合规判定',
          buildable: report.rect,
          movedOut: outside.length,
          blocksOutOfBounds: outside.map((b) => b.label),
          conflicts: report.conflicts,
          ok: report.ok && outside.length === 0,
        };
      }
      case 'compute_area': {
        const raw = String(args.rects ?? '[]');
        let rects: { w?: number; d?: number; floors?: number }[];
        try {
          const parsed = JSON.parse(raw) as unknown;
          rects = Array.isArray(parsed) ? (parsed as { w?: number; d?: number; floors?: number }[]) : [];
        } catch {
          return { error: 'rects 必须是 JSON 数组，如 [{"w":28,"d":22,"floors":2}]' };
        }
        if (!rects.length) return { error: 'rects 为空，算不出面积' };
        const siteArea = num(args.siteArea);
        const base = rects.reduce((sum, r) => sum + (Number(r.w) || 0) * (Number(r.d) || 0), 0);
        const total = rects.reduce(
          (sum, r) => sum + (Number(r.w) || 0) * (Number(r.d) || 0) * (Number(r.floors) || 1),
          0,
        );
        return {
          disclaimer: '几何计算，不含规范扣除；实际报建面积以当地口径为准',
          siteArea,
          footprint: Math.round(base * 10) / 10,
          totalFloorArea: Math.round(total * 10) / 10,
          far: siteArea > 0 ? Math.round((total / siteArea) * 100) / 100 : null,
          coverage: siteArea > 0 ? Math.round((base / siteArea) * 1000) / 1000 : null,
          rects: rects.length,
        };
      }
      case 'compute_budget': {
        const { buildAreaBudget, parseBudgetHints, parseExplicitPrograms } = await import('@archai/core');
        const brief = String(args.brief ?? '');
        if (!brief.trim()) return { error: '任务书为空，算不出预算' };
        const hints = parseBudgetHints(brief);
        const programs = parseExplicitPrograms(brief);
        const siteArea = num(args.siteArea) || Number(hints.totalGfa) || 0;
        const width = siteArea > 0 ? Math.sqrt((siteArea * 4) / 3) : 80;
        const depth = siteArea > 0 ? Math.sqrt((siteArea * 3) / 4) : 60;
        const result = buildAreaBudget({
          site: { width: Math.round(width * 10) / 10, depth: Math.round(depth * 10) / 10, area: siteArea },
          hints,
          programs,
        });
        return {
          disclaimer: '按任务书关键词估算，不替代人工核对',
          estimatedSite: siteArea > 0 ? { width: Math.round(width), depth: Math.round(depth) } : null,
          siteArea,
          buildableArea: result.info.buildableArea,
          openArea: result.info.openArea,
          maxFloors: result.info.maxFloors,
          totalGfaRequired: result.budget.totalGfaRequired,
          zones: result.zones.map((z) => ({ label: z.label, area: z.area, floors: z.floors })),
          analysis: result.analysis,
        };
      }
      case 'compute_shadow': {
        const { winterNoonAltitude, shadowFactor } = await import('@archai/core');
        const latitude = Number.isFinite(Number(args.latitude)) ? Number(args.latitude) : 31.3;
        const height = num(args.height);
        if (!(height > 0)) return { error: 'height 必须是正数（米）' };
        const altitude = winterNoonAltitude(latitude);
        const factor = shadowFactor(latitude);
        if (altitude === null || factor === null) return { error: '纬度超出可计算范围' };
        return {
          disclaimer: '几何估算，不构成日照合规判定；实际以规划部门日照分析为准',
          latitude,
          height,
          altitude: Math.round(altitude * 100) / 100,
          shadowFactor: Math.round(factor * 1000) / 1000,
          shadowLength: Math.round(height * factor * 100) / 100,
        };
      }
      case 'compute_section': {
        const massing = this.massing.get(num(args.massingId));
        const { buildSection, defaultCut, pickDirection, siteOfMassing } = await import('@archai/core');
        const site = siteOfMassing({ rules: massing.rules as { site?: Record<string, unknown> } }, null);
        const sectionSite = { width: site.width, depth: site.depth };
        const dir =
          typeof args.dir === 'string' && args.dir
            ? args.dir
            : pickDirection(sectionSite, massing.blocks as never);
        const cut = defaultCut(sectionSite, dir, massing.blocks as never);
        const section = buildSection(massing.blocks as never, sectionSite, 'Agent 剖切', {
          direction: dir,
          cut,
        });
        return {
          disclaimer: '几何交线，不含构造层次与净高',
          dir: section.direction,
          cutAt: Math.round(section.cut.at * 100) / 100,
          span: section.span,
          range: section.range,
          sliced: section.sliced,
          floating: section.floating,
          missed: section.missed,
          note: '要图请调 GET /massings/:id/section',
        };
      }
      case 'append_note': {
        const entry = this.chain.append(num(args.projectId), {
          kind: 'note',
          title: String(args.title ?? ''),
          body: String(args.body ?? ''),
        });
        return { entryId: entry?.id, seq: entry?.seq, title: entry?.title };
      }
      default:
        // 理论上到不了这里：闸门已按 core 的工具表校验过名字。
        return { error: `未实现的工具：${tool.name}` };
    }
  }
}
