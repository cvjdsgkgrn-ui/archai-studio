import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openAgentDrawerWithPrompt, toggleAgentDrawer } from '../lib/agent-stage-prompts.js';
import { patchSpatialSync, resetSpatialSync } from '../lib/spatial-sync.js';
import { AgentDrawer } from './AgentDrawer.js';

const mocks = vi.hoisted(() => ({
  useAgentTools: vi.fn(),
  useAgentSessions: vi.fn(),
  useAgentSession: vi.fn(),
  useCreateAgentSession: vi.fn(),
  useAppendChain: vi.fn(),
  useUploadAttachment: vi.fn(),
  useProjects: vi.fn(),
  streamAgent: vi.fn(),
}));

vi.mock('../lib/queries.js', () => ({
  useAgentTools: mocks.useAgentTools,
  useAgentSessions: mocks.useAgentSessions,
  useAgentSession: mocks.useAgentSession,
  useCreateAgentSession: mocks.useCreateAgentSession,
  useAppendChain: mocks.useAppendChain,
  useUploadAttachment: mocks.useUploadAttachment,
  useProjects: mocks.useProjects,
}));

vi.mock('../lib/api.js', () => ({
  streamAgent: mocks.streamAgent,
}));

function renderDrawer(projectId: number | null = 1, stage?: string) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <AgentDrawer projectId={projectId} stage={stage} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  resetSpatialSync();
  mocks.useAgentTools.mockReturnValue({
    data: { ai: { ready: false, provider: 'mock', model: '', hint: '离线' }, tools: [] },
  });
  mocks.useProjects.mockReturnValue({ data: [] });
  mocks.useAgentSessions.mockReturnValue({ data: [] });
  mocks.useAgentSession.mockReturnValue({ data: null });
  mocks.useCreateAgentSession.mockReturnValue({
    mutateAsync: vi.fn().mockResolvedValue({ id: 101 }),
    isPending: false,
  });
  mocks.useAppendChain.mockReturnValue({ mutate: vi.fn(), isPending: false });
  mocks.useUploadAttachment.mockReturnValue({ mutateAsync: vi.fn(), isPending: false });
});

describe('AgentDrawer 独立侧边弹窗', () => {
  it('默认收起且不渲染右下角浮动按钮，按 ⌘J 展开，按 Esc 收起，且不包含全屏跳转按钮', () => {
    renderDrawer(1, 'site');

    expect(screen.queryByRole('button', { name: '打开 Agent 弹窗' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Agent 侧边弹窗')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    expect(screen.getByLabelText('Agent 侧边弹窗')).toBeInTheDocument();
    expect(screen.getByText('1. 场地')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /全屏/ })).not.toBeInTheDocument();
    // 在项目工作台内时自动锁定当前项目，不渲染冗余项目下拉
    expect(screen.queryByLabelText('工作项目')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByLabelText('Agent 侧边弹窗')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    expect(screen.getByLabelText('Agent 侧边弹窗')).toBeInTheDocument();
  });

  it('响应 toggleAgentDrawer 原地展开/收起，且不改变当前页面路由', () => {
    window.location.hash = '#/p/1/cases';
    renderDrawer(1, 'cases');

    act(() => {
      toggleAgentDrawer();
    });
    expect(screen.getByLabelText('Agent 侧边弹窗')).toBeInTheDocument();
    expect(window.location.hash).toBe('#/p/1/cases');

    act(() => {
      toggleAgentDrawer();
    });
    expect(screen.queryByLabelText('Agent 侧边弹窗')).not.toBeInTheDocument();
    expect(window.location.hash).toBe('#/p/1/cases');
  });

  it('响应 openAgentDrawerWithPrompt 原地展开并支持预填或自动触发执行', async () => {
    mocks.streamAgent.mockResolvedValue(undefined);
    renderDrawer(1, 'massing');

    act(() => {
      openAgentDrawerWithPrompt('调整体块「主展厅」（id=b1）：', { autoRun: false });
    });
    expect(screen.getByLabelText('Agent 侧边弹窗')).toBeInTheDocument();
    expect(screen.getByDisplayValue('调整体块「主展厅」（id=b1）：')).toBeInTheDocument();
    expect(mocks.streamAgent).not.toHaveBeenCalled();

    await act(async () => {
      openAgentDrawerWithPrompt('核算体块「主展厅」（id=b1，总高 12m，北纬 32°）冬至日照影长', {
        autoRun: true,
      });
    });
    expect(mocks.streamAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        projectId: 1,
        stage: 'massing',
        allowWrite: false,
        question: '核算体块「主展厅」（id=b1，总高 12m，北纬 32°）冬至日照影长',
      }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
  });

  it('默认处于只读隔离模式，显式开启「允许写入」后才允许写库并精确同步受影响阶段', async () => {
    mocks.streamAgent.mockImplementation(
      async (
        _req: unknown,
        onEvent: (evt: {
          type: string;
          step?: { round: number; tool: string; ok: boolean; ms: number; summary: string };
        }) => void,
      ) => {
        onEvent({
          type: 'step',
          step: { round: 1, tool: 'save_massing_form', ok: true, ms: 12, summary: '已更新体块' },
        });
      },
    );
    const qc = new QueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');
    render(
      <QueryClientProvider client={qc}>
        <AgentDrawer projectId={1} stage="massing" />
      </QueryClientProvider>,
    );

    // 1. 收到带 requiresWrite 的工作台指令时，保持只读隔离并给出授权提示
    act(() => {
      openAgentDrawerWithPrompt('一键平移纠偏', { autoRun: false, requiresWrite: true });
    });
    expect(screen.getByText('只读隔离模式')).toBeInTheDocument();
    expect(screen.getByText(/当前处于只读隔离模式/)).toBeInTheDocument();

    // 2. 显式开启「允许写入」并发送后，streamAgent 携带 allowWrite=true 且仅刷新 massings + overview
    fireEvent.click(screen.getByRole('switch', { name: '切换工作台写入权限' }));
    expect(screen.getByText('已授权写入工作台')).toBeInTheDocument();

    await act(async () => {
      openAgentDrawerWithPrompt('把主展厅向北平移 2m', { autoRun: true });
    });

    expect(mocks.streamAgent).toHaveBeenCalledWith(
      expect.objectContaining({ allowWrite: true }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
    const invalidatedKeys = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(invalidatedKeys).toContain(JSON.stringify(['massings', 1]));
    expect(invalidatedKeys).toContain(JSON.stringify(['overview', 1]));
    expect(invalidatedKeys).not.toContain(JSON.stringify(['cases', 1]));
    expect(screen.getByText('已同步工作台：体块')).toBeInTheDocument();
  });

  it('空间阶段同步显示 spatial-sync 实时焦点，并支持一键带焦点提问', () => {
    patchSpatialSync(1, {
      activeFloor: 2,
      elevationDir: 'east',
      liveCutOffsetM: 1.5,
      selectedBlockId: 'b2',
    });
    renderDrawer(1, 'deepen');

    act(() => {
      toggleAgentDrawer();
    });

    expect(screen.getByText(/2F · 东立面 · 剖切 \+1\.5m · 体块 b2/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '带焦点提问' }));
    expect(
      screen.getByDisplayValue(/2F，东立面，剖切 \+1\.5m，体块 b2/),
    ).toBeInTheDocument();
  });
});
