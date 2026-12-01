import { Module } from '@nestjs/common';
import { StyleController } from './style.controller.js';
import { styleServiceProvider } from './style.providers.js';
import { ChainModule } from '../chain/chain.module.js';

@Module({
  imports: [ChainModule],
  controllers: [StyleController],
  providers: [styleServiceProvider],
  exports: [styleServiceProvider],
})
export class StyleModule {}
