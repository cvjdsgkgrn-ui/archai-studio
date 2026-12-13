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
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { sql } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  backcheckRows,
  buildDeepenInstruction,
  fillActuals,
  planBackcheck,
  type BackcheckCriterion,
  type BackcheckRow,
  type DeepenInstruction,
} from '@archai/core';
import * as schema from '../../db/schema.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { MassingService, type HydratedMassing } from '../massing/massing.service.js';
import { ZoningService } from '../zoning/zoning.service.js';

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
  createdAt: string;
  summary: DeepenCheckSummary | null;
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

  constructor(@Inject(DB_HANDLE) private readonly db: BetterSQLite3Database<typeof schema>) {
    this.massing = new MassingService(db, new ZoningService(db));
  }

  /**
   * 把整份判定结果存进 backcheck_runs 留档，写完顺手裁掉该项目超出 20 条的老记录。
   * 存不下 / 裁剪失败只记日志，不能拖累本次响应。
   *
   * 为什么在写入时裁剪：这张表是快照留档，不是审计日志；前端 check-history 只显示最近 20 条，
   * 留着更多既没人看，又会让库无限长。写入时裁剪比加定时任务简单，不引入常驻逻辑。
   */
  private archiveBackcheck(payload: DeepenCheckOk): void {
    try {
      this.db.run(
        sql`INSERT INTO backcheck_runs (project_id, payload) VALUES (${payload.projectId}, ${JSON.stringify(payload)})`,
      );
      this.db.run(
        sql`DELETE FROM backcheck_runs
            WHERE project_id = ${payload.projectId}
              AND id NOT IN (
                SELECT id FROM backcheck_runs WHERE project_id = ${payload.projectId} ORDER BY id DESC LIMIT 20
              )`,
      );
    } catch (error) {
      this.logger.warn(
        `回校判定落库或裁剪未完成（project ${payload.projectId}）：${error instanceof Error ? error.message : String(error)}`,
      );
    }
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
      const summary =
        payload && typeof payload === 'object'
          ? ((payload as { summary?: unknown }).summary ?? null)
          : null;
      const total =
        summary && typeof summary === 'object' && typeof (summary as { total?: unknown }).total === 'number'
          ? (summary as { total: number }).total
          : 0;
      runs.push({
        id: row.id,
        createdAt: row.created_at,
        summary: (summary as DeepenCheckSummary | null) ?? null,
        total,
      });
    }
    return { ok: true, projectId: id, runs };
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
