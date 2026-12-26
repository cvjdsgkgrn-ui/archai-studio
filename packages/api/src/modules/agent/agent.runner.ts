// Agent 主循环：支持在线模型多轮工具调用、SSE 实时步进事件、会话持久化与离线确定性工具路由。
//
// 铁律：**模型只负责「调哪个工具、给什么参数」和把结果讲成人话**。
// 几何、面积、层高全部由 core 的确定性函数算，模型不产生任何数字。
import { Inject, Injectable, Optional } from '@nestjs/common';
import { findTool, type ToolDefinition } from '@archai/core';
import { AiService } from '../ai/ai.service.js';
import { AgentToolExecutor, type ToolRunResult } from './agent-tool.executor.js';
import { AgentRepository } from './agent.repository.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import { ATTACHMENT_SVC } from '../attachment/attachment.tokens.js';
import type { AttachmentService } from '../attachment/attachment.service.js';
import { badRequest } from '../../common/http-error.js';
import { AGENT_EXECUTOR, AGENT_REPO } from './agent.tokens.js';

export interface AgentStep {
  round: number;
  tool: string;
  args: Record<string, unknown>;
  ok: boolean;
  result: unknown;
  /** 被闸门拦下的步不执行，前端要能区分「失败」与「没做」。 */
  blocked?: boolean;
}

export interface AgentRunResult {
  reply: string;
  steps: AgentStep[];
  rounds: number;
  offline: boolean;
  model: string;
  sessionId?: number;
}

export type AgentStreamEvent =
  | { type: 'start'; sessionId?: number; offline: boolean; model: string }
  | { type: 'step'; step: AgentStep }
  | { type: 'done'; result: AgentRunResult }
  | { type: 'error'; error: string };

export interface AgentRunInput {
  projectId?: number | null;
  sessionId?: number | null;
  question: string;
  /** 本轮附带的项目附件 ID：服务端校验归属并自动抽取文本注入上下文 */
  attachmentIds?: number[];
  history?: { role: 'user' | 'assistant'; content: string }[];
  maxRounds?: number;
  /** 只读模式：写类工具会被闸门拒绝 */
  allowWrite?: boolean;
  /** 离线时显式允许本地确定性工具路由（默认 false 保持离线契约） */
  allowOfflineTools?: boolean;
  stage?: string;
  signal?: AbortSignal;
  onEvent?: (evt: AgentStreamEvent) => void;
}

interface AttachmentExcerpt {
  id: number;
  name: string;
  kind: string;
  size: number;
  text?: string;
  note?: string;
}

const SYSTEM = [
  '你是 ArchAI Studio 的核心智能设计 Agent，统领全 10 阶段设计流程（场地→任务书→案例→辩论→分区→体块→风格→思维链→素材→深化），十个阶段是你的附属工具与结构化产物面板。',
  '',
  '规则：',
  '1. 任何数字都来自工具返回值。不要自己算面积、层高、GFA，不要估算——工具不给你就说不给。',
  '2. 一次只调一个工具，看结果再决定下一步，可以连续串联多个阶段工具直到完成目标。',
  '3. 需要 projectId 而用户没给时，先调 list_projects。有多个项目就列出来问，别猜。',
  '4. 需要盘点进度、检查缺漏或自动推进时，先用 get_overview 看清 10 阶段完成矩阵，再调度对应阶段工具补齐。',
  '5. 工具报错就把错误原文说出来，不要换个参数硬试第二遍。',
  '6. compute_* 是「先算给你看」，不写库；只有用户明确要求保存或自动推进落地时才调 save_* / append_*，并在末尾提示设计师可在右侧附属阶段面板继续微调。',
  '7. 用简体中文，短句，不写客套。',
].join('\n');

const CALL_FORMAT = [
  '要调用工具时，只输出一行 JSON，不要别的字：',
  '{"tool":"工具名","args":{...}}',
  '',
  '不需要工具、或已有足够信息回答时，直接输出中文答复，不要输出 JSON。',
].join('\n');

/** 从模型输出里解析工具调用。只认「能解析成带 tool 的对象」这一种。 */
export function parseToolCall(text: string): { tool: string; args: Record<string, unknown> } | null {
  const raw = String(text ?? '').trim();
  const candidates: string[] = [raw];
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced?.[1]) candidates.push(fenced[1].trim());
  const braced = raw.match(/\{[\s\S]*\}/);
  if (braced) candidates.push(braced[0]);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (!parsed || typeof parsed !== 'object') continue;
      const obj = parsed as { tool?: unknown; args?: unknown };
      if (typeof obj.tool !== 'string') continue;
      if (!findTool(obj.tool)) continue;
      const args =
        obj.args && typeof obj.args === 'object' && !Array.isArray(obj.args)
          ? (obj.args as Record<string, unknown>)
          : {};
      return { tool: obj.tool, args };
    } catch {
      /* 试下一个候选 */
    }
  }
  return null;
}

