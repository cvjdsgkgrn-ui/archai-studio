// 数据库与配置模块：整个进程一份连接，用 useFactory 在建模块时打开并跑迁移。
import { Global, Module } from '@nestjs/common';
import { openDatabase, type OpenResult } from '../../db/open.js';
import { createConfig, resolvePaths, type AppConfig, type AppPaths } from '../../config.js';
import { DB_HANDLE } from '../project/project.tokens.js';
import { DB_OPEN_RESULT, CONFIG, PATHS } from './db.tokens.js';

@Global()
@Module({
  providers: [
    {
      provide: CONFIG,
      useFactory: (): AppConfig => createConfig(process.cwd()),
    },
    {
      provide: PATHS,
      useFactory: (config: AppConfig): AppPaths => resolvePaths(config),
      inject: [CONFIG],
    },
    {
      provide: DB_OPEN_RESULT,
      useFactory: (config: AppConfig): OpenResult =>
        openDatabase({ dataDir: config.dataDir, dbFile: config.dbFile || undefined }),
      inject: [CONFIG],
    },
    {
      provide: DB_HANDLE,
      useFactory: (opened: OpenResult) => opened.db,
      inject: [DB_OPEN_RESULT],
    },
  ],
  exports: [DB_HANDLE, DB_OPEN_RESULT, CONFIG, PATHS],
})
export class DbModule {}
