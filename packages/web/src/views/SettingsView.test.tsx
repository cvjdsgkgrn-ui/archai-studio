import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  useSettings: () => ({
    data: undefined,
    isPending: false,
    error: null,
  }),
}));

const SAMPLE_SETTINGS = {
  ai: { provider: 'mock', baseUrl: '', model: '', temperature: 0.7, timeoutMs: 30000, maxTokens: 1200, hasKey: false },
  gateway: { baseUrl: 'http://127.0.0.1:8326', useGatewayKey: false, model: '', hasKey: false },
  account: { baseUrl: '', plan: '', activatedAt: '', hasToken: false },
  ui: { theme: 'dark', density: 'comfortable', showGrid: true },
  style: { enabledDims: [] },
};

function renderSettings(section?: 'ai' | 'appearance' | 'data' | 'system') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SettingsView section={section} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue(SAMPLE_SETTINGS);
  mocks.put.mockResolvedValue(SAMPLE_SETTINGS);
});

describe('SettingsView', () => {
  it('按二级分类切换内容，且不再重复渲染账号登录卡片', async () => {
    renderSettings();
    const sideNav = await screen.findByRole('navigation', { name: '设置分类' });

    // 默认停留在「AI 与模型」
    expect(screen.getByText('AI 接入')).toBeInTheDocument();
    expect(screen.queryByText('工作台账号与登录')).not.toBeInTheDocument();

    // 切到「外观与界面」
    fireEvent.click(within(sideNav).getByRole('button', { name: /外观与界面/ }));
    expect(screen.getByText('主题与排版')).toBeInTheDocument();
    expect(screen.queryByText('AI 接入')).not.toBeInTheDocument();

    // 切到「系统与关于」
    fireEvent.click(within(sideNav).getByRole('button', { name: /系统与关于/ }));
    expect(screen.getByText('运行状态与诊断')).toBeInTheDocument();
    expect(screen.getByText('应用内更新')).toBeInTheDocument();
  });

  it('保存设置时立即应用界面主题', async () => {
    renderSettings();
    const saveBtn = await screen.findByRole('button', { name: '保存设置' });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(mocks.put).toHaveBeenCalledWith('/settings', expect.objectContaining({ ui: SAMPLE_SETTINGS.ui }));
      expect(mocks.applyTheme).toHaveBeenCalledWith('dark');
    });
  });

  it('从备份还原：切换到数据与备份后先校验再确认，最后调用 /backup/restore 并展示安全备份路径', async () => {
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
    renderSettings('data');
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

    // 切离到其他分类再切回，还原结果仍保留不丢失
    const sideNav = screen.getByRole('navigation', { name: '设置分类' });
    fireEvent.click(within(sideNav).getByRole('button', { name: /AI 与模型/ }));
    expect(screen.queryByText('整库已安全还原')).not.toBeInTheDocument();
    fireEvent.click(within(sideNav).getByRole('button', { name: /数据与备份/ }));
    expect(screen.getByText('整库已安全还原')).toBeInTheDocument();
    expect(screen.getByText(/pre-restore\.sqlite/)).toBeInTheDocument();
  });

  it('支持在 AI 设置页配置生图 API 并随保存请求一并提交', async () => {
    renderSettings('ai');
    const protocol = await screen.findByLabelText('生图接口协议');
    fireEvent.change(protocol, { target: { value: 'openai' } });
    fireEvent.change(screen.getByLabelText('生图模型'), { target: { value: 'flux-pro' } });
    fireEvent.change(screen.getByLabelText('生图 API Key'), { target: { value: 'sk-img-test' } });

    fireEvent.click(screen.getByRole('button', { name: '保存设置' }));

    await waitFor(() => {
      expect(mocks.put).toHaveBeenCalledWith(
        '/settings',
        expect.objectContaining({
          imageGen: expect.objectContaining({
            provider: 'openai',
            model: 'flux-pro',
            apiKey: 'sk-img-test',
          }),
        }),
      );
    });
  });

  it('在 OpenAI 兼容接口中支持自动扫描模型、自动修正地址并自由点选模型', async () => {
    mocks.post.mockResolvedValueOnce({
      ok: true,
      resolvedBaseUrl: 'https://api.example.com/v1',
      models: [
        { id: 'deepseek-chat', ownedBy: 'deepseek' },
        { id: 'gpt-4o-mini', ownedBy: 'openai' },
      ],
      latencyMs: 85,
    });
    renderSettings('ai');

    const providerSelect = await screen.findByDisplayValue('离线模式（不调模型）');
    fireEvent.change(providerSelect, { target: { value: 'openai' } });
    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'https://api.example.com' } });
    fireEvent.change(screen.getByLabelText('API Key'), { target: { value: 'sk-scan-test' } });

    fireEvent.click(screen.getByRole('button', { name: '自动扫描模型' }));

    await waitFor(() => {
      expect(mocks.post).toHaveBeenCalledWith('/settings/models', {
        target: 'ai',
        provider: 'openai',
        baseUrl: 'https://api.example.com',
        apiKey: 'sk-scan-test',
      });
      expect(screen.getByText(/扫描到 2 个可用模型/)).toBeInTheDocument();
    });

    expect(screen.getByLabelText('Base URL')).toHaveValue('https://api.example.com/v1');
    fireEvent.click(screen.getByRole('button', { name: 'deepseek-chat' }));
    expect(screen.getByLabelText('模型')).toHaveValue('deepseek-chat');
  });

  it('外观设置点击深色/浅色卡片时立即预览主题', async () => {
    renderSettings('appearance');
    const lightRadio = await screen.findByRole('radio', { name: /浅色/ });
    fireEvent.click(lightRadio);
    expect(mocks.applyTheme).toHaveBeenCalledWith('light');
  });
});
