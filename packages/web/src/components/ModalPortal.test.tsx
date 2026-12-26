import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModalPortal } from './ModalPortal.js';
import { CaseEditModal } from '../views/stages/cases/CaseEditModal.js';
import { SiteMapPickerModal } from '../views/stages/site/SiteMapPickerModal.js';

vi.mock('../lib/api.js', () => ({
  fileUrl: {
    siteMapTile: () => '/api/v1/site/map-tile?style=osm&z=17&x=0&y=0',
  },
  getSiteMapConfig: vi.fn().mockResolvedValue({
    customTileUrl: '',
    activeSource: 'none',
    adminRequired: false,
  }),
  saveSiteMapConfig: vi.fn(),
  searchSiteMap: vi.fn(),
  testSiteMapTile: vi.fn(),
}));

describe('ModalPortal 与上传弹窗层级', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('ModalPortal 将子节点直接挂载到 document.body，脱离父容器层叠上下文', () => {
    const { container } = render(
      <div className="relative z-10 overflow-hidden">
        <ModalPortal>
          <div data-testid="portaled-box">顶层浮层</div>
        </ModalPortal>
      </div>,
    );

    const box = screen.getByTestId('portaled-box');
    expect(box.parentElement).toBe(document.body);
    expect(container.contains(box)).toBe(false);
  });

  it('CaseEditModal 挂载到 document.body 顶层并使用 z-[100]', () => {
    const { container } = render(
      <div className="relative z-10">
        <CaseEditModal
          item={{
            id: 1,
            project_id: 1,
            title: '示例案例',
            source: '',
            url: '',
            content: '',
            category_shape: '',
            category_function: '',
            tags: [],
            note: '',
            image_count: 0,
            created_at: '2026-01-01T00:00:00Z',
          }}
          shapeDims={['单一体块']}
          functionDims={['中庭串联']}
          saving={false}
          uploadingCover={false}
          onUploadCover={vi.fn().mockResolvedValue(null)}
          onSave={vi.fn()}
          onClose={vi.fn()}
        />
      </div>,
    );

    const dialog = screen.getByRole('dialog', { name: '编辑案例档案与结构化拆解' });
    expect(dialog.parentElement).toBe(document.body);
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.className).toContain('z-[100]');
  });

  it('SiteMapPickerModal 挂载到 document.body 顶层并使用 z-[100]', () => {
    const { container } = render(
      <div className="relative z-10">
        <SiteMapPickerModal
          open
          onClose={vi.fn()}
          onSaveLocationOnly={vi.fn()}
          onCaptureMapLayer={vi.fn()}
        />
      </div>,
    );

    const dialog = screen.getByRole('dialog', { name: '地图选址与底图截取' });
    expect(dialog.parentElement).toBe(document.body);
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.className).toContain('z-[100]');
  });
});
