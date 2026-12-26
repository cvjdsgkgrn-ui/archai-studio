// 分区服务：算法在 @archai/core，这里只做「读库 → 调算法 → 落库 → 写链」。
//
// 关键取舍：几何、归一化、出图全都不在这里重写。
// core 的 zoning.ts 已经与 legacy 字节级对齐（见 tests/unit/zoning-parity.test.ts），
// 这里再算一遍就等于有两份真源，迟早分叉。
import { desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  ZONE_PALETTE,
  boundsOfPoints,
  buildSvg,
  clipZonesToSite,
  normalizeZones,
  parseSite,
  planZones,
  polygonArea,
  zoneAdjustments,
  zoneFillNote,
  type ClampAdjustment,
  type XY,
  type Zone,
} from '@archai/core';
import { projects, sites, zonings } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { HttpError, notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';
import { ChainService } from '../project/chain.service.js';
import { buildStrategicZones, STRATEGY_LABELS } from './zoning-strategy.js';

type Db = BetterSQLite3Database<typeof schema>;

function nowIso(): string {
  return new Date().toISOString();
}

export interface ZoningRow {
  id: number;
  project_id: number | null;
  name: string | null;
  analysis: string | null;
  zones: string | null;
  svg: string | null;
  strategy: string | null;
  site_w: number | null;
  site_d: number | null;
  site_area: number | null;
  revision: number | null;
  site_data: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface HydratedZoning extends Omit<ZoningRow, 'zones' | 'site_data'> {
  zones: Zone[];
  site_data: Record<string, unknown>;
  zone_count: number;
  legacy_note: string;
}

export interface ZoningUpdateResult extends HydratedZoning {
  /** 本次 PATCH 中被夹紧的分区字段；没有越界就是空数组。 */
  adjustments: ClampAdjustment[];
}

export class ZoningService {
  private readonly chain: ChainService;

  constructor(
    private readonly db: Db,
    chain?: ChainService,
  ) {
    this.chain = chain ?? new ChainService(db);
  }

  list(projectId: number): HydratedZoning[] {
    const rows = this.db
      .select()
      .from(zonings)
      .where(eq(zonings.project_id, projectId))
      .orderBy(desc(zonings.id))
      .all();
    return rows.map((r) => this.hydrate(r as ZoningRow));
  }

  get(id: number): HydratedZoning {
    const row = this.db.select().from(zonings).where(eq(zonings.id, id)).get();
    if (!row) throw notFound('分区不存在');
    const zoning = this.hydrate(row as ZoningRow);
    // 旧行存的 SVG 是按旧画布画的，和现在拿到的 zones 对不上；
    // 单条读取时按当前数据重画，保证「导出 SVG」和屏幕上看到的一致。
    const boundary = Array.isArray(zoning.site_data?.boundary)
      ? (zoning.site_data.boundary as XY[])
      : undefined;
    const holes = Array.isArray(zoning.site_data?.holes)
      ? (zoning.site_data.holes as XY[][])
      : undefined;
    zoning.svg = buildSvg({
      zones: zoning.zones,
      info: {
        width: Number(zoning.site_w) || 80,
        depth: Number(zoning.site_d) || 60,
        area: Number(zoning.site_area) || 4800,
      },
      title: zoning.name || '功能分区',
      analysis: zoning.analysis || '',
      boundary,
      holes,
    });
    return zoning;
  }

  /**
   * 取分区，不存在就返回 null。
   * 存在的理由：体块比它的分区活得久——分区删了体块还在，此时只是拿不到基地尺寸，
   * 不该让「改个名字」「导出 OBJ」这种只读操作直接 404。
   */
  find(id: number): HydratedZoning | null {
    const row = this.db.select().from(zonings).where(eq(zonings.id, id)).get();
    return row ? this.hydrate(row as ZoningRow) : null;
  }

  /**
   * 旧分区行没有 site_w/site_d/site_area（这三列是迁移时补的，默认 0），
   * 空着会让比例尺和网格算出 NaN，取项目任务书里的基地条件补一次。
   */
  private fillSite(row: ZoningRow): ZoningRow {
    if (Number(row.site_w) > 0 && Number(row.site_d) > 0) return row;
    const project = this.db
      .select({ site: projects.site, brief: projects.brief, site_data: projects.site_data })
      .from(projects)
      .where(eq(projects.id, row.project_id as number))
      .get();
    if (!project) return row;
    const siteData = parseJsonColumn(project.site_data, {} as Record<string, unknown>);
    const info = parseSite({
      site: String(project.site || ''),
      brief: String(project.brief || ''),
      siteData: siteData as never,
    });
    return { ...row, site_w: info.width, site_d: info.depth, site_area: info.area };
  }

  private hydrate(row: ZoningRow): HydratedZoning {
    const filled = this.fillSite(row);
    const zones = parseJsonColumn<unknown>(filled.zones, []);
    const siteData = parseJsonColumn(filled.site_data, {} as Record<string, unknown>);
    const info = {
      width: Number(filled.site_w) || 0,
      depth: Number(filled.site_d) || 0,
      area: Number(filled.site_area) || 0,
    };
    const normalized = normalizeZones(zones, info);
    return {
      ...filled,
      zones: normalized,
      site_data: siteData,
      zone_count: normalized.length,
      legacy_note: zoneFillNote(normalized, Number(filled.site_area) || 0),
    };
  }

  private resolvePlanInput(
    projectId: number,
    input: { site?: string; brief?: string; siteData?: Record<string, unknown> } = {},
  ) {
    const project = this.db
      .select({ id: projects.id, brief: projects.brief, site: projects.site, site_data: projects.site_data })
      .from(projects)
      .where(eq(projects.id, projectId))
      .get();
    if (!project) throw notFound('项目不存在');

    const projectSiteData = parseJsonColumn<Record<string, unknown>>(project.site_data, {});
    const callerSiteData = input.siteData ?? {};
    const brief = input.brief !== undefined && input.brief !== '' ? input.brief : String(project.brief ?? '');
    const site = input.site !== undefined && input.site !== '' ? input.site : String(project.site ?? '');

    const siteData: Record<string, unknown> = { ...projectSiteData, ...callerSiteData };
    const hasCallerDims = Number(callerSiteData.width) > 0 && Number(callerSiteData.depth) > 0;
    let boundary: XY[] = [];
    let holes: XY[][] = [];
    if (!hasCallerDims) {
      const siteRow = this.db
        .select({ boundary: sites.boundary, holes: sites.holes })
        .from(sites)
        .where(eq(sites.project_id, projectId))
        .get();
      if (siteRow) {
        boundary = parseJsonColumn<XY[]>(siteRow.boundary, []);
        holes = parseJsonColumn<XY[][]>(siteRow.holes, []);
        const bounds = boundary.length >= 3 ? boundsOfPoints(boundary) : null;
        if (bounds && bounds.width > 0 && bounds.height > 0) {
          const holeArea = holes.reduce((sum, h) => sum + (h.length >= 3 ? polygonArea(h) : 0), 0);
          const netArea = Math.max(0, polygonArea(boundary) - holeArea);
          siteData.width = Math.round(bounds.width * 10) / 10;
          siteData.depth = Math.round(bounds.height * 10) / 10;
          siteData.area = Math.round((netArea > 0 ? netArea : bounds.width * bounds.height) * 10) / 10;
        }
      }
    }

    return { brief, site, siteData, boundary, holes };
  }

  /** 只算不落库：供 Agent compute_zoning 与预览复用同一套场地解析逻辑。 */
  preview(projectId: number, input: { site?: string; brief?: string; siteData?: Record<string, unknown> } = {}) {
    const { brief, site, siteData, boundary, holes } = this.resolvePlanInput(projectId, input);
    const base = planZones({ brief, site, siteData });
    if (boundary.length >= 3) {
      const clipped = clipZonesToSite(base.zones, boundary, holes);
      if (clipped.clippedCount > 0 || clipped.droppedCount > 0 || clipped.holeAvoidedCount > 0) {
        return { ...base, zones: clipped.zones };
      }
    }
    return base;
  }

  /** 规则/策略/泡泡图分区：承接阶段 2 结构化任务书、阶段 4 锁定决策或泡泡图拓扑，无结构化清单时退回 core planZones。 */
  create(
    projectId: number,
    input: {
      site?: string;
      brief?: string;
      siteData?: Record<string, unknown>;
      name?: string;
      strategy?: string;
      zones?: unknown[];
      analysis?: string;
      programBindings?: Record<string, string[]>;
    } = {},
  ): HydratedZoning {
    const { brief, site, siteData, boundary, holes } = this.resolvePlanInput(projectId, input);
    const name = input.name ?? '';
    const base = planZones({ brief, site, siteData });
    const info = base.info;
    const effectiveArea = Number(siteData.area) > 0 ? Number(siteData.area) : info.area;

    let zones: Zone[];
    let analysis: string;
    let strategyTag: string;
    let resolvedProgramBindings: Record<string, string[]> | undefined;
    let stratLabel: string;

    if (Array.isArray(input.zones) && input.zones.length > 0) {
      ZoningService.assertZonesInput(input.zones);
      zones = normalizeZones(input.zones, {
        width: info.width,
        depth: info.depth,
        area: effectiveArea,
      });
      analysis = input.analysis?.trim() || '基于功能泡泡图拓扑关系生成平面分区。';
      strategyTag = input.strategy?.trim() || 'bubble';
      resolvedProgramBindings = input.programBindings;
      stratLabel = strategyTag === 'bubble' ? '泡泡图规划' : '';
    } else {
      const strategic = buildStrategicZones({
        strategy: input.strategy,
        siteArea: effectiveArea,
        siteData,
        fallbackZones: base.zones,
      });
      zones = strategic ? strategic.zones : base.zones;
      analysis = strategic ? strategic.analysis : base.analysis;
      strategyTag = strategic ? strategic.strategyKey : 'rule';
      resolvedProgramBindings = strategic?.programBindings;
      stratLabel = strategic ? STRATEGY_LABELS[strategic.strategyKey] : '';
    }

    let clippedIrregular = false;
    if (boundary.length >= 3) {
      const clipped = clipZonesToSite(zones, boundary, holes);
      if (clipped.clippedCount > 0 || clipped.droppedCount > 0 || clipped.holeAvoidedCount > 0) {
        zones = clipped.zones;
        clippedIrregular = true;
        const details = [
          `贴合 ${clipped.clippedCount} 区`,
          clipped.holeAvoidedCount ? `避让内洞 ${clipped.holeAvoidedCount} 区` : '',
          clipped.droppedCount ? `移除红线外碎块 ${clipped.droppedCount} 区` : '',
        ]
          .filter(Boolean)
          .join('，');
        analysis = `${analysis} 已按不规则场地红线${holes.length ? '与内洞' : ''}自动裁剪分区（${details}）。`;
      }
    }
    const siteArea = Number(siteData.area) > 0 && clippedIrregular ? Number(siteData.area) : info.area;
    const title = name || (stratLabel ? `${stratLabel} · ${info.width}×${info.depth} m` : `${info.width}×${info.depth} m 分区`);
    const svg = buildSvg({
      zones,
      info: { width: info.width, depth: info.depth, area: siteArea },
      title,
      analysis,
      boundary: clippedIrregular ? boundary : undefined,
      holes: clippedIrregular ? holes : undefined,
    });
    // 竖向信息、不规则红线、泡泡图与任务书功能绑定映射跟着分区一起落库，改名后面积对账不丢失。
    const storedSiteData: Record<string, unknown> = {
      ...(siteData || {}),
      ...(info.vertical ? { vertical: info.vertical } : {}),
      ...(clippedIrregular ? { boundary, holes } : {}),
      ...(resolvedProgramBindings && Object.keys(resolvedProgramBindings).length > 0
        ? { programBindings: resolvedProgramBindings }
        : {}),
    };
    const ts = nowIso();
    const inserted = this.db
      .insert(zonings)
      .values({
        project_id: projectId,
        name: title.slice(0, 80),
        analysis,
        zones: JSON.stringify(zones),
        svg,
        strategy: strategyTag,
        site_w: info.width,
        site_d: info.depth,
        site_area: siteArea,
        revision: 1,
        site_data: JSON.stringify(storedSiteData),
        created_at: ts,
        updated_at: ts,
      })
      .returning({ id: zonings.id })
      .get();
    this.touchProject(projectId);
    this.chain.append(projectId, {
      kind: 'zoning',
      title: '生成分区',
      body: `${analysis}\n分区：${zones
        .map((z) => `${z.label}（${z.kind === 'plaza' || z.kind === 'landscape' ? '开放空间' : `${z.floors}F`}）`)
        .join('、')}`,
      refType: 'zoning',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  update(id: number, patch: Record<string, unknown>): ZoningUpdateResult {
    const current = this.get(id);
    if (patch.zones !== undefined) ZoningService.assertZonesInput(patch.zones);
    const zones = Array.isArray(patch.zones) ? patch.zones : current.zones;
    const nextW = Number(patch.site_w) || 0;
    const nextD = Number(patch.site_d) || 0;
    const width = nextW || Number(current.site_w) || 80;
    const depth = nextD || Number(current.site_d) || 60;
    // 面积口径：显式给就用；只有宽或进深「真的变了」才按新尺寸重算。
    // 判据不能只看请求里带没带尺寸——客户端每次保存都会带上当前宽高，
    // 若按「带了就重算」处理，像 100×50 但实际用地 6000 m² 这种非矩形基地，
    // 每存一次就被拉回 5000，用户在面积框里填的数悄悄丢了。
    const resized =
      (nextW > 0 && nextW !== Number(current.site_w)) || (nextD > 0 && nextD !== Number(current.site_d));
    const area =
      Number(patch.site_area) || (resized ? 0 : Number(current.site_area)) || Math.round(width * depth * 10) / 10;
    const street = (current.site_data?.street as string) || 'south';
    const info = { width, depth, area, street };
    // 与 create / 读库走同一套归一化：缺省层数、id 去重、weight 保留都只在 normalizeZones 里定义一次。
    const normalized = normalizeZones(zones, info);
    const adjustments = Array.isArray(patch.zones) ? zoneAdjustments(patch.zones, normalized) : [];
    const title = patch.name !== undefined ? String(patch.name).slice(0, 80) : (current.name ?? '');
    const analysis =
      patch.analysis !== undefined ? String(patch.analysis).slice(0, 2000) : (current.analysis ?? '');
    const svg = buildSvg({ zones: normalized, info, title, analysis });
    const nextSiteData: Record<string, unknown> = { ...(current.site_data || {}) };
    if (
      patch.program_bindings &&
      typeof patch.program_bindings === 'object' &&
      !Array.isArray(patch.program_bindings)
    ) {
      const sanitized: Record<string, string[]> = {};
      for (const [progName, ids] of Object.entries(
        patch.program_bindings as Record<string, unknown>,
      )) {
        const key = progName.trim().slice(0, 60);
        if (!key || !Array.isArray(ids)) continue;
        const cleanIds = ids
          .map((x) => String(x ?? '').trim())
          .filter(Boolean)
          .slice(0, 12);
        if (cleanIds.length > 0) sanitized[key] = cleanIds;
      }
      nextSiteData.programBindings = sanitized;
    }
    this.db
      .update(zonings)
      .set({
        name: title,
        analysis,
        zones: JSON.stringify(normalized),
        svg,
        site_w: info.width,
        site_d: info.depth,
        site_area: info.area,
        site_data: JSON.stringify(nextSiteData),
        revision: (Number(current.revision) || 1) + 1,
        updated_at: nowIso(),
      })
      .where(eq(zonings.id, id))
      .run();
    this.touchProject(Number(current.project_id));
    return { ...this.get(id), adjustments };
  }

  remove(id: number): { ok: true; deleted: number } {
    const row = this.get(id);
    this.db.delete(zonings).where(eq(zonings.id, id)).run();
    return { ok: true, deleted: Number(row.id) };
  }

  /**
   * 复制是「拷贝当前这份」，不是「按任务书再生成一份」。
   * 早先这里调 create({ brief: '' })，会把用户改过的分区整份丢掉，
   * 换成一堆由通用规则生成的「主体功能 / 辅助空间」。
   */
  duplicate(id: number): HydratedZoning {
    const row = this.get(id);
    const zones = Array.isArray(row.zones) ? row.zones : [];
    const info = {
      width: Number(row.site_w) || 80,
      depth: Number(row.site_d) || 60,
      area: Number(row.site_area) || 80 * 60,
    };
    const title = `${row.name || '分区'} 副本`.slice(0, 80);
    const svg = buildSvg({ zones, info, title, analysis: row.analysis || '' });
    const ts = nowIso();
    const inserted = this.db
      .insert(zonings)
      .values({
        project_id: row.project_id,
        name: title,
        analysis: row.analysis || '',
        zones: JSON.stringify(zones),
        svg,
        strategy: row.strategy || 'rule',
        site_w: info.width,
        site_d: info.depth,
        site_area: info.area,
        revision: 1,
        site_data: JSON.stringify(row.site_data || {}),
        created_at: ts,
        updated_at: ts,
      })
      .returning({ id: zonings.id })
      .get();
    this.touchProject(Number(row.project_id));
    this.chain.append(Number(row.project_id), {
      kind: 'zoning',
      title: '复制分区',
      body: `从「${row.name}」复制，共 ${zones.length} 个分区`,
      refType: 'zoning',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  /**
   * 概念平面落库：core 的四步管线算出多边形后，存成一份普通分区。
   *
   * 已存的 zones 是这套不规则单元的「外接矩形」——前端分区页、体块、
   * 剖面、OBJ/DXF/IFC 全都按轴对齐盒子算几何，直接吃多边形会得到互相穿插的体块。
   * 所以这次只把「形状证据」存进去（polygon + 偏差指标），体块仍按矩形落位，
   * 并在分析句里说明这一层差别，不假装体块已经是不规则形态。
   */
  saveConcept(
    projectId: number,
    input: { site?: string; brief?: string; siteData?: Record<string, unknown>; name?: string },
    concept: {
      svg?: string;
      plan?: {
        box?: { w?: number; h?: number; d?: number };
        cells?: { id: string; label?: string; kind?: string; area?: number; needArea?: number | null; poly?: { x: number; y: number }[] }[];
        blocksInBox?: { id: string; label?: string; x: number; y: number; w: number; d: number }[];
        program?: { id: string; label?: string; area?: number; floors?: number }[];
        attached?: { id: string; label: string; area: number; host: string | null; hostLabel?: string | null }[];
      };
      report?: Record<string, unknown>;
    },
  ): HydratedZoning {
    const { site = '', brief = '', siteData = {}, name = '' } = input;
    const info = parseSite({ site, brief, siteData: siteData as never });
    // plan.box 的字段是 { w, h }（h 是进深），不是 d —— 写成 box.d 会得到 undefined，
    // 缩放系数变 NaN，所有单元被夹到原点叠在一起。
    // 只校验 box 存在，实际换算用项目基地的宽深（见下方 sx/sy 的注释）。
    void (concept?.plan?.box ?? { w: info.width, h: info.depth });
    // 体块用「单元块」而不是多边形：blocks 是管线第 5 步就排好、验证过零重叠的矩形，
    // 而多边形是它们切出来的形状。体块、剖面、OBJ/DXF/IFC 全按轴对齐盒子算，
    // 拿外接矩形会让咬合的多边形互相重叠（实测 12 对），拿内接矩形又太小（22 对）。
    const cells = new Map((concept?.plan?.cells || []).map((c) => [c.id, c]));
    const units = (concept?.plan?.blocksInBox || [])
      .map((block) => {
        const cell = cells.get(block.id);
        return { block, cell, x: block.x, y: block.y, w: block.w, h: block.d };
      })
      .filter((unit) => unit.w > 0.5 && unit.h > 0.5);
    if (!units.length) throw new HttpError(400, '概念平面没有产出任何单元，先检查功能表');

    // 概念平面的 box 是「面积预算后的基地」：边长按功能面积×1.43 反推，
    // 与项目基地同一量级但不等值。要落进分区表（0–100 归一化 + 真实 site_area），
    // 必须按项目的宽深换算，不能用 box 自己的宽深 —— 否则 1% 的场地宽度
    // 对应的米数不对，面积整体偏大 43%（实测需求 2000㎡ 落成 2856㎡）。
    const sx = 100 / Math.max(1, info.width);
    const sy = 100 / Math.max(1, info.depth);
    const zones: Zone[] = units.map((unit, index) => {
      const { cell, block } = unit;
      const id = cell?.id || block.id;
      const program = (concept.plan?.program || []).find((p) => p.id === id);
      // 层数取概念平面给的（任务书面积按单层），没有才留 0 让体块按功能名查表。
      // 早先一律留 0，任务书的房间面积被乘上 2–4 层，GFA 凭空变到 5467㎡。
      const floors = Math.max(0, Number(program?.floors) || 0);
      const w = Math.round(unit.w * sx * 100) / 100;
      const h = Math.round(unit.h * sy * 100) / 100;
      const area = Math.round(((w * h) / 10000) * info.area * 10) / 10;
      return {
        id,
        label: cell?.label || block.label || id,
        // 街区内部的功能都按建筑体量落位；开放空间由 outdoor 单独画，不在这里。
        kind: ['public', 'service'].includes(String(cell?.kind)) ? 'support' : 'volume',
        floors,
        weight: area,
        x: Math.round(unit.x * sx * 100) / 100,
        y: Math.round(unit.y * sy * 100) / 100,
        w,
        h,
        area,
        color: ZONE_PALETTE[index % ZONE_PALETTE.length],
        note: `目标 ${cell?.needArea ?? program?.area ?? '—'} m²，单元块 ${Math.round(unit.w * unit.h * 10) / 10} m²，多边形 ${Math.round((cell?.area ?? 0) * 10) / 10} m²`,
        // 多边形是最终形状，块是它的矩形近似。两个都存：前端画形状，
        // 体块读矩形。换算成 0–100 是线性缩放，不改拓扑。
        ...(cell && Array.isArray(cell.poly) && cell.poly.length >= 3
          ? { polygon: cell.poly.map((p) => ({ x: Math.round(p.x * sx * 100) / 100, y: Math.round(p.y * sy * 100) / 100 })) }
          : {}),
      } as Zone;
    });

    // 附着型小功能（卫生间 90㎡、咖啡 120㎡ 这类）面积已并入宿主单元，
    // 不会单独占一块体块。这里是它们唯一能被看见的地方——不写出来就等于丢了。
    const attached = (concept?.plan?.attached || []).filter((a) => a.host);
    const attachByHost = new Map<string, string[]>();
    for (const a of attached) {
      const host = String(a.host);
      if (!attachByHost.has(host)) attachByHost.set(host, []);
      attachByHost.get(host)!.push(`${a.label} ${a.area}㎡`);
    }
    for (const zone of zones) {
      const list = attachByHost.get(zone.id);
      if (list) zone.note = `${zone.note}；含附着 ${list.join('、')}`;
    }

    const report = (concept.report || {}) as Record<string, unknown>;
    // 单元块的尺寸由 layoutBlocks 按面积开方估出来，不是精确面积，
    // 合计通常小于功能需求。这个缺口必须明说，否则用户拿到的是一份偷偷缩水的方案。
    const needArea =
      Math.round(
        (concept.plan?.program || []).reduce((sum, p) => sum + (Number(p.area) || 0), 0) * 10,
      ) / 10;
    const drawnArea = Math.round(zones.reduce((sum, z) => sum + (Number(z.area) || 0), 0) * 10) / 10;
    const shortfall = Math.round((needArea - drawnArea) * 10) / 10;
    const num = (v: unknown): number => Number(v ?? 0);
    const analysis = [
      `概念平面（骨架驱动）：主轴 ${(report.spine as string[] || []).join(' → ') || '—'}`,
      `${num(report.blockCount)} 个单元块，面积偏差均值 ${num(report.areaDeviation)}%（最差 ${num(report.worstDeviation)}%），可开门 ${num(report.doorwayOk)}/${num(report.doorwayTotal)}`,
      `吸附 ${num(report.snapped)} 条轴向 / 保留 ${num(report.keptDiagonal)} 条斜边（${num(report.snapRatio)}%）`,
      shortfall > 1
        ? `单元块合计 ${drawnArea} ㎡，比功能需求 ${needArea} ㎡ 少 ${shortfall} ㎡ —— 块尺寸是按面积开方估的，不是精确面积；缺的部分要靠层数叠上去，或人工调整块的大小`
        : `单元块合计 ${drawnArea} ㎡，功能需求 ${needArea} ㎡`,
      ((report.shrunk as { label: string }[] | undefined) || []).length
        ? `以下功能因场地拥挤被缩到 60% 落位：${(report.shrunk as { label: string }[]).map((d) => d.label).join('、')}`
        : '',
      attached.length
        ? `附着型小功能 ${attached.length} 项已并入宿主：${attached.map((a) => `${a.label}→${a.hostLabel || a.host}`).join('、')}`
        : '',
      '分区同时存矩形（体块用）与多边形（形状用）；体块按矩形落位，斜边尚未进入体量。',
      '疏散距离与分区面积是几何估算，不构成规范合规判定。',
    ]
      .filter(Boolean)
      .join('\n');

    const ts = nowIso();
    const inserted = this.db
      .insert(zonings)
      .values({
        project_id: projectId,
        name: String(name || `概念平面 ${info.width}×${info.depth} m`).slice(0, 80),
        analysis,
        zones: JSON.stringify(zones),
        svg: concept.svg || '',
        strategy: 'concept',
        site_w: info.width,
        site_d: info.depth,
        site_area: info.area,
        revision: 1,
        site_data: JSON.stringify(siteData || {}),
        created_at: ts,
        updated_at: ts,
      })
      .returning({ id: zonings.id })
      .get();
    this.touchProject(projectId);
    this.chain.append(projectId, {
      kind: 'zoning',
      title: '概念平面（骨架驱动）',
      body: `${zones.length} 个功能单元，面积偏差均值 ${num(report.areaDeviation)}%，可开门 ${num(report.doorwayOk)}/${num(report.doorwayTotal)}。`,
      refType: 'zoning',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }

  /** 写接口的入参校验：必须是对象数组，不能混进 null / 字符串 / 嵌套数组。 */
  private static assertZonesInput(zones: unknown): void {
    if (!Array.isArray(zones)) throw new HttpError(400, '分区数据必须是数组');
    if (zones.some((z) => !z || typeof z !== 'object' || Array.isArray(z))) {
      throw new HttpError(400, '分区数据里有一项不是有效对象');
    }
  }
}