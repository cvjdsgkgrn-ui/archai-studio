import { zoneExceedsSite } from '@archai/core';
import { useMemo, useState } from 'react';
import { Pane, SupportingPaneLayout } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Empty } from '../../components/Card.js';
import { Callout } from '../../components/Callout.js';
import { useConfirmDialog } from '../../components/ConfirmDialog.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { Input, Label } from '../../components/Field.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { ZoneCanvas } from '../../components/ZoneCanvas.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import {
  useCreateMassing,
  useCreateZoning,
  useDeleteZoning,
  useDuplicateZoning,
  useMeta,
  useOverview,
  useProject,
  useSite,
  useUpdateZoning,
  useZonings,
} from '../../lib/queries.js';
import { download, fileUrl } from '../../lib/api.js';
import { navigate } from '../../lib/router.js';
import type { Zone, Zoning } from '../../lib/types.js';
import { zoneRect } from '../../lib/zone-geometry.js';
import { ZoneEditor } from './ZoneEditor.js';
import { AreaBudgetPanel } from './zoning/AreaBudgetPanel.js';
import { BubbleDiagramEditor } from './zoning/BubbleDiagramEditor.js';

/** 分区矩形越出场地外接框的容差（米）。 */
const BOX_TOL_M = 0.01;

const STRATEGY_OPTIONS = [
  { key: 'auto', label: '自动承接' },
  { key: 'cluster', label: '聚落街巷（留白）' },
  { key: 'campus', label: '错落院落（不规则）' },
  { key: 'brief', label: '任务书精准排布' },
  { key: 'atrium', label: '中庭串联' },
  { key: 'courtyard', label: '院落围合' },
  { key: 'linear', label: '沿街带状' },
] as const;

const STRATEGY_BADGE: Record<string, string> = {
  rule: '规则排布',
  brief: '任务书排布',
  atrium: '中庭串联',
  courtyard: '院落围合',
  linear: '沿街带状',
  cluster: '聚落街巷',
  campus: '错落院落',
  concept: '骨架概念',
  bubble: '泡泡图规划',
};

/** 场地边界的外接框；没有顶点时返回 null。只比范围，不判合规。 */
function boundaryBox(boundary: { x: number; y: number }[]) {
  if (!boundary.length) return null;
  return boundary.reduce(
    (box, p) => ({
      minX: Math.min(box.minX, p.x),
      maxX: Math.max(box.maxX, p.x),
      minY: Math.min(box.minY, p.y),
      maxY: Math.max(box.maxY, p.y),
    }),
    { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity },
  );
}

/** 一版分区的面积汇总：合计、开放/路网留白与最大区。 */
function ZoneTally({ zones, siteArea }: { zones: Zone[]; siteArea?: number }) {
  const { total, largest } = zones.reduce(
    (acc, zone) => ({
      total: acc.total + zone.area,
      largest: !acc.largest || zone.area > acc.largest.area ? zone : acc.largest,
    }),
    { total: 0, largest: null as Zone | null },
  );
  const openArea = siteArea && siteArea > 0 ? Math.max(0, Math.round(siteArea - total)) : null;
  const openPct = siteArea && siteArea > 0 ? Math.max(0, Math.round((1 - total / siteArea) * 100)) : null;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-[11px] text-muted">
      <span>
        共 <strong className="num font-semibold text-ink">{zones.length}</strong> 区
      </span>
      <span>
        合计 <strong className="num font-semibold text-ink">{Math.round(total)}</strong> m²
      </span>
      {openArea !== null && openPct !== null ? (
        <span>
          开放/路网留白 <strong className="num font-semibold text-ink">{openArea}</strong> m²（{openPct}%）
        </span>
      ) : null}
      <span>
        最大 <strong className="font-semibold text-ink">{largest ? largest.label : '—'}</strong>{' '}
        <span className="num">{Math.round(largest ? largest.area : 0)}</span> m²
      </span>
    </div>
  );
}

/**
 * 阶段 05 · 平面分区工作台（三区画布优先布局）：
 * - 左侧方案栏：快速切换不同布局策略与历史版本
 * - 中央主画布：全尺寸查看 / 拖拽编辑当前选中分区
 * - 右侧检查器：任务书目标面积 vs 实际分区对账 + 规划指标估算 + 第 4 阶段决策约束核查
 */
