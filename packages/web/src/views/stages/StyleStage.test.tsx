import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeAgentOpen } from '../../lib/agent-stage-prompts.js';
import { StyleStage } from './StyleStage.js';

const createMutate = vi.fn();

vi.mock('../../lib/queries.js', () => ({
  useStyles: () => ({
    data: [
      {
        id: 2,
        project_id: 4,
        leading: ['地域转译', '现代简约'],
        dims: [
          { label: '地域转译', score: 86, hits: ['粉墙黛瓦', '水院'] },
          { label: '现代简约', score: 74, hits: ['体块干净'] },
          { label: '生态自然', score: 62, hits: ['庭院绿化'] },
        ],
        suggestion: '建议控制屋面坡度并采用浅灰石材与木格栅。',
        mode: 'rules',
        created_at: '2026-12-22T09:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
  useCreateStyle: () => ({ mutate: createMutate, isPending: false, error: null }),
  useDeleteStyle: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

describe('StyleStage', () => {
  it('展示风格倾向、六维雷达图、命中关键词并支持触发新一轮评估', () => {
    render(<StyleStage projectId={4} />);

    expect(screen.getByText('倾向：地域转译、现代简约')).toBeInTheDocument();
    expect(screen.getByText('建议控制屋面坡度并采用浅灰石材与木格栅。')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '风格维度雷达图' })).toBeInTheDocument();
    expect(screen.getByText('粉墙黛瓦')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '评估一次' }));
    expect(createMutate).toHaveBeenCalledTimes(1);
  });

  it('支持通过「让 Agent 深度评估」与「生成立面与材质控制项 →」唤起 AgentDrawer', () => {
    const onOpen = vi.fn();
    const unsubscribe = subscribeAgentOpen(onOpen);
    try {
      render(<StyleStage projectId={4} />);

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 深度评估' }));
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('六维风格评估'),
        }),
      );

      fireEvent.click(screen.getByRole('button', { name: '生成立面与材质控制项 →' }));
      expect(onOpen).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('地域转译、现代简约'),
        }),
      );
    } finally {
      unsubscribe();
    }
  });
});
