import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { AdminGuard } from '../../common/admin-guard.js';
import type { SiteService } from './site.service.js';
import type { SiteImportService, ImportDxfBody, ImportPdfBody, ImportSvgBody } from './site-import.service.js';
import type { SiteMapProxyService } from './site-map-proxy.service.js';
import { SITE_IMPORT_SVC, SITE_MAP_PROXY_SVC, SITE_SVC } from './site.tokens.js';

@ApiTags('sites')
@Controller()
export class SiteController {
  constructor(
    @Inject(SITE_SVC) private readonly svc: SiteService,
    @Inject(SITE_IMPORT_SVC) private readonly imports: SiteImportService,
    @Inject(SITE_MAP_PROXY_SVC) private readonly mapProxy: SiteMapProxyService,
  ) {}

  @Get('projects/:id/site')
  @ApiOperation({ summary: '读取项目级场地（旧项目首次读取时自动迁移为矩形）' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  @Patch('projects/:id/site')
  @ApiOperation({ summary: '更新场地边界/图层/地形（revision +1）' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.update(id, body);
  }

  @Post('projects/:id/site/layers/import')
  @ApiOperation({ summary: '服务端解析 DXF 附件并写成独立底图资产' })
  importDxf(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ImportDxfBody,
  ) {
    return this.imports.importDxf(id, body);
  }

  @Post('projects/:id/site/layers/svg')
  @ApiOperation({ summary: '服务端解析 SVG 文本并写成独立矢量底图资产（不存原始 SVG 附件）' })
  importSvg(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ImportSvgBody,
  ) {
    return this.imports.importSvg(id, body);
  }

  @Post('projects/:id/site/layers/pdf')
  @ApiOperation({ summary: '登记 PDF 底图当前页（渲染图由前端 PDF.js 生成）' })
  importPdf(@Param('id', ParseIntPipe) id: number, @Body() body: ImportPdfBody) {
    return this.imports.importPdf(id, body);
  }

  @Post('projects/:id/site/layers/:layerId/pdf-page')
  @ApiOperation({ summary: '切换 PDF 底图页并清空旧页配准' })
  updatePdfPage(
    @Param('id', ParseIntPipe) id: number,
    @Param('layerId') layerId: string,
    @Body() body: ImportPdfBody,
  ) {
    return this.imports.updatePdfPage(id, layerId, body);
  }

  @Get('projects/:id/site/layers/:layerId/asset')
  @ApiOperation({ summary: '按图层读取 DXF 几何资产（ETag/304）' })
  async layerAsset(
    @Param('id', ParseIntPipe) id: number,
    @Param('layerId') layerId: string,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const { asset, checksum } = await this.imports.readAsset(id, layerId);
    const etag = `"${checksum}"`;
    reply.header('ETag', etag).header('Cache-Control', 'private, max-age=300');
    if (ifNoneMatch === etag || ifNoneMatch === '*') {
      reply.status(304).send();
      return;
    }
    reply.status(200).send(asset);
  }

  @Get('site-map/config')
  @ApiOperation({ summary: '读取地图代理配置状态（含本机已保存的自定义图源）' })
  mapConfig() {
    return this.mapProxy.getConfig();
  }

  @Put('site-map/config')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '保存本机自定义地图瓦片图源（需管理员鉴权，持久化到 settings.json）' })
  saveMapConfig(@Body() body: { customTileUrl?: string }) {
    return this.mapProxy.saveConfig(body?.customTileUrl);
  }

  @Post('site-map/test')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '测试指定地图图源或自定义瓦片模板的连通性与延迟（需管理员鉴权）' })
  testMapTile(@Body() body: { source?: string; template?: string }) {
    return this.mapProxy.testTile(body?.source, body?.template);
  }

  @Get('site-map/tile')
  @ApiOperation({ summary: '同源代理地图瓦片（消除浏览器 Canvas 截屏 CORS 限制并缓存）' })
  async mapTile(
    @Query('source') source: string | undefined,
    @Query('z') z: string | undefined,
    @Query('x') x: string | undefined,
    @Query('y') y: string | undefined,
    @Query('template') template: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const result = await this.mapProxy.fetchTile(source, z, x, y, template);
    reply
      .header('Content-Type', result.contentType)
      .header('Cache-Control', 'public, max-age=86400')
      .header('X-Map-Cache', result.cached ? 'HIT' : 'MISS')
      .status(200)
      .send(result.buffer);
  }

  @Get('site-map/search')
  @ApiOperation({ summary: '服务端代理地名搜索（支持国内主要城市内置兜底）' })
  mapSearch(@Query('q') q: string | undefined) {
    return this.mapProxy.searchPlace(q);
  }
}
