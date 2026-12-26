import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StageWorkbench } from '../../components/AdaptiveLayout.js';
import { api } from '../../lib/api.js';
import { useMassings, useSite } from '../../lib/queries.js';
import {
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

/** 深化：说明、接口状态、回校判定与成果包下载。 */
export function DeepenStage({ projectId }: { projectId: number }) {
  const site = useSite(projectId);
  const massings = useMassings(projectId);
  const latestMassing = massings.data?.[0] ?? null;

  /** 柱网跨度（米），默认 8×8，与后端 core 的默认值一致。 */
  const [gridX, setGridX] = useState('8');
  const [gridY, setGridY] = useState('8');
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
        />
      }
      primary={
        <div className="flex min-w-0 flex-col gap-4">
          <DeepenInstructionPane
            isLoading={deepen.isLoading}
            read={deepen.data}
            error={deepen.error}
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
