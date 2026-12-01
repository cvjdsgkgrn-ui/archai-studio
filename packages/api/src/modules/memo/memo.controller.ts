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
import type { MemoService } from './memo.service.js';
import { MEMO_SVC } from './memo.tokens.js';

@ApiTags('memoranda')
@Controller()
export class MemoController {
  constructor(@Inject(MEMO_SVC) private readonly svc: MemoService) {}

  @Get('projects/:id/memoranda')
  @ApiOperation({ summary: '项目备忘列表（按时间正序）' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/memoranda')
  @ApiOperation({ summary: '记一条备忘' })
  add(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.add(id, {
      content: body.content,
      role: typeof body.role === 'string' ? body.role : undefined,
      pinned: body.pinned as number | boolean | undefined,
    });
  }

  @Post('projects/:id/memoranda/ask')
  @ApiOperation({ summary: '提问（P5 才有 AI 实现，当前 503）' })
  ask(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.ask(id, { content: body.content });
  }

  @Patch('memoranda/:id')
  @ApiOperation({ summary: '改备忘内容或置顶' })
  update(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.update(id, body);
  }

  @Delete('memoranda/:id')
  @ApiOperation({ summary: '删除备忘' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}
