import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BriefImportModal } from './BriefImportModal.js';

const { mockGetOcrStatus, mockExtractBriefFile, mockRenderPdfPage } = vi.hoisted(() => ({
  mockGetOcrStatus: vi.fn(),
  mockExtractBriefFile: vi.fn(),
  mockRenderPdfPage: vi.fn(),
}));

vi.mock('../../../lib/api.js', () => ({
  getOcrStatus: mockGetOcrStatus,
  extractBriefFile: mockExtractBriefFile,
}));

vi.mock('../../../lib/pdf.js', () => ({
  renderPdfPage: mockRenderPdfPage,
}));

describe('BriefImportModal — OCR 状态预检与长扫描 PDF 分段续识', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('打开弹窗时显示 OCR 引擎预检状态，并支持 8 页扫描 PDF 首批 5 页 + 续识剩余 3 页', async () => {
    mockGetOcrStatus.mockResolvedValue({
      ready: true,
      preferredEngine: 'macos-vision',
      engines: {
        visionAi: { available: false },
        macosVision: { available: true },
        tesseract: { available: false },
      },
      hint: '已就绪：当前为离线模式，图片与扫描件 PDF 将自动使用 macOS 原生 Vision 离线识别（无需安装依赖）。',
    });

    mockExtractBriefFile.mockImplementation(
      async (_projectId: number, _file: File | Blob, opts?: { name?: string }) => {
        if (opts?.name?.endsWith('.pdf')) {
          return {
            text: '',
            engine: 'pdf-scan',
            needsPageOcr: true,
          };
        }
        const match = /-p(\d+)\.png$/.exec(opts?.name ?? '');
        const pageNo = match ? Number(match[1]) : 1;
        return {
          text: `展厅${pageNo} ${100 + pageNo * 10}㎡`,
          engine: 'macos-vision',
        };
      },
    );

    mockRenderPdfPage.mockImplementation(async (_file: Blob, page: number) => ({
      page,
      pageCount: 8,
      pageRotation: 0,
      width: 800,
      height: 1100,
      blob: new Blob(['fake-png'], { type: 'image/png' }),
    }));

    const onApply = vi.fn();
    const { baseElement, container } = render(
      <BriefImportModal projectId={1} open onClose={vi.fn()} onApply={onApply} />,
    );

    // 弹窗通过 ModalPortal 挂载到 document.body 顶层，避免被页面容器/抽屉遮挡
    const dialog = screen.getByRole('dialog', { name: '导入设计要求与智能拆解' });
    expect(dialog.parentElement).toBe(document.body);
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.className).toContain('z-[100]');

    // 1. 显示 macOS 原生离线 OCR 预检状态
    await waitFor(() => {
      expect(screen.getByText(/OCR 引擎：macOS 原生离线 OCR/)).toBeTruthy();
    });

    // 2. 上传 8 页扫描 PDF，首批自动识别第 1–5 页
    const input = baseElement.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).toBeTruthy();
    const pdfFile = new File(['%PDF-1.4'], 'long-scan.pdf', { type: 'application/pdf' });
    fireEvent.change(input, { target: { files: [pdfFile] } });

    await waitFor(() => {
      expect(screen.getByText(/扫描 PDF 分段续识（已识 5\/8 页）/)).toBeTruthy();
    });

    const continueBtn = screen.getByRole('button', {
      name: /继续识别下 3 页（第 6–8 页）/,
    });
    expect(continueBtn).toBeTruthy();

    // 3. 点击继续识别剩余 3 页，追加到文本区并完成全部 8 页
    fireEvent.click(continueBtn);

    await waitFor(() => {
      expect(screen.getByText(/扫描 PDF 分段续识（已识 8\/8 页）/)).toBeTruthy();
    });

    const textarea = screen.getByLabelText('粘贴设计要求文本') as HTMLTextAreaElement;
    expect(textarea.value).toContain('--- 第 1 页 ---');
    expect(textarea.value).toContain('--- 第 5 页 ---');
    expect(textarea.value).toContain('--- 第 6 页 ---');
    expect(textarea.value).toContain('--- 第 8 页 ---');
    expect(textarea.value).toContain('展厅8 180㎡');
  });
});
