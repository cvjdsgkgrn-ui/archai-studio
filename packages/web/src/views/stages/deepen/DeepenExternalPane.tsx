// 外部建模驱动与六项判据回校面板（#41 / #42 / #45 / #47）：
// - 导出带几何的 archai-deepen/1 JSON（mm / Z-up）
// - 粘贴或导入 SketchUp / Rhino / IFC 读回 JSON，执行六项判据两列对照回校
// - 派发到 Windows Worker（headless / sketchup）并自动回校留痕
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pane } from '../../../components/AdaptiveLayout.js';
import { Button } from '../../../components/Button.js';
import { Callout } from '../../../components/Callout.js';
import { ErrorNote } from '../../../components/ErrorNote.js';
import { Textarea } from '../../../components/Field.js';
import { api } from '../../../lib/api.js';
import { downloadTextFile } from '../../../lib/floor-plan-export.js';
import { navigate } from '../../../lib/router.js';

interface CriterionEval {
  index: number;
  key: string;
  label: string;
  pass: boolean;
  expected: string;
  actual: string;
  delta: string;
  note: string;
}

interface ColumnEval {
  verdict: 'pass' | 'warn' | 'fail';
  criteria: CriterionEval[];
}

interface VerifyModelResponse {
  ok: true;
  projectId: number;
  verifiedAt: string;
  jobId?: string;
  target?: string;
  report: {
    verdict: 'pass' | 'warn' | 'fail';
    reason: string;
    planChanged: boolean;
    thresholds: {
      areaPct: number;
      heightPct: number;
      coveragePct: number;
      elevationMm: number;
      redrawPct: number;
    };
    frozen: ColumnEval;
    current: ColumnEval;
    warningCount: number;
    warningsPreview: string[];
    warningsOverflow: number;
    redrawRatio: number;
    missingCount: number;
    extraCount: number;
    sizeFailCount: number;
  };
  markdown: string;
  escalation: {
    triggered: boolean;
    stageStatus: 'done' | 'needs-human';
    reasons: string[];
    consecutiveFailures: number;
    autoDeepenPaused: boolean;
    manualWorkOrderMd: string;
  };
}

type VerifyModelRead = VerifyModelResponse | { ok: false; projectId: number; note: string };

interface GeometryRead {
  ok: boolean;
  projectId: number;
  note?: string;
  geometry?: Record<string, unknown>;
}

interface WorkerStatusRead {
  ok: boolean;
  enabled: boolean;
  url?: string;
  hasToken?: boolean;
  note?: string;
  worker?: Record<string, unknown>;
}

