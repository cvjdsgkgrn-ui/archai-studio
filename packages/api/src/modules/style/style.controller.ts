import { Body, Controller, Delete, Get, Inject, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { StyleService } from './style.service.js';
import { STYLE_SVC } from './style.tokens.js';

@ApiTags('styles')
@Controller()
export class StyleController {
  constructor(@Inject(STYLE_SVC) private readonly svc: StyleService) {}

  @Get('projects/:id/styles')
  @ApiOperation({ summary: '项目风格评估列表' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/styles')
  @ApiOperation({ summary: '跑一次规则评估（AI 评分属 P5）' })
  create(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    const labels = Array.isArray(body.enabledDims)
      ? body.enabledDims.filter((d): d is string => typeof d === 'string')
      : [];
    return this.svc.create(id, { enabledLabels: labels });
  }

  @Delete('styles/:id')
  @ApiOperation({ summary: '删除一条风格记录' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}
