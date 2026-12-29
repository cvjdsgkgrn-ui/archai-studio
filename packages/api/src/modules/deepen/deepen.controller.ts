// 深化 API：把项目最新一版体块与标高装配成 archai-deepen/1 指令。
// 装配口径全在 @archai/core 的 buildDeepenInstruction（ADR-0010：派生视图，不复制几何），
// 本控制器只做「取体块 → 判空 → 交给 core → 包装响应 / 转 Markdown」，
// 外加把回校判定结果整份存进 backcheck_runs 留档（存不下只记日志，不影响响应）。
//
// 依赖说明：DeepenModule 本轮不允许改，没有 imports: [MassingModule]，
// 因此不能按 massing.controller 那样 @Inject(MASSING_SVC)。这里注入 @Global 的 DB_HANDLE，
// 用同一份连接组装同一个 MassingService，读到的仍是同一套 hydrate 逻辑（含旧记录的 levels 补推）。
// 后续若允许动 module，把这段换成 constructor(@Inject(MASSING_SVC) svc: MassingService) 即可。
import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Logger,
  Optional,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  DEFAULT_BACKCHECK_THRESHOLDS,
  DeepenGeometrySchema,
  ReadbackComponentSchema,
  backcheckRows,
  buildDeepenGeometry,
  buildDeepenInstruction,
  clampBackcheckThresholds,
  evaluateEscalation,
  evaluateModelBackcheck,
  fillActuals,
  planBackcheck,
  renderModelBackcheckMarkdown,
  siteOfMassing,
  type BackcheckCriterion,
  type BackcheckRow,
  type BackcheckThresholds,
  type DeepenGeometry,
  type DeepenInstruction,
  type EscalationDecision,
  type ModelBackcheckReport,
} from '@archai/core';
import { AdminGuard } from '../../common/admin-guard.js';
import { workerRequest } from '../../common/worker-client.js';
import * as schema from '../../db/schema.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { MassingService, type HydratedMassing } from '../massing/massing.service.js';
import { ZoningService } from '../zoning/zoning.service.js';
import { SETTINGS_SVC } from '../settings/settings.tokens.js';
import type { SettingsService } from '../settings/settings.service.js';

/** 取不到体块时的固定话术：契约里写死，前端按字符串判断阶段。 */
const NO_MASSING_NOTE = '项目还没有体块，先做体块阶段';

type DeepenReadResponse =
  | { ok: true; projectId: number; instruction: DeepenInstruction }
  | { ok: false; projectId: number; note: string };

type DeepenChecklistResponse =
  | { ok: true; projectId: number; criteria: BackcheckCriterion[] }
  | { ok: false; projectId: number; note: string };

/** 实测回填后的复核汇总：fail 含判负与答不上来之外的全部条目。 */
type DeepenCheckSummary = {
  total: number;
  pass: number;
  fail: number;
  unanswered: number;
};

type DeepenCheckOk = {
  ok: true;
  projectId: number;
  rows: BackcheckRow[];
  summary: DeepenCheckSummary;
  unanswered: string[];
};

type DeepenCheckResponse = DeepenCheckOk | { ok: false; projectId: number; note: string };

/** 回校历史里的一行：payload 已还原，只透出前端要用的摘要字段。 */
type DeepenCheckRun = {
  id: number;
  kind?: string;
  createdAt: string;
  summary: DeepenCheckSummary | null;
  verdict?: string;
  stageStatus?: string;
  autoDeepenPaused?: boolean;
  total: number;
};

type DeepenCheckHistoryResponse = {
  ok: true;
  projectId: number;
  runs: DeepenCheckRun[];
};

/** 表格单元格转义：体块名可能带竖线，不转义会把列冲散。 */
function cell(text: string): string {
  return text.replace(/\|/g, '\\|');
}

/**
 * "6,6"（x,y 米）或 "6"（x=y=6）→ { x, y }；空值、多于两段、非正数一律返回 undefined，
 * 交给 core 的默认 8×8。
 */
