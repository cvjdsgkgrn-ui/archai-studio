import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseIntPipe,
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
  @ApiOperation({ summary: '按设计方向开一场四维辩论（无 AI 时是标注 offline 的模板）' })
  create(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.create(id, { direction: body.direction, caseIds: body.case_ids ?? [] });
  }

  @Get('debates/:id')
  @ApiOperation({ summary: '辩论详情' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  @Delete('debates/:id')
  @ApiOperation({ summary: '删除辩论' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}
