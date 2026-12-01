import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { StyleService } from './style.service.js';
import { STYLE_SVC } from './style.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import type { ChainService } from '../project/chain.service.js';

export const styleServiceProvider: Provider = {
  provide: STYLE_SVC,
  useFactory: (db: BetterSQLite3Database<typeof schema>, chain: ChainService) =>
    new StyleService(db, chain),
  inject: [DB_HANDLE, CHAIN_SVC],
};
