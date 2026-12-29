// 应用内更新检查与免重装热更新（OTA 增量包）。
//
// 一条边界：**只检查，不自动装**。下载、校验与切换由用户点击确认。
// 检查源优先走自建官方下载页（带 hotUpdate 增量包信息），GitHub Release 作为兜底。
//
// 隐私：只带版本号出去，不发任何项目或用户数据。
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { Injectable, Logger } from '@nestjs/common';
import { compareVersion, readZip } from '@archai/core';
import { HttpError, badRequest } from '../../common/http-error.js';
import { safeFetch } from '../../common/net-guard.js';
import { APP_VERSION } from '../../version.js';

const VERSION = APP_VERSION;
const MAX_HOT_UPDATE_BYTES = 60 * 1024 * 1024;

interface UpdateSource {
  name: string;
  url: string;
  /** github：需要解 releases/latest 结构；json：直接读 { version, url, notes, hotUpdate } */
  kind: 'github' | 'json';
}

const SOURCES: readonly UpdateSource[] = [
  { name: '官方下载页', url: 'https://archaistudio.cn/latest.json', kind: 'json' },
  { name: 'GitHub Release', url: 'https://api.github.com/repos/cvjdsgkgrn-ui/archai-studio/releases/latest', kind: 'github' },
];

export interface HotUpdateInfo {
  version: string;
  url: string;
  sha256: string;
  size?: number;
  minShellVersion: string;
  notes?: string;
  compatible: boolean;
}

export interface UpdateCheckResult {
  current: string;
  shellVersion: string;
  activeHotVersion: string;
  latest: string;
  hasUpdate: boolean;
  url: string;
  notes: string;
  source: string;
  hotUpdate?: HotUpdateInfo | null;
  /** 所有源都失败时的原因。**不是错误**：检查不到更新不等于应用坏了。 */
  error?: string;
}

export interface HotUpdateStatus {
  supported: boolean;
  canRestartInApp: boolean;
  currentVersion: string;
  shellVersion: string;
  activeVersion: string;
  hotUpdateDir: string;
  lastRollback: { version?: string; reason?: string; at?: string } | null;
}

