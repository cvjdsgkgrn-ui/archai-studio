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
import type { CaseService } from './case.service.js';
import { CASE_SVC } from './case.tokens.js';

@ApiTags('cases')
@Controller()
export class CaseController {
  constructor(@Inject(CASE_SVC) private readonly svc: CaseService) {}

  @Get('projects/:id/cases')
  @ApiOperation({ summary: '项目案例列表（含图片数）' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/cases')
  @ApiOperation({ summary: '手动录入案例（默认自动分类）' })
  async create(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.create(id, {
      title: body.title,
      url: body.url,
      content: body.content,
      note: body.note,
      classify: body.classify !== false,
    });
  }

  @Post('projects/:id/cases/fetch')
  @ApiOperation({ summary: '按 URL 抓取案例（crawler 端口未接入时 503）' })
  async fetch(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.createFromUrl(id, String(body.url ?? ''));
  }

  @Get('cases/:id')
  @ApiOperation({ summary: '案例详情' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  @Patch('cases/:id')
  @ApiOperation({ summary: '更新案例（换链接会同步来源域名）' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.update(id, body);
  }

  @Delete('cases/:id')
  @ApiOperation({ summary: '删除案例（级联删图）' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }

  @Post('cases/:id/classify')
  @ApiOperation({ summary: '重新分类（无 AI 端口时走关键词）' })
  classify(@Param('id', ParseIntPipe) id: number) {
    return this.svc.applyClassification(id);
  }
}
