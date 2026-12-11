// 版本号的唯一来源：仓库根的 package.json。
//
// 为什么运行时读文件、而不是编译期写常量：
// 之前四个地方各写一份 '2.0.0-dev'，发 1.3.1 的包时它们全都还是开发版字符串 ——
// 更新检查因此永远认为「已是最新」，用户永远收不到升级提示。
// 用户数据里的版本号必须是能改的一处，改了就跟着走。
//
// 为什么读 cwd 而不是 import.meta.url 反推：
// 打包后 API 是 Resources/ 下的单文件 bundle，根 package.json 由
// electron-builder 的 extraResources 搬到同一个 Resources/ 目录，
// cwd 也指向那里，两边一致。源码态 cwd 是仓库根，读到的还是同一个文件。
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** 读不到就用它：版本号不该成为服务起不来的原因。 */
const FALLBACK = '0.0.0-dev';

function readPackageVersion(root: string): string {
  try {
    const raw = readFileSync(path.join(root, 'package.json'), 'utf8');
    const { version } = JSON.parse(raw) as { version?: unknown };
    if (typeof version === 'string' && version.trim()) return version.trim();
  } catch {
    /* 走到这里说明 cwd 不对或 package.json 缺失，交给回落值 */
  }
  return FALLBACK;
}

export const APP_VERSION = readPackageVersion(process.cwd());
