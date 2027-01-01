import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { STAGES, countCompleted, polygonArea } from '@archai/core';
import { api } from '../../lib/api.js';
import {
  isAgentDrawerOpen,
  subscribeAgentOpenState,
  toggleAgentDrawer,
} from '../../lib/agent-stage-prompts.js';
import {
  isMemoDrawerOpen,
  subscribeMemoOpenState,
  toggleMemoDrawer,
} from '../../lib/memo-drawer.js';
import { hasInsetTitleBar } from '../../lib/platform.js';
import { useOptionalQueryClient, useProjects } from '../../lib/queries.js';
import { navigate } from '../../lib/router.js';
import { SPINE_STAGE_KEYS } from '../../lib/stage-groups.js';
import { applyTheme } from '../../lib/theme.js';
import type { Massing, Project, ProjectOverview, Site } from '../../lib/types.js';
import { isNonSpatialStage, NON_SPATIAL_STAGE_KEYS } from '../../lib/workspace-drawer.js';
import { IconSearch, IconSparkles } from '../Icons.js';
import { useWorkspaceUi } from '../Notifications.js';

export interface WorkspaceTopPillsProps {
  projectId: number;
  stage: string;
  project: Project | undefined;
  overview: ProjectOverview | undefined;
  site: Site | undefined;
  latestMassing: Massing | null;
  drawerOpen: boolean;
  onToggleDrawer: () => void;
}

function ChevronSwitchIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d="m8 9 4-4 4 4M8 15l4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d="M3.5 7.5A2 2 0 0 1 5.5 5.5h4l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function NoteIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v9.5L15.5 20H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M8 9.5h8M8 13.5h5M15 20v-4.5h5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SunIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <circle cx="12" cy="12" r="4" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M12 2.5v2.5M12 19v2.5M4.93 4.93l1.77 1.77M17.3 17.3l1.77 1.77M2.5 12H5M19 12h2.5M4.93 19.07l1.77-1.77M17.3 6.7l1.77-1.77"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <path
        d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SettingsGearIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="shrink-0">
      <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
      <path
        d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatArea(area: number): string {
  return Math.round(area).toLocaleString('en-US');
}

function computeWorkspaceMetrics(site: Site | undefined, latestMassing: Massing | null) {
  let siteArea = 0;
  if (site && Number.isFinite(site.area) && site.area > 0) {
    siteArea = site.area;
  } else if (site?.boundary && site.boundary.length >= 3) {
    siteArea = polygonArea(site.boundary);
  } else if (latestMassing?.rules?.site?.area && latestMassing.rules.site.area > 0) {
    siteArea = latestMassing.rules.site.area;
  } else if (
    latestMassing?.rules?.site?.width &&
    latestMassing?.rules?.site?.depth &&
    latestMassing.rules.site.width > 0 &&
    latestMassing.rules.site.depth > 0
  ) {
    siteArea = latestMassing.rules.site.width * latestMassing.rules.site.depth;
  }

  if (!latestMassing) {
    return {
      siteArea: siteArea > 0 ? siteArea : null,
      gfa: null,
      far: null,
      maxHeight: null,
      coverage: null,
    };
  }

  const gfa =
    Number.isFinite(latestMassing.total_floor_area) && latestMassing.total_floor_area > 0
      ? latestMassing.total_floor_area
      : Number.isFinite(latestMassing.rules?.summary?.gfa) && (latestMassing.rules?.summary?.gfa ?? 0) > 0
        ? latestMassing.rules.summary!.gfa!
        : 0;

  const far =
    siteArea > 0 && gfa > 0
      ? gfa / siteArea
      : Number.isFinite(latestMassing.rules?.summary?.far) && (latestMassing.rules?.summary?.far ?? 0) > 0
        ? latestMassing.rules.summary!.far!
        : null;

  let maxHeight = 0;
  if (latestMassing.blocks?.length) {
    for (const block of latestMassing.blocks) {
      const blockH =
        (Number.isFinite(block.mH) && block.mH > 0
          ? block.mH
          : (block.layers ?? 0) * (block.floorH ?? 0)) +
        (Number.isFinite(block.baseElev) ? block.baseElev : 0);
      if (blockH > maxHeight) maxHeight = blockH;
    }
  }
  if (maxHeight <= 0 && Number.isFinite(latestMassing.rules?.summary?.maxHeight)) {
    maxHeight = latestMassing.rules?.summary?.maxHeight ?? 0;
  }

  let footprint =
    Number.isFinite(latestMassing.rules?.summary?.footprint) &&
    (latestMassing.rules?.summary?.footprint ?? 0) > 0
      ? latestMassing.rules.summary!.footprint!
      : 0;
  if (footprint <= 0 && latestMassing.blocks?.length) {
    for (const block of latestMassing.blocks) {
      if (block.polygon && block.polygon.length >= 3) {
        footprint += polygonArea(block.polygon);
      } else if (block.mW > 0 && block.mD > 0) {
        footprint += block.mW * block.mD;
      }
    }
  }

  const coverage = siteArea > 0 && footprint > 0 ? Math.round((footprint / siteArea) * 100) : null;

  return {
    siteArea: siteArea > 0 ? siteArea : null,
    gfa: gfa > 0 ? gfa : null,
    far,
    maxHeight: maxHeight > 0 ? maxHeight : null,
    coverage,
  };
}

