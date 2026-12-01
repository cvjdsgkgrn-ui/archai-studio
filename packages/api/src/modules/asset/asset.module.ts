import { Module } from '@nestjs/common';
import { AssetController } from './asset.controller.js';
import { assetServiceProvider } from './asset.providers.js';
import { ChainModule } from '../chain/chain.module.js';

@Module({
  imports: [ChainModule],
  controllers: [AssetController],
  providers: [assetServiceProvider],
  exports: [assetServiceProvider],
})
export class AssetModule {}
