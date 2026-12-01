// 运行配置集中在这里，避免各模块各自读环境变量。
//
// 与 legacy server/src/config.mjs 的差别只有一处：ROOT 不再靠 import.meta.url 反推，
// 而是由调用方（main.ts 或测试）显式给 —— 打包成单文件后 import.meta.url
// 指向的是 bundle 位置，反推会指到 dist/ 里去。
import path from 'node:path';

export interface AppConfig {
  root: string;
  clientDir: string;
  dataDir: string;
  dbFile: string;
  settingsFile: string;
  host: string;
  port: number;
  jsonLimit: number;
  uploadLimit: number;
  fetchTimeoutMs: number;
  fetchMaxBytes: number;
  imageMaxBytes: number;
}

function intEnv(name: string, fallback: number): number {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function createConfig(root = process.cwd()): AppConfig {
  return {
    root,
    clientDir: path.join(root, 'packages', 'web', 'dist'),
    // 数据目录：v2 起放在仓库根的 data/。
    // 原来是 server/data（legacy 的目录），legacy 退役后那个路径没有意义了；
    // 搬迁时逐项比对过内容，3 个真实项目都在。
    dataDir: process.env.ARCHAI_DATA_DIR || path.join(root, 'data'),
    dbFile: process.env.ARCHAI_DB || '',
    settingsFile: process.env.ARCHAI_SETTINGS || '',
    host: process.env.ARCHAI_HOST || '127.0.0.1',
    port: intEnv('ARCHAI_PORT', 4399),
    // 请求体上限：普通 JSON 与附件分开限制
    jsonLimit: intEnv('ARCHAI_JSON_LIMIT', 2 * 1024 * 1024),
    uploadLimit: intEnv('ARCHAI_UPLOAD_LIMIT', 30 * 1024 * 1024),
    fetchTimeoutMs: intEnv('ARCHAI_FETCH_TIMEOUT', 12000),
    fetchMaxBytes: intEnv('ARCHAI_FETCH_MAX_BYTES', 6 * 1024 * 1024),
    imageMaxBytes: intEnv('ARCHAI_IMAGE_MAX_BYTES', 12 * 1024 * 1024),
  };
}

export interface AppPaths {
  db: string;
  settings: string;
  secrets: string;
  uploads: string;
  cache: string;
  backups: string;
}

export function resolvePaths(config: AppConfig): AppPaths {
  return {
    db: config.dbFile || path.join(config.dataDir, 'archai.sqlite'),
    settings: config.settingsFile || path.join(config.dataDir, 'settings.json'),
    secrets: path.join(config.dataDir, 'secrets.json'),
    uploads: path.join(config.dataDir, 'uploads'),
    cache: path.join(config.dataDir, 'cache'),
    backups: path.join(config.dataDir, 'backups'),
  };
}