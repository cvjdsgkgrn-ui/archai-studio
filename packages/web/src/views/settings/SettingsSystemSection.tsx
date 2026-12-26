import { useState } from 'react';
import { Pane } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { useMeta } from '../../lib/queries.js';
import type { Health } from '../../lib/types.js';

export interface UpdateCheckResult {
  current: string;
  latest: string;
  hasUpdate: boolean;
  url: string;
  notes: string;
  source: string;
  error?: string;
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

  const checkUpdate = async () => {
    setUpdBusy(true);
    try {
      const r = await fetch('/api/v1/update/check').then((x) => x.json());
      onUpdateResultChange(r);
    } catch (err) {
      onUpdateResultChange({ error: err instanceof Error ? err.message : String(err) } as UpdateCheckResult);
    } finally {
      setUpdBusy(false);
    }
  };

  const copyDiagnostics = () => {
    const text = [
      'ArchAI Studio 诊断信息',
      `版本：${health?.version ?? '—'}`,
      `已运行：${health ? `${Math.round(health.uptime / 60)} 分钟` : '—'}`,
      `数据库：${health?.db ?? '—'}`,
      `数据目录：${health?.dataDir ?? '—'}`,
      `AI：${health?.ai.offline ? '离线模式' : '已配置'}`,
    ].join('\n');
    void navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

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
        eyebrow="UPDATES"
        title="应用内更新"
        note="只检查，不自动安装"
        bodyClassName="grid gap-3 p-4"
      >
        <div>
          <Button variant="secondary" size="sm" onClick={checkUpdate} disabled={updBusy}>
            {updBusy ? '检查中…' : '检查更新'}
          </Button>
        </div>
        {updateResult ? (
          updateResult.error ? (
            <p className="text-xs text-muted">查不到更新：{updateResult.error}</p>
          ) : updateResult.hasUpdate ? (
            <div className="grid gap-2 text-xs text-muted">
              <div>
                新版本 {updateResult.latest}（当前 {updateResult.current}）{' '}
                <a href={updateResult.url} target="_blank" rel="noreferrer" className="text-accent underline">
                  去下载 →
                </a>
              </div>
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
