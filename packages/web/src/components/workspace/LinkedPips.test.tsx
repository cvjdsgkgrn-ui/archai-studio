import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildInitialFacadeSpec, projectElevationView } from '../../lib/facade-elevation.js';
import type { FloorPlanModel } from '../../lib/floor-plan-model.js';
import { getSpatialSync, patchSpatialSync, resetSpatialSync } from '../../lib/spatial-sync.js';
import type { Massing, Project, Site, StyleRecord, Zoning } from '../../lib/types.js';
import { LinkedElevationPip } from './LinkedElevationPip.js';
import { LinkedPlanPip } from './LinkedPlanPip.js';

function makeSite(): Site {
  return {
    id: 1,
    project_id: 3,
    name: '测试基地',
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
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: null,
  };
}

function makeMassing(): Massing {
  return {
    id: 12,
    project_id: 3,
    zoning_id: 5,
    name: '主方案体块',
    blocks: [
      {
        id: 'b_podium',
        label: '裙房展厅',
        mW: 32,
        mD: 18,
        ox: 6,
        oy: 10,
        layers: 2,
        floorH: 4.5,
        heights: [4.5, 4.5],
        mH: 9,
        baseElev: 0,
        color: '#cbd8ec',
        note: '',
      },
      {
        id: 'b_tower',
        label: '主楼阅览',
        mW: 16,
        mD: 14,
        ox: 14,
        oy: 12,
        layers: 4,
        floorH: 4.2,
        heights: [4.5, 4.2, 4.2, 4.2],
        mH: 17.1,
        baseElev: 0,
        color: '#ddd6ee',
        note: '',
      },
    ],
    levels: [],
    rules: {},
    total_floor_area: 2048,
    created_at: '2026-12-02T00:00:00.000Z',
  };
}

