// Agent 主循环：模型决定调哪个工具，服务端执行，结果回灌，再问一次。
//
// 一条铁律（与 legacy 一致）：**模型只负责「调哪个工具、给什么参数」和把结果讲成人话**。
// 几何、面积、层高全部由 core 的确定性函数算，模型不产生任何数字。
//
// 与 legacy 的三处差别：
//   1. 工具调用走闸门（gateToolCall），没有旁路
//   2. 只读模式（allowWrite=false）时写操作直接被拒，不是靠提示词约束
//   3. 轮次用尽时**不再调一次模型**要总结——那一次同样可能编数
import { Inject, Injectable } from '@nestjs/common';
import { findTool, type ToolDefinition } from '@archai/core';
import { AiService } from '../ai/ai.service.js';
import { AgentToolExecutor, type ToolRunResult } from './agent-tool.executor.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import { badRequest } from '../../common/http-error.js';
import { AGENT_EXECUTOR } from './agent.tokens.js';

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
}

export interface AgentRunInput {
  projectId?: number | null;
  question: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  maxRounds?: number;
  /** 只读模式：写类工具会被闸门拒绝 */
  allowWrite?: boolean;
}

const SYSTEM = [
  '你在一台本机的建筑设计工作台里，代替设计师操作工具。',
  '',
  '规则：',
  '1. 任何数字都来自工具返回值。不要自己算面积、层高、GFA，不要估算——工具不给你就说不给。',
  '2. 一次只调一个工具，看结果再决定下一步。',
  '3. 需要 projectId 而用户没给时，先调 list_projects。有多个项目就列出来问，别猜。',
  '4. 工具报错就把错误原文说出来，不要换个参数硬试第二遍。',
  '5. 说结论时说清依据来自哪一步工具结果；没做的部分明说没做。',
  '6. 用简体中文，短句，不写客套。',
  '7. compute_* 是「先算给你看」，不写库；只有用户明确要保存时才调 save_*。',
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
      // 名字必须在工具表里：不存在就当「这不是工具调用」，让模型走正常答复路径，
      // 而不是把一个拼错的名字送进执行器再报一次错。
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
  if ('zoningId' in obj) {
    const site = (obj.site ?? {}) as { area?: number };
    return `分区 ${obj.zoningId}，${(obj.zones as unknown[] | undefined)?.length ?? 0} 个，${site.area ?? '?'} ㎡`;
  }
  if ('massingId' in obj) return `体块 ${obj.massingId}，${(obj.blocks as unknown[] | undefined)?.length ?? 0} 块`;
  if ('saved' in obj && obj.saved === false) return `算得 ${(obj.zones as unknown[] | undefined)?.length ?? (obj.blocks as unknown[] | undefined)?.length ?? 0} 个（未保存）`;
  if ('formats' in obj) return `${(obj.formats as unknown[]).length} 种格式`;
  if ('entryId' in obj) return `第 ${obj.seq} 条`;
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
  ) {}

  async run(input: AgentRunInput): Promise<AgentRunResult> {
    const question = String(input.question ?? '').trim();
    // 用 badRequest 而不是普通 Error：后者会被过滤器归成 500 +「服务器内部错误」，
    // 前端拿不到「问题不能为空」这句话，用户会以为程序坏了。
    if (!question) throw badRequest('问题不能为空');
    const maxRounds = Math.min(Math.max(Number(input.maxRounds) || 6, 1), 10);
    const allowWrite = input.allowWrite !== false;

    const status = this.ai.status();
    const tools = await this.availableTools(allowWrite);

    const context: string[] = [];
    if (input.projectId) {
      const read = await this.executor.run('get_project', { projectId: input.projectId }, { allowWrite: false });
      if (read.ok) {
        const p = read.result as { name: string; brief?: string; site?: string; id: number };
        context.push(
          `当前项目：${p.name}（id ${p.id}）`,
          p.brief ? `任务书：${String(p.brief).slice(0, 800)}` : '任务书：空',
          p.site ? `基地：${p.site}` : '',
        );
      }
    }
    if (input.history?.length) {
      const recent = input.history
        .slice(-6)
        .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${String(m.content ?? '').slice(0, 300)}`);
      context.push(`最近对话：\n${recent.join('\n')}`);
    }

    // 只读模式要在提示词里也说清：模型不会去调一个它知道会被拒的工具
    const modeNote = allowWrite ? '' : '当前是只读模式：save_* / append_* 会被拒绝，只能读和算。';
    let transcript = [context.filter(Boolean).join('\n'), modeNote, toolPrompt(tools), CALL_FORMAT, `用户：${question}`]
      .filter(Boolean)
      .join('\n\n');

    const steps: AgentStep[] = [];
    let reply = '';
    let rounds = 0;

    while (rounds < maxRounds) {
      rounds += 1;
      const raw = await this.ai.generate({ prompt: transcript, system: SYSTEM, task: 'agent' });
      const text = String(raw ?? '').trim();
      const call = parseToolCall(text);

      if (!call) {
        reply = text;
        break;
      }

      const tool = findTool(call.tool);
      const out: ToolRunResult = await this.executor.run(call.tool, call.args, { allowWrite });
      const blocked = !out.ok && Boolean((out.result as { error?: string })?.error?.includes('只读模式'));
      steps.push({ round: rounds, tool: call.tool, args: call.args, ok: out.ok, result: out.result, blocked });

      // 结果回灌：只给数据，不加评价词，避免模型顺着夸。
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
      // 轮次用尽时不再问模型一次「总结一下」——那一次同样可能编数。
      // 直接给出可核对的执行轨迹摘要，并说明没有结论。
      const done = steps.filter((s) => s.ok).map((s) => `${s.tool}：${summarizeStep(s)}`);
      reply = [
        `（已用满 ${maxRounds} 轮，没有得出结论。下面是实际执行过的步骤，没有额外推断。）`,
        ...done.map((line) => `- ${line}`),
        done.length ? '' : '（没有任何一步成功。）',
      ]
        .filter(Boolean)
        .join('\n');
    }

    return {
      reply,
      steps,
      rounds,
      offline: status.provider === 'mock' || !status.ready,
      model: this.ai.modelName(),
    };
  }

  /** 只读模式下不把写类工具放进提示词：少一类被拒的可能，也让模型少一层纠结。 */
  private async availableTools(allowWrite: boolean): Promise<readonly ToolDefinition[]> {
    const { AGENT_TOOLS } = await import('@archai/core');
    return allowWrite ? AGENT_TOOLS : AGENT_TOOLS.filter((t) => t.tier !== 'write-data');
  }
}