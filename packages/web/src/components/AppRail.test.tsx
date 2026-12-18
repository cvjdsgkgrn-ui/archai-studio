import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { AppRail } from './AppRail.js';

// 轨道本身不碰网络，但账户入口要读 useHealth、导航项要调 navigate。
// 两处都打桩：测试用例不必背一个 QueryClientProvider，也不写真实 hash。
vi.mock('../lib/queries.js', () => ({
  useHealth: () => ({
    data: { version: '1.3.3', ai: { offline: true } },
    isPending: false,
    error: null,
  }),
  useAuthSession: () => ({
    data: {
      mode: 'guest',
      loggedIn: false,
      displayName: '本地用户',
      avatarText: 'GA',
      plan: '',
      email: '',
      wallet: null,
    },
  }),
  useLogoutAuth: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock('../lib/router.js', () => ({
  navigate: vi.fn(),
}));

describe('AppRail', () => {
  it('三个全局导航项都在', () => {
    render(<AppRail route={{ name: 'projects' }} />);
    expect(screen.getByRole('button', { name: '项目' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agent' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '设置' })).toBeInTheDocument();
  });

  it('点「本地账户」后展开菜单', async () => {
    render(<AppRail route={{ name: 'projects' }} />);
    const account = screen.getByRole('button', { name: '本地账户' });
    expect(account).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(account);
    expect(screen.getByRole('menu', { name: '本地账户菜单' })).toBeInTheDocument();
    expect(account).toHaveAttribute('aria-expanded', 'true');
  });

  it('再点一次或按 Escape 收起菜单', async () => {
    render(<AppRail route={{ name: 'projects' }} />);
    const account = screen.getByRole('button', { name: '本地账户' });

    await userEvent.click(account);
    expect(screen.getByRole('menu', { name: '本地账户菜单' })).toBeInTheDocument();

    await userEvent.click(account);
    expect(screen.queryByRole('menu', { name: '本地账户菜单' })).not.toBeInTheDocument();

    await userEvent.click(account);
    expect(screen.getByRole('menu', { name: '本地账户菜单' })).toBeInTheDocument();

    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu', { name: '本地账户菜单' })).not.toBeInTheDocument();
  });
});
