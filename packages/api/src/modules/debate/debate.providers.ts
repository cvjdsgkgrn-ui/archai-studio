import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { DebateService } from './debate.service.js';
import { DEBATE_SVC, DEBATE_AI_PORT } from './debate.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import type { ChainService } from '../project/chain.service.js';
import type { AiService } from '../ai/ai.service.js';
import type { DebateAiPort } from './debate.ports.js';
import { GENERALIST_PRIVATE_PERSONA } from './debate-dims.js';

function createDebateAiAdapter(ai: AiService): DebateAiPort {
  return {
    isOffline: () => ai.isOffline(),
    modelName: () => ai.modelName(),
    async debate(input) {
      const rolesDesc = (input.roles ?? [])
        .map((r) => `- 角色「${r.name}」｜维度「${r.dimension}」｜权重 ${r.weight}/5｜关注：${r.persona}`)
        .join('\n');
      const modeDesc =
        input.mode === 'ab'
          ? `推演模式：A/B 双方案对决\n方案 A：${input.optionA || '（未填）'}\n方案 B：${input.optionB || '（未填）'}`
          : `推演模式：单方向深挖\n核心方向：${input.direction}`;
      const prompt = [
        modeDesc,
        input.projectContext ? `\n【项目前序约束（场地/任务书/策略）】\n${input.projectContext}` : '',
        `\n【参考案例】\n${input.caseText}`,
        `\n【参会评委与维度】\n${rolesDesc || input.dimensions.join('、')}`,
        '\n请严格返回 JSON 对象（不要加解释文字）：',
        '{"rounds":[{"dimension":"维度名","roleName":"角色名","pro":"支持论据(40-120字)","con":"反对或风险(40-120字)","stance":"support|oppose|neutral","weight":1到5}],"resolution":"综合收敛结论(80-180字)","confidence":0到1之间小数}',
      ]
        .filter(Boolean)
        .join('\n');

      const data = await ai.generateJson({
        task: 'debate',
        system:
          '你是资深建筑方案评审会主持人，负责组织多角色从不同专业维度给出尖锐且落地的正反论据，并提炼可指导平面分区的收敛结论。',
        prompt,
      });
      return data && typeof data === 'object' && !Array.isArray(data)
        ? (data as Record<string, unknown>)
        : null;
    },
    async chat(input) {
      const historyText = input.history
        .slice(-10)
        .map((m) => `[${m.roleName}]: ${m.content}`)
        .join('\n');

      if (input.channel === 'private') {
        const prompt = [
          `【当前议题】${input.direction}${input.mode === 'ab' ? `（方案A：${input.optionA} vs 方案B：${input.optionB}）` : ''}`,
          `【当前收敛结论】${input.currentResolution}`,
          input.projectContext ? `【项目前序约束】\n${input.projectContext}` : '',
          `【参考案例】\n${input.caseText}`,
          historyText ? `【私聊历史】\n${historyText}` : '',
          `【设计师私聊追问】${input.userMessage}`,
          '\n请以中立、全面的通用建筑总控视角回复（120-260字，分点给出平衡判断与可执行建议，绝不偏袒单一维度）。',
        ]
          .filter(Boolean)
          .join('\n\n');

        const text = await ai.generate({
          task: 'debate',
          system: GENERALIST_PRIVATE_PERSONA.systemPrompt,
          prompt,
        });
        if (!text) return null;
        return {
          replies: [
            {
              roleId: GENERALIST_PRIVATE_PERSONA.roleId,
              roleName: GENERALIST_PRIVATE_PERSONA.roleName,
              content: text.trim().slice(0, 1200),
              stance: 'neutral',
            },
          ],
        };
      }

      // 多角色群聊模式
      const activeRoles = input.targetRoleId
        ? input.roles.filter((r) => r.id === input.targetRoleId)
        : input.roles;
      const speakers = activeRoles.length > 0 ? activeRoles : input.roles;
      const speakersDesc = speakers
        .map((r) => `- roleId="${r.id}"｜${r.name}（${r.dimension}，权重${r.weight}/5）：${r.persona}`)
        .join('\n');

      const prompt = [
        `【当前群聊议题】${input.direction}${input.mode === 'ab' ? `（方案A：${input.optionA} vs 方案B：${input.optionB}）` : ''}`,
        `【当前收敛结论】${input.currentResolution}`,
        input.projectContext ? `【项目前序约束】\n${input.projectContext}` : '',
        `【参考案例】\n${input.caseText}`,
        historyText ? `【近期群聊记录】\n${historyText}` : '',
        `【设计师最新发言】${input.userMessage}`,
        `【本轮发言角色】\n${speakersDesc}`,
        '\n请让上述角色依次在群里发言回应设计师，角色之间可以互相呼应或反驳。严格返回 JSON：',
        '{"replies":[{"roleId":"对应roleId","roleName":"角色名","stance":"support|oppose|neutral","content":"该角色发言(50-140字)"}],"updatedResolution":"如设计师补充了关键新条件，给出更新后的一句话收敛结论，否则留空"}',
      ]
        .filter(Boolean)
        .join('\n\n');

      const data = await ai.generateJson({
        task: 'debate',
        system:
          '你在主持一场建筑设计多角色群聊评审会。每位角色必须严格保持自身专业立场与口吻，紧扣基地/任务书/案例事实，互相交锋并回应设计师的新条件。',
        prompt,
      });
      if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
      const obj = data as Record<string, unknown>;
      const rawReplies = Array.isArray(obj.replies) ? obj.replies : [];
      const replies = rawReplies
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => {
          const st = String(item.stance ?? 'neutral');
          return {
            roleId: item.roleId ? String(item.roleId) : undefined,
            roleName: String(item.roleName ?? '评委').slice(0, 40),
            content: String(item.content ?? '').trim().slice(0, 800),
            stance: (['support', 'oppose', 'neutral'].includes(st) ? st : 'neutral') as
              | 'support'
              | 'oppose'
              | 'neutral',
          };
        })
        .filter((r) => r.content.length > 0);
      if (replies.length === 0) return null;
      const updatedResolution =
        typeof obj.updatedResolution === 'string' && obj.updatedResolution.trim()
          ? obj.updatedResolution.trim().slice(0, 600)
          : undefined;
      return { replies, updatedResolution };
    },
  };
}

export const debateAiPortProvider: Provider = {
  provide: DEBATE_AI_PORT,
  useFactory: (ai: AiService): DebateAiPort => createDebateAiAdapter(ai),
  inject: [AI_SVC],
};

export const debateServiceProvider: Provider = {
  provide: DEBATE_SVC,
  useFactory: (
    db: BetterSQLite3Database<typeof schema>,
    chain: ChainService,
    ai?: DebateAiPort,
  ) => new DebateService(db, chain, ai),
  inject: [DB_HANDLE, CHAIN_SVC, { token: DEBATE_AI_PORT, optional: true }],
};
