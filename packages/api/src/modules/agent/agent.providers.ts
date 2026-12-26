import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { AgentToolExecutor } from './agent-tool.executor.js';
import { AgentRunner } from './agent.runner.js';
import { AgentRepository } from './agent.repository.js';
import { AGENT_EXECUTOR, AGENT_REPO, AGENT_RUNNER } from './agent.tokens.js';
import { AI_SVC } from '../ai/ai.tokens.js';
import type { AiService } from '../ai/ai.service.js';
import { DB_HANDLE, PROJECT_REPO } from '../project/project.tokens.js';
import { ZONING_SVC } from '../zoning/zoning.tokens.js';
import { MASSING_SVC } from '../massing/massing.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import { SITE_SVC } from '../site/site.tokens.js';
import { CASE_SVC } from '../case/case.tokens.js';
import { DEBATE_SVC } from '../debate/debate.tokens.js';
import { MEMO_SVC } from '../memo/memo.tokens.js';
import { ATTACHMENT_SVC } from '../attachment/attachment.tokens.js';
import { STYLE_SVC } from '../style/style.tokens.js';
import { ASSET_SVC } from '../asset/asset.tokens.js';
import type { ProjectRepository } from '../project/project.repository.js';
import type { ZoningService } from '../zoning/zoning.service.js';
import type { MassingService } from '../massing/massing.service.js';
import type { ChainService } from '../project/chain.service.js';
import type { SiteService } from '../site/site.service.js';
import type { CaseService } from '../case/case.service.js';
import type { DebateService } from '../debate/debate.service.js';
import type { MemoService } from '../memo/memo.service.js';
import type { AttachmentService } from '../attachment/attachment.service.js';
import type { StyleService } from '../style/style.service.js';
import type { AssetService } from '../asset/asset.service.js';

export const agentRepoProvider: Provider = {
  provide: AGENT_REPO,
  useFactory: (db: BetterSQLite3Database<typeof schema>) => new AgentRepository(db),
  inject: [DB_HANDLE],
};

export const agentExecutorProvider: Provider = {
  provide: AGENT_EXECUTOR,
  useFactory: (
    projects: ProjectRepository,
    zoning: ZoningService,
    massing: MassingService,
    chain: ChainService,
    sites: SiteService,
    cases: CaseService,
    debates: DebateService,
    memos: MemoService,
    styles: StyleService,
    assets: AssetService,
    db: BetterSQLite3Database<typeof schema>,
  ) =>
    new AgentToolExecutor(projects, zoning, massing, chain, {
      sites,
      cases,
      debates,
      memos,
      styles,
      assets,
      db,
    }),
  inject: [
    PROJECT_REPO,
    ZONING_SVC,
    MASSING_SVC,
    CHAIN_SVC,
    SITE_SVC,
    CASE_SVC,
    DEBATE_SVC,
    MEMO_SVC,
    STYLE_SVC,
    ASSET_SVC,
    DB_HANDLE,
  ],
};

export const agentRunnerProvider: Provider = {
  provide: AGENT_RUNNER,
  useFactory: (
    ai: AiService,
    executor: AgentToolExecutor,
    repo: AgentRepository,
    attachments: AttachmentService,
  ) => new AgentRunner(ai, executor, repo, attachments),
  inject: [AI_SVC, AGENT_EXECUTOR, AGENT_REPO, ATTACHMENT_SVC],
};
