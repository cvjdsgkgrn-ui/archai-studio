// 人机多角色辩论与决策工作台：
// - 承接阶段 1（场地红线/保留物）+ 阶段 2（任务书/多业态/创新意图）+ 阶段 3（案例与转译策略）
// - 支持单方向深挖 & A/B 双方案对决
// - 支持预设 + 自定义评审角色、多角色群聊与强制「通用中立总控人设」的私聊模式
// - 支持人工微调权重、编辑定稿结论，并将「设计决策单」一键写回项目 site_data 供阶段 5 分区读取
import { desc, eq } from 'drizzle-orm';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { clamp, round } from '@archai/core';
import { cases, debates, projects, sites } from '../../db/schema.js';
import * as schema from '../../db/schema.js';
import { badRequest, notFound } from '../../common/http-error.js';
import { parseJsonColumn } from '../../common/parse-json.js';
import { ChainService } from '../project/chain.service.js';
import type { DebateAiPort, DebateChatMessageInput } from './debate.ports.js';
import {
  DEFAULT_DEBATE_ROLES,
  GENERALIST_PRIVATE_PERSONA,
  type DebateRoleSpec,
} from './debate-dims.js';

type Db = BetterSQLite3Database<typeof schema>;

interface CaseBrief {
  id: number;
  title: string | null;
  content: string | null;
}

export interface DebateRound {
  dimension: string;
  roleId?: string;
  roleName?: string;
  pro: string;
  con: string;
  stance: 'support' | 'oppose' | 'neutral';
  weight: number;
  offline?: boolean;
}

export type DebateChatMessage = DebateChatMessageInput;

export interface DebateDecision {
  locked: boolean;
  chosenOption: 'A' | 'B' | 'hybrid' | '';
  spacePrinciples: string[];
  hardConstraints: string[];
  openRisks: string[];
  syncedAt?: string;
}

interface DebateDraftV2 {
  v: 2;
  mode: 'single' | 'ab';
  optionA: string;
  optionB: string;
  roles: DebateRoleSpec[];
  rounds: DebateRound[];
  groupMessages: DebateChatMessage[];
  privateMessages: DebateChatMessage[];
  decision: DebateDecision | null;
}

export interface HydratedDebate {
  id: number;
  project_id: number | null;
  case_ids: number[];
  direction: string;
  mode: 'single' | 'ab';
  optionA: string;
  optionB: string;
  roles: DebateRoleSpec[];
  rounds: DebateRound[];
  groupMessages: DebateChatMessage[];
  privateMessages: DebateChatMessage[];
  decision: DebateDecision | null;
  resolution: string;
  confidence: number;
  model: string;
  created_at: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeMsgId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : null;
}

function sanitizeStringList(value: unknown, maxItems = 12, maxLen = 160): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => String(v ?? '').trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

const FALLBACK_COLORS = ['terracotta', 'cobalt', 'forest', 'amber', 'plum', 'teal', 'coral', 'slate'] as const;
const FALLBACK_AVATARS = ['arch', 'grid', 'compass', 'prism', 'bot', 'dome', 'cube', 'spark'] as const;

function sanitizeToken(value: unknown, fallback: string): string {
  const s = String(value ?? '').trim().toLowerCase();
  return /^[a-z0-9_-]{1,24}$/.test(s) ? s : fallback;
}

function sanitizeRoles(raw: unknown): DebateRoleSpec[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_DEBATE_ROLES.map((r) => ({ ...r }));
  }
  const seen = new Set<string>();
  const out: DebateRoleSpec[] = [];
  for (let i = 0; i < raw.length && out.length < 8; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name ?? '').trim().slice(0, 32);
    const dimension = String(obj.dimension ?? name).trim().slice(0, 32);
    if (!name || !dimension) continue;
    const rawId = String(obj.id ?? '').trim().slice(0, 40) || `role-${i + 1}`;
    const id = seen.has(rawId) ? `${rawId}-${i + 1}` : rawId;
    seen.add(id);
    const defaultColor = FALLBACK_COLORS[out.length % FALLBACK_COLORS.length]!;
    const defaultAvatar = FALLBACK_AVATARS[out.length % FALLBACK_AVATARS.length]!;
    out.push({
      id,
      name,
      dimension,
      persona: String(obj.persona ?? `从「${dimension}」视角审视方案利弊与风险`).trim().slice(0, 200),
      weight: clamp(Math.round(Number(obj.weight) || 3), 1, 5),
      color: sanitizeToken(obj.color, defaultColor),
      avatar: sanitizeToken(obj.avatar, defaultAvatar),
      custom: Boolean(obj.custom),
    });
  }
  return out.length > 0 ? out : DEFAULT_DEBATE_ROLES.map((r) => ({ ...r }));
}

