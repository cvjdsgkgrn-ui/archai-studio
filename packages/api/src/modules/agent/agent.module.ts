import { Module } from '@nestjs/common';
import { AgentController } from './agent.controller.js';
import { agentExecutorProvider, agentRunnerProvider } from './agent.providers.js';
import { AiModule } from '../ai/ai.module.js';
import { ProjectModule } from '../project/project.module.js';
import { ZoningModule } from '../zoning/zoning.module.js';
import { MassingModule } from '../massing/massing.module.js';
import { ChainModule } from '../chain/chain.module.js';

@Module({
  imports: [AiModule, ProjectModule, ZoningModule, MassingModule, ChainModule],
  controllers: [AgentController],
  providers: [agentExecutorProvider, agentRunnerProvider],
  exports: [agentExecutorProvider, agentRunnerProvider],
})
export class AgentModule {}
