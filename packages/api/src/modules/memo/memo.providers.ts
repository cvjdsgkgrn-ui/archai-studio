import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import type { AiService } from '../ai/ai.service.js';
import { MemoService, type MemoAiPort } from './memo.service.js';
import { MEMO_SVC, MEMO_AI_PORT } from './memo.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';

export const memoAiPortProvider: Provider = {
  provide: MEMO_AI_PORT,
  useFactory: (ai: AiService): MemoAiPort => ({
    isOffline: () => ai.isOffline(),
    generate: async ({ system, prompt }) => {
      const text = await ai.generate({ system, prompt, task: 'memo' });
      return text ?? '（AI 未返回内容）';
    },
  }),
  inject: [AI_SVC],
};

export const memoServiceProvider: Provider = {
  provide: MEMO_SVC,
  useFactory: (db: BetterSQLite3Database<typeof schema>, ai?: MemoAiPort) =>
    new MemoService(db, ai),
  inject: [{ token: DB_HANDLE, optional: false }, { token: MEMO_AI_PORT, optional: true }],
};
