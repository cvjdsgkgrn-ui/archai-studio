import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AttachmentService } from './attachment.service.js';
import { ATTACHMENT_SVC } from './attachment.tokens.js';

/** 允许浏览器内联渲染的类型；其余一律强制下载。 */
const SAFE_INLINE = /^(?:image\/(?:png|jpeg|jpg|webp|gif|avif)|application\/pdf|text\/plain)\b/i;

@ApiTags('attachments')
@Controller()
export class AttachmentController {
  constructor(@Inject(ATTACHMENT_SVC) private readonly svc: AttachmentService) {}

  @Get('projects/:id/attachments')
  @ApiOperation({ summary: '项目附件列表（不含服务器文件路径）' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/attachments')
  @ApiOperation({ summary: '上传附件（原始字节，adapter 的 raw body）' })
  async upload(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; mime?: string; note?: string; data?: string },
  ) {
    // 前端传 base64 会多占 33% 带宽，但 Nest 的默认 JSON 解析路径最稳；
    // 大文件应走 raw body 路由（P4 后续补）。这里先支持 base64。
    const buffer = body.data ? Buffer.from(body.data, 'base64') : Buffer.alloc(0);
    return this.svc.save(id, { name: body.name, mime: body.mime, buffer, note: body.note });
  }

  @Get('attachments/ocr/status')
  @ApiOperation({ summary: '探测当前可用的图片与扫描件 OCR 引擎状态' })
  ocrStatus() {
    return this.svc.getOcrStatus();
  }

  @Get('attachments/:id/file')
  @ApiOperation({ summary: '下载/内联附件' })
  async file(
    @Param('id', ParseIntPipe) id: number,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const row = this.svc.raw(id);
    const resolvedFile = await this.svc.resolveFilePath(row);
    if (!resolvedFile) {
      reply.status(404).send({ error: '附件文件已丢失', code: 'error' });
      return;
    }
    const mime = String(row.mime || 'application/octet-stream');
    const inline = SAFE_INLINE.test(mime);
    const filename = String(row.name ?? path.basename(resolvedFile));
    // 读进内存而不是流式：① 上限已有 30MB，单用户本地应用没有并发压力；
    // ② 流式一旦开始发头，中途读盘失败就没法再改状态码 —— 会变成一个 200 的坏响应。
    const buf = await readFile(resolvedFile).catch(() => null);
    if (!buf) {
      reply.status(404).send({ error: '附件文件已丢失', code: 'error' });
      return;
    }
    reply
      .status(200)
      .header('Content-Type', mime)
      .header('Content-Length', String(buf.length))
      .header(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(filename)}`,
      )
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'no-store')
      .send(buf);
  }

  @Get('attachments/:id/text')
  @ApiOperation({ summary: '读附件正文（文本类 / 文字型 PDF / docx / 图片 OCR）' })
  async text(@Param('id', ParseIntPipe) id: number) {
    return this.svc.extractTextWithMeta(id, { allowScanFallback: false });
  }

  @Post('attachments/:id/ocr')
  @ApiOperation({ summary: '对图片附件执行文字识别（多模态视觉模型 / 本机 Tesseract）' })
  async ocr(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { hint?: string } = {},
  ) {
    return this.svc.ocrImageAttachment(id, { hint: body?.hint });
  }

  @Post('projects/:id/brief/extract')
  @ApiOperation({ summary: '任务书一站式文档导入与文字提取（TXT/MD/PDF/DOCX/图片 OCR）' })
  async extractBrief(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; mime?: string; data?: string; hint?: string },
  ) {
    const buffer = body?.data ? Buffer.from(body.data, 'base64') : Buffer.alloc(0);
    return this.svc.extractBriefFile(id, {
      name: body?.name,
      mime: body?.mime,
      buffer,
      hint: body?.hint,
    });
  }

  @Delete('attachments/:id')
  @ApiOperation({ summary: '删除附件（同时删盘上文件）' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}