function defaultDecisionFromDebate(
  direction: string,
  resolution: string,
  mode: 'single' | 'ab',
): DebateDecision {
  return {
    locked: false,
    chosenOption: mode === 'ab' ? 'hybrid' : '',
    spacePrinciples: resolution ? [resolution.slice(0, 140)] : direction ? [direction.slice(0, 140)] : [],
    hardConstraints: [],
    openRisks: [],
  };
}

/** 离线时的多角色拟真对峙：紧扣项目方向与自定义角色，并明确标注 offline: true。 */
function offlineRounds(
  direction: string,
  mode: 'single' | 'ab',
  optionA: string,
  optionB: string,
  roles: readonly DebateRoleSpec[],
  casesIn: readonly CaseBrief[],
): DebateRound[] {
  const refs =
    casesIn
      .slice(0, 4)
      .map((c) => String(c.title ?? ''))
      .filter(Boolean)
      .join('、') || '（尚无案例）';
  const subject =
    mode === 'ab' ? `方案A「${optionA || '方案A'}」对比方案B「${optionB || '方案B'}」` : `「${direction}」`;

  const templates: Record<string, { pro: string; con: string }> = {
    architect: {
      pro: `将${subject}作为核心骨架，可保留 2-3 条并行的体量与剖面深化路径，后续微调不必推翻总体结构。`,
      con: '若空间主线过于宽泛，容易在平面分区与立面深化阶段反复；需尽早明确唯一主导的空间原型。',
    },
    cost: {
      pro: '主体结构与柱网模数可先按常规做法落地，结合既有保留条件可把建安造价与工期控制在预期区间。',
      con: '若大跨度中庭、大悬挑或地下空间超出常规，结构节点与机电运维成本会快速上升，需做单方造价校核。',
    },
    operator: {
      pro: '主要公共空间布置在首层易达位置，对非预约市民与多业态联动友好，有利于提升全天候停留时长。',
      con: '公共开放性与内部管理边界存在冲突，需明确夜间分区闭馆、后勤补给与动静隔离流线。',
    },
    urban: {
      pro: '能够与基地高差、日照朝向、保留构筑物及周边街区肌理形成清晰对话，容易建立场所记忆点。',
      con: '对周边住宅日照、主街界面连续性与视线通廊的影响尚未经 3D 体块量化校验。',
    },
    code: {
      pro: '若将疏散楼梯与消防登高面贴紧主街与核心筒布置，防火分区划分会更规整。',
      con: '多层通高中庭与复合业态叠加时，防排烟、防火卷帘及安全出口净宽易触碰规范红线。',
    },
    client: {
      pro: '核心亮点鲜明，利于对外招商展示与分期开发，能把高溢价空间集中在高可达界面。',
      con: '公共灰空间与共享中庭比例过高会压缩可租/可售净面积，需核对得房率与回本周期。',
    },
    green: {
      pro: '顺应主导风向与南向退台可显著降低夏季冷负荷，并创造高比例自然采光区域。',
      con: '大面积通透玻璃界面与通高空间会增大空调能耗，必须配合深挑檐、外遮阳或可开启天窗。',
    },
  };

  return roles.map((role) => {
    const preset = templates[role.id];
    const pro = preset
      ? `${preset.pro} 参考：${refs}`
      : `从「${role.name}（${role.dimension}）」视角看，${subject}在「${role.persona}」方面具备清晰抓手，可与案例（${refs}）形成呼应。`;
    const con = preset
      ? preset.con
      : `从「${role.name}」立场提醒：需核验${subject}在「${role.dimension}」维度是否存在隐藏约束或实施阻力，建议先小尺度验证。`;
    return {
      dimension: role.dimension,
      roleId: role.id,
      roleName: role.name,
      pro,
      con,
      stance: 'neutral' as const,
      weight: clamp(role.weight || 3, 1, 5),
      offline: true,
    };
  });
}

