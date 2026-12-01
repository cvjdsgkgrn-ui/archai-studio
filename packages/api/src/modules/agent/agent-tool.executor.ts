// Agent 工具执行器：把 core 的契约接到真实服务上。
//
// 三条硬约束：
//   1. **闸门是唯一入口**：任何工具都要先过 gateToolCall，没有旁路
//   2. **compute 档绝不写库**：算完就返回，落库是 save_* 的事
//   3. **数字只来自工具**：每个返回值都是确定性算法的输出，不夹带模型生成的数
import { Inject, Injectable } from '@nestjs/common';
import { gateToolCall, type ToolDefinition } from '@archai/core';
import { ProjectRepository } from '../project/project.repository.js';
import { ZoningService } from '../zoning/zoning.service.js';
import { MassingService } from '../massing/massing.service.js';
import { ChainService } from '../project/chain.service.js';
import { PROJECT_REPO } from '../project/project.tokens.js';
import { ZONING_SVC } from '../zoning/zoning.tokens.js';
import { MASSING_SVC } from '../massing/massing.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';

export interface ToolRunResult {
  ok: boolean;
  tool: string;
  result: unknown;
}

@Injectable()
export class AgentToolExecutor {
  constructor(
    @Inject(PROJECT_REPO) private readonly projects: ProjectRepository,
    @Inject(ZONING_SVC) private readonly zoning: ZoningService,
    @Inject(MASSING_SVC) private readonly massing: MassingService,
    @Inject(CHAIN_SVC) private readonly chain: ChainService,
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
      case 'compute_zoning': {
        // compute 档：不落库。为了拿到同一套算法结果，用 core 的 planZones 直接算。
        const project = this.projects.get(num(args.projectId));
        const brief = typeof args.brief === 'string' ? args.brief : String(project.brief ?? '');
        const site = typeof args.site === 'string' ? args.site : String(project.site ?? '');
        const { planZones } = await import('@archai/core');
        const base = planZones({ brief, site, siteData: project.site_data as never });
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
        const project = this.projects.get(num(args.projectId));
        const zoning = this.zoning.create(num(args.projectId), {
          site: String(project.site ?? ''),
          brief: String(project.brief ?? ''),
          siteData: project.site_data,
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
          })),
          totalFloorArea: massing.total_floor_area,
        };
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
        return {
          // 每个格式带一句「给谁用」，模型才不会把 DXF 说成给 Revit 的
          formats: [
            { format: 'OBJ', unit: '米', use: 'SketchUp / Rhino / Blender', blocks: massing.blocks.length },
            { format: 'DXF', unit: '毫米', use: 'AutoCAD / 中望 / 浩辰', faces: dxf.faces },
            { format: 'IFC4', unit: '米', use: 'Revit / ArchiCAD / BricsCAD', slabs: ifc.slabs, storeys: ifc.storeys },
            { format: 'SVG', unit: '米', use: '浏览器 / 矢量编辑', axo: out.axo.length > 0, section: out.section.length > 0 },
          ],
          totalFloorArea: massing.total_floor_area,
        };
      }
      case 'check_constraints': {
        const massing = this.massing.get(num(args.massingId));
        const { parseSetbacksFromText, checkConstraints, siteOfMassing } = await import('@archai/core');
        const site = siteOfMassing({ rules: massing.rules as { site?: Record<string, unknown> } }, null);
        const setbacks = parseSetbacksFromText(String(args.setbacks ?? ''));
        // checkConstraints 的真实签名只收 { site, setbacks }，返回 { rect, conflicts, ok }。
        // 它检查的是「退线后还剩多大地方」，**不检查体块是否越界** —— 越界要靠
        // buildableRect 与每块的位置自己比。这里两件都做，免得报个「合规」其实没查。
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
          // 这句必须出现在结论里：几何估算不构成规范判定
          disclaimer: '几何估算，不构成规范合规判定',
          buildable: report.rect,
          movedOut: outside.length,
          blocksOutOfBounds: outside.map((b) => b.label),
          conflicts: report.conflicts,
          ok: report.ok && outside.length === 0,
        };
      }
      case 'compute_area': {
        // 纯算术：不碰库，也不写任何缓存。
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
        // 每块各自按层数展开：不同层数的块不能合并成「总基底 × 平均层数」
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
        // parseBudgetHints 里的字段叫 totalGfa，不是 totalFloorArea
        const siteArea = num(args.siteArea) || Number(hints.totalGfa) || 0;
        // 只有面积没有宽深时按 4:3 推一个基地：这是估算，返回值里明确标注
        const width = siteArea > 0 ? Math.sqrt((siteArea * 4) / 3) : 80;
        const depth = siteArea > 0 ? Math.sqrt((siteArea * 3) / 4) : 60;
        const result = buildAreaBudget({
          site: { width: Math.round(width * 10) / 10, depth: Math.round(depth * 10) / 10, area: siteArea },
          hints,
          programs,
        });
        // 真实结构是 { info, zones, budget, analysis }：可建面积在 info，逐项预算在 budget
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
        // defaultCut 是 (site, direction, blocks)；buildSection 是 (blocks, site, name, options)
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
          // 只给摘要，完整图由前端另行取 SVG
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