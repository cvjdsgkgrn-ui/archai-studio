import { Module } from '@nestjs/common';
import { MassingController } from './massing.controller.js';
import { massingServiceProvider } from './massing.providers.js';
import { ZoningModule } from '../zoning/zoning.module.js';
import { ChainModule } from '../chain/chain.module.js';

@Module({
  imports: [ZoningModule, ChainModule],
  controllers: [MassingController],
  providers: [massingServiceProvider],
  exports: [massingServiceProvider],
})
export class MassingModule {}
