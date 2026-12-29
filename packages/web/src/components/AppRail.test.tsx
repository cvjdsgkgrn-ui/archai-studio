import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { AppRail } from './AppRail.js';

vi.mock('../lib/queries.js', () => ({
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

  it('点「本地账户」后展开纯账户菜单，不再与设置定位重叠', async () => {
    render(<AppRail route={{ name: 'projects' }} />);
    const account = screen.getByRole('button', { name: '本地账户' });
    expect(account).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(account);
    expect(screen.getByRole('menu', { name: '本地账户菜单' })).toBeInTheDocument();
    expect(account).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: /登录 \/ 注册账号/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '兑换激活码' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: '修改本地昵称与头像' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /设置/ })).not.toBeInTheDocument();
    expect(screen.queryByText('本地服务')).not.toBeInTheDocument();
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

  it('账户菜单通过 ModalPortal 挂载到 document.body 顶层，避免被主页面遮挡', async () => {
    const { container } = render(<AppRail route={{ name: 'projects' }} />);
    const account = screen.getByRole('button', { name: '本地账户' });

    await userEvent.click(account);
    const menu = screen.getByRole('menu', { name: '本地账户菜单' });
    expect(container.contains(menu)).toBe(false);
    expect(document.body.contains(menu)).toBe(true);
    expect(menu.className).toContain('fixed');
    expect(menu.className).toContain('z-[80]');
  });
});
