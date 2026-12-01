import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { MassingService } from './massing.service.js';
import { MASSING_SVC } from './massing.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { ZONING_SVC } from '../zoning/zoning.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import type { ZoningService } from '../zoning/zoning.service.js';
import type { ChainService } from '../project/chain.service.js';

export const massingServiceProvider: Provider = {
  provide: MASSING_SVC,
  useFactory: (
    db: BetterSQLite3Database<typeof schema>,
    zoning: ZoningService,
    chain: ChainService,
  ) => new MassingService(db, zoning, chain),
  inject: [DB_HANDLE, ZONING_SVC, CHAIN_SVC],
};