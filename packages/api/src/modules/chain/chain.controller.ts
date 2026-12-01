// 思维链 API：legacy 路径 /projects/:id/chain 与 /chain/:id。
import { Body, Controller, Delete, Get, Inject, Param, ParseIntPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ChainService } from '../project/chain.service.js';
import { CHAIN_SVC } from './chain.tokens.js';

@ApiTags('chain')
@Controller()
export class ChainController {
  constructor(@Inject(CHAIN_SVC) private readonly svc: ChainService) {}

  @Get('projects/:id/chain')
  @ApiOperation({ summary: '项目的思维链（按 seq 升序）' })
  list(@Param('id', ParseIntPipe) id: number) {
    return this.svc.list(id);
  }

  @Post('projects/:id/chain')
  @ApiOperation({ summary: '追加一条记录' })
  append(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>) {
    return this.svc.append(id, {
      kind: typeof body.kind === 'string' ? body.kind : 'note',
      title: typeof body.title === 'string' ? body.title : '',
      body: typeof body.body === 'string' ? body.body : '',
      refType: typeof body.ref_type === 'string' ? body.ref_type : '',
      refId: typeof body.ref_id === 'number' ? body.ref_id : null,
    });
  }

  @Delete('chain/:id')
  @ApiOperation({ summary: '删除一条记录' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.svc.remove(id);
  }
}