// 项目 API：路径、状态码、错误文案与 legacy routes.mjs 逐条对齐。
//
// 只做参数解析与转发，业务规则全在 repository 里。
// 这样「换框架不改契约」这条才算真的成立。
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProjectRepository } from './project.repository.js';
import { Inject } from '@nestjs/common';
import { PROJECT_REPO } from './project.tokens.js';

@ApiTags('projects')
@Controller('projects')
export class ProjectController {
  constructor(@Inject(PROJECT_REPO) private readonly repo: ProjectRepository) {}

  @Get()
  @ApiOperation({ summary: '项目列表（默认不含归档）' })
  list(@Query('archived') archived?: string) {
    return this.repo.list({ includeArchived: archived === '1' || archived === 'true' });
  }

  @Post()
  @ApiOperation({ summary: '新建项目' })
  create(@Body() body: Record<string, unknown>) {
    return this.repo.create({
      name: body.name,
      brief: body.brief,
      site: body.site,
      siteData: body.site_data,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: '项目详情' })
  get(@Param('id', ParseIntPipe) id: number) {
    return this.repo.get(id);
  }

  @Patch(':id')
  @ApiOperation({ summary: '更新项目（只改给的字段）' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.repo.update(id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: '删除项目（级联清理子表）' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.repo.remove(id);
  }

  @Post(':id/duplicate')
  @ApiOperation({ summary: '克隆项目（保留任务书、场地、案例与分区方案）' })
  duplicate(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown> = {}) {
    return this.repo.duplicate(id, typeof body?.name === 'string' ? body.name : undefined);
  }

  @Get(':id/overview')
  @ApiOperation({ summary: '概览：计数 + 最新产物 + 阶段完成度 + 过期状态' })
  overview(@Param('id', ParseIntPipe) id: number) {
    const project = this.repo.get(id);
    const counts = this.repo.counts(id);
    const stale = this.repo.staleStages(id, counts);
    return {
      project,
      counts,
      latest: this.repo.latestArtifacts(id),
      stages: this.repo.stageDone(project, counts, stale),
      stale,
    };
  }
}
