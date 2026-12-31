import { useEffect, useState } from 'react';
import { STAGES } from '@archai/core';
import { Callout } from '../components/Callout.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { StaleSyncButton } from '../components/StaleSyncButton.js';
import { UpstreamContextBar } from '../components/UpstreamContextBar.js';
import { LinkedElevationPip } from '../components/workspace/LinkedElevationPip.js';
import { LinkedPlanPip } from '../components/workspace/LinkedPlanPip.js';
import { MaterialDrawerOverlay } from '../components/workspace/MaterialDrawerOverlay.js';
import { SpatialModeDock } from '../components/workspace/SpatialModeDock.js';
import { WorkspaceTopPills } from '../components/workspace/WorkspaceTopPills.js';
import type { FloorPlanModel } from '../lib/floor-plan-model.js';
import {
  useMassings,
  useOverview,
  useProject,
  useSite,
  useStyles,
  useZonings,
} from '../lib/queries.js';
import { navigate, projectPath, rememberStage } from '../lib/router.js';
import { useLayoutShortcut } from '../lib/usePaneLayout.js';
import {
  isMaterialDrawerOpen,
  isNonSpatialStage,
  isSpatialStage,
  lastSpatialStage,
  rememberSpatialStage,
  setMaterialDrawerOpen,
  subscribeMaterialDrawer,
  toggleMaterialDrawer,
} from '../lib/workspace-drawer.js';
import { STAGE_VIEWS } from './stages/registry.js';

/** 自带专属上游串联同步提醒条的阶段；壳层不再重复渲染通用过期 Callout。 */
const SELF_MANAGED_STALE_STAGES = new Set(['zoning', 'massing', 'deepen']);

