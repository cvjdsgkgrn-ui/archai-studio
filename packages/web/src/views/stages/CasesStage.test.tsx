import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { subscribeAgentOpen } from '../../lib/agent-stage-prompts.js';
import { CasesStage } from './CasesStage.js';

const PROJECT_ID = 3;

const CASES = [
  {
    id: 11,
    project_id: PROJECT_ID,
    title: '某美术馆',
    url: '',
    source: '手动录入',
    content: '单一体块的整体盒子，封闭立面，中庭串联公共空间。',
    note: '',
    tags: ['文化展厅'],
    external_meta: {
      architect: '测试事务所',
      massingStrategy: '单一体块退台处理',
      takeaways: '中庭采光井串联主展厅',
    },
    category_shape: '整体盒子',
    category_function: '中庭串联',
    image_count: 2,
    cover_image_id: 7,
    created_at: '2026-12-01T10:00:00+08:00',
  },
  {
    id: 12,
    project_id: PROJECT_ID,
    title: '油罐艺术中心',
    url: '',
    source: '内置原型库',
    content: '保留工业储油罐并植入覆土公园与展厅书店。',
    note: '',
    tags: ['工业改造'],
    external_meta: {
      massingStrategy: '覆土裙房串联独立筒体',
      takeaways: '保留构筑物作为视觉焦点',
    },
    category_shape: '散点组团',
    category_function: '自由漫游',
    image_count: 0,
    created_at: '2026-12-02T10:00:00+08:00',
  },
];

const PROJECT = {
  id: PROJECT_ID,
  name: '老厂房更新项目',
  brief: '',
  site: '',
  site_data: {
    siteFeatures: [{ id: 'f1', kind: 'preserved', name: '红砖烟囱' }],
    briefSpec: {
      formats: ['renewal', 'retail'],
      rooms: [],
      checklist: [],
    },
  },
  archived: 0,
  created_at: null,
  updated_at: null,
};

const META = {
  shapeDims: ['整体盒子', '体块咬合', '散点组团'],
  functionDims: ['中庭串联', '线性并联', '自由漫游'],
};

const {
  useCasesMock,
  mutateMock,
  updateProjectMutateMock,
  discoverCasesApiMock,
  adoptCasesApiMock,
} = vi.hoisted(() => ({
  useCasesMock: vi.fn(),
  mutateMock: vi.fn(),
  updateProjectMutateMock: vi.fn(),
  discoverCasesApiMock: vi.fn(),
  adoptCasesApiMock: vi.fn(),
}));

vi.mock('../../lib/queries.js', () => ({
  useProject: () => ({ data: PROJECT }),
  useCases: useCasesMock,
  useMeta: () => ({ data: META }),
  useCreateCase: () => ({ mutate: mutateMock, isPending: false, error: null }),
  useFetchCase: () => ({ mutate: mutateMock, isPending: false, error: null }),
  useUpdateCase: () => ({ mutate: mutateMock, isPending: false, error: null }),
  useDeleteCase: () => ({ mutate: mutateMock, isPending: false, error: null }),
  useClassifyCase: () => ({ mutate: mutateMock, isPending: false, error: null }),
  useUploadAttachment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateProject: () => ({ mutate: updateProjectMutateMock, isPending: false }),
}));

vi.mock('../../lib/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api.js')>();
  return {
    ...actual,
    discoverCasesApi: discoverCasesApiMock,
    adoptCasesApi: adoptCasesApiMock,
  };
});

function renderStage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CasesStage projectId={PROJECT_ID} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useCasesMock.mockReturnValue({ data: CASES, isPending: false, error: null });
});

describe('CasesStage', () => {
  it('案例列表非空时渲染案例标题与分类标签', () => {
    renderStage();

    expect(screen.getByText('某美术馆')).toBeInTheDocument();
    expect(screen.getByText('外形：整体盒子')).toBeInTheDocument();
    expect(screen.getByText('功能：中庭串联')).toBeInTheDocument();
  });

  it('列表为空时显示空态文案与 Agent 推荐入口', () => {
    useCasesMock.mockReturnValue({ data: [], isPending: false, error: null });

    renderStage();

    expect(screen.getByText('还没有案例。')).toBeInTheDocument();
    expect(screen.queryByText('某美术馆')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '让 Agent 推荐对标案例' })).toBeInTheDocument();
  });

  it('「添加案例」卡片与「添加」按钮存在', () => {
    useCasesMock.mockReturnValue({ data: [], isPending: false, error: null });

    renderStage();

    expect(screen.getByText('添加案例')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '添加' })).toBeInTheDocument();
  });

  it('支持通过顶部「提炼空间原型」与单卡「Agent 拆解」唤起 AgentDrawer', () => {
    const onOpen = vi.fn();
    const unsubscribe = subscribeAgentOpen(onOpen);
    try {
      renderStage();

      fireEvent.click(screen.getByRole('button', { name: '提炼空间原型' }));
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('某美术馆'),
        }),
      );

      const decomposeBtns = screen.getAllByRole('button', { name: 'Agent 拆解' });
      fireEvent.click(decomposeBtns[0]!);
      expect(onOpen).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('拆解参考案例「某美术馆」'),
        }),
      );
    } finally {
      unsubscribe();
    }
  });

  it('支持承接双语关键词发起爬虫初筛并勾选采纳入库', async () => {
    discoverCasesApiMock.mockResolvedValue({
      candidates: [
        {
          id: 'cand-1',
          title: '景德镇御窑博物馆',
          url: '',
          source: '内置原型库 · 城市更新',
          sourceId: 'builtin',
          coverUrl: '',
          summary: '红砖拱体半地下植入遗址肌理',
          categoryShape: '院落围合',
          categoryFunction: '中庭串联',
          score: 92,
          matchReason: '命中「城市更新 / 红砖烟囱」',
          tags: ['城市更新'],
        },
      ],
      sourceStatuses: [
        {
          sourceId: 'builtin',
          label: '内置建筑原型库（离线可用）',
          status: 'ok',
          count: 1,
          browserUrl: '',
        },
      ],
      usedFallback: false,
    });
    adoptCasesApiMock.mockResolvedValue({ adopted: [{ id: 99 }], skipped: 0 });

    renderStage();

    // 自动承接了阶段 1 保留物「红砖烟囱」
    expect(screen.getByText(/保留红砖烟囱/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'AI 抓取并初筛候选' }));

    await waitFor(() => {
      expect(screen.getByText('景德镇御窑博物馆')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /采纳所选进入案例库（1）/ }));

    await waitFor(() => {
      expect(adoptCasesApiMock).toHaveBeenCalledWith(
        PROJECT_ID,
        expect.arrayContaining([expect.objectContaining({ title: '景德镇御窑博物馆' })]),
      );
    });
  });

  it('支持勾选 2 个案例展开横向对比并一键沉淀策略写入任务书待办', () => {
    renderStage();

    const compareCheckboxes = screen.getAllByLabelText('对比');
    fireEvent.click(compareCheckboxes[0]!);
    fireEvent.click(compareCheckboxes[1]!);

    expect(screen.getByText('已选 2 个案例并排对照')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '沉淀为下游策略并写入待办' }));

    expect(updateProjectMutateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: PROJECT_ID,
        patch: expect.objectContaining({
          site_data: expect.objectContaining({
            caseStrategies: expect.arrayContaining([
              expect.objectContaining({ caseTitle: '某美术馆' }),
              expect.objectContaining({ caseTitle: '油罐艺术中心' }),
            ]),
          }),
        }),
      }),
      expect.any(Object),
    );
  });
});
