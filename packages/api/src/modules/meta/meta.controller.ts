// 元信息：/health 与 /meta。
//
// /meta 是前端**所有**下拉框、标签、分组表的唯一来源。少返回一项，
// 对应界面的选项就整片空白，而且不会报错 —— 这类缺陷只能靠逐项断言拦住。
import { Controller, Get, Inject, Optional } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  ASSET_KINDS,
  CASE_FUNCTION_DIMS,
  CASE_SHAPE_DIMS,
  CHAIN_KINDS,
  GROUP_DEFS,
  STAGES,
  STYLE_DIMS,
  ZONE_KINDS,
  listComponentTypes,
} from '@archai/core';
import type { AppConfig } from '../../config.js';
import { CONFIG } from '../db/db.tokens.js';
import { DEBATE_DIMENSIONS } from '../debate/debate-dims.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import type { AiService } from '../ai/ai.service.js';


import { APP_VERSION } from '../../version.js';

const VERSION = APP_VERSION;

@ApiTags('meta')
@Controller()
export class MetaController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Optional() @Inject(AI_SVC) private readonly ai?: AiService,
  ) {}

  @Get('health')
  @ApiOperation({ summary: '健康检查：版本、运行时长、数据库与数据目录' })
  health() {
    const status = this.ai?.status();
    return {
      ok: true,
      version: VERSION,
      uptime: Math.round(process.uptime()),
      ai: status
        ? { provider: status.provider, offline: status.provider === 'mock' || !status.ready, model: status.model }
        : { provider: 'mock', offline: true },
      db: 'sqlite',
      // 数据实际落在哪：设置页要能显示真路径，而不是写死 server/data。
      dataDir: this.config.dataDir,
    };
  }

  @Get('meta')
  @ApiOperation({ summary: '全部维度表（前端下拉框的唯一来源）' })
  meta() {
    return {
      version: VERSION,
      stages: STAGES,
      styleDims: STYLE_DIMS.map((d) => ({ key: d.key, label: d.label })),
      shapeDims: CASE_SHAPE_DIMS.map((d) => d.label),
      functionDims: CASE_FUNCTION_DIMS.map((d) => d.label),
      zoneKinds: ZONE_KINDS.map((k) => ({ key: k.key, label: k.label })),
      componentTypes: listComponentTypes(),
      imageGroups: GROUP_DEFS.map((g) => ({ key: g.key, label: g.label })),
      chainKinds: CHAIN_KINDS.map((k) => ({ key: k.key, label: k.label })),
      assetKinds: ASSET_KINDS.map((k) => ({ key: k.key, label: k.label })),
      debateDimensions: DEBATE_DIMENSIONS,
    };
  }
}