/** 工具结果的一句话摘要：只挑能判断「这步成没成」的数，不做全量展开。 */
export function summarizeStep(step: AgentStep): string {
  if (step.blocked) return `已拦下：${String((step.result as { error?: string })?.error ?? '不可用')}`;
  if (!step.ok) return String((step.result as { error?: string })?.error ?? '失败');
  const r = step.result;
  if (r === null || r === undefined) return '空';
  if (Array.isArray(r)) return `${r.length} 条`;
  if (typeof r !== 'object') return String(r).slice(0, 120);
  const obj = r as Record<string, unknown>;
  if ('doneCount' in obj && 'totalStages' in obj) {
    return `已完成 ${obj.doneCount}/${obj.totalStages} 阶段`;
  }
  if ('leading' in obj && 'dims' in obj) {
    const leading = (obj.leading as string[] | undefined)?.join('、') || '暂无';
    return 'styleId' in obj ? `风格 #${obj.styleId} 已落库：${leading}` : `主导风格：${leading}`;
  }
  if ('zoningId' in obj) {
    const site = (obj.site ?? {}) as { area?: number };
    return `分区 ${obj.zoningId}，${(obj.zones as unknown[] | undefined)?.length ?? 0} 个，${site.area ?? '?'} ㎡`;
  }
  if ('massingId' in obj) return `体块 ${obj.massingId}，${(obj.blocks as unknown[] | undefined)?.length ?? 0} 块`;
  if ('debateId' in obj) {
    const rounds = Number(obj.rounds ?? 0);
    return 'saved' in obj ? `辩论 #${obj.debateId} 已落库（${rounds} 轮）` : `辩论 #${obj.debateId}（${rounds} 轮）`;
  }
  if ('summary' in obj && 'rows' in obj && 'unanswered' in obj) {
    const s = (obj.summary ?? {}) as { total?: number; pass?: number; fail?: number; unanswered?: number };
    return `回校复核：通过 ${s.pass ?? 0}/${s.total ?? 0}（未过 ${s.fail ?? 0} · 未填 ${s.unanswered ?? 0}）`;
  }
  if ('checklistCount' in obj) {
    return `深化构件 ${obj.totalComponents ?? 0} 个 · 回校项 ${obj.checklistCount} 条`;
  }
  if ('saved' in obj && obj.saved === false) {
    const n =
      (obj.zones as unknown[] | undefined)?.length ?? (obj.blocks as unknown[] | undefined)?.length ?? 0;
    return `算得 ${n} 个（未保存）`;
  }
  if ('formats' in obj) return `${(obj.formats as unknown[]).length} 种格式`;
  if ('shadowLength' in obj) return `影长 ${obj.shadowLength} m`;
  if ('entryId' in obj) return `思维链第 ${obj.seq} 条`;
  if ('memoId' in obj) return `已记入备忘 #${obj.memoId}`;
  if ('caseId' in obj) return `已收录案例「${obj.title}」`;
  if ('assetId' in obj) return `已登记素材「${obj.name}」`;
  if ('area' in obj && 'vertices' in obj) return `净用地 ${obj.area} ㎡（${obj.vertices} 点）`;
  if ('id' in obj && 'name' in obj) return String(obj.name);
  return Object.keys(obj).slice(0, 4).join('、');
}

function toolPrompt(tools: readonly ToolDefinition[]): string {
  const lines = ['可用工具（一次调一个）：'];
  for (const t of tools) {
    lines.push(`- ${t.name}（${t.tier}）：${t.description}`);
    const keys = Object.keys(t.parameters.properties);
    if (keys.length) {
      lines.push(`  参数：${keys.map((k) => `${k}(${t.parameters.properties[k]!.type})`).join(', ')}`);
    }
  }
  return lines.join('\n');
}

@Injectable()
export class AgentRunner {
  constructor(
    @Inject(AI_SVC) private readonly ai: AiService,
    @Inject(AGENT_EXECUTOR) private readonly executor: AgentToolExecutor,
    @Optional() @Inject(AGENT_REPO) private readonly repo?: AgentRepository,
    @Optional() @Inject(ATTACHMENT_SVC) private readonly attachments?: AttachmentService,
  ) {}

