// 运行配置集中在这里，避免各模块各自读环境变量。
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..');

function intEnv(name, fallback) {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const config = {
  root: ROOT,
  clientDir: path.join(ROOT, 'client'),
  dataDir: process.env.ARCHAI_DATA_DIR || path.join(ROOT, 'server', 'data'),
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

export const paths = {
  get db() { return config.dbFile || path.join(config.dataDir, 'archai.sqlite'); },
  get settings() { return config.settingsFile || path.join(config.dataDir, 'settings.json'); },
  get secrets() { return path.join(config.dataDir, 'secrets.json'); },
  get uploads() { return path.join(config.dataDir, 'uploads'); },
  get cache() { return path.join(config.dataDir, 'cache'); },
  get backups() { return path.join(config.dataDir, 'backups'); },
};
