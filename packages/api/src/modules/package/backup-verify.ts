// 备份包可用性预检：纯函数，只读字节，不落盘。
import { createHash } from 'node:crypto';
import { readZip } from '@archai/core';

export interface BackupCheck {
  ok: boolean;
  problems: string[];
  counts: { uploads: number; siteAssets: number };
  sqliteBytes: number;
  sha256: string;
}

/** 先验一遍备份 zip 能不能用：结构、数据库、校验和、清单是否对得上。 */
export function checkBackupZip(bytes: Uint8Array): BackupCheck {
  const problems: string[] = [];
  const counts = { uploads: 0, siteAssets: 0 };
  let sqliteBytes = 0;
  let sha256 = '';

  let entries: ReturnType<typeof readZip>;
  try {
    entries = readZip(bytes);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      problems: ['不是有效的 zip：' + message],
      counts: { uploads: 0, siteAssets: 0 },
      sqliteBytes: 0,
      sha256: '',
    };
  }

  for (const entry of entries) {
    if (entry.name.startsWith('uploads/')) counts.uploads += 1;
    else if (entry.name.startsWith('site-assets/')) counts.siteAssets += 1;
  }

  const sqlite = entries.find((entry) => entry.name === 'archai.sqlite');
  if (!sqlite) {
    problems.push('缺少 archai.sqlite');
  } else {
    sqliteBytes = sqlite.data.length;
    sha256 = createHash('sha256').update(sqlite.data).digest('hex');

    const readme = entries.find((entry) => entry.name === 'README.md');
    const text = readme ? Buffer.from(readme.data).toString('utf8') : '';
    const expected = /数据库 SHA256：([0-9a-f]{64})/.exec(text)?.[1];
    if (!expected) {
      problems.push('README.md 里没有数据库 SHA256');
    } else if (expected !== sha256) {
      problems.push(`数据库 SHA256 对不上：期望 ${expected}，实际 ${sha256}`);
    }
  }

  return { ok: problems.length === 0, problems, counts, sqliteBytes, sha256 };
}