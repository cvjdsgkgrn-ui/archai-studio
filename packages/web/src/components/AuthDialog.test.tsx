import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AuthDialog } from './AuthDialog.js';
import { WorkspaceUiProvider, useWorkspaceUi } from './Notifications.js';

vi.mock('../lib/api.js', () => ({
  api: {
    get: vi.fn().mockResolvedValue({
      mode: 'guest',
      loggedIn: false,
      email: '',
      displayName: '本地建筑师',
      avatarText: '本',
      plan: '',
      activatedAt: '',
      hasToken: false,
      gatewayUrl: 'https://api.archaistudio.cn/v1',
      machineId: 'archai-test-machine',
      wallet: null,
      walletError: null,
    }),
    post: vi.fn(),
    patch: vi.fn(),
  },
}));

function Trigger() {
  const { openAuth } = useWorkspaceUi();
  return (
    <button type="button" onClick={() => openAuth('login')}>
      打开登录
    </button>
  );
}

describe('AuthDialog', () => {
  it('能打开登录窗口并切换登录/注册/激活码/游客标签', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <WorkspaceUiProvider>
          <Trigger />
          <AuthDialog />
        </WorkspaceUiProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '打开登录' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登录账号' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '注册' }));
    expect(screen.getByRole('button', { name: '发送验证码' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '激活码' }));
    expect(screen.getByRole('button', { name: '兑换激活码' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '游客/资料' }));
    expect(screen.getByRole('button', { name: '保存资料' })).toBeInTheDocument();
  });
});
