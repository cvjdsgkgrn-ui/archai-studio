import { Module } from '@nestjs/common';
import { ChainController } from './chain.controller.js';
import { chainServiceProvider } from './chain.providers.js';

@Module({
  controllers: [ChainController],
  providers: [chainServiceProvider],
  exports: [chainServiceProvider],
})
export class ChainModule {}