function makeZoning(): Zoning {
  return {
    id: 5,
    project_id: 3,
    name: '分区 A',
    analysis: '',
    zones: [
      {
        id: 'z1',
        label: '核心展陈',
        kind: 'volume',
        weight: 1,
        floors: 2,
        x: 8,
        y: 8,
        w: 24,
        h: 16,
        area: 384,
        color: '#cbd8ec',
        note: '',
      },
    ],
    svg: '',
    strategy: 'default',
    site_w: 60,
    site_d: 40,
    site_area: 2400,
    revision: 1,
    zone_count: 1,
    legacy_note: '',
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

function makeFloorPlan(): FloorPlanModel {
  return {
    version: 1,
    cutOffsetM: 1.35,
    gridX: 8,
    gridY: 8,
    axes: [
      { id: 'ax1', label: '①', orientation: 'vertical', coord: 6 },
      { id: 'ax2', label: '②', orientation: 'vertical', coord: 22 },
      { id: 'ax3', label: '③', orientation: 'vertical', coord: 38 },
      { id: 'ay1', label: 'A', orientation: 'horizontal', coord: 10 },
      { id: 'ay2', label: 'B', orientation: 'horizontal', coord: 28 },
    ],
    walls: [
      {
        id: 'w1',
        floor: 1,
        x1: 6,
        y1: 10,
        x2: 38,
        y2: 10,
        thicknessMm: 240,
        height: 4.5,
        kind: 'bearing',
      },
      {
        id: 'w2',
        floor: 3,
        x1: 14,
        y1: 12,
        x2: 30,
        y2: 12,
        thicknessMm: 200,
        height: 4.2,
        kind: 'partition',
      },
    ],
    openings: [],
    columns: [],
    stairs: [],
  };
}

function makeProject(): Project {
  return {
    id: 3,
    name: '东湖社区美术馆',
    brief: '社区艺术馆',
    site: '东湖',
    site_data: {},
    archived: 0,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: null,
  };
}

function makeStyle(): StyleRecord {
  return {
    id: 7,
    project_id: 3,
    dims: [],
    leading: ['现代极简'],
    suggestion: '',
    mode: 'auto',
    created_at: '2026-12-02T00:00:00.000Z',
  };
}

describe('LinkedPlanPip', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSpatialSync();
  });

  it('在 deepen 与 site 阶段自动隐藏', () => {
    const r1 = render(
      <LinkedPlanPip
        projectId={3}
        stage="deepen"
        site={makeSite()}
        latestZoning={makeZoning()}
        latestMassing={makeMassing()}
        floorPlan={makeFloorPlan()}
      />,
    );
    expect(r1.container).toBeEmptyDOMElement();
    r1.unmount();

    const r2 = render(
      <LinkedPlanPip
        projectId={3}
        stage="site"
        site={makeSite()}
        latestZoning={makeZoning()}
        latestMassing={makeMassing()}
        floorPlan={makeFloorPlan()}
      />,
    );
    expect(r2.container).toBeEmptyDOMElement();
  });

  it('渲染真实场地红线、体块与墙体 SVG，且楼层切换按真实层数过滤体块', () => {
    const { container } = render(
      <LinkedPlanPip
        projectId={3}
        stage="massing"
        site={makeSite()}
        latestZoning={makeZoning()}
        latestMassing={makeMassing()}
        floorPlan={makeFloorPlan()}
      />,
    );

    expect(screen.getByText('2D 平面轴网联动')).toBeInTheDocument();
    expect(screen.getByText('1:500 · 1F')).toBeInTheDocument();
    expect(container.querySelector('[data-role="site-boundary"]')).toBeInTheDocument();

    // 1F 时裙房（2 层）和主楼（4 层）都激活，且叠加 1F 墙体 w1
    expect(container.querySelector('[data-block-id="b_podium"]')).toBeInTheDocument();
    expect(container.querySelector('[data-block-id="b_tower"]')).toBeInTheDocument();
    expect(container.querySelector('[data-wall-id="w1"]')).toBeInTheDocument();
    expect(container.querySelector('[data-wall-id="w2"]')).not.toBeInTheDocument();

    // 切换到 3F：裙房仅 2 层不再激活，仅主楼激活，墙体切换为 w2
    fireEvent.click(screen.getByRole('button', { name: '3F' }));
    expect(screen.getByText('1:500 · 3F')).toBeInTheDocument();
    expect(container.querySelector('[data-block-id="b_podium"]')).not.toBeInTheDocument();
    expect(container.querySelector('[data-block-id="b_tower"]')).toBeInTheDocument();
    expect(container.querySelector('[data-wall-id="w2"]')).toBeInTheDocument();

    // 底部深化入口链接指向 #/p/3/deepen
    expect(screen.getByRole('link', { name: '点击放大深化 ↗' })).toHaveAttribute(
      'href',
      '#/p/3/deepen',
    );
  });

  it('支持最小化折叠与重新展开，并持久化到 localStorage', () => {
    render(
      <LinkedPlanPip
        projectId={3}
        stage="massing"
        site={makeSite()}
        latestZoning={null}
        latestMassing={makeMassing()}
        floorPlan={null}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '收起 2D 平面联动' }));
    expect(localStorage.getItem('archai:pip:plan')).toBe('1');
    expect(screen.getByRole('button', { name: '展开 2D 平面联动' })).toHaveTextContent(
      '2D 平面联动 ↗',
    );

    fireEvent.click(screen.getByRole('button', { name: '展开 2D 平面联动' }));
    expect(localStorage.getItem('archai:pip:plan')).toBe('0');
    expect(screen.getByText('2D 平面轴网联动')).toBeInTheDocument();
  });

  it('无任何几何数据时优雅展示空状态提示', () => {
    render(
      <LinkedPlanPip
        projectId={3}
        stage="zoning"
        site={undefined}
        latestZoning={null}
        latestMassing={null}
        floorPlan={null}
      />,
    );

    expect(screen.getByText('暂无体块/分区，生成后自动同步')).toBeInTheDocument();
  });

  it('layout="rail" 时以正常文档流紧凑卡片渲染，且折叠为全宽胶囊', () => {
    const { container } = render(
      <LinkedPlanPip
        projectId={3}
        stage="massing"
        site={makeSite()}
        latestZoning={null}
        latestMassing={makeMassing()}
        floorPlan={makeFloorPlan()}
        layout="rail"
      />,
    );

    const aside = screen.getByRole('complementary', { name: '2D 平面轴网联动' });
    expect(aside).toHaveClass('w-full', 'shrink-0', 'p-2');
    expect(aside).not.toHaveClass('fixed', 'hidden');
    expect(container.querySelector('svg')).toHaveClass('h-[88px]');

    fireEvent.click(screen.getByRole('button', { name: '收起 2D 平面联动' }));
    const pill = screen.getByRole('button', { name: '展开 2D 平面联动' });
    expect(pill).toHaveClass('w-full');
    expect(pill.parentElement).not.toHaveClass('fixed');
  });

  it('defaultMinimized 仅在 localStorage 未记录偏好时生效', () => {
    const r1 = render(
      <LinkedPlanPip
        projectId={3}
        stage="massing"
        site={makeSite()}
        latestZoning={null}
        latestMassing={makeMassing()}
        floorPlan={null}
        defaultMinimized
      />,
    );
    expect(screen.getByRole('button', { name: '展开 2D 平面联动' })).toBeInTheDocument();
    r1.unmount();

    // 用户显式写入展开偏好（'0'）后，即使传入 defaultMinimized 也保持展开
    localStorage.setItem('archai:pip:plan', '0');
    render(
      <LinkedPlanPip
        projectId={3}
        stage="massing"
        site={makeSite()}
        latestZoning={null}
        latestMassing={makeMassing()}
        floorPlan={null}
        defaultMinimized
      />,
    );
    expect(screen.getByText('2D 平面轴网联动')).toBeInTheDocument();
  });
});

