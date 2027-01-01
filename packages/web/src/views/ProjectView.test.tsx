import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { Massing, Project, Site, StyleRecord, Zoning } from '../lib/types.js';
import { rememberSpatialStage, setMaterialDrawerOpen } from '../lib/workspace-drawer.js';
import { ProjectView } from './ProjectView.js';

const mocks = vi.hoisted(() => ({
  useProject: vi.fn(),
  useProjects: vi.fn(),
  useOverview: vi.fn(),
  useSite: vi.fn(),
  useZonings: vi.fn(),
  useMassings: vi.fn(),
  useStyles: vi.fn(),
  prefetchProjectStage: vi.fn(),
}));

vi.mock('../lib/queries.js', () => ({
  useProject: mocks.useProject,
  useProjects: mocks.useProjects,
  useOverview: mocks.useOverview,
  useSite: mocks.useSite,
  useZonings: mocks.useZonings,
  useMassings: mocks.useMassings,
  useStyles: mocks.useStyles,
  useOptionalQueryClient: () => undefined,
  prefetchProjectStage: mocks.prefetchProjectStage,
}));

// Stage 组件各自带真实查询与画布，全部换成占位；本测试专注 ProjectView 工作台壳层装配。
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

const SAMPLE_SITE: Site = {
  id: 1,
  project_id: 1,
  name: '独墅湖地块',
  boundary: [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 40 },
    { x: 0, y: 40 },
  ],
  holes: [],
  origin: { x: 0, y: 0 },
  north_angle: 0,
  crs: '',
  extent: null,
  layers: [],
  terrain: null,
  settings: { unit: 'm', grid: 5, snap: true },
  area: 2400,
  perimeter: 200,
  revision: 1,
  created_at: '2026-12-01T02:00:00.000Z',
  updated_at: null,
};

const SAMPLE_ZONING: Zoning = {
  id: 5,
  project_id: 1,
  name: '分区 v1',
  analysis: '',
  zones: [
    {
      id: 'z1',
      label: '主展厅',
      kind: 'volume',
      weight: 1,
      floors: 3,
      x: 8,
      y: 8,
      w: 32,
      h: 20,
      area: 640,
      color: '#d8b4a0',
      note: '',
    },
  ],
  svg: '',
  strategy: 'courtyard',
  site_w: 60,
  site_d: 40,
  site_area: 2400,
  revision: 1,
  zone_count: 1,
  legacy_note: '',
  created_at: '2026-12-02T02:00:00.000Z',
};

const SAMPLE_MASSING: Massing = {
  id: 9,
  project_id: 1,
  zoning_id: 5,
  name: '体块 v1',
  blocks: [
    {
      id: 'b1',
      label: '主展厅',
      kind: 'volume',
      mW: 32,
      mD: 20,
      ox: 8,
      oy: 8,
      layers: 3,
      floorH: 4,
      heights: [4, 4, 4],
      mH: 12,
      baseElev: 0,
      color: '#a3b9dc',
      note: '',
    },
  ],
  levels: [],
  rules: {
    summary: { blocks: 1, gfa: 1920, maxHeight: 12, far: 0.8, footprint: 640 },
    site: { width: 60, depth: 40, area: 2400 },
  },
  total_floor_area: 1920,
  revision: 1,
  created_at: '2026-12-03T02:00:00.000Z',
};

const SAMPLE_STYLE: StyleRecord = {
  id: 3,
  project_id: 1,
  dims: [{ label: '现代简约', score: 85 }],
  leading: ['现代简约'],
  suggestion: '浅灰石材配竖向格栅',
  mode: 'rule',
  created_at: '2026-12-04T02:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setMaterialDrawerOpen(true);

  const project = makeProject({ id: 1, name: '苏州独墅湖美术馆' });
  mocks.useProject.mockReturnValue({
    data: project,
    isPending: false,
    error: null,
  });
  mocks.useProjects.mockReturnValue({
    data: [project],
    isPending: false,
    error: null,
  });
  mocks.useOverview.mockReturnValue({
    data: {
      project,
      counts: { cases: 4, debates: 1, chain: 12, assets: 2 },
      latest: { zoning: SAMPLE_ZONING, massing: SAMPLE_MASSING, debate: null, style: SAMPLE_STYLE },
      stages: { site: 'done', brief: 'done', zoning: 'done', massing: 'done' },
    },
    isPending: false,
    error: null,
  });
  mocks.useSite.mockReturnValue({ data: SAMPLE_SITE, isPending: false, error: null });
  mocks.useZonings.mockReturnValue({ data: [SAMPLE_ZONING], isPending: false, error: null });
  mocks.useMassings.mockReturnValue({ data: [SAMPLE_MASSING], isPending: false, error: null });
  mocks.useStyles.mockReturnValue({ data: [SAMPLE_STYLE], isPending: false, error: null });
});

