import { Module } from '@nestjs/common';
import { SiteController } from './site.controller.js';
import {
  siteAssetServiceProvider,
  siteImportServiceProvider,
  siteMapProxyServiceProvider,
  siteMigrationServiceProvider,
  siteServiceProvider,
} from './site.providers.js';
import { ChainModule } from '../chain/chain.module.js';
import { AttachmentModule } from '../attachment/attachment.module.js';
import { SettingsModule } from '../settings/settings.module.js';

@Module({
  imports: [ChainModule, AttachmentModule, SettingsModule],
  controllers: [SiteController],
  providers: [
    siteServiceProvider,
    siteAssetServiceProvider,
    siteImportServiceProvider,
    siteMigrationServiceProvider,
    siteMapProxyServiceProvider,
  ],
  exports: [
    siteServiceProvider,
    siteAssetServiceProvider,
    siteImportServiceProvider,
    siteMigrationServiceProvider,
    siteMapProxyServiceProvider,
  ],
})
export class SiteModule {}
