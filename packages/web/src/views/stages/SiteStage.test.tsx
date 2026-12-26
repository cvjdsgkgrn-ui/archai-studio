import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { SiteStage } from './SiteStage.js';
import {
  buildPresetBoundary,
  buildSiteSvg,
  computeSetbackPolygon,
  snapPointToGrid,
} from './site/site-helpers.js';
import {
  autoDetectSiteFeatures,
  computeSiteSolarSummary,
  computeTerrainDrainage,
  mercatorMetersPerPixel,
} from './site/site-analysis.js';
import {
  setAgentDrawerOpenState,
  subscribeAgentOpen,
} from '../../lib/agent-stage-prompts.js';

const PROJECT_ID = 7;

const BASE_SITE = {
  id: 1,
  project_id: PROJECT_ID,
  revision: 3,
  name: '南侧地块',
  north_angle: 15,
  boundary: [
    { x: 0, y: 0 },
    { x: 60, y: 0 },
    { x: 60, y: 40 },
    { x: 0, y: 40 },
  ],
  holes: [],
  extent: null,
  layers: [],
  terrain: null,
};

const { useSiteMock, useProjectMock, updateMutateMock, updateProjectMutateMock, notifyMock } = vi.hoisted(() => ({
  useSiteMock: vi.fn(),
  useProjectMock: vi.fn(),
  updateMutateMock: vi.fn(),
  updateProjectMutateMock: vi.fn(),
  notifyMock: vi.fn(),
}));

vi.mock('../../lib/queries.js', () => ({
  useSite: useSiteMock,
  useProject: useProjectMock,
  useUpdateSite: () => ({ mutate: updateMutateMock, isPending: false, error: null }),
  useUpdateProject: () => ({ mutate: updateProjectMutateMock, isPending: false, error: null }),
  useUploadAttachment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useImportSiteDxf: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useImportSiteSvg: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useImportSitePdf: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateSitePdfPage: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSiteLayerAssets: () => ({
    byLayer: new Map(),
    errors: new Map(),
    loading: new Set(),
  }),
}));

vi.mock('../../components/Notifications.js', () => ({
  useWorkspaceUi: () => ({ notify: notifyMock }),
}));

