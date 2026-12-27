import type { Provider } from '@nestjs/common';
import { AiService, type ChatTransport } from './ai.service.js';
import { AI_SVC, AI_TRANSPORT, IMAGE_GEN_FETCH, IMAGE_GEN_SVC } from './ai.tokens.js';
import { ImageGenService, type ImageGenFetch } from './image-gen.service.js';
import { SETTINGS_SVC } from '../settings/settings.tokens.js';
import type { SettingsService } from '../settings/settings.service.js';

/** 生产环境的真实 HTTP 传输层：走 Node 原生 fetch，仅在非 mock 模式下才会被 AiService 调用。 */
const fetchChatTransport: ChatTransport = {
  async post(url, init) {
    const res = await fetch(url, {
      method: 'POST',
      headers: init.headers,
      body: init.body,
      signal: init.signal,
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  },
};

export const aiServiceProvider: Provider = {
  provide: AI_SVC,
  // 单元测试直接 new AiService(settings) 时仍默认走 offlineTransport 防误发网络包；
  // 正式应用通过 Nest 容器装配时，若未注入自定义 AI_TRANSPORT，则使用真实 fetchChatTransport。
  useFactory: (settings: SettingsService, transport?: ChatTransport) =>
    new AiService(settings, transport ?? fetchChatTransport),
  inject: [SETTINGS_SVC, { token: AI_TRANSPORT, optional: true }],
};

export const imageGenServiceProvider: Provider = {
  provide: IMAGE_GEN_SVC,
  useFactory: (settings: SettingsService, fetchImpl?: ImageGenFetch) =>
    new ImageGenService(settings, fetchImpl ?? fetch),
  inject: [SETTINGS_SVC, { token: IMAGE_GEN_FETCH, optional: true }],
};