describe('LinkedElevationPip', () => {
  beforeEach(() => {
    localStorage.clear();
    resetSpatialSync();
  });

  it('在 style 阶段自动隐藏', () => {
    const { container } = render(
      <LinkedElevationPip
        projectId={3}
        stage="style"
        project={makeProject()}
        latestMassing={makeMassing()}
        latestStyle={makeStyle()}
        floorPlan={makeFloorPlan()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('常规阶段展示南立面实时联动与确定性最高标高，并支持南/北/东/西切换', () => {
    const project = makeProject();
    const massing = makeMassing();
    const style = makeStyle();
    const floorPlan = makeFloorPlan();
    const expected = projectElevationView(
      massing,
      floorPlan,
      'south',
      buildInitialFacadeSpec(project, style),
    );

    const { container } = render(
      <LinkedElevationPip
        projectId={3}
        stage="massing"
        project={project}
        latestMassing={massing}
        latestStyle={style}
        floorPlan={floorPlan}
      />,
    );

    expect(screen.getByText('南立面实时联动')).toBeInTheDocument();
    const heightLabel = `+${expected.maxHeightM.toFixed(1)}m`;
    expect(screen.getAllByText(heightLabel).length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll('[data-elev-block]').length).toBe(2);
    expect(screen.getByRole('link', { name: '风格立面 ↗' })).toHaveAttribute('href', '#/p/3/style');

    // 切换立面方向
    fireEvent.click(screen.getByRole('button', { name: '北' }));
    expect(screen.getByText('北立面实时联动')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '东' }));
    expect(screen.getByText('东立面实时联动')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '西' }));
    expect(screen.getByText('西立面实时联动')).toBeInTheDocument();
  });

  it('在 deepen 阶段自动变形为 3D 剖切实时联动模式', () => {
    const { container } = render(
      <LinkedElevationPip
        projectId={3}
        stage="deepen"
        project={makeProject()}
        latestMassing={makeMassing()}
        latestStyle={makeStyle()}
        floorPlan={makeFloorPlan()}
      />,
    );

    expect(screen.getByText('3D 剖切实时联动')).toBeInTheDocument();
    expect(screen.getByText('+1.35m 剖面')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '快捷剖切高度' })).toBeInTheDocument();
    expect(container.querySelector('[data-role="section-cut-plane"]')).toBeInTheDocument();
    expect(container.querySelectorAll('[data-iso-block]').length).toBe(2);
    expect(screen.getByRole('link', { name: '切回三维体块 ↗' })).toHaveAttribute(
      'href',
      '#/p/3/massing',
    );
  });

  it('支持最小化折叠与重新展开，并持久化到 localStorage', () => {
    const { rerender } = render(
      <LinkedElevationPip
        projectId={3}
        stage="massing"
        project={makeProject()}
        latestMassing={makeMassing()}
        latestStyle={makeStyle()}
        floorPlan={null}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '收起立面联动' }));
    expect(localStorage.getItem('archai:pip:elev')).toBe('1');
    expect(screen.getByRole('button', { name: '展开立面联动' })).toHaveTextContent('立面联动 ↗');

    // 切到 deepen 阶段时折叠胶囊文案同步切换为「3D 剖切联动 ↗」
    rerender(
      <LinkedElevationPip
        projectId={3}
        stage="deepen"
        project={makeProject()}
        latestMassing={makeMassing()}
        latestStyle={makeStyle()}
        floorPlan={makeFloorPlan()}
      />,
    );
    expect(screen.getByRole('button', { name: '展开 3D 剖切联动' })).toHaveTextContent(
      '3D 剖切联动 ↗',
    );

    fireEvent.click(screen.getByRole('button', { name: '展开 3D 剖切联动' }));
    expect(localStorage.getItem('archai:pip:elev')).toBe('0');
    expect(screen.getByText('3D 剖切实时联动')).toBeInTheDocument();
  });

  it('layout="rail" 时以紧凑流式卡片渲染，地平线起点对齐且无冗余 ±0.0 重叠文字', () => {
    const { container } = render(
      <LinkedElevationPip
        projectId={3}
        stage="massing"
        project={makeProject()}
        latestMassing={makeMassing()}
        latestStyle={makeStyle()}
        floorPlan={makeFloorPlan()}
        layout="rail"
      />,
    );

    const aside = screen.getByRole('complementary', { name: '南立面实时联动' });
    expect(aside).toHaveClass('w-full', 'shrink-0', 'p-2');
    expect(aside).not.toHaveClass('fixed', 'hidden');
    expect(container.querySelector('svg')).toHaveClass('h-[88px]');
    // 冗余左栏 ±0.0 移除，且地平基准线从 leftPad - 4 (= 20) 起画
    expect(screen.queryByText('±0.0')).not.toBeInTheDocument();
    expect(container.querySelector('[data-role="ground-datum-line"]')).toHaveAttribute('x1', '20');

    fireEvent.click(screen.getByRole('button', { name: '收起立面联动' }));
    const pill = screen.getByRole('button', { name: '展开立面联动' });
    expect(pill).toHaveClass('w-full');
    expect(pill.parentElement).not.toHaveClass('fixed');
  });

  it('defaultMinimized=true 时默认以胶囊起态避免遮挡右侧检查器，展开后尊重用户偏好', () => {
    render(
      <LinkedElevationPip
        projectId={3}
        stage="massing"
        project={makeProject()}
        latestMassing={makeMassing()}
        latestStyle={makeStyle()}
        floorPlan={null}
        defaultMinimized
      />,
    );

    expect(screen.getByRole('button', { name: '展开立面联动' })).toBeInTheDocument();
    expect(screen.queryByText('南立面实时联动')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开立面联动' }));
    expect(localStorage.getItem('archai:pip:elev')).toBe('0');
    expect(screen.getByText('南立面实时联动')).toBeInTheDocument();
  });

  it('通过 spatial-sync 双向联动选中体块、楼层与立面朝向', () => {
    const planView = render(
      <LinkedPlanPip
        projectId={3}
        stage="massing"
        site={makeSite()}
        latestZoning={makeZoning()}
        latestMassing={makeMassing()}
        floorPlan={makeFloorPlan()}
      />,
    );
    const elevView = render(
      <LinkedElevationPip
        projectId={3}
        stage="massing"
        project={makeProject()}
        latestMassing={makeMassing()}
        latestStyle={makeStyle()}
        floorPlan={makeFloorPlan()}
      />,
    );

    const blockPoly = planView.container.querySelector('[data-block-id="b_podium"]')!;
    fireEvent.click(blockPoly);
    expect(getSpatialSync(3).selectedBlockId).toBe('b_podium');
    expect(blockPoly).toHaveAttribute('data-selected', 'true');
    expect(elevView.container.querySelector('[data-elev-block="b_podium"]')).toHaveAttribute(
      'data-selected',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: '3F' }));
    expect(getSpatialSync(3).activeFloor).toBe(3);

    fireEvent.click(screen.getByRole('button', { name: '北' }));
    expect(getSpatialSync(3).elevationDir).toBe('north');
  });

  it('深化模式下 3D 剖切小窗支持快捷切换剖切高度并写入 spatial-sync', () => {
    patchSpatialSync(3, { liveCutOffsetM: 1.2 });
    render(
      <LinkedElevationPip
        projectId={3}
        stage="deepen"
        project={makeProject()}
        latestMassing={makeMassing()}
        latestStyle={makeStyle()}
        floorPlan={makeFloorPlan()}
      />,
    );

    expect(screen.getByText('+1.20m 剖面')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '剖切高度 +1.5m' }));
    expect(getSpatialSync(3).liveCutOffsetM).toBe(1.5);
    expect(screen.getByText('+1.50m 剖面')).toBeInTheDocument();
  });
});
