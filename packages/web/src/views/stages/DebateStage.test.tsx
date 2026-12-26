import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeAgentOpen } from '../../lib/agent-stage-prompts.js';
import { DebateStage } from './DebateStage.js';

const createMutate = vi.fn();

vi.mock('../../lib/queries.js', () => ({
  useDebates: () => ({
    data: [
      {
        id: 1,
        project_id: 4,
        direction: '把中庭作为公共组织核心',
        rounds: [
          {
            dimension: '空间组织',
            pro: '增强流线可达性与采光',
            con: '占用核心有效面积',
            stance: 'support',
            weight: 0.35,
          },
          {
            dimension: '经济性',
            pro: '利于后期公共活动运营',
            con: '空调能耗略增',
            stance: 'neutral',
            weight: 0.25,
          },
        ],
        resolution: '采用偏心小中庭兼顾采光与得房率。',
        confidence: 0.82,
        model: 'gpt-4o',
        case_ids: [],
        created_at: '2026-12-22T08:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
  useCreateDebate: () => ({ mutate: createMutate, isPending: false, error: null }),
  useDeleteDebate: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DebateStage', () => {
  it('展示多维辩论结论、置信度与立场分布，并支持按 Enter 发起新辩论', () => {
    render(<DebateStage projectId={4} />);

    expect(screen.getByText('把中庭作为公共组织核心')).toBeInTheDocument();
    expect(screen.getByText('采用偏心小中庭兼顾采光与得房率。')).toBeInTheDocument();
    expect(screen.getByText('82%')).toBeInTheDocument();
    expect(screen.getByText('支持 1')).toBeInTheDocument();

    const input = screen.getByLabelText('辩论方向');
    fireEvent.change(input, { target: { value: '沿河退台形成观景平台' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(createMutate).toHaveBeenCalledWith(
      { direction: '沿河退台形成观景平台' },
      expect.any(Object),
    );
  });

  it('支持快速议题预填及一键唤起 Agent 提炼分歧或落到方案', () => {
    const onOpen = vi.fn();
    const unsubscribe = subscribeAgentOpen(onOpen);
    try {
      render(<DebateStage projectId={4} />);

      fireEvent.click(screen.getByRole('button', { name: '以中心中庭组织公共流线' }));
      expect(screen.getByLabelText('辩论方向')).toHaveValue('以中心中庭组织公共流线');

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 提炼分歧' }));
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('多维辩论'),
        }),
      );

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 落到方案 →' }));
      expect(onOpen).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('采用偏心小中庭兼顾采光与得房率'),
        }),
      );
    } finally {
      unsubscribe();
    }
  });
});
