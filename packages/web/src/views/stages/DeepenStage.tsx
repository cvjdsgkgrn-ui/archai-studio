import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StageWorkbench } from '../../components/AdaptiveLayout.js';
import { Button } from '../../components/Button.js';
import { Callout } from '../../components/Callout.js';
import { ErrorNote } from '../../components/ErrorNote.js';
import { useWorkspaceUi } from '../../components/Notifications.js';
import { api } from '../../lib/api.js';
import { openAgentDrawerWithPrompt } from '../../lib/agent-stage-prompts.js';
import {
  useCreateMassing,
  useCreateZoning,
  useMassings,
  useOverview,
  useProject,
  useSite,
  useUpdateProject,
  useZonings,
} from '../../lib/queries.js';
import { navigate } from '../../lib/router.js';
import {
  buildBackcheckFixPrompt,
  criterionKey,
  measuredPayload,
  parseColumnGrid,
  type CheckRead,
  type ChecklistRead,
  type DeepenRead,
  type HistoryRead,
} from './deepen/deepen-types.js';
import { DeepenChecklistPane } from './deepen/DeepenChecklistPane.js';
import { DeepenHistoryPane } from './deepen/DeepenHistoryPane.js';
import { DeepenInstructionPane } from './deepen/DeepenInstructionPane.js';
import { DeepenToolbarPane } from './deepen/DeepenToolbarPane.js';
import { FloorPlanStudio } from './deepen/FloorPlanStudio.js';

