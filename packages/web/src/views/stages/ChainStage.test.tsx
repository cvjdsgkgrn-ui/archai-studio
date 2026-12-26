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
  useProject: () => ({ data: { id: 4, name: '昆曲剧场' } }),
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
});