  async run(input: AgentRunInput): Promise<AgentRunResult> {
    const question = String(input.question ?? '').trim();
    if (!question) throw badRequest('问题不能为空');
    const maxRounds = Math.min(Math.max(Number(input.maxRounds) || 6, 1), 10);
    const allowWrite = input.allowWrite !== false;

    const sessionId = input.sessionId ?? undefined;
    let history = input.history ?? [];
    if (sessionId && this.repo) {
      const existing = this.repo.getSession(sessionId);
      if (!history.length) {
        history = existing.messages.map((m) => ({ role: m.role, content: m.content }));
      }
      this.repo.appendMessage(sessionId, { role: 'user', content: question });
    }

    const status = this.ai.status();
    const isOffline = status.provider === 'mock' || !status.ready;
    const modelName = isOffline && input.allowOfflineTools ? 'offline-deterministic' : this.ai.modelName();

    input.onEvent?.({
      type: 'start',
      sessionId,
      offline: isOffline,
      model: modelName,
    });

    const attachmentExcerpts = await this.loadAttachmentExcerpts(input.projectId ?? null, input.attachmentIds);

    if (isOffline && input.allowOfflineTools) {
      const res = await this.runOfflineDeterministic({
        ...input,
        question,
        allowWrite,
        sessionId,
        attachmentExcerpts,
      });
      if (sessionId && this.repo) {
        this.repo.appendMessage(sessionId, {
          role: 'assistant',
          content: res.reply,
          steps: res.steps,
          rounds: res.rounds,
          offline: res.offline,
          model: res.model,
        });
      }
      input.onEvent?.({ type: 'done', result: res });
      return res;
    }

    const tools = await this.availableTools(allowWrite);

    const context: string[] = [];
    if (input.projectId) {
      const read = await this.executor.run('get_project', { projectId: input.projectId }, { allowWrite: false });
      if (read.ok) {
        const p = read.result as { name: string; brief?: string; site?: string; id: number };
        context.push(
          `当前项目：${p.name}（id ${p.id}）`,
          input.stage ? `设计师当前所在阶段：${input.stage}` : '',
          p.brief ? `任务书：${String(p.brief).slice(0, 800)}` : '任务书：空',
          p.site ? `基地：${p.site}` : '',
        );
      }
    }
    if (attachmentExcerpts.length) {
      const blocks = attachmentExcerpts.map((att) => {
        const header = `- 附件「${att.name}」（${att.kind}，${att.size < 1024 ? `${att.size} B` : `${(att.size / 1024).toFixed(1)} KB`}）`;
        return att.text ? `${header}\n${att.text}` : `${header}：${att.note ?? '非文本附件，未抽取正文'}`;
      });
      context.push(`本次对话附带的项目附件（已自动读取正文）：\n${blocks.join('\n\n')}`);
    }
    if (history.length) {
      const recent = history
        .slice(-6)
        .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${String(m.content ?? '').slice(0, 300)}`);
      context.push(`最近对话：\n${recent.join('\n')}`);
    }

    const modeNote = allowWrite ? '' : '当前是只读模式：save_* / append_* 会被拒绝，只能读和算。';
    let transcript = [context.filter(Boolean).join('\n'), modeNote, toolPrompt(tools), CALL_FORMAT, `用户：${question}`]
      .filter(Boolean)
      .join('\n\n');

    const steps: AgentStep[] = [];
    let reply = '';
    let rounds = 0;

    while (rounds < maxRounds) {
      if (input.signal?.aborted) {
        reply = '（已手动停止执行。）';
        break;
      }
      rounds += 1;
      const raw = await this.ai.generate({ prompt: transcript, system: SYSTEM, task: 'agent' });
      if (input.signal?.aborted) {
        reply = '（已手动停止执行。）';
        break;
      }
      const text = String(raw ?? '').trim();
      const call = parseToolCall(text);

      if (!call) {
        reply = text;
        break;
      }

      const tool = findTool(call.tool);
      const out: ToolRunResult = await this.executor.run(call.tool, call.args, { allowWrite });
      const blocked = !out.ok && Boolean((out.result as { error?: string })?.error?.includes('只读模式'));
      const step: AgentStep = {
        round: rounds,
        tool: call.tool,
        args: call.args,
        ok: out.ok,
        result: out.result,
        blocked,
      };
      steps.push(step);
      input.onEvent?.({ type: 'step', step });

      transcript += [
        '',
        `已调用 ${call.tool}（${tool?.tier ?? '?'}）：`,
        '```json',
        JSON.stringify(out.result, null, 1).slice(0, 6000),
        '```',
        out.ok ? '继续下一步，或直接回答。' : '（这一步失败，把错误如实告诉用户，不要重试同一调用。）',
      ].join('\n');
    }

