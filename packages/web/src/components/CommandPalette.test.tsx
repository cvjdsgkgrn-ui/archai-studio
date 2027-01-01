import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette } from './CommandPalette.js';
import { WorkspaceUiProvider } from './Notifications.js';

const mocks = vi.hoisted(() => ({
  put: vi.fn(),
  applyUiPreferences: vi.fn(),
  toggleMaterialDrawer: vi.fn(),
  toggleMemoDrawer: vi.fn(),
  useProjects: vi.fn(),
  useSettings: vi.fn(),
}));

vi.mock('../lib/api.js', () => ({
  api: { put: mocks.put },
}));

vi.mock('../lib/theme.js', () => ({
  applyUiPreferences: mocks.applyUiPreferences,
}));

vi.mock('../lib/workspace-drawer.js', () => ({
  toggleMaterialDrawer: mocks.toggleMaterialDrawer,
}));

vi.mock('../lib/memo-drawer.js', () => ({
  toggleMemoDrawer: mocks.toggleMemoDrawer,
}));

vi.mock('../lib/queries.js', () => ({
  useProjects: mocks.useProjects,
  useSettings: mocks.useSettings,
}));

function renderPalette(
  route: { name: 'projects' } | { name: 'project'; projectId: number; stage: string },
) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <WorkspaceUiProvider>
        <CommandPalette route={route} />
      </WorkspaceUiProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.put.mockResolvedValue({});
  mocks.useProjects.mockReturnValue({
    data: [{ id: 1, name: '街角小剧场', archived: null, site: '苏州' }],
  });
  mocks.useSettings.mockReturnValue({
    data: { ui: { theme: 'light', density: 'comfortable', showGrid: true } },
  });
});

describe('CommandPalette', () => {
  it('按 ⌘K 展开并包含资料抽屉、备忘录、网格与密度命令', async () => {
    renderPalette({ name: 'project', projectId: 1, stage: 'massing' });
    expect(screen.queryByRole('dialog', { name: '全局命令面板' })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(await screen.findByRole('dialog', { name: '全局命令面板' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /切换方案资料抽屉/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /打开 \/ 收起项目备忘录/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /切换画布背景网格/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /切换界面密度/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Windows Worker/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /切换方案资料抽屉/ }));
    expect(mocks.toggleMaterialDrawer).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: '全局命令面板' })).not.toBeInTheDocument();
  });

  it('支持关键词过滤与执行网格切换命令', async () => {
    renderPalette({ name: 'projects' });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const input = await screen.findByPlaceholderText(/搜索项目/);
    fireEvent.change(input, { target: { value: '背景网格' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(mocks.applyUiPreferences).toHaveBeenCalledWith(
        expect.objectContaining({ showGrid: false }),
      );
      expect(mocks.put).toHaveBeenCalledWith('/settings', { ui: { showGrid: false } });
    });
  });
});
