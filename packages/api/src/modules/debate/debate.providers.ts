import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { DebateService } from './debate.service.js';
import { DEBATE_SVC, DEBATE_AI_PORT } from './debate.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import type { ChainService } from '../project/chain.service.js';
import type { DebateAiPort } from './debate.ports.js';

export const debateServiceProvider: Provider = {
  provide: DEBATE_SVC,
  useFactory: (
    db: BetterSQLite3Database<typeof schema>,
    chain: ChainService,
    ai?: DebateAiPort,
  ) => new DebateService(db, chain, ai),
  inject: [DB_HANDLE, CHAIN_SVC, { token: DEBATE_AI_PORT, optional: true }],
};
