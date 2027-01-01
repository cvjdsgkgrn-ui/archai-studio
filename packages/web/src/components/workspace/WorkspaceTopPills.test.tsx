import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Massing, Project, ProjectOverview, Site } from '../../lib/types.js';
import {
  isMaterialDrawerOpen,
  isNonSpatialStage,
  isSpatialStage,
  lastSpatialStage,
  rememberSpatialStage,
  setMaterialDrawerOpen,
  subscribeMaterialDrawer,
  toggleMaterialDrawer,
} from '../../lib/workspace-drawer.js';
import { WorkspaceTopPills } from './WorkspaceTopPills.js';

const mockNavigate = vi.hoisted(() => vi.fn());
const mockSetPaletteOpen = vi.hoisted(() => vi.fn());
const mockToggleMemo = vi.hoisted(() => vi.fn());
const mockToggleAgent = vi.hoisted(() => vi.fn());
const mockApplyTheme = vi.hoisted(() => vi.fn());
const mockApiPut = vi.hoisted(() => vi.fn(() => Promise.resolve({})));
const mockProjects = vi.hoisted(() => ({
  data: [
    {
      id: 3,
      name: '街角小剧场',
      brief: null,
      site: null,
      site_data: {},
      archived: 0,
      created_at: null,
      updated_at: null,
    },
    {
      id: 7,
      name: '滨水美术馆',
      brief: null,
      site: null,
      site_data: {},
      archived: 0,
      created_at: null,
      updated_at: null,
    },
  ] as Project[],
  isPending: false,
}));

vi.mock('../../lib/router.js', () => ({
  navigate: mockNavigate,
}));

vi.mock('../../lib/queries.js', () => ({
  useProjects: () => mockProjects,
  useOptionalQueryClient: () => undefined,
}));

vi.mock('../Notifications.js', () => ({
  useWorkspaceUi: () => ({
    setPaletteOpen: mockSetPaletteOpen,
  }),
}));

vi.mock('../../lib/memo-drawer.js', () => ({
  isMemoDrawerOpen: () => false,
  subscribeMemoOpenState: () => () => {},
  toggleMemoDrawer: mockToggleMemo,
}));

vi.mock('../../lib/agent-stage-prompts.js', () => ({
  isAgentDrawerOpen: () => false,
  subscribeAgentOpenState: () => () => {},
  toggleAgentDrawer: mockToggleAgent,
}));

vi.mock('../../lib/theme.js', () => ({
  applyTheme: mockApplyTheme,
}));

vi.mock('../../lib/api.js', () => ({
  api: {
    put: mockApiPut,
  },
}));

const sampleProject: Project = {
  id: 3,
  name: '街角小剧场',
  brief: '社区剧场任务书',
  site: '80x60',
  site_data: {},
  archived: 0,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-30T00:00:00Z',
};

const sampleSite: Site = {
  id: 1,
  project_id: 3,
  name: '街角基地',
  boundary: [
    { x: 0, y: 0 },
    { x: 80, y: 0 },
    { x: 80, y: 60 },
    { x: 0, y: 60 },
  ],
  holes: [],
  origin: { x: 0, y: 0 },
  north_angle: 0,
  crs: '',
  extent: null,
  layers: [],
  terrain: null,
  settings: { unit: 'm', grid: 5, snap: true },
  area: 4800,
  perimeter: 280,
  revision: 1,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: null,
};

const sampleMassing: Massing = {
  id: 11,
  project_id: 3,
  zoning_id: 5,
  name: '体块 v2',
  blocks: [
    {
      id: 'b1',
      label: '观众厅',
      kind: 'volume',
      mW: 40,
      mD: 30,
      ox: 10,
      oy: 10,
      layers: 4,
      floorH: 3.6,
      heights: [3.6, 3.6, 3.6, 3.6],
      mH: 14.4,
      baseElev: 0,
      color: '#a3b9dc',
      note: '',
    },
    {
      id: 'b2',
      label: '门厅',
      kind: 'support',
      mW: 20,
      mD: 20,
      ox: 52,
      oy: 10,
      layers: 2,
      floorH: 4,
      heights: [4, 4],
      mH: 8,
      baseElev: 0,
      color: '#c4b2df',
      note: '',
    },
  ],
  levels: [],
  rules: {
    summary: {
      blocks: 2,
      gfa: 12368,
      maxHeight: 14.4,
      far: 2.58,
      footprint: 1600,
    },
    site: { width: 80, depth: 60, area: 4800 },
  },
  total_floor_area: 12368,
  created_at: '2026-12-30T00:00:00Z',
};

const sampleOverview: ProjectOverview = {
  project: sampleProject,
  counts: { cases: 6, debates: 1, zonings: 2, massings: 1, styles: 1, chain: 18, assets: 3 },
  latest: { zoning: null, massing: sampleMassing, debate: null, style: null },
  stages: {
    site: 'done',
    brief: 'done',
    zoning: 'done',
    massing: 'pending',
    deepen: 'pending',
    cases: 'done',
    debate: 'pending',
    style: 'pending',
    chain: 'done',
    assets: 'pending',
  },
  stale: {
    massing: { reasons: ['分区已更新'], upstream: ['zoning'] },
  },
};

afterEach(() => {
  vi.clearAllMocks();
  delete document.documentElement.dataset.theme;
  localStorage.clear();
});

