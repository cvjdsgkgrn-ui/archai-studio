// 整库备份：把数据目录打成一个 zip 给用户下载。
//
// 为什么需要：桌面版把数据放在系统的用户数据目录里，用户根本找不到
// （macOS ~/Library/Application Support，Windows %APPDATA%），界面上只写路径等于没说。
// 换电脑、重装系统、误删项目之前，得有一个能点一下就拿到的东西。
//
// 做快照而不是直接读文件：WAL 模式下最新数据可能还在 -wal 里，
// 直接复制主文件会丢最近的改动。VACUUM INTO 出来的是完整一致的单文件。
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db } from '../db.mjs';
import { config, paths } from '../config.mjs';
import { buildZip } from './package.mjs';
import { nowIso } from '../util.mjs';

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

// secrets.json 里有 API Key，默认不进备份：备份文件常被丢进网盘/群里，
// 把密钥带出去比丢一次设置更麻烦。需要带的话让用户自己复制。
function readText(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export function buildBackupZip(version = '') {
  const files = [];
  const notes = [];
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'archai-backup-'));
  try {
    // 1. 数据库快照
    let dbBytes = null;
    // dbBytes 存在 = 备份里有完整数据库；README 与 SHA 都依赖它
    const snapFile = path.join(tmp, 'archai.sqlite');
    try {
      db.exec(`VACUUM INTO '${snapFile.replace(/'/g, "''")}'`);
      dbBytes = readFileSync(snapFile);
      files.push({ name: 'archai.sqlite', data: dbBytes });
    } catch (err) {
      // 快照失败（磁盘满、库被锁）时不要在备份里塞一个看起来正常的残包：
      // 说清楚没导成、让人先去腾空间，比给他一个空壳更安全。
      throw new Error(`数据库快照失败：${err.message}。清理磁盘后重试，或手动复制数据目录 ${config.dataDir}`);
    }

    // 2. 附件按原始字节打包，目录结构保持不变
    let uploadCount = 0;
    try {
      for (const entry of readdirSync(paths.uploads, { withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const abs = path.join(paths.uploads, entry.name);
        files.push({ name: `uploads/${entry.name}`, data: readFileSync(abs) });
        uploadCount += 1;
      }
    } catch {
      // 没有 uploads 目录就是没有附件，不算错
    }

    // 3. 设置（不含密钥）
    const settings = readText(paths.settings);
    if (settings !== null) files.push({ name: 'settings.json', data: settings });
    if (readText(paths.secrets) !== null) {
      notes.push('secrets.json（AI Key）没有放进备份，需要时在新机器上重新填。');
    }

    const sha = dbBytes ? createHash('sha256').update(dbBytes).digest('hex') : '';
    const readme = [
      'ArchAI Studio 数据备份',
      '',
      `导出时间  ${nowIso()}`,
      `程序版本  ${version}`,
      `数据目录  ${config.dataDir}`,
      '',
      '里面是什么',
      '  archai.sqlite   全部项目、案例、分区、体块、备忘录（含未启用的 WAL 内容）',
      '  uploads/        上传的原始附件',
      '  settings.json   AI 接入与界面设置（不含 API Key）',
      '',
      '怎么恢复',
      '  1. 完全退出应用（不是关窗口）',
      '  2. 把 archai.sqlite 和 uploads/ 覆盖回数据目录',
      '     macOS    ~/Library/Application Support/ArchAI Studio/data',
      '     Windows  %APPDATA%\\ArchAI Studio\\data',
      '     源码运行  项目下的 server/data',
      '  3. 重新打开应用',
      '',
      dbBytes ? `数据库 SHA-256  ${sha}` : '数据库未包含在本次备份中。',
      notes.length ? '' : null,
      notes.length ? '说明' : null,
      ...notes.map((n) => `  - ${n}`),
      '',
    ].filter((line) => line !== null).join('\n');
    files.push({ name: 'README.txt', data: readme });

    return {
      zip: buildZip(files),
      name: `archai-backup-${stamp()}.zip`,
      files: files.length,
      uploads: uploadCount,
      notes,
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
