import { useQueryClient } from '@tanstack/react-query';
import { Button } from './Button.js';
import { useWorkspaceUi } from './Notifications.js';
import { useCreateMassing, useCreateZoning, useProject, useSite } from '../lib/queries.js';

const SYNCABLE_STAGES = new Set(['zoning', 'massing', 'deepen']);

const ACTION_LABEL: Record<string, string> = {
  zoning: '按最新上游重算分区',
  massing: '按最新上游重算体块',
  deepen: '刷新深化校验',
};

/**
 * 过期警告条内的「按最新上游重算」动作按钮。
 *
 * 独立封装避免 ProjectView 直接依赖 useQueryClient（保留其轻量渲染边界），
 * 并复用各阶段现有的确定性生成接口，不在前端伪造任何几何或面积结果。
 */
export function StaleSyncButton({ projectId, stage }: { projectId: number; stage: string }) {
  const { notify } = useWorkspaceUi();
  const qc = useQueryClient();
  const project = useProject(projectId);
  const site = useSite(projectId);
  const createZoning = useCreateZoning(projectId);
  const createMassing = useCreateMassing(projectId);

  if (!SYNCABLE_STAGES.has(stage)) return null;

  const isPending = createZoning.isPending || createMassing.isPending;
  const error = createZoning.error ?? createMassing.error;

  const handleSync = () => {
    if (stage === 'zoning') {
      const baseSiteData = { ...(project.data?.site_data ?? {}) } as Record<string, unknown>;
      if (site.data && site.data.boundary.length >= 3) {
        delete baseSiteData.width;
        delete baseSiteData.depth;
        delete baseSiteData.area;
      }
      createZoning.mutate(
        {
          brief: project.data?.brief ?? '',
          site: project.data?.site ?? '',
          site_data: baseSiteData,
          name: '',
        },
        {
          onSuccess: () => {
            notify({ tone: 'ok', title: '已按最新上游重算一版分区' });
          },
        },
      );
      return;
    }

    if (stage === 'massing') {
      createMassing.mutate(
        { zoning_id: null },
        {
          onSuccess: () => {
            notify({ tone: 'ok', title: '已按最新上游重算一版体块' });
          },
        },
      );
      return;
    }

    if (stage === 'deepen') {
      void qc.invalidateQueries({ queryKey: ['deepen', projectId] });
      void qc.invalidateQueries({ queryKey: ['deepen-checklist', projectId] });
      void qc.invalidateQueries({ queryKey: ['deepen-history', projectId] });
      void qc.invalidateQueries({ queryKey: ['overview', projectId] });
      notify({ tone: 'ok', title: '已刷新深化校验上下文' });
    }
  };

  return (
    <span className="ml-2 inline-flex flex-wrap items-center gap-2 align-middle">
      <Button size="sm" variant="primary" onClick={handleSync} disabled={isPending}>
        {isPending ? '重算中…' : ACTION_LABEL[stage]}
      </Button>
      {error ? (
        <span className="text-[11px] text-danger">
          重算失败：{error instanceof Error ? error.message : String(error)}
        </span>
      ) : null}
    </span>
  );
}
