// 人机辩论：围绕一个设计方向，从四个维度同时给出支持与反对，再收敛。
//
// AI 走 DebateAiPort；未接入时用**明确标注为离线示例**的模板，
// 每条都带 offline: true —— 不能让用户以为那是模型给的判断。
import { desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { clamp, round } from '@archai/core';
import { cases, debates, projects } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { badRequest, notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';
import { ChainService } from '../project/chain.service.js';
import type { DebateAiPort } from './debate.ports.js';

type Db = BetterSQLite3Database<typeof schema>;

import { DEBATE_DIMENSIONS } from './debate-dims.js';

interface CaseBrief {
  id: number;
  title: string | null;
  content: string | null;
}

export interface DebateRound {
  dimension: string;
  pro: string;
  con: string;
  stance: 'support' | 'oppose' | 'neutral';
  weight: number;
  offline?: boolean;
}

export interface HydratedDebate {
  id: number;
  project_id: number | null;
  case_ids: number[];
  direction: string;
  rounds: DebateRound[];
  resolution: string;
  confidence: number;
  model: string;
  created_at: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : null;
}

/** 离线时的拟真对峙：内容是可读的通用判断，但明确标注为离线示例。 */
function offlineRounds(direction: string, casesIn: readonly CaseBrief[]): DebateRound[] {
  const refs = casesIn.slice(0, 4).map((c) => String(c.title ?? '')).filter(Boolean).join('、') || '（尚无案例）';
  const templates: Record<string, { pro: string; con: string }> = {
    open: {
      pro: `把「${direction}」作为主方向，可以保留两到三条并行的深化路径，后续调整不必推翻总体结构。`,
      con: '方向定得较宽时，容易在深化阶段反复；需要先明确哪一条是必须成立的主线。',
    },
    feasible: {
      pro: '结构体系与模数可以先按常规做法落地，造价和工期风险相对可控。',
      con: '若体量或跨度超出常规，节点与设备成本会快速上升，需要做一次粗略造价校核。',
    },
    public: {
      pro: '该方向把主要公共空间放在易到达的位置，对非预约使用者更友好。',
      con: '公共性与管理边界存在冲突，需明确开放时段与后勤流线。',
    },
    context: {
      pro: '与基地的高差、朝向和周边肌理可以形成呼应，容易建立场所感。',
      con: '对周边日照与视线的影响尚未验证，需要做一次体量对比。',
    },
  };
  return DEBATE_DIMENSIONS.map((d) => ({
    dimension: d.label,
    pro: `${templates[d.key]!.pro} 参考：${refs}`,
    con: templates[d.key]!.con,
    stance: 'neutral' as const,
    weight: 3,
    offline: true,
  }));
}

function offlineResolution(direction: string): string {
  return `「${direction || '当前方向'}」在公共性与可行性之间没有明显硬伤，可以作为主线推进；下一步先用一个 1:500 的体块模型验证它与红线和周边日照的关系。`;
}

export class DebateService {
  private readonly chain: ChainService;

  constructor(
    private readonly db: Db,
    chain?: ChainService,
    private readonly ai?: DebateAiPort,
  ) {
    this.chain = chain ?? new ChainService(db);
  }

  list(projectId: number): HydratedDebate[] {
    return this.db
      .select()
      .from(debates)
      .where(eq(debates.project_id, projectId))
      .orderBy(desc(debates.id))
      .all()
      .map((r) => this.hydrate(r as Record<string, unknown>));
  }

  get(id: number): HydratedDebate {
    const row = this.db.select().from(debates).where(eq(debates.id, id)).get();
    if (!row) throw notFound('辩论记录不存在');
    return this.hydrate(row as Record<string, unknown>);
  }

  private hydrate(row: Record<string, unknown>): HydratedDebate {
    return {
      id: Number(row.id),
      project_id: row.project_id as number | null,
      case_ids: parseJsonColumn<number[]>(row.case_ids, []),
      direction: String(row.direction ?? ''),
      rounds: parseJsonColumn<DebateRound[]>(row.draft, []),
      resolution: String(row.resolution ?? ''),
      confidence: Number(row.confidence ?? 0),
      model: String(row.model ?? 'offline'),
      created_at: String(row.created_at ?? ''),
    };
  }

  /** 参与辩论的案例：指定 id 时按 id，否则取项目最近 8 条。 */
  private caseContext(projectId: number, ids: readonly number[] = []): CaseBrief[] {
    if (ids.length) {
      const unique = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 8);
      const rows = unique
        .map((id) =>
          this.db
            .select({ id: cases.id, title: cases.title, content: cases.content })
            .from(cases)
            .where(eq(cases.id, id))
            .get(),
        )
        .filter((r): r is NonNullable<typeof r> => Boolean(r));
      return rows;
    }
    return this.db
      .select({ id: cases.id, title: cases.title, content: cases.content })
      .from(cases)
      .where(eq(cases.project_id, projectId))
      .orderBy(desc(cases.id))
      .limit(8)
      .all() as CaseBrief[];
  }

  async create(
    projectId: number,
    input: { direction?: unknown; caseIds?: unknown } = {},
  ): Promise<HydratedDebate> {
    const { direction, caseIds = [] } = input;
    if (asText(direction) === null) throw badRequest('设计方向必须是文本');
    const dir = String(direction ?? '').trim().slice(0, 300);
    const ids = Array.isArray(caseIds) ? (caseIds as number[]) : [];
    const casesIn = this.caseContext(projectId, ids);

    let rounds: DebateRound[];
    let resolution: string;
    let confidence = 0;
    let model = 'offline';

    if (!this.ai || this.ai.isOffline()) {
      rounds = offlineRounds(dir, casesIn);
      resolution = offlineResolution(dir);
    } else {
      const caseText =
        casesIn.map((c) => `- ${c.title}：${String(c.content || '').slice(0, 160)}`).join('\n') ||
        '（暂无案例）';
      const data = await this.ai
        .debate({ direction: dir, caseText, dimensions: DEBATE_DIMENSIONS.map((d) => d.label) })
        .catch(() => null);
      const parsed = data ? this.parseAiRounds(data) : null;
      if (parsed) {
        rounds = parsed.rounds;
        resolution = parsed.resolution || offlineResolution(dir);
        confidence = parsed.confidence;
        model = this.ai.modelName();
      } else {
        // 模型返回结构不对时退回离线模板，但**不标成 AI 结果**。
        rounds = offlineRounds(dir, casesIn);
        resolution = offlineResolution(dir);
      }
    }

    const inserted = this.db
      .insert(debates)
      .values({
        project_id: projectId,
        case_ids: JSON.stringify(casesIn.map((c) => c.id)),
        direction: dir,
        draft: JSON.stringify(rounds),
        resolution,
        confidence: round(confidence, 2),
        model,
        created_at: nowIso(),
      })
      .returning({ id: debates.id })
      .get();
    this.touchProject(projectId);
    this.chain.append(projectId, {
      kind: 'debate',
      title: `辩论：${dir || '未命名方向'}`,
      body: `${rounds.map((r) => `【${r.dimension}】支持：${r.pro}\n反对：${r.con}`).join('\n\n')}\n\n结论：${resolution}`,
      refType: 'debate',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  /** 模型返回只接受定义内的维度，且至少两条 —— 否则整份作废退回离线。 */
  private parseAiRounds(data: Record<string, unknown>): {
    rounds: DebateRound[];
    resolution: string;
    confidence: number;
  } | null {
    const raw = data.rounds;
    if (!Array.isArray(raw)) return null;
    const rounds = DEBATE_DIMENSIONS.map((d): DebateRound | null => {
      const found = (raw as Record<string, unknown>[]).find(
        (r) => r && String(r.dimension ?? '').includes(d.label.slice(0, 2)),
      );
      if (!found) return null;
      const stance = String(found.stance ?? 'neutral');
      return {
        dimension: d.label,
        pro: String(found.pro ?? '').slice(0, 500),
        con: String(found.con ?? '').slice(0, 500),
        stance: (['support', 'oppose', 'neutral'].includes(stance) ? stance : 'neutral') as DebateRound['stance'],
        weight: clamp(Number(found.weight) || 3, 1, 5),
      };
    }).filter((r): r is DebateRound => r !== null);
    if (rounds.length < 2) return null;
    return {
      rounds,
      resolution: String(data.resolution ?? '').slice(0, 600),
      confidence: clamp(Number(data.confidence) || 0.6, 0, 1),
    };
  }

  remove(id: number): { ok: true; deleted: number } {
    const row = this.get(id);
    this.db.delete(debates).where(eq(debates.id, id)).run();
    return { ok: true, deleted: row.id };
  }

  private touchProject(projectId: number): void {
    if (!projectId) return;
    this.db.update(projects).set({ updated_at: nowIso() }).where(eq(projects.id, projectId)).run();
  }
}