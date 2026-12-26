import { Module } from '@nestjs/common';
import { AttachmentController } from './attachment.controller.js';
import { attachmentServiceProvider } from './attachment.providers.js';
import { ChainModule } from '../chain/chain.module.js';
import { AiModule } from '../ai/ai.module.js';

@Module({
  imports: [ChainModule, AiModule],
  controllers: [AttachmentController],
  providers: [attachmentServiceProvider],
  exports: [attachmentServiceProvider],
})
export class AttachmentModule {}
