import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { Massing } from '../../lib/types.js';
import { MassingStage } from './MassingStage.js';

const PROJECT_ID = 9;

const BASE_MASSING: Massing = {
  id: 21,
  project_id: PROJECT_ID,
  zoning_id: 5,
  name: '主楼体量 v1',
  revision: 1,
  created_at: '2026-12-22T00:00:00Z',
  levels: [
    { id: 'L1', name: 'F1', elev: 0 },
    { id: 'L2', name: 'F2', elev: 4 },
    { id: 'L3', name: 'F3', elev: 8 },
  ],
  total_floor_area: 1800,
  rules: { site: { width: 60, depth: 40, area: 2400 } },
  blocks: [
    {
      id: 'b1',
      label: '主展厅',
      kind: 'volume',
      color: '#a3b9dc',
      note: '',
      ox: 10,
      oy: 8,
      mW: 30,
      mD: 20,
      layers: 3,
      floorH: 4,
      heights: [4, 4, 4],
      mH: 12,
      baseElev: 0,
      rotDeg: 0,
      roof: { type: 'flat', height: 0 },
    },
  ],
};

const {
  useMassingsMock,
  useZoningsMock,
  useSiteMock,
  createMutateMock,
  updateMutateMock,
  deleteMutateMock,
  notifyMock,
} = vi.hoisted(() => ({
  useMassingsMock: vi.fn(),
  useZoningsMock: vi.fn(),
  useSiteMock: vi.fn(),
  createMutateMock: vi.fn(),
  updateMutateMock: vi.fn(),
  deleteMutateMock: vi.fn(),
  notifyMock: vi.fn(),
}));

