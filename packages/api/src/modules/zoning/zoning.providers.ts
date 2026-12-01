import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { ZoningService } from './zoning.service.js';
import { ZONING_SVC } from './zoning.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import type { ChainService } from '../project/chain.service.js';

export const zoningServiceProvider: Provider = {
  provide: ZONING_SVC,
  useFactory: (db: BetterSQLite3Database<typeof schema>, chain: ChainService) =>
    new ZoningService(db, chain),
  inject: [DB_HANDLE, CHAIN_SVC],
};
