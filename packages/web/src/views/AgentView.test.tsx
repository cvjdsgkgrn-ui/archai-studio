import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentView } from './AgentView.js';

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
  useCreateAgentSession: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAgentSession: () => ({ mutate: vi.fn() }),
  useDeleteAgentSession: () => ({ mutateAsync: vi.fn() }),
  useAppendChain: () => ({ mutate: vi.fn() }),
}));

vi.mock('./stages/registry.js', () => ({
  STAGE_VIEWS: {
    site: () => <div>attached-site-panel</div>,
    brief: () => <div>attached-brief-panel</div>,
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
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

    fireEvent.click(screen.getByRole('button', { name: '关闭右侧附属面板' }));
    expect(screen.queryByLabelText('附属阶段微调面板')).not.toBeInTheDocument();
  });
});
