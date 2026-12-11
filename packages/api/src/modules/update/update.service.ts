// 应用内更新检查。
//
// 一条边界：**只检查，不自动装**。下载与替换由用户点，装不装由人定。
// 检查源是 GitHub Release 与自建下载页，两个都试，哪个通算哪个 ——
// 国内访问 GitHub 不稳，自建站是主力。
//
// 隐私：只带一个版本号出去，不发任何项目或用户数据。
import { Injectable, Logger } from '@nestjs/common';
import { compareVersion } from '@archai/core';
import { safeFetch } from '../../common/net-guard.js';

import { APP_VERSION } from '../../version.js';

const VERSION = APP_VERSION;

interface UpdateSource {
  name: string;
  url: string;
  /** github：需要解 releases/latest 结构；json：直接读 { version, url, notes } */
  kind: 'github' | 'json';
}

const SOURCES: readonly UpdateSource[] = [
  { name: 'GitHub Release', url: 'https://api.github.com/repos/cvjdsgkgrn-ui/archai-studio/releases/latest', kind: 'github' },
  { name: '官方下载页', url: 'https://archaistudio.cn/latest.json', kind: 'json' },
];

export interface UpdateCheckResult {
  current: string;
  latest: string;
  hasUpdate: boolean;
  url: string;
  notes: string;
  source: string;
  /** 所有源都失败时的原因。**不是错误**：检查不到更新不等于应用坏了。 */
  error?: string;
}

@Injectable()
export class UpdateService {
  private readonly logger = new Logger(UpdateService.name);

  async check(current = VERSION): Promise<UpdateCheckResult> {
    const failures: string[] = [];

    for (const source of SOURCES) {
      try {
        // 走 SSRF 守卫：检查源的地址是常量，但这条路径以后可能被配置化
        const res = await safeFetch(source.url, {
          timeoutMs: 6000,
          maxBytes: 512 * 1024,
          accept: 'application/json',
          headers: { 'User-Agent': 'archai-studio-updater' },
        });
        if (!res.ok) {
          failures.push(`${source.name}: HTTP ${res.status}`);
          continue;
        }
        const data = JSON.parse(res.text) as Record<string, unknown>;
        const parsed = this.parse(source, data);
        if (!parsed) {
          failures.push(`${source.name}: 响应结构不认识`);
          continue;
        }
        return {
          current,
          latest: parsed.version,
          hasUpdate: compareVersion(parsed.version, current) > 0,
          url: parsed.url,
          notes: parsed.notes,
          source: source.name,
        };
      } catch (err) {
        failures.push(`${source.name}: ${(err as Error).message}`);
      }
    }

    // 全部失败时返回结构化结果而不是抛错：前端要显示「检查不到」，
    // 而不是一个红叉让用户以为应用坏了。
    return {
      current,
      latest: current,
      hasUpdate: false,
      url: '',
      notes: '',
      source: '',
      error: failures.join('；'),
    };
  }

  private parse(source: UpdateSource, data: Record<string, unknown>): { version: string; url: string; notes: string } | null {
    if (source.kind === 'github') {
      const tag = String(data.tag_name ?? '');
      if (!tag) return null;
      return {
        version: tag.replace(/^v/i, ''),
        url: String(data.html_url ?? ''),
        notes: String(data.body ?? '').slice(0, 2000),
      };
    }
    const version = String(data.version ?? '');
    if (!version) return null;
    return {
      version: version.replace(/^v/i, ''),
      url: String(data.url ?? data.download ?? ''),
      notes: String(data.notes ?? '').slice(0, 2000),
    };
  }
}