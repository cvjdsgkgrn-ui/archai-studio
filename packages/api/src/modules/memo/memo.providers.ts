import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { MemoService } from './memo.service.js';
import { MEMO_SVC, MEMO_AI_PORT } from './memo.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';

export const memoServiceProvider: Provider = {
  provide: MEMO_SVC,
  // AI 端口用 @Optional 注入：P5 之前没有实现，服务会明确报 503 而不是崩溃。
  useFactory: (db: BetterSQLite3Database<typeof schema>, ai?: unknown) =>
    new MemoService(db, ai as never),
  inject: [{ token: DB_HANDLE, optional: false }, { token: MEMO_AI_PORT, optional: true }],
};