function parseColumnGrid(grid?: string | null): { x: number; y: number } | undefined {
  // 重复查询串（?columnGrid=6&columnGrid=8）或 JSON 里传了数字时拿到的不是 string，
  // 按「非法」处理直接回落，别让后面的 .split 抛 500。
  if (typeof grid !== 'string') return undefined;
  const parts = grid.split(',');
  if (parts.length > 2) return undefined;
  const x = Number(parts[0]?.trim() ?? '');
  const y = parts.length === 2 ? Number(parts[1]?.trim() ?? '') : x;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x <= 0 || y <= 0) return undefined;
  return { x, y };
}

/** 指令转 Markdown 表格：一行 = 一个体块的一层，构件挂在该层上。 */
function toMarkdown(instruction: DeepenInstruction): string {
  const lines = [
    `# 深化作业单 · 项目 ${instruction.projectId}`,
    '',
    `- 版本：${instruction.version}（单位 ${instruction.units}）`,
    `- 正负零：${instruction.datum.level}，标高 ${instruction.datum.elevation} mm`,
    `- 容差：面积 ±${instruction.tolerance.areaPct}% / 高度 ±${instruction.tolerance.heightPct}% / 覆盖 ±${instruction.tolerance.coveragePct}% / 标高 ±${instruction.tolerance.elevationMm} mm`,
    '',
    '| 体块 | 名称 | 楼层 | 层高(mm) | 构件 |',
    '| --- | --- | --- | --- | --- |',
  ];
  for (const block of instruction.blocks) {
    for (const floor of block.floors) {
      const components = floor.components.length
        ? floor.components.map((component) => `${component.id} ×${component.qty}`).join('、')
        : '—';
      lines.push(
        `| ${cell(block.id)} | ${cell(block.name)} | ${cell(floor.level)} | ${floor.heightMm} | ${cell(components)} |`,
      );
    }
  }
  return `${lines.join('\n')}\n`;
}

@ApiTags('deepen')
@Controller()
export class DeepenController {
  private readonly massing: MassingService;
  private readonly logger = new Logger(DeepenController.name);

  constructor(
    @Inject(DB_HANDLE) private readonly db: BetterSQLite3Database<typeof schema>,
    @Optional() @Inject(SETTINGS_SVC) private readonly settings?: SettingsService,
  ) {
    this.massing = new MassingService(db, new ZoningService(db));
  }

  private thresholds(): BackcheckThresholds {
    if (!this.settings) return { ...DEFAULT_BACKCHECK_THRESHOLDS };
    const all = this.settings.all();
    return clampBackcheckThresholds(all.backcheck as Partial<BackcheckThresholds> | undefined);
  }

  private workerConfig(): { enabled: boolean; url: string; timeoutMs: number; token: string } {
    if (!this.settings) {
      return { enabled: false, url: 'http://192.168.31.89:8765', timeoutMs: 60000, token: '' };
    }
    const all = this.settings.all();
    const w = (all.worker ?? {}) as Record<string, unknown>;
    return {
      enabled: Boolean(w.enabled),
      url: typeof w.url === 'string' && w.url.trim() ? w.url.trim() : 'http://192.168.31.89:8765',
      timeoutMs: Number(w.timeoutMs) || 60000,
      token: this.settings.workerToken(),
    };
  }

