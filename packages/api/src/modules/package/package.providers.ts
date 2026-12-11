import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { PackageService } from './package.service.js';
import { PACKAGE_SVC } from './package.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { CONFIG, PATHS, DB_OPEN_RESULT } from '../db/db.tokens.js';
import { ZONING_SVC } from '../zoning/zoning.tokens.js';
import { MASSING_SVC } from '../massing/massing.tokens.js';
import { STYLE_SVC } from '../style/style.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import type { AppConfig, AppPaths } from '../../config.js';
import type { ZoningService } from '../zoning/zoning.service.js';
import type { MassingService } from '../massing/massing.service.js';
import type { StyleService } from '../style/style.service.js';
import type { ChainService } from '../project/chain.service.js';
import type { OpenResult } from '../../db/open.js';
import { APP_VERSION } from '../../version.js';

export const packageServiceProvider: Provider = {
  provide: PACKAGE_SVC,
  useFactory: (
    db: BetterSQLite3Database<typeof schema>,
    config: AppConfig,
    paths: AppPaths,
    zoning: ZoningService,
    massing: MassingService,
    style: StyleService,
    chain: ChainService,
    opened: OpenResult,
  ) => new PackageService(db, config, paths, zoning, massing, style, chain, opened.raw, APP_VERSION),
  inject: [DB_HANDLE, CONFIG, PATHS, ZONING_SVC, MASSING_SVC, STYLE_SVC, CHAIN_SVC, DB_OPEN_RESULT],
};
