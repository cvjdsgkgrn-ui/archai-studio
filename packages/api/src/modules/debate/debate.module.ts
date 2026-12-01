import { Module } from '@nestjs/common';
import { DebateController } from './debate.controller.js';
import { debateServiceProvider } from './debate.providers.js';
import { ChainModule } from '../chain/chain.module.js';

@Module({
  imports: [ChainModule],
  controllers: [DebateController],
  providers: [debateServiceProvider],
  exports: [debateServiceProvider],
})
export class DebateModule {}