/** 深化：说明、接口状态、回校判定与成果包下载。 */
export function DeepenStage({ projectId }: { projectId: number }) {
  const { notify } = useWorkspaceUi();
  const project = useProject(projectId);
  const site = useSite(projectId);
  const zonings = useZonings(projectId);
  const massings = useMassings(projectId);
  const overview = useOverview(projectId);
  const createZoning = useCreateZoning(projectId);
  const createMassing = useCreateMassing(projectId);
  const updateProject = useUpdateProject();
  const latestMassing = massings.data?.[0] ?? null;

  /** 柱网跨度（米），默认 8×8，与后端 core 的默认值一致。 */
  const [gridX, setGridX] = useState('8');
  const [gridY, setGridY] = useState('8');
  const [syncingUpstream, setSyncingUpstream] = useState(false);
  const grid = parseColumnGrid(gridX, gridY);
  // 合法才拼查询串；缓存键也带上柱网，改了柱网必须重新取，不能吃旧缓存。
  const gridKey = grid ? `${grid.x},${grid.y}` : 'default';
  const gridQuery = grid ? `?columnGrid=${gridKey}` : '';

  const deepen = useQuery({
    queryKey: ['deepen', projectId, gridKey],
    queryFn: () => api.get<DeepenRead>(`/projects/${projectId}/deepen${gridQuery}`),
  });

  const checklistQuery = useQuery({
    queryKey: ['deepen-checklist', projectId, gridKey],
    queryFn: () => api.get<ChecklistRead>(`/projects/${projectId}/deepen/checklist${gridQuery}`),
  });

  const checklistRead = checklistQuery.data;

  /** 实测值按判据 key 存，值为 undefined 表示没量/没填。 */
  const [measured, setMeasured] = useState<Record<string, number | undefined>>({});

  const criteria = checklistRead && checklistRead.ok ? checklistRead.criteria : [];
  const hasMeasured = criteria.some(
    (criterion, index) => measured[criterionKey(criterion, index)] !== undefined,
  );

  const queryClient = useQueryClient();

  /** 提交实测值换回校结论；判定只发生在后端，前端不算。 */
  const check = useMutation({
    mutationFn: () =>
      api.post<CheckRead>(`/projects/${projectId}/deepen/check`, {
        measured: measuredPayload(criteria, measured),
        // 判定必须和清单用同一套柱网，否则期望值对不上，整表会假性不通过。
        columnGrid: grid ? gridKey : undefined,
      }),
    onSuccess: () => {
      // 判定落档后历史与阶段同步状态均可能变化，一并刷新。
      void queryClient.invalidateQueries({ queryKey: ['deepen-history', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['overview', projectId] });
    },
  });

  const checkRead = check.data;
  const failedLabels = new Set(
    checkRead && checkRead.ok
      ? checkRead.rows.filter((row) => row.verdict === 'fail').map((row) => row.label)
      : [],
  );

  const historyQuery = useQuery({
    queryKey: ['deepen-history', projectId],
    queryFn: () => api.get<HistoryRead>(`/projects/${projectId}/deepen/check-history`),
  });

  const staleDeepen = overview.data?.stale?.deepen;
  const staleMassing = overview.data?.stale?.massing;
  const staleZoning = overview.data?.stale?.zoning;
  const hasZoning = (zonings.data?.length ?? 0) > 0;
  const hasMassing = Boolean(latestMassing);

  const refreshDeepen = () => {
    void queryClient.invalidateQueries({ queryKey: ['deepen', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['deepen-checklist', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['deepen-history', projectId] });
    void queryClient.invalidateQueries({ queryKey: ['overview', projectId] });
    notify({ tone: 'ok', title: '已刷新深化指令与回校清单' });
  };

  const syncUpstreamAndRefresh = async () => {
    setSyncingUpstream(true);
    try {
      let targetZoningId: number | null = null;
      if (staleZoning || !hasZoning) {
        const baseSiteData = { ...(project.data?.site_data ?? {}) } as Record<string, unknown>;
        if (site.data && site.data.boundary.length >= 3) {
          delete baseSiteData.width;
          delete baseSiteData.depth;
          delete baseSiteData.area;
        }
        const nextZoning = await createZoning.mutateAsync({
          brief: project.data?.brief ?? '',
          site: project.data?.site ?? '',
          site_data: baseSiteData,
          name: '',
        });
        targetZoningId = nextZoning.id;
      }
      if (staleMassing || staleZoning || !hasMassing || targetZoningId !== null) {
        await createMassing.mutateAsync({ zoning_id: targetZoningId });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['deepen', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['deepen-checklist', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['deepen-history', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['overview', projectId] }),
      ]);
      notify({ tone: 'ok', title: '已同步上游并刷新深化指令' });
    } catch {
      // 错误由 createZoning.error / createMassing.error 展示
    } finally {
      setSyncingUpstream(false);
    }
  };

  const jumpToMassing = () => navigate({ name: 'project', projectId, stage: 'massing' });

  const askAgentFixBackcheck = () => {
    const prompt = buildBackcheckFixPrompt(checkRead, gridKey, latestMassing?.id ?? null);
    if (prompt) openAgentDrawerWithPrompt(prompt, { autoRun: true });
  };

  const busySync = syncingUpstream || createZoning.isPending || createMassing.isPending;

  return (
    <StageWorkbench
      storageKey="deepen-history"
      supportingTitle="判定历史"
      enableShortcut
      toolbar={
        <DeepenToolbarPane
          projectId={projectId}
          gridX={gridX}
          gridY={gridY}
          gridValid={Boolean(grid)}
          gridQuery={gridQuery}
          site={site.data}
          latestMassing={latestMassing}
          onGridXChange={setGridX}
          onGridYChange={setGridY}
          onJumpToMassing={jumpToMassing}
        />
      }
      primary={
        <div className="flex min-w-0 flex-col gap-4">
          {staleDeepen ? (
            <Callout tone="warn" title="上游设计条件或体块已更新，当前深化与回校可能已过期">
              <span>{staleDeepen.reasons.join('；')}</span>
              <span className="ml-2 inline-flex flex-wrap items-center gap-2 align-middle">
                {staleMassing || staleZoning ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => void syncUpstreamAndRefresh()}
                    disabled={busySync}
                  >
                    {busySync ? '同步中…' : '一键同步上游并刷新深化'}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant={staleMassing || staleZoning ? 'secondary' : 'primary'}
                  onClick={refreshDeepen}
                  disabled={busySync}
                >
                  刷新深化指令
                </Button>
                <Button size="sm" variant="secondary" onClick={jumpToMassing}>
                  回体块调整 →
                </Button>
              </span>
            </Callout>
          ) : null}
          {createZoning.error ? <ErrorNote error={createZoning.error} /> : null}
          {createMassing.error ? <ErrorNote error={createMassing.error} /> : null}
          <FloorPlanStudio
            project={project.data}
            latestMassing={latestMassing}
            gridX={grid?.x ?? 8}
            gridY={grid?.y ?? 8}
            saving={updateProject.isPending}
            onSaveFloorPlan={(floorPlan) => {
              updateProject.mutate(
                {
                  id: projectId,
                  patch: {
                    site_data: {
                      ...(project.data?.site_data ?? {}),
                      floorPlan,
                    },
                  },
                },
                {
                  onSuccess: () => notify({ tone: 'ok', title: '已保存平面剖切与参数化构件' }),
                },
              );
            }}
          />
          <DeepenInstructionPane
            isLoading={deepen.isLoading}
            read={deepen.data}
            error={deepen.error}
            hasMassing={hasMassing}
            hasZoning={hasZoning}
            syncingUpstream={busySync}
            onQuickGenerateUpstream={() => void syncUpstreamAndRefresh()}
            onJumpToMassing={jumpToMassing}
          />
          <DeepenChecklistPane
            isLoading={checklistQuery.isLoading}
            checklistRead={checklistRead}
            checklistError={checklistQuery.error}
            criteria={criteria}
            measured={measured}
            hasMeasured={hasMeasured}
            checkPending={check.isPending}
            checkRead={checkRead}
            checkError={check.error}
            failedLabels={failedLabels}
            onMeasuredChange={(key, value) =>
              setMeasured((prev) => ({ ...prev, [key]: value }))
            }
            onApplyMeasuredPatch={(patch) => setMeasured((prev) => ({ ...prev, ...patch }))}
            onSubmitCheck={() => check.mutate()}
            onAskAgentFix={
              checkRead?.ok && checkRead.summary.fail > 0 ? askAgentFixBackcheck : undefined
            }
            onJumpToMassing={jumpToMassing}
          />
        </div>
      }
      supporting={
        <DeepenHistoryPane
          isLoading={historyQuery.isLoading}
          historyRead={historyQuery.data}
          error={historyQuery.error}
        />
      }
    />
  );
}
