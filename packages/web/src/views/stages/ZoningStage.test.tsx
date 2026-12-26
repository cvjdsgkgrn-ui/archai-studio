import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Meta, Project, Zoning } from '../../lib/types.js';

// ZoneCanvas 依赖真实画布与指针事件，jsdom 下换成占位；zoneStyle 被 ZoneEditor 在模块层引用，必须一并给出。
vi.mock('../../components/ZoneCanvas.js', () => ({
  ZoneCanvas: () => <div data-testid="zone-canvas" />,
  zoneStyle: () => ({ fill: '#dbe1ea', line: '#9aa8bc' }),
}));

const { navigateMock } = vi.hoisted(() => ({ navigateMock: vi.fn() }));

vi.mock('../../lib/router.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/router.js')>();
  return {
    ...actual,
    navigate: navigateMock,
  };
});

vi.mock('../../lib/queries.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/queries.js')>();
  return {
    ...actual,
    useProject: vi.fn(),
    useSite: vi.fn(),
    useOverview: vi.fn(),
    useZonings: vi.fn(),
    useMeta: vi.fn(),
    useCreateZoning: vi.fn(),
    useUpdateZoning: vi.fn(),
    useCreateMassing: vi.fn(),
    useDeleteZoning: vi.fn(),
    useDuplicateZoning: vi.fn(),
  };
});

import { subscribeAgentOpen } from '../../lib/agent-stage-prompts.js';
import {
  useCreateMassing,
  useCreateZoning,
  useDeleteZoning,
  useDuplicateZoning,
  useMeta,
  useOverview,
  useProject,
  useSite,
  useUpdateZoning,
  useZonings,
} from '../../lib/queries.js';
import { ZoningStage } from './ZoningStage.js';

const project: Project = {
  id: 1,
  name: '测试项目',
  brief: '一座社区图书馆',
  site: '苏州，约 2400 ㎡',
  site_data: { width: 60, depth: 40 },
  archived: null,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
};

const meta: Meta = {
  version: '1.3.2',
  stages: [],
  styleDims: [],
  shapeDims: [],
  functionDims: [],
  zoneKinds: [
    { key: 'volume', label: '建筑体量' },
    { key: 'plaza', label: '广场' },
  ],
  componentTypes: [],
  imageGroups: [],
  chainKinds: [],
  assetKinds: [],
  debateDimensions: [],
};

const zoning: Zoning = {
  id: 7,
  project_id: 1,
  name: '方案 A · 沿街展开',
  analysis: '沿街布置阅读区，后院留给设备与卸货。',
  zones: [
    {
      id: 'z1',
      label: '阅览',
      kind: 'volume',
      weight: 1,
      floors: 2,
      x: 0,
      y: 0,
      w: 40,
      h: 60,
      area: 480,
      color: '#cbd8ec',
      note: '',
    },
  ],
  svg: '',
  strategy: '沿街展开',
  site_w: 60,
  site_d: 40,
  site_area: 2400,
  revision: 1,
  zone_count: 1,
  legacy_note: '',
  created_at: '2026-12-02T00:00:00Z',
};

function queryResult<T>(data: T) {
  return {
    data,
    error: null,
    isPending: false,
    isLoading: false,
    isError: false,
    isSuccess: true,
    status: 'success',
    fetchStatus: 'idle',
    refetch: vi.fn(),
  } as never;
}

function mutationResult() {
  return {
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    error: null,
    isPending: false,
    isError: false,
    isSuccess: false,
    reset: vi.fn(),
  } as never;
}

function setZonings(zonings: Zoning[]) {
  vi.mocked(useZonings).mockReturnValue(queryResult(zonings));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useProject).mockReturnValue(queryResult(project));
  vi.mocked(useSite).mockReturnValue(queryResult(null));
  vi.mocked(useOverview).mockReturnValue(queryResult({ stale: {} }));
  vi.mocked(useMeta).mockReturnValue(queryResult(meta));
  vi.mocked(useCreateZoning).mockReturnValue(mutationResult());
  vi.mocked(useUpdateZoning).mockReturnValue(mutationResult());
  vi.mocked(useCreateMassing).mockReturnValue(mutationResult());
  vi.mocked(useDeleteZoning).mockReturnValue(mutationResult());
  vi.mocked(useDuplicateZoning).mockReturnValue(mutationResult());
  setZonings([zoning]);
});

