import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChainStage } from './ChainStage.js';

const appendMutate = vi.fn();

vi.mock('../../lib/queries.js', () => ({
  useChain: () => ({
    data: [
      {
        id: 10,
        project_id: 4,
        seq: 1,
        kind: 'note',
        title: '南侧退线 6 米形成前广场',
        body: '结合临街视线与集散需求。',
        ref_type: '',
        ref_id: null,
        created_at: '2026-12-22T10:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
  useMeta: () => ({
    data: {
      chainKinds: [
        { key: 'note', label: '笔记' },
        { key: 'decision', label: '决策' },
      ],
    },
  }),
  useProject: () => ({ data: { id: 4, name: '昆曲剧场', brief: '戏曲演出中心', site: '60×40m', site_data: {} } }),
  useZonings: () => ({ data: [{ id: 1, name: '分区 A', zones: [{ id: 'z1', name: '主厅', area: 600 }] }] }),
  useMassings: () => ({ data: [{ id: 2, name: '体块 v1', blocks: [], total_floor_area: 1800, rules: {} }] }),
  useStyles: () => ({ data: [{ id: 3, name: '素雅木构', dims: [{ key: 'warmth', score: 4 }], leading: ['木构'] }] }),
  useAssets: () => ({ data: [] }),
  useAttachments: () => ({ data: [] }),
  useAppendChain: () => ({ mutate: appendMutate, isPending: false, error: null }),
  useDeleteChain: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ChainStage', () => {
  it('支持 ⌘Enter 快速追加思维链记录', () => {
    render(<ChainStage projectId={4} />);

    expect(screen.getByText('南侧退线 6 米形成前广场')).toBeInTheDocument();

    const titleInput = screen.getByLabelText('思维链标题');
    fireEvent.change(titleInput, { target: { value: '主观众厅置中降噪' } });
    fireEvent.keyDown(titleInput, { key: 'Enter', metaKey: true });

    expect(appendMutate).toHaveBeenCalledWith(
      { kind: 'note', title: '主观众厅置中降噪', body: '' },
      expect.any(Object),
    );
  });

  it('展示第 10 阶段全链路复盘摘要并支持一键唤起 Agent 生成汇报大纲', async () => {
    const { subscribeAgentOpen } = await import('../../lib/agent-stage-prompts.js');
    const spy = vi.fn();
    const unsub = subscribeAgentOpen(spy);
    try {
      render(<ChainStage projectId={4} />);

      expect(screen.getByText('全链路设计复盘与汇报大纲')).toBeInTheDocument();
      expect(screen.getByText(/10 阶段全链路完备度/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '✦ 生成方案汇报大纲（Agent）' }));
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('昆曲剧场'),
        }),
      );
    } finally {
      unsub();
    }
  });
});
