import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Zoning } from '../../lib/types.js';

const notifyMock = vi.fn();
const mutateMock = vi.fn();

vi.mock('../../components/Notifications.js', () => ({
  useWorkspaceUi: () => ({ notify: notifyMock }),
}));

vi.mock('../../components/ZoneCanvas.js', () => ({
  ZoneCanvas: ({
    selectedIds = [],
    onSelectionChange,
  }: {
    selectedIds?: string[];
    onSelectionChange?: (ids: string[]) => void;
  }) => (
    <div data-testid="zone-canvas" data-selected={selectedIds.join(',')}>
      <button type="button" onClick={() => onSelectionChange?.(['z1', 'z2'])}>
        mock-select-two
      </button>
      <button type="button" onClick={() => onSelectionChange?.(['z1', 'z2', 'z3'])}>
        mock-select-three
      </button>
    </div>
  ),
  zoneStyle: () => ({ fill: '#dbe1ea', line: '#9aa8bc' }),
}));

vi.mock('../../lib/queries.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/queries.js')>();
  return {
    ...actual,
    useUpdateZoning: vi.fn(),
  };
});

import { useUpdateZoning } from '../../lib/queries.js';
import { ZoneEditor } from './ZoneEditor.js';

const kindOptions = [
  { key: 'volume', label: '建筑体量' },
  { key: 'plaza', label: '广场' },
];

const baseZoning: Zoning = {
  id: 7,
  project_id: 1,
  name: '方案 A',
  analysis: '',
  zones: [
    {
      id: 'z1',
      label: '阅览厅',
      kind: 'volume',
      weight: 1,
      floors: 2,
      x: 0,
      y: 0,
      w: 20,
      h: 25,
      area: 120,
      color: '',
      note: '',
    },
    {
      id: 'z2',
      label: '中庭广场',
      kind: 'plaza',
      weight: 1,
      floors: 0,
      x: 30,
      y: 10,
      w: 20,
      h: 25,
      area: 120,
      color: '',
      note: '',
    },
    {
      id: 'z3',
      label: '报告厅',
      kind: 'volume',
      weight: 1,
      floors: 1,
      x: 70,
      y: 20,
      w: 20,
      h: 25,
      area: 120,
      color: '',
      note: '',
    },
  ],
  svg: '',
  strategy: '',
  site_w: 60,
  site_d: 40,
  site_area: 2400,
  revision: 1,
  zone_count: 3,
  legacy_note: '',
  created_at: '2026-12-02T00:00:00Z',
};

beforeEach(() => {
  notifyMock.mockReset();
  mutateMock.mockReset();
  vi.mocked(useUpdateZoning).mockReturnValue({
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

describe('ZoneEditor', () => {
  it('默认展示分区清单与汇总指标', () => {
    render(<ZoneEditor zoning={baseZoning} projectId={1} kindOptions={kindOptions} />);

    expect(screen.getByText('分区清单')).toBeInTheDocument();
    expect(screen.getByText('阅览厅')).toBeInTheDocument();
    expect(screen.getByText('中庭广场')).toBeInTheDocument();
    expect(screen.getAllByText('360 ㎡')).toHaveLength(2);
    expect(screen.getByText('15% / 85%')).toBeInTheDocument();
  });

  it('新增分区、输入框聚焦时 ⌘S 保存并触发成功提示', () => {
    mutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });

    render(<ZoneEditor zoning={baseZoning} projectId={1} kindOptions={kindOptions} />);

    fireEvent.click(screen.getByRole('button', { name: '新增一块' }));
    const labelInput = screen.getByLabelText('名称') as HTMLInputElement;
    expect(labelInput.value).toBe('新分区 4');

    fireEvent.change(labelInput, { target: { value: '展厅' } });
    fireEvent.keyDown(labelInput, { key: 's', metaKey: true });

    expect(mutateMock).toHaveBeenCalledTimes(1);
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '分区已保存' });
  });

  it('支持撤销与重做新增分区', () => {
    render(<ZoneEditor zoning={baseZoning} projectId={1} kindOptions={kindOptions} />);

    fireEvent.click(screen.getByRole('button', { name: '新增一块' }));
    expect(screen.getByText('4 块')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(screen.getByText('3 块')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重做' }));
    expect(screen.getByText('4 块')).toBeInTheDocument();
  });

  it('多选时切换批量操作面板并支持左对齐与水平等距', () => {
    render(<ZoneEditor zoning={baseZoning} projectId={1} kindOptions={kindOptions} />);

    fireEvent.click(screen.getByRole('button', { name: 'mock-select-two' }));
    expect(screen.getByText('批量操作')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '水平等距' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'mock-select-three' }));
    const distBtn = screen.getByRole('button', { name: '水平等距' });
    expect(distBtn).toBeEnabled();
    fireEvent.click(distBtn);
    expect(screen.getByText('有未保存的改动')).toBeInTheDocument();
  });
});
