import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Pane } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { api } from '../../lib/api.js';
import { useMeta, useSettings } from '../../lib/queries.js';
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
  const settingsQuery = useSettings();
  const queryClient = useQueryClient();
  const { setShortcutsOpen, notify } = useWorkspaceUi();
  const [workerCmdCopied, setWorkerCmdCopied] = useState(false);
  const [bcAreaPct, setBcAreaPct] = useState('5');
  const [bcHeightPct, setBcHeightPct] = useState('5');
  const [bcCoveragePct, setBcCoveragePct] = useState('5');
  const [bcElevMm, setBcElevMm] = useState('50');
  const [bcRedrawPct, setBcRedrawPct] = useState('30');
  const [workerEnabled, setWorkerEnabled] = useState(false);
  const [workerUrl, setWorkerUrl] = useState('http://192.168.31.89:8765');
  const [workerTimeoutMs, setWorkerTimeoutMs] = useState('60000');
  const [workerTokenInput, setWorkerTokenInput] = useState('');
  const [workerHasToken, setWorkerHasToken] = useState(false);
  const [deepenCfgSaving, setDeepenCfgSaving] = useState(false);
  const [deepenCfgNote, setDeepenCfgNote] = useState<string | null>(null);
  const [workerTesting, setWorkerTesting] = useState(false);
  const [workerProbeResult, setWorkerProbeResult] = useState<{
    ok: boolean;
    url: string;
    latencyMs: number;
    status?: number;
    worker?: { python?: unknown; sketchupRunning?: unknown };
    error?: string;
  } | null>(null);

  useEffect(() => {
    const raw = settingsQuery.data;
    if (!raw) return;
    if (raw.backcheck) {
      setBcAreaPct(String(raw.backcheck.areaPct ?? 5));
      setBcHeightPct(String(raw.backcheck.heightPct ?? 5));
      setBcCoveragePct(String(raw.backcheck.coveragePct ?? 5));
      setBcElevMm(String(raw.backcheck.elevationMm ?? 50));
      setBcRedrawPct(String(raw.backcheck.redrawPct ?? 30));
    }
    if (raw.worker) {
      setWorkerEnabled(Boolean(raw.worker.enabled));
      setWorkerUrl(String(raw.worker.url || 'http://192.168.31.89:8765'));
      setWorkerTimeoutMs(String(raw.worker.timeoutMs ?? 60000));
      setWorkerHasToken(Boolean(raw.worker.hasToken));
    }
  }, [settingsQuery.data]);

  const resetBackcheckDefaults = () => {
    setBcAreaPct('5');
    setBcHeightPct('5');
    setBcCoveragePct('5');
    setBcElevMm('50');
    setBcRedrawPct('30');
    setDeepenCfgNote('已填回默认容差，点击保存深化配置生效');
  };

  const testWorkerConnection = async () => {
    setWorkerTesting(true);
    setWorkerProbeResult(null);
    try {
      const payload: Record<string, unknown> = {
        url: workerUrl.trim(),
        timeoutMs: Math.min(15000, Math.max(2000, Number(workerTimeoutMs) || 5000)),
      };
      if (workerTokenInput.trim()) payload.token = workerTokenInput.trim();
      const res = await api.post<{
        ok: boolean;
        url: string;
        latencyMs: number;
        status?: number;
        worker?: { python?: unknown; sketchupRunning?: unknown };
        error?: string;
      }>('/settings/worker/test', payload);
      setWorkerProbeResult(res);
    } catch (err) {
      setWorkerProbeResult({
        ok: false,
        url: workerUrl.trim(),
        latencyMs: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setWorkerTesting(false);
    }
  };

  const saveDeepenConfig = async (clearToken = false) => {
    setDeepenCfgSaving(true);
    setDeepenCfgNote(null);
    try {
      const workerPatch: Record<string, unknown> = {
        enabled: workerEnabled,
        url: workerUrl.trim(),
        timeoutMs: Number(workerTimeoutMs) || 60000,
      };
      if (clearToken) workerPatch.token = '';
      else if (workerTokenInput.trim()) workerPatch.token = workerTokenInput.trim();
      await api.put('/settings', {
        backcheck: {
          areaPct: Number(bcAreaPct),
          heightPct: Number(bcHeightPct),
          coveragePct: Number(bcCoveragePct),
          elevationMm: Number(bcElevMm),
          redrawPct: Number(bcRedrawPct),
        },
        worker: workerPatch,
      });
      setWorkerTokenInput('');
      await queryClient.invalidateQueries({ queryKey: ['settings'] });
      await queryClient.invalidateQueries({ queryKey: ['deepen-worker-status'] });
      setDeepenCfgNote(clearToken ? '已清除 Worker 令牌并保存' : '已保存回校容差与 Worker 设置');
    } catch (err) {
      setDeepenCfgNote(err instanceof Error ? `保存失败：${err.message}` : '保存失败');
    } finally {
      setDeepenCfgSaving(false);
    }
  };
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

  const rawSettings = settingsQuery.data;
  const hasDeepenChanges = Boolean(
    workerTokenInput.trim() ||
      (rawSettings?.backcheck &&
        (String(rawSettings.backcheck.areaPct ?? 5) !== bcAreaPct ||
          String(rawSettings.backcheck.heightPct ?? 5) !== bcHeightPct ||
          String(rawSettings.backcheck.coveragePct ?? 5) !== bcCoveragePct ||
          String(rawSettings.backcheck.elevationMm ?? 50) !== bcElevMm ||
          String(rawSettings.backcheck.redrawPct ?? 30) !== bcRedrawPct)) ||
      (rawSettings?.worker &&
        (Boolean(rawSettings.worker.enabled) !== workerEnabled ||
          String(rawSettings.worker.url || 'http://192.168.31.89:8765') !== workerUrl ||
          String(rawSettings.worker.timeoutMs ?? 60000) !== workerTimeoutMs)),
  );

  const workerStartCmd =
    'python win_worker.py --host 0.0.0.0 --port 8765 --token-file C:\\ArchAI-Worker\\token.txt';

  const copyWorkerCmd = () => {
    void navigator.clipboard.writeText(workerStartCmd).catch(() => {});
    setWorkerCmdCopied(true);
    notify({ tone: 'ok', title: '已复制 Windows Worker 启动命令' });
    window.setTimeout(() => setWorkerCmdCopied(false), 1500);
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
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => setShortcutsOpen(true)}>
              快捷键指南 (?)
            </Button>
            <Button variant="secondary" size="sm" onClick={copyDiagnostics}>
              {copied ? '已复制' : '复制诊断信息'}
            </Button>
          </div>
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

      <Pane
        role="primary"
        eyebrow="深化回校"
        title="深化回校容差与 Windows Worker"
        note="五项容差自动夹紧；Worker 令牌仅存入本机 secrets.json (0600)，不回显"
        actions={
          hasDeepenChanges ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/35 bg-warning-soft px-2 py-0.5 text-[10.5px] font-medium text-warning">
              <span className="h-1.5 w-1.5 rounded-full bg-warning" />
              未保存
            </span>
          ) : undefined
        }
        bodyClassName="grid gap-3 p-4"
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div>
            <Label>面积 (%)</Label>
            <Input
              aria-label="回校面积容差"
              type="number"
              value={bcAreaPct}
              onChange={(e) => setBcAreaPct(e.target.value)}
            />
          </div>
          <div>
            <Label>层高 (%)</Label>
            <Input
              aria-label="回校层高容差"
              type="number"
              value={bcHeightPct}
              onChange={(e) => setBcHeightPct(e.target.value)}
            />
          </div>
          <div>
            <Label>覆盖率 (%)</Label>
            <Input
              aria-label="回校覆盖率容差"
              type="number"
              value={bcCoveragePct}
              onChange={(e) => setBcCoveragePct(e.target.value)}
            />
          </div>
          <div>
            <Label>标高 (±mm)</Label>
            <Input
              aria-label="回校标高容差"
              type="number"
              value={bcElevMm}
              onChange={(e) => setBcElevMm(e.target.value)}
            />
          </div>
          <div>
            <Label>需重画上限 (%)</Label>
            <Input
              aria-label="回校需重画上限"
              type="number"
              value={bcRedrawPct}
              onChange={(e) => setBcRedrawPct(e.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-2.5 border-t border-line pt-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Label>Worker 地址（仅允许 10.10.0.0/24、192.168.0.0/16、127.0.0.1）</Label>
            <Input
              aria-label="Windows Worker 地址"
              value={workerUrl}
              onChange={(e) => setWorkerUrl(e.target.value)}
              placeholder="http://192.168.31.89:8765"
            />
          </div>
          <div>
            <Label>超时 (ms)</Label>
            <Input
              aria-label="Windows Worker 超时"
              type="number"
              value={workerTimeoutMs}
              onChange={(e) => setWorkerTimeoutMs(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Label>Bearer 令牌</Label>
            <Input
              aria-label="Windows Worker 令牌"
              type="password"
              value={workerTokenInput}
              onChange={(e) => setWorkerTokenInput(e.target.value)}
              placeholder={workerHasToken ? '已配置（留空保持原值）' : '填写 Worker 启动令牌'}
            />
          </div>
          <label className="flex items-end gap-2 pb-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={workerEnabled}
              onChange={(e) => setWorkerEnabled(e.target.checked)}
            />
            启用 Windows Worker 派发
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-muted">{deepenCfgNote ?? ''}</span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={deepenCfgSaving}
              onClick={resetBackcheckDefaults}
            >
              恢复默认容差
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={workerTesting}
              onClick={() => void testWorkerConnection()}
            >
              {workerTesting ? '探测中…' : '测试连通'}
            </Button>
            {workerHasToken ? (
              <Button
                size="sm"
                variant="ghost"
                disabled={deepenCfgSaving}
                onClick={() => void saveDeepenConfig(true)}
              >
                清除令牌
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="primary"
              disabled={deepenCfgSaving}
              onClick={() => void saveDeepenConfig(false)}
            >
              {deepenCfgSaving ? '保存中…' : '保存深化配置'}
            </Button>
          </div>
        </div>

        {workerProbeResult ? (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-[11px] ${
              workerProbeResult.ok
                ? 'border-success/35 bg-success-soft text-success'
                : 'border-warning/35 bg-warning-soft text-warning'
            }`}
          >
            {workerProbeResult.ok ? (
              <span>
                已连通（{workerProbeResult.latencyMs} ms · Python{' '}
                {String(workerProbeResult.worker?.python ?? '—')} · SketchUp{' '}
                {workerProbeResult.worker?.sketchupRunning ? '已运行' : '未启动'}）
              </span>
            ) : (
              <span>
                {workerProbeResult.error || '探测失败'}
                <span className="ml-1.5 text-muted">
                  若为局域网连接超时，请确认 Windows 已启动 win_worker.py 并放行入站 :8765。
                </span>
              </span>
            )}
          </div>
        ) : null}

        <details className="rounded-lg border border-line bg-surface-2/50 px-3 py-2 text-[11px] text-muted">
          <summary className="cursor-pointer font-medium text-ink">
            Windows Worker 启动与防火墙配置指引
          </summary>
          <div className="mt-2 grid gap-2">
            <p className="leading-relaxed">
              在 Windows 工作站进入 Worker 目录后运行以下命令（请确保已放行专用局域网入站 TCP 8765 端口，不要暴露到公网）：
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5">
              <code className="break-all font-mono text-[10.5px] text-ink">{workerStartCmd}</code>
              <Button type="button" size="sm" variant="secondary" onClick={copyWorkerCmd}>
                {workerCmdCopied ? '已复制' : '复制启动命令'}
              </Button>
            </div>
            <p className="text-[10.5px] text-faint">
              令牌文件位于 Windows 侧 C:\ArchAI-Worker\token.txt；填入上方 Bearer 令牌后点击「测试连通」确认 SketchUp 状态。
            </p>
          </div>
        </details>
      </Pane>

      <Callout tone="info" title="阶段与维度表">
        {meta.data
          ? `共 ${meta.data.stages.length} 个阶段 / ${meta.data.zoneKinds.length} 种分区 / ${meta.data.imageGroups.length} 个图组 / ${meta.data.debateDimensions.length} 个辩论维度。这些全部来自后端 /meta，前端不内置。`
          : '读取中…'}
      </Callout>
    </>
  );
}
