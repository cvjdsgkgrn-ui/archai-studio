import type { Provider } from '@nestjs/common';
import { AiService } from './ai.service.js';
import { AI_SVC, AI_TRANSPORT } from './ai.tokens.js';
import { SETTINGS_SVC } from '../settings/settings.tokens.js';
import type { SettingsService } from '../settings/settings.service.js';
import type { ChatTransport } from './ai.service.js';

export const aiServiceProvider: Provider = {
  provide: AI_SVC,
  // transport 是可选的：不注入时用 offlineTransport，
  // 一旦有人误调真实请求会在最外层抛 503，不会静默发出网络包。
  useFactory: (settings: SettingsService, transport?: ChatTransport) =>
    new AiService(settings, transport),
  inject: [SETTINGS_SVC, { token: AI_TRANSPORT, optional: true }],
};