describe('WorkspaceTopPills', () => {
  it('渲染三枚悬浮胶囊、实时建筑指标、主干进度与待同步入口', () => {
    render(
      <WorkspaceTopPills
        projectId={3}
        stage="massing"
        project={sampleProject}
        overview={sampleOverview}
        site={sampleSite}
        latestMassing={sampleMassing}
        drawerOpen={true}
        onToggleDrawer={vi.fn()}
      />,
    );

    // 左胶囊
    expect(screen.getByRole('button', { name: '回到项目列表' })).toBeInTheDocument();
    expect(screen.getByText('街角小剧场')).toBeInTheDocument();
    expect(screen.getByText('P-03')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开命令面板' })).toBeInTheDocument();

    // 中胶囊实时指标
    expect(screen.getByText('4,800 ㎡')).toBeInTheDocument();
    expect(screen.getByText('12,368 ㎡')).toBeInTheDocument();
    expect(screen.getByText('2.58')).toBeInTheDocument();
    expect(screen.getByText('14.4 m')).toBeInTheDocument();
    expect(screen.getByText('33%')).toBeInTheDocument();
    expect(screen.getByText('主干 3/5')).toBeInTheDocument();

    const staleBtn = screen.getByRole('button', { name: /1 项待同步/ });
    fireEvent.click(staleBtn);
    expect(mockNavigate).toHaveBeenCalledWith({
      name: 'project',
      projectId: 3,
      stage: 'massing',
    });
  });

  it('项目切换弹层可列出项目、直切并支持 Escape 关闭', () => {
    render(
      <WorkspaceTopPills
        projectId={3}
        stage="zoning"
        project={sampleProject}
        overview={sampleOverview}
        site={sampleSite}
        latestMassing={null}
        drawerOpen={false}
        onToggleDrawer={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByText('街角小剧场'));
    expect(screen.getByRole('menu', { name: '切换项目' })).toBeInTheDocument();
    expect(screen.getByText('滨水美术馆')).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: '切换项目' })).toBeNull();

    fireEvent.click(screen.getByText('街角小剧场'));
    fireEvent.click(screen.getByRole('menuitem', { name: /滨水美术馆/ }));
    expect(mockNavigate).toHaveBeenCalledWith({
      name: 'project',
      projectId: 7,
      stage: 'zoning',
    });
  });

  it('右胶囊与左胶囊按钮交互正确触发（资料抽屉/备忘录/Agent/主题/设置/命令面板/回列表）', () => {
    const onToggleDrawer = vi.fn();
    render(
      <WorkspaceTopPills
        projectId={3}
        stage="massing"
        project={sampleProject}
        overview={sampleOverview}
        site={sampleSite}
        latestMassing={sampleMassing}
        drawerOpen={true}
        onToggleDrawer={onToggleDrawer}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '回到项目列表' }));
    expect(mockNavigate).toHaveBeenCalledWith({ name: 'projects' });

    fireEvent.click(screen.getByRole('button', { name: '打开命令面板' }));
    expect(mockSetPaletteOpen).toHaveBeenCalledWith(true);

    const drawerBtn = screen.getByRole('button', { name: '切换方案资料抽屉' });
    expect(drawerBtn).toHaveAttribute('aria-pressed', 'true');
    expect(drawerBtn).toHaveTextContent('5');
    fireEvent.click(drawerBtn);
    expect(onToggleDrawer).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '打开备忘录' }));
    expect(mockToggleMemo).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '打开 Agent 弹窗' }));
    expect(mockToggleAgent).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '切换到深色模式' }));
    expect(mockApplyTheme).toHaveBeenCalledWith('dark');
    expect(mockApiPut).toHaveBeenCalledWith('/settings', { ui: { theme: 'dark' } });
    expect(screen.getByRole('button', { name: '切换到浅色模式' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '打开设置' }));
    expect(mockNavigate).toHaveBeenCalledWith({ name: 'settings' });
  });

  it('无体块时优雅隐藏体块指标并保留用地与主干进度', () => {
    render(
      <WorkspaceTopPills
        projectId={3}
        stage="site"
        project={sampleProject}
        overview={sampleOverview}
        site={{ ...sampleSite, area: 0 }}
        latestMassing={null}
        drawerOpen={false}
        onToggleDrawer={vi.fn()}
      />,
    );

    // area 为 0 时自动从 boundary 推导面积 80*60 = 4,800
    expect(screen.getByText('4,800 ㎡')).toBeInTheDocument();
    expect(screen.queryByText('GFA')).toBeNull();
    expect(screen.queryByText('FAR')).toBeNull();
    expect(screen.getByText('主干 3/5')).toBeInTheDocument();
  });
});

describe('workspace-drawer helpers', () => {
  it('区分空间与非空间阶段并记忆最近空间阶段', () => {
    expect(isSpatialStage('massing')).toBe(true);
    expect(isSpatialStage('brief')).toBe(false);
    expect(isNonSpatialStage('brief')).toBe(true);
    expect(isNonSpatialStage('site')).toBe(false);

    expect(lastSpatialStage(99)).toBe('site');
    rememberSpatialStage(99, 'massing');
    expect(lastSpatialStage(99)).toBe('massing');
    rememberSpatialStage(99, 'brief');
    expect(lastSpatialStage(99)).toBe('massing');
  });

  it('方案资料抽屉事件通道支持设置、切换与订阅', () => {
    const events: boolean[] = [];
    const unsubscribe = subscribeMaterialDrawer((open) => events.push(open));
    const initial = isMaterialDrawerOpen();

    setMaterialDrawerOpen(!initial);
    toggleMaterialDrawer();
    unsubscribe();
    toggleMaterialDrawer();

    expect(events).toEqual([!initial, initial]);
    setMaterialDrawerOpen(initial);
  });
});
