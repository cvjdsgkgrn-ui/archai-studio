import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { AttachmentService } from './attachment.service.js';
import { ATTACHMENT_SVC } from './attachment.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import { CONFIG, PATHS } from '../db/db.tokens.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import type { AppConfig, AppPaths } from '../../config.js';
import type { ChainService } from '../project/chain.service.js';
import type { AiService } from '../ai/ai.service.js';

export const attachmentServiceProvider: Provider = {
  provide: ATTACHMENT_SVC,
  useFactory: (
    db: BetterSQLite3Database<typeof schema>,
    config: AppConfig,
    paths: AppPaths,
    chain: ChainService,
    ai: AiService,
  ) => new AttachmentService(db, config, paths, chain, ai),
  inject: [DB_HANDLE, CONFIG, PATHS, CHAIN_SVC, AI_SVC],
};