import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { subscribeAgentOpen } from '../../lib/agent-stage-prompts.js';
import { AssetsStage } from './AssetsStage.js';

const uploadMutateAsync = vi.fn();
const createMutate = vi.fn();

vi.mock('../../lib/queries.js', () => ({
  useProject: () => ({
    data: {
      id: 5,
      name: '滨水文化中心',
      site: '滨水公园东侧 4200㎡',
      brief: '社区文化展厅与屋顶露台花园',
      site_data: {},
    },
    isPending: false,
    error: null,
  }),
  useZonings: () => ({ data: [], isPending: false, error: null }),
  useMassings: () => ({ data: [], isPending: false, error: null }),
  useStyles: () => ({ data: [], isPending: false, error: null }),
  useAssets: () => ({ data: [], isPending: false, error: null }),
  useAttachments: () => ({
    data: [
      {
        id: 12,
        project_id: 5,
        name: '规划条件书.pdf',
        kind: 'pdf',
        url: '/uploads/12',
        size: 51200,
        note: '',
        mime: 'application/pdf',
        created_at: '2026-12-23T00:00:00Z',
      },
    ],
    isPending: false,
    error: null,
  }),
  useMeta: () => ({ data: { assetKinds: [{ key: 'image', label: '图片' }] } }),
  useCreateAsset: () => ({ mutate: createMutate, isPending: false, error: null }),
  useDeleteAsset: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useUploadAttachment: () => ({ mutateAsync: uploadMutateAsync, isPending: false, error: null }),
  useDeleteAttachment: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  uploadMutateAsync.mockResolvedValue({ id: 20, name: '基地红线.dxf' });
});

describe('AssetsStage', () => {
  it('支持通过拖拽/文件选择上传附件并展示已入库附件列表', async () => {
    render(<AssetsStage projectId={5} />);

    expect(screen.getByText('规划条件书.pdf')).toBeInTheDocument();
    const fileInput = screen.getByLabelText('选择附件文件');
    const file = new File(['dxf-data'], '基地红线.dxf', { type: 'application/dxf' });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(uploadMutateAsync).toHaveBeenCalledWith(file);
    });
  });

  it('展示全链路成果交付完备度清单、一键打包按钮，并支持唤起 Agent 审校缺漏', () => {
    const onOpen = vi.fn();
    const unsubscribe = subscribeAgentOpen(onOpen);
    try {
      render(<AssetsStage projectId={5} />);

      expect(screen.getByText(/全链路交付完备度/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '一键打包全链路成果（.ZIP）' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '导出说明书（.MD）' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '导出客装主材表（.CSV）' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '让 Agent 审校交付缺漏' }));
      expect(onOpen).toHaveBeenCalledWith(
        expect.objectContaining({
          autoRun: true,
          prompt: expect.stringContaining('滨水文化中心'),
        }),
      );
    } finally {
      unsubscribe();
    }
  });
});