vi.mock('../../components/SiteCanvas.js', () => ({
  SiteCanvas: ({
    onSelect,
    onBeforeEdit,
    onChange,
  }: {
    onSelect: (index: number | null) => void;
    onBeforeEdit: () => void;
    onChange: (next: Array<{ x: number; y: number }>) => void;
  }) => (
    <div data-testid="site-canvas-mock">
      <button type="button" onClick={() => onSelect(1)}>
        选中P2
      </button>
      <button
        type="button"
        onClick={() => {
          onBeforeEdit();
          onChange([
            { x: 0, y: 0 },
            { x: 70, y: 0 },
            { x: 60, y: 40 },
            { x: 0, y: 40 },
          ]);
        }}
      >
        拖动P2
      </button>
    </div>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
  setAgentDrawerOpenState(false);
  useSiteMock.mockReturnValue({ data: BASE_SITE, isLoading: false, error: null });
  useProjectMock.mockReturnValue({
    data: {
      id: PROJECT_ID,
      site_data: {
        width: 60,
        depth: 40,
        setbacks: { north: 5, south: 6, east: 4, west: 4 },
      },
    },
  });
});

describe('SiteStage', () => {
  it('展示场地属性、面积、周长与退线后可建面积，且无改动时保存按钮禁用', () => {
    render(<SiteStage projectId={PROJECT_ID} />);

    expect(screen.getByDisplayValue('南侧地块')).toBeInTheDocument();
    expect(screen.getByText('2400 ㎡')).toBeInTheDocument();
    expect(screen.getByText('200 m')).toBeInTheDocument();
    // (60 - 4 - 4) * (40 - 5 - 6) = 52 * 29 = 1508 ㎡ (62.8%)
    expect(screen.getByText('1508 ㎡ (62.8%)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存场地' })).toBeDisabled();
  });

  it('修改名称后支持 ⌘/Ctrl+S 快捷保存并触发成功提示', () => {
    updateMutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    render(<SiteStage projectId={PROJECT_ID} />);

    const nameInput = screen.getByLabelText('名称');
    fireEvent.change(nameInput, { target: { value: '中心广场地块' } });
    expect(screen.getByRole('button', { name: '保存场地' })).toBeEnabled();

    fireEvent.keyDown(window, { key: 's', metaKey: true });
    expect(updateMutateMock).toHaveBeenCalledWith(
      expect.objectContaining({ name: '中心广场地块', north_angle: 15 }),
      expect.any(Object),
    );
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '场地已保存' });
  });

  it('加内洞与清洞更新内洞计数、净用地面积与保存状态，且支持撤销与重做', () => {
    render(<SiteStage projectId={PROJECT_ID} />);

    const clearBtn = screen.getByRole('button', { name: '清洞' });
    const undoBtn = screen.getByRole('button', { name: '撤销' });
    const redoBtn = screen.getByRole('button', { name: '重做' });
    expect(clearBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '加内洞' }));
    expect(screen.getByText(/洞1 · 4 点 · 4×4 m/)).toBeInTheDocument();
    expect(screen.getByText('2384 ㎡')).toBeInTheDocument();
    expect(screen.getByText('未保存')).toBeInTheDocument();
    expect(clearBtn).toBeEnabled();

    fireEvent.click(clearBtn);
    expect(screen.queryByText(/洞1/)).not.toBeInTheDocument();
    expect(clearBtn).toBeDisabled();

    // 撤销「清洞」恢复内洞，再撤销「加内洞」回到干净状态
    fireEvent.click(undoBtn);
    expect(screen.getByText(/洞1 · 4 点 · 4×4 m/)).toBeInTheDocument();
    expect(screen.getByText('未保存')).toBeInTheDocument();

    fireEvent.click(undoBtn);
    expect(screen.queryByText(/洞1/)).not.toBeInTheDocument();
    expect(screen.queryByText('未保存')).not.toBeInTheDocument();

    // 重做恢复内洞
    fireEvent.click(redoBtn);
    expect(screen.getByText(/洞1 · 4 点 · 4×4 m/)).toBeInTheDocument();
  });

  it('选中顶点可编辑坐标，并支持撤销与重做恢复面积', () => {
    render(<SiteStage projectId={PROJECT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: '拖动P2' }));
    expect(screen.getByText('2600 ㎡')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(screen.getByText('2400 ㎡')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重做' }));
    expect(screen.getByText('2600 ㎡')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '选中P2' }));
    expect(screen.getByLabelText('X（m）')).toHaveValue(70);
  });

  it('支持快速生成地块预设形状并可撤销恢复原红线', () => {
    render(<SiteStage projectId={PROJECT_ID} />);

    fireEvent.change(screen.getByLabelText('预设面宽（m）'), { target: { value: '80' } });
    fireEvent.change(screen.getByLabelText('预设进深（m）'), { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: '应用到红线' }));
    expect(screen.getByText('4000 ㎡')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(screen.getByText('2400 ㎡')).toBeInTheDocument();
  });

  it('点击 AI 场地分析以只读模式唤起 AgentDrawer 并附带退线可建指标', () => {
    const received: Array<{ prompt: string; requiresWrite?: boolean }> = [];
    const unsub = subscribeAgentOpen((req) => received.push(req));
    try {
      render(<SiteStage projectId={PROJECT_ID} />);
      fireEvent.click(screen.getByRole('button', { name: 'AI 场地分析' }));
      expect(received).toHaveLength(1);
      expect(received[0]!.requiresWrite).toBe(false);
      expect(received[0]!.prompt).toContain('2400 ㎡');
      expect(received[0]!.prompt).toContain('1508 ㎡');
    } finally {
      unsub();
    }
  });

  it('Agent 抽屉打开时隔离场地工作台 ⌘S / ⌘Z 快捷键，关闭后恢复', () => {
    render(<SiteStage projectId={PROJECT_ID} />);
    fireEvent.click(screen.getByRole('button', { name: '拖动P2' }));
    expect(screen.getByText('2600 ㎡')).toBeInTheDocument();

    setAgentDrawerOpenState(true);
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    fireEvent.keyDown(window, { key: 's', metaKey: true });
    expect(screen.getByText('2600 ㎡')).toBeInTheDocument();
    expect(updateMutateMock).not.toHaveBeenCalled();

    setAgentDrawerOpenState(false);
    fireEvent.keyDown(window, { key: 'z', metaKey: true });
    expect(screen.getByText('2400 ㎡')).toBeInTheDocument();
  });

  it('computeSetbackPolygon、buildPresetBoundary、snapPointToGrid 与 buildSiteSvg 正确工作', () => {
    const setback = computeSetbackPolygon(BASE_SITE.boundary, {
      north: 5,
      south: 6,
      east: 4,
      west: 4,
    });
    expect(setback).toEqual([
      { x: 4, y: 6 },
      { x: 56, y: 6 },
      { x: 56, y: 35 },
      { x: 4, y: 35 },
    ]);
    expect(
      computeSetbackPolygon(BASE_SITE.boundary, { north: 0, south: 0, east: 0, west: 0 }),
    ).toBeNull();
    // 退线过深（北 25 + 南 25 > 40）应返回 null
    expect(
      computeSetbackPolygon(BASE_SITE.boundary, { north: 25, south: 25, east: 4, west: 4 }),
    ).toBeNull();

    expect(buildPresetBoundary('l-shape', 60, 40)).toHaveLength(6);
    expect(buildPresetBoundary('trapezoid', 60, 40)).toHaveLength(4);
    expect(snapPointToGrid({ x: 12.34, y: 7.78 }, 0.5)).toEqual({ x: 12.5, y: 8 });

    const svg = buildSiteSvg({
      draft: BASE_SITE.boundary,
      holes: [
        [
          { x: 28, y: 18 },
          { x: 32, y: 18 },
          { x: 32, y: 22 },
          { x: 28, y: 22 },
        ],
      ],
      northAngle: 30,
      setbackPolygon: setback,
    });
    expect(svg).toContain('<svg ');
    expect(svg).toContain('20 m');
    expect(svg).toContain('>N</text>');
    expect(svg).toContain('points="0 0 60 0 60 40 0 40"');
    expect(svg).toContain('points="28 18 32 18 32 22 28 22"');
    expect(svg).toContain('points="4 6 56 6 56 35 4 35"');
  });

  it('支持录入四向规划退线并写回项目 site_data.setbacks', () => {
    updateProjectMutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    render(<SiteStage projectId={PROJECT_ID} />);

    const saveSetbacksBtn = screen.getByRole('button', { name: '保存退线' });
    expect(saveSetbacksBtn).toBeDisabled();
    expect(screen.getByLabelText('南侧退线')).toHaveValue(6);

    fireEvent.change(screen.getByLabelText('南侧退线'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('东侧退线'), { target: { value: '5' } });
    expect(saveSetbacksBtn).toBeEnabled();

    fireEvent.click(saveSetbacksBtn);
    expect(updateProjectMutateMock).toHaveBeenCalledWith(
      {
        id: PROJECT_ID,
        patch: {
          site_data: {
            setbacks: { north: 5, south: 8, east: 5, west: 4 },
          },
        },
      },
      expect.any(Object),
    );
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '规划退线已保存' });
  });

  it('支持地图选址弹窗快捷锚点定位并保存经纬度到 site_data.location', () => {
    updateProjectMutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    render(<SiteStage projectId={PROJECT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: '地图选址与截图' }));
    expect(screen.getByRole('dialog', { name: '地图选址与底图截取' })).toBeInTheDocument();

    // 验证双路径切换与自定义图源输入可见
    fireEvent.click(screen.getByRole('button', { name: '自定义图源' }));
    expect(screen.getByLabelText('自定义瓦片模板')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '路线 2：本地地图截图导入' }));
    expect(screen.getByRole('button', { name: '导入截图并保存选址' })).toBeDisabled();

    fireEvent.click(screen.getByRole('tab', { name: '路线 1：在线地图选点截屏' }));
    fireEvent.click(screen.getByRole('button', { name: '北京国贸' }));
    fireEvent.click(screen.getByRole('button', { name: '仅保存选址坐标' }));

    expect(updateProjectMutateMock).toHaveBeenCalledWith(
      {
        id: PROJECT_ID,
        patch: {
          site_data: {
            location: expect.objectContaining({
              lat: 39.9087,
              lng: 116.4605,
              address: '北京国贸',
            }),
          },
        },
      },
      expect.any(Object),
    );
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '地图选址已保存' });
  });

  it('支持自动识别场地焦点/保留物候选并保存要素到 site_data.features', () => {
    updateProjectMutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    render(<SiteStage projectId={PROJECT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: '加内洞' }));
    fireEvent.click(screen.getByRole('button', { name: '自动识别候选' }));

    expect(screen.getByDisplayValue('内洞保留物 #1')).toBeInTheDocument();
    expect(screen.getByDisplayValue('主临街焦点（最长边）')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保存要素' }));
    expect(updateProjectMutateMock).toHaveBeenCalledWith(
      {
        id: PROJECT_ID,
        patch: {
          site_data: {
            features: expect.arrayContaining([
              expect.objectContaining({ kind: 'preserved', name: '内洞保留物 #1' }),
              expect.objectContaining({ kind: 'focal', name: '主临街焦点（最长边）' }),
            ]),
          },
        },
      },
      expect.any(Object),
    );
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '已保存 2 项场地要素' });
  });

  it('支持修改自然环境分析风向/噪声面并保存到 site_data.environment', () => {
    updateProjectMutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    render(<SiteStage projectId={PROJECT_ID} />);

    fireEvent.change(screen.getByLabelText('夏季主导风向'), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText('主要城市噪声面'), { target: { value: 'south' } });
    fireEvent.click(screen.getByRole('button', { name: '保存环境' }));

    expect(updateProjectMutateMock).toHaveBeenCalledWith(
      {
        id: PROJECT_ID,
        patch: {
          site_data: {
            environment: expect.objectContaining({
              summerWindDeg: 150,
              noiseSide: 'south',
            }),
          },
        },
      },
      expect.any(Object),
    );
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '自然环境参数已保存' });
  });

  it('site-analysis 纯函数正确计算比例尺、日照、排水坡向与异形场地自动要素识别', () => {
    const mpp = mercatorMetersPerPixel(31.2397, 17);
    expect(mpp).toBeGreaterThan(0.8);
    expect(mpp).toBeLessThan(1.2);

    const solar = computeSiteSolarSummary(31.2, 0);
    expect(solar.summerNoonAltDeg).toBeCloseTo(82.2, 0);
    expect(solar.winterNoonAltDeg).toBeCloseTo(35.4, 0);
    expect(solar.winterShadowRatio).toBeGreaterThan(1.3);

    const drainage = computeTerrainDrainage({
      kind: 'contours',
      contours: [],
      spotLevels: [
        { x: 0, y: 0, z: 10 },
        { x: 50, y: 0, z: 10 },
        { x: 50, y: 40, z: 6 },
        { x: 0, y: 40, z: 6 },
      ],
      quality: 'ok',
    });
    expect(drainage).not.toBeNull();
    expect(drainage!.slopePercent).toBeGreaterThan(5);

    const lShape = buildPresetBoundary('l-shape', 60, 40);
    const detected = autoDetectSiteFeatures(
      lShape,
      [
        [
          { x: 10, y: 10 },
          { x: 14, y: 10 },
          { x: 14, y: 14 },
          { x: 10, y: 14 },
        ],
      ],
      null,
    );
    expect(detected.some((f) => f.kind === 'preserved')).toBe(true);
    expect(detected.some((f) => f.kind === 'focal')).toBe(true);
    expect(detected.some((f) => f.name.includes('异形地块核心节点'))).toBe(true);
  });
});
