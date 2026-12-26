import { Module } from '@nestjs/common';
import { aiServiceProvider, imageGenServiceProvider } from './ai.providers.js';
import { ImageGenController } from './image-gen.controller.js';
import { SettingsModule } from '../settings/settings.module.js';

@Module({
  imports: [SettingsModule],
  controllers: [ImageGenController],
  providers: [aiServiceProvider, imageGenServiceProvider],
  exports: [aiServiceProvider, imageGenServiceProvider],
})
export class AiModule {}