function readJsonFile(file: string): Record<string, unknown> | null {
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

@Injectable()
export class UpdateService {
  private readonly logger = new Logger(UpdateService.name);

  private resolveHotUpdateDir(): string {
    if (process.env.ARCHAI_HOT_UPDATE_DIR?.trim()) {
      return path.resolve(process.env.ARCHAI_HOT_UPDATE_DIR.trim());
    }
    if (process.env.ARCHAI_DATA_DIR?.trim()) {
      return path.resolve(process.env.ARCHAI_DATA_DIR.trim(), '..', 'hot-update');
    }
    return '';
  }

  private shellVersion(): string {
    return String(process.env.ARCHAI_SHELL_VERSION || VERSION).replace(/^v/i, '');
  }

  private activeHotVersion(): string {
    return String(process.env.ARCHAI_HOT_UPDATE_ACTIVE || '').replace(/^v/i, '');
  }

  private canRestartInApp(): boolean {
    return typeof process.send === 'function' || Boolean(process.env.ARCHAI_RESTART_SIGNAL?.trim());
  }

  status(): HotUpdateStatus {
    const dir = this.resolveHotUpdateDir();
    const rollback = dir ? readJsonFile(path.join(dir, 'last-rollback.json')) : null;
    const active = this.activeHotVersion();
    return {
      supported: Boolean(dir),
      canRestartInApp: this.canRestartInApp(),
      currentVersion: active || VERSION,
      shellVersion: this.shellVersion(),
      activeVersion: active,
      hotUpdateDir: dir,
      lastRollback: rollback
        ? {
            version: typeof rollback.version === 'string' ? rollback.version : undefined,
            reason: typeof rollback.reason === 'string' ? rollback.reason : undefined,
            at: typeof rollback.at === 'string' ? rollback.at : undefined,
          }
        : null,
    };
  }

  async check(current = this.activeHotVersion() || VERSION): Promise<UpdateCheckResult> {
    const failures: string[] = [];
    const shellVer = this.shellVersion();
    const activeHot = this.activeHotVersion();

    for (const source of SOURCES) {
      try {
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
        const parsed = this.parse(source, data, shellVer);
        if (!parsed) {
          failures.push(`${source.name}: 响应结构不认识`);
          continue;
        }
        const hasHotNewer =
          Boolean(parsed.hotUpdate) && compareVersion(parsed.hotUpdate!.version, current) > 0;
        return {
          current,
          shellVersion: shellVer,
          activeHotVersion: activeHot,
          latest: parsed.version,
          hasUpdate: compareVersion(parsed.version, current) > 0 || hasHotNewer,
          url: parsed.url,
          notes: parsed.notes,
          source: source.name,
          hotUpdate: parsed.hotUpdate,
        };
      } catch (err) {
        failures.push(`${source.name}: ${(err as Error).message}`);
      }
    }

    return {
      current,
      shellVersion: shellVer,
      activeHotVersion: activeHot,
      latest: current,
      hasUpdate: false,
      url: '',
      notes: '',
      source: '',
      hotUpdate: null,
      error: failures.join('；'),
    };
  }

  /** 下载、校验 SHA-256、解压热更包并切换活动指针；重启或主进程重载后生效。 */
  async applyHotUpdate(input: {
    url?: unknown;
    version?: unknown;
    sha256?: unknown;
    minShellVersion?: unknown;
  } = {}): Promise<{ ok: true; version: string; canRestartInApp: boolean; dir: string }> {
    const hotDir = this.resolveHotUpdateDir();
    if (!hotDir) {
      throw badRequest('当前运行环境未配置热更新目录（请通过桌面端运行）');
    }

    let url = typeof input.url === 'string' ? input.url.trim() : '';
    let version = typeof input.version === 'string' ? input.version.trim().replace(/^v/i, '') : '';
    let sha256 = typeof input.sha256 === 'string' ? input.sha256.trim().toLowerCase() : '';
    let minShellVersion =
      typeof input.minShellVersion === 'string' && input.minShellVersion.trim()
        ? input.minShellVersion.trim().replace(/^v/i, '')
        : '0.0.0';

    // 未显式传参时，自动从更新源拉取最新热更清单
    if (!url || !version || !sha256) {
      const checked = await this.check();
      if (!checked.hotUpdate) {
        throw badRequest('当前没有可用的热更新包，请使用完整安装包更新');
      }
      url = checked.hotUpdate.url;
      version = checked.hotUpdate.version;
      sha256 = checked.hotUpdate.sha256.toLowerCase();
      minShellVersion = checked.hotUpdate.minShellVersion;
    }

    if (!/^[a-f0-9]{64}$/.test(sha256)) {
      throw badRequest('热更包缺少有效的 SHA-256 校验值，已拒绝安装');
    }
    const shellVer = this.shellVersion();
    if (compareVersion(shellVer, minShellVersion) < 0) {
      throw badRequest(
        `该更新要求桌面底座 >= v${minShellVersion}（当前 v${shellVer}），请下载完整安装包升级`,
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw badRequest('热更包下载地址格式不正确');
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw badRequest('热更包仅支持 http/https 下载地址');
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    let rawBytes: Buffer;
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'archai-studio-updater' },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new HttpError(502, `下载热更包失败（HTTP ${res.status}）`);
      }
      const arr = new Uint8Array(await res.arrayBuffer());
      if (arr.byteLength === 0) throw new HttpError(502, '下载到的热更包为空');
      if (arr.byteLength > MAX_HOT_UPDATE_BYTES) {
        throw new HttpError(502, `热更包体积超过限制（${Math.round(arr.byteLength / 1024 / 1024)}MB）`);
      }
      rawBytes = Buffer.from(arr);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      const e = err as Error;
      if (e.name === 'AbortError') throw new HttpError(504, '下载热更包超时（60s），请重试');
      throw new HttpError(502, `下载热更包失败：${e.message || '网络不可达'}`);
    } finally {
      clearTimeout(timer);
    }

    const actualHash = createHash('sha256').update(rawBytes).digest('hex');
    if (actualHash !== sha256) {
      throw new HttpError(502, `热更包 SHA-256 校验不通过（期望 ${sha256.slice(0, 12)}…，实际 ${actualHash.slice(0, 12)}…）`);
    }

    // 同时支持 .zip.gz（gzip 包裹 store-zip）与原始 .zip
    const isGzip = rawBytes.length >= 2 && rawBytes[0] === 0x1f && rawBytes[1] === 0x8b;
    let zipBytes: Uint8Array;
    try {
      zipBytes = isGzip ? gunzipSync(rawBytes) : rawBytes;
    } catch (err) {
      throw new HttpError(502, `热更包解压失败（gzip）：${(err as Error).message}`);
    }

    let entries: { name: string; data: Uint8Array }[];
    try {
      entries = readZip(zipBytes);
    } catch (err) {
      throw new HttpError(502, `热更包格式无效（zip）：${(err as Error).message}`);
    }

    const safeVer = version.replace(/[^0-9A-Za-z._-]/g, '_');
    const relDir = `v${safeVer}`;
    const stageDir = path.join(hotDir, `.stage-${safeVer}-${Date.now()}`);
    const targetDir = path.join(hotDir, relDir);

    mkdirSync(stageDir, { recursive: true });
    try {
      for (const entry of entries) {
        const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
        if (!cleanName || cleanName.endsWith('/') || cleanName.includes('..')) continue;
        const dest = path.resolve(stageDir, cleanName);
        if (!dest.startsWith(stageDir + path.sep)) {
          throw new HttpError(400, `热更包包含非法路径：${entry.name}`);
        }
        mkdirSync(path.dirname(dest), { recursive: true });
        writeFileSync(dest, entry.data);
      }

      if (!existsSync(path.join(stageDir, 'bundle.cjs')) || !existsSync(path.join(stageDir, 'web', 'index.html'))) {
        throw new HttpError(502, '热更包内容不完整（缺少 bundle.cjs 或 web/index.html）');
      }

      rmSync(targetDir, { recursive: true, force: true });
      renameSync(stageDir, targetDir);
    } catch (err) {
      rmSync(stageDir, { recursive: true, force: true });
      throw err;
    }

    const pointer = {
      version,
      dir: relDir,
      minShellVersion,
      sha256,
      appliedAt: new Date().toISOString(),
    };
    const tmpPointer = path.join(hotDir, 'active.json.tmp');
    writeFileSync(tmpPointer, `${JSON.stringify(pointer, null, 2)}\n`, 'utf8');
    renameSync(tmpPointer, path.join(hotDir, 'active.json'));
    // 清除旧的回滚提示
    rmSync(path.join(hotDir, 'last-rollback.json'), { force: true });

    this.logger.log(`热更新包 v${version} 已就绪 → ${targetDir}`);
    return {
      ok: true,
      version,
      canRestartInApp: this.canRestartInApp(),
      dir: targetDir,
    };
  }

  /** 通知 Tauri 或 Electron 桌面壳无感重启后端并重载窗口。 */
  restartForHotUpdate(): { ok: true; restarting: boolean; hint?: string } {
    const signalFile = process.env.ARCHAI_RESTART_SIGNAL?.trim();
    if (signalFile) {
      setTimeout(() => {
        try {
          mkdirSync(path.dirname(signalFile), { recursive: true });
          writeFileSync(signalFile, `${Date.now()}\n`, 'utf8');
        } catch { /* ignore */ }
      }, 150);
      return { ok: true, restarting: true };
    }
    if (typeof process.send === 'function') {
      setTimeout(() => {
        try {
          process.send?.({ type: 'hot-update-restart' });
        } catch { /* ignore */ }
      }, 150);
      return { ok: true, restarting: true };
    }
    return {
      ok: true,
      restarting: false,
      hint: '当前未运行在桌面壳进程下，请手动重启本地服务以生效',
    };
  }

  /** 回滚到安装包自带的原始版本。 */
  rollbackHotUpdate(): { ok: true; canRestartInApp: boolean } {
    const hotDir = this.resolveHotUpdateDir();
    if (hotDir) {
      rmSync(path.join(hotDir, 'active.json'), { force: true });
    }
    return { ok: true, canRestartInApp: this.canRestartInApp() };
  }

  private parse(
    source: UpdateSource,
    data: Record<string, unknown>,
    shellVer: string,
  ): { version: string; url: string; notes: string; hotUpdate: HotUpdateInfo | null } | null {
    if (source.kind === 'github') {
      const tag = String(data.tag_name ?? '');
      if (!tag) return null;
      return {
        version: tag.replace(/^v/i, ''),
        url: String(data.html_url ?? ''),
        notes: String(data.body ?? '').slice(0, 2000),
        hotUpdate: null,
      };
    }
    const version = String(data.version ?? '');
    if (!version) return null;

    let hotUpdate: HotUpdateInfo | null = null;
    const rawHot = data.hotUpdate as Record<string, unknown> | undefined;
    if (rawHot && typeof rawHot === 'object') {
      const hv = String(rawHot.version ?? '').replace(/^v/i, '').trim();
      const hUrl = String(rawHot.url ?? '').trim();
      const hSha = String(rawHot.sha256 ?? '').trim().toLowerCase();
      const minShell = String(rawHot.minShellVersion ?? '1.3.0').replace(/^v/i, '').trim();
      if (hv && hUrl && hSha) {
        hotUpdate = {
          version: hv,
          url: hUrl,
          sha256: hSha,
          size: typeof rawHot.size === 'number' ? rawHot.size : undefined,
          minShellVersion: minShell,
          notes: typeof rawHot.notes === 'string' ? rawHot.notes.slice(0, 1000) : undefined,
          compatible: compareVersion(shellVer, minShell) >= 0,
        };
      }
    }

    return {
      version: version.replace(/^v/i, ''),
      url: String(data.url ?? data.download ?? ''),
      notes: String(data.notes ?? '').slice(0, 2000),
      hotUpdate,
    };
  }
}
