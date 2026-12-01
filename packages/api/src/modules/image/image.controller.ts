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
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { readFile } from 'node:fs/promises';
import type { ImageService } from './image.service.js';
import { IMAGE_SVC } from './image.tokens.js';

@ApiTags('images')
@Controller()
export class ImageController {
  constructor(@Inject(IMAGE_SVC) private readonly svc: ImageService) {}

  @Get('cases/:id/images')
  @ApiOperation({ summary: '案例的图片列表（按 sort 升序）' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.listByCase(id);
  }

  @Get('cases/:id/storyboard')
  @ApiOperation({ summary: '故事板：按图组归并 + 复核统计' })
  storyboard(@Param('id', ParseIntPipe) id: number) {
    return this.svc.storyboard(id);
  }

  @Patch('images/:id')
  @ApiOperation({ summary: '改图组/alt/排序（改图组会留历史）' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.update(id, body);
  }

  @Delete('images/:id')
  @ApiOperation({ summary: '删除图片（同时删本地缓存）' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }

  @Post('images/:id/cache')
  @ApiOperation({ summary: '把远程图缓存到本地（fetcher 未接入时 503）' })
  cache(@Param('id', ParseIntPipe) id: number) {
    return this.svc.cache(id);
  }

  @Get('images/:id/file')
  @ApiOperation({ summary: '取本地图片文件（未缓存则先下载）' })
  async file(@Param('id', ParseIntPipe) id: number, @Res() reply: FastifyReply): Promise<void> {
    const { file, mime } = await this.svc.ensureFile(id);
    const buf = await readFile(file).catch(() => null);
    if (!buf) {
      reply.status(404).send({ error: '图片文件已丢失', code: 'error' });
      return;
    }
    reply
      .status(200)
      .header('Content-Type', mime)
      .header('Content-Length', String(buf.length))
      .header('X-Content-Type-Options', 'nosniff')
      // 图片内容不变（按 URL 做文件名），可长期缓存
      .header('Cache-Control', 'private, max-age=86400')
      .send(buf);
  }
}