export function DeepenExternalPane({
  projectId,
  hasMassing,
}: {
  projectId: number;
  hasMassing: boolean;
}) {
  const queryClient = useQueryClient();
  const [readbackText, setReadbackText] = useState('');
  const [parseErr, setParseErr] = useState<string | null>(null);
  const [showWarnings, setShowWarnings] = useState(false);

  const workerStatus = useQuery({
    queryKey: ['deepen-worker-status', projectId],
    queryFn: () => api.get<WorkerStatusRead>(`/projects/${projectId}/deepen/worker-status`),
    retry: false,
  });

  const exportGeom = useMutation({
    mutationFn: () => api.get<GeometryRead>(`/projects/${projectId}/deepen/geometry`),
    onSuccess: (res) => {
      if (res.ok && res.geometry) {
        downloadTextFile(
          `${JSON.stringify(res.geometry, null, 2)}\n`,
          `project-${projectId}.deepen.json`,
          'application/json;charset=utf-8',
        );
      }
    },
  });

  const verifyMutation = useMutation({
    mutationFn: (payload: { readback: unknown[]; elapsedMs?: number; modelPath?: string }) =>
      api.post<VerifyModelRead>(`/projects/${projectId}/deepen/verify-model`, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['deepen-history', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['overview', projectId] });
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: (target: 'headless' | 'sketchup') =>
      api.post<VerifyModelRead>(`/projects/${projectId}/deepen/dispatch`, { target }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['deepen-history', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['overview', projectId] });
    },
  });

  const result = dispatchMutation.data ?? verifyMutation.data;

  const submitReadback = () => {
    setParseErr(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readbackText);
    } catch {
      setParseErr('JSON 格式不正确，请粘贴读回数组或含 readback/components 字段的对象');
      return;
    }
    let readback: unknown[];
    let elapsedMs: number | undefined;
    let modelPath: string | undefined;
    if (Array.isArray(parsed)) {
      readback = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.readback)) readback = obj.readback;
      else if (Array.isArray(obj.components)) readback = obj.components;
      else {
        setParseErr('未找到 readback 或 components 数组');
        return;
      }
      if (typeof obj.elapsedMs === 'number') elapsedMs = obj.elapsedMs;
      if (typeof obj.modelPath === 'string') modelPath = obj.modelPath;
    } else {
      setParseErr('请提供 JSON 数组或对象');
      return;
    }
    verifyMutation.mutate({ readback, elapsedMs, modelPath });
  };

  return (
    <Pane
      role="primary"
      eyebrow="04 · 外部建模与六项判据回校"
      title="Windows Worker 派发与模型读回比对"
      note="mm / Z-up · 精确 componentId 匹配 · 双阈值转人工自动留痕"
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            disabled={!hasMassing || exportGeom.isPending}
            onClick={() => exportGeom.mutate()}
          >
            {exportGeom.isPending ? '导出中…' : '导出几何 deepen.json'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!hasMassing || dispatchMutation.isPending || !workerStatus.data?.enabled}
            onClick={() => dispatchMutation.mutate('headless')}
          >
            派发 Headless
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!hasMassing || dispatchMutation.isPending || !workerStatus.data?.enabled}
            onClick={() => dispatchMutation.mutate('sketchup')}
          >
            派发 SketchUp
          </Button>
        </div>
      }
      bodyClassName="grid gap-3 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted">
            Windows Worker：
            {workerStatus.isLoading
              ? ' 探测中…'
              : workerStatus.data?.ok
                ? ` 已连通（${workerStatus.data.url}）`
                : ` ${workerStatus.data?.note || '未启用'}`}
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
              workerStatus.data?.ok
                ? 'border-success/35 bg-success-soft text-success'
                : 'border-line bg-surface text-muted'
            }`}
          >
            {workerStatus.data?.ok ? '在线' : '离线 / 未启用'}
          </span>
          {workerStatus.data?.ok ? (
            <span
              className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                workerStatus.data.worker?.sketchupRunning
                  ? 'border-success/35 bg-success-soft text-success'
                  : 'border-warning/35 bg-warning-soft text-warning'
              }`}
            >
              {workerStatus.data.worker?.sketchupRunning ? 'SketchUp 2022 就绪' : 'SketchUp 未启动'}
            </span>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            disabled={workerStatus.isFetching}
            onClick={() => void workerStatus.refetch()}
          >
            {workerStatus.isFetching ? '探测中…' : '刷新探测'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => navigate({ name: 'settings', section: 'system' })}
          >
            配置 Worker →
          </Button>
        </div>
      </div>

      <div className="grid gap-2">
        <Textarea
          aria-label="模型读回 JSON"
          rows={4}
          placeholder='粘贴 SketchUp / Rhino / Worker 读回的 JSON（数组，或包含 readback / components 字段的对象）…'
          value={readbackText}
          onChange={(e) => setReadbackText(e.target.value)}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-faint">
            提示：命名/属性/材质差异仅记警告；缺失、多出、超差全部计入需重画比例。
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={!hasMassing || !readbackText.trim() || verifyMutation.isPending}
            onClick={submitReadback}
          >
            {verifyMutation.isPending ? '回校中…' : '运行六项判据回校'}
          </Button>
        </div>
        {parseErr ? <div className="text-xs text-danger">{parseErr}</div> : null}
      </div>

      {verifyMutation.error ? <ErrorNote error={verifyMutation.error} /> : null}
      {dispatchMutation.error ? <ErrorNote error={dispatchMutation.error} /> : null}

      {result && !result.ok ? (
        <Callout tone="warn" title="未完成回校">
          {result.note}
        </Callout>
      ) : null}

      {result && result.ok ? (
        <div className="grid gap-3">
          <Callout
            tone={
              result.report.verdict === 'fail'
                ? 'error'
                : result.report.verdict === 'warn'
                  ? 'warn'
                  : 'ok'
            }
            title={`总判定：${result.report.verdict.toUpperCase()} · 阶段状态：${result.escalation.stageStatus}`}
          >
            <span>{result.report.reason}</span>
            {result.escalation.autoDeepenPaused ? (
              <span className="ml-2 font-semibold">（连续失败已熔断暂停自动深化）</span>
            ) : null}
          </Callout>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-muted">
                <tr className="border-b border-line">
                  <th className="py-1.5 pr-2 font-medium">#</th>
                  <th className="py-1.5 pr-2 font-medium">判据</th>
                  <th className="py-1.5 pr-2 font-medium">冻结列</th>
                  <th className="py-1.5 pr-2 font-medium">当前列</th>
                  <th className="py-1.5 pr-2 font-medium">实测 / 期望</th>
                  <th className="py-1.5 font-medium">差值 / 说明</th>
                </tr>
              </thead>
              <tbody>
                {result.report.frozen.criteria.map((fc, idx) => {
                  const cc = result.report.current.criteria[idx]!;
                  return (
                    <tr key={fc.key} className="border-b border-line/60">
                      <td className="num py-1.5 pr-2 text-faint">{fc.index}</td>
                      <td className="py-1.5 pr-2 text-ink">{fc.label}</td>
                      <td
                        className={`py-1.5 pr-2 font-medium ${fc.pass ? 'text-success' : 'text-danger'}`}
                      >
                        {fc.pass ? 'PASS' : 'FAIL'}
                      </td>
                      <td
                        className={`py-1.5 pr-2 font-medium ${cc.pass ? 'text-success' : 'text-danger'}`}
                      >
                        {cc.pass ? 'PASS' : 'FAIL'}
                      </td>
                      <td className="num py-1.5 pr-2 text-muted">
                        {cc.actual} / {cc.expected}
                      </td>
                      <td className="py-1.5 text-muted">
                        {cc.delta} · {cc.note}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
            <span>
              容差快照：面积 ±{result.report.thresholds.areaPct}% / 层高 ±
              {result.report.thresholds.heightPct}% / 覆盖率 ±
              {result.report.thresholds.coveragePct}% / 标高 ±
              {result.report.thresholds.elevationMm} mm / 需重画 ≤
              {result.report.thresholds.redrawPct}%
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {result.report.warningCount > 0 ? (
                <Button size="sm" variant="ghost" onClick={() => setShowWarnings((v) => !v)}>
                  {showWarnings ? '收起警告' : `查看警告（${result.report.warningCount}）`}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  downloadTextFile(
                    result.markdown,
                    `backcheck-report-${projectId}.md`,
                    'text/markdown;charset=utf-8',
                  )
                }
              >
                下载回校报告 (.MD)
              </Button>
              {result.escalation.manualWorkOrderMd ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    downloadTextFile(
                      result.escalation.manualWorkOrderMd,
                      `manual-work-order-${projectId}.md`,
                      'text/markdown;charset=utf-8',
                    )
                  }
                >
                  下载人工作业单 (.MD)
                </Button>
              ) : null}
            </div>
          </div>

          {showWarnings && result.report.warningCount > 0 ? (
            <ul className="grid gap-1 rounded-lg border border-warning/35 bg-warning-soft p-3 text-[11px] text-warning">
              {result.report.warningsPreview.map((w, i) => (
                <li key={i}>• {w}</li>
              ))}
              {result.report.warningsOverflow > 0 ? (
                <li className="font-semibold">还有 {result.report.warningsOverflow} 条</li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}
    </Pane>
  );
}
