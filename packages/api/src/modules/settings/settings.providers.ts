import type { Provider } from '@nestjs/common';
import { SettingsService } from './settings.service.js';
import { SETTINGS_SVC } from './settings.tokens.js';
import { CONFIG, PATHS } from '../db/db.tokens.js';
import type { AppConfig, AppPaths } from '../../config.js';

export const settingsServiceProvider: Provider = {
  provide: SETTINGS_SVC,
  useFactory: (config: AppConfig, paths: AppPaths) => new SettingsService(paths),
  inject: [CONFIG, PATHS],
};
