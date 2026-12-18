import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import type { SettingsService } from '../settings/settings.service.js';
import { SETTINGS_SVC } from '../settings/settings.tokens.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AUTH_SVC } from './auth.tokens.js';

@Module({
  imports: [SettingsModule],
  controllers: [AuthController],
  providers: [
    {
      provide: AUTH_SVC,
      useFactory: (settings: SettingsService) => new AuthService(settings),
      inject: [SETTINGS_SVC],
    },
  ],
  exports: [AUTH_SVC],
})
export class AuthModule {}
