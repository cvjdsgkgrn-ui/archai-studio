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
import { safeFetch } from '../../common/net-guard.js';
import type { CaseDiscoveryCandidate, DiscoverySourceId } from './case-discovery.js';
import type { CaseService } from './case.service.js';
import { CASE_SVC } from './case.tokens.js';

@ApiTags('cases')
@Controller()
export class CaseController {
  constructor(@Inject(CASE_SVC) private readonly svc: CaseService) {}

  @Get('projects/:id/cases')
  @ApiOperation({ summary: '项目案例列表（含图片数与封面图 ID）' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/cases')
  @ApiOperation({ summary: '手动录入案例（默认自动分类，支持封面图与结构化档案）' })
  async create(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.create(id, {
      title: body.title,
      url: body.url,
      source: body.source,
      content: body.content,
      note: body.note,
      tags: body.tags,
      external_meta: body.external_meta,
      category_shape: body.category_shape,
      category_function: body.category_function,
      coverUrl: body.coverUrl,
      classify: body.classify !== false,
    });
  }

  @Post('projects/:id/cases/fetch')
  @ApiOperation({ summary: '按 URL 抓取案例（crawler 端口未接入时 503）' })
  async fetch(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.createFromUrl(id, String(body.url ?? ''));
  }

  @Post('projects/:id/cases/discover')
  @ApiOperation({ summary: '多源案例爬虫与智能初筛（仅返回候选池，不污染正式库）' })
  async discover(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      keywordsZh?: string[];
      keywordsEn?: string[];
      stylePrompt?: string;
      sources?: DiscoverySourceId[];
      customUrls?: string[];
    } = {},
  ) {
    return this.svc.discover(id, body);
  }

  @Post('projects/:id/cases/adopt')
  @ApiOperation({ summary: '批量采纳候选池案例进入项目正式案例库（自动去重）' })
  async adopt(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { candidates?: Partial<CaseDiscoveryCandidate>[] } = {},
  ) {
    return this.svc.adopt(id, body.candidates ?? []);
  }

  @Get('cases/image-proxy')
  @ApiOperation({ summary: '候选案例封面图受控代理（SSRF 防护 + 绕过防盗链预览）' })
  async imageProxy(
    @Query('url') rawUrl: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const target = String(rawUrl ?? '').trim();
    if (!target || !/^https?:\/\//i.test(target)) {
      reply.status(400).send({ error: '缺少合法图片 URL', code: 'bad_request' });
      return;
    }
    try {
      const res = await safeFetch(target, {
        timeoutMs: 8_000,
        maxBytes: 5 * 1024 * 1024,
        accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
      });
      const contentType = String(res.headers.get('content-type') ?? '').split(';')[0]!.toLowerCase();
      if (!res.ok || !contentType.startsWith('image/')) {
        reply.status(404).send({ error: '无法获取远程图片', code: 'not_found' });
        return;
      }
      reply
        .status(200)
        .header('Content-Type', contentType)
        .header('Content-Length', String(res.buffer.length))
        .header('X-Content-Type-Options', 'nosniff')
        .header('Cache-Control', 'private, max-age=3600')
        .send(res.buffer);
    } catch {
      reply.status(502).send({ error: '图片代理拉取失败', code: 'bad_gateway' });
    }
  }

  @Get('cases/:id')
  @ApiOperation({ summary: '案例详情' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.svc.get(id);
  }

  @Patch('cases/:id')
  @ApiOperation({ summary: '更新案例（换链接会同步来源域名，支持结构化档案合并）' })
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
