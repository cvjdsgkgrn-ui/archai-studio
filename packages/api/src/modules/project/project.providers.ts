// 仓储的 Nest 工厂：从 DB_HANDLE 拿 drizzle 实例，构造仓储实例。
import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { ProjectRepository } from './project.repository.js';
import { PROJECT_REPO, DB_HANDLE } from './project.tokens.js';

export const projectRepositoryProvider: Provider = {
  provide: PROJECT_REPO,
  useFactory: (db: BetterSQLite3Database<typeof schema>) => new ProjectRepository(db),
  inject: [DB_HANDLE],
};