  /** 读取项目最近连续触发 needs-human 的次数（仅看 model-readback / worker-run）。 */
  private priorConsecutiveFailures(projectId: number): number {
    try {
      const rows = this.db.all(
        sql`SELECT payload FROM backcheck_runs WHERE project_id = ${projectId} ORDER BY id DESC LIMIT 10`,
      ) as Array<{ payload: string }>;
      let count = 0;
      for (const row of rows) {
        let parsed: Record<string, unknown> | null = null;
        try {
          parsed = JSON.parse(row.payload) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (parsed?.kind !== 'model-readback' && parsed?.kind !== 'worker-run') continue;
        const esc = parsed.escalation as Record<string, unknown> | undefined;
        if (esc?.triggered === true) count += 1;
        else break;
      }
      return count;
    } catch {
      return 0;
    }
  }

  /** 写入一条思维链留痕（转人工触发时自动调用）。 */
  private appendChainEntry(projectId: number, title: string, body: string): void {
    try {
      const maxRow = this.db.get(
        sql`SELECT COALESCE(MAX(seq), 0) AS max_seq FROM chain_entries WHERE project_id = ${projectId}`,
      ) as { max_seq?: number } | undefined;
      const nextSeq = Number(maxRow?.max_seq ?? 0) + 1;
      this.db.run(
        sql`INSERT INTO chain_entries (project_id, seq, kind, title, body, created_at)
            VALUES (${projectId}, ${nextSeq}, 'note', ${title}, ${body}, ${new Date().toISOString()})`,
      );
    } catch (error) {
      this.logger.warn(
        `写入转人工思维链失败（project ${projectId}）：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** 归档任意类型的回校记录到 backcheck_runs（保持 20 条上限，不改表结构）。 */
  private archiveRecord(projectId: number, payload: Record<string, unknown>): void {
    try {
      this.db.run(
        sql`INSERT INTO backcheck_runs (project_id, payload, created_at) VALUES (${projectId}, ${JSON.stringify(payload)}, ${new Date().toISOString()})`,
      );
      this.db.run(
        sql`DELETE FROM backcheck_runs
            WHERE project_id = ${projectId}
              AND id NOT IN (
                SELECT id FROM backcheck_runs WHERE project_id = ${projectId} ORDER BY id DESC LIMIT 20
              )`,
      );
    } catch (error) {
      this.logger.warn(
        `回校判定落库或裁剪未完成（project ${projectId}）：${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private archiveBackcheck(payload: DeepenCheckOk): void {
    this.archiveRecord(payload.projectId, { kind: 'manual', ...payload });
  }

  private geometryOf(projectId: number): { geometry: DeepenGeometry } | { note: string } {
    const massing = this.latestMassing(projectId);
    if (!massing) return { note: NO_MASSING_NOTE };
    const projectRow = this.db.get(
      sql`SELECT id, name FROM projects WHERE id = ${projectId}`,
    ) as { id: number; name?: string } | undefined;
    const site = siteOfMassing(massing as { rules?: { site?: Record<string, unknown> } });
    return {
      geometry: buildDeepenGeometry({
        projectId,
        projectName: projectRow?.name || `项目 ${projectId}`,
        zoningId: massing.zoning_id ?? null,
        massingId: massing.id,
        site,
        blocks: massing.blocks,
        levels: massing.levels,
      }),
    };
  }

  private runModelVerification(
    projectId: number,
    input: {
      readback: unknown[];
      frozen?: unknown;
      elapsedMs?: number;
      maxComponentElapsedMs?: number;
      modelPath?: string;
      kind?: 'model-readback' | 'worker-run';
    },
  ):
    | {
        ok: true;
        projectId: number;
        verifiedAt: string;
        report: ModelBackcheckReport;
        markdown: string;
        escalation: EscalationDecision;
      }
    | { ok: false; projectId: number; note: string } {
    const currentRes = this.geometryOf(projectId);
    if ('note' in currentRes) return { ok: false, projectId, note: currentRes.note };

    let frozenGeom = currentRes.geometry;
    if (input.frozen !== undefined) {
      const parsedFrozen = DeepenGeometrySchema.safeParse(input.frozen);
      if (!parsedFrozen.success) {
        return {
          ok: false,
          projectId,
          note: `frozen 指令格式不合法：${parsedFrozen.error.issues[0]?.message ?? '校验失败'}`,
        };
      }
      frozenGeom = parsedFrozen.data;
    }

    const parsedReadback = [] as ReturnType<typeof ReadbackComponentSchema.parse>[];
    for (let i = 0; i < input.readback.length; i += 1) {
      const parsed = ReadbackComponentSchema.safeParse(input.readback[i]);
      if (!parsed.success) {
        return {
          ok: false,
          projectId,
          note: `readback[${i}] 格式不合法：${parsed.error.issues[0]?.message ?? '校验失败'}`,
        };
      }
      parsedReadback.push(parsed.data);
    }

    const reportRes = evaluateModelBackcheck({
      frozen: frozenGeom,
      readback: parsedReadback,
      current: currentRes.geometry,
      thresholds: this.thresholds(),
    });
    if (!reportRes.ok) return { ok: false, projectId, note: reportRes.note };

    const priorFailures = this.priorConsecutiveFailures(projectId);
    const escalation = evaluateEscalation({
      projectId,
      report: reportRes,
      elapsedMs: input.elapsedMs,
      maxComponentElapsedMs: input.maxComponentElapsedMs,
      priorConsecutiveFailures: priorFailures,
      modelPath: input.modelPath,
    });

    const kind = input.kind ?? 'model-readback';
    this.archiveRecord(projectId, {
      kind,
      projectId,
      report: reportRes,
      escalation: {
        triggered: escalation.triggered,
        stageStatus: escalation.stageStatus,
        reasons: escalation.reasons,
        consecutiveFailures: escalation.consecutiveFailures,
        autoDeepenPaused: escalation.autoDeepenPaused,
      },
      summary: {
        total: reportRes.current.criteria.length,
        pass: reportRes.current.criteria.filter((c) => c.pass).length,
        fail: reportRes.current.criteria.filter((c) => !c.pass).length,
        unanswered: 0,
      },
      elapsedMs: input.elapsedMs,
      maxComponentElapsedMs: input.maxComponentElapsedMs,
      modelPath: input.modelPath,
    });

    if (escalation.triggered && escalation.chainEntry) {
      this.appendChainEntry(projectId, escalation.chainEntry.title, escalation.chainEntry.body);
    }

    return {
      ok: true,
      projectId,
      verifiedAt: new Date().toISOString(),
      report: reportRes,
      markdown: renderModelBackcheckMarkdown(reportRes),
      escalation,
    };
  }

  /** 最新一版体块；没有记录或记录里 0 体块都算「还没有体块」。 */
  private latestMassing(projectId: number): HydratedMassing | null {
    const [latest] = this.massing.list(projectId);
    return latest && latest.blocks.length > 0 ? latest : null;
  }

  /**
   * 取体块 + 装配指令，四个路由共用这一处。
   *
   * 以前 read / markdown / checklist / check 各自 latestMassing + buildDeepenInstruction，
   * 同一份逻辑抄四遍：改一处漏一处，同一项目在不同入口就会拿到不一致的指令（柱网只有部分
   * 入口生效正是这么来的）。
   *
   * grid 形如 "6,6" 或 "6"（后者表示 x=y=6）。解析失败静默回落到 core 的默认 8×8：
   * 柱网是配置偏好，不是契约，传错不该把整次判定拦成 400。
   */
  private instructionOf(
    id: number,
    grid?: string | null,
  ): { instruction: DeepenInstruction } | { note: string } {
    const massing = this.latestMassing(id);
    if (!massing) return { note: NO_MASSING_NOTE };
    return {
      instruction: buildDeepenInstruction({
        projectId: id,
        blocks: massing.blocks,
        levels: massing.levels,
        columnGrid: parseColumnGrid(grid),
      }),
    };
  }

  @Get('projects/:id/deepen')
  @ApiOperation({ summary: '深化：按项目取深化指令' })
  read(
    @Param('id', ParseIntPipe) id: number,
    @Query('columnGrid') grid?: string,
  ): DeepenReadResponse {
    const source = this.instructionOf(id, grid);
    if ('note' in source) return { ok: false, projectId: id, note: source.note };
    return { ok: true, projectId: id, instruction: source.instruction };
  }

  @Get('projects/:id/deepen/markdown')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  @ApiOperation({ summary: '深化：按项目取深化作业单 Markdown' })
  markdown(@Param('id', ParseIntPipe) id: number, @Query('columnGrid') grid?: string): string {
    const source = this.instructionOf(id, grid);
    if ('note' in source) return `${source.note}\n`;
    return toMarkdown(source.instruction);
  }

  @Get('projects/:id/deepen/checklist')
  @ApiOperation({ summary: '深化：按项目取回校清单（计划阶段，未实测）' })
  checklist(
    @Param('id', ParseIntPipe) id: number,
    @Query('columnGrid') grid?: string,
  ): DeepenChecklistResponse {
    const source = this.instructionOf(id, grid);
    if ('note' in source) return { ok: false, projectId: id, note: source.note };
    return { ok: true, projectId: id, criteria: planBackcheck(source.instruction) };
  }

  /** 回校历史：最近 20 次判定，坏掉的 payload 单条跳过，不让一条脏数据拖垮整个列表。 */
  @Get('projects/:id/deepen/check-history')
  @ApiOperation({ summary: '深化：按项目取回校历史（最近 20 次）' })
  checkHistory(@Param('id', ParseIntPipe) id: number): DeepenCheckHistoryResponse {
    const rows = this.db.all(
      sql`SELECT id, payload, created_at FROM backcheck_runs WHERE project_id = ${id} ORDER BY id DESC LIMIT 20`,
    ) as Array<{ id: number; payload: string; created_at: string }>;

    const runs: DeepenCheckRun[] = [];
    for (const row of rows) {
      let payload: unknown;
      try {
        payload = JSON.parse(row.payload);
      } catch {
        this.logger.warn(`回校历史跳过无法解析的记录（id ${row.id}）`);
        continue;
      }
      const rec =
        payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
      const summary = rec?.summary ?? null;
      const esc =
        rec?.escalation && typeof rec.escalation === 'object'
          ? (rec.escalation as Record<string, unknown>)
          : null;
      const reportObj =
        rec?.report && typeof rec.report === 'object'
          ? (rec.report as Record<string, unknown>)
          : null;
      const total =
        summary && typeof summary === 'object' && typeof (summary as { total?: unknown }).total === 'number'
          ? (summary as { total: number }).total
          : 0;
      runs.push({
        id: row.id,
        kind: typeof rec?.kind === 'string' ? rec.kind : 'manual',
        createdAt: row.created_at,
        summary: (summary as DeepenCheckSummary | null) ?? null,
        verdict: typeof reportObj?.verdict === 'string' ? reportObj.verdict : undefined,
        stageStatus: typeof esc?.stageStatus === 'string' ? esc.stageStatus : undefined,
        autoDeepenPaused: typeof esc?.autoDeepenPaused === 'boolean' ? esc.autoDeepenPaused : undefined,
        total,
      });
    }
    return { ok: true, projectId: id, runs };
  }

  @Get('projects/:id/deepen/geometry')
  @ApiOperation({ summary: '深化：取带几何的 archai-deepen/1 指令（mm / Z-up，供外部建模软件消费）' })
  geometry(@Param('id', ParseIntPipe) id: number) {
    const res = this.geometryOf(id);
    if ('note' in res) return { ok: false, projectId: id, note: res.note };
    return { ok: true, projectId: id, geometry: res.geometry };
  }

  @Post('projects/:id/deepen/verify-model')
  @ApiOperation({ summary: '深化：提交外部建模读回 JSON，执行六项判据回校与转人工双阈值判定' })
  verifyModel(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      readback?: unknown[];
      frozen?: unknown;
      elapsedMs?: number;
      maxComponentElapsedMs?: number;
      modelPath?: string;
    },
  ) {
    const list = Array.isArray(body?.readback) ? body.readback : [];
    return this.runModelVerification(id, {
      readback: list,
      frozen: body?.frozen,
      elapsedMs: body?.elapsedMs,
      maxComponentElapsedMs: body?.maxComponentElapsedMs,
      modelPath: body?.modelPath,
      kind: 'model-readback',
    });
  }

  @Get('projects/:id/deepen/worker-status')
  @ApiOperation({ summary: '深化：探测已配置的 Windows 建模 Worker 健康状态' })
  async workerStatus(@Param('id', ParseIntPipe) id: number) {
    const cfg = this.workerConfig();
    if (!cfg.enabled) {
      return {
        ok: false,
        projectId: id,
        enabled: false,
        url: cfg.url,
        hasToken: Boolean(cfg.token),
        note: 'Windows Worker 未启用（可在设置中配置私网地址与令牌）',
      };
    }
    const res = await workerRequest<Record<string, unknown>>(cfg, '/health', { method: 'GET' });
    if (!res.ok) {
      return {
        ok: false,
        projectId: id,
        enabled: true,
        url: cfg.url,
        hasToken: Boolean(cfg.token),
        note: res.error,
      };
    }
    return { ok: true, projectId: id, enabled: true, url: cfg.url, worker: res.data };
  }

  @Post('projects/:id/deepen/dispatch')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '深化：将几何深化指令派发到 Windows Worker 并自动回校' })
  async dispatch(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { target?: 'headless' | 'sketchup'; jobId?: string },
  ) {
    const cfg = this.workerConfig();
    if (!cfg.enabled) {
      return { ok: false, projectId: id, note: 'Windows Worker 未启用，请先在设置中启用并填令牌' };
    }
    const source = this.geometryOf(id);
    if ('note' in source) return { ok: false, projectId: id, note: source.note };

    const target = body?.target === 'sketchup' ? 'sketchup' : 'headless';
    const jobId =
      typeof body?.jobId === 'string' && body.jobId.trim()
        ? body.jobId.trim().slice(0, 64)
        : `p${id}-${Date.now().toString(36)}`;

    const workerRes = await workerRequest<{
      ok?: boolean;
      error?: string;
      readback?: unknown[];
      elapsedMs?: number;
      maxComponentElapsedMs?: number;
      modelPath?: string;
      files?: Record<string, unknown>;
    }>(cfg, '/jobs', {
      method: 'POST',
      body: { jobId, target, deepen: source.geometry },
    });

    if (!workerRes.ok) {
      return { ok: false, projectId: id, note: workerRes.error };
    }
    if (!workerRes.data?.ok || !Array.isArray(workerRes.data.readback)) {
      return {
        ok: false,
        projectId: id,
        note: workerRes.data?.error || 'Worker 执行未返回有效 readback 数组',
        worker: workerRes.data,
      };
    }

    const verification = this.runModelVerification(id, {
      readback: workerRes.data.readback,
      frozen: source.geometry,
      elapsedMs: workerRes.data.elapsedMs,
      maxComponentElapsedMs: workerRes.data.maxComponentElapsedMs,
      modelPath: workerRes.data.modelPath,
      kind: 'worker-run',
    });
    return {
      ...verification,
      jobId,
      target,
      files: workerRes.data.files ?? null,
    };
  }

  /** 实测回填：只有量到的项进复核，量不到的记入 unanswered，不凑 0 参与比较。 */
  @Post('projects/:id/deepen/check')
  @ApiOperation({ summary: '深化：按项目提交实测值，取回校复核结论' })
  check(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { measured: Record<string, number>; columnGrid?: string },
  ): DeepenCheckResponse {
    const source = this.instructionOf(id, body?.columnGrid);
    if ('note' in source) return { ok: false, projectId: id, note: source.note };

    const planned = planBackcheck(source.instruction);
    const { filled, unanswered } = fillActuals(planned, body?.measured ?? {});
    const rows = backcheckRows({ criteria: filled });
    const total = rows.length;
    const pass = rows.filter((row) => row.verdict === 'ok').length;

    const response: DeepenCheckOk = {
      ok: true,
      projectId: id,
      rows,
      summary: { total, pass, fail: total - pass, unanswered: unanswered.length },
      unanswered,
    };
    this.archiveBackcheck(response);
    return response;
  }
}
