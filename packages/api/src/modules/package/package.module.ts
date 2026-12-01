import { Module } from '@nestjs/common';
import { PackageController } from './package.controller.js';
import { packageServiceProvider } from './package.providers.js';
import { ZoningModule } from '../zoning/zoning.module.js';
import { MassingModule } from '../massing/massing.module.js';
import { StyleModule } from '../style/style.module.js';
import { ChainModule } from '../chain/chain.module.js';

@Module({
  imports: [ZoningModule, MassingModule, StyleModule, ChainModule],
  controllers: [PackageController],
  providers: [packageServiceProvider],
  exports: [packageServiceProvider],
})
export class PackageModule {}
