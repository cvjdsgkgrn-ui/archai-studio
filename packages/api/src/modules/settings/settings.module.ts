import { Module } from '@nestjs/common';
import { SettingsController } from './settings.controller.js';
import { settingsServiceProvider } from './settings.providers.js';

@Module({
  controllers: [SettingsController],
  providers: [settingsServiceProvider],
  exports: [settingsServiceProvider],
})
export class SettingsModule {}
