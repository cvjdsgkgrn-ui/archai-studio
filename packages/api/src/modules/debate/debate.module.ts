import { Module } from '@nestjs/common';
import { DebateController } from './debate.controller.js';
import { debateAiPortProvider, debateServiceProvider } from './debate.providers.js';
import { ChainModule } from '../chain/chain.module.js';
import { AiModule } from '../ai/ai.module.js';

@Module({
  imports: [ChainModule, AiModule],
  controllers: [DebateController],
  providers: [debateAiPortProvider, debateServiceProvider],
  exports: [debateServiceProvider],
})
export class DebateModule {}
