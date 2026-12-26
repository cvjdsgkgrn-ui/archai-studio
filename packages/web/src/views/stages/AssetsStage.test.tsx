import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetsStage } from './AssetsStage.js';

const uploadMutateAsync = vi.fn();
const createMutate = vi.fn();

vi.mock('../../lib/queries.js', () => ({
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
});
