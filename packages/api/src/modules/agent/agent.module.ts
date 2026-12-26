import { Module } from '@nestjs/common';
import { AgentController } from './agent.controller.js';
import { agentExecutorProvider, agentRepoProvider, agentRunnerProvider } from './agent.providers.js';
import { AiModule } from '../ai/ai.module.js';
import { ProjectModule } from '../project/project.module.js';
import { ZoningModule } from '../zoning/zoning.module.js';
import { MassingModule } from '../massing/massing.module.js';
import { ChainModule } from '../chain/chain.module.js';
import { SiteModule } from '../site/site.module.js';
import { CaseModule } from '../case/case.module.js';
import { DebateModule } from '../debate/debate.module.js';
import { MemoModule } from '../memo/memo.module.js';
import { AttachmentModule } from '../attachment/attachment.module.js';
import { StyleModule } from '../style/style.module.js';
import { AssetModule } from '../asset/asset.module.js';

@Module({
  imports: [
    AiModule,
    ProjectModule,
    ZoningModule,
    MassingModule,
    ChainModule,
    SiteModule,
    CaseModule,
    DebateModule,
    MemoModule,
    AttachmentModule,
    StyleModule,
    AssetModule,
  ],
  controllers: [AgentController],
  providers: [agentRepoProvider, agentExecutorProvider, agentRunnerProvider],
  exports: [agentRepoProvider, agentExecutorProvider, agentRunnerProvider],
})
export class AgentModule {}