export function ProjectView({ projectId, stage }: { projectId: number; stage: string }) {
  const project = useProject(projectId);
  const overview = useOverview(projectId);
  const site = useSite(projectId);
  const zonings = useZonings(projectId);
  const massings = useMassings(projectId);
  const styles = useStyles(projectId);

  const [drawerOpen, setDrawerOpen] = useState(isMaterialDrawerOpen);

  useEffect(() => subscribeMaterialDrawer(setDrawerOpen), []);

  useLayoutShortcut('\\', toggleMaterialDrawer, true);

  // 记住用户停在哪个阶段以及最近的空间画布阶段：切走再回来应该回到原处
  useEffect(() => {
    rememberStage(projectId, stage);
    if (isSpatialStage(stage)) {
      rememberSpatialStage(projectId, stage);
    }
  }, [projectId, stage]);

  const known = STAGES.find((s) => s.key === stage);
  const StageBody = STAGE_VIEWS[stage];
  const activeSpatialStage = isSpatialStage(stage) ? stage : lastSpatialStage(projectId);

  const latestZoning = zonings.data
    ? (zonings.data[0] ?? null)
    : (overview.data?.latest?.zoning ?? null);
  const latestMassing = massings.data
    ? (massings.data[0] ?? null)
    : (overview.data?.latest?.massing ?? null);
  const latestStyle = styles.data
    ? (styles.data[0] ?? null)
    : (overview.data?.latest?.style ?? null);
  const floorPlan = (project.data?.site_data?.floorPlan as FloorPlanModel | undefined) ?? null;

  const staleInfo = overview.data?.stale?.[stage];
  const showGenericStaleBanner = Boolean(staleInfo && !SELF_MANAGED_STALE_STAGES.has(stage));

  const staleBanner =
    showGenericStaleBanner && staleInfo ? (
      <div className="mb-2">
        <Callout tone="warn" title="上游数据已更新，当前阶段产物待同步">
          <span>
            触发原因：{staleInfo.reasons.join('、')}。建议重新生成或复核当前阶段。
          </span>
          {staleInfo.upstream.length ? (
            <span className="ml-2 inline-flex flex-wrap items-center gap-2">
              {staleInfo.upstream.map((upKey) => {
                const upStage = STAGES.find((s) => s.key === upKey);
                if (!upStage) return null;
                return (
                  <a
                    key={upKey}
                    href={projectPath(projectId, upKey)}
                    className="font-medium underline hover:text-ink"
                  >
                    查看 {upStage.index}. {upStage.label}
                  </a>
                );
              })}
            </span>
          ) : null}
          <StaleSyncButton projectId={projectId} stage={stage} />
        </Callout>
      </div>
    ) : null;

  const stageElement = StageBody ? (
    <StageBody projectId={projectId} />
  ) : (
    <ErrorNote error={new Error(`阶段「${stage}」还没有界面`)} />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <WorkspaceTopPills
        projectId={projectId}
        stage={stage}
        project={project.data}
        overview={overview.data}
        site={site.data}
        latestMassing={latestMassing}
        drawerOpen={drawerOpen}
        onToggleDrawer={toggleMaterialDrawer}
      />

      {project.error ? (
        <main className="mx-auto w-full max-w-[960px] flex-1 px-4 py-8 sm:px-6">
          <ErrorNote error={project.error} />
          <a href="#/" className="mt-4 inline-block text-[12px] text-accent hover:underline">
            ← 返回项目列表
          </a>
        </main>
      ) : !known ? (
        <main className="mx-auto w-full max-w-[960px] flex-1 px-4 py-8 sm:px-6">
          <ErrorNote
            error={
              new Error(`未知阶段「${stage}」，可用：${STAGES.map((s) => s.key).join('、')}`)
            }
          />
        </main>
      ) : isNonSpatialStage(stage) ? (
        <>
          <main className="min-w-0 flex-1">
            <MaterialDrawerOverlay
              projectId={projectId}
              activeStage={stage}
              lastSpatialStage={activeSpatialStage}
              open={true}
              onClose={() => navigate({ name: 'project', projectId, stage: activeSpatialStage })}
              done={overview.data?.stages}
              stale={overview.data?.stale}
              counts={overview.data?.counts}
            >
              {staleBanner}
              {stageElement}
            </MaterialDrawerOverlay>
          </main>
          <SpatialModeDock
            projectId={projectId}
            activeStage={stage}
            lastSpatialStage={activeSpatialStage}
            done={overview.data?.stages}
            stale={overview.data?.stale}
          />
        </>
      ) : (
        <>
          {drawerOpen ? (
            <aside
              aria-label="空间辅助联动栏"
              className="fixed left-4 top-[62px] bottom-3.5 z-20 hidden w-[212px] flex-col gap-2.5 overflow-y-auto lg:flex"
            >
              <MaterialDrawerOverlay
                embedded
                projectId={projectId}
                activeStage={stage}
                lastSpatialStage={activeSpatialStage}
                open={true}
                onClose={() => setMaterialDrawerOpen(false)}
                done={overview.data?.stages}
                stale={overview.data?.stale}
                counts={overview.data?.counts}
              />
              <LinkedPlanPip
                key="rail"
                layout="rail"
                projectId={projectId}
                stage={stage}
                site={site.data}
                latestZoning={latestZoning}
                latestMassing={latestMassing}
                floorPlan={floorPlan}
              />
              <LinkedElevationPip
                key="rail"
                layout="rail"
                projectId={projectId}
                stage={stage}
                project={project.data}
                latestMassing={latestMassing}
                latestStyle={latestStyle}
                floorPlan={floorPlan}
              />
            </aside>
          ) : null}

          <main
            className={`min-w-0 flex-1 px-3 pb-24 pt-2 sm:px-4 ${
              drawerOpen ? 'lg:pl-[236px]' : ''
            }`}
          >
            <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-2">
              <UpstreamContextBar
                projectId={projectId}
                stage={stage}
                overview={overview.data}
                onlyWhenStale
              />
              {staleBanner}
              {stageElement}
            </div>
          </main>

          {!drawerOpen ? (
            <>
              <LinkedPlanPip
                key="floating"
                layout="floating"
                defaultMinimized
                projectId={projectId}
                stage={stage}
                site={site.data}
                latestZoning={latestZoning}
                latestMassing={latestMassing}
                floorPlan={floorPlan}
              />
              <LinkedElevationPip
                key="floating"
                layout="floating"
                defaultMinimized
                projectId={projectId}
                stage={stage}
                project={project.data}
                latestMassing={latestMassing}
                latestStyle={latestStyle}
                floorPlan={floorPlan}
              />
            </>
          ) : null}

          <SpatialModeDock
            projectId={projectId}
            activeStage={stage}
            lastSpatialStage={activeSpatialStage}
            done={overview.data?.stages}
            stale={overview.data?.stale}
          />
        </>
      )}
    </div>
  );
}
