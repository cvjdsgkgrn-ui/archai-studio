import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsView } from './SettingsView.js';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  applyTheme: vi.fn(),
}));

vi.mock('../lib/api.js', () => ({
  api: {
    get: mocks.get,
    put: mocks.put,
    post: mocks.post,
  },
}));

vi.mock('../lib/theme.js', () => ({
  applyTheme: mocks.applyTheme,
}));

vi.mock('../lib/queries.js', () => ({
  useHealth: () => ({
    data: { version: '1.2.0', uptime: 120, db: 'sqlite', dataDir: '/tmp/archai', ai: { offline: true } },
    isPending: false,
    error: null,
  }),
  useMeta: () => ({
    data: { stages: Array(10).fill({}), zoneKinds: [], imageGroups: [], debateDimensions: [] },
    isPending: false,
    error: null,
  }),
  useAuthSession: () => ({
    data: {
      mode: 'guest',
      loggedIn: false,
      displayName: '本地建筑师',
      avatarText: 'GA',
      gatewayUrl: 'https://api.archaistudio.cn/v1',
      wallet: null,
    },
  }),
}));

const SAMPLE_SETTINGS = {
  ai: { provider: 'mock', baseUrl: '', model: '', temperature: 0.7, timeoutMs: 30000, maxTokens: 1200, hasKey: false },
  gateway: { baseUrl: 'http://127.0.0.1:8326', useGatewayKey: false, model: '', hasKey: false },
  account: { baseUrl: '', plan: '', activatedAt: '', hasToken: false },
  ui: { theme: 'dark', density: 'comfortable', showGrid: true },
  style: { enabledDims: [] },
};

function renderSettings() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SettingsView />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue(SAMPLE_SETTINGS);
  mocks.put.mockResolvedValue(SAMPLE_SETTINGS);
});

describe('SettingsView', () => {
  it('保存设置时立即应用界面主题', async () => {
    renderSettings();
    const saveBtn = await screen.findByRole('button', { name: '保存设置' });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mocks.put).toHaveBeenCalledWith('/settings', expect.objectContaining({ ui: SAMPLE_SETTINGS.ui }));
      expect(mocks.applyTheme).toHaveBeenCalledWith('dark');
    });
  });

  it('从备份还原：先校验再确认，最后调用 /backup/restore 并展示安全备份路径', async () => {
    mocks.post
      .mockResolvedValueOnce({
        ok: true,
        problems: [],
        counts: { uploads: 2, siteAssets: 1 },
        sqliteBytes: 20480,
        sha256: 'abcdef123456',
      })
      .mockResolvedValueOnce({
        ok: true,
        safetyBackup: '/tmp/archai/backups/pre-restore.sqlite',
        restored: { projects: 3, uploads: 2, siteAssets: 1, sqliteBytes: 20480 },
      });
    renderSettings();
    const input = (await screen.findByLabelText('选择要还原的备份 zip 文件')) as HTMLInputElement;
    const file = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04])], 'backup.zip', {
      type: 'application/zip',
    });
    fireEvent.change(input, { target: { files: [file] } });

    const confirmBtn = await screen.findByRole('button', { name: '开始还原' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mocks.post).toHaveBeenNthCalledWith(
        1,
        '/backup/check',
        expect.objectContaining({ dataBase64: expect.any(String) }),
      );
      expect(mocks.post).toHaveBeenNthCalledWith(
        2,
        '/backup/restore',
        expect.objectContaining({ dataBase64: expect.any(String) }),
      );
      expect(screen.getByText('整库已安全还原')).toBeInTheDocument();
      expect(screen.getByText(/pre-restore\.sqlite/)).toBeInTheDocument();
    });
  });
});
