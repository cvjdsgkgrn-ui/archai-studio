import { Body, Controller, Get, Inject, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { SettingsService } from './settings.service.js';
import { SETTINGS_SVC } from './settings.tokens.js';

@ApiTags('settings')
@Controller('settings')
export class SettingsController {
  constructor(@Inject(SETTINGS_SVC) private readonly svc: SettingsService) {}

  @Get()
  @ApiOperation({ summary: '公开设置（不含任何密钥，只有 hasKey/hasToken）' })
  get() {
    return this.svc.publicView();
  }

  @Put()
  @ApiOperation({ summary: '更新设置（白名单字段；apiKey 单独走 secrets）' })
  update(@Body() body: Record<string, unknown>) {
    return this.svc.update(body);
  }
}
