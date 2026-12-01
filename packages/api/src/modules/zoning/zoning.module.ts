import { Module } from '@nestjs/common';
import { ZoningController } from './zoning.controller.js';
import { zoningServiceProvider } from './zoning.providers.js';
import { ChainModule } from '../chain/chain.module.js';

@Module({
  imports: [ChainModule],
  controllers: [ZoningController],
  providers: [zoningServiceProvider],
  exports: [zoningServiceProvider],
})
export class ZoningModule {}
