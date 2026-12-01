import type { Provider } from '@nestjs/common';
import { AgentToolExecutor } from './agent-tool.executor.js';
import { AgentRunner } from './agent.runner.js';
import { AGENT_EXECUTOR, AGENT_RUNNER } from './agent.tokens.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import type { AiService } from '../ai/ai.service.js';
import { PROJECT_REPO } from '../project/project.tokens.js';
import { ZONING_SVC } from '../zoning/zoning.tokens.js';
import { MASSING_SVC } from '../massing/massing.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import type { ProjectRepository } from '../project/project.repository.js';
import type { ZoningService } from '../zoning/zoning.service.js';
import type { MassingService } from '../massing/massing.service.js';
import type { ChainService } from '../project/chain.service.js';

export const agentExecutorProvider: Provider = {
  provide: AGENT_EXECUTOR,
  useFactory: (
    projects: ProjectRepository,
    zoning: ZoningService,
    massing: MassingService,
    chain: ChainService,
  ) => new AgentToolExecutor(projects, zoning, massing, chain),
  inject: [PROJECT_REPO, ZONING_SVC, MASSING_SVC, CHAIN_SVC],
};

export const agentRunnerProvider: Provider = {
  provide: AGENT_RUNNER,
  useFactory: (ai: AiService, executor: AgentToolExecutor) => new AgentRunner(ai, executor),
  inject: [AI_SVC, AGENT_EXECUTOR],
};