vi.mock('../../lib/queries.js', () => ({
  useMassings: useMassingsMock,
  useZonings: useZoningsMock,
  useSite: useSiteMock,
  useCreateMassing: () => ({ mutate: createMutateMock, isPending: false, error: null }),
  useUpdateMassing: () => ({ mutate: updateMutateMock, isPending: false, error: null, data: null }),
  useDeleteMassing: () => ({ mutate: deleteMutateMock, isPending: false, error: null }),
  useUploadAttachment: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('../../components/Notifications.js', () => ({
  useWorkspaceUi: () => ({ notify: notifyMock }),
}));

vi.mock('../../components/MassingViewer.js', () => ({
  MassingViewer: ({ blocks, editMode }: { blocks: Array<{ id: string }>; editMode?: string }) => (
    <div data-testid="massing-viewer-mock" data-mode={editMode}>
      blocks:{blocks.length}
    </div>
  ),
}));

vi.mock('./MassingExports.js', () => ({
  MassingExports: () => <div data-testid="massing-exports-mock">导出面板</div>,
}));

vi.mock('./MassingBlockTable.js', () => ({
  MassingBlockTable: () => <div data-testid="massing-table-mock">退台表</div>,
  adjustmentText: () => '',
  blockOutsideSite: () => false,
}));

beforeEach(() => {
  vi.clearAllMocks();
  useMassingsMock.mockReturnValue({ data: [BASE_MASSING], isPending: false, error: null });
  useZoningsMock.mockReturnValue({ data: [{ id: 5, name: '分区方案 A' }] });
  useSiteMock.mockReturnValue({
    data: {
      area: 2400,
      boundary: [
        { x: 0, y: 0 },
        { x: 60, y: 0 },
        { x: 60, y: 40 },
        { x: 0, y: 40 },
      ],
      holes: [],
    },
  });
});

describe('MassingStage', () => {
  it('展示体块实时指标，空列表时显示引导文案', () => {
    const { rerender } = render(<MassingStage projectId={PROJECT_ID} />);
    expect(screen.getByText('主楼体量 v1')).toBeInTheDocument();
    expect(screen.getByText('1800 ㎡')).toBeInTheDocument();
    expect(screen.getByText('12 m')).toBeInTheDocument();
    expect(screen.getByText('属性检查器（1）')).toBeInTheDocument();

    useMassingsMock.mockReturnValue({ data: [], isPending: false, error: null });
    rerender(<MassingStage projectId={PROJECT_ID} />);
    expect(screen.getByText(/还没有体块/)).toBeInTheDocument();
  });

  it('新建体块、撤销/重做与 ⌘S 保存闭环正常工作', () => {
    updateMutateMock.mockImplementation((_payload, opts?: { onSuccess?: () => void }) => {
      opts?.onSuccess?.();
    });
    render(<MassingStage projectId={PROJECT_ID} />);

    fireEvent.click(screen.getByRole('button', { name: '+ 新建体块' }));
    expect(screen.getByText('属性检查器（2）')).toBeInTheDocument();
    expect(screen.getByText(/未保存 · 1 步/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    expect(screen.getByText('属性检查器（1）')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重做' }));
    expect(screen.getByText('属性检查器（2）')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 's', metaKey: true });
    expect(updateMutateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: BASE_MASSING.id,
        patch: expect.objectContaining({
          blocks: expect.arrayContaining([expect.objectContaining({ id: 'b1' })]),
        }),
      }),
      expect.any(Object),
    );
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '体块已保存' });
  });

  it('支持键盘微调旋转、切换右侧导出面板与展开退台表', () => {
    render(<MassingStage projectId={PROJECT_ID} />);

    fireEvent.keyDown(window, { key: ']' });
    expect(screen.getByLabelText('旋转角数值')).toHaveValue(5);

    fireEvent.click(screen.getByRole('tab', { name: '模型与导出' }));
    expect(screen.getByTestId('massing-exports-mock')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '逐层退台表' }));
    expect(screen.getByTestId('massing-table-mock')).toBeInTheDocument();
  });

  it('点击检查器内 Agent 协同按钮时携带选中体块上下文原地唤起弹窗', async () => {
    const { subscribeAgentOpen } = await import('../../lib/agent-stage-prompts.js');
    const spy = vi.fn();
    const unsub = subscribeAgentOpen(spy);
    try {
      render(<MassingStage projectId={PROJECT_ID} />);

      fireEvent.click(screen.getByRole('button', { name: '核算此体块日照' }));
      expect(spy).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('id=b1'),
        }),
      );
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('总高 12m');
      expect(spy.mock.calls[0]?.[0]?.prompt).toContain('北纬 32°');

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 调形态' }));
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: false,
          prompt: expect.stringContaining('主展厅'),
        }),
      );
      expect(spy.mock.calls[1]?.[0]?.prompt).toContain('30×20m');

      fireEvent.click(screen.getByRole('button', { name: '核验红线合规' }));
      expect(spy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('massingId=21'),
        }),
      );
    } finally {
      unsub();
    }
  });

  it('有未保存 3D 草稿时若服务端 revision 递增，弹出冲突保护条且不静默覆盖草稿', () => {
    const { rerender } = render(<MassingStage projectId={PROJECT_ID} />);

    // 先在本地制造未保存修改（新增一块）
    fireEvent.click(screen.getByRole('button', { name: '+ 新建体块' }));
    expect(screen.getByText('属性检查器（2）')).toBeInTheDocument();

    // 模拟外部（如 Agent）把服务端版本推升到 revision=2
    const remoteUpdated: Massing = {
      ...BASE_MASSING,
      revision: 2,
      blocks: [
        {
          ...BASE_MASSING.blocks[0]!,
          label: '主展厅（Agent 调优）',
        },
      ],
    };
    useMassingsMock.mockReturnValue({ data: [remoteUpdated], isPending: false, error: null });
    rerender(<MassingStage projectId={PROJECT_ID} />);

    // 冲突条出现，且本地草稿仍保留 2 块，未被静默覆盖
    expect(screen.getByText(/服务端体块已更新至修订 r2/)).toBeInTheDocument();
    expect(screen.getByText('属性检查器（2）')).toBeInTheDocument();

    // 点击「采用服务端新版本」后切换到远端版本并收起冲突条
    fireEvent.click(screen.getByRole('button', { name: '采用服务端新版本' }));
    expect(screen.getByText('属性检查器（1）')).toBeInTheDocument();
    expect(screen.queryByText(/服务端体块已更新至修订 r2/)).not.toBeInTheDocument();
    expect(notifyMock).toHaveBeenCalledWith({ tone: 'ok', title: '已切换到服务端修订 r2' });
  });
});
