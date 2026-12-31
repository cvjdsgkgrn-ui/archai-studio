import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Massing } from '../../lib/types.js';
import { MassingStage } from './MassingStage.js';

const PROJECT_ID = 9;

const BASE_MASSING: Massing = {
  id: 21,
  project_id: PROJECT_ID,
  zoning_id: 5,
  name: '主楼体量 v1',
  revision: 1,
  created_at: '2026-12-22T00:00:00Z',
  levels: [
    { id: 'L1', name: 'F1', elev: 0 },
    { id: 'L2', name: 'F2', elev: 4 },
    { id: 'L3', name: 'F3', elev: 8 },
  ],
  total_floor_area: 1800,
  rules: { site: { width: 60, depth: 40, area: 2400 } },
  blocks: [
    {
      id: 'b1',
      label: '主展厅',
      kind: 'volume',
      color: '#a3b9dc',
      note: '',
      ox: 10,
      oy: 8,
      mW: 30,
      mD: 20,
      layers: 3,
      floorH: 4,
      heights: [4, 4, 4],
      mH: 12,
      baseElev: 0,
      rotDeg: 0,
      roof: { type: 'flat', height: 0 },
    },
  ],
};

const {
  useMassingsMock,
  useZoningsMock,
  useSiteMock,
  useProjectMock,
  useOverviewMock,
  createMutateMock,
  createMutateAsyncMock,
  createZoningMutateAsyncMock,
  duplicateMutateMock,
  updateMutateMock,
  updateProjectMutateAsyncMock,
  deleteMutateMock,
  useImageGenStatusMock,
  renderAiImageMock,
  notifyMock,
} = vi.hoisted(() => ({
  useMassingsMock: vi.fn(),
  useZoningsMock: vi.fn(),
  useSiteMock: vi.fn(),
  useProjectMock: vi.fn(),
  useOverviewMock: vi.fn(),
  createMutateMock: vi.fn(),
  createMutateAsyncMock: vi.fn(),
  createZoningMutateAsyncMock: vi.fn(),
  duplicateMutateMock: vi.fn(),
  updateMutateMock: vi.fn(),
  updateProjectMutateAsyncMock: vi.fn(),
  deleteMutateMock: vi.fn(),
  useImageGenStatusMock: vi.fn(),
  renderAiImageMock: vi.fn(),
  notifyMock: vi.fn(),
}));

vi.mock('../../lib/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api.js')>();
  return {
    ...actual,
    renderAiImage: renderAiImageMock,
  };
});