describe('ZoningStage', () => {
  it('有分区数据时渲染分区名与分区数量', async () => {
    render(<ZoningStage projectId={1} />);

    expect((await screen.findAllByText('方案 A · 沿街展开')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/1 个分区 · 基地 60×40 m/)).toBeInTheDocument();
    expect(screen.getByTestId('zone-canvas')).toBeInTheDocument();
  });

  it('没有分区时显示空态文案', async () => {
    setZonings([]);
    render(<ZoningStage projectId={1} />);

    expect(await screen.findByText('还没有分区。点上面的「生成一版」。')).toBeInTheDocument();
    expect(screen.queryByText('方案 A · 沿街展开')).not.toBeInTheDocument();
  });

  it('主操作按钮存在，且支持从分区卡片一键生成体块并跳转到体块阶段', async () => {
    const createMassingMutate = vi.fn((_body, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    vi.mocked(useCreateMassing).mockReturnValue({
      ...(mutationResult() as Record<string, unknown>),
      mutate: createMassingMutate,
    } as never);

    render(<ZoningStage projectId={1} />);

    const button = await screen.findByRole('button', { name: '生成一版' });
    expect(button).toBeInTheDocument();
    expect(button).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: '生成体块 →' }));
    expect(createMassingMutate).toHaveBeenCalledWith({ zoning_id: 7 }, expect.any(Object));
    expect(navigateMock).toHaveBeenCalledWith({ name: 'project', projectId: 1, stage: 'massing' });
  });

  it('上游更新触发 stale.zoning 提示条并支持一键按最新条件重算分区', async () => {
    const createZoningMutate = vi.fn();
    vi.mocked(useOverview).mockReturnValue(
      queryResult({ stale: { zoning: { reasons: ['场地边界已更新'] } } }),
    );
    vi.mocked(useCreateZoning).mockReturnValue({
      ...(mutationResult() as Record<string, unknown>),
      mutate: createZoningMutate,
    } as never);

    render(<ZoningStage projectId={1} />);

    expect(await screen.findByText('上游场地或任务书已更新，当前分区可能已过期')).toBeInTheDocument();
    expect(screen.getByText('场地边界已更新')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '按最新条件重算分区' }));
    expect(createZoningMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        brief: project.brief,
        site: project.site,
      }),
      expect.any(Object),
    );
  });

  it('分区超出场地红线时提供「让 Agent 优化越界」一键唤起入口', async () => {
    const baseZone = zoning.zones[0];
    if (!baseZone) throw new Error('missing fixture zone');
    setZonings([
      {
        ...zoning,
        zones: [
          {
            ...baseZone,
            x: 80,
            y: 80,
            w: 40,
            h: 40,
          },
        ],
      },
    ]);
    vi.mocked(useSite).mockReturnValue(
      queryResult({
        area: 100,
        boundary: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
          { x: 0, y: 10 },
        ],
        holes: [],
      }),
    );
    const onOpen = vi.fn();
    const unsubscribe = subscribeAgentOpen(onOpen);
    try {
      render(<ZoningStage projectId={1} />);
      const btn = await screen.findByRole('button', { name: '让 Agent 优化越界' });
      fireEvent.click(btn);
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('越出场地红线'),
        }),
      );
    } finally {
      unsubscribe();
    }
  });

  it('分区改名后支持通过右侧面积对账面板手动绑定并持久化 program_bindings', async () => {
    const updateZoningMutate = vi.fn();
    vi.mocked(useUpdateZoning).mockReturnValue({
      ...(mutationResult() as Record<string, unknown>),
      mutate: updateZoningMutate,
    } as never);
    vi.mocked(useProject).mockReturnValue(
      queryResult({
        ...project,
        site_data: {
          width: 60,
          depth: 40,
          brief_spec: {
            programs: [{ name: '主阅览大厅', area: 960, count: 1 }],
          },
        },
      }),
    );
    setZonings([
      {
        ...zoning,
        zones: [
          {
            ...zoning.zones[0]!,
            id: 'z-renamed',
            label: '光影盒',
            area: 480,
            floors: 2,
          },
        ],
      },
    ]);

    render(<ZoningStage projectId={1} />);

    expect(await screen.findByText('未落位')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '绑定' }));
    fireEvent.click(screen.getByRole('button', { name: '+ 光影盒' }));
    fireEvent.click(screen.getByRole('button', { name: '保存绑定' }));

    expect(updateZoningMutate).toHaveBeenCalledWith(
      {
        id: 7,
        patch: { program_bindings: { 主阅览大厅: ['z-renamed'] } },
      },
      expect.any(Object),
    );
  });

  it('支持切换至泡泡图推敲模式、添加无面积泡泡并一键生成平面分区', async () => {
    const createZoningMutate = vi.fn((_body, opts?: { onSuccess?: (z: Zoning) => void }) => {
      opts?.onSuccess?.({ ...zoning, id: 99, name: '泡泡图规划分区', strategy: 'bubble' });
    });
    vi.mocked(useCreateZoning).mockReturnValue({
      ...(mutationResult() as Record<string, unknown>),
      mutate: createZoningMutate,
    } as never);

    render(<ZoningStage projectId={1} />);

    fireEvent.click(await screen.findByRole('tab', { name: '泡泡图推敲' }));
    expect(screen.getByText('功能关系泡泡图 → 平面分区')).toBeInTheDocument();

    // 添加一个不填面积的自由泡泡
    fireEvent.change(screen.getByLabelText('泡泡功能名称'), { target: { value: '屋顶花园咖啡' } });
    fireEvent.click(screen.getByRole('button', { name: '+ 添加泡泡' }));
    expect(screen.getByText('屋顶花园咖啡')).toBeInTheDocument();

    // 理顺关系并一键转平面分区
    fireEvent.click(screen.getByRole('button', { name: '✦ 理顺泡泡关系' }));
    fireEvent.click(screen.getByRole('button', { name: '按泡泡生成平面分区 →' }));

    expect(createZoningMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        strategy: 'bubble',
        zones: expect.arrayContaining([
          expect.objectContaining({ label: '屋顶花园咖啡' }),
        ]),
        site_data: expect.objectContaining({
          bubbleDiagram: expect.objectContaining({
            nodes: expect.arrayContaining([
              expect.objectContaining({ label: '屋顶花园咖啡', area: null }),
            ]),
          }),
        }),
      }),
      expect.any(Object),
    );
  });
});
