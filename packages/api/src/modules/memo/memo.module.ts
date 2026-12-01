import { Module } from '@nestjs/common';
import { MemoController } from './memo.controller.js';
import { memoServiceProvider } from './memo.providers.js';

@Module({
  controllers: [MemoController],
  providers: [memoServiceProvider],
  exports: [memoServiceProvider],
})
export class MemoModule {}
