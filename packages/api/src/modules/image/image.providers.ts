import type { Provider } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from '../../db/schema.js';
import { ImageService } from './image.service.js';
import { IMAGE_SVC, IMAGE_FETCHER_PORT } from './image.tokens.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { CONFIG, PATHS } from '../db/db.tokens.js';
import type { AppConfig, AppPaths } from '../../config.js';
import type { ImageFetcherPort } from './image.ports.js';
import { HttpImageFetcher } from './fetcher.port.js';

export const imageServiceProvider: Provider = {
  provide: IMAGE_SVC,
  useFactory: (
    db: BetterSQLite3Database<typeof schema>,
    config: AppConfig,
    paths: AppPaths,
    fetcher?: ImageFetcherPort,
  ) => new ImageService(db, config, paths, fetcher),
  inject: [DB_HANDLE, CONFIG, PATHS, { token: IMAGE_FETCHER_PORT, optional: true }],
};
/** 图片下载实现：同样走 SSRF 守卫，不然内网图片地址能被打。 */
export const imageFetcherProvider: Provider = {
  provide: IMAGE_FETCHER_PORT,
  useClass: HttpImageFetcher,
};