vi.mock('../../lib/queries.js', () => ({
  useMassings: useMassingsMock,
  useZonings: useZoningsMock,
  useSite: useSiteMock,
  useProject: useProjectMock,
  useOverview: useOverviewMock,
  useImageGenStatus: useImageGenStatusMock,
  useCreateMassing: () => ({
    mutate: createMutateMock,
    mutateAsync: createMutateAsyncMock,
    isPending: false,
    error: null,
  }),
  useCreateZoning: () => ({
    mutateAsync: createZoningMutateAsyncMock,
    isPending: false,
    error: null,
  }),
  useDuplicateMassing: () => ({
    mutate: duplicateMutateMock,
    isPending: false,
    error: null,
  }),
  useUpdateMassing: () => ({ mutate: updateMutateMock, isPending: false, error: null, data: null }),
  useUpdateProject: () => ({ mutateAsync: updateProjectMutateAsyncMock, isPending: false }),
  useDeleteMassing: () => ({ mutate: deleteMutateMock, isPending: false, error: null }),
  useUploadAttachment: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('../../components/Notifications.js', () => ({
  useWorkspaceUi: () => ({ notify: notifyMock }),
}));

vi.mock('../../components/MassingViewer.js', () => ({
  MassingViewer: ({
    blocks,
    editMode,
    complianceById,
    buildableRect,
    siteEnv,
  }: {
    blocks: Array<{ id: string }>;
    editMode?: string;
    complianceById?: Record<string, { status: string }>;
    buildableRect?: { w: number; d: number } | null;
    siteEnv?: { enabled: boolean; atmosphere: string; items: unknown[] } | null;
  }) => (
    <div
      data-testid="massing-viewer-mock"
      data-mode={editMode}
      data-b1-status={complianceById?.b1?.status ?? 'none'}
      data-buildable={buildableRect ? `${buildableRect.w}x${buildableRect.d}` : 'none'}
      data-env-enabled={siteEnv?.enabled ? 'yes' : 'no'}
      data-env-count={String(siteEnv?.items.length ?? 0)}
      data-env-atmosphere={siteEnv?.atmosphere ?? 'default'}
    >
      blocks:{blocks.length}
    </div>
  ),
}));

vi.mock('./MassingExports.js', () => ({
  MassingExports: () => <div data-testid="massing-exports-mock">导出面板</div>,
}));

vi.mock('./MassingBlockTable.js', () => ({
  MassingBlockTable: () => <div data-testid="massing-table-mock">退台表</div>,
  adjustmentText: () => '',
  blockOutsideSite: () => false,
}));

beforeEach(() => {
  vi.clearAllMocks();
  useMassingsMock.mockReturnValue({ data: [BASE_MASSING], isPending: false, error: null });
  useZoningsMock.mockReturnValue({ data: [{ id: 5, name: '分区方案 A' }] });
  useProjectMock.mockReturnValue({ data: { site: '', brief: '', site_data: {} } });
  useOverviewMock.mockReturnValue({ data: { stale: {} } });
  createZoningMutateAsyncMock.mockResolvedValue({ id: 99 });
  createMutateAsyncMock.mockResolvedValue({ id: 100 });
  updateProjectMutateAsyncMock.mockResolvedValue({});
  useImageGenStatusMock.mockReturnValue({
    data: {
      provider: 'disabled',
      model: 'gpt-image-1',
      size: '1536x1024',
      quality: 'standard',
      useReferenceImage: true,
      reuseAiKey: false,
      hasKey: false,
      ready: false,
      hint: '生图 API 尚未启用，请前往「设置 → AI 与模型 → 生图 API」开启并配置接口',
    },
  });
  renderAiImageMock.mockResolvedValue({
    imageBase64: 'iVBORw0KGgo=',
    mime: 'image/png',
    model: 'gpt-image-1',
    provider: 'openai',
    usedReferenceImage: false,
    revisedPrompt: 'photorealistic architectural render',
  });
  useSiteMock.mockReturnValue({
    data: {
      area: 2400,
      boundary: [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 40 },
        { x: 0, y: 40 },
      ],
      holes: [],
    },
  });
});

describe('MassingStage', () => {
  it('展示体块实时指标，空列表时显示引导文案', () => {
    const { rerender } = render(<MassingStage projectId={PROJECT_ID} />);
    expect(screen.getByText('主楼体量 v1')).toBeInTheDocument();
    expect(screen.getByText('1800 ㎡')).toBeInTheDocument();
    expect(screen.getByText('12 m')).toBeInTheDocument();
    expect(screen.getByText('属性检查器（1）')).toBeInTheDocument();

    useMassingsMock.mockReturnValue({ data: [], isPending: false, error: null });
    rerender(<MassingStage projectId={PROJECT_ID} />);
    expect(screen.getByText(/还没有体块/)).toBeInTheDocument();
  });

  it('新建体块、撤销/重做与 ⌘S 保存闭环正常工作', () => {
    updateMutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    render(<MassingStage projectId={PROJECT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: '新建体块' }));
    expect(screen.getByText('属性检查器（2）')).toBeInTheDocument();
    expect(screen.getByText(/未保存 · 1 步/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(screen.getByText('属性检查器（1）')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重做' }));
    expect(screen.getByText('属性检查器（2）')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 's', metaKey: true });
    expect(updateMutateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: BASE_MASSING.id,
        patch: expect.objectContaining({
          blocks: expect.arrayContaining([expect.objectContaining({ id: 'b1' })]),
        }),
      }),
      expect.any(Object),
    );
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '体块已保存' });
  });

  it('支持键盘微调旋转、切换右侧导出面板与展开退台表', () => {
    render(<MassingStage projectId={PROJECT_ID} />);

    fireEvent.keyDown(window, { key: ']' });
    expect(screen.getByLabelText('旋转角数值')).toHaveValue(5);

    fireEvent.click(screen.getByRole('tab', { name: '模型与导出' }));
    expect(screen.getByTestId('massing-exports-mock')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '逐层退台表' }));
    expect(screen.getByTestId('massing-table-mock')).toBeInTheDocument();
  });

  it('点击检查器内 Agent 协同按钮时携带选中体块上下文原地唤起弹窗', async () => {
    const { subscribeAgentOpen } = await import('../../lib/agent-stage-prompts.js');
    const spy = vi.fn();
    const unsub = subscribeAgentOpen(spy);
    try {
      render(<MassingStage projectId={PROJECT_ID} />);

      fireEvent.click(screen.getByRole('button', { name: '核算此体块日照' }));
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('id=b1'),
        }),
      );
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('总高 12m');
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('北纬 32°');

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 调形态' }));
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: false,
          prompt: expect.stringContaining('主展厅'),
        }),
      );
      expect(spy.mock.calls[1]?.[0]?.prompt).toContain('30×20m');

      fireEvent.click(screen.getByRole('button', { name: '核验红线合规' }));
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('massingId=21'),
        }),
      );
    } finally {
      unsub();
    }
  });

  it('有未保存 3D 草稿时若服务端 revision 递增，弹出冲突保护条且不静默覆盖草稿', () => {
    const { rerender } = render(<MassingStage projectId={PROJECT_ID} />);

    // 先在本地制造未保存修改（新增一块）
    fireEvent.click(screen.getByRole('button', { name: '新建体块' }));
    expect(screen.getByText('属性检查器（2）')).toBeInTheDocument();

    // 模拟外部（如 Agent）把服务端版本推升到 revision=2
    const remoteUpdated: Massing = {
      ...BASE_MASSING,
      revision: 2,
      blocks: [
        {
          ...BASE_MASSING.blocks[0]!,
          label: '主展厅（Agent 调优）',
        },
      ],
    };
    useMassingsMock.mockReturnValue({ data: [remoteUpdated], isPending: false, error: null });
    rerender(<MassingStage projectId={PROJECT_ID} />);

    // 冲突条出现，且本地草稿仍保留 2 块，未被静默覆盖
    expect(screen.getByText(/服务端体块已更新至修订 r2/)).toBeInTheDocument();
    expect(screen.getByText('属性检查器（2）')).toBeInTheDocument();

    // 点击「采用服务端新版本」后切换到远端版本并收起冲突条
    fireEvent.click(screen.getByRole('button', { name: '采用服务端新版本' }));
    expect(screen.getByText('属性检查器（1）')).toBeInTheDocument();
    expect(screen.queryByText(/服务端体块已更新至修订 r2/)).not.toBeInTheDocument();
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '已切换到服务端修订 r2' });
  });

  it('体块触及退线或冲出红线时实时高亮，并支持一键按超距唤起 Agent 退台纠偏', async () => {
    const { subscribeAgentOpen } = await import('../../lib/agent-stage-prompts.js');
    const spy = vi.fn();
    const unsub = subscribeAgentOpen(spy);
    try {
      useProjectMock.mockReturnValue({
        data: {
          site: '南侧退线 6m，东侧退线 4m',
          brief: '',
          site_data: {},
        },
      });
      render(<MassingStage projectId={PROJECT_ID} />);

      const viewer = await screen.findByTestId('massing-viewer-mock');
      expect(viewer).toHaveAttribute('data-buildable', '56x34');
      expect(viewer).toHaveAttribute('data-b1-status', 'ok');

      // 把体块向南推到 oy=16（底边 16+20=36 > 可建南边 34），触发超退线告警
      fireEvent.change(screen.getByLabelText('基点 Y (m)'), { target: { value: '16' } });
      expect(viewer).toHaveAttribute('data-b1-status', 'setback');
      expect(screen.getByText(/超出南侧退线 2 m/)).toBeInTheDocument();
      expect(screen.getByText(/超退线 1 块/)).toBeInTheDocument();

      // 点击「一键平移纠偏」，自动携带平移收进与超距参数及 massingId 唤起 AgentDrawer 并执行
      fireEvent.click(screen.getByRole('button', { name: '一键平移纠偏' }));
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('平移收进可建区'),
        }),
      );
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('南侧退台 2m');
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('id=b1');
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('massingId=21');

      // 继续推到 oy=22（底边 42 > 场地 40），升级为越红线告警
      fireEvent.change(screen.getByLabelText('基点 Y (m)'), { target: { value: '22' } });
      expect(viewer).toHaveAttribute('data-b1-status', 'redline');
      expect(screen.getByText(/超出场地红线/)).toBeInTheDocument();
      expect(screen.getByText(/越红线 1 块/)).toBeInTheDocument();
    } finally {
      unsub();
    }
  });

  it('顶部展示规划退线摘要，上游过期时支持一键先同步分区再生成体块', async () => {
    useProjectMock.mockReturnValue({
      data: { site: '南侧退线 6m，东侧退线 4m', brief: '社区文化馆', site_data: {} },
    });
    useOverviewMock.mockReturnValue({
      data: {
        stale: {
          zoning: { reasons: ['场地已更新'], upstream: ['site'] },
          massing: { reasons: ['场地与分区已更新'], upstream: ['site', 'zoning'] },
        },
      },
    });

    render(<MassingStage projectId={PROJECT_ID} />);

    expect(screen.getByText('退线 N0 S6 E4 W0 m')).toBeInTheDocument();
    expect(screen.getByText('上游设计条件已更新，当前体块可能已过期')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '先同步分区再生成体块' }));
    await vi.waitFor(() => {
      expect(createZoningMutateAsyncMock).toHaveBeenCalledTimes(1);
      expect(createMutateAsyncMock).toHaveBeenCalledWith({ zoning_id: 99 });
    });
  });

  it('空态按是否有分区分别提供一键生成分区并抬体块或由最新分区生成体块', async () => {
    useMassingsMock.mockReturnValue({ data: [], isPending: false, error: null });
    useZoningsMock.mockReturnValue({ data: [] });

    const { rerender } = render(<MassingStage projectId={PROJECT_ID} />);
    fireEvent.click(screen.getByRole('button', { name: '一键生成分区并抬体块' }));
    await vi.waitFor(() => {
      expect(createZoningMutateAsyncMock).toHaveBeenCalledTimes(1);
      expect(createMutateAsyncMock).toHaveBeenCalledWith({ zoning_id: 99 });
    });

    useZoningsMock.mockReturnValue({ data: [{ id: 5, name: '分区方案 A' }] });
    rerender(<MassingStage projectId={PROJECT_ID} />);
    fireEvent.click(screen.getByRole('button', { name: '立即由最新分区生成体块' }));
    expect(createMutateMock).toHaveBeenCalledWith({ zoning_id: null }, expect.any(Object));
  });

  it('多选体块对齐（西对齐）后支持撤销回退原位', () => {
    const twoBlockMassing: Massing = {
      ...BASE_MASSING,
      blocks: [
        BASE_MASSING.blocks[0]!,
        {
          ...BASE_MASSING.blocks[0]!,
          id: 'b2',
          label: '辅楼报告厅',
          ox: 28,
          oy: 12,
          mW: 16,
          mD: 12,
        },
      ],
    };
    useMassingsMock.mockReturnValue({ data: [twoBlockMassing], isPending: false, error: null });
    render(<MassingStage projectId={PROJECT_ID} />);

    // 切到 b2，确认初始 X=28
    fireEvent.change(screen.getByLabelText('当前体块'), { target: { value: 'b2' } });
    expect(screen.getByLabelText('基点 X (m)')).toHaveValue(28);

    // 全选 2 块并执行西对齐 -> b2 应贴齐到 minX=10
    fireEvent.click(screen.getByRole('button', { name: '全选' }));
    fireEvent.click(screen.getByRole('button', { name: '西对齐' }));
    expect(screen.getByLabelText('基点 X (m)')).toHaveValue(10);
    expect(screen.getByText(/未保存 · 1 步/)).toBeInTheDocument();

    // 撤销后回到 28
    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(screen.getByLabelText('基点 X (m)')).toHaveValue(28);
  });

  it('存在多版体块方案时展示方案指标对比矩阵，并支持一键唤起 Agent 对比方案', async () => {
    const { subscribeAgentOpen } = await import('../../lib/agent-stage-prompts.js');
    const spy = vi.fn();
    const unsub = subscribeAgentOpen(spy);
    try {
      const olderMassing: Massing = {
        ...BASE_MASSING,
        id: 20,
        name: '紧凑体量 v0',
        revision: 3,
        total_floor_area: 1200,
        blocks: [
          {
            ...BASE_MASSING.blocks[0]!,
            id: 'old-b1',
            layers: 2,
            heights: [4, 4],
            mH: 8,
          },
        ],
      };
      useMassingsMock.mockReturnValue({
        data: [BASE_MASSING, olderMassing],
        isPending: false,
        error: null,
      });

      render(<MassingStage projectId={PROJECT_ID} />);

      expect(screen.getByText('方案指标对比')).toBeInTheDocument();
      expect(screen.getByText('基准')).toBeInTheDocument();
      expect(screen.getByText('-600 ㎡')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '✦ 让 Agent 对比方案' }));
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('主楼体量 v1'),
        }),
      );
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('紧凑体量 v0');
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('GFA 1800㎡');
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('GFA 1200㎡');
    } finally {
      unsub();
    }
  });

  it('Agent 弹窗展开时隔离后台 3D 工作台快捷键，不误触发体块旋转或移动', async () => {
    const { setAgentDrawerOpenState } = await import('../../lib/agent-stage-prompts.js');
    try {
      render(<MassingStage projectId={PROJECT_ID} />);
      setAgentDrawerOpenState(true);
      fireEvent.keyDown(window, { key: ']' });
      expect(screen.getByLabelText('旋转角数值')).toHaveValue(0);

      setAgentDrawerOpenState(false);
      fireEvent.keyDown(window, { key: ']' });
      expect(screen.getByLabelText('旋转角数值')).toHaveValue(5);
    } finally {
      setAgentDrawerOpenState(false);
    }
  });

  it('形体草模面板支持单块雕塑与前序限高/决策核查，且多版方案仅挂载单一 3D 视口并支持切换', () => {
    const olderMassing: Massing = {
      ...BASE_MASSING,
      id: 20,
      name: '紧凑体量 v0',
      revision: 3,
      total_floor_area: 1200,
      blocks: [
        {
          ...BASE_MASSING.blocks[0]!,
          id: 'old-b1',
          layers: 2,
          heights: [4, 4],
          mH: 8,
        },
      ],
    };
    useProjectMock.mockReturnValue({
      data: {
        site: '',
        brief: '',
        site_data: {
          maxHeight: 10,
          debateDecisions: {
            spacePrinciples: ['南向退台留出露台'],
          },
        },
      },
    });
    useMassingsMock.mockReturnValue({
      data: [BASE_MASSING, olderMassing],
      isPending: false,
      error: null,
    });

    render(<MassingStage projectId={PROJECT_ID} />);

    // 仅挂载 1 个 3D 视口而不是 2 个
    expect(screen.getAllByTestId('massing-viewer-mock')).toHaveLength(1);

    // 切到形体草模页签，验证限高超标预警与第 4 阶段决策展示
    fireEvent.click(screen.getByRole('tab', { name: /形体草模/ }));
    expect(screen.getByText('超限高 +2 m')).toBeInTheDocument();
    expect(screen.getByText('南向退台留出露台')).toBeInTheDocument();

    // 点击平面切角，触发未保存草稿
    fireEvent.click(screen.getByRole('button', { name: '平面切角' }));
    expect(screen.getByText(/未保存 · 1 步/)).toBeInTheDocument();

    // 点击对比矩阵里的旧版方案行，直接切换当前 3D 工作台（验证切换后工作台显示 8 m 高度与 1200 ㎡）
    fireEvent.click(screen.getAllByText('紧凑体量 v0')[0]!);
    expect(screen.getAllByText('1200 ㎡').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/最高 8 m/)).toBeInTheDocument();
  });

  it('支持一键布景场地环境模型、切换渲染氛围、持久化保存并唤起 AI 效果图深化', async () => {
    const { subscribeAgentOpen } = await import('../../lib/agent-stage-prompts.js');
    const spy = vi.fn();
    const unsub = subscribeAgentOpen(spy);
    try {
      render(<MassingStage projectId={PROJECT_ID} />);

      const viewer = await screen.findByTestId('massing-viewer-mock');
      expect(viewer).toHaveAttribute('data-env-enabled', 'no');

      fireEvent.click(screen.getByRole('button', { name: /环境与渲染/ }));
      fireEvent.click(screen.getByRole('button', { name: '滨水景观' }));
      expect(viewer).toHaveAttribute('data-env-enabled', 'yes');
      expect(Number(viewer.getAttribute('data-env-count'))).toBeGreaterThan(5);
      expect(viewer).toHaveAttribute('data-env-atmosphere', 'golden-hour');

      fireEvent.click(screen.getByRole('button', { name: '蓝调黄昏' }));
      expect(viewer).toHaveAttribute('data-env-atmosphere', 'dusk-blue');

      fireEvent.click(screen.getByRole('button', { name: '保存场地布景' }));
      await vi.waitFor(() => {
        expect(updateProjectMutateAsyncMock).toHaveBeenCalledWith(
          expect.objectContaining({
            id: PROJECT_ID,
            patch: expect.objectContaining({
              site_data: expect.objectContaining({
                siteEnvironment: expect.objectContaining({
                  enabled: true,
                  preset: 'waterfront',
                  atmosphere: 'dusk-blue',
                }),
              }),
            }),
          }),
        );
      });

      fireEvent.click(screen.getByRole('button', { name: 'AI 效果图深化' }));
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('蓝调黄昏'),
        }),
      );
    } finally {
      unsub();
    }
  });

  it('未配置生图 API 时引导去设置，配置就绪后可直接调用生图 API 渲染并预览效果图', async () => {
    const { rerender } = render(<MassingStage projectId={PROJECT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: /环境与渲染/ }));
    fireEvent.click(screen.getByRole('button', { name: '✦ AI 渲染效果图' }));
    expect(screen.getByText('AI 渲染效果图未完成')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '前往配置生图 API' })).toBeInTheDocument();

    useImageGenStatusMock.mockReturnValue({
      data: {
        provider: 'openai',
        model: 'gpt-image-1',
        size: '1536x1024',
        quality: 'standard',
        useReferenceImage: false,
        reuseAiKey: false,
        hasKey: true,
        ready: true,
        hint: '',
      },
    });
    rerender(<MassingStage projectId={PROJECT_ID} />);
    expect(screen.getByText('生图 API · gpt-image-1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '✦ AI 渲染效果图' }));
    await vi.waitFor(() => {
      expect(renderAiImageMock).toHaveBeenCalledTimes(1);
      expect(screen.getByAltText('AI 建筑渲染图 - 主楼体量 v1')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '下载渲染图（PNG）' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '存入项目附件' })).toBeInTheDocument();
    });
  });
});