    if (!reply) {
      const done = steps.filter((s) => s.ok).map((s) => `${s.tool}：${summarizeStep(s)}`);
      reply = [
        `（已用满 ${maxRounds} 轮，没有得出结论。下面是实际执行过的步骤，没有额外推断。）`,
        ...done.map((line) => `- ${line}`),
        done.length ? '' : '（没有任何一步成功。）',
      ]
        .filter(Boolean)
        .join('\n');
    }

    const finalResult: AgentRunResult = {
      reply,
      steps,
      rounds,
      offline: isOffline,
      model: this.ai.modelName(),
      ...(sessionId ? { sessionId } : {}),
    };

    if (sessionId && this.repo) {
      this.repo.appendMessage(sessionId, {
        role: 'assistant',
        content: finalResult.reply,
        steps: finalResult.steps,
        rounds: finalResult.rounds,
        offline: finalResult.offline,
        model: finalResult.model,
      });
    }
    input.onEvent?.({ type: 'done', result: finalResult });
    return finalResult;
  }

  /**
   * 离线确定性工具路由：未配外部大模型 Key 时，按明确的关键词意图直接驱动核心确定性算法。
   * 所有结果严格标注为「离线确定性计算」，不假装经过大模型推理。
   */
  private async runOfflineDeterministic(
    input: AgentRunInput & {
      question: string;
      allowWrite: boolean;
      sessionId?: number;
      attachmentExcerpts: AttachmentExcerpt[];
    },
  ): Promise<AgentRunResult> {
    const q = input.question;
    const steps: AgentStep[] = [];
    let round = 0;

    const invoke = async (tool: string, args: Record<string, unknown>) => {
      if (input.signal?.aborted) return null;
      round += 1;
      const out = await this.executor.run(tool, args, { allowWrite: input.allowWrite });
      const blocked = !out.ok && Boolean((out.result as { error?: string })?.error?.includes('只读模式'));
      const step: AgentStep = { round, tool, args, ok: out.ok, result: out.result, blocked };
      steps.push(step);
      input.onEvent?.({ type: 'step', step });
      return out;
    };

    let pid = input.projectId ?? null;
    if (!pid) {
      const listOut = await invoke('list_projects', {});
      const list = Array.isArray(listOut?.result) ? (listOut.result as { id: number; name: string }[]) : [];
      if (!list.length) {
        return {
          reply: '【离线确定性模式】本机还没有项目。请先在项目页新建或用模板创建项目后再试。',
          steps,
          rounds: round,
          offline: true,
          model: 'offline-deterministic',
          ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        };
      }
      if (list.length === 1) {
        pid = list[0]!.id;
      } else {
        const names = list.map((p) => `- [${p.id}] ${p.name}`).join('\n');
        return {
          reply: `【离线确定性模式】本机共有 ${list.length} 个项目，请先在上方「项目」下拉框里选中一个再运行：\n${names}`,
          steps,
          rounds: round,
          offline: true,
          model: 'offline-deterministic',
          ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        };
      }
    }

    const lines: string[] = ['【离线确定性工具执行结果（未连接大模型，数字均来自确定性内核）】'];
    const wantsAutoPipeline = /自动推进|一键推进|全流程|串联推进|pipeline/i.test(q);
    const wantsSave = wantsAutoPipeline || /保存|写入|落库|生成并存/.test(q);
    let matched = false;

    if (input.attachmentExcerpts.length) {
      matched = true;
      for (const att of input.attachmentExcerpts) {
        if (att.text) {
          const snippet = att.text.replace(/\s+/g, ' ').trim().slice(0, 240);
          lines.push(`• 已读取附件「${att.name}」：${snippet}${att.text.length > 240 ? '…' : ''}`);
        } else {
          lines.push(`• 已接收附件「${att.name}」（${att.kind}）：${att.note ?? '非文本格式，未抽取正文'}`);
        }
      }
    }

    if (wantsAutoPipeline) {
      const ov = await invoke('get_overview', { projectId: pid });
      const st = await invoke('get_site', { projectId: pid });
      const proj = await invoke('get_project', { projectId: pid });
      const briefText = String((proj?.result as { brief?: string })?.brief ?? '');
      const siteArea = st?.ok ? Number((st.result as { area?: number }).area || 0) : undefined;

      if (ov?.ok) {
        const d = ov.result as { name: string; doneCount: number; totalStages: number };
        lines.push(`• 已启动项目「${d.name}」核心流程自动推进（原进度 ${d.doneCount}/${d.totalStages}）。`);
      }
      if (st?.ok) {
        const d = st.result as { area: number; bounds?: { width: number; depth: number } | null };
        lines.push(
          `• 第 1 阶段场地核验：净用地 ${d.area} ㎡${d.bounds ? `（外框 ${d.bounds.width}×${d.bounds.depth} m）` : ''}。`,
        );
      }
      if (briefText.trim()) {
        await invoke('compute_budget', { brief: briefText, ...(siteArea ? { siteArea } : {}) });
      }
      const zOut = await invoke(input.allowWrite ? 'save_zoning' : 'compute_zoning', { projectId: pid });
      if (zOut?.ok) {
        const d = zOut.result as { zoningId?: number; zones?: { label: string; area: number }[] };
        lines.push(
          `• 第 5 阶段分区${d.zoningId ? `已落库 (#${d.zoningId})` : '已试算'}：共 ${(d.zones ?? []).length} 个功能区。`,
        );
      }
      const mOut = await invoke(input.allowWrite ? 'save_massing' : 'compute_massing', { projectId: pid });
      if (mOut?.ok) {
        const d = mOut.result as { massingId?: number; blocks?: { label: string; mH: number }[]; totalFloorArea?: number };
        lines.push(
          `• 第 6 阶段体块${d.massingId ? `已落库 (#${d.massingId})` : '已推导'}：${(d.blocks ?? []).length} 个体块${d.totalFloorArea ? `，总建面 ${d.totalFloorArea} ㎡` : ''}。`,
        );
      }
      const styleOut = await invoke(input.allowWrite ? 'save_style' : 'compute_style', { projectId: pid });
      if (styleOut?.ok) {
        const d = styleOut.result as { styleId?: number; leading: string[] };
        lines.push(
          `• 第 7 阶段风格${d.styleId ? `已落库 (#${d.styleId})` : '已评估'}：主导意向 ${d.leading.join('、') || '暂无'}。`,
        );
      }
      const deepenOut = await invoke('get_deepen', { projectId: pid });
      if (deepenOut?.ok) {
        const d = deepenOut.result as { ok?: boolean; totalComponents?: number; checklistCount?: number };
        if (d.ok) {
          lines.push(`• 第 10 阶段深化就绪：${d.totalComponents ?? 0} 个构件、${d.checklistCount ?? 0} 项回校清单。`);
        }
      }
      if (input.allowWrite) {
        await invoke('append_note', {
          projectId: pid,
          title: 'Agent 核心流程自动推进',
          body: lines.slice(1).join('\n'),
        });
        lines.push('• 已同步写入第 8 阶段思维链，可在各阶段工作台继续精调。');
      }
      return {
        reply: lines.join('\n'),
        steps,
        rounds: round,
        offline: true,
        model: 'offline-deterministic',
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      };
    }

    if (/缺什么|进度|概览|状态|阶段|checklist/.test(q)) {
      matched = true;
      const ov = await invoke('get_overview', { projectId: pid });
      if (ov?.ok) {
        const d = ov.result as {
          name: string;
          doneCount: number;
          totalStages: number;
          missing: string[];
          staleStages?: string[];
        };
        lines.push(`• 项目「${d.name}」当前完成 ${d.doneCount}/${d.totalStages} 阶段。`);
        if (d.staleStages?.length) {
          lines.push(`• 上游已更新、待同步：${d.staleStages.join('、')}`);
        }
        lines.push(d.missing.length ? `• 尚待推进：${d.missing.join('、')}` : '• 全 10 个阶段均已有产出。');
      }
    }

    let siteAreaFromSite: number | undefined;
    if (/场地|红线|边界|面积|多边形|底图|预算|任务书|指标|够不够/.test(q)) {
      const st = await invoke('get_site', { projectId: pid });
      if (st?.ok) {
        const d = st.result as { area: number; perimeter: number; bounds?: { width: number; depth: number } | null };
        if (d.area > 0) siteAreaFromSite = d.area;
        if (/场地|红线|边界|面积|多边形|底图/.test(q)) {
          matched = true;
          const box = d.bounds ? `，外框 ${d.bounds.width}×${d.bounds.depth} m` : '';
          lines.push(`• 场地净用地 ${d.area} ㎡，周长 ${d.perimeter} m${box}。`);
        }
      }
    }

    if (/日照|阴影|影长/.test(q)) {
      matched = true;
      const hMatch = /(?:总高|高度|高)?\s*(\d+(?:\.\d+)?)\s*(?:m|米)/i.exec(q);
      const latMatch = /(?:北纬|纬度)\s*(\d+(?:\.\d+)?)\s*°?/i.exec(q);
      const height = hMatch ? Number(hMatch[1]) : 18;
      const latitude = latMatch ? Number(latMatch[1]) : undefined;
      const sh = await invoke('compute_shadow', {
        height,
        ...(latitude !== undefined ? { latitude } : {}),
      });
      if (sh?.ok) {
        const d = sh.result as { height: number; latitude: number; shadowLength: number; altitude: number };
        lines.push(
          `• 北纬 ${d.latitude}°、建筑高度 ${d.height} m：冬至正午太阳高度角 ${d.altitude}°，理论影长 ${d.shadowLength} m。`,
        );
      }
    }

    if (/预算|任务书|指标|够不够/.test(q)) {
      matched = true;
      const proj = await invoke('get_project', { projectId: pid });
      const briefText = String((proj?.result as { brief?: string })?.brief ?? '');
      const bg = await invoke('compute_budget', {
        brief: briefText,
        ...(siteAreaFromSite ? { siteArea: siteAreaFromSite } : {}),
      });
      if (bg?.ok) {
        const d = bg.result as { buildableArea: number; totalGfaRequired: number | null; analysis: string };
        const reqText = d.totalGfaRequired != null ? `，任务书需求总建面 ${d.totalGfaRequired} ㎡` : '';
        lines.push(`• 任务书预算核对：可建基底约 ${d.buildableArea} ㎡${reqText}。`);
        if (d.analysis) lines.push(`• 分析：${d.analysis}`);
      }
    }

    if (/分区|功能/.test(q)) {
      matched = true;
      const zOut = await invoke(wantsSave ? 'save_zoning' : 'compute_zoning', { projectId: pid });
      const zBlocked =
        !zOut?.ok && Boolean((zOut?.result as { error?: string })?.error?.includes('只读模式'));
      if (zOut?.ok) {
        const d = zOut.result as { zoningId?: number; zones?: { label: string; area: number; floors: number }[]; analysis?: string };
        const summary = (d.zones ?? []).map((z) => `${z.label}(${z.area}㎡/${z.floors}层)`).join('、');
        lines.push(`• ${d.zoningId ? `已保存分区 #${d.zoningId}` : '分区试算（未写库）'}：${summary}`);
        if (d.analysis) lines.push(`• ${d.analysis}`);
      } else if (zBlocked) {
        lines.push(`• 保存分区被只读模式拦截，改为执行纯试算。`);
        const cz = await invoke('compute_zoning', { projectId: pid });
        if (cz?.ok) {
          const d = cz.result as { zones?: { label: string; area: number }[] };
          lines.push(`• 试算得 ${(d.zones ?? []).length} 个功能区。`);
        }
      }
    }

    const formRotMatch = /(?:旋转|转角)\s*(-?\d+(?:\.\d+)?)\s*°?/.exec(q);
    const formRoofType = /双坡/.test(q)
      ? 'gable'
      : /单坡/.test(q)
        ? 'shed'
        : /四坡|歇山/.test(q)
          ? 'hip'
          : /平屋顶/.test(q)
            ? 'flat'
            : null;
    const formRoofHMatch = /(?:坡高|屋顶高)\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(q);
    const formSetbackNMatch = /北侧?退台\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(q);
    const formSetbackSMatch = /南侧?退台\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(q);
    const formSetbackEMatch = /东侧?退台\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(q);
    const formSetbackWMatch = /西侧?退台\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(q);
    const hasDirectionalSetback = Boolean(
      formSetbackNMatch || formSetbackSMatch || formSetbackEMatch || formSetbackWMatch,
    );
    const formSetbackMatch = hasDirectionalSetback
      ? /(?:统一|四周)退台\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(q)
      : /退台\s*(\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(q);
    const formBaseElevMatch = /底标高\s*(-?\d+(?:\.\d+)?)\s*(?:m|米)?/i.exec(q);
    const formFitInside = /平移收进|收进可建区|回退红线|首层纠偏|fitInside/i.test(q);
    const formIdMatch = /id\s*=\s*([a-zA-Z0-9_-]+)/i.exec(q);
    const wantsFormEdit = Boolean(
      formRotMatch ||
        formRoofType ||
        formRoofHMatch ||
        formSetbackMatch ||
        hasDirectionalSetback ||
        formBaseElevMatch ||
        formFitInside,
    );

    const massingIdMatch = /massingId\s*=\s*(\d+)/i.exec(q);
    if (wantsFormEdit) {
      matched = true;
      const formArgs: Record<string, unknown> = { projectId: pid };
      if (massingIdMatch?.[1]) formArgs.massingId = Number(massingIdMatch[1]);
      if (formIdMatch?.[1]) formArgs.blockId = formIdMatch[1];
      if (formRotMatch?.[1]) formArgs.rotDeg = Number(formRotMatch[1]);
      if (formRoofType) formArgs.roofType = formRoofType;
      if (formRoofHMatch?.[1]) formArgs.roofHeight = Number(formRoofHMatch[1]);
      if (formSetbackMatch?.[1]) formArgs.setback = Number(formSetbackMatch[1]);
      if (formSetbackNMatch?.[1]) formArgs.setbackN = Number(formSetbackNMatch[1]);
      if (formSetbackSMatch?.[1]) formArgs.setbackS = Number(formSetbackSMatch[1]);
      if (formSetbackEMatch?.[1]) formArgs.setbackE = Number(formSetbackEMatch[1]);
      if (formSetbackWMatch?.[1]) formArgs.setbackW = Number(formSetbackWMatch[1]);
      if (formBaseElevMatch?.[1]) formArgs.baseElev = Number(formBaseElevMatch[1]);
      if (formFitInside) formArgs.fitInside = true;
      const fOut = await invoke('save_massing_form', formArgs);
      if (fOut?.ok) {
        const d = fOut.result as {
          saved?: boolean;
          error?: string;
          updatedBlocks?: number;
          totalFloorArea?: number;
        };
        if (d.saved) {
          lines.push(
            `• 已更新 ${d.updatedBlocks ?? 0} 个体块形态并落库，当前总建面 ${d.totalFloorArea ?? 0} ㎡。`,
          );
        } else if (d.error) {
          lines.push(`• 体块形态调整未执行：${d.error}`);
        }
      }
    } else if (/体块|体量|层数|建筑/.test(q) && !massingIdMatch) {
      matched = true;
      const mOut = await invoke(wantsSave ? 'save_massing' : 'compute_massing', { projectId: pid });
      if (mOut?.ok) {
        const d = mOut.result as { massingId?: number; blocks?: { label: string; layers: number; mH: number }[]; note?: string };
        if (d.note) {
          lines.push(`• ${d.note}`);
        } else {
          const summary = (d.blocks ?? []).map((b) => `${b.label}(${b.layers}层/${b.mH}m)`).join('、');
          lines.push(`• ${d.massingId ? `已保存体块 #${d.massingId}` : '体块推导（未写库）'}：${summary}`);
        }
      }
    }

    if (/越界|退线|合规/.test(q) && massingIdMatch?.[1]) {
      matched = true;
      const cOut = await invoke('check_constraints', {
        projectId: pid,
        massingId: Number(massingIdMatch[1]),
        setbacks: q,
      });
      if (cOut?.ok) {
        const d = cOut.result as {
          ok?: boolean;
          movedOut?: number;
          blocksOutOfBounds?: string[];
          disclaimer?: string;
        };
        const statusText = d.ok
          ? '未发现越界体块'
          : `发现 ${d.movedOut ?? 0} 块越界（${(d.blocksOutOfBounds ?? []).join('、') || '见详情'}）`;
        lines.push(`• 红线与退线校核：${statusText}（${d.disclaimer ?? '几何估算，不构成规范合规判定'}）。`);
      }
    }

    if (/风格|调性|气质/.test(q)) {
      matched = true;
      const st = await invoke(wantsSave && input.allowWrite ? 'save_style' : 'compute_style', { projectId: pid });
      if (st?.ok) {
        const d = st.result as { styleId?: number; leading: string[]; suggestion: string };
        lines.push(
          `• ${d.styleId ? `已保存风格评估 #${d.styleId}` : '风格主导维度'}：${d.leading.join('、') || '暂无'}。建议：${d.suggestion}`,
        );
      }
    }

    if (/案例|参考/.test(q)) {
      matched = true;
      const cs = await invoke('list_cases', { projectId: pid });
      if (cs?.ok) {
        const list = cs.result as { title: string }[];
        lines.push(`• 已收录案例 ${list.length} 条：${list.slice(0, 5).map((c) => c.title).join('、') || '空'}`);
      }
    }

    if (/素材|模型库|图纸库/.test(q)) {
      matched = true;
      const asOut = await invoke('list_assets', { projectId: pid });
      if (asOut?.ok) {
        const list = asOut.result as { name: string; kind: string }[];
        lines.push(
          `• 已登记素材 ${list.length} 项：${list.slice(0, 5).map((a) => `${a.name}(${a.kind})`).join('、') || '空'}`,
        );
      }
    }

    if (/深化|作业单|回校|柱网|交付/.test(q)) {
      matched = true;
      const gridMatch = /柱网\s*(\d+(?:\.\d+)?)\s*[,×xX]\s*(\d+(?:\.\d+)?)/.exec(q);
      const columnGrid = gridMatch ? `${gridMatch[1]},${gridMatch[2]}` : undefined;
      const dpOut = await invoke('get_deepen', {
        projectId: pid,
        ...(columnGrid ? { columnGrid } : {}),
      });
      if (dpOut?.ok) {
        const d = dpOut.result as {
          ok?: boolean;
          note?: string;
          blocks?: number;
          floors?: number;
          totalComponents?: number;
          checklistCount?: number;
        };
        if (d.ok) {
          lines.push(
            `• 第 10 阶段深化指令：${d.blocks ?? 0} 栋体块 / ${d.floors ?? 0} 层 / ${d.totalComponents ?? 0} 个构件，生成 ${d.checklistCount ?? 0} 项回校判据。`,
          );
        } else {
          lines.push(`• ${d.note ?? '暂未生成深化指令'}`);
        }
      }
    }

    if (/辩论|争议/.test(q)) {
      matched = true;
      const db = await invoke(wantsSave && input.allowWrite ? 'save_debate' : 'get_debate', {
        projectId: pid,
        ...(wantsSave && input.allowWrite ? { direction: q } : {}),
      });
      if (db?.ok) {
        const d = db.result as { debateId?: number; saved?: boolean; resolution?: string; note?: string };
        if (d.resolution) {
          lines.push(`• ${d.saved ? `已发起并保存辩论 #${d.debateId}` : '最新辩论收敛结论'}：${d.resolution}`);
        } else {
          lines.push(`• ${d.note ?? '暂无辩论记录'}`);
        }
      }
    }

    if (/思维链|记录|笔记/.test(q)) {
      matched = true;
      const ch = await invoke('list_chain', { projectId: pid, limit: 8 });
      if (ch?.ok) {
        const list = ch.result as { seq: number; title: string }[];
        lines.push(`• 近期思维链（${list.length} 条）：${list.map((e) => `#${e.seq} ${e.title}`).join('；') || '空'}`);
      }
    }

    if (!matched) {
      const ov = await invoke('get_overview', { projectId: pid });
      const proj = await invoke('get_project', { projectId: pid });
      if (ov?.ok && proj?.ok) {
        const d = ov.result as { name: string; doneCount: number; totalStages: number; missing: string[] };
        lines.push(`• 当前项目「${d.name}」进度：${d.doneCount}/${d.totalStages} 阶段。`);
        lines.push(d.missing.length ? `• 建议下一步优先补齐：${d.missing.slice(0, 3).join('、')}` : '• 全阶段均已有产出。');
        lines.push('• 你可以尝试问我：「算一版分区」「推导体块」「检查日照 24m」「算一下风格」「现在缺什么」。');
      }
    }

    lines.push('提示：配置 OpenAI 兼容 Key 或登录账号网关后，Agent 可进行自由多轮推理与跨阶段连续编排。');
    return {
      reply: lines.join('\n'),
      steps,
      rounds: round,
      offline: true,
      model: 'offline-deterministic',
      ...(input.sessionId ? { sessionId: input.sessionId } : {}),
    };
  }

  /**
   * 读取本轮附带的项目附件文本摘要。
   * 严格校验 project_id 归属，避免跨项目越权读取；非文本附件（如 DXF/图片）降级为元信息说明，不中断对话。
   */
  private async loadAttachmentExcerpts(
    projectId: number | null,
    attachmentIds?: number[],
  ): Promise<AttachmentExcerpt[]> {
    if (!projectId || !attachmentIds?.length || !this.attachments) return [];
    const excerpts: AttachmentExcerpt[] = [];
    let remainingBudget = 8000;

    for (const rawId of attachmentIds.slice(0, 5)) {
      const id = Number(rawId);
      if (!Number.isInteger(id) || id <= 0) continue;
      try {
        const row = this.attachments.raw(id);
        if (Number(row.project_id) !== projectId) continue;
        const name = String(row.name ?? `附件#${id}`);
        const kind = String(row.kind ?? 'file');
        const size = Number(row.size ?? 0);
        try {
          const fullText = await this.attachments.readText(id);
          const trimmed = fullText.trim();
          const limit = Math.min(3000, remainingBudget);
          if (trimmed && limit > 0) {
            const slice = trimmed.slice(0, limit);
            remainingBudget -= slice.length;
            excerpts.push({ id, name, kind, size, text: slice });
          } else {
            excerpts.push({ id, name, kind, size, note: trimmed ? '超出单轮附件文本预算，已略过' : '文件内容为空' });
          }
        } catch (err) {
          excerpts.push({
            id,
            name,
            kind,
            size,
            note: err instanceof Error ? err.message : '非文本附件，无法直接抽取正文',
          });
        }
      } catch {
        /* 不存在或无权限的附件静默忽略 */
      }
    }
    return excerpts;
  }

  /** 只读模式下不把写类工具放进提示词：少一类被拒的可能，也让模型少一层纠结。 */
  private async availableTools(allowWrite: boolean): Promise<readonly ToolDefinition[]> {
    const { AGENT_TOOLS } = await import('@archai/core');
    return allowWrite ? AGENT_TOOLS : AGENT_TOOLS.filter((t) => t.tier !== 'write-data');
  }
}