export function ZoningStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const site = useSite(projectId);
  const zonings = useZonings(projectId);
  const overview = useOverview(projectId);
  const meta = useMeta();
  const staleZoning = overview.data?.stale?.zoning;
  const create = useCreateZoning(projectId);
  const createMassing = useCreateMassing(projectId);
  const updateZoning = useUpdateZoning(projectId);
  const remove = useDeleteZoning(projectId);
  const duplicate = useDuplicateZoning(projectId);

  const [workspaceMode, setWorkspaceMode] = useState<'plan' | 'bubble'>('plan');
  const [name, setName] = useState('');
  const [strategy, setStrategy] = useState<string>('auto');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [liftingId, setLiftingId] = useState<number | null>(null);
  const [comparingMulti, setComparingMulti] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const { askConfirm, dialog } = useConfirmDialog();

  const zoningList = zonings.data ?? [];

  const activeZoning: Zoning | null = useMemo(() => {
    if (zoningList.length === 0) return null;
    if (selectedId !== null) {
      const found = zoningList.find((z) => z.id === selectedId);
      if (found) return found;
    }
    return zoningList[0] ?? null;
  }, [zoningList, selectedId]);

  const liftToMassing = (z: Zoning) => {
    setLiftingId(z.id);
    createMassing.mutate(
      { zoning_id: z.id },
      {
        onSuccess: () => {
          setLiftingId(null);
          notify({ tone: 'ok', title: `已由分区「${z.name}」生成体块` });
          navigate({ name: 'project', projectId, stage: 'massing' });
        },
        onError: () => setLiftingId(null),
      },
    );
  };

  // 只读比对：当前激活分区与第 1 阶段场地面积/红线关系
  const siteAreaRounded = site.data ? Math.round(site.data.area) : null;
  const zoningAreaRounded = activeZoning ? Math.round(activeZoning.site_area) : null;
  const areaKnown = siteAreaRounded !== null && zoningAreaRounded !== null;
  const areaMatch = areaKnown && siteAreaRounded === zoningAreaRounded;
  const areaMismatch = areaKnown && siteAreaRounded !== zoningAreaRounded;

  const siteBox = site.data ? boundaryBox(site.data.boundary) : null;
  const zonesOutsideBox =
    siteBox && activeZoning
      ? activeZoning.zones.filter((z) => {
          const r = zoneRect(z, activeZoning.site_w, activeZoning.site_d);
          return (
            r.x < siteBox.minX - BOX_TOL_M ||
            r.x + r.w > siteBox.maxX + BOX_TOL_M ||
            r.y < siteBox.minY - BOX_TOL_M ||
            r.y + r.h > siteBox.maxY + BOX_TOL_M
          );
        }).length
      : 0;

  const siteBoundary = site.data?.boundary ?? null;
  const siteHoles = site.data?.holes ?? [];
  const zonesOutsidePoly =
    siteBoundary && activeZoning && siteBoundary.length >= 3
      ? activeZoning.zones.filter((z) => zoneExceedsSite(z, siteBoundary, siteHoles)).length
      : 0;

  const buildPayload = (stratOverride?: string, customName?: string) => {
    const baseSiteData = { ...(project.data?.site_data ?? {}) } as Record<string, unknown>;
    if (site.data && site.data.boundary.length >= 3) {
      delete baseSiteData.width;
      delete baseSiteData.depth;
      delete baseSiteData.area;
    }
    const chosenStrat = stratOverride ?? strategy;
    return {
      brief: project.data?.brief ?? '',
      site: project.data?.site ?? '',
      site_data: baseSiteData,
      name: customName ?? name,
      ...(chosenStrat && chosenStrat !== 'auto' ? { strategy: chosenStrat } : {}),
    };
  };

  const generate = () => {
    create.mutate(buildPayload(), {
      onSuccess: (created) => {
        setName('');
        if (created?.id) setSelectedId(created.id);
        notify({ tone: 'ok', title: '已生成一版新分区' });
      },
    });
  };

  const generateMultiCompare = async () => {
    if (comparingMulti || create.isPending) return;
    setComparingMulti(true);
    try {
      const variants = [
        { key: 'cluster', title: '方案比选 · 聚落街巷（留白）' },
        { key: 'campus', title: '方案比选 · 错落院落（不规则）' },
        { key: 'linear', title: '方案比选 · 沿街带状' },
      ];
      let latestId: number | null = null;
      for (const v of variants) {
        const created = await create.mutateAsync(buildPayload(v.key, v.title));
        if (created?.id) latestId = created.id;
      }
      if (latestId) setSelectedId(latestId);
      notify({ tone: 'ok', title: '已生成 3 版不同布局策略，可在左侧切换对比' });
    } finally {
      setComparingMulti(false);
    }
  };

  const editing = Boolean(activeZoning && editingId === activeZoning.id);

  // ── 左侧方案栏 + 中央主画布 ──
  const primaryStudio = (
    <div className="grid min-w-0 gap-3 lg:grid-cols-[224px_minmax(0,1fr)] lg:items-start">
      {/* 左侧分区方案列表 */}
      <aside className="grid gap-2 rounded-xl border border-line bg-surface p-2.5 shadow-card">
        <div className="flex items-center justify-between px-1">
          <span className="eyebrow">分区方案（{zoningList.length}）</span>
          <button
            type="button"
            onClick={() => void generateMultiCompare()}
            disabled={comparingMulti || create.isPending}
            className="text-[10.5px] font-medium text-accent hover:underline disabled:opacity-50"
          >
            {comparingMulti ? '生成中…' : '比选 3 版'}
          </button>
        </div>

        {zonings.isPending ? (
          <p className="py-6 text-center text-xs text-faint">读取中…</p>
        ) : zoningList.length === 0 ? (
          <p className="rounded-lg bg-surface-2/60 px-2.5 py-4 text-center text-[11px] leading-relaxed text-muted">
            暂无分区，在上方选择策略并点击「生成一版」。
          </p>
        ) : (
          <div className="grid max-h-[540px] gap-1.5 overflow-y-auto pr-0.5">
            {zoningList.map((z) => {
              const selected = activeZoning?.id === z.id;
              const out =
                siteBoundary && siteBoundary.length >= 3
                  ? z.zones.filter((zone) => zoneExceedsSite(zone, siteBoundary, siteHoles)).length
                  : 0;
              const totalArea = Math.round(z.zones.reduce((s, item) => s + item.area, 0));
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(z.id);
                    if (editingId !== z.id) setEditingId(null);
                  }}
                  className={`grid gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? 'border-accent/50 bg-accent-soft/50 text-ink'
                      : 'border-transparent bg-surface-2/40 text-muted hover:border-line hover:bg-surface-2 hover:text-ink'
                  }`}
                >
                  <div className="line-clamp-2 text-xs font-medium leading-snug text-ink">
                    {z.name}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    <span className="rounded bg-surface px-1.5 py-0.5 text-muted">
                      {STRATEGY_BADGE[z.strategy] ?? z.strategy ?? '规则'}
                    </span>
                    {out > 0 ? (
                      <span className="rounded bg-warning-soft px-1 py-0.5 font-medium text-warning">
                        ⚠ {out}
                      </span>
                    ) : null}
                    <span className="num ml-auto text-faint">
                      {z.zone_count}区 · {totalArea}㎡
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </aside>

      {/* 中央主画布 */}
      {zonings.isPending ? (
        <p className="py-12 text-center text-sm text-faint">读取中…</p>
      ) : zonings.error ? (
        <ErrorNote error={zonings.error} />
      ) : !activeZoning ? (
        <Pane role="supporting">
          <Empty>还没有分区。点上面的「生成一版」。</Empty>
          <div className="grid gap-1 border-t border-line px-4 py-3">
            <p className="text-[11px] text-muted">先生成：上面的「生成一版」会自动承接任务书与第 4 阶段决策生成平面分区。</p>
            <p className="text-[11px] text-muted">多方案比选：点左侧「比选 3 版」可一次生成中庭串联、院落围合、沿街带状三套布局。</p>
          </div>
        </Pane>
      ) : (
        <Pane
          role="primary"
          eyebrow={editing ? '编辑模式 · 主画布 + 检查器' : `分区方案 · ${STRATEGY_BADGE[activeZoning.strategy] ?? activeZoning.strategy ?? '规则排布'}`}
          title={
            <>
              {activeZoning.name}
              {zonesOutsidePoly > 0 ? (
                <span className="ml-2 text-[11px] text-warning">⚠ {zonesOutsidePoly} 越界</span>
              ) : null}
            </>
          }
          note={`${activeZoning.zone_count} 个分区 · 基地 ${activeZoning.site_w}×${activeZoning.site_d} m · ${activeZoning.site_area} ㎡ · revision ${activeZoning.revision}`}
          actions={
            <>
              {zonesOutsidePoly > 0 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    openAgentDrawerWithPrompt(
                      `分区方案「${activeZoning.name}」有 ${zonesOutsidePoly} 个功能区越出场地红线，请结合场地边界与任务书重新排布功能分区并核对面积预算`,
                      { autoRun: true },
                    )
                  }
                >
                  让 Agent 优化越界
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="primary"
                onClick={() => liftToMassing(activeZoning)}
                disabled={createMassing.isPending}
              >
                {liftingId === activeZoning.id ? '生成中…' : '生成体块 →'}
              </Button>
              <Button
                size="sm"
                onClick={() => download(fileUrl.zoningSvg(activeZoning.id), `zoning-${activeZoning.id}.svg`)}
              >
                导出 SVG
              </Button>
              <Button
                size="sm"
                onClick={() =>
                  duplicate.mutate(activeZoning.id, {
                    onSuccess: (dup) => {
                      if (dup?.id) setSelectedId(dup.id);
                      notify({ tone: 'ok', title: `已复制分区「${activeZoning.name}」` });
                    },
                  })
                }
                disabled={duplicate.isPending}
              >
                复制
              </Button>
              <Button
                size="sm"
                variant={editing ? 'primary' : undefined}
                onClick={() => setEditingId(editing ? null : activeZoning.id)}
              >
                {editing ? '收起' : '编辑'}
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={async () => {
                  const ok = await askConfirm({
                    title: '删除分区',
                    message: `删除分区「${activeZoning.name}」？`,
                    confirmLabel: '删除',
                  });
                  if (ok) {
                    remove.mutate(activeZoning.id, {
                      onSuccess: () => {
                        if (selectedId === activeZoning.id) setSelectedId(null);
                        if (editingId === activeZoning.id) setEditingId(null);
                        notify({ tone: 'ok', title: `已删除分区「${activeZoning.name}」` });
                      },
                    });
                  }
                }}
              >
                删除
              </Button>
            </>
          }
          bodyClassName="grid gap-3.5 p-4"
        >
          {editing ? null : <ZoneTally zones={activeZoning.zones} siteArea={activeZoning.site_area} />}
          {editing ? (
            <ZoneEditor
              zoning={activeZoning}
              projectId={projectId}
              kindOptions={meta.data?.zoneKinds ?? []}
              siteBoundary={site.data ? site.data.boundary : undefined}
              siteHoles={site.data ? site.data.holes : undefined}
            />
          ) : (
            <ZoneCanvas
              zones={activeZoning.zones}
              siteW={activeZoning.site_w}
              siteD={activeZoning.site_d}
              siteArea={activeZoning.site_area}
              siteBoundary={site.data ? site.data.boundary : undefined}
              siteHoles={site.data ? site.data.holes : undefined}
              readOnly
            />
          )}
          {/* 仅当存在真实重叠时提示旧版示意图告警，开放街巷/留白布局不误报 */}
          {activeZoning.legacy_note && activeZoning.legacy_note.includes('重叠') ? (
            <Callout tone="warn">{activeZoning.legacy_note}</Callout>
          ) : null}
          {activeZoning.analysis ? (
            <div className="rounded-lg border border-line bg-surface-2/50 px-3.5 py-2.5">
              <Label>布局分析与承接说明</Label>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">{activeZoning.analysis}</p>
            </div>
          ) : null}
        </Pane>
      )}
    </div>
  );

  const bubbleSiteW = Number(activeZoning?.site_w) || Number(project.data?.site_data?.width) || 80;
  const bubbleSiteD = Number(activeZoning?.site_d) || Number(project.data?.site_data?.depth) || 60;
  const bubbleSiteArea = Number(site.data?.area) || Number(activeZoning?.site_area) || Number(project.data?.site_data?.area) || bubbleSiteW * bubbleSiteD;

  const bubbleStudio = (
    <BubbleDiagramEditor
      project={project.data}
      activeZoning={activeZoning}
      siteW={bubbleSiteW}
      siteD={bubbleSiteD}
      siteArea={bubbleSiteArea}
      siteBoundary={site.data ? site.data.boundary : undefined}
      generating={create.isPending}
      onGenerateFromBubbles={({ zones, programBindings, analysis, bubbleDiagram }) => {
        const basePayload = buildPayload('bubble', name || '泡泡图规划分区');
        create.mutate(
          {
            ...basePayload,
            strategy: 'bubble',
            zones,
            analysis,
            program_bindings: programBindings,
            site_data: {
              ...(basePayload.site_data ?? {}),
              bubbleDiagram,
            },
          },
          {
            onSuccess: (created) => {
              setName('');
              if (created?.id) setSelectedId(created.id);
              setWorkspaceMode('plan');
              notify({ tone: 'ok', title: '已按功能泡泡图生成平面分区' });
            },
          },
        );
      }}
    />
  );

  return (
    <div className="grid w-full min-w-0 gap-3.5">
      {/* 顶部紧凑工作台条：模式切换 + 策略选择 + 生成 + 场地状态 */}
      <div className="grid gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="分区工作模式"
            className="flex items-center rounded-lg border border-line bg-surface-2 p-0.5 text-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={workspaceMode === 'plan'}
              onClick={() => setWorkspaceMode('plan')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                workspaceMode === 'plan'
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-muted hover:text-ink'
              }`}
            >
              平面分区
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={workspaceMode === 'bubble'}
              onClick={() => setWorkspaceMode('bubble')}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                workspaceMode === 'bubble'
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-muted hover:text-ink'
              }`}
            >
              泡泡图推敲
            </button>
          </div>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:max-w-2xl">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="分区名（可留空）"
              maxLength={80}
              className="max-w-[190px]"
            />
            {workspaceMode === 'plan' ? (
              <>
                <select
                  aria-label="布局策略"
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value)}
                  className="h-8 rounded-lg border border-line bg-surface-2/60 px-2.5 text-xs text-ink outline-none focus:border-accent"
                >
                  {STRATEGY_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      策略：{opt.label}
                    </option>
                  ))}
                </select>
                <Button variant="primary" size="sm" onClick={generate} disabled={create.isPending}>
                  {create.isPending ? '生成中…' : '生成一版'}
                </Button>
              </>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:ml-auto">
            {site.data ? (
              <>
                <span className="text-muted">
                  场地 <strong className="num font-medium text-ink">{site.data.area}</strong> ㎡ ·{' '}
                  <span className="num">{site.data.boundary.length}</span> 点
                  {areaMatch ? ' · 面积一致' : ''}
                </span>
                {areaMismatch ? (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-warning">
                    场地 {siteAreaRounded} ㎡ ≠ 分区 {zoningAreaRounded} ㎡
                  </span>
                ) : null}
                {zonesOutsideBox > 0 ? (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-warning">
                    {zonesOutsideBox} 区超外接框
                  </span>
                ) : null}
                {zonesOutsidePoly ? (
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-warning">
                    {zonesOutsidePoly} 区越界
                  </span>
                ) : null}
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              aria-expanded={showInfo}
              className="rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink"
            >
              {showInfo ? '收起说明' : '说明'}
            </button>
          </div>
        </div>

        {showInfo ? (
          <div className="border-t border-line pt-2 text-[11.5px] leading-relaxed text-muted">
            自动承接第 1 阶段红线/内洞、第 2 阶段结构化任务书功能面积与第 4 阶段锁定决策；支持一键切换「任务书精准排布 / 中庭串联 / 院落围合 / 沿街带状」或一次生成 3 版方案对比。
            类型表：{(meta.data?.zoneKinds ?? []).map((k) => k.label).join(' / ') || '…'}。面积与容积率为几何估算值，不构成规范合规判定。
          </div>
        ) : null}

        {create.error ? <ErrorNote error={create.error} /> : null}
      </div>

      {staleZoning && zoningList.length > 0 ? (
        <Callout tone="warn" title="上游场地或任务书已更新，当前分区可能已过期">
          <span>{staleZoning.reasons.join('；')}</span>
          <span className="ml-2 inline-flex flex-wrap items-center gap-2 align-middle">
            <Button size="sm" variant="primary" onClick={generate} disabled={create.isPending}>
              {create.isPending ? '重算中…' : '按最新条件重算分区'}
            </Button>
          </span>
        </Callout>
      ) : null}

      <SupportingPaneLayout
        primary={workspaceMode === 'bubble' ? bubbleStudio : primaryStudio}
        supporting={
          <AreaBudgetPanel
            project={project.data}
            zoning={activeZoning}
            savingBindings={updateZoning.isPending}
            onSaveBindings={(nextBindings) => {
              if (!activeZoning) return;
              updateZoning.mutate(
                { id: activeZoning.id, patch: { program_bindings: nextBindings } },
                { onSuccess: () => notify({ tone: 'ok', title: '已更新任务书功能绑定' }) },
              );
            }}
          />
        }
        supportingTitle="面积对账与决策核查"
        storageKey="zoning-studio-inspector"
        defaultSupportingWidth={320}
        minSupportingWidth={268}
        maxSupportingWidth={420}
        stickySupporting
        enableShortcut
      />

      {createMassing.error ? <ErrorNote error={createMassing.error} /> : null}
      {remove.error ? <ErrorNote error={remove.error} /> : null}
      {duplicate.error ? <ErrorNote error={duplicate.error} /> : null}
      {dialog}
    </div>
  );
}