function offlineResolution(direction: string, mode: 'single' | 'ab', optionA: string, optionB: string): string {
  if (mode === 'ab') {
    return `综合评议方案A「${optionA || '方案A'}」与方案B「${optionB || '方案B'}」：建议以公共可达性更强的一侧为主骨架，吸收另一侧的成本与红线控制策略形成折中主线；下一步在阶段 5 用平面分区验证面积配比与退线关系。`;
  }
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
    const rawDraft = parseJsonColumn<unknown>(row.draft, []);
    const direction = String(row.direction ?? '');
    const resolution = String(row.resolution ?? '');

    if (Array.isArray(rawDraft)) {
      const roles = DEFAULT_DEBATE_ROLES.map((r) => ({ ...r }));
      const legacyRounds: DebateRound[] = rawDraft.map((item, idx) => {
        const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const rawPoint = String(obj.dimension ?? obj.point ?? '').trim();
        const matchedRole =
          roles.find((r) => r.id === obj.roleId) ??
          roles.find(
            (r) =>
              rawPoint &&
              (r.dimension === rawPoint ||
                rawPoint.includes(r.dimension.slice(0, 2)) ||
                r.dimension.includes(rawPoint.slice(0, 2))),
          ) ??
          roles[idx];
        const dimension = rawPoint || matchedRole?.dimension || `维度 ${idx + 1}`;
        const rawStance = obj.stance;
        const stance: DebateRound['stance'] =
          rawStance === 'support' || rawStance === 'oppose' || rawStance === 'neutral'
            ? rawStance
            : 'neutral';
        return {
          dimension,
          roleId: typeof obj.roleId === 'string' && obj.roleId ? obj.roleId : matchedRole?.id,
          roleName:
            typeof obj.roleName === 'string' && obj.roleName
              ? obj.roleName
              : (matchedRole?.name ?? dimension),
          pro: String(obj.pro ?? ''),
          con: String(obj.con ?? ''),
          stance,
          weight: clamp(Math.round(Number(obj.weight) || matchedRole?.weight || 3), 1, 5),
          ...(obj.offline ? { offline: true } : {}),
        };
      });
      return {
        id: Number(row.id),
        project_id: row.project_id as number | null,
        case_ids: parseJsonColumn<number[]>(row.case_ids, []),
        direction,
        mode: 'single',
        optionA: '',
        optionB: '',
        roles,
        rounds: legacyRounds,
        groupMessages: [],
        privateMessages: [],
        decision: defaultDecisionFromDebate(direction, resolution, 'single'),
        resolution,
        confidence: Number(row.confidence ?? 0),
        model: String(row.model ?? 'offline'),
        created_at: String(row.created_at ?? ''),
      };
    }

    const v2 = (rawDraft && typeof rawDraft === 'object' ? rawDraft : {}) as Partial<DebateDraftV2>;
    const mode: 'single' | 'ab' = v2.mode === 'ab' ? 'ab' : 'single';
    return {
      id: Number(row.id),
      project_id: row.project_id as number | null,
      case_ids: parseJsonColumn<number[]>(row.case_ids, []),
      direction,
      mode,
      optionA: String(v2.optionA ?? ''),
      optionB: String(v2.optionB ?? ''),
      roles: sanitizeRoles(v2.roles),
      rounds: Array.isArray(v2.rounds) ? v2.rounds : [],
      groupMessages: Array.isArray(v2.groupMessages) ? v2.groupMessages : [],
      privateMessages: Array.isArray(v2.privateMessages) ? v2.privateMessages : [],
      decision: v2.decision ?? defaultDecisionFromDebate(direction, resolution, mode),
      resolution,
      confidence: Number(row.confidence ?? 0),
      model: String(row.model ?? 'offline'),
      created_at: String(row.created_at ?? ''),
    };
  }

  private serializeDraft(d: HydratedDebate): string {
    const payload: DebateDraftV2 = {
      v: 2,
      mode: d.mode,
      optionA: d.optionA,
      optionB: d.optionB,
      roles: d.roles,
      rounds: d.rounds,
      groupMessages: d.groupMessages,
      privateMessages: d.privateMessages,
      decision: d.decision,
    };
    return JSON.stringify(payload);
  }

  /** 读取阶段 1（场地）+ 阶段 2（任务书）+ 阶段 3（案例策略）摘要，供辩论与群聊/私聊引用。 */
  private buildProjectContext(projectId: number | null): string {
    if (!projectId) return '';
    const project = this.db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (!project) return '';
    const siteRow = this.db.select().from(sites).where(eq(sites.project_id, projectId)).get();
    const siteData = parseJsonColumn<Record<string, unknown>>(project.site_data, {});

    const lines: string[] = [];
    if (project.name) lines.push(`项目名称：${project.name}`);
    if (project.site) lines.push(`场地概述：${project.site.slice(0, 220)}`);
    if (siteRow) {
      const boundary = parseJsonColumn<{ x: number; y: number }[]>(siteRow.boundary, []);
      if (boundary.length >= 3) lines.push(`场地红线：${boundary.length} 个顶点`);
    }
    const far = siteData.far ?? siteData.plotRatio;
    const maxHeight = siteData.maxHeight ?? siteData.heightLimit;
    if (far || maxHeight) {
      lines.push(`规划指标：${far ? `容积率 ${String(far)}` : ''}${far && maxHeight ? ' · ' : ''}${maxHeight ? `限高 ${String(maxHeight)}m` : ''}`);
    }
    const briefSpec = siteData.brief_spec as Record<string, unknown> | undefined;
    if (briefSpec && typeof briefSpec === 'object') {
      const programs = Array.isArray(briefSpec.programs) ? briefSpec.programs : [];
      if (programs.length > 0) {
        const names = programs
          .slice(0, 6)
          .map((p) => {
            const rec = p as Record<string, unknown>;
            return `${String(rec.name ?? '')}${rec.area ? `(${String(rec.area)}㎡)` : ''}`;
          })
          .filter(Boolean);
        if (names.length > 0) lines.push(`任务书主要功能：${names.join('、')}`);
      }
      const innovations = sanitizeStringList(briefSpec.innovations, 4, 80);
      if (innovations.length > 0) lines.push(`创新意图：${innovations.join('；')}`);
      const gaps = sanitizeStringList(briefSpec.gaps, 4, 80);
      if (gaps.length > 0) lines.push(`待补充/风险点：${gaps.join('；')}`);
    } else if (project.brief) {
      lines.push(`任务书摘要：${project.brief.slice(0, 220)}`);
    }
    const strategies = Array.isArray(siteData.caseStrategies) ? siteData.caseStrategies : [];
    if (strategies.length > 0) {
      const stratNames = strategies
        .slice(0, 4)
        .map((s) => {
          const rec = s as Record<string, unknown>;
          return String(rec.title ?? rec.takeaways ?? '');
        })
        .filter(Boolean);
      if (stratNames.length > 0) lines.push(`已转译案例策略：${stratNames.join('；')}`);
    }
    return lines.join('\n');
  }

  /** 参与辩论的案例：指定 id 时按 id，否则取项目最近 8 条。 */
  private caseContext(projectId: number, ids: readonly number[] = []): CaseBrief[] {
    if (ids.length) {
      const unique = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 8);
      return unique
        .map((id) =>
          this.db
            .select({ id: cases.id, title: cases.title, content: cases.content })
            .from(cases)
            .where(eq(cases.id, id))
            .get(),
        )
        .filter((r): r is NonNullable<typeof r> => Boolean(r));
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
    input: {
      direction?: unknown;
      caseIds?: unknown;
      mode?: unknown;
      optionA?: unknown;
      optionB?: unknown;
      roles?: unknown;
    } = {},
  ): Promise<HydratedDebate> {
    const { direction, caseIds = [] } = input;
    if (asText(direction) === null) throw badRequest('设计方向必须是文本');
    const mode: 'single' | 'ab' = input.mode === 'ab' ? 'ab' : 'single';
    const optionA = String(input.optionA ?? '').trim().slice(0, 240);
    const optionB = String(input.optionB ?? '').trim().slice(0, 240);
    const dir =
      String(direction ?? '').trim().slice(0, 300) ||
      (mode === 'ab' && (optionA || optionB) ? `${optionA || '方案A'} vs ${optionB || '方案B'}` : '');
    const roles = sanitizeRoles(input.roles);
    const ids = Array.isArray(caseIds) ? (caseIds as number[]) : [];
    const casesIn = this.caseContext(projectId, ids);
    const projectContext = this.buildProjectContext(projectId);

    let rounds: DebateRound[];
    let resolution: string;
    let confidence = 0;
    let model = 'offline';

    if (!this.ai || this.ai.isOffline()) {
      rounds = offlineRounds(dir, mode, optionA, optionB, roles, casesIn);
      resolution = offlineResolution(dir, mode, optionA, optionB);
    } else {
      const caseText =
        casesIn.map((c) => `- ${c.title}：${String(c.content || '').slice(0, 160)}`).join('\n') ||
        '（暂无案例）';
      const data = await this.ai
        .debate({
          direction: dir,
          mode,
          optionA: optionA || undefined,
          optionB: optionB || undefined,
          projectContext,
          caseText,
          dimensions: roles.map((r) => r.dimension),
          roles,
        })
        .catch(() => null);
      const parsed = data ? this.parseAiRounds(data, roles) : null;
      if (parsed) {
        rounds = parsed.rounds;
        resolution = parsed.resolution || offlineResolution(dir, mode, optionA, optionB);
        confidence = parsed.confidence;
        model = this.ai.modelName();
      } else {
        rounds = offlineRounds(dir, mode, optionA, optionB, roles, casesIn);
        resolution = offlineResolution(dir, mode, optionA, optionB);
      }
    }

    // 初始化群聊首条开场消息，让用户打开群聊即看到各位评委的初始观点
    const introGroupMessages: DebateChatMessage[] = rounds.map((r) => ({
      id: makeMsgId('init'),
      channel: 'group',
      sender: 'role',
      roleId: r.roleId,
      roleName: r.roleName || r.dimension,
      content: `【支持】${r.pro}\n【顾虑】${r.con}`,
      stance: r.stance,
      offline: r.offline,
      createdAt: nowIso(),
    }));

    const draftV2: DebateDraftV2 = {
      v: 2,
      mode,
      optionA,
      optionB,
      roles,
      rounds,
      groupMessages: introGroupMessages,
      privateMessages: [],
      decision: defaultDecisionFromDebate(dir, resolution, mode),
    };

    const inserted = this.db
      .insert(debates)
      .values({
        project_id: projectId,
        case_ids: JSON.stringify(casesIn.map((c) => c.id)),
        direction: dir,
        draft: JSON.stringify(draftV2),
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
      body: `${rounds.map((r) => `【${r.roleName || r.dimension}｜${r.dimension}】支持：${r.pro}\n反对：${r.con}`).join('\n\n')}\n\n结论：${resolution}`,
      refType: 'debate',
      refId: inserted!.id,
    });
    return this.get(inserted!.id);
  }

  /**
   * 群聊 / 私聊发消息：
   * - channel === 'group'：多角色按人设依次回应（支持 @指定角色）；
   * - channel === 'private'：强制锁定「通用中立总控人设」，防止单一角色视角导致方案偏颇。
   */
  async postMessage(
    id: number,
    input: { channel?: unknown; content?: unknown; targetRoleId?: unknown },
  ): Promise<HydratedDebate> {
    const debate = this.get(id);
    const channel: 'group' | 'private' = input.channel === 'private' ? 'private' : 'group';
    const content = String(input.content ?? '').trim().slice(0, 1000);
    if (!content) throw badRequest('消息内容不能为空');

    // 私聊严格禁用角色定向，强制走通用中立总控人设
    const targetRoleId =
      channel === 'group' && typeof input.targetRoleId === 'string' && input.targetRoleId.trim()
        ? input.targetRoleId.trim()
        : undefined;

    const userMsg: DebateChatMessage = {
      id: makeMsgId('usr'),
      channel,
      sender: 'user',
      roleName: '设计师（我）',
      content,
      createdAt: nowIso(),
    };

    const history = channel === 'group' ? [...debate.groupMessages] : [...debate.privateMessages];
    const projectContext = this.buildProjectContext(debate.project_id);
    const casesIn = debate.project_id ? this.caseContext(debate.project_id, debate.case_ids) : [];
    const caseText =
      casesIn.map((c) => `- ${c.title}：${String(c.content || '').slice(0, 120)}`).join('\n') || '（暂无案例）';

    let newReplies: DebateChatMessage[] = [];
    let updatedResolution = debate.resolution;

    if (this.ai && !this.ai.isOffline() && this.ai.chat) {
      const aiRes = await this.ai
        .chat({
          channel,
          direction: debate.direction,
          mode: debate.mode,
          optionA: debate.optionA || undefined,
          optionB: debate.optionB || undefined,
          projectContext,
          caseText,
          roles: debate.roles,
          history,
          userMessage: content,
          targetRoleId,
          currentResolution: debate.resolution,
        })
        .catch(() => null);
      if (aiRes && aiRes.replies.length > 0) {
        newReplies = aiRes.replies.map((r) => ({
          id: makeMsgId(channel === 'private' ? 'gen' : 'rol'),
          channel,
          sender: channel === 'private' ? 'generalist' : 'role',
          roleId: channel === 'private' ? GENERALIST_PRIVATE_PERSONA.roleId : r.roleId,
          roleName: channel === 'private' ? GENERALIST_PRIVATE_PERSONA.roleName : r.roleName,
          content: r.content,
          stance: channel === 'private' ? 'neutral' : r.stance ?? 'neutral',
          offline: false,
          createdAt: nowIso(),
        }));
        if (aiRes.updatedResolution && channel === 'group') {
          updatedResolution = aiRes.updatedResolution;
        }
      }
    }

    if (newReplies.length === 0) {
      if (channel === 'private') {
        newReplies = [
          {
            id: makeMsgId('gen'),
            channel: 'private',
            sender: 'generalist',
            roleId: GENERALIST_PRIVATE_PERSONA.roleId,
            roleName: GENERALIST_PRIVATE_PERSONA.roleName,
            content: `（离线中立示例 · 通用总控视角）已收到你的补充「${content.slice(0, 80)}」。在不偏袒单一专业的前提下建议同步核对三件事：1）空间组织上是否仍紧扣「${debate.direction || '主方向'}」的核心动线；2）成本与规范上，这项调整对柱网、疏散和退线的影响是否在可控范围；3）建议把确认后的底线写入下方决策单，直接带入第五阶段平面分区验证。`,
            stance: 'neutral',
            offline: true,
            createdAt: nowIso(),
          },
        ];
      } else {
        const speakers = targetRoleId
          ? debate.roles.filter((r) => r.id === targetRoleId)
          : debate.roles.slice(0, 4);
        const activeSpeakers = speakers.length > 0 ? speakers : debate.roles.slice(0, 2);
        newReplies = activeSpeakers.map((role) => ({
          id: makeMsgId('rol'),
          channel: 'group',
          sender: 'role',
          roleId: role.id,
          roleName: role.name,
          content: `（离线角色示例 · ${role.dimension}）针对你提出的「${content.slice(0, 60)}」，从${role.name}（${role.persona}）的角度评估：该补充能缓解部分早期顾虑，但进入平面分区前仍需把本维度的硬指标落成可校核条件。`,
          stance: 'neutral',
          offline: true,
          createdAt: nowIso(),
        }));
      }
    }

    const updated: HydratedDebate = {
      ...debate,
      resolution: updatedResolution,
      groupMessages:
        channel === 'group' ? [...debate.groupMessages, userMsg, ...newReplies] : debate.groupMessages,
      privateMessages:
        channel === 'private' ? [...debate.privateMessages, userMsg, ...newReplies] : debate.privateMessages,
    };

    this.db
      .update(debates)
      .set({
        draft: this.serializeDraft(updated),
        resolution: updated.resolution,
      })
      .where(eq(debates.id, id))
      .run();
    if (debate.project_id) this.touchProject(debate.project_id);
    return this.get(id);
  }

  /**
   * 人工裁决与更新：支持微调维度权重、增删自定义角色、编辑收敛结论，
   * 以及一键锁定「设计决策单」并同步到项目 site_data（供阶段 5 分区读取）与阶段 2 待办。
   */
  update(
    id: number,
    input: {
      resolution?: unknown;
      roles?: unknown;
      rounds?: unknown;
      decision?: unknown;
      syncToProject?: unknown;
      syncToChecklist?: unknown;
    },
  ): HydratedDebate {
    const debate = this.get(id);
    const nextResolution =
      typeof input.resolution === 'string'
        ? input.resolution.trim().slice(0, 800)
        : debate.resolution;

    const nextRoles = input.roles !== undefined ? sanitizeRoles(input.roles) : debate.roles;
    const roleById = new Map(nextRoles.map((r) => [r.id, r]));

    let nextRounds = debate.rounds;
    if (Array.isArray(input.rounds)) {
      nextRounds = input.rounds
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r) => {
          const st = String(r.stance ?? 'neutral');
          return {
            dimension: String(r.dimension ?? '').slice(0, 40),
            roleId: r.roleId ? String(r.roleId) : undefined,
            roleName: r.roleName ? String(r.roleName) : undefined,
            pro: String(r.pro ?? '').slice(0, 500),
            con: String(r.con ?? '').slice(0, 500),
            stance: (['support', 'oppose', 'neutral'].includes(st) ? st : 'neutral') as DebateRound['stance'],
            weight: clamp(Math.round(Number(r.weight) || 3), 1, 5),
            offline: Boolean(r.offline),
          };
        })
        .filter((r) => r.dimension.length > 0);
    } else if (input.roles !== undefined) {
      nextRounds = debate.rounds.map((r) => {
        const matched = r.roleId ? roleById.get(r.roleId) : undefined;
        return matched ? { ...r, roleName: matched.name, weight: matched.weight } : r;
      });
    }

    const nextGroupMessages =
      input.roles !== undefined
        ? debate.groupMessages.map((m) => {
            if (m.sender !== 'role' || !m.roleId) return m;
            const matched = roleById.get(m.roleId);
            return matched ? { ...m, roleName: matched.name } : m;
          })
        : debate.groupMessages;

    let nextDecision = debate.decision ?? defaultDecisionFromDebate(debate.direction, nextResolution, debate.mode);
    if (input.decision && typeof input.decision === 'object') {
      const dec = input.decision as Record<string, unknown>;
      const chosen = String(dec.chosenOption ?? nextDecision.chosenOption ?? '');
      nextDecision = {
        locked: Boolean(dec.locked),
        chosenOption: (['A', 'B', 'hybrid', ''].includes(chosen) ? chosen : '') as DebateDecision['chosenOption'],
        spacePrinciples: sanitizeStringList(dec.spacePrinciples, 10, 160),
        hardConstraints: sanitizeStringList(dec.hardConstraints, 10, 160),
        openRisks: sanitizeStringList(dec.openRisks, 10, 160),
        syncedAt: input.syncToProject ? nowIso() : nextDecision.syncedAt,
      };
    }

    const updated: HydratedDebate = {
      ...debate,
      resolution: nextResolution,
      roles: nextRoles,
      rounds: nextRounds,
      groupMessages: nextGroupMessages,
      decision: nextDecision,
    };

    this.db
      .update(debates)
      .set({
        draft: this.serializeDraft(updated),
        resolution: updated.resolution,
      })
      .where(eq(debates.id, id))
      .run();

    // 若要求同步到项目，写入 site_data.debateDecisions 供阶段 5 分区读取，并可选写入阶段 2 待办
    if (input.syncToProject && debate.project_id) {
      const project = this.db
        .select()
        .from(projects)
        .where(eq(projects.id, debate.project_id))
        .get();
      if (project) {
        const siteData = parseJsonColumn<Record<string, unknown>>(project.site_data, {});
        const existingList = Array.isArray(siteData.debateDecisions)
          ? (siteData.debateDecisions as Record<string, unknown>[]).filter(
              (item) => Number(item?.debateId) !== id,
            )
          : [];
        const record = {
          debateId: id,
          direction: debate.direction,
          mode: debate.mode,
          chosenOption: nextDecision.chosenOption,
          resolution: nextResolution,
          spacePrinciples: nextDecision.spacePrinciples,
          hardConstraints: nextDecision.hardConstraints,
          openRisks: nextDecision.openRisks,
          lockedAt: nowIso(),
        };
        const nextSiteData: Record<string, unknown> = {
          ...siteData,
          debateDecisions: [record, ...existingList].slice(0, 8),
        };

        if (input.syncToChecklist && nextDecision.openRisks.length > 0) {
          const briefSpec =
            siteData.brief_spec && typeof siteData.brief_spec === 'object'
              ? { ...(siteData.brief_spec as Record<string, unknown>) }
              : {};
          const existingChecklist = Array.isArray(briefSpec.checklist)
            ? [...(briefSpec.checklist as Record<string, unknown>[])]
            : [];
          const existingTexts = new Set(
            existingChecklist.map((c) => String((c as Record<string, unknown>).text ?? '').trim()),
          );
          for (const risk of nextDecision.openRisks) {
            const text = `[辩论待验证] ${risk}`;
            if (existingTexts.has(text)) continue;
            existingChecklist.push({
              id: makeMsgId('chk'),
              text,
              category: '风险核验',
              done: false,
            });
          }
          briefSpec.checklist = existingChecklist;
          nextSiteData.brief_spec = briefSpec;
        }

        this.db
          .update(projects)
          .set({
            site_data: JSON.stringify(nextSiteData),
            updated_at: nowIso(),
          })
          .where(eq(projects.id, debate.project_id))
          .run();

        this.chain.append(debate.project_id, {
          kind: 'decision',
          title: `锁定决策单：${debate.direction || '设计方向'}`,
          body: [
            `定稿结论：${nextResolution}`,
            nextDecision.spacePrinciples.length > 0
              ? `空间组织原则：${nextDecision.spacePrinciples.join('；')}`
              : '',
            nextDecision.hardConstraints.length > 0
              ? `必守红线约束：${nextDecision.hardConstraints.join('；')}`
              : '',
            nextDecision.openRisks.length > 0
              ? `待验证项：${nextDecision.openRisks.join('；')}`
              : '',
          ]
            .filter(Boolean)
            .join('\n'),
          refType: 'debate',
          refId: id,
        });
      }
    } else if (debate.project_id) {
      this.touchProject(debate.project_id);
    }

    return this.get(id);
  }

  /** 模型返回按本次参会角色列表对齐，至少匹配两条 —— 否则整份作废退回离线。 */
  private parseAiRounds(
    data: Record<string, unknown>,
    roles: readonly DebateRoleSpec[],
  ): {
    rounds: DebateRound[];
    resolution: string;
    confidence: number;
  } | null {
    const raw = data.rounds;
    if (!Array.isArray(raw)) return null;
    const rounds = roles
      .map((role): DebateRound | null => {
        const found = (raw as Record<string, unknown>[]).find((r) => {
          if (!r) return false;
          const dim = String(r.dimension ?? '');
          const rName = String(r.roleName ?? '');
          return (
            dim.includes(role.dimension.slice(0, 2)) ||
            rName.includes(role.name.slice(0, 2))
          );
        });
        if (!found) return null;
        const stance = String(found.stance ?? 'neutral');
        return {
          dimension: role.dimension,
          roleId: role.id,
          roleName: role.name,
          pro: String(found.pro ?? '').slice(0, 500),
          con: String(found.con ?? '').slice(0, 500),
          stance: (['support', 'oppose', 'neutral'].includes(stance) ? stance : 'neutral') as DebateRound['stance'],
          weight: clamp(Math.round(Number(found.weight) || role.weight || 3), 1, 5),
        };
      })
      .filter((r): r is DebateRound => r !== null);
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
