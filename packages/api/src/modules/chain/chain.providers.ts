import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { ChainService } from '../project/chain.service.js';
import { CHAIN_SVC } from './chain.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';

export const chainServiceProvider: Provider = {
  provide: CHAIN_SVC,
  useFactory: (db: BetterSQLite3Database<typeof schema>) => new ChainService(db),
  inject: [DB_HANDLE],
};
