import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import type { AppConfig } from '../../config.js';
import type { AttachmentService } from '../attachment/attachment.service.js';
import { ATTACHMENT_SVC } from '../attachment/attachment.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import { CONFIG } from '../db/db.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import type { ChainService } from '../project/chain.service.js';
import type { SettingsService } from '../settings/settings.service.js';
import { SETTINGS_SVC } from '../settings/settings.tokens.js';
import { SiteAssetService } from './site-asset.service.js';
import { SiteImportService } from './site-import.service.js';
import { SiteMapProxyService } from './site-map-proxy.service.js';
import { SiteMigrationService } from './site-migration.service.js';
import { SiteService } from './site.service.js';
import {
  SITE_ASSET_SVC,
  SITE_IMPORT_SVC,
  SITE_MAP_PROXY_SVC,
  SITE_MIGRATION_SVC,
  SITE_SVC,
} from './site.tokens.js';

export const siteServiceProvider: Provider = {
  provide: SITE_SVC,
  useFactory: (
    db: BetterSQLite3Database<typeof schema>,
    chain: ChainService,
    assets: SiteAssetService,
  ) => new SiteService(db, chain, assets),
  inject: [DB_HANDLE, CHAIN_SVC, SITE_ASSET_SVC],
};

export const siteAssetServiceProvider: Provider = {
  provide: SITE_ASSET_SVC,
  useFactory: (db: BetterSQLite3Database<typeof schema>, config: AppConfig) =>
    new SiteAssetService(db, config),
  inject: [DB_HANDLE, CONFIG],
};

export const siteImportServiceProvider: Provider = {
  provide: SITE_IMPORT_SVC,
  useFactory: (sites: SiteService, attachments: AttachmentService, assets: SiteAssetService) =>
    new SiteImportService(sites, attachments, assets),
  inject: [SITE_SVC, ATTACHMENT_SVC, SITE_ASSET_SVC],
};

export const siteMigrationServiceProvider: Provider = {
  provide: SITE_MIGRATION_SVC,
  useFactory: (db: BetterSQLite3Database<typeof schema>, assets: SiteAssetService) =>
    new SiteMigrationService(db, assets),
  inject: [DB_HANDLE, SITE_ASSET_SVC],
};

export const siteMapProxyServiceProvider: Provider = {
  provide: SITE_MAP_PROXY_SVC,
  useFactory: (settings: SettingsService) => new SiteMapProxyService(globalThis.fetch, settings),
  inject: [SETTINGS_SVC],
};