describe('ProjectView Fused Master 工作台装配', () => {
  it('空间阶段 site 渲染顶栏胶囊、模式坞与共享左侧联动栏，收起后卸掉左栏并以折叠胶囊挂载立面小窗', async () => {
    render(<ProjectView projectId={1} stage="site" />);

    expect(await screen.findByText('stage-site')).toBeInTheDocument();
    expect(screen.getByText('苏州独墅湖美术馆')).toBeInTheDocument();
    expect(screen.getByLabelText('项目核心指标')).toHaveTextContent('2,400 ㎡');

    const dock = screen.getByRole('navigation', { name: '空间模式坞' });
    expect(within(dock).getByRole('link', { name: /01 场地红线/ })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const rail = screen.getByLabelText('空间辅助联动栏');
    expect(within(rail).getByLabelText('方案资料抽屉')).toBeInTheDocument();
    expect(within(rail).queryByLabelText('2D 平面轴网联动')).not.toBeInTheDocument();
    expect(within(rail).getByLabelText('南立面实时联动')).toBeInTheDocument();

    // 左侧联动栏展开时主内容留白 lg:pl-[236px]，收起后平滑释放画布宽度并切为不遮挡折叠胶囊
    const main = screen.getByRole('main');
    expect(main.className).toContain('lg:pl-[236px]');

    fireEvent.click(screen.getByRole('button', { name: '收起方案资料抽屉' }));
    expect(screen.queryByLabelText('空间辅助联动栏')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('方案资料抽屉')).not.toBeInTheDocument();
    expect(main.className).not.toContain('lg:pl-[236px]');
    expect(screen.queryByLabelText('南立面实时联动')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展开立面联动' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '展开 2D 平面联动' })).not.toBeInTheDocument();

    // ⌘\ 快捷键重新展开共享左侧联动栏
    fireEvent.keyDown(window, { key: '\\', metaKey: true });
    const restoredRail = screen.getByLabelText('空间辅助联动栏');
    expect(within(restoredRail).getByLabelText('方案资料抽屉')).toBeInTheDocument();
    expect(within(restoredRail).getByLabelText('南立面实时联动')).toBeInTheDocument();
    expect(main.className).toContain('lg:pl-[236px]');
  });

  it('空间阶段 massing 在共享左侧联动栏堆叠资料抽屉与双联动小窗，收起后双悬浮胶囊默认折叠且不内嵌 Agent 推演条', async () => {
    render(<ProjectView projectId={1} stage="massing" />);

    expect(await screen.findByText('stage-massing')).toBeInTheDocument();
    expect(screen.getByLabelText('项目核心指标')).toHaveTextContent('1,920 ㎡');

    const rail = screen.getByLabelText('空间辅助联动栏');
    expect(within(rail).getByLabelText('方案资料抽屉')).toBeInTheDocument();
    expect(within(rail).getByLabelText('2D 平面轴网联动')).toBeInTheDocument();
    expect(within(rail).getByLabelText('南立面实时联动')).toBeInTheDocument();

    const dock = screen.getByRole('navigation', { name: '空间模式坞' });
    expect(within(dock).getByRole('link', { name: /03 三维体块/ })).toHaveAttribute(
      'aria-current',
      'page',
    );

    expect(screen.queryByRole('button', { name: /让 Agent 协助/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('本阶段 Agent 快捷推演')).not.toBeInTheDocument();

    // 收起左侧联动栏后，双 PiP 切为默认折叠态悬浮胶囊，绝不遮挡画布或右侧检查器
    fireEvent.click(screen.getByRole('button', { name: '收起方案资料抽屉' }));
    expect(screen.queryByLabelText('空间辅助联动栏')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('2D 平面轴网联动')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('南立面实时联动')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展开 2D 平面联动' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '展开立面联动' })).toBeInTheDocument();
  });

  it('空间阶段 deepen 渲染深化工作台并在共享左侧联动栏内将立面小窗切换为 3D 剖切实时联动', async () => {
    render(<ProjectView projectId={1} stage="deepen" />);

    expect(await screen.findByText('stage-deepen')).toBeInTheDocument();
    expect(screen.queryByText('stage-brief')).not.toBeInTheDocument();

    const rail = screen.getByLabelText('空间辅助联动栏');
    expect(within(rail).getByLabelText('方案资料抽屉')).toBeInTheDocument();
    expect(within(rail).queryByLabelText('2D 平面轴网联动')).not.toBeInTheDocument();
    expect(within(rail).getByLabelText('3D 剖切实时联动')).toBeInTheDocument();

    const dock = screen.getByRole('navigation', { name: '空间模式坞' });
    expect(within(dock).getByRole('link', { name: /05 平面深化/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('非空间阶段 brief 在宽幅资料抽屉内渲染，并提供返回底层空间画布按钮与底部空间模式坞', async () => {
    rememberSpatialStage(1, 'massing');
    render(<ProjectView projectId={1} stage="brief" />);

    const workbench = screen.getByLabelText('方案资料工作台');
    expect(await within(workbench).findByText('stage-brief')).toBeInTheDocument();
    expect(screen.queryByText('stage-deepen')).not.toBeInTheDocument();

    const backLink = within(workbench).getByRole('link', { name: /收起回全屏画布/ });
    expect(backLink).toHaveAttribute('href', '#/p/1/massing');

    const dock = screen.getByRole('navigation', { name: '空间模式坞' });
    expect(within(dock).getByRole('link', { name: /03 三维体块/ })).toHaveAttribute(
      'data-underneath',
      'true',
    );

    // 非空间抽屉模式下不叠加左下/右下联动小窗
    expect(screen.queryByLabelText('2D 平面轴网联动')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('南立面实时联动')).not.toBeInTheDocument();
  });

  it('未知 stage 走兜底：显示「未知阶段」错误，不渲染任何 Stage 组件', () => {
    render(<ProjectView projectId={1} stage="nope" />);

    expect(screen.getByText('苏州独墅湖美术馆')).toBeInTheDocument();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('未知阶段「nope」');
    const availability = (alert.textContent ?? '').split('可用：')[1] ?? '';
    expect(availability.startsWith('site')).toBe(true);
    expect(screen.queryByText(/^stage-/)).not.toBeInTheDocument();
  });

  it('项目加载失败时在主区域展示错误提示与返回项目列表链接', () => {
    mocks.useProject.mockReturnValue({
      data: undefined,
      isPending: false,
      error: new Error('项目不存在'),
    });
    render(<ProjectView projectId={1} stage="site" />);

    expect(screen.getByRole('alert')).toHaveTextContent('项目不存在');
    expect(screen.getByRole('link', { name: '← 返回项目列表' })).toHaveAttribute('href', '#/');
    expect(screen.queryByText('stage-site')).not.toBeInTheDocument();
  });

  it('当前阶段存在上游过期变更时在 style 展示通用待同步提醒条与上游阶段跳转链接', () => {
    mocks.useOverview.mockReturnValue({
      data: {
        project: makeProject({ id: 1, name: '苏州独墅湖美术馆' }),
        counts: {},
        latest: { zoning: SAMPLE_ZONING, massing: SAMPLE_MASSING, debate: null, style: null },
        stages: { site: 'done', style: 'needs-human' },
        stale: {
          style: { reasons: ['场地红线已更新'], upstream: ['site'] },
        },
      },
      isPending: false,
      error: null,
    });
    render(<ProjectView projectId={1} stage="style" />);

    expect(screen.getByText('上游数据已更新，当前阶段产物待同步')).toBeInTheDocument();
    expect(screen.getByText(/场地红线已更新/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '查看 1. 场地' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'sync-style' })).toBeInTheDocument();
  });

  it('分区、体块与深化自带过期同步条时，壳层保留顶部待同步入口与上游锚点但不重复渲染通用提醒条', () => {
    for (const stage of ['zoning', 'massing', 'deepen'] as const) {
      mocks.useOverview.mockReturnValue({
        data: {
          project: makeProject({ id: 1, name: '苏州独墅湖美术馆' }),
          counts: {},
          latest: { zoning: SAMPLE_ZONING, massing: SAMPLE_MASSING, debate: null, style: null },
          stages: { site: 'done', [stage]: 'needs-human' },
          stale: {
            [stage]: { reasons: ['上游数据已更新'], upstream: ['site'] },
          },
        },
        isPending: false,
        error: null,
      });
      const view = render(<ProjectView projectId={1} stage={stage} />);

      expect(screen.getByRole('button', { name: /1 项待同步/ })).toBeInTheDocument();
      expect(screen.getByLabelText('上游上下文锚点')).toBeInTheDocument();
      expect(screen.queryByText('上游数据已更新，当前阶段产物待同步')).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('支持 Alt+1..5 快速切换五大空间模式，且在输入框内自动跳过', async () => {
    window.location.hash = '#/p/1/site';
    render(
      <div>
        <input aria-label="测试输入框" />
        <ProjectView projectId={1} stage="site" />
      </div>,
    );
    await screen.findByText('stage-site');

    // 输入框聚焦时不触发快捷键
    const input = screen.getByLabelText('测试输入框');
    fireEvent.keyDown(input, { key: '3', code: 'Digit3', altKey: true });
    expect(window.location.hash).toBe('#/p/1/site');

    // 画布区域按 Alt+3 切换到 massing
    fireEvent.keyDown(window, { key: '3', code: 'Digit3', altKey: true });
    expect(window.location.hash).toBe('#/p/1/massing');
  });
});
