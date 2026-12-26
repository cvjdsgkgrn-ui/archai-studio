import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setPendingAgentHandoff } from '../lib/agent-stage-prompts.js';
import { AgentView } from './AgentView.js';

const uploadMutateAsync = vi.fn();
const createSessionMutateAsync = vi.fn();
const streamAgentMock = vi.fn();

vi.mock('../lib/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api.js')>();
  return {
    ...actual,
    streamAgent: (...args: unknown[]) => streamAgentMock(...args),
  };
});

vi.mock('../lib/queries.js', () => ({
  useProjects: () => ({ data: [{ id: 1, name: '街角小剧场' }] }),
  useOverview: () => ({
    data: {
      stages: {
        site: 'done',
        brief: 'done',
        cases: 'pending',
      },
    },
  }),
  useAgentTools: () => ({
    data: {
      tools: [],
      forbidden: [],
      ai: { provider: 'mock', model: 'offline-mock', hasKey: false, ready: false, hint: '未配置' },
    },
  }),
  useAgentSessions: () => ({ data: [] }),
  useAgentSession: () => ({ data: undefined }),
  useCreateAgentSession: () => ({ mutateAsync: createSessionMutateAsync, isPending: false }),
  useUpdateAgentSession: () => ({ mutate: vi.fn() }),
  useDeleteAgentSession: () => ({ mutateAsync: vi.fn() }),
  useAppendChain: () => ({ mutate: vi.fn() }),
  useUploadAttachment: () => ({ mutateAsync: uploadMutateAsync, isPending: false }),
}));

vi.mock('./stages/registry.js', () => ({
  STAGE_VIEWS: {
    site: () => <div>attached-site-panel</div>,
    brief: () => <div>attached-brief-panel</div>,
    zoning: () => <div>attached-zoning-panel</div>,
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  createSessionMutateAsync.mockResolvedValue({ id: 10 });
  streamAgentMock.mockResolvedValue(undefined);
});

describe('AgentView 主控台与附属 10 阶段联动', () => {
  it('展示附属 10 阶段流程条与一键自动推进按钮，点击阶段可在右侧展开附属面板', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AgentView projectId={1} />
      </QueryClientProvider>,
    );

    expect(screen.getByLabelText('附属 10 阶段流程条')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '⚡ 一键自动推进' })).toBeInTheDocument();
    expect(screen.getByText(/附属 10 阶段 \(2\/10\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /1.*场地/ }));
    expect(screen.getByLabelText('附属阶段微调面板')).toBeInTheDocument();
    expect(screen.getByText('attached-site-panel')).toBeInTheDocument();
    expect(screen.getByText('上下文：1. 场地')).toBeInTheDocument();

    const separator = screen.getByRole('separator', { name: '调整附属阶段面板宽度' });
    expect(separator).toHaveAttribute('aria-valuenow', '480');
    fireEvent.keyDown(separator, { key: 'ArrowLeft' });
    expect(separator).toHaveAttribute('aria-valuenow', '496');
    fireEvent.doubleClick(separator);
    expect(separator).toHaveAttribute('aria-valuenow', '480');

    // ⌘. 可快捷收起并恢复上次展开的附属阶段
    fireEvent.keyDown(window, { key: '.', metaKey: true });
    expect(screen.queryByLabelText('附属阶段微调面板')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: '.', metaKey: true });
    expect(screen.getByLabelText('附属阶段微调面板')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '关闭右侧附属面板' }));
    expect(screen.queryByLabelText('附属阶段微调面板')).not.toBeInTheDocument();
  });

  it('对话框提供加号上传与发送按钮，上传后在输入框顶部展示可移除附件胶囊', async () => {
    uploadMutateAsync.mockResolvedValueOnce({
      id: 99,
      project_id: 1,
      name: '场地红线.dxf',
      kind: 'dxf',
      url: '/uploads/99',
      size: 2048,
      note: '',
      mime: 'application/dxf',
      created_at: '2026-12-23T00:00:00Z',
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AgentView projectId={1} />
      </QueryClientProvider>,
    );

    const sendBtn = screen.getByRole('button', { name: '发送' });
    expect(sendBtn).toBeDisabled();
    expect(screen.getByRole('button', { name: '上传附件' })).toBeInTheDocument();

    const fileInput = screen.getByLabelText('选择要上传的文件') as HTMLInputElement;
    const file = new File(['0\nSECTION\n'], '场地红线.dxf', { type: 'application/dxf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(uploadMutateAsync).toHaveBeenCalledWith(file);
      expect(screen.getByText('场地红线.dxf')).toBeInTheDocument();
      expect(sendBtn).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: '移除附件 场地红线.dxf' }));
    expect(screen.queryByText('场地红线.dxf')).not.toBeInTheDocument();
    expect(sendBtn).toBeDisabled();
  });

  it('输入 / 唤出建筑专业快捷指令菜单，支持筛选并用 Enter 填入，随后 Enter 直接发送', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AgentView projectId={1} />
      </QueryClientProvider>,
    );

    const textarea = screen.getByLabelText('下达设计指令') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: '/日照' } });

    const menu = screen.getByRole('listbox', { name: '专业建筑快捷指令' });
    expect(menu).toBeInTheDocument();
    expect(screen.getByText('冬至日照影长核算')).toBeInTheDocument();

    // 第一次 Enter 填入命令正文，不直接发送
    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(textarea.value).toContain('冬至日照影长');
    expect(streamAgentMock).not.toHaveBeenCalled();

    // Shift+Enter 换行不发送
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: true });
    expect(streamAgentMock).not.toHaveBeenCalled();

    // 普通 Enter 直接发送
    fireEvent.keyDown(textarea, { key: 'Enter' });
    await waitFor(() => {
      expect(streamAgentMock).toHaveBeenCalledTimes(1);
    });
  });

  it('承接 10 阶段全屏视图的交接，自动展开对应附属阶段并填入指令', () => {
    setPendingAgentHandoff({
      projectId: 1,
      stage: 'zoning',
      prompt: '检查分区越界与重叠',
      autoRun: false,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AgentView projectId={1} />
      </QueryClientProvider>,
    );

    expect(screen.getByText('attached-zoning-panel')).toBeInTheDocument();
    expect(screen.getByText('上下文：5. 分区')).toBeInTheDocument();
    expect((screen.getByLabelText('下达设计指令') as HTMLTextAreaElement).value).toBe(
      '检查分区越界与重叠',
    );
  });
});
