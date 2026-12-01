import { Module } from '@nestjs/common';
import { CaseController } from './case.controller.js';
import { caseServiceProvider, crawlerProvider } from './case.providers.js';
import { ChainModule } from '../chain/chain.module.js';
import { ImageModule } from '../image/image.module.js';

@Module({
  imports: [ChainModule, ImageModule],
  controllers: [CaseController],
  // crawlerProvider 放在 caseServiceProvider 之前：注入时它已经可解析。
  providers: [crawlerProvider, caseServiceProvider],
  exports: [caseServiceProvider],
})
export class CaseModule {}