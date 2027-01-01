import { Body, Controller, Get, Inject, Post, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../../common/admin-guard.js';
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
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '更新设置（需管理员鉴权；白名单字段，apiKey 单独走 secrets）' })
  update(@Body() body: Record<string, unknown>) {
    return this.svc.update(body);
  }

  @Post('models')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '根据输入的 Base URL 与 API Key 自动扫描可用模型列表' })
  scanModels(@Body() body: Record<string, unknown>) {
    return this.svc.scanModels(body);
  }

  @Post('worker/test')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '探测 Windows 建模 Worker 连通性与 SketchUp 运行状态' })
  testWorker(@Body() body: Record<string, unknown>) {
    return this.svc.testWorker(body);
  }
}
