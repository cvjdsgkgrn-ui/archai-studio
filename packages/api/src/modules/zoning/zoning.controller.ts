// 分区 API：路径与 legacy routes.mjs 对齐。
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
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { themeSvg } from '@archai/core';
import { ZoningService } from './zoning.service.js';
import { ZONING_SVC } from './zoning.tokens.js';

@ApiTags('zonings')
@Controller()
export class ZoningController {
  constructor(@Inject(ZONING_SVC) private readonly svc: ZoningService) {}

  @Get('projects/:id/zonings')
  @ApiOperation({ summary: '项目下的分区列表（新的在前）' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/zonings')
  @ApiOperation({ summary: '按任务书、布局策略或泡泡图生成一份平面分区' })
  create(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.create(id, {
      site: typeof body.site === 'string' ? body.site : undefined,
      brief: typeof body.brief === 'string' ? body.brief : undefined,
      siteData: (body.site_data as Record<string, unknown>) ?? {},
      name: typeof body.name === 'string' ? body.name : undefined,
      strategy: typeof body.strategy === 'string' ? body.strategy : undefined,
      zones: Array.isArray(body.zones) ? body.zones : undefined,
      analysis: typeof body.analysis === 'string' ? body.analysis : undefined,
      programBindings:
        body.program_bindings &&
        typeof body.program_bindings === 'object' &&
        !Array.isArray(body.program_bindings)
          ? (body.program_bindings as Record<string, string[]>)
          : undefined,
    });
  }

  @Get('zonings/:id')
  @ApiOperation({ summary: '分区详情（SVG 按当前数据重画）' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  @Patch('zonings/:id')
  @ApiOperation({ summary: '更新分区（改 zones 会给 revision +1）' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.update(id, body);
  }

  @Delete('zonings/:id')
  @ApiOperation({ summary: '删除分区' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }

  @Post('zonings/:id/duplicate')
  @ApiOperation({ summary: '复制当前这份分区' })
  duplicate(@Param('id', ParseIntPipe) id: number) {
    return this.svc.duplicate(id);
  }

  @Get('zonings/:id/svg')
  @ApiOperation({ summary: '分区 SVG（image/svg+xml，theme=linework 换冷灰配色）' })
  async svg(
    @Param('id', ParseIntPipe) id: number,
    @Query('theme') theme: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const zoning = this.svc.get(id);
    reply
      .status(200)
      .header('Content-Type', 'image/svg+xml; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .send(themeSvg(zoning.svg || '', theme));
  }
}