/**
 * Fused Master 顶部 3 枚轻浮胶囊栏（全单行、1440px 零折行）。
 *
 * - 左胶囊：品牌返回 + 项目切换弹层 + ⌘K 命令面板
 * - 中胶囊：确定性实时指标（用地 / GFA / FAR / 最高 / 密度）+ 主干进度 + 待同步跳转
 * - 右胶囊：资料抽屉 + 备忘录 + Agent 弹窗 + 浅/深主题切换 + 设置
 */
export function WorkspaceTopPills({
  projectId,
  stage,
  project,
  overview,
  site,
  latestMassing,
  drawerOpen,
  onToggleDrawer,
}: WorkspaceTopPillsProps) {
  const qc = useOptionalQueryClient();
  const projects = useProjects();
  const { setPaletteOpen } = useWorkspaceUi();

  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [agentOpen, setAgentOpen] = useState(isAgentDrawerOpen);
  const [memoOpen, setMemoOpen] = useState(isMemoDrawerOpen);
  const [isDark, setIsDark] = useState(
    () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark',
  );
  const switcherRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeAgentOpenState(setAgentOpen), []);
  useEffect(() => subscribeMemoOpenState(setMemoOpen), []);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const sync = () => setIsDark(document.documentElement.dataset.theme === 'dark');
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!switcherOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!switcherRef.current?.contains(event.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSwitcherOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [switcherOpen]);

  const toggleTheme = () => {
    const next = isDark ? 'light' : 'dark';
    applyTheme(next);
    setIsDark(next === 'dark');
    void api
      .put('/settings', { ui: { theme: next } })
      .then(() => qc?.invalidateQueries({ queryKey: ['settings'] }))
      .catch(() => {});
  };

  const metrics = useMemo(() => computeWorkspaceMetrics(site, latestMassing), [site, latestMassing]);

  const spineCompleted = countCompleted(
    SPINE_STAGE_KEYS.map((key) => overview?.stages?.[key] ?? 'pending'),
  );
  const staleStages = useMemo(
    () => STAGES.filter((item) => Boolean(overview?.stale?.[item.key])),
    [overview?.stale],
  );
  const staleCount = staleStages.length;
  const projectCode = `P-${String(projectId).padStart(2, '0')}`;
  const drawerActive = drawerOpen || isNonSpatialStage(stage);

  const dragRegionStyle = { WebkitAppRegion: 'drag' } as CSSProperties;
  const noDragStyle = { WebkitAppRegion: 'no-drag' } as CSSProperties;

  return (
    <header
      style={dragRegionStyle}
      className={`sticky top-0 z-30 flex items-center justify-between gap-2.5 px-4 ${
        hasInsetTitleBar ? 'pb-1.5 pt-9' : 'pb-1.5 pt-3'
      }`}
    >
      {/* 左悬浮胶囊：品牌回列表 + 项目切换 + ⌘K */}
      <div
        ref={switcherRef}
        style={noDragStyle}
        className="relative flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface/95 px-2.5 py-1 shadow-pill backdrop-blur"
      >
        <button
          type="button"
          aria-label="回到项目列表"
          title="回到项目列表"
          onClick={() => navigate({ name: 'projects' })}
          className="num grid h-6 w-6 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-surface transition-transform hover:scale-105 active:scale-95"
        >
          A
        </button>

        <button
          type="button"
          aria-expanded={switcherOpen}
          aria-haspopup="menu"
          title="切换当前项目"
          onClick={() => setSwitcherOpen((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-full px-1.5 py-0.5 text-[12px] font-semibold text-ink transition-colors hover:bg-surface-2 hover:text-terracotta"
        >
          <span className="max-w-[160px] truncate">{project?.name ?? '读取中…'}</span>
          <span className="num text-[11px] font-semibold text-terracotta">{projectCode}</span>
          <span className="text-faint">
            <ChevronSwitchIcon />
          </span>
        </button>

        <span aria-hidden="true" className="mx-0.5 h-3.5 w-px bg-line" />

        <button
          type="button"
          aria-label="打开命令面板"
          title="命令面板与全局搜索 (⌘K)"
          onClick={() => setPaletteOpen(true)}
          className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <IconSearch size={12} className="text-muted" />
          <kbd className="num rounded bg-surface-2 px-1 py-0.5 text-[10px] font-medium text-muted">
            ⌘K
          </kbd>
        </button>

        {switcherOpen ? (
          <div
            role="menu"
            aria-label="切换项目"
            className="absolute left-0 top-11 z-40 w-64 rounded-2xl border border-line bg-surface p-2 text-ink shadow-float"
          >
            <div className="px-2 pb-1.5 pt-0.5 text-[10px] font-semibold tracking-wider text-faint">
              切换项目
            </div>
            <div className="max-h-60 overflow-auto">
              {projects.isPending ? (
                <div className="px-2 py-3 text-center text-[11.5px] text-faint">加载项目列表…</div>
              ) : projects.data?.length ? (
                <ul className="grid gap-0.5">
                  {projects.data.map((item) => {
                    const active = item.id === projectId;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setSwitcherOpen(false);
                            navigate({ name: 'project', projectId: item.id, stage });
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12px] transition-colors ${
                            active
                              ? 'bg-accent-soft font-semibold text-ink'
                              : 'text-muted hover:bg-surface-2 hover:text-ink'
                          }`}
                        >
                          <span className="truncate">{item.name}</span>
                          <span className="num shrink-0 text-[10.5px] text-terracotta">
                            P-{String(item.id).padStart(2, '0')}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="px-2 py-3 text-center text-[11.5px] text-faint">暂无其他项目</div>
              )}
            </div>
            <div className="mt-1.5 border-t border-line pt-1.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setSwitcherOpen(false);
                  navigate({ name: 'projects' });
                }}
                className="w-full rounded-lg px-2 py-1.5 text-left text-[11.5px] font-medium text-muted transition-colors hover:bg-surface-2 hover:text-ink"
              >
                查看全部项目 →
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {/* 居中弹性拖拽区 + 中悬浮胶囊：确定性核心指标 + 主干进度 + 待同步 */}
      <div data-tauri-drag-region className="hidden min-w-2 flex-1 self-stretch md:block" />

      <div
        style={noDragStyle}
        aria-label="项目核心指标"
        className="hidden min-w-0 items-center gap-2.5 whitespace-nowrap rounded-full border border-line bg-surface/95 px-3.5 py-1 text-[11.5px] text-ink shadow-pill backdrop-blur md:flex"
      >
        {metrics.siteArea !== null ? (
          <span className="inline-flex items-baseline gap-1">
            <span className="text-[10.5px] text-faint">用地</span>
            <span className="num font-semibold">{formatArea(metrics.siteArea)} ㎡</span>
          </span>
        ) : null}

        {metrics.gfa !== null ? (
          <span className="inline-flex items-baseline gap-1">
            <span className="text-[10.5px] text-faint">GFA</span>
            <span className="num font-semibold">{formatArea(metrics.gfa)} ㎡</span>
          </span>
        ) : null}

        {metrics.far !== null ? (
          <span className="inline-flex items-baseline gap-1">
            <span className="text-[10.5px] text-faint">FAR</span>
            <span className="num font-semibold text-success">{metrics.far.toFixed(2)}</span>
          </span>
        ) : null}

        {metrics.maxHeight !== null ? (
          <span className="hidden items-baseline gap-1 xl:inline-flex">
            <span className="text-[10.5px] text-faint">最高</span>
            <span className="num font-semibold">{metrics.maxHeight.toFixed(1)} m</span>
          </span>
        ) : null}

        {metrics.coverage !== null ? (
          <span className="hidden items-baseline gap-1 xl:inline-flex">
            <span className="text-[10.5px] text-faint">密度</span>
            <span className="num font-semibold">{metrics.coverage}%</span>
          </span>
        ) : null}

        {metrics.siteArea !== null || metrics.gfa !== null ? (
          <span aria-hidden="true" className="h-3.5 w-px bg-line" />
        ) : null}

        <span className="num text-[11px] font-medium text-muted">
          主干 {spineCompleted}/{SPINE_STAGE_KEYS.length}
        </span>

        {staleCount > 0 ? (
          <button
            type="button"
            onClick={() => {
              const target = staleStages[0]?.key ?? stage;
              navigate({ name: 'project', projectId, stage: target });
            }}
            title={`跳转至待同步阶段：${staleStages.map((s) => s.label).join('、')}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning-soft px-2 py-0.5 text-[11px] font-medium text-warning transition-colors hover:border-warning/60"
          >
            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-warning" />
            <span className="num">{staleCount} 项待同步</span>
          </button>
        ) : null}
      </div>

      <div data-tauri-drag-region className="min-w-2 flex-1 self-stretch" />

      {/* 右悬浮胶囊：资料抽屉 + 备忘录 + Agent + 主题切换 + 设置 */}
      <div
        style={noDragStyle}
        className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-line bg-surface/95 px-1.5 py-1 shadow-pill backdrop-blur"
      >
        <button
          type="button"
          aria-label="切换方案资料抽屉"
          aria-pressed={drawerOpen}
          title={drawerOpen ? '收起方案资料抽屉 (⌘\\)' : '展开方案资料抽屉 (⌘\\)'}
          onClick={onToggleDrawer}
          className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11.5px] transition-colors ${
            drawerActive
              ? 'border-terracotta/30 bg-terracotta-soft font-semibold text-terracotta'
              : 'border-transparent font-medium text-muted hover:bg-surface-2 hover:text-ink'
          }`}
        >
          <FolderIcon />
          <span>资料抽屉</span>
          <span className="num text-[10px] font-semibold opacity-90">
            {NON_SPATIAL_STAGE_KEYS.length}
          </span>
        </button>

        <button
          type="button"
          aria-label="打开备忘录"
          aria-pressed={memoOpen}
          title="项目备忘录（⌘↵）"
          onClick={toggleMemoDrawer}
          className={`inline-flex h-7 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
            memoOpen
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-transparent text-muted hover:bg-surface-2 hover:text-ink'
          }`}
        >
          <NoteIcon />
          <span className="hidden sm:inline">备忘录</span>
        </button>

        <button
          type="button"
          aria-label="打开 Agent 弹窗"
          aria-pressed={agentOpen}
          title="Agent 助手（⌘J）"
          onClick={toggleAgentDrawer}
          className={`inline-flex h-7 items-center gap-1 rounded-full bg-accent px-3 text-[11.5px] font-medium text-surface transition-all hover:bg-accent-strong ${
            agentOpen ? 'ring-2 ring-accent/35' : ''
          }`}
        >
          <IconSparkles size={12} />
          <span>Agent</span>
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? '切换到浅色模式' : '切换到深色模式'}
          title={isDark ? '切换到浅色（米黄纸面）' : '切换到深色（暗色 HUD）'}
          className="grid h-7 w-7 place-items-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          {isDark ? <SunIcon /> : <MoonIcon />}
        </button>

        <button
          type="button"
          onClick={() => navigate({ name: 'settings' })}
          aria-label="打开设置"
          title="工作台设置"
          className="grid h-7 w-7 place-items-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-ink"
        >
          <SettingsGearIcon />
        </button>
      </div>
    </header>
  );
}
