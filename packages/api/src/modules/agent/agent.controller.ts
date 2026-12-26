import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { AGENT_TOOLS, FORBIDDEN_SURFACES } from '@archai/core';
import { badRequest } from '../../common/http-error.js';
import { AgentRunner } from './agent.runner.js';
import { AgentRepository } from './agent.repository.js';
import { AGENT_REPO, AGENT_RUNNER } from './agent.tokens.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import type { AiService } from '../ai/ai.service.js';

@ApiTags('agent')
@Controller('agent')
export class AgentController {
  constructor(
    @Inject(AGENT_RUNNER) private readonly runner: AgentRunner,
    @Inject(AGENT_REPO) private readonly repo: AgentRepository,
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

  @Get('sessions')
  @ApiOperation({ summary: '列出持久化的 Agent 会话' })
  listSessions(@Query('projectId') projectId?: string) {
    const pid = projectId ? Number(projectId) : null;
    return this.repo.listSessions(pid && Number.isInteger(pid) ? pid : null);
  }

  @Post('sessions')
  @ApiOperation({ summary: '创建新 Agent 会话' })
  createSession(@Body() body: Record<string, unknown>) {
    return this.repo.createSession({
      projectId: typeof body.projectId === 'number' ? body.projectId : null,
      title: typeof body.title === 'string' ? body.title : undefined,
      allowWrite: body.allowWrite !== false,
    });
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: '获取会话及全部历史消息与步骤轨迹' })
  getSession(@Param('id', ParseIntPipe) id: number) {
    return this.repo.getSession(id);
  }

  @Patch('sessions/:id')
  @ApiOperation({ summary: '重命名、置顶或调整会话项目/写权限' })
  updateSession(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.repo.updateSession(id, body);
  }

  @Delete('sessions/:id')
  @ApiOperation({ summary: '删除 Agent 会话' })
  deleteSession(@Param('id', ParseIntPipe) id: number) {
    return this.repo.deleteSession(id);
  }

  private parseAttachmentIds(raw: unknown): number[] {
    if (!Array.isArray(raw)) return [];
    const ids = new Set<number>();
    for (const item of raw) {
      const n = Number(item);
      if (Number.isInteger(n) && n > 0) ids.add(n);
      if (ids.size >= 5) break;
    }
    return Array.from(ids);
  }

  @Post('run')
  @ApiOperation({ summary: '跑一轮 Agent（模型决定工具，服务端执行）' })
  run(@Body() body: Record<string, unknown>) {
    return this.runner.run({
      projectId: typeof body.projectId === 'number' ? body.projectId : null,
      sessionId: typeof body.sessionId === 'number' ? body.sessionId : null,
      question: String(body.question ?? ''),
      attachmentIds: this.parseAttachmentIds(body.attachmentIds),
      history: Array.isArray(body.history)
        ? (body.history as { role: 'user' | 'assistant'; content: string }[])
        : [],
      maxRounds: typeof body.maxRounds === 'number' ? body.maxRounds : undefined,
      allowWrite: body.allowWrite !== false,
      allowOfflineTools: body.allowOfflineTools === true,
      stage: typeof body.stage === 'string' ? body.stage : undefined,
    });
  }

  @Post('stream')
  @ApiOperation({ summary: 'SSE 流式执行 Agent：每步工具实时推送并持久化到会话' })
  async stream(
    @Body() body: Record<string, unknown>,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ) {
    const question = String(body.question ?? '').trim();
    if (!question) throw badRequest('问题不能为空');

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const ac = new AbortController();
    req.raw.on('close', () => ac.abort());

    const writeEvent = (event: string, data: unknown) => {
      if (raw.writableEnded || raw.destroyed) return;
      raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await this.runner.run({
        projectId: typeof body.projectId === 'number' ? body.projectId : null,
        sessionId: typeof body.sessionId === 'number' ? body.sessionId : null,
        question,
        attachmentIds: this.parseAttachmentIds(body.attachmentIds),
        history: Array.isArray(body.history)
          ? (body.history as { role: 'user' | 'assistant'; content: string }[])
          : [],
        maxRounds: typeof body.maxRounds === 'number' ? body.maxRounds : undefined,
        allowWrite: body.allowWrite !== false,
        allowOfflineTools: body.allowOfflineTools === true,
        stage: typeof body.stage === 'string' ? body.stage : undefined,
        signal: ac.signal,
        onEvent: (evt) => writeEvent(evt.type, evt),
      });
    } catch (err) {
      writeEvent('error', {
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (!raw.writableEnded) raw.end();
    }
  }
}
