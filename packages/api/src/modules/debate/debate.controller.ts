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
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { DebateService } from './debate.service.js';
import { DEBATE_SVC } from './debate.tokens.js';

@ApiTags('debates')
@Controller()
export class DebateController {
  constructor(@Inject(DEBATE_SVC) private readonly svc: DebateService) {}

  @Get('projects/:id/debates')
  @ApiOperation({ summary: '项目辩论列表' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/debates')
  @ApiOperation({ summary: '发起多角色辩论（支持单方向 / A·B 对决、自定义角色与参考案例）' })
  create(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.create(id, {
      direction: body.direction,
      caseIds: body.case_ids ?? [],
      mode: body.mode,
      optionA: body.optionA,
      optionB: body.optionB,
      roles: body.roles,
    });
  }

  @Get('debates/:id')
  @ApiOperation({ summary: '辩论详情' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  @Post('debates/:id/messages')
  @ApiOperation({ summary: '辩论群聊或通用中立私聊发消息' })
  postMessage(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.postMessage(id, {
      channel: body.channel,
      content: body.content,
      targetRoleId: body.targetRoleId,
    });
  }

  @Patch('debates/:id')
  @ApiOperation({ summary: '更新辩论权重、定稿结论或锁定设计决策单并同步至项目' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.update(id, {
      resolution: body.resolution,
      roles: body.roles,
      rounds: body.rounds,
      decision: body.decision,
      syncToProject: body.syncToProject,
      syncToChecklist: body.syncToChecklist,
    });
  }

  @Delete('debates/:id')
  @ApiOperation({ summary: '删除辩论' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}
