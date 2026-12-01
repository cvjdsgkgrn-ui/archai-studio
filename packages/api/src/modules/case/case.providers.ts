import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { CaseService } from './case.service.js';
import { CASE_SVC, CASE_AI_PORT, CASE_CRAWLER_PORT } from './case.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { CHAIN_SVC } from '../chain/chain.tokens.js';
import { IMAGE_SVC } from '../image/image.tokens.js';
import type { ChainService } from '../project/chain.service.js';
import type { CaseAiPort, CaseCrawlerPort, ImagePort } from './case.ports.js';
import { HttpCrawler } from './crawler.port.js';

export const caseServiceProvider: Provider = {
  provide: CASE_SVC,
  // 三个依赖里只有 chain 与 images 是必需的；AI 与抓取端口缺失时
  // 服务明确报未接 / 走关键词路径，而不是崩溃或假装成功。
  useFactory: (
    db: BetterSQLite3Database<typeof schema>,
    chain: ChainService,
    images: ImagePort,
    ai?: CaseAiPort,
    crawler?: CaseCrawlerPort,
  ) => new CaseService(db, chain, ai, crawler, images),
  inject: [
    DB_HANDLE,
    CHAIN_SVC,
    IMAGE_SVC,
    { token: CASE_AI_PORT, optional: true },
    { token: CASE_CRAWLER_PORT, optional: true },
  ],
};
/** 网页抓取的实现：走 SSRF 守卫。没有它的话 case/fetch 会一直 503。 */
export const crawlerProvider: Provider = {
  provide: CASE_CRAWLER_PORT,
  useClass: HttpCrawler,
};