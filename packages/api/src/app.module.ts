import { Module } from '@nestjs/common';
import { MetaModule } from './modules/meta/meta.module.js';
import { ProjectModule } from './modules/project/project.module.js';
import { SiteModule } from './modules/site/site.module.js';
import { DbModule } from './modules/db/db.module.js';
import { ZoningModule } from './modules/zoning/zoning.module.js';
import { ChainModule } from './modules/chain/chain.module.js';
import { MassingModule } from './modules/massing/massing.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { AssetModule } from './modules/asset/asset.module.js';
import { AttachmentModule } from './modules/attachment/attachment.module.js';
import { StyleModule } from './modules/style/style.module.js';
import { MemoModule } from './modules/memo/memo.module.js';
import { CaseModule } from './modules/case/case.module.js';
import { ImageModule } from './modules/image/image.module.js';
import { DebateModule } from './modules/debate/debate.module.js';
import { AiModule } from './modules/ai/ai.module.js';
import { AgentModule } from './modules/agent/agent.module.js';
import { PackageModule } from './modules/package/package.module.js';
import { UpdateModule } from './modules/update/update.module.js';
import { BackcheckModule } from './modules/backcheck/backcheck.module.js';
import { DeepenModule } from './modules/deepen/deepen.module.js';
import { AuthModule } from './modules/auth/auth.module.js';

@Module({
  imports: [
    DbModule,
    MetaModule,
    ProjectModule,
    SiteModule,
    ZoningModule,
    ChainModule,
    MassingModule,
    SettingsModule,
    AuthModule,
    AssetModule,
    AttachmentModule,
    StyleModule,
    MemoModule,
    CaseModule,
    ImageModule,
    DebateModule,
    AiModule,
    AgentModule,
    PackageModule,
    UpdateModule,
    BackcheckModule,
    DeepenModule,
  ],
})
export class AppModule {}
