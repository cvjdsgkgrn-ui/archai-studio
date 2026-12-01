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
import type { AssetService } from './asset.service.js';
import { ASSET_SVC } from './asset.tokens.js';

@ApiTags('assets')
@Controller()
export class AssetController {
  constructor(@Inject(ASSET_SVC) private readonly svc: AssetService) {}

  @Get('projects/:id/assets')
  @ApiOperation({ summary: '项目素材列表' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/assets')
  @ApiOperation({ summary: '登记素材' })
  create(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.create(id, {
      name: body.name,
      kind: typeof body.kind === 'string' ? body.kind : undefined,
      path: typeof body.path === 'string' ? body.path : undefined,
      url: typeof body.url === 'string' ? body.url : undefined,
      note: typeof body.note === 'string' ? body.note : undefined,
      tags: body.tags,
    });
  }

  @Patch('assets/:id')
  @ApiOperation({ summary: '更新素材' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.update(id, body);
  }

  @Delete('assets/:id')
  @ApiOperation({ summary: '删除素材' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}
