import { zoneExceedsSite } from '@archai/core';
import { useEffect, useMemo, useRef, useState } from 'react';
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
 * 阶段 05 · 平面分区工作台（画布优先布局）：
 * - 顶部方案条：快速切换不同布局策略与历史版本，支持单版生成与 3 版方案比选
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
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const { askConfirm, dialog } = useConfirmDialog();

  useEffect(() => {
    if (!moreMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [moreMenuOpen]);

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
      notify({ tone: 'ok', title: '已生成 3 版不同布局策略，可在顶部切换对比' });
    } finally {
      setComparingMulti(false);
    }
  };

  const editing = Boolean(activeZoning && editingId === activeZoning.id);

  // ── 中央主画布（取消常驻 224px 左侧方案栏，多版方案时以顶部胶囊切换） ──
  const primaryStudio = (
    <div className="grid min-w-0 gap-2">
      {zonings.isPending ? (
        <p className="py-12 text-center text-sm text-faint">读取中…</p>
      ) : zonings.error ? (
        <ErrorNote error={zonings.error} />
      ) : !activeZoning ? (
        <Pane role="supporting">
          <Empty>还没有分区。点上面的「生成一版」。</Empty>
          <div className="grid gap-1 border-t border-line px-4 py-3">
            <p className="text-[11px] text-muted">先生成：上面的「生成一版」会自动承接任务书与第 4 阶段决策生成平面分区。</p>
            <p className="text-[11px] text-muted">多方案比选：点上方「比选 3 版」可一次生成聚落街巷、错落院落、沿街带状三套布局。</p>
          </div>
        </Pane>
      ) : (
        <Pane
          role="primary"
          className="!overflow-visible"
          title={
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span>{activeZoning.name}</span>
              <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[10px] font-medium text-muted">
                {STRATEGY_BADGE[activeZoning.strategy] ?? activeZoning.strategy ?? '规则排布'}
              </span>
              {zonesOutsidePoly > 0 ? (
                <span className="text-[11px] font-medium text-warning">⚠ {zonesOutsidePoly} 越界</span>
              ) : null}
              <span className="num text-[11px] font-normal text-muted">
                {activeZoning.zone_count} 个分区 · 基地 {activeZoning.site_w}×{activeZoning.site_d} m
              </span>
            </div>
          }
          actions={
            <>
              {zonesOutsidePoly > 0 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label="让 Agent 优化越界"
                  onClick={() =>
                    openAgentDrawerWithPrompt(
                      `分区方案「${activeZoning.name}」有 ${zonesOutsidePoly} 个功能区越出场地红线，请结合场地边界与任务书重新排布功能分区并核对面积预算`,
                      { autoRun: true },
                    )
                  }
                >
                  优化越界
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
                variant={editing ? 'primary' : undefined}
                onClick={() => setEditingId(editing ? null : activeZoning.id)}
              >
                {editing ? '收起' : '编辑'}
              </Button>
              <div ref={moreMenuRef} className="relative">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="更多分区操作"
                  aria-expanded={moreMenuOpen}
                  onClick={() => setMoreMenuOpen((v) => !v)}
                >
                  ···
                </Button>
                {moreMenuOpen ? (
                  <div
                    role="menu"
                    className="absolute right-0 top-[calc(100%+4px)] z-30 w-36 rounded-xl border border-line bg-surface p-1 shadow-float"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        download(fileUrl.zoningSvg(activeZoning.id), `zoning-${activeZoning.id}.svg`);
                      }}
                      className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-ink hover:bg-surface-2"
                    >
                      导出 SVG
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={duplicate.isPending}
                      onClick={() => {
                        setMoreMenuOpen(false);
                        duplicate.mutate(activeZoning.id, {
                          onSuccess: (dup) => {
                            if (dup?.id) setSelectedId(dup.id);
                            notify({ tone: 'ok', title: `已复制分区「${activeZoning.name}」` });
                          },
                        });
                      }}
                      className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-ink hover:bg-surface-2 disabled:opacity-50"
                    >
                      复制
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={async () => {
                        setMoreMenuOpen(false);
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
                      className="flex w-full items-center rounded-md px-2.5 py-1.5 text-left text-[11.5px] text-danger hover:bg-danger-soft"
                    >
                      删除
                    </button>
                  </div>
                ) : null}
              </div>
            </>
          }
          bodyClassName="grid gap-2.5 p-3"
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
    <div className="grid w-full min-w-0 gap-2.5">
      {/* 顶部紧凑单行工作台条：模式切换 + 策略 + 生成 + 比选 + 多版胶囊 */}
      <div className="grid gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 shadow-card">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="分区工作模式"
            className="flex items-center rounded-lg border border-line bg-surface-2 p-0.5 text-[11px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={workspaceMode === 'plan'}
              onClick={() => setWorkspaceMode('plan')}
              className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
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
              aria-label="泡泡图推敲"
              aria-selected={workspaceMode === 'bubble'}
              onClick={() => setWorkspaceMode('bubble')}
              className={`rounded-md px-2 py-0.5 font-medium transition-colors ${
                workspaceMode === 'bubble'
                  ? 'bg-surface text-ink shadow-card'
                  : 'text-muted hover:text-ink'
              }`}
            >
              泡泡图
            </button>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            {workspaceMode === 'plan' ? (
              <>
                <select
                  aria-label="布局策略"
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value)}
                  className="h-7 rounded-lg border border-line bg-surface-2/60 px-2 text-[11px] text-ink outline-none focus:border-accent"
                >
                  {STRATEGY_OPTIONS.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <Button variant="primary" size="sm" onClick={generate} disabled={create.isPending}>
                  {create.isPending ? '生成中…' : '生成一版'}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void generateMultiCompare()}
                  disabled={comparingMulti || create.isPending}
                >
                  {comparingMulti ? '生成中…' : '比选 3 版'}
                </Button>
              </>
            ) : null}
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="分区名（可选）"
              maxLength={80}
              className="h-7 max-w-[136px] text-[11px]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:ml-auto">
            {site.data ? (
              <>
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
              aria-label="说明"
              aria-expanded={showInfo}
              title="查看分区阶段说明"
              className="grid h-6 w-6 place-items-center rounded-full border border-line bg-surface-2 text-[11px] font-semibold text-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              ?
            </button>
          </div>
        </div>

        {zoningList.length >= 2 && workspaceMode === 'plan' ? (
          <div className="flex flex-wrap items-center gap-1 border-t border-line pt-1.5">
            <span className="mr-1 text-[10.5px] font-medium text-muted">方案({zoningList.length})</span>
            {zoningList.map((z) => {
              const selected = activeZoning?.id === z.id;
              const out =
                siteBoundary && siteBoundary.length >= 3
                  ? z.zones.filter((zone) => zoneExceedsSite(zone, siteBoundary, siteHoles)).length
                  : 0;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(z.id);
                    if (editingId !== z.id) setEditingId(null);
                  }}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors ${
                    selected
                      ? 'border-accent bg-accent text-surface shadow-sm'
                      : 'border-line bg-surface-2/60 text-ink hover:border-accent/45 hover:bg-accent-soft/40'
                  }`}
                >
                  <span className="max-w-[130px] truncate">{z.name}</span>
                  <span className={`num text-[9.5px] ${selected ? 'text-surface/80' : 'text-muted'}`}>
                    {z.zone_count}区
                  </span>
                  {out > 0 ? <span className="text-[9.5px] text-warning">⚠</span> : null}
                </button>
              );
            })}
          </div>
        ) : null}

        {showInfo ? (
          <div className="border-t border-line pt-1.5 text-[11px] leading-relaxed text-muted">
            {site.data ? (
              <span className="mr-2 font-medium text-ink">
                场地 {site.data.area} ㎡ · {site.data.boundary.length} 点{areaMatch ? '（面积一致）' : ''}。
              </span>
            ) : null}
            自动承接场地红线/内洞、任务书面积与第 4 阶段决策；支持「聚落街巷 / 错落院落 / 任务书排布」或一次生成 3 版方案比选。
            类型表：{(meta.data?.zoneKinds ?? []).map((k) => k.label).join(' / ') || '…'}。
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
