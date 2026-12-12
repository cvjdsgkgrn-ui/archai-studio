// 深化 API 的占位接线：路由与形状先定死，真正的深化指令生成还没接上。
// 契约本身在 @archai/core 的 DeepenInstructionSchema（version 固定 archai-deepen/1），
// 本控制器当前只回「尚未接线」的静态响应，不读也不校验 schema，避免两边提前漂移。
import { Controller, Get, Header, Param, ParseIntPipe } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

@ApiTags('deepen')
@Controller()
export class DeepenController {
  @Get('projects/:id/deepen')
  @ApiOperation({ summary: '深化：按项目取深化指令（尚未接线）' })
  read(@Param('id', ParseIntPipe) id: number): {
    ok: true;
    projectId: number;
    note: string;
  } {
    return { ok: true, projectId: id, note: '尚未接线' };
  }

  @Get('projects/:id/deepen/markdown')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @ApiOperation({ summary: '深化：按项目取深化作业单 Markdown（尚未生成）' })
  markdown(@Param('id', ParseIntPipe) id: number): string {
    return 'deepen 作业单尚未生成';
  }
}
