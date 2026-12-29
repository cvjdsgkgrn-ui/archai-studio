import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { Project } from '../lib/types.js';
import { ProjectView } from './ProjectView.js';

// 视图只读 queries 的两个钩子；打桩后不需要 QueryClientProvider。
const mocks = vi.hoisted(() => ({
  useProject: vi.fn(),
  useOverview: vi.fn(),
}));

vi.mock('../lib/queries.js', () => ({
  useProject: mocks.useProject,
  useOverview: mocks.useOverview,
}));

// Stage 组件各自带真实查询与画布，全部换成占位；本测试只关心 STAGE_VIEWS 选中了哪一个。
vi.mock('./stages/BriefStage.js', () => ({ BriefStage: () => <div>stage-brief</div> }));
vi.mock('./stages/CasesStage.js', () => ({ CasesStage: () => <div>stage-cases</div> }));
vi.mock('./stages/DebateStage.js', () => ({ DebateStage: () => <div>stage-debate</div> }));
vi.mock('./stages/ZoningStage.js', () => ({ ZoningStage: () => <div>stage-zoning</div> }));
vi.mock('./stages/MassingStage.js', () => ({ MassingStage: () => <div>stage-massing</div> }));
vi.mock('./stages/StyleStage.js', () => ({ StyleStage: () => <div>stage-style</div> }));
vi.mock('./stages/ChainStage.js', () => ({ ChainStage: () => <div>stage-chain</div> }));
vi.mock('./stages/AssetsStage.js', () => ({ AssetsStage: () => <div>stage-assets</div> }));
vi.mock('./stages/DeepenStage.js', () => ({ DeepenStage: () => <div>stage-deepen</div> }));
vi.mock('./stages/SiteStage.js', () => ({ SiteStage: () => <div>stage-site</div> }));
vi.mock('../components/StaleSyncButton.js', () => ({
  StaleSyncButton: ({ stage }: { stage: string }) => <button type="button">sync-{stage}</button>,
}));

function makeProject(over: Partial<Project> & Pick<Project, 'id' | 'name'>): Project {
  return {
    brief: null,
    site: null,
    site_data: {},
    archived: null,
    created_at: '2026-12-01T02:00:00.000Z',
    updated_at: '2026-12-10T02:00:00.000Z',
    case_count: 0,
    zoning_count: 0,
    image_count: 0,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.useProject.mockReturnValue({
    data: makeProject({ id: 1, name: '苏州独墅湖美术馆' }),
    isPending: false,
    error: null,
  });
  mocks.useOverview.mockReturnValue({
    data: { project_id: 1, stages: {} },
    isPending: false,
    error: null,
  });
});

describe('ProjectView 的阶段选择', () => {
  it('stage 为 brief 时渲染 BriefStage', () => {
    render(<ProjectView projectId={1} stage="brief" />);

    expect(screen.getByText('stage-brief')).toBeInTheDocument();
    expect(screen.queryByText('stage-deepen')).not.toBeInTheDocument();
  });

  it('stage 为 deepen 时渲染 DeepenStage', () => {
    render(<ProjectView projectId={1} stage="deepen" />);

    expect(screen.getByText('stage-deepen')).toBeInTheDocument();
    expect(screen.queryByText('stage-brief')).not.toBeInTheDocument();
  });

  it('stage 为 site 时渲染 SiteStage', () => {
    render(<ProjectView projectId={1} stage="site" />);

    expect(screen.getByText('stage-site')).toBeInTheDocument();
  });

  it('未知 stage 走兜底：显示「未知阶段」错误，不渲染任何 Stage 组件', () => {
    render(<ProjectView projectId={1} stage="nope" />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('未知阶段「nope」');
    // STAGE_KEYS 第一位是 site，兜底提示的可用列表必须以它开头。
    const availability = (alert.textContent ?? '').split('可用：')[1] ?? '';
    expect(availability.startsWith('site')).toBe(true);
    expect(screen.queryByText(/^stage-/)).not.toBeInTheDocument();
  });

  it('阶段导航给出上一阶段与下一阶段链接，首阶段没有上一阶段', () => {
    const first = render(<ProjectView projectId={1} stage="brief" />);
    const briefNav = screen.getByRole('navigation', { name: '阶段导航' });
    expect(within(briefNav).getByRole('link', { name: '← 上一阶段 · 场地' })).toBeInTheDocument();
    expect(within(briefNav).getByRole('link', { name: '下一阶段 · 案例 →' })).toBeInTheDocument();
    first.unmount();

    render(<ProjectView projectId={1} stage="site" />);
    const siteNav = screen.getByRole('navigation', { name: '阶段导航' });
    expect(within(siteNav).queryByRole('link', { name: /上一阶段/ })).not.toBeInTheDocument();
    expect(within(siteNav).getByRole('link', { name: '下一阶段 · 任务书 →' })).toBeInTheDocument();
  });

  it('工作台界面与 Agent 解耦，不内嵌 Agent 快捷推演条或协助按钮', () => {
    render(<ProjectView projectId={1} stage="massing" />);

    expect(screen.queryByRole('button', { name: /让 Agent 协助/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('本阶段 Agent 快捷推演')).not.toBeInTheDocument();
  });

  it('当前阶段存在上游过期变更时展示待同步提醒条与上游阶段跳转链接', () => {
    mocks.useOverview.mockReturnValue({
      data: {
        project_id: 1,
        stages: { site: 'done', massing: 'needs-human' },
        stale: {
          massing: { reasons: ['场地红线已更新'], upstream: ['site'] },
        },
      },
      isPending: false,
      error: null,
    });
    render(<ProjectView projectId={1} stage="massing" />);

    expect(screen.getByText('上游数据已更新，当前阶段产物待同步')).toBeInTheDocument();
    expect(screen.getByText(/场地红线已更新/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看 1. 场地' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'sync-massing' })).toBeInTheDocument();
  });

  it('深化阶段自带过期同步条时，壳层保留待同步徽章但不重复渲染通用提醒条', () => {
    mocks.useOverview.mockReturnValue({
      data: {
        project_id: 1,
        stages: { site: 'done', massing: 'done', deepen: 'needs-human' },
        stale: {
          deepen: { reasons: ['上游体块已更新'], upstream: ['massing'] },
        },
      },
      isPending: false,
      error: null,
    });
    render(<ProjectView projectId={1} stage="deepen" />);

    expect(screen.getByText('待同步')).toBeInTheDocument();
    expect(screen.queryByText('上游数据已更新，当前阶段产物待同步')).not.toBeInTheDocument();
  });
});
