import { Body, Controller, Get, Inject, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '../../common/admin-guard.js';
import { UPDATE_SVC } from './update.tokens.js';
import type { UpdateService } from './update.service.js';

@ApiTags('update')
@Controller('update')
export class UpdateController {
  constructor(@Inject(UPDATE_SVC) private readonly svc: UpdateService) {}

  @Get('check')
  @ApiOperation({ summary: '检查有没有新版本及可用热更新包（只检查，不自动安装）' })
  check() {
    return this.svc.check();
  }

  @Get('status')
  @ApiOperation({ summary: '查看当前桌面壳版本与热更新状态' })
  status() {
    return this.svc.status();
  }

  @Post('apply-hot')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '下载、校验 SHA-256 并应用免重装热更新包' })
  applyHot(@Body() body: Record<string, unknown>) {
    return this.svc.applyHotUpdate(body ?? {});
  }

  @Post('restart')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '触发桌面端无感重启以生效已安装的热更新包' })
  restart() {
    return this.svc.restartForHotUpdate();
  }

  @Post('rollback')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: '清除热更指针，下次重启回滚到安装包内置版本' })
  rollback() {
    return this.svc.rollbackHotUpdate();
  }
}
