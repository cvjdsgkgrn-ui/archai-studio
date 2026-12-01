import { Body, Controller, Get, Inject, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AGENT_TOOLS, FORBIDDEN_SURFACES } from '@archai/core';
import { AgentRunner } from './agent.runner.js';
import { AGENT_RUNNER } from './agent.tokens.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import type { AiService } from '../ai/ai.service.js';

@ApiTags('agent')
@Controller('agent')
export class AgentController {
  constructor(
    @Inject(AGENT_RUNNER) private readonly runner: AgentRunner,
    @Inject(AI_SVC) private readonly ai: AiService,
  ) {}

  @Get('tools')
  @ApiOperation({ summary: '工具清单（含档位，不含实现）' })
  tools() {
    return {
      tools: AGENT_TOOLS.map((t) => ({
        name: t.name,
        description: t.description,
        tier: t.tier,
        parameters: t.parameters,
      })),
      // 「为什么没有这些工具」也是契约的一部分：前端可以原样展示
      forbidden: FORBIDDEN_SURFACES,
      ai: this.ai.status(),
    };
  }

  @Post('run')
  @ApiOperation({ summary: '跑一轮 Agent（模型决定工具，服务端执行）' })
  run(@Body() body: Record<string, unknown>) {
    return this.runner.run({
      projectId: typeof body.projectId === 'number' ? body.projectId : null,
      question: String(body.question ?? ''),
      history: Array.isArray(body.history)
        ? (body.history as { role: 'user' | 'assistant'; content: string }[])
        : [],
      maxRounds: typeof body.maxRounds === 'number' ? body.maxRounds : undefined,
      // 只读模式：前端可以要求「只算不改」
      allowWrite: body.allowWrite !== false,
    });
  }
}
