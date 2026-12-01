import { Module } from '@nestjs/common';
import { aiServiceProvider } from './ai.providers.js';
import { SettingsModule } from '../settings/settings.module.js';

@Module({
  imports: [SettingsModule],
  providers: [aiServiceProvider],
  exports: [aiServiceProvider],
})
export class AiModule {}
