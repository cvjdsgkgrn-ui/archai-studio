import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module.js';
import { MemoController } from './memo.controller.js';
import { memoAiPortProvider, memoServiceProvider } from './memo.providers.js';

@Module({
  imports: [AiModule],
  controllers: [MemoController],
  providers: [memoAiPortProvider, memoServiceProvider],
  exports: [memoServiceProvider],
})
export class MemoModule {}
