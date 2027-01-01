import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DeepenExternalPane } from './DeepenExternalPane.js';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('../../../lib/api.js', () => ({
  api: {
    get: mocks.get,
    post: mocks.post,
  },
}));

vi.mock('../../../lib/router.js', () => ({
  navigate: mocks.navigate,
}));

function renderPane(hasMassing = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <DeepenExternalPane projectId={3} hasMassing={hasMassing} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('DeepenExternalPane', () => {
  it('展示 SketchUp 2022 就绪状态并支持刷新探测与跳转系统设置', async () => {
    mocks.get.mockResolvedValue({
      ok: true,
      enabled: true,
      url: 'http://192.168.31.89:8765',
      worker: { sketchupRunning: true },
    });

    renderPane();
    expect(await screen.findByText('SketchUp 2022 就绪')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '刷新探测' }));
    expect(mocks.get).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: '配置 Worker →' }));
    expect(mocks.navigate).toHaveBeenCalledWith({ name: 'settings', section: 'system' });
  });

  it('Worker 在线但 SketchUp 未启动时给出语义警告徽章', async () => {
    mocks.get.mockResolvedValue({
      ok: true,
      enabled: true,
      url: 'http://192.168.31.89:8765',
      worker: { sketchupRunning: false },
    });

    renderPane();
    expect(await screen.findByText('SketchUp 未启动')).toBeInTheDocument();
  });
});
