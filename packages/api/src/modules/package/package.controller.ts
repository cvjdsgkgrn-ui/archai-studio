import { Body, Controller, Get, Inject, Param, ParseIntPipe, Post, Query, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { FastifyReply } from 'fastify';
import { HttpError } from '../../common/http-error.js';
import { PACKAGE_SVC } from './package.tokens.js';
import type { PackageService } from './package.service.js';

/**
 * 备份与成果包：
 * 手工设置头而不是走 @Header 装饰器 —— 文件名里有中文，
 * 必须按 RFC 5987 用 filename* 编码，否则 Safari 会拿到乱码文件名。
 */
function attachment(reply: FastifyReply, name: string): void {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_');
  reply.header(
    'Content-Disposition',
    `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
  );
}

/** 与 deepen.controller 同口径解析柱网参数（?columnGrid=6,6 或 6）；非法或为空回落默认 8×8。 */
function parseColumnGrid(raw?: string): { x: number; y: number } | undefined {
  if (!raw) return undefined;
  const parts = raw
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (parts.length === 1) return { x: parts[0]!, y: parts[0]! };
  if (parts.length >= 2) return { x: parts[0]!, y: parts[1]! };
  return undefined;
}

@ApiTags('package')
@Controller()
export class PackageController {
  constructor(@Inject(PACKAGE_SVC) private readonly svc: PackageService) {}

  @Get('backup')
  @ApiOperation({ summary: '整库备份（zip，不含 API Key）' })
  backup(@Res() reply: FastifyReply): void {
    const result = this.svc.backup();
    attachment(reply, result.name);
    void reply
      .status(200)
      .header('Content-Type', 'application/zip')
      .header('Content-Length', String(result.zip.length))
      .header('X-Backup-Notes', encodeURIComponent(result.notes.join(' / ')))
      .send(Buffer.from(result.zip));
  }

  @Get('projects/:id/package')
  @ApiOperation({ summary: '项目成果包（zip，缺件在 README 里点名）' })
  packageProject(
    @Param('id', ParseIntPipe) id: number,
    @Res() reply: FastifyReply,
    @Query('columnGrid') columnGrid?: string,
  ): void {
    const result = this.svc.packageProject(id, parseColumnGrid(columnGrid));
    attachment(reply, result.name);
    void reply
      .status(200)
      .header('Content-Type', 'application/zip')
      .header('Content-Length', String(result.zip.length))
      // 缺件通过响应头告诉前端，前端据此提示「包里少了什么」
      .header('X-Package-Missing', encodeURIComponent(result.missing.join(' / ')))
      .header('X-Package-Files', encodeURIComponent(result.files.join(' / ')))
      .send(Buffer.from(result.zip));
  }

  @Post('backup/check')
  @ApiOperation({ summary: '校验备份 zip 能不能用（只校验，不写入）' })
  checkBackup(@Body() body: Record<string, unknown>) {
    if (typeof body?.dataBase64 !== 'string') throw new HttpError(400, 'dataBase64 必须是字符串');
    return this.svc.checkBackup(body.dataBase64);
  }

  @Post('backup/restore')
  @ApiOperation({ summary: '从备份 zip 安全还原（先自动备份当前库，再事务替换）' })
  restoreBackup(@Body() body: Record<string, unknown>) {
    if (typeof body?.dataBase64 !== 'string') throw new HttpError(400, 'dataBase64 必须是字符串');
    return this.svc.restoreBackup(body.dataBase64);
  }
}
