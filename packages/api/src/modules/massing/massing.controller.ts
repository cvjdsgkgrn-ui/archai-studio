// 体块 API：路径与 legacy routes.mjs 对齐。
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
import { toDxf, dxfSummary, toIfc, ifcSummary, facadeToObj, facadeSummary, themeSvg } from '@archai/core';
import { MassingService } from './massing.service.js';
import { MASSING_SVC } from './massing.tokens.js';
import { exportMassingTo3dm } from './rhino-export.js';

@ApiTags('massings')
@Controller()
export class MassingController {
  constructor(@Inject(MASSING_SVC) private readonly svc: MassingService) {}

  @Get('projects/:id/massings')
  @ApiOperation({ summary: '项目下的体块列表（新的在前）' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/massings')
  @ApiOperation({ summary: '由分区生成体块（不传 blocks 时自动推导）' })
  create(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.create(id, {
      zoningId: typeof body.zoning_id === 'number' ? body.zoning_id : null,
      blocks: body.blocks ?? null,
      name: typeof body.name === 'string' ? body.name : '',
      brief: typeof body.brief === 'string' ? body.brief : '',
    });
  }

  @Get('massings/:id')
  @ApiOperation({ summary: '体块详情（旧记录自动补 Level）' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  @Patch('massings/:id')
  @ApiOperation({ summary: '更新体块/标高（改 Level 会联动整层）' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.update(id, body);
  }

  @Post('massings/:id/duplicate')
  @ApiOperation({ summary: '复制一版体块方案作为形体草模分支' })
  duplicate(@Param('id', ParseIntPipe) id: number) {
    return this.svc.duplicate(id);
  }

  @Delete('massings/:id')
  @ApiOperation({ summary: '删除体块' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }

  @Get('massings/:id/obj')
  @ApiOperation({ summary: 'OBJ 模型（mode=per-floor|envelope）' })
  async obj(
    @Param('id', ParseIntPipe) id: number,
    @Query('mode') mode: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const out = this.svc.exports(id);
    const body = mode === 'envelope' ? out.objEnvelope : out.obj;
    reply
      .status(200)
      .header('Content-Type', 'text/plain; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="massing-${id}.obj"`)
      .send(body);
  }

  @Get('massings/:id/axo')
  @ApiOperation({ summary: '体块轴测 SVG（theme=linework 换冷灰配色）' })
  async axo(
    @Param('id', ParseIntPipe) id: number,
    @Query('theme') theme: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    reply
      .status(200)
      .header('Content-Type', 'image/svg+xml; charset=utf-8')
      .send(themeSvg(this.svc.exports(id).axo, theme));
  }

  @Get('massings/:id/section')
  @ApiOperation({ summary: '剖面 SVG（dir=ns|ew；theme=linework 换冷灰配色）' })
  async section(
    @Param('id', ParseIntPipe) id: number,
    @Query('dir') dir: string | undefined,
    @Query('theme') theme: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const out = this.svc.exports(id);
    reply
      .status(200)
      .header('Content-Type', 'image/svg+xml; charset=utf-8')
      .send(themeSvg(dir === 'ew' ? out.sectionEw : out.section, theme));
  }

  @Get('massings/:id/rules')
  @ApiOperation({ summary: '参数化规则 JSON' })
  rules(@Param('id', ParseIntPipe) id: number) {
    return this.svc.exports(id).rules;
  }

  @Get('massings/:id/dxf')
  @ApiOperation({ summary: 'DXF 平面图（毫米、z 恒 0、按楼层分图层）' })
  async dxf(@Param('id', ParseIntPipe) id: number, @Res() reply: FastifyReply): Promise<void> {
    const massing = this.svc.get(id);
    const site = { w: Number((massing.rules as { site?: { width?: number } }).site?.width) || 0, d: Number((massing.rules as { site?: { depth?: number } }).site?.depth) || 0 };
    reply
      .status(200)
      .header('Content-Type', 'application/dxf; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="massing-${id}.dxf"`)
      .send(toDxf({ blocks: massing.blocks }, site));
  }

  @Get('massings/:id/ifc')
  @ApiOperation({ summary: 'IFC4 STEP' })
  async ifc(@Param('id', ParseIntPipe) id: number, @Res() reply: FastifyReply): Promise<void> {
    const massing = this.svc.get(id);
    reply
      .status(200)
      .header('Content-Type', 'application/x-step; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="massing-${id}.ifc"`)
      .send(toIfc({ blocks: massing.blocks }, { name: massing.name ?? 'massing' }));
  }

  @Get('massings/:id/export-summary')
  @ApiOperation({ summary: '导出摘要：面数、标高范围、楼板数' })
  exportSummary(@Param('id', ParseIntPipe) id: number) {
    const massing = this.svc.get(id);
    const site = {
      w: Number((massing.rules as { site?: { width?: number } }).site?.width) || 0,
      d: Number((massing.rules as { site?: { depth?: number } }).site?.depth) || 0,
    };
    return {
      dxf: dxfSummary({ blocks: massing.blocks }, site),
      ifc: ifcSummary({ blocks: massing.blocks }),
      facade: facadeSummary(massing.blocks, {}),
    };
  }

  @Get('massings/:id/facade')
  @ApiOperation({ summary: '参数化表皮（style=fin|eave|louver）' })
  facade(@Param('id', ParseIntPipe) id: number, @Query('style') style: string | undefined) {
    const massing = this.svc.get(id);
    return facadeSummary(massing.blocks, style ? { style: style as never } : {});
  }

  @Get('massings/:id/3dm')
  @ApiOperation({ summary: 'Rhino .3dm 体量（通过 bridge/rhino3dm 生成，支持多边形与旋转）' })
  async threeDm(@Param('id', ParseIntPipe) id: number, @Res() reply: FastifyReply): Promise<void> {
    const massing = this.svc.get(id);
    const buf = await exportMassingTo3dm(massing.blocks);
    reply
      .status(200)
      .header('Content-Type', 'application/octet-stream')
      .header('Content-Disposition', `attachment; filename="massing-${id}.3dm"`)
      .send(buf);
  }

  @Get('massings/:id/facade.obj')
  @ApiOperation({ summary: '表皮 OBJ' })
  async facadeObj(
    @Param('id', ParseIntPipe) id: number,
    @Query('style') style: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const massing = this.svc.get(id);
    const out = facadeToObj(massing.blocks, style ? { style: style as never } : {}, massing.name ?? 'facade');
    reply
      .status(200)
      .header('Content-Type', 'text/plain; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="facade-${id}.obj"`)
      .send(out.obj);
  }
}