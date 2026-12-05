// 回校 API：把一组判据逐条过容差尺子，返回逐行结论与汇总。
// 判定口径不在这里另立一套：完全复用 @archai/core 的 backcheckRows，
// 本控制器只做「入参非空」校验与响应包装（形状见 ./backcheck.types.ts）。
import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { backcheckRows } from '@archai/core';
import { badRequest } from '../../common/http-error.js';
import type { BackcheckRequest, BackcheckResponse } from './backcheck.types.js';

@ApiTags('backcheck')
@Controller()
export class BackcheckController {
  @Post('backcheck')
  @ApiOperation({ summary: '回校：一组判据逐条判定并汇总' })
  run(@Body() body: BackcheckRequest): BackcheckResponse {
    if (!body || !Array.isArray(body.criteria) || body.criteria.length === 0) {
      throw badRequest('criteria 不能为空');
    }

    const rows = backcheckRows({ criteria: body.criteria });
    const failCount = rows.filter((row) => row.verdict === 'fail').length;
    // core 暂无 warn 档（verdict 只有 ok | fail），warnCount 是占位计数，现阶段恒为 0。
    const warnCount = 0;

    return { rows, summary: { pass: failCount === 0, failCount, warnCount } };
  }
}
