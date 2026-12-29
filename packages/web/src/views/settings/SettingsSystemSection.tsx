import { useEffect, useState } from 'react';
import { Pane } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { api } from '../../lib/api.js';
import { useMeta } from '../../lib/queries.js';
import type { Health } from '../../lib/types.js';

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
  shellVersion?: string;
  activeHotVersion?: string;
  latest: string;
  hasUpdate: boolean;
  url: string;
  notes: string;
  source: string;
  hotUpdate?: HotUpdateInfo | null;
  error?: string;
}

interface HotUpdateStatus {
  supported: boolean;
  canRestartInApp: boolean;
  currentVersion: string;
  shellVersion: string;
  activeVersion: string;
  lastRollback: { version?: string; reason?: string; at?: string } | null;
}

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function SettingsSystemSection({
  health,
  updateResult,
  onUpdateResultChange,
}: {
  health?: Health;
  updateResult: UpdateCheckResult | null;
  onUpdateResultChange: (next: UpdateCheckResult | null) => void;
}) {
  const meta = useMeta();
  const [copied, setCopied] = useState(false);
  const [updBusy, setUpdBusy] = useState(false);
  const [hotStatus, setHotStatus] = useState<HotUpdateStatus | null>(null);
  const [applyingHot, setApplyingHot] = useState(false);
  const [appliedVersion, setAppliedVersion] = useState<string | null>(null);
  const [canRestart, setCanRestart] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [hotError, setHotError] = useState<unknown>(null);

  useEffect(() => {
    void api
      .get<HotUpdateStatus>('/update/status')
      .then(setHotStatus)
      .catch(() => {});
  }, []);

  const checkUpdate = async () => {
    setUpdBusy(true);
    setHotError(null);
    try {
      const r = await fetch('/api/v1/update/check').then((x) => x.json());
      onUpdateResultChange(r);
    } catch (err) {
      onUpdateResultChange({ error: err instanceof Error ? err.message : String(err) } as UpdateCheckResult);
    } finally {
      setUpdBusy(false);
    }
  };

  const applyHotUpdate = async (hot: HotUpdateInfo) => {
    setApplyingHot(true);
    setHotError(null);
    try {
      const res = await api.post<{ ok: true; version: string; canRestartInApp: boolean }>(
        '/update/apply-hot',
        {
          url: hot.url,
          version: hot.version,
          sha256: hot.sha256,
          minShellVersion: hot.minShellVersion,
        },
      );
      setAppliedVersion(res.version);
      setCanRestart(res.canRestartInApp);
    } catch (err) {
      setHotError(err);
    } finally {
      setApplyingHot(false);
    }
  };

  const triggerRestart = async () => {
    setRestarting(true);
    setHotError(null);
    try {
      const res = await api.post<{ ok: true; restarting: boolean; hint?: string }>('/update/restart', {});
      if (!res.restarting && res.hint) {
        setHotError(new Error(res.hint));
        setRestarting(false);
      }
    } catch (err) {
      setHotError(err);
      setRestarting(false);
    }
  };

  const rollbackHot = async () => {
    setHotError(null);
    try {
      const res = await api.post<{ ok: true; canRestartInApp: boolean }>('/update/rollback', {});
      setAppliedVersion('内置原始版本');
      setCanRestart(res.canRestartInApp);
    } catch (err) {
      setHotError(err);
    }
  };

  const copyDiagnostics = () => {
    const text = [
      'ArchAI Studio 诊断信息',
      `版本：${health?.version ?? '—'}`,
      ...(hotStatus?.activeVersion ? [`热更版本：${hotStatus.activeVersion}（底座 ${hotStatus.shellVersion}）`] : []),
      `已运行：${health ? `${Math.round(health.uptime / 60)} 分钟` : '—'}`,
      `数据库：${health?.db ?? '—'}`,
      `数据目录：${health?.dataDir ?? '—'}`,
      `AI：${health?.ai.offline ? '离线模式' : '已配置'}`,
    ].join('\n');
    void navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const hot = updateResult?.hotUpdate ?? null;

  return (
    <>
      <Pane
        role="primary"
        eyebrow="DIAGNOSTICS"
        title="运行状态与诊断"
        note="排查问题时可一键复制环境摘要"
        actions={
          <Button variant="secondary" size="sm" onClick={copyDiagnostics}>
            {copied ? '已复制' : '复制诊断信息'}
          </Button>
        }
        bodyClassName="grid gap-2 p-4 text-xs text-muted sm:grid-cols-2"
      >
        <div>
          版本：<span className="num font-medium text-ink">{health?.version ?? '—'}</span>
          {hotStatus?.activeVersion ? (
            <span className="ml-1.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent-strong">
              热更 v{hotStatus.activeVersion}
            </span>
          ) : null}
        </div>
        <div>
          已运行：
          <span className="num font-medium text-ink">
            {health ? `${Math.round(health.uptime / 60)} 分钟` : '—'}
          </span>
        </div>
        <div>
          数据库：<span className="font-mono text-ink">{health?.db ?? '—'}</span>
        </div>
        <div>
          AI 状态：<span className="font-medium text-ink">{health?.ai.offline ? '离线模式' : '已配置'}</span>
        </div>
        <div className="break-all sm:col-span-2">
          数据目录：<span className="font-mono text-[11px] text-ink">{health?.dataDir ?? '—'}</span>
        </div>
      </Pane>

      <Pane
        role="supporting"
        eyebrow="UPDATES & HOT-PATCH"
        title="应用内更新"
        note="支持免重新打包热更新（前端界面与业务接口秒级升级，失败自动回滚）"
        bodyClassName="grid gap-3 p-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={checkUpdate} disabled={updBusy}>
            {updBusy ? '检查中…' : '检查更新'}
          </Button>
          {hotStatus?.activeVersion ? (
            <Button variant="ghost" size="sm" onClick={rollbackHot}>
              回滚到内置版本
            </Button>
          ) : null}
        </div>

        {hotStatus?.lastRollback ? (
          <Callout tone="warn" title={`上次热更（v${hotStatus.lastRollback.version || '?'}）启动异常，已自动回滚`}>
            {hotStatus.lastRollback.reason || '已恢复使用安装包自带版本。'}
          </Callout>
        ) : null}

        {hotError ? <ErrorNote error={hotError} /> : null}

        {appliedVersion ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/40 bg-success-soft p-3 text-xs text-ink">
            <span>
              已就绪：<strong>{appliedVersion}</strong>，重载后立即生效。
            </span>
            {canRestart ? (
              <Button variant="primary" size="sm" onClick={triggerRestart} disabled={restarting}>
                {restarting ? '正在无感重载…' : '立即重载生效'}
              </Button>
            ) : (
              <span className="text-[11px] text-muted">请重启本地服务以生效</span>
            )}
          </div>
        ) : null}

        {updateResult ? (
          updateResult.error ? (
            <p className="text-xs text-muted">查不到更新：{updateResult.error}</p>
          ) : updateResult.hasUpdate ? (
            <div className="grid gap-2.5 text-xs text-muted">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  发现新版本 <strong className="text-ink">v{updateResult.latest}</strong>（当前 v{updateResult.current}）
                </span>
                <a href={updateResult.url} target="_blank" rel="noreferrer" className="text-accent underline">
                  完整安装包下载 →
                </a>
              </div>

              {hot ? (
                hot.compatible ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-2 p-2.5">
                    <div>
                      <div className="font-medium text-ink">
                        支持免重装热更新 · v{hot.version}
                        {hot.size ? `（${formatSize(hot.size)}）` : ''}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted">
                        下载校验 SHA-256 后自动解压替换，无需重新安装 DMG/EXE。
                      </div>
                    </div>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => applyHotUpdate(hot)}
                      disabled={applyingHot}
                    >
                      {applyingHot ? '下载校验中…' : '一键热更新'}
                    </Button>
                  </div>
                ) : (
                  <Callout tone="warn" title="本次更新涉及桌面底座改动">
                    需要底座版本 ≥ v{hot.minShellVersion}（当前 v{updateResult.shellVersion || updateResult.current}），请通过上方链接下载完整安装包升级。
                  </Callout>
                )
              ) : null}

              {updateResult.notes ? (
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-[8px] bg-surface-2 p-2 text-[11px] text-muted">
                  {String(updateResult.notes).slice(0, 800)}
                </pre>
              ) : null}
            </div>
          ) : (
            <p className="text-xs text-muted">已是最新版本（{updateResult.current}）</p>
          )
        ) : null}
      </Pane>

      <Callout tone="info" title="阶段与维度表">
        {meta.data
          ? `共 ${meta.data.stages.length} 个阶段 / ${meta.data.zoneKinds.length} 种分区 / ${meta.data.imageGroups.length} 个图组 / ${meta.data.debateDimensions.length} 个辩论维度。这些全部来自后端 /meta，前端不内置。`
          : '读取中…'}
      </Callout>
    </>
  );
}
