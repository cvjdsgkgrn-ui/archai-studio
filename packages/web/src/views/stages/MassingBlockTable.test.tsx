import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Massing } from '../../lib/types.js';

const notifyMock = vi.fn();
const mutateMock = vi.fn();

vi.mock('../../components/Notifications.js', () => ({
  useWorkspaceUi: () => ({ notify: notifyMock }),
}));

vi.mock('../../lib/queries.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/queries.js')>();
  return {
    ...actual,
    useUpdateMassing: vi.fn(),
  };
});

import { useUpdateMassing } from '../../lib/queries.js';
import { MassingBlockTable, blockOutsideSite } from './MassingBlockTable.js';

const baseMassing: Massing = {
  id: 3,
  project_id: 1,
  zoning_id: 7,
  name: '主方案',
  revision: 1,
  rules: { site: { width: 60, depth: 40, area: 2400 } },
  total_floor_area: 480,
  levels: [{ id: 'L1', name: '一层', elev: 0 }],
  blocks: [
    {
      id: 'b1',
      label: '主展厅',
      kind: 'volume',
      ox: 5,
      oy: 5,
      mW: 20,
      mD: 12,
      layers: 2,
      floorH: 3.6,
      heights: [3.6, 3.6],
      mH: 7.2,
      baseElev: 0,
      rotDeg: 0,
      levelId: 'L1',
      levelName: '一层',
      color: '',
      note: '',
    },
  ],
  created_at: '2026-12-03T00:00:00Z',
};

beforeEach(() => {
  notifyMock.mockReset();
  mutateMock.mockReset();
  vi.mocked(useUpdateMassing).mockReturnValue({
    mutate: mutateMock,
    mutateAsync: vi.fn(),
    data: undefined,
    error: null,
    isPending: false,
    isError: false,
    isSuccess: false,
    reset: vi.fn(),
  } as never);
});

describe('MassingBlockTable', () => {
  it('blockOutsideSite 正确判定红线内、越界及旋转越界', () => {
    const site = {
      boundary: [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
        { x: 30, y: 20 },
        { x: 0, y: 20 },
      ],
    };
    const inside = baseMassing.blocks[0]!;
    expect(blockOutsideSite(inside, site)).toBe(false);
    expect(blockOutsideSite({ ...inside, ox: 15 }, site)).toBe(true);
    expect(blockOutsideSite({ ...inside, ox: 8, oy: 4, rotDeg: 45 }, site)).toBe(true);
  });

  it('修改层数与层高后保存触发提示，且 revision 更新后自动同步草稿', () => {
    mutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });

    const { rerender } = render(
      <MassingBlockTable massing={baseMassing} projectId={1} site={null} />,
    );

    const layersInput = screen.getByLabelText('主展厅 层数') as HTMLInputElement;
    fireEvent.change(layersInput, { target: { value: '4' } });
    fireEvent.click(screen.getByRole('button', { name: '保存（1 处改动）' }));

    expect(mutateMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '体块参数已保存' });

    const nextMassing: Massing = {
      ...baseMassing,
      revision: 2,
      blocks: [{ ...baseMassing.blocks[0]!, layers: 5 }],
    };
    rerender(<MassingBlockTable massing={nextMassing} projectId={1} site={null} />);
    expect((screen.getByLabelText('主展厅 层数') as HTMLInputElement).value).toBe('5');
    expect(screen.getByRole('button', { name: '保存（0 处改动）' })).toBeDisabled();
  });

  it('支持打开逐层退台编辑器、修改收进并保存后自动收起', () => {
    mutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });

    render(<MassingBlockTable massing={baseMassing} projectId={1} site={null} />);

    fireEvent.click(screen.getByRole('button', { name: '逐层' }));
    const n2Input = screen.getByLabelText('主展厅 第 2 层 N 退台');
    fireEvent.change(n2Input, { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: '应用逐层退台' }));

    expect(mutateMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '逐层退台已保存' });
    expect(screen.queryByText(/逐层退台 — 主展厅/)).not.toBeInTheDocument();
  });
});
