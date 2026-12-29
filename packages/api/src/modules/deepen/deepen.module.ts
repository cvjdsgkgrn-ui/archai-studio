import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { DeepenController } from './deepen.controller.js';

@Module({
  imports: [SettingsModule],
  controllers: [DeepenController],
})
export class DeepenModule {}
