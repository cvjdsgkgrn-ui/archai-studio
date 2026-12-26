import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { subscribeAgentOpen } from '../../lib/agent-stage-prompts.js';
import { BriefStage } from './BriefStage.js';

const PROJECT_ID = 3;

/** 只写页面真正读的字段，形状跟后端契约一致。 */
const PROJECT = {
  id: PROJECT_ID,
  name: '街角小剧场',
  brief: '原文',
  site: '基地描述',
  site_data: { width: 60, depth: 40, street: '南侧' },
};

// vi.mock 会被提升到 import 之前，桩函数得先用 vi.hoisted 建好。
const {
  useProjectMock,
  useSiteMock,
  mutateMock,
  mutateAsyncMock,
  createZoningMutateAsyncMock,
  navigateMock,
} = vi.hoisted(() => ({
  useProjectMock: vi.fn(),
  useSiteMock: vi.fn(),
  mutateMock: vi.fn(),
  mutateAsyncMock: vi.fn(),
  createZoningMutateAsyncMock: vi.fn(),
  navigateMock: vi.fn(),
}));

vi.mock('../../lib/router.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/router.js')>();
  return {
    ...actual,
    navigate: navigateMock,
  };
});

// 路径必须与 BriefStage.tsx 内部的 '../../lib/queries.js' 指向同一个模块。
vi.mock('../../lib/queries.js', () => ({
  useProject: useProjectMock,
  useSite: useSiteMock,
  useUpdateProject: () => ({
    mutate: mutateMock,
    mutateAsync: mutateAsyncMock,
    isPending: false,
    error: null,
  }),
  useCreateZoning: () => ({
    mutateAsync: createZoningMutateAsyncMock,
    isPending: false,
    error: null,
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  useProjectMock.mockReturnValue({ data: PROJECT });
  useSiteMock.mockReturnValue({ data: undefined });
});

describe('BriefStage', () => {
  it('项目名输入框回填项目名称', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    const nameInput = screen.getByDisplayValue('街角小剧场');
    expect(nameInput.tagName).toBe('INPUT');
  });

  it('「设计任务」文本域回填任务书原文', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    const briefBox = screen.getByDisplayValue('原文');
    expect(briefBox.tagName).toBe('TEXTAREA');
    expect(briefBox).toHaveValue('原文');
  });

  it('没有改动时「保存任务书」按钮是 disabled', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    expect(screen.getByRole('button', { name: '保存任务书' })).toBeDisabled();
  });

  it('显示第 1 阶段场地外框并能从基地描述解析宽高与临街方向', () => {
    useSiteMock.mockReturnValue({
      data: {
        boundary: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 60, y: 40 },
          { x: 0, y: 40 },
        ],
        area: 2400,
      },
    });
    render(<BriefStage projectId={PROJECT_ID} />);

    expect(screen.getByText('60 × 40 m')).toBeInTheDocument();
    expect(screen.getByText(/净用地 2400 ㎡/)).toBeInTheDocument();

    const siteBox = screen.getByDisplayValue('基地描述');
    fireEvent.change(siteBox, { target: { value: '基地 72m×48m，北侧临街' } });

    expect(screen.getByText('72 m')).toBeInTheDocument();
    expect(screen.getByText('48 m')).toBeInTheDocument();
    expect(screen.getByText('北侧')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '保存任务书' }));
    expect(mutateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: PROJECT_ID,
        patch: expect.objectContaining({
          site_data: expect.objectContaining({
            width: 72,
            depth: 48,
            area: 3456,
            street: 'north',
          }),
        }),
      }),
      expect.any(Object),
    );
  });

  it('点击「让 Agent 核对预算」唤起 AgentDrawer 并自动执行', () => {
    const onOpen = vi.fn();
    const unsubscribe = subscribeAgentOpen(onOpen);
    try {
      render(<BriefStage projectId={PROJECT_ID} />);
      fireEvent.click(screen.getByRole('button', { name: '让 Agent 核对预算' }));
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('任务书'),
        }),
      );
    } finally {
      unsubscribe();
    }
  });

  it('改动后点击「保存并生成分区 →」串联保存任务书、生成分区并跳转', async () => {
    mutateAsyncMock.mockResolvedValue({});
    createZoningMutateAsyncMock.mockResolvedValue({});
    render(<BriefStage projectId={PROJECT_ID} />);

    fireEvent.change(screen.getByDisplayValue('原文'), { target: { value: '新增多功能厅 500㎡' } });
    fireEvent.click(screen.getByRole('button', { name: '保存并生成分区 →' }));

    await waitFor(() => {
      expect(mutateAsyncMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: PROJECT_ID,
          patch: expect.objectContaining({ brief: '新增多功能厅 500㎡' }),
        }),
      );
      expect(createZoningMutateAsyncMock).toHaveBeenCalledWith(expect.any(Object));
      expect(navigateMock).toHaveBeenCalledWith({
        name: 'project',
        projectId: PROJECT_ID,
        stage: 'zoning',
      });
    });
  });

  it('支持多业态模板叠加（城市更新 + 商业餐饮）并同步生成房间清单与正文', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    // 先套用第 2 张模板（城市更新 / 老厂房活化），再叠加第 5 张（复合商业 / 书店咖啡街区）
    const applyBtns = screen.getAllByRole('button', { name: '套用' });
    fireEvent.click(applyBtns[1]!);
    const mergeBtns = screen.getAllByRole('button', { name: '+叠加业态' });
    fireEvent.click(mergeBtns[4]!);

    const briefBox = screen.getByLabelText(/设计任务/) as HTMLTextAreaElement;
    expect(briefBox.value).toContain('多业态组合');
    expect(briefBox.value).toContain('旧建活化主展厅 480㎡');
    expect(briefBox.value).toContain('主力店（书店 / 买手） 360㎡');
  });

  it('自动承接第 1 阶段场地保留物与可改造物，并支持一键转入功能清单', () => {
    useProjectMock.mockReturnValue({
      data: {
        ...PROJECT,
        site_data: {
          ...PROJECT.site_data,
          features: [
            { id: 'f-keep', kind: 'preserved', name: '红砖烟囱', x: 10, y: 10, note: '工业地标' },
            { id: 'f-reno', kind: 'renovatable', name: '老厂房车间', x: 30, y: 20, note: '大跨桁架' },
          ],
        },
      },
    });
    useSiteMock.mockReturnValue({
      data: {
        boundary: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 60, y: 40 },
          { x: 0, y: 40 },
        ],
        area: 2400,
      },
    });
    render(<BriefStage projectId={PROJECT_ID} />);

    expect(screen.getByText('红砖烟囱')).toBeInTheDocument();
    expect(screen.getByText('老厂房车间')).toBeInTheDocument();

    const convertBtns = screen.getAllByRole('button', { name: '转入功能清单' });
    fireEvent.click(convertBtns[1]!);

    const briefBox = screen.getByLabelText(/设计任务/) as HTMLTextAreaElement;
    expect(briefBox.value).toContain('老厂房车间活化空间');
  });

  it('通过「导入 / 粘贴设计要求」拆解房间与约束并持久化到 site_data.briefSpec', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: /导入 \/ 粘贴设计要求/ }));
    const pasteBox = screen.getByLabelText('粘贴设计要求文本');
    fireEvent.change(pasteBox, {
      target: { value: '城市更新复合项目，包含精品客房 6间 每间40㎡、咖啡书店 180㎡，限高 16m。' },
    });
    fireEvent.click(screen.getByRole('button', { name: '替换为新任务书清单' }));

    fireEvent.click(screen.getByRole('button', { name: '保存任务书' }));
    expect(mutateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: PROJECT_ID,
        patch: expect.objectContaining({
          site_data: expect.objectContaining({
            briefSpec: expect.objectContaining({
              constraints: expect.objectContaining({ maxHeight: 16 }),
            }),
          }),
        }),
      }),
      expect.any(Object),
    );
  });

  it('支持勾选想要的效果/创新项、补充细节并一键生成逐条可打钩待办表', () => {
    render(<BriefStage projectId={PROJECT_ID} />);

    // 勾选预设创新效果「空中连廊 / 立体漫游」
    fireEvent.click(screen.getByRole('button', { name: /空中连廊 \/ 立体漫游/ }));
    // 添加自定义创新想法
    const customInput = screen.getByLabelText('自定义创新想法');
    fireEvent.change(customInput, { target: { value: '入口做可投影红砖景墙' } });
    fireEvent.click(screen.getByRole('button', { name: '添加自定义创新' }));

    // 一键从任务书同步待办
    fireEvent.click(screen.getByRole('button', { name: /从任务书一键生成\/同步待办/ }));

    const checkbox = screen.getByLabelText(/勾选待办-落位创新效果：空中连廊/);
    expect(checkbox).not.toBeChecked();
    fireEvent.click(checkbox);
    expect(checkbox).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: '保存任务书' }));
    expect(mutateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: PROJECT_ID,
        patch: expect.objectContaining({
          site_data: expect.objectContaining({
            briefSpec: expect.objectContaining({
              desiredEffects: ['sky_walk'],
              customInnovations: ['入口做可投影红砖景墙'],
              checklist: expect.arrayContaining([
                expect.objectContaining({
                  done: true,
                  category: 'innovation',
                }),
              ]),
            }),
          }),
        }),
      }),
      expect.any(Object),
    );
  });
});
