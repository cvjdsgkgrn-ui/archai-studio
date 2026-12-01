import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { UPDATE_SVC } from './update.tokens.js';
import type { UpdateService } from './update.service.js';

@ApiTags('update')
@Controller('update')
export class UpdateController {
  constructor(@Inject(UPDATE_SVC) private readonly svc: UpdateService) {}

  @Get('check')
  @ApiOperation({ summary: '检查有没有新版本（只检查，不自动安装）' })
  check() {
    return this.svc.check();
  }